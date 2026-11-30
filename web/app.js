import * as T from 'three'
import {artFrame} from '../src/world-art.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {game,boot,advance,snapshot,action,audioEvents} from '../src/session.js'
import {get_time} from '../src/host.js'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
const el=id=>document.getElementById(id)
const renderer=new T.WebGLRenderer({canvas:el('world'),antialias:true,powerPreference:'high-performance'})
renderer.setPixelRatio(Math.min(devicePixelRatio,1.45))
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
renderer.toneMapping=T.NeutralToneMapping;renderer.toneMappingExposure=1.0
const scene=new T.Scene(),cam=new T.PerspectiveCamera(42,1,.1,210)
const sky=new T.HemisphereLight(0xdde7f3,0x2a2d35,.84),sun=new T.DirectionalLight(0xfff3de,2.2)
sun.position.set(-8,22,-13)
const rim=new T.DirectionalLight(0xe5e8ec,.32);rim.position.set(-9,5,13)
scene.add(sky,sun,sun.target,rim);sun.castShadow=true
const bossLamp=new T.PointLight(0xf2c26b,4,7)
scene.add(bossLamp)
Object.assign(sun.shadow.camera,{left:-21,right:21,top:21,bottom:-21,near:1,far:95})
sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.00032;sun.shadow.normalBias=.022
const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
const studio=pmrem.fromScene(room,.055);scene.environment=studio.texture;scene.environmentIntensity=.12
room.dispose();pmrem.dispose()
const block=new RoundedBoxGeometry(1,1,1,1,.05),plain=new T.BoxGeometry()
const ground=new T.Mesh(plain,new T.MeshStandardMaterial({roughness:.97,metalness:.03,emissiveIntensity:.65}))
ground.receiveShadow=true;scene.add(ground)
const fog=new T.FogExp2(0x101319,.0135);scene.fog=fog
const target=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:2})
const composer=new EffectComposer(renderer,target)
composer.addPass(new RenderPass(scene,cam))
const bloom=new UnrealBloomPass(new T.Vector2(1,1),0.065,0.14,1.12)
composer.addPass(bloom)
composer.addPass(new OutputPass())
function batch(geometry,material){
 // Keep arena pieces crisp while the horizon ground fades into the sky.
 material.fog=false
 const mesh=new T.InstancedMesh(geometry,material,2400)
 mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true
 mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(mesh);return mesh
}
const parts={
 hero:batch(new RoundedBoxGeometry(1,1,1,2,.035),new T.MeshStandardMaterial({roughness:0.50,metalness:0.0})),
 stone:batch(plain,new T.MeshStandardMaterial({roughness:0.90,metalness:0.0})),
 enamel:batch(block,new T.MeshStandardMaterial({roughness:0.72,metalness:0.04})),
 metal:batch(block,new T.MeshStandardMaterial({roughness:0.42,metalness:0.35})),
 signal:batch(block,new T.MeshBasicMaterial()),
 light:batch(block,new T.MeshBasicMaterial())
}
const pose=new T.Object3D(),color=new T.Color()
const unit=value=>Math.max(0,Math.min(1,Number.isFinite(value)?value:0))
const amber=new T.Color(0xf2c26b),ivory=new T.Color(0xffefcf)
function lightBoss(art,s){
 const beat=unit(s.beatHighlight??art.beat)
 let anchor=art.bossAnchor
 bossLamp.color.copy(amber)
 bossLamp.distance=7
 bossLamp.intensity=3+beat
 switch(s.subMode??art.subMode){
   case 'Intro':
   case 'WaveMorph':
     anchor=anchor??art.aim
     bossLamp.color.lerp(ivory,.28)
     break
   case 'Path':
   case 'Spiral':
   case 'LivingBridge':
   case 'CloudHop':
     anchor=art.beaconAnchor??anchor??art.aim
     bossLamp.color.lerp(ivory,.35+.25*unit(s.transitionProgress))
     bossLamp.distance=10
     bossLamp.intensity=4+2*beat
     break
   case 'Finisher':
     anchor=anchor??art.aim
     bossLamp.intensity=5+4*unit(s.finisherProgress)+beat
     break
   case 'Finale':
     anchor=game.finaleOrigin??anchor??art.aim
     bossLamp.color.lerp(ivory,.4)
     bossLamp.distance=15
     bossLamp.intensity=8+2*Math.cos((game.finaleTimer??0)*2.4)
     break
   case 'Battle':
     break
   default:
     anchor=null
 }
 bossLamp.visible=!!anchor
 if(anchor)bossLamp.position.set(anchor.x,anchor.y??1.4,-anchor.z)
}
function drawWorld(s){
 const art=artFrame(),counts={hero:0,stone:0,enamel:0,metal:0,signal:0,light:0}
 fog.color.setHex(art.floorColor??0x101319);renderer.setClearColor(fog.color)
 for(const n of art.nodes){
   const p=n.worldPosition,s=n.localScale,c=n.Mesh.color,q=n.localRotation
   if(n===art.ground){
     ground.position.set(p.x,p.y,-p.z);ground.scale.set(620,s.y,620)
     ground.material.color.copy(fog.color).multiplyScalar(.35)
     ground.material.emissive.copy(fog.color)
     continue
   }
   const key=Object.hasOwn(parts,n.surface)?n.surface:'enamel',mesh=parts[key],idx=counts[key]
   if(idx>=mesh.instanceMatrix.count)continue
   counts[key]++
   pose.position.set(p.x,p.y,-p.z);pose.scale.set(s.x,s.y,s.z);pose.rotation.set(-q.x,-q.y,q.z)
   pose.updateMatrix();mesh.setMatrixAt(idx,pose.matrix)
   color.setRGB(Math.min(c.x,1.12),Math.min(c.y,1.12),Math.min(c.z,1.12),T.SRGBColorSpace)
   if((key==='signal'||key==='light')&&(color.b>color.g||color.g>color.r)){
     const brightness=Math.max(color.r,color.g,color.b)
     color.copy(key==='signal'?amber:ivory).multiplyScalar(brightness)
   }
   if(key==='light')color.multiplyScalar(1.18)
   if(key==='signal')color.multiplyScalar(1.06)
   mesh.setColorAt(idx,color)
 }
 for(const [key,mesh] of Object.entries(parts)){
  mesh.count=counts[key];mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
 }
 const p=art.eye,t=art.aim,k=art.light
 cam.position.set(p.x,p.y,-p.z);cam.lookAt(t.x,t.y,-t.z)
 cam.fov=2*Math.atan(Math.tan(art.fov*Math.PI/360)*Math.max(1,1.40/cam.aspect))*180/Math.PI
 cam.updateProjectionMatrix()
 const daylight=k?unit((k.x+k.y+k.z)/3):1
 sun.color.setHex(0xfff3de).multiplyScalar(.92+.08*daylight)
 lightBoss(art,s)
 composer.render(0)
}


let context,logicalSilence=false
const bufferCache=new Map(),voices=new Map()
function unlock(){
 if(!context){
   context=new AudioContext()
   for(const [key,str] of Object.entries(window.cubeSounds??{})){
     const arr=Uint8Array.from(atob(str),c=>c.charCodeAt(0))
     bufferCache.set(key,context.decodeAudioData(arr.buffer))
   }
 }
 if(context.state==='suspended')context.resume().catch(()=>{})
 if(logicalSilence&&game.audio&&game.currentLevel){
   logicalSilence=false
   const offset=game.currentLevel.get_music_offset?.()||0
   game.audio.play_music(game.currentLevel.get_music_path(),.12,game.currentLevel.get_music_length(),offset)
 }
}
function stopSource(v){if(v.source){v.source.onended=null;try{v.source.stop()}catch{}v.source.disconnect();v.source=null}}
function removeVoice(v){
 v.generation++
 stopSource(v);v.gain.disconnect();voices.delete(v.id)
}
async function startSource(v){
 const generation=++v.generation
 let buffer
 try{buffer=await bufferCache.get(v.path)}catch{}
 if(v.paused||v.generation!==generation)return
 if(!buffer){removeVoice(v);return}
 const at=context.currentTime,offset=v.offset+Math.max(0,at-v.anchor)
 if(offset>=buffer.duration||v.stopAfter&&at>=v.fadeAt+v.duration){removeVoice(v);return}
 const src=context.createBufferSource();src.buffer=buffer;src.connect(v.gain);v.source=src
 src.onended=()=>{if(v.source===src){voices.delete(v.id);src.disconnect();v.gain.disconnect()}}
 src.start(0,offset)
}
function gainAt(v,now){
 if(!v.duration)return v.to
 if(v.paused)return v.from
 const t=unit((now-v.fadeAt)/v.duration)
 return v.from+(v.to-v.from)*t
}
function scheduleGain(v,now){
 const param=v.gain.gain
 param.cancelScheduledValues(now)
 param.setValueAtTime(gainAt(v,now),now)
 const end=v.fadeAt+v.duration
 if(!v.paused&&end>now)param.linearRampToValueAtTime(v.to,end)
}
// Each layer has a short attack and decays to silence on the audio clock.
function playLayer(source,at,duration,peak,attack,filter){
 const envelope=context.createGain()
 const end=at+duration
 envelope.gain.setValueAtTime(0,at)
 envelope.gain.linearRampToValueAtTime(peak,at+attack)
 envelope.gain.exponentialRampToValueAtTime(peak*.001,end-.003)
 envelope.gain.linearRampToValueAtTime(0,end)
 if(filter){source.connect(filter);filter.connect(envelope)}
 else source.connect(envelope)
 envelope.connect(context.destination)
 source.onended=()=>{source.disconnect();filter?.disconnect();envelope.disconnect()}
 source.start(at)
 source.stop(end)
}
function tone(at,type,hz,endHz,duration,peak,attack=.003){
 const osc=context.createOscillator()
 osc.type=type
 osc.frequency.setValueAtTime(hz,at)
 if(endHz!==hz)osc.frequency.exponentialRampToValueAtTime(endHz,at+duration)
 playLayer(osc,at,duration,peak,attack)
}
let noiseBuffer
function noise(at,hz,q,duration,peak){
 if(!noiseBuffer){
   noiseBuffer=context.createBuffer(1,Math.ceil(context.sampleRate*.3),context.sampleRate)
   const samples=noiseBuffer.getChannelData(0)
   for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1
 }
 const source=context.createBufferSource(),filter=context.createBiquadFilter()
 source.buffer=noiseBuffer
 filter.type='bandpass'
 filter.frequency.value=hz
 filter.Q.value=q
 playLayer(source,at,duration,peak,.002,filter)
}
function strikeClick(at,gain){
 tone(at,'triangle',1460,880,.055,.20*gain)
 tone(at,'sine',2370,2090,.035,.075*gain)
}
const accents={
 hit(at,gain){
   strikeClick(at,gain)
   tone(at,'sine',112,54,.15,.22*gain)
 },
 perfect(at,gain){
   strikeClick(at,gain*.8)
   tone(at,'sine',880,880,.34,.19*gain)
   tone(at+.009,'sine',1320,1320,.42,.13*gain)
 },
 shatter(at,gain){
   noise(at,3900,.85,.11,.44*gain)
   tone(at,'sine',100,36,.48,.43*gain)
   for(const [i,hz] of [1175,1480,1760,2349].entries()){
     tone(at+i*.033,'triangle',hz,hz*1.006,.28,.13*gain)
   }
 },
 stage_break(at,gain){
   tone(at,'sine',85,33,.88,.44*gain)
   tone(at,'sawtooth',98,65.4,.48,.105*gain,.04)
   for(const hz of [523.25,659.25,784,1046.5]){
     tone(at+.045,'triangle',hz,hz,.94,.085*gain,.15)
   }
 },
 slam(at,gain){
   noise(at,260,.65,.22,.65*gain)
   tone(at,'sine',75,32,.43,.48*gain)
 },
 damage(at,gain){
   noise(at,860,1.1,.10,.46*gain)
   tone(at,'triangle',151,63,.19,.26*gain)
   tone(at,'triangle',160,70,.15,.18*gain)
 },
 miss(at,gain){
   tone(at,'triangle',370,220,.065,.17*gain)
 },
 phase(at,gain){
   tone(at,'sine',440,440,.30,.15*gain)
   tone(at+.06,'sine',660,660,.38,.13*gain)
 }
}
function sound(){
 const now=context?.currentTime
 const events=audioEvents.splice(0)
 const semanticTicks=new Set()
 for(const e of events){
   if(e.kind!=='sfx'||!Object.hasOwn(accents,e.sfx))continue
   semanticTicks.add(e.emittedAt)
   // AudioManager applies the SFX volume before emitting the accent.
   const gain=unit(e.gain??game.audio?.sfxVolume??1)
   if(context?.state==='running'&&gain>0)accents[e.sfx](now,gain)
 }
 for(const e of events){
   if(!context){logicalSilence=true;continue}
   // A slow frame can deliver several events together. Keep their game-time spacing.
   const lag=e.emittedAt!==undefined?Math.max(0,get_time()-e.emittedAt):0
   const at=now-lag
   if(e.kind==='play'){
     // The SDK fallback can precede its semantic event within the same tick.
     if(e.path==='assets/audio/hit.ogg'&&semanticTicks.has(e.emittedAt))continue
     const gain=context.createGain();gain.connect(context.destination)
     const v={id:e.id,path:e.path,gain,source:null,offset:e.offset||0,anchor:at,paused:false,generation:0,
       from:1,to:1,fadeAt:at,duration:0,stopAfter:false}
     if(e.volume!==undefined){
       v.from=e.volume
       v.to=e.volume
       v.gain.gain.setValueAtTime(e.volume,now)
     }
     voices.set(e.id,v);startSource(v).catch(()=>{});continue
   }
   const v=voices.get(e.id);if(!v)continue
   if(e.kind==='volume'||e.kind==='stop'){
     v.from=gainAt(v,at);v.fadeAt=at
     v.stopAfter=e.kind==='stop';v.to=v.stopAfter?0:e.volume
     const defaultDuration=v.stopAfter&&!v.paused ? .005 : 0
     v.duration=Math.max(0,e.seconds||defaultDuration)
     scheduleGain(v,now)
   }else if(e.kind==='pause'){
     if(e.paused===v.paused)continue
     if(e.paused){
       v.from=gainAt(v,at);v.duration=Math.max(0,v.duration-Math.max(0,at-v.fadeAt))
       v.offset+=Math.max(0,at-v.anchor);v.paused=true;stopSource(v)
     }else{
       v.paused=false;v.anchor=at;startSource(v).catch(()=>{})
     }
     v.fadeAt=at;scheduleGain(v,now)
   }
 }
 // Gain automation and fade-out cleanup both follow the audio clock.
 for(const v of voices.values()){
   if(v.stopAfter&&(!v.duration||!v.paused&&context.currentTime>=v.fadeAt+v.duration))removeVoice(v)
 }
}
const keys={KeyW:17,ArrowUp:17,KeyS:31,ArrowDown:31,KeyA:30,ArrowLeft:30,KeyD:32,ArrowRight:32,Escape:1}
const shortcuts={Menu:'StartGame',GameOver:'Restart',Victory:'Restart',Paused:'Resume',Stats:'Continue'}
let last=performance.now(),queue=[],oldOverlay=''
function playing(s){
 return !s.settings&&(s.state==='Playing'||s.state==='Transition')
}
function cmd(command){unlock();action(command);sound();hud()}
document.addEventListener('click',e=>{
 const button=e.target.closest('button[data-act]')
 if(button)cmd(button.dataset.act)
})
const world=el('world'),touchStarts=new Map()
world.addEventListener('pointerdown',e=>{
 if(e.button!==0||!playing(snapshot()))return
 unlock()
 if(e.pointerType==='touch'){
   e.preventDefault()
   touchStarts.set(e.pointerId,{x:e.clientX,y:e.clientY,at:e.timeStamp})
   world.setPointerCapture(e.pointerId)
 }
})
world.addEventListener('pointerup',e=>{
 const start=touchStarts.get(e.pointerId)
 if(!start)return
 touchStarts.delete(e.pointerId)
 if(!playing(snapshot())||e.timeStamp<start.at)return
 const dx=e.clientX-start.x,dy=e.clientY-start.y
 if(Math.hypot(dx,dy)<28)return
 const key=Math.abs(dx)>Math.abs(dy) ? (dx<0?keys.KeyA:keys.KeyD) : (dy<0?keys.KeyW:keys.KeyS)
 queue.push({at:e.timeStamp,key})
})
for(const type of ['pointercancel','lostpointercapture'])
 world.addEventListener(type,e=>touchStarts.delete(e.pointerId))
window.addEventListener('keydown',e=>{
 if((e.code==='Enter'||e.code==='Space')&&e.target instanceof HTMLButtonElement)return
 const key=keys[e.code],quick=e.code==='Enter'||e.code==='KeyE'
 if(key===undefined&&!quick)return
 const s=snapshot()
 if(s.settings){
   if(e.code==='Escape'&&!e.repeat){e.preventDefault();cmd('CloseSettings')}
   return
 }
 const command=quick?shortcuts[s.state]:null
 if(!command&&(key===undefined||(key===57&&!playing(s))))return
 e.preventDefault()
 if(e.repeat)return
 if(command){cmd(command);return}
 unlock()
 queue.push({at:e.timeStamp,key})
})
function resize(){
 renderer.setSize(innerWidth,innerHeight,false)
 composer.setSize(innerWidth,innerHeight)
 cam.aspect=innerWidth/innerHeight
 cam.updateProjectionMatrix()
}
addEventListener('resize',resize)
const stages=[
 ['I','Pearl Wave'],['II','Ring Archipelago'],['III','Golden Caldera'],
 ['IV','Shadow Grove'],['V','Sky Sanctuary']
]
const transitions={
 Path:'The Winding Path',Spiral:'The Rising Spiral',LivingBridge:'The Living Bridge',WaveMorph:'The Living Wave',CloudHop:'The Cloud Ascent'
}
const cutscenes=new Set(['Intro','Spiral','Finale'])
const controls={
 Path:'WASD on beat · Follow the winding path',
 Spiral:'WASD on beat · Aerial resonance',
 LivingBridge:'WASD on beat · Switch lanes around falling obsidian',
 CloudHop:'WASD on beat · Ascend the cloud islands',
 Finisher:'WASD on beat · Shatter the Monolith',
 WaveMorph:'The living wave',Intro:'',Finale:''
}
const feedbackLabels={perfect:'Perfect',good:'Good',shatter:'Shatter Volley',chain:'Chain Break',miss:'Off-beat',hit:'Hit'}
const screens={
 Audio:{title:'Audio',actions:[['Back','CloseSettings']]},
 Paused:{title:'Paused',actions:[['Resume','Resume'],['Restart','Restart'],['Audio','OpenSettings'],['Main Menu','Quit']]},
 GameOver:{title:'Shattered',actions:[['Restart','Restart'],['Main Menu','Quit']]},
 Victory:{title:'The Monolith Unbound',actions:[['Play Again','Restart'],['Main Menu','Quit']]},
 Stats:{title:'Stage Cleared',actions:[['Continue','Continue'],['Main Menu','Quit']]}
}
function clockTime(value){
 const seconds=Number.isFinite(value)?Math.max(0,Math.floor(value)):0
 return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}
function setText(id,value){
 const node=el(id),text=String(value)
 if(node.textContent!==text)node.textContent=text
}
function warmInk(value,fallback){
 if(typeof value==='string'&&/^#[\da-f]{6}$/i.test(value)){
   const rgb=parseInt(value.slice(1),16),r=rgb>>16,g=(rgb>>8)&255,b=rgb&255
   if(r>=g&&g>=b&&r>=160)return value
 }
 return fallback
}
function showOverlay(s,act,time){
 const key=s.settings?'Audio':s.state,screen=screens[key]
 el('overlay').hidden=!screen
 if(screen){
   const settings=key==='Audio',summary=key==='Stats'||key==='Victory'
   el('audio-controls').hidden=!settings
   el('stats').hidden=!summary
   el('reached').hidden=settings||key==='Victory'
   if(settings){
     setText('music-mode',s.musicMode==='single'?'Single Track':'Synth Suite')
     setText('music-volume',(s.music??0)+'%')
     setText('sfx-volume',(s.effects??0)+'%')
   }else{
     setText('reached',act)
     if(summary){
       setText('time-label',key==='Victory'?'Clear Time':'Run Time')
       setText('stat-time',time)
       setText('stat-combo',s.best??0)
       setText('stat-perfects',s.perfects??0)
       setText('stat-shatters',s.shatters??0)
       const hits=s.hits??0,attempts=hits+(s.misses??0)
       setText('stat-accuracy',Math.round(s.accuracy??(attempts?100*hits/attempts:0))+'%')
     }
   }
   if(oldOverlay!==key){
     setText('overlay-title',screen.title)
     el('actions').replaceChildren(...screen.actions.map(([label,command],i)=>{
       const button=document.createElement('button')
       button.dataset.act=command
       button.textContent=label
       if(i===0)button.className='primary'
       return button
     }))
   }
 }
 oldOverlay=key
}
function hud(s=snapshot()){
 const active=playing(s),mode=s.subMode,menu=(s.state??'Menu')==='Menu'&&!s.settings
 const [label,world]=stages[(s.level??s.phase??1)-1]??stages[0]
 const act=(s.actLabel||label)+' · '+(s.world||world)
 const time=clockTime(s.runTime)
 const transition=transitions[mode]?(s.transitionName||transitions[mode]):''
 el('hud').style.setProperty('--bars',active&&cutscenes.has(mode)?unit(s.cutsceneBars):0)
 el('damage-flash').style.opacity=active?Math.min(1,s.playerHurtFlash??0):0
 el('menu').hidden=!menu
 for(const id of ['left','level','vitals','rhythm'])el(id).hidden=!active
 if(active){
   const combo=s.combo??0
   setText('combo',combo)
   el('combo').style.fontSize=Math.max(24,Math.min(64,(s.comboSize??42)*Math.min(.9,innerHeight/900)))+'px'
   el('combo').style.color=warmInk(s.comboColor,combo>=4?'#e8bc6a':'#f4efe4')
   const maximum=s.maxHealth>0?s.maxHealth:100,health=unit((s.health??maximum)/maximum)
   const phaseTitle=mode==='Finisher'?'Final Resonance':transition||act
   setText('boss-title',s.boss||'The Monolith')
   setText('boss-caption',phaseTitle)
   el('boss-fill').style.transform='scaleX('+health+')'
   const rail=el('boss-rail')
   rail.classList.toggle('struck',(s.bossHitPulse??0)>.1)
   rail.setAttribute('aria-valuenow',Math.round(100*health))
   rail.setAttribute('aria-valuetext',phaseTitle+(s.bossForm?' · '+s.bossForm:'')+' · '+Math.round(100*health)+'%')
   const pips=el('stages').children
   for(let i=0;i<pips.length;i++)pips[i].classList.toggle('filled',i<(s.level??1))
   const hearts=el('hearts'),hp=Math.max(0,Math.min(5,s.hp??5))
   hearts.setAttribute('aria-label','Health '+hp+' of 5')
   for(let i=0;i<hearts.children.length;i++)hearts.children[i].classList.toggle('empty',i>=hp)
   setText('run-time',time)
   const bar=el('beat-bar')
   bar.style.setProperty('--tick',50*unit(s.beatProgress)+'%')
   bar.style.setProperty('--pulse',unit(s.beatHighlight))
   const feedback=feedbackLabels[s.timingKind],recent=s.timingAge>=0&&s.timingAge<.6
   el('feedback').hidden=!recent||!feedback
   el('feedback').classList.toggle('muted',s.timingKind==='miss'||s.timingKind==='hit')
   setText('feedback',feedback||'')
   setText('mode-help',controls[mode]??'WASD · Step on beat')
   const cue=mode==='Intro'?'The Monolith':mode==='Finisher'?'Final Resonance':
     unit(s.transitionProgress)<.25?transition:''
   const headline=s.banner||s.title||cue
   const sub=s.banner?s.bannerSub:s.title?s.subtitle:''
   if(headline!==el('banner-text').textContent){
     const banner=el('event-banner')
     banner.hidden=!headline
     if(headline)banner.animate([{opacity:0},{opacity:1}],{duration:180})
   }
   setText('banner-text',headline)
   setText('banner-sub',sub||'')
   el('event-banner').hidden=!headline
 }else{
   el('event-banner').hidden=true
 }
 showOverlay(s,act,time)
}
boot();sound();resize()
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){
   if(snapshot().state==='Playing'){action('Pause');sound()}
   context?.suspend().catch(()=>{})
 }else{
   context?.resume().catch(()=>{})
 }
 last=performance.now()
 queue.length=0
 touchStarts.clear()
})
function frame(t){
 if(!document.hidden){
   let from=last
   let consumed=0
   if(queue.length>1)queue.sort((a,b)=>a.at-b.at)
   for(const e of queue){
     if(e.at>t)break
     const at=Math.max(from,e.at)
     const step=(at-from)/1000
     if(step>0)advance(step)
     advance(0,[e.key]);from=at;consumed++
   }
   queue.splice(0,consumed)
   advance(Math.max(0,(t-from)/1000));sound()
   const s=snapshot();drawWorld(s);hud(s)
 }
 last=Math.max(last,t);requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

