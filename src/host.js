/** Engine-independent values used by both the SDK7 presentation and the local preview. */
export const PI=Math.PI
export const sin=Math.sin
export const cos=Math.cos
export const abs=Math.abs
export const min=Math.min
export const max=Math.max
export const floor=Math.floor
export const round=Math.round
export const sqrt=Math.sqrt
export const exp=Math.exp
export const sqr=n=>n*n
export function random_point_inside_unit_circle(){
 const a=random_range(0,2*PI), r=Math.sqrt(random_range(0,1))
 return float2(Math.cos(a)*r,Math.sin(a)*r)
}
export function random_unit_vector(){
 const a=random_range(0,2*PI), y=random_range(-1,1), r=Math.sqrt(1-y*y)
 return float3(Math.cos(a)*r,y,Math.sin(a)*r)
}
export const int=Math.trunc
export const float=Number
export const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
export const saturate=n=>clamp(n,0,1)
export const smoothstep=n=>n*n*(3-2*n)
function vector(dim,x=0,y=0,z=0,w=0){return {dim,x,y,z:dim>2?z:0,w:dim>3?w:0}}
export const float2=(x=0,y=x)=>vector(2,x,y)
export const float3=(x=0,y=x,z=x)=>vector(3,x,y,z)
export const float4=(x=0,y=x,z=x,w=x)=>vector(4,x,y,z,w)
export const int2=float2
export const quat4=v=>v
export const copyValue=v=>v&&v.dim?{...v}:v
export function add(a,b){
  if(typeof a==='number'&&typeof b==='number')return a + b
  const v=typeof a==='object'?a:b
  return vector(v.dim,(a.x??a) + (b.x??b), (a.y??a) + (b.y??b), (a.z??a) + (b.z??b), (a.w??a) + (b.w??b))
}
export function sub(a,b){
  if(typeof a==='number'&&typeof b==='number')return a - b
  const v=typeof a==='object'?a:b
  return vector(v.dim,(a.x??a) - (b.x??b), (a.y??a) - (b.y??b), (a.z??a) - (b.z??b), (a.w??a) - (b.w??b))
}
export function mul(a,b){
  if(typeof a==='number'&&typeof b==='number')return a * b
  const v=typeof a==='object'?a:b
  return vector(v.dim,(a.x??a) * (b.x??b), (a.y??a) * (b.y??b), (a.z??a) * (b.z??b), (a.w??a) * (b.w??b))
}
export function div(a,b){
  if(typeof a==='number'&&typeof b==='number')return a / b
  const v=typeof a==='object'?a:b
  return vector(v.dim,(a.x??a) / (b.x??b), (a.y??a) / (b.y??b), (a.z??a) / (b.z??b), (a.w??a) / (b.w??b))
}
export function lerp(a,b,t){
 if(typeof a==='number')return a+(b-a)*t
 return vector(a.dim,a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t,a.w+(b.w-a.w)*t)
}
export const length=v=>v.dim?Math.hypot(v.x,v.y,v.z,v.w):v.length
export const normalize=v=>div(v,length(v)||1)
export function* range(start,end){if(end===undefined){end=start;start=0}for(let i=start;i<end;i++)yield i}
export function typedArray(make){const a=[];a.make=make;return a}
export function resize(a,n){while(a.length<n)a.push(a.make());a.length=n}
export const clear=a=>{a.length=0}
export const push=(a,x)=>a.push(x)
let seed=0
export const set_random_seed=n=>{seed=n>>>0}
export function random_range(a,b){
 if(typeof a==='object')return vector(a.dim,random_range(a.x,b.x),random_range(a.y,b.y),random_range(a.z,b.z),a.w)
 seed=(Math.imul(seed,1664525)+1013904223)>>>0
 return a+(b-a)*seed/4294967296
}
export const deadNode={isAlive:false}
export const virtualCamera={isAlive:true}
export const cubes=new Set()
export const camera={position:float3(),target:float3(),fov:42,color:float3(1),light:float3(0,-1,0)}
export function create_cube(p,s){
 const n={isAlive:true,worldPosition:copyValue(p),localScale:copyValue(s),localRotation:float3(),Mesh:{color:float4(1)}}
 cubes.add(n);return n
}
export function remove_node(n){if(n&&n.isAlive){n.isAlive=false;cubes.delete(n)}}
export const set_position=(n,p)=>{n.worldPosition=p}
export const set_scale=(n,s)=>{n.localScale=s}
export const set_light_color=v=>{camera.color=v}
export const set_light_direction=v=>{camera.light=v}
export const set_3d_camera_fov_degrees=f=>{camera.fov=f}
export const set_3d_camera_look=(p,t)=>{camera.position=p;camera.target=t}
export const show_mouse_cursor=()=>{}
let time=0,delta=0
export const hostKeys=[]
export const get_time=()=>time
export const get_delta_time=()=>delta
export function tickHost(dt,keys){delta=dt;time+=dt;hostKeys.splice(0,hostKeys.length,...keys)}
export const audioEvents=[]
export const request_sound=path=>'assets/audio/'+path.split('/').pop().split('.')[0].toLowerCase().replace('с','c')+'.ogg'
let nextHandle=0
export function play_sound(path, offset = 0, volume){const id=++nextHandle;audioEvents.push({kind:'play',id,path,offset,volume,emittedAt:time});return id}
export function stop(id,seconds=0){audioEvents.push({kind:'stop',id,seconds,emittedAt:time})}
export function pause(id,paused){audioEvents.push({kind:'pause',id,paused,emittedAt:time})}
export function set_volume(id,volume,seconds=0){audioEvents.push({kind:'volume',id,volume,seconds,emittedAt:time})}


export class AudioManager {
    musicHandle = 0
    outgoingHandle = 0
    outgoingStart = 0
    outgoingUntil = 0
    outgoingStartGain = 0
    musicPath = ''
    currentMusicId = ''
    musicLength = 0
    musicLoopStart = 0
    musicStartTime = 0
    musicVolume = 1
    sfxVolume = 1
    musicPaused = false
    musicLoop = true
    pauseStartTime = 0
    fadeInStart = 0
    fadeInEnd = 0
    get musicActive() { return this.musicHandle !== 0 }

    fade_in_gain(now) {
        return this.fadeInEnd > this.fadeInStart
            ? saturate((now - this.fadeInStart) / (this.fadeInEnd - this.fadeInStart)) : 1
    }

    init() { this.hitSoundId = request_sound('assets/hit.wav') }

    start_voice(path, length, offset, fadeIn) {
        this.musicPath = path
        this.currentMusicId = request_sound(path)
        this.musicLength = length
        this.musicLoopStart = offset
        this.musicStartTime = get_time() - offset
        this.musicPaused = false
        this.fadeInStart = get_time()
        this.fadeInEnd = this.fadeInStart + fadeIn
        this.musicHandle = play_sound(this.currentMusicId, offset, fadeIn ? 0 : this.musicVolume)
        if (fadeIn) set_volume(this.musicHandle, 0)
        set_volume(this.musicHandle, this.musicVolume, fadeIn)
    }

    play_music(path, fadeIn, length, startOffset = 0) {
        this.stop_music()
        this.start_voice(path, length, startOffset, fadeIn)
    }

    crossfade_music(path, length, startOffset = 0, fadeDuration = 2.0) {
        this.stop_music(fadeDuration)
        this.start_voice(path, length, startOffset, fadeDuration)
    }

    stop_music(fadeDuration = 0) {
        if (this.outgoingHandle) stop(this.outgoingHandle)
        this.outgoingHandle = 0
        if (this.musicHandle) {
            if (fadeDuration > 0 && !this.musicPaused) {
                this.outgoingHandle = this.musicHandle
                this.outgoingStart = get_time()
                this.outgoingUntil = this.outgoingStart + fadeDuration
                this.outgoingStartGain = this.fade_in_gain(this.outgoingStart)
                set_volume(this.outgoingHandle, 0, fadeDuration)
            } else stop(this.musicHandle)
        }
        this.musicHandle = 0
        this.musicPaused = false
    }

    pause_music(paused) {
        if (this.musicPaused === paused) return
        const now = get_time()
        if (paused) {
            this.collect_outgoing()
            this.pauseStartTime = now
        } else {
            const elapsed = now - this.pauseStartTime
            this.musicStartTime += elapsed
            this.outgoingStart += elapsed
            this.outgoingUntil += elapsed
            this.fadeInStart += elapsed
            this.fadeInEnd += elapsed
        }
        this.musicPaused = paused
        // Both adapters suspend playback and their existing gain automation on this event.
        for (const id of [this.musicHandle, this.outgoingHandle]) if (id) pause(id, paused)
    }

    collect_outgoing() {
        if (this.outgoingHandle && get_time() >= this.outgoingUntil - 1e-10) {
            stop(this.outgoingHandle)
            this.outgoingHandle = 0
        }
    }

    update_music_loop() {
        if (this.musicPaused) return false
        this.collect_outgoing()
        if (!this.musicActive || !this.musicLoop || this.music_time() < this.musicLength) return false
        const overshoot = (this.music_time() - this.musicLength) % (this.musicLength - this.musicLoopStart)
        stop(this.musicHandle)
        this.musicStartTime = get_time() - this.musicLoopStart - overshoot
        this.fadeInStart = this.fadeInEnd = get_time()
        this.musicHandle = play_sound(this.currentMusicId, this.musicLoopStart + overshoot, this.musicVolume)
        set_volume(this.musicHandle, this.musicVolume)
        return true
    }

    music_time() { return (this.musicPaused ? this.pauseStartTime : get_time()) - this.musicStartTime }
    set_music_volume(value) {
        this.musicVolume = saturate(value)
        const now = this.musicPaused ? this.pauseStartTime : get_time()
        if (this.musicActive) {
            set_volume(this.musicHandle, this.musicVolume * this.fade_in_gain(now))
            if (now < this.fadeInEnd) set_volume(this.musicHandle, this.musicVolume, this.fadeInEnd - now)
        }
        if (this.outgoingHandle) {
            const remaining = Math.max(0, this.outgoingUntil - now)
            const fraction = remaining / (this.outgoingUntil - this.outgoingStart)
            set_volume(this.outgoingHandle, this.musicVolume * this.outgoingStartGain * fraction)
            if (remaining > 0) set_volume(this.outgoingHandle, 0, remaining)
        }
    }
    set_sfx_volume(value) { this.sfxVolume = saturate(value) }
    click(gain) { set_volume(play_sound(this.hitSoundId), this.sfxVolume * gain) }
    emit_sfx(sfx, gain) {
        audioEvents.push({ kind: 'sfx', sfx, gain: this.sfxVolume * gain, emittedAt: get_time() })
        this.click(gain)
    }
    play_hit() { this.emit_sfx('hit', .55) }
    play_perfect() { this.emit_sfx('perfect', .70) }
    play_shatter() { this.emit_sfx('shatter', .88) }
    play_stage_break() { this.emit_sfx('stage_break', 1) }
    play_slam() { this.emit_sfx('slam', .94) }
    play_damage() { this.emit_sfx('damage', .75) }
    play_miss() { this.emit_sfx('miss', .14) }
    play_phase() { this.emit_sfx('phase', .42) }
}

export class UIManager{
 settings=false
 screen='Menu'
 title='';subtitle='';titleTime=0
 highlight=0;zone=0
 init(){}
 show_hud(){this.screen='Playing';this.settings=false}
 show_main_menu(){this.screen='Menu';this.settings=false;this.titleTime=0}
 show_pause(){this.screen='Paused'}
 hide_pause(){this.screen='Playing'}
 show_stats(){this.screen='Stats'}
 show_game_over(){this.screen='GameOver'}
 show_victory(){this.screen='Victory'}
 show_settings(){this.settings=true}
 hide_settings(){this.settings=false}
 show_title_card(title,subtitle,seconds){this.title=title;this.subtitle=subtitle;this.titleTime=seconds}
 update_title_card(dt){this.titleTime=Math.max(0,this.titleTime-dt)}
 update_hud(player,level,total,highlight){this.highlight=highlight}
 update_menu_labels(cam,time,zone){this.zone=zone}
 update_volume_readouts(){}
 update_screen_anims(){}
}
