import {AudioSource,engine,Entity,Transform} from '@dcl/sdk/ecs'
import {audioEvents,get_time} from './host.js'

type Voice={
 entity:Entity;gain:number;from:number;to:number;fade:number;duration:number
 expires:number;stopAfter:boolean;offset:number;start:number;paused:boolean;pauseAt:number;clearCursorNext:boolean
}
function fadeGain(v:Voice,at:number){
 const t=v.duration?Math.min(1,Math.max(0,(at-v.fade)/v.duration)):1
 return t===1?v.to:v.from+(v.to-v.from)*t
}
export function nativeAudio(){
 const voices=new Map<number,Voice>()
 return ()=>{
  const now=get_time()
  // The SDK sends the final component once per update. Let each seek reach the renderer first.
  for(const v of voices.values()){
    if(v.clearCursorNext){
      AudioSource.getMutable(v.entity).currentTime=undefined
      v.clearCursorNext=false
    }
  }
  for(const e of audioEvents.splice(0)){
    // The paired play event supplies the SDK sound for each semantic effect.
    if(e.kind==='sfx')continue
    if(e.kind==='play'){
      const entity=engine.addEntity()
      const lag=e.emittedAt!==undefined?Math.max(0,now-e.emittedAt):0
      const startAt=(e.offset||0)+lag
      // Start silent until this batch's gain commands have been applied. The envelope
      // still defaults to unity for an ordinary play with no volume command.
      Transform.create(entity)
      AudioSource.create(entity,{audioClipUrl:e.path,playing:true,global:true,volume:0,
        ...(startAt>0.005?{currentTime:startAt}:{})})
      voices.set(e.id,{entity,gain:0,from:1,to:1,fade:now,duration:0,
        expires:e.path.endsWith('/hit.ogg')?now+1.5:Infinity,stopAfter:false,offset:startAt,start:now,
        paused:false,pauseAt:0,clearCursorNext:startAt>0.005})
      continue
    }
    const v=voices.get(e.id);if(!v)continue
    if(e.kind==='pause'){
      if(e.paused===v.paused)continue
      const a=AudioSource.getMutable(v.entity)
      if(e.paused){
        v.offset+=now-v.start;v.pauseAt=now
        if(v.clearCursorNext){a.currentTime=undefined;v.clearCursorNext=false}
        a.playing=false
      }else{
        v.fade+=now-v.pauseAt;v.expires+=now-v.pauseAt;v.start=now
        a.currentTime=v.offset;v.clearCursorNext=true;a.playing=true
      }
      v.paused=e.paused;continue
    }
    // A stopped handle belongs to its outgoing tail until it reaches silence.
    if(v.stopAfter&&e.kind==='volume')continue
    const emittedAt=e.emittedAt??now
    v.from=fadeGain(v,v.paused?v.pauseAt:emittedAt);v.to=e.kind==='stop'?0:e.volume;v.fade=emittedAt
    v.duration=Math.max(0,e.seconds||0)
    v.stopAfter=e.kind==='stop'
  }
  for(const [id,v] of voices){
    const at=v.paused?v.pauseAt:now
    const volume=fadeGain(v,at)
    if(volume!==v.gain){
      AudioSource.getMutable(v.entity).volume=volume
      v.gain=volume
    }
    if(at>=v.expires||v.stopAfter&&at>=v.fade+v.duration){engine.removeEntity(v.entity);voices.delete(id)}
  }
 }
}

