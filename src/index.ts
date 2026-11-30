import {engine,Entity,Transform,Material,MeshRenderer,VirtualCamera,MainCamera,InputModifier,AvatarModifierArea,AvatarModifierType,PointerEventsResult,PointerEventType,InputAction as Key,LightSource,AssetLoad,TextShape,Billboard,MaterialTransparencyMode,UiTransform} from '@dcl/sdk/ecs'
import {Vector3,Quaternion,Color3,Color4} from '@dcl/sdk/math'
import {boot,advance,game,action} from './session.js'
import {artFrame} from './world-art.js'
import {sdkSwatch} from './sdk-palette'
import type {Surface} from './sdk-palette'
import {showCubeUI} from './native-ui'
import {nativeAudio} from './native-audio'

const unit=.76, center=24,floorY=4.25
const buttons=new Map<Key,number>([[Key.IA_FORWARD,17],[Key.IA_BACKWARD,31],[Key.IA_LEFT,30],[Key.IA_RIGHT,32],[Key.IA_SECONDARY,1]])
const held=new Set<Key>()
let stamp=-1
function readInput(){
 const keys:number[]=[]
 const events=[]
 for(const [entity,buffer] of engine.getEntitiesWith(PointerEventsResult)){
   for(const e of buffer){
     if(e.timestamp<=stamp)continue
     if(e.button===Key.IA_POINTER&&e.state===PointerEventType.PET_DOWN&&UiTransform.has(entity))continue
     events.push(e)
   }
 }
 for(const e of events.sort((a,b)=>a.timestamp-b.timestamp)){
   stamp=Math.max(stamp,e.timestamp)
   if(e.state===PointerEventType.PET_UP){held.delete(e.button);continue}
   if(e.state!==PointerEventType.PET_DOWN||held.has(e.button))continue
   held.add(e.button)
   const key=buttons.get(e.button)
   if(key!==undefined)keys.push(key)
   if(e.button===Key.IA_PRIMARY&&!game.ui.settings){
     switch(game.state){
       case game.GameState.Menu: action('StartGame'); break
       case game.GameState.GameOver: action('Restart'); break
       case game.GameState.Victory: action('Restart'); break
       case game.GameState.Stats: action('Continue'); break
     }
   }
 }
 return keys
}
type Point={x:number;y:number;z:number}
type BossLightState={health?:number;maxHealth?:number;damageRatio?:number;hitRecoil?:number}
function unitRatio(value:number|undefined,fallback=0){
 return typeof value==='number'&&Number.isFinite(value)?Math.max(0,Math.min(1,value)):fallback
}
type CubeNode={worldPosition:Point;localScale:Point;localRotation:Point;Mesh:{color:Point};surface?:Surface;key?:string|number}
type ArtFrame={
 nodes:ReadonlySet<CubeNode>;ground?:object;eye:Point;aim:Point;fov:number
 light?:Point;world?:number;beat?:number;subMode?:string;bossAnchor?:Point|null;finaleProgress?:number
}
const materials:Record<Surface,{emission:number;metallic:number;roughness:number}>={
 hero:{emission:0,metallic:0,roughness:.52},
 stone:{emission:0,metallic:0,roughness:.90},
 enamel:{emission:0,metallic:.02,roughness:.72},
 metal:{emission:0,metallic:.45,roughness:.38},
 signal:{emission:.55,metallic:0,roughness:.70},
 light:{emission:1.15,metallic:0,roughness:.65},
 ground:{emission:0,metallic:0,roughness:.92}
}
const actTints=['#f2be5c','#e8c47a','#f2aa5c','#e8b968','#ffe3a8']
const sunlightBase=Color3.create(1,.96,.89)
const heartColor=Color3.fromHexString('#f2be5c')
type DrawEntry={id:Entity;angles:Point;surface?:Surface;swatch?:number}
const visible=new Map<CubeNode,DrawEntry>()
const radians=180/Math.PI
const snap=(n:number)=>Math.round(n*120)/120
function draw(art:ArtFrame){
 for(const n of art.nodes){
   const p=n.worldPosition,s=n.localScale,q=n.localRotation,ground=n===art.ground
   let entry=visible.get(n)
   if(!entry){
     const id=(ground?engine.getEntityOrNullByName('Arena ground'):null)??engine.addEntity()
     MeshRenderer.setBox(id)
     Transform.createOrReplace(id)
     entry={id,angles:{x:0,y:0,z:0}}
     visible.set(n,entry)
   }
   const x=ground?center:snap(center+unit*p.x),y=ground?0.15:snap(floorY+unit*p.y),z=ground?center:snap(center+unit*p.z)
   const sx=ground?47:snap(s.x*unit),sy=ground?0.25:snap(s.y*unit),sz=ground?47:snap(s.z*unit)
   const {position,scale}=Transform.get(entry.id)
   if(position.x!==x||position.y!==y||position.z!==z)
     Transform.getMutable(entry.id).position=Vector3.create(x,y,z)
   if(scale.x!==sx||scale.y!==sy||scale.z!==sz)
     Transform.getMutable(entry.id).scale=Vector3.create(sx,sy,sz)
   if(entry.angles.x!==q.x||entry.angles.y!==q.y||entry.angles.z!==q.z){
     Transform.getMutable(entry.id).rotation=Quaternion.fromEulerDegrees(q.x*radians,q.y*radians,q.z*radians)
     Object.assign(entry.angles,q)
   }
   const surface=n.key==='player'?'hero':n.surface||'enamel',swatch=sdkSwatch(surface,n.Mesh.color)
   if(entry.surface!==surface||entry.swatch!==swatch){
     const material=materials[surface]??materials.enamel
     const r=(swatch>>16)/255,g=((swatch>>8)&255)/255,b=(swatch&255)/255
     Material.setPbrMaterial(entry.id,{albedoColor:Color4.create(r,g,b,1),
       emissiveColor:material.emission===0?Color3.Black():Color3.create(r,g,b),emissiveIntensity:material.emission,
       metallic:material.metallic,roughness:material.roughness})
     entry.surface=surface
     entry.swatch=swatch
   }
 }
 for(const [n,v] of visible)if(!art.nodes.has(n)){engine.removeEntity(v.id);visible.delete(n)}
}


function cameraWorldPoint(p:Point){
 return Vector3.create(center+unit*p.x,floorY+unit*p.y,center+unit*p.z)
}
function cameraRayLimit(origin:number,direction:number,upper:number){
 if(direction>0)return (upper-origin)/direction
 if(direction<0)return (1.5-origin)/direction
 return 1
}
function updateCamera(seat:Entity,art:ArtFrame){
 const camAim=cameraWorldPoint(art.aim),camPos=cameraWorldPoint(art.eye)
 const dir=Vector3.subtract(camPos,camAim)
 const scale=Math.max(0,Math.min(1,
   cameraRayLimit(camAim.x,dir.x,46.5),
   cameraRayLimit(camAim.y,dir.y,44),
   cameraRayLimit(camAim.z,dir.z,46.5)))
 const position=Vector3.create(
   Math.max(1.5,Math.min(46.5,camAim.x+dir.x*scale)),
   Math.max(1.5,Math.min(44,camAim.y+dir.y*scale)),
   Math.max(1.5,Math.min(46.5,camAim.z+dir.z*scale)))
 Transform.createOrReplace(seat,{position,rotation:Quaternion.lookRotation(Vector3.scale(dir,-1))})
 VirtualCamera.getMutable(seat).fov=scale<1?Math.min(62,art.fov/Math.max(.68,Math.sqrt(scale))):art.fov
}

export function main(){
 boot()
 const seat=engine.addEntity(),zone=engine.addEntity(),sun=engine.addEntity()
 Transform.create(seat,{position:Vector3.create(center,floorY,center)});VirtualCamera.create(seat,{fov:42,defaultTransition:{transitionMode:VirtualCamera.Transition.Time(0)}})
 MainCamera.createOrReplace(engine.CameraEntity,{virtualCameraEntity:seat})
 Transform.create(zone,{position:Vector3.create(center,7,center)})
 AvatarModifierArea.create(zone,{area:Vector3.create(47,15,47),excludeIds:[],modifiers:[AvatarModifierType.AMT_HIDE_AVATARS,AvatarModifierType.AMT_HIDE_NAMETAGS]})
 InputModifier.createOrReplace(engine.PlayerEntity,{mode:InputModifier.Mode.Standard({disableWalk:true,disableJog:true,disableRun:true,disableJump:true,disableEmote:true})})
 Transform.create(sun,{position:Vector3.create(center-8,floorY+13,center-10)})
 LightSource.create(sun,{type:{$case:'point',point:{}},intensity:1450,range:36,color:sunlightBase,shadow:true})
 AssetLoad.create(engine.addEntity(),{assets:['main_menu','chrome','animus2','animus','hit'].map(x=>'assets/audio/'+x+'.ogg')})
 const syncSound=nativeAudio()
 const bossLight=engine.addEntity()
 Transform.create(bossLight)
 LightSource.create(bossLight,{type:{$case:'point',point:{}},active:false,intensity:6,range:3.5,color:heartColor})
 const haloEntity=engine.addEntity()
 MeshRenderer.setPlane(haloEntity)
 Billboard.create(haloEntity)
 Transform.create(haloEntity)
 const haloTexture=Material.Texture.Common({src:'assets/fx/glow.png'})
 let previousTint=''
 function halo(p:Point,diameter:number,tint:string){
   const id=haloEntity
   Transform.createOrReplace(id,{position:Vector3.create(center+unit*p.x,floorY+unit*p.y,center+unit*p.z),scale:Vector3.create(diameter*unit,diameter*unit,diameter*unit)})
   if(previousTint===tint)return
   previousTint=tint
   const c=Color3.fromHexString(tint)
   Material.setPbrMaterial(id,{texture:haloTexture,albedoColor:Color4.create(c.r,c.g,c.b,.14),castShadows:false,roughness:1,metallic:0,transparencyMode:MaterialTransparencyMode.MTM_ALPHA_BLEND})
 }
 const title=engine.addEntity()
 Transform.create(title);Billboard.create(title)
 showCubeUI()
 let elapsed=1
 engine.addSystem(dt=>{
   const keys=readInput()
   if(keys.length>0&&dt>1/30){
     advance(dt)
     advance(0,keys)
   }else{
     advance(dt,keys)
   }
   syncSound();elapsed+=dt
   if(elapsed<1/30)return
   elapsed=0
   const art:ArtFrame=artFrame()
   draw(art)
   if(game.state===game.GameState.Menu){
     if(!TextShape.has(title))TextShape.create(title,{text:'RHYTHM CUBE\nTHE MONOLITH',fontSize:7,textColor:Color4.create(.96,.94,.90,1)})
     Transform.getMutable(title).position=Vector3.create(center,floorY+unit*(6.5+.09*Math.sin(game.audio.music_time()*2.5)),center)
   }else if(TextShape.has(title))TextShape.deleteFrom(title)
   updateCamera(seat,art)
   const mode=art.subMode??game.subMode
   const finale=mode==='Finale',finisher=mode==='Finisher'
   const travelling=['Path','Spiral','WaveMorph','LivingBridge','CloudHop','Bridge'].includes(mode)
   const finaleProgress=finale?Math.max(0,Math.min(1,art.finaleProgress??0)):0
   const anchor=art.bossAnchor
   const bl=LightSource.getMutable(bossLight)
   bl.active=!!anchor&&mode!=='Menu'
   const tint=finale||finisher?'#ffe3a8':actTints[art.world??0]??actTints[0]
   const diameter=finale?2.2+1.6*finaleProgress:travelling||mode==='Intro'?1.5:finisher?2.5:1.9
   halo(anchor??game.player.currentPos,bl.active?diameter:0,tint)
   if(anchor&&bl.active){
     Transform.getMutable(bossLight).position=Vector3.create(center+unit*anchor.x,floorY+unit*Math.max(1.4,anchor.y),center+unit*anchor.z)
     const boss:BossLightState|undefined=game.currentLevel?.get_boss_base()
     const healthLoss=boss?.health!==undefined&&boss.maxHealth!==undefined&&boss.maxHealth>0
       ?unitRatio(1-boss.health/boss.maxHealth):0
     const damage=unitRatio(boss?.damageRatio,healthLoss),recoil=unitRatio(boss?.hitRecoil)
     const pulse=finale?4*finaleProgress:unitRatio(art.beat)
     bl.intensity=Math.min(18,6+6*damage+6*recoil+pulse)
     bl.range=3.5+2*Math.max(damage,finaleProgress)
   }
   const sunlight=LightSource.getMutable(sun)
   const k=art.light
   sunlight.color=k?Color3.create(
     .86*sunlightBase.r+.14*Math.min(1,k.x),
     .86*sunlightBase.g+.14*Math.min(1,k.y),
     .86*sunlightBase.b+.14*Math.min(1,k.z)
   ):sunlightBase
   sunlight.intensity=finale?1500+300*finaleProgress:1450
 })
}

