import * as game from './gameplay.js'
import {camera, get_time} from './host.js'
import {clamp, mix, smooth, tint, worlds, biomeProgress, phaseTile, phaseWeights} from './world-phases.js'
import {bossFigure} from './world-scenery.js'
import {biomeScenery} from './world-biomes.js'

const N = 22, HALF = 11, GOLD = 0xf2be5c, IVORY = 0xf3ede1, SUN = 0xffe4a0
const SUNLIT_GOLD = 0xf3ca6e, PALE_GOLD = 0xf4ddaa, ALABASTER = 0xf7f4ec, SAFE_IVORY = 0xe4dfd3
const NODE_LIMIT = 1314
const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback
const stage = n => Math.max(0, Math.min(4, Math.trunc(finite(n))))
const hash = n => { const v = Math.sin(n * 127.1 + 74.7) * 43758.5453; return v - Math.floor(v) }
const tileId = (gx, gz) => gx * N + gz
const tiles = Array.from({length: N*N}, (_, i) => {
  const gx = Math.floor(i/N), gz = i%N, x = gx - HALF, z = gz - HALF
  const dx = gx - 10.5, dz = gz - 10.5
  return {i, x, z, r: Math.hypot(x, z), calderaRadius: Math.hypot(dx, dz),
    calderaTier: game.calderaTerrace(gx, gz), noise: hash(i), checker: (x+z)&1}
})
const tops = new Float64Array(tiles.length)
const pool = new Map(), visible = new Set()

// Preserve object identity for SDK entities and skip transform writes for resting debris.
function box(key, x, y, z, sx, sy, sz, color, surface = 'stone', ry = 0, rx = 0, rz = 0) {
  let n = pool.get(key)
  if (!n) {
    n = {key, isAlive:true, worldPosition:{}, localScale:{}, localRotation:{}, Mesh:{color:{}}}
    pool.set(key, n)
  }
  if (x !== n.x || y !== n.y || z !== n.z) {
    Object.assign(n.worldPosition, {x,y,z})
    Object.assign(n, {x,y,z})
  }
  if (sx !== n.sx || sy !== n.sy || sz !== n.sz) {
    Object.assign(n.localScale, {x:sx,y:sy,z:sz})
    Object.assign(n, {sx,sy,sz})
  }
  if (rx !== n.rx || ry !== n.ry || rz !== n.rz) {
    Object.assign(n.localRotation, {x:rx,y:ry,z:rz})
    Object.assign(n, {rx,ry,rz})
  }
  if (color !== n.color) {
    Object.assign(n.Mesh.color, {x:(color>>16)/255, y:((color>>8)&255)/255, z:(color&255)/255})
    n.color = color
  }
  n.surface = surface
  visible.add(n)
  return n
}
const cube = (key,x,y,z,size,color,surface='stone',yaw=0,pitch=0,roll=0) =>
  box(key,x,y,z,size,size,size,color,surface,yaw,pitch,roll)

// The fallback shoreline also supplies the destination shape before gameplay installs the next mask.
function island(tile) {
  const x = Math.abs(tile.x + .5), z = Math.abs(tile.z + .5)
  return ((x-6)**2 / 22 + (z-6)**2 / 24) <= 1
}
function profile(w, tile, ctx) {
  const {x,z,noise,checker} = tile, {t,beat} = ctx
  const r = w === 2 ? tile.calderaRadius : tile.r
  const p = worlds[w], wave = .5 + .5*Math.cos(r*.71 - t*1.35 + .21*Math.sin(z*.39))
  const phase = phaseTile(w, tile, ctx.phaseAt(x,z))
  let top, shade, color
  if (w === 0) {
    top = .32 + .46*wave
    shade = .15 + .35*wave + .24*checker + .06*noise
  } else if (w === 1) {
    const dome = clamp(1 - Math.hypot(Math.abs(x+.5)-6, Math.abs(z+.5)-6)/6)
    top = .54 + .46*dome + .06*wave
    shade = .15 + .48*dome + .11*checker + .07*noise
  } else if (w === 2) {
    const tier = tile.calderaTier
    top = [.20, .92, 1.65][tier]
    color = tint([0x4d342e,0xc87d45,0xecc474][tier], checker ? 0x352f30 : 0xf4d9a1,
      .05 + noise*.10 + (Math.floor(r*2)%4 === 0 ? .08 : 0))
  } else if (w === 3) {
    const hill = clamp(.48 + .23*Math.sin(x*.31) + .21*Math.cos(z*.39+x*.15) + .08*Math.sin(z*.68))
    top = .23 + hill*1.28
    shade = .10 + hill*.54 + .10*noise
    const light = Math.max(1-Math.hypot(x-ctx.hero.x,z-ctx.hero.z)/4.3,
      1-Math.hypot(x-ctx.anchor.x,z-ctx.anchor.z)/5.1)
    color = tint(tint(p.shade,p.sun,shade), 0xf4d596, smooth(light)*(.54+.10*beat))
  } else {
    top = .47 + .18*wave + .08*checker
    shade = .43 + .28*wave + .14*checker + .08*noise
  }
  color ??= tint(p.shade,p.sun,shade)
  return {x,z,top:top+phase.lift, size:.945-phase.inset, color:tint(color,p.sun,phase.shade+.035*wave*beat), yaw:0, roll:0}
}
function blend(a,b,u) {
  if (u <= 0) return a
  if (u >= 1) return b
  return {x:mix(a.x,b.x,u), z:mix(a.z,b.z,u), top:mix(a.top,b.top,u), size:mix(a.size,b.size,u),
    color:tint(a.color,b.color,u), yaw:mix(a.yaw,b.yaw,u), roll:mix(a.roll,b.roll,u),
    surface:u < .5 ? a.surface : b.surface, layer:mix(a.layer ?? 0,b.layer ?? 0,u),
    beacon:mix(a.beacon ?? 0,b.beacon ?? 0,u), strike:mix(a.strike ?? 0,b.strike ?? 0,u)}
}
function recess(tile, sky) {
  return {x:tile.x,z:tile.z,top:-6.4-tile.noise*1.7,size:.10+tile.noise*.10,
    color:tint(sky,0x899397,tile.noise*.24),yaw:tile.noise,roll:.42}
}
function surfaceUnder(x,z) {
  const gx = Math.max(0, Math.min(21, x+HALF)), gz = Math.max(0, Math.min(21, z+HALF))
  const ix=Math.floor(gx), iz=Math.floor(gz), fx=gx-ix, fz=gz-iz
  const at=(a,b)=>tops[tileId(Math.min(21,a),Math.min(21,b))]
  return mix(mix(at(ix,iz),at(ix+1,iz),fx),mix(at(ix,iz+1),at(ix+1,iz+1),fx),fz)
}

const maskDrop = new Float32Array(N*N)
const pathChanges = new Map()
let lastMode, lastStage, entryTime = 0, lastNow = 0, clock = 0
function pathData(g, legacy) {
  const path = g.windingPath, cells = path?.cells ?? []
  const indices = new Map()
  cells.forEach((c,j) => indices.set(tileId(c.gx,c.gz),j))
  return {indices, cells, members: legacy ? g.bridge?.laneCells : path?.cellSet,
    collapsed:finite(path?.collapsedIdx,-1), head:finite(path?.headIdx,cells.length-1),
    next:finite(path?.nextTargetIdx,-1)}
}
function pathTile(tile, base, ctx) {
  const {path,legacy,g,t,age} = ctx
  const rest = recess(tile,worlds[ctx.to].sky)
  const idx = path.indices.get(tile.i), row = tile.i%N
  const member = path.members?.has(tile.i) ?? idx !== undefined
  const entry = smooth(age/.75)
  if (!member) return entry === 1 ? rest : blend(base,rest,entry)
  const collapsed = legacy ? row <= g.bridge.burnRow : idx <= path.collapsed
  const ahead = !legacy && idx > path.head
  const status = collapsed ? 'fall' : ahead ? 'hidden' : 'up'
  const solid = {...base,top:.85,size:.95,color:tint(worlds[ctx.from].shade,worlds[ctx.to].sun,.36+.17*tile.checker)}
  let change = pathChanges.get(tile.i)
  if (!change || change.status !== status) {
    const start = change?.shape ?? base
    change = {status, start, at:change ? t : t-age, shape:start}
    pathChanges.set(tile.i,change)
  }
  if (collapsed) {
    const u = smooth((t-change.at)/.65)
    const fallen = {...rest,x:tile.x+(tile.noise-.5)*.8,yaw:tile.noise*2.7,roll:1.6+tile.noise}
    change.shape = blend(change.start,fallen,u)
    if (u > 0 && u < 1) change.shape.top += .13*Math.sin(Math.PI*u)
  } else if (ahead) {
    change.shape = blend(change.start,rest,smooth((t-change.at)/.65))
  } else {
    change.shape = blend(change.start,solid,smooth((t-change.at)/.40))
  }
  return change.shape
}
function cloudData(g) {
  const cells = new Map(), bridges = new Set(), launches = new Set(), strikes = new Set()
  for (const [j, cloud] of (g.cloudHop?.islands ?? []).entries()) {
    const top = finite(cloud.y,.8+j*.7)
    for (const i of cloud.cells ?? []) if (tiles[i]) cells.set(i,top)
    for (const i of cloud.bridgeCells ?? []) if (tiles[i]) {
      cells.set(i,top)
      bridges.add(i)
    }
    const pad = cloud.launchCell ?? cloud.jumpCell
    if (tiles[pad]) { cells.set(pad,top); launches.add(pad) }
    for (const i of cloud.strikeCells ?? []) strikes.add(i)
  }
  return {cells,bridges,launches,strikes}
}
function cloudTile(tile,base,ctx) {
  const {cloud,age} = ctx, h = cloud.cells.get(tile.i)
  const u = smooth(age/.9)
  if (h !== undefined) {
    const bridge = cloud.bridges.has(tile.i), launch = cloud.launches.has(tile.i)
    const strike = !launch && cloud.strikes.has(tile.i)
    const warning = ctx.g.cloudHop?.strike
    const armed = strike && warning?.idx === tile.i
    const urgency = armed ? clamp((ctx.music-warning.spawnTime)/Math.max(.001,warning.slamTime-warning.spawnTime)) : 0
    const pulse = .5+.5*Math.sin(ctx.t*3 + tile.z*.6)
    return blend(base,{...base,top:h,size:bridge ? .80+.05*pulse : .98,
      color:launch ? GOLD : strike ? tint(0xc38a53,SUN,.28+.28*pulse+.36*urgency) :
        tint(0xe4e9e9,0xfffcf4,bridge ? pulse : .42+tile.noise*.5),
      surface:launch ? 'light' : 'stone', layer:bridge || launch ? 0 : .82+.12*tile.noise,
      beacon:launch ? 1 : 0, strike:strike ? (armed ? 1.15+.6*urgency : .85) : 0},u)
  }
  const drift = Math.floor(tile.i/44) + .17*Math.min(u/.99,1)
  const mist = {...base,x:tile.x+.38*Math.cos(drift),z:tile.z+.21*Math.sin(drift),
    top:-3.8+1.1*Math.sin(tile.x*.29+tile.z*.32)+.17*Math.sin(drift),
    size:.18+.43*tile.noise,color:tint(0xa6b8c8,0xf5f2e9,tile.noise)}
  return u >= .99 ? mist : blend(base,mist,u/.99)
}
function livingTile(tile,base,ctx) {
  const bridge = ctx.g.livingBridge
  const enter = smooth(ctx.age/.75)
  const grove = profile(ctx.to,tile,ctx)
  const forest = blend(base,grove,biomeProgress(ctx.from,ctx.to,ctx.progress,tile.z))
  if (!bridge?.cellSet?.has(tile.i)) {
    return {...forest,top:forest.top-2.6*enter}
  }
  const bloomed = bridge.bloomedCells?.has(tile.i)
  return blend(base,{...forest,top:1.05,size:.96,color:bloomed ?
    tint(0x637448,0xd3c58a,.37+.2*tile.noise) : tint(0x52534e,IVORY,.46+.13*tile.checker)},enter)
}
function spiralTile(tile,start,end,ctx) {
  const {progress:u,t} = ctx
  // Four cubes across each turn form a single ascending ribbon of 121 sections.
  const h = Math.floor(tile.i/4)/120, band = tile.i%4-1.5
  const a = h*Math.PI*8.6 + u*2.8
  const r = 3.2+h*6.2 + band*.77
  const spiral = {x:r*Math.cos(a),z:r*Math.sin(a),top:1.4+8.8*h+.12*Math.sin(t+h),
    size:.66, color:tint(0xb1794a,0xffdf99,.2+.65*h+.10*tile.checker),yaw:-a,roll:.08}
  return u < .5 ? blend(start,spiral,smooth(u/.32)) : blend(spiral,end,smooth((u-.68)/.32))
}

function battleFloor(shape,tile,ctx) {
  const {g,music,boss} = ctx
  const cell = g.arena?.cells?.[tile.i]
  const cut = g.arenaMask?.[tile.i] === 0 || cell?.cellType === 3 ||
    (!g.arenaMask && ctx.from === 1 && !island(tile))
  const target = cut ? 1 : 0
  const delta = ctx.resetMask ? 1 : ctx.dt/.58
  const weight = maskDrop[tile.i] += Math.sign(target-maskDrop[tile.i])*Math.min(Math.abs(target-maskDrop[tile.i]),delta)
  if (weight > 0) shape = blend(shape,recess(tile,worlds[ctx.from].sky),smooth(weight))
  if (cut) return shape
  const lift = boss?.get_tile_lift?.(tile.i,music)
  const danger = clamp(lift?.danger), impact = clamp(lift?.impact)
  shape.top += finite(lift?.lift) - .10*impact
  if (danger || impact) {
    shape.hostile = true
    shape.color = tint(shape.color,0xc87d63,danger ? .22+.28*danger : .50*impact)
    if (lift.isEdge) {
      const edge = Math.max(danger,impact)
      shape.color = tint(shape.color,0xd48e72,edge)
      if (edge > .76) shape.surface = 'signal'
    }
  }
  const warning = ctx.attacks.get(tile.i)
  if (warning) {
    const beats = g.rhythm?.beats ?? []
    const due = finite(beats[warning.executeBeat],music+.3), start = finite(beats[warning.spawnedAtBeat],due-.65)
    const u = clamp((music-start)/Math.max(.03,due-start))
    shape.hostile = true
    shape.color = tint(shape.color,0xc97e64,.36+.40*u)
    ctx.decals.push({key:'warning/'+tile.i,tile,color:0xd68c70,size:.15+.14*u,yaw:warning.carve ? Math.PI/4 : 0})
  } else if (music >= cell?.lastStrike && music-cell.lastStrike < .27) {
    ctx.decals.push({key:'impact/'+tile.i,tile,color:0xd48e72,size:.31*(1-(music-cell.lastStrike)/.28),yaw:0})
  }
  return shape
}

function breachRing(w,t,beats) {
  const expandTime = w.expandTime ?? w.startTime
  // Older charts store the expansion beat in startTime. Keep the crest on the collision clock.
  const startTime = w.expandTime == null ? beats?.[beats.indexOf(expandTime)-2] ?? w.startTime : w.startTime
  const maxRadius = finite(w.maxRadius,24), endTime = expandTime+maxRadius/w.speed
  if (!(w.speed > 0 && t >= startTime && t < endTime)) return
  const charging = t < expandTime
  const rise = smooth((t-startTime)/Math.max(.15,expandTime-startTime))
  const fade = smooth((endTime-t)/Math.min(.5,maxRadius/w.speed))
  return {w, x:finite(w.originX), z:finite(w.originZ), maxRadius, charging,
    radius:charging ? 2.2 : (t-expandTime)*w.speed, height:rise*fade, fade,
    pulse:.34+.20*Math.sin(2*Math.PI*2*(t-startTime)/Math.max(.15,expandTime-startTime)),
    preview:charging ? 1 : 1-smooth((t-expandTime)/.4)}
}

// Breaches and impact ripples share the existing floor cubes, including during traversal.
function floorWaves(shape,tile,ctx) {
  let danger = 0, charge = 0, safe = 0, rim = 0, ripple = 0
  for (const ring of ctx.rings) {
    const {w} = ring, dx = tile.x-ring.x, dz = tile.z-ring.z, r = Math.hypot(dx,dz)
    const distance = Math.abs(r-ring.radius)
    const shadow = w.shadowCells?.has(tile.i), pillar = w.pillarCells?.has(tile.i)
    if (!shadow && !pillar && (r > ring.maxRadius+.60 || (!ring.preview && distance > 1.65))) continue
    const angle = Math.atan2(dz,dx)-w.safeAngle
    const arcMargin = finite(w.safeHalfArc,.62)-Math.abs(Math.atan2(Math.sin(angle),Math.cos(angle)))
    if (shadow || pillar || arcMargin >= 0) {
      const nearby = smooth(1-distance/1.65)
      const strength = ring.fade*Math.max(.88*(shadow || pillar ? 1 : ring.preview),nearby)
      safe = Math.max(safe,strength)
      const i = tile.i
      const shadowEdge = shadow && (i%N === 0 || i%N === N-1 || !w.shadowCells.has(i-1) ||
        !w.shadowCells.has(i+1) || !w.shadowCells.has(i-N) || !w.shadowCells.has(i+N))
      if (shadowEdge || (arcMargin >= 0 && arcMargin*r < .75)) rim = Math.max(rim,strength)
    } else if (ring.charging) {
      charge = Math.max(charge,ring.pulse*smooth(1-distance/.90))
    } else {
      danger = Math.max(danger,smooth(1-distance/.95))
    }
  }
  for (const wave of ctx.ripples) {
    const distance = Math.abs(Math.hypot(tile.x-wave.x,tile.z-wave.z)-wave.radius)
    ripple = Math.max(ripple,smooth(1-distance/.9)*wave.strength)
  }
  if (ripple) {
    if (!safe) shape.top += .20*ripple
    shape.color = tint(shape.color,tint(GOLD,SUN,ripple),ripple)
  }
  if (danger) {
    shape.top += .58*danger
    shape.color = tint(shape.color,0xcf8065,danger)
    if (danger > .65) shape.surface = 'signal'
  } else if (charge) {
    shape.color = tint(shape.color,0xb86d55,charge)
  } else if (safe && !shape.hostile) {
    shape.color = tint(shape.color,SAFE_IVORY,safe*(.44+.04*rim))
  }
}
function cloudDetails(tile,shape,t) {
  const {x,z,top,layer,beacon,strike} = shape
  if (layer > .015)
    cube('cloud/layer/'+tile.i,x,top-shape.size-layer*.44,z,layer,0xdbe2e4)
  if (beacon > .015) for (let j=0; j<3; j++) {
    const p = ((t*.75+j/3)%1)
    cube('cloud/launch/'+tile.i+'/'+j,x,top+.15+p*.98*beacon,z,(.15-.08*p)*beacon,SUN,'light',t+p)
  }
  if (strike > .015)
    cube('cloud/strike/'+tile.i,x,top+.12*strike,z,.18*strike,GOLD,'signal',Math.PI/4)
}
function menuTile(tile,g,t) {
  const {x,z,i} = tile, cell = g.arena?.cells?.[i], h = finite(cell?.currentPos?.y)
  const c = cell?.currentColor
  let color = tint(0x303d50,0x596573,.22+.18*Math.cos(tile.r*.72-t*.5)+.10*tile.checker)
  // Keep the playable START pad, volume buttons and the two ten-cell meters legible.
  if (c && (c.y>.26 || c.z>.36 || c.x>.38))
    color = c.y>c.x && c.y>c.z ? 0xd4b67c : c.z>c.x ? 0xa2b4c1 : 0xe4cc9d
  return {x,z,top:.36+h,size:.94,color,yaw:0,roll:0}
}
function drawFloor(ctx) {
  const {mode,from,to,progress:u,g} = ctx
  const nextShapes = ctx.travel >= 0 ? new Array(tiles.length) : null
  for (const tile of tiles) {
    let shape = profile(from,tile,ctx)
    if (mode === 'Menu') shape = menuTile(tile,g,ctx.t)
    else if (mode === 'Path') {
      shape = pathTile(tile,shape,ctx)
      if (ctx.legacy && g.bridge?.laneCells?.has(tile.i) && tile.i%N > g.bridge.burnRow) {
        const row = tile.i%N, beacon = g.bridge.beaconCells?.has(tile.i)
        if (row === g.bridge.nextBurnRow || beacon || ctx.attacks.has(tile.i)) {
          shape = {...shape,color:beacon ? 0xf6d898 : 0xcf945e,surface:'signal'}
        }
      }
    }
    else if (mode === 'LivingBridge') shape = livingTile(tile,shape,ctx)
    else if (mode === 'CloudHop') shape = cloudTile(tile,shape,ctx)
    else if (ctx.travel >= 0) {
      if (mode === 'Morph' && landingShapes) shape = landingShapes[tile.i]
      let dest = profile(to,tile,ctx)
      if (mode === 'Spiral' && spiralStart) shape = spiralStart[tile.i]
      else if (from === 1 && (g.arenaMask?.[tile.i] === 0 || (!g.arenaMask && !island(tile))))
        shape = recess(tile,worlds[from].sky)
      if (to === 1 && !island(tile)) dest = recess(tile,worlds[to].sky)
      shape = mode === 'Spiral' ? spiralTile(tile,shape,dest,ctx) :
        blend(shape,dest,biomeProgress(from,to,u,tile.z))
    } else {
      shape = battleFloor(shape,tile,ctx)
      if (mode === 'Finale') {
        const d = ctx.finale*34 - Math.hypot(tile.x-ctx.anchor.x,tile.z-ctx.anchor.z)
        const crest = Math.sin(Math.PI*clamp(d/4))
        shape.top += .24*crest
        shape.color = tint(shape.color,0xffe4aa,.65*crest+.19*smooth(d/4))
      }
    }
    if ((ctx.rings.length || ctx.ripples.length) && shape.size > .6) {
      // Path animation retains its own shape between frames.
      shape = {...shape}
      floorWaves(shape,tile,ctx)
    }
    if (mode === 'Battle' && landingShapes && ctx.modeAge < .28)
      shape = blend(landingShapes[tile.i],shape,smooth(ctx.modeAge/.28))
    if (nextShapes) nextShapes[tile.i] = shape
    tops[tile.i] = shape.top
    cube(tile.i,shape.x,shape.top-shape.size*.5,shape.z,shape.size,shape.color,shape.surface,shape.yaw,0,shape.roll)
    if (shape.layer || shape.beacon || shape.strike) ctx.cloudDetails.push({tile,shape})
  }
  lastShapes = nextShapes
}

// Four L-shaped corners, each built from three equal cubes. The same geometry
// reads in the floor plane at a shrine and in the vertical plane at the boss.
function frame(key,x,y,z,r,side,vertical=false,angle=0) {
  const c=Math.cos(angle), s=Math.sin(angle)
  for (let corner=0; corner<4; corner++) {
    const dx=corner&1 ? 1 : -1, dz=corner&2 ? 1 : -1
    for (let j=0; j<3; j++) {
      const px=dx*(r-(j===1 ? side : 0)), pz=dz*(r-(j===2 ? side : 0))
      cube(key+'/'+corner+'/'+j, x+px*c-pz*s, vertical ? y+pz : y,
        vertical ? z : z+px*s+pz*c, side,SUNLIT_GOLD,'light',vertical ? 0 : -angle)
    }
  }
}
function drawGate(ctx) {
  const gate = ctx.g.windingPath?.gate
  if (!gate?.active || gate.shattered) return
  const step = ctx.path.cells[gate.idx]
  const i = gate.cellIdx ?? (step ? tileId(step.gx,step.gz) : gate.idx)
  const tile = tiles[i]
  if (!tile) return
  const range = Math.hypot(tile.x-ctx.hero.x,tile.z-ctx.hero.z)
  const radius = mix(.70,1.37,smooth(range/6)) + .05*(1-ctx.beat)
  const y = Math.max(.85,tops[i])+1.02+.09*Math.sin(ctx.t*2)
  cube('path/gate',tile.x,y,tile.z,1.05,0x181c24,'stone',ctx.t*.28,.14,.08)
  frame('path/gate/frame',tile.x,y,tile.z,radius,.16,true)
}

function drawNodes(ctx) {
  const {g,music,t} = ctx
  const active = []
  for (const [j,n] of (g.resonanceNodes ?? []).entries()) {
    if (n.result === 'cancel' || n.result === 'miss') continue
    const i = Number.isInteger(n.idx) ? n.idx : tileId(n.gx,n.gz)
    const tile = tiles[i]
    if (!tile || music < n.spawnTime) continue
    const key = 'resonance/'+(n.id ?? j)
    if (n.triggered) {
      const age = music-finite(n.resolvedTime,n.targetTime)
      if (age >= 0 && age < .35 && visible.size+12 <= NODE_LIMIT) {
        const u=age/.35
        frame(key+'/burst',tile.x,tops[i]+.27+.54*u,tile.z,.3+u*.88,.15-.115*u,false,Math.PI/4)
      }
    } else if (!(music > n.expireTime)) {
      if (visible.size >= NODE_LIMIT) break
      const u = clamp((music-n.spawnTime)/Math.max(.001,n.targetTime-n.spawnTime))
      const y = tops[i]+.33+.10*u+.052*Math.sin(t*2.7+j)
      const shatter = n.kind === 'shatter'
      const color = shatter ? SUNLIT_GOLD : n.kind === 'hold' ? ALABASTER : PALE_GOLD
      cube(key,tile.x,y+(shatter ? .17 : 0),tile.z,shatter ? .50 : .38,color,'light',
        t*(shatter ? 1.8 : .31),shatter ? Math.PI/4 : 0,shatter ? Math.PI/4 : 0)
      if (shatter && visible.size+5 <= NODE_LIMIT) {
        for (let k=0; k<5; k++) {
          const p = (k+(t*.9)%1)/5
          cube(key+'/beacon/'+k,tile.x,y+.56+6.1*p,tile.z,.19-.09*p,k%2 ? PALE_GOLD : SUNLIT_GOLD,'light',t+p)
        }
      } else if (!n.result && n.chain && n.chain.next === n.order && music >= n.targetTime-.65 && visible.size+3 <= NODE_LIMIT) {
        const rise = ((music-n.spawnTime)*.44)%1
        for (let k=0; k<3; k++) {
          const height = tops[i]+.7+(k+rise)*1.95
          cube(key+'/thread/'+k,tile.x,height,tile.z,.12,PALE_GOLD,'light')
        }
      }
      active.push({n,tile,key,u})
    }
  }
  // Draw primary timing cues before nested frames, chain dots and cosmetic floor impacts.
  for (const {tile,key,u} of active) {
    if (visible.size+12 > NODE_LIMIT) break
    frame(key+'/approach',tile.x,tops[tile.i]+.15,tile.z,mix(1.65,.55,u),.105)
  }
  for (const {n,tile,key,u} of active) {
    if (n.kind === 'shatter' && visible.size+12 <= NODE_LIMIT)
      frame(key+'/inner',tile.x,tops[tile.i]+.23,tile.z,mix(1.30,.38,u),.09)
    if (n.kind === 'hold' && visible.size+12 <= NODE_LIMIT)
      frame(key+'/hold',tile.x,tops[tile.i]+.20,tile.z,mix(1.32,.37,u)+.025*Math.sin(Math.PI*u*4),.084)
    const next = tiles[n.nextIdx]
    if (next && visible.size+5 <= NODE_LIMIT) for (let j=1; j<=5; j++) {
      const k = j/6, x=mix(tile.x,next.x,k), z=mix(tile.z,next.z,k)
      cube(key+'/link/'+j,x,Math.max(surfaceUnder(x,z),mix(tops[tile.i],tops[next.i],k))+.33,z,.11,SUNLIT_GOLD,'light')
    }
  }
}
function drawBolts(ctx) {
  for (const [j,b] of (ctx.g.bolts ?? []).entries()) {
    if (b.arrived || visible.size+4 > NODE_LIMIT) continue
    const elapsed = ctx.music-b.startTime
    if (!(elapsed >= 0 && elapsed <= b.duration)) continue
    const u = elapsed / Math.max(.001,b.duration)
    const x = finite(b.startX,ctx.hero.x), z = finite(b.startZ,ctx.hero.z)
    const y = finite(b.startY,surfaceUnder(x,z)+.7)
    for (let k=0; k<4; k++) {
      const p=clamp(u-.085*k)
      const height=mix(y,ctx.anchor.y,p)+Math.sin(Math.PI*p)*1.45
      cube('bolt/'+(b.id ?? j)+'/'+k,mix(x,ctx.anchor.x,p),height,mix(z,ctx.anchor.z,p),
        [.46,.38,.26,.16][k],k%2 ? PALE_GOLD : SUNLIT_GOLD,'light',p*6,p*4,p*2)
    }
  }
}
function drawCover(ctx) {
  // Keep room for the player, the finisher frame, or the traversal gate and guide.
  const reserved = 1 + (ctx.mode === 'Finisher' ? 12 : ctx.mode === 'Path' ? 14 : 0)
  for (const {w,height} of ctx.rings) {
    for (const [j,p] of (w.coverPillars ?? []).entries()) {
      if (visible.size+3+reserved > NODE_LIMIT) return
      const tile = tiles[p.idx ?? tileId(p.gx,p.gz)]
      if (!tile) continue
      const x = finite(p.x,tile.x), z = finite(p.z,tile.z), key = 'cover/'+w.id+'/'+j
      // Move the entire stack together, with the cap just below the floor at rest.
      const floor = pool.get(tile.i)
      const base = floor.y+floor.sy*.5-(1-height)*2.08
      cube(key+'/0',x,base+.45,z,.90,0xe8e2d5)
      cube(key+'/1',x,base+1.35,z,.90,0xf0ebe0)
      cube(key+'/cap',x,base+1.94,z,.28,0xebc474,'light')
      tops[tile.i] = Math.max(tops[tile.i],base+2.08)
    }
  }
}
function drawPillars(ctx) {
  // Landed blockers outlive their falling animation and still close that lane.
  const falling = ctx.g.fallingPillars ?? []
  const pillars = ctx.mode === 'LivingBridge' ? [...new Set([...falling,...(ctx.g.livingBridge?.blockers ?? [])])] : falling
  for (const [j,pillar] of pillars.entries()) {
    if (visible.size+2 > NODE_LIMIT) break
    const i = pillar.idx ?? tileId(pillar.gx,pillar.gz), tile = tiles[i]
    const {spawnTime,slamTime} = pillar
    if (!tile || !Number.isFinite(slamTime) || ctx.music < spawnTime) continue
    const p = clamp((ctx.music-spawnTime)/Math.max(.001,slamTime-spawnTime))
    const landed = pillar.resolved || ctx.music >= slamTime
    const impactTime = pillar.resolvedTime >= 0 ? pillar.resolvedTime : slamTime
    const age = Math.max(0,ctx.music-impactTime)
    const persist = pillar.kind === 'blocker'
    if (landed && !persist && age >= .36) continue
    const side = Math.max(.1,finite(pillar.size,.94)), floor = tops[i], key = 'pillar/'+(pillar.id ?? j)
    const rest = floor + side*.5
    const y = landed ? rest : mix(finite(pillar.startY,10),rest,p**3)
    const color = landed ? tint(0x302222,0xb86d55,1-smooth(age/.32)) : 0x302222
    cube(key,tile.x,y,tile.z,side*(landed && !persist ? 1-.85*smooth(age/.36) : 1),
      color,landed && age<.10 ? 'signal' : 'stone',
      (1-p)*.67,(1-p)*.23,(1-p)*.17)
    if (!landed) {
      const size = .22+.18*p
      cube(key+'/warning',tile.x,floor+size*.5,tile.z,size,0xc87e64,'signal',Math.PI/4)
    }
  }
}

function drawBursts(ctx) {
  const active = []
  for (const [j,b] of (ctx.g.impactBursts ?? []).entries()) {
    const age = ctx.music-b.startTime
    if (!(age >= 0 && age < b.duration)) continue
    active.push({b,id:b.id ?? j,age,u:age/b.duration,count:Math.min(40,finite(b.count,12))})
  }
  // Interleave simultaneous hits so one large burst cannot consume every shard.
  let remaining = Math.min(120,NODE_LIMIT-visible.size)
  for (let k=0; active.length && k<40 && remaining>0; k++) for (const event of active) {
    if (k >= event.count || remaining <= 0) continue
    const {b,id,age,u} = event
    const seed = finite(b.seed,finite(id))*41+k*7
    const a = (k*.618034+hash(seed)*.18)*Math.PI*2
    const speed = 2.8+hash(seed+1)*5.4, vy = 2.2+hash(seed+2)*5.0
    const size = mix(.16+.18*hash(seed+3),.04,u)
    const color = b.kind === 'player' ? (k%3 ? 0xd88878 : IVORY) :
      [GOLD,0x181c24,IVORY,SUN][k%4]
    const x = finite(b.x), z = finite(b.z), y = finite(b.y,surfaceUnder(x,z)+.4)
    cube('burst/'+id+'/'+k,x+age*speed*Math.cos(a),y+vy*age-7.5*age*age,z+age*speed*Math.sin(a),
      size,color,color === GOLD || color === SUN ? 'light' : 'stone',a+age*7,age*(4+hash(seed+4)*8),a-age*5)
    remaining--
  }
}
function heroFigure(ctx) {
  const {g,hero,mode,progress} = ctx
  const dest=g.player?.targetPos ?? hero, dx=finite(dest.x)-hero.x, dz=finite(dest.z)-hero.z
  const hop=Math.min(.25,Math.hypot(dx,dz)*.20)
  const size=Math.max(.65,Math.min(1.22,finite(g.player?.nodeId?.localScale?.x,.91)))
  const air = mode === 'Spiral' ? Math.sin(Math.PI*progress) : 0
  let floor = surfaceUnder(hero.x,hero.z)
  if (mode === 'CloudHop' && ctx.cloud.cells.size) {
    // Keep a hopping player above the mist between platforms. Grid interpolation
    // alone would follow the submerged tiles through the middle of the jump.
    let nearest=Infinity, ledge=floor
    for (const [i,h] of ctx.cloud.cells) {
      const d=Math.hypot(tiles[i].x-hero.x,tiles[i].z-hero.z)
      if (d<nearest) { nearest=d; ledge=h }
    }
    const vault=g.cloudHop?.vault
    if (vault?.from && vault.to) {
      const height=p=>ctx.cloud.cells.get(tileId(Math.round(p.x)+HALF,Math.round(p.z)+HALF)) ?? ledge
      const u=clamp((g.runElapsed-vault.start)/Math.max(.001,vault.duration))
      floor=mix(height(vault.from),height(vault.to),smooth(u))+2.4*Math.sin(Math.PI*u)
    } else floor=Math.max(floor,mix(floor,ledge+1.15*Math.sin(Math.PI*clamp(nearest/3)),smooth(ctx.age/.9)))
  }
  if (mode === 'Spiral') {
    // Spiral tile positions no longer coincide with their original grid indices.
    const tile=tiles[tileId(Math.max(0,Math.min(21,Math.round(hero.x)+11)),Math.max(0,Math.min(21,Math.round(hero.z)+11)))]
    floor=mix(profile(ctx.from,tile,ctx).top,profile(ctx.to,tile,ctx).top,smooth(progress))
  }
  const y=floor+size*.5+.035+hop+air*6.4
  const feedback = g.timingFeedback, feedbackAge = g.runElapsed-feedback?.at
  const timedHit = ['perfect','good','strike','chain','shatter'].includes(feedback?.kind) && feedbackAge >= 0 && feedbackAge < .18
  const color = g.playerHurtFlash > 0 || ctx.music < g.player?.damageFlashUntil ? 0xd88878 :
    (ctx.music < g.player?.hitFlashUntil || timedHit) ? 0xf2d493 : 0xffffff
  cube('player',hero.x,y,hero.z,size,color,'hero',0,-clamp(Math.abs(dz))*.11*Math.sign(dz),clamp(Math.abs(dx))*.11*Math.sign(dx))
  if (mode === 'Spiral') {
    const cut=g.spiralCutscene, local=finite(cut?.timer,progress*finite(cut?.duration,7.5))
    for (const [j,ring] of (cut?.rings ?? []).entries()) {
      if (visible.size+12 > NODE_LIMIT) break
      if (ring.hit || ring.result || local<ring.spawnTime || local>ring.hitTime+.35) continue
      const u=clamp((local-ring.spawnTime)/Math.max(.001,ring.hitTime-ring.spawnTime))
      frame('aerial/'+j,hero.x,y,hero.z,mix(2.65+.16*j,.70,u),.16,true)
    }
  }
  return y
}

const transitionKinds = new Set(['Path','Spiral','WaveMorph','LivingBridge','CloudHop','Morph'])
const canonicalFrom = {Path:0,Spiral:1,WaveMorph:2,LivingBridge:2,CloudHop:3}
let previousView, entryView, lastGame, lastShapes, landingShapes, spiralStart, lastAnchor, entryAnchor
let heldMusic

function cameraView(ctx,playerY) {
  const {mode,t,hero,anchor,progress,finale} = ctx
  let eye, aim
  if (mode === 'Path') {
    // Chase the runner's interpolated world position. Look down the path towards its goal.
    eye={x:hero.x+5.4,y:playerY+9.3,z:hero.z-10.6}
    aim={x:mix(hero.x,anchor.x,.34),y:mix(playerY,anchor.y,.18),z:hero.z+3.4}
  } else if (mode === 'LivingBridge') {
    eye={x:hero.x*.30+7.6,y:playerY+11.5,z:hero.z*.83-12}
    aim={x:hero.x*.28,y:1,z:hero.z*.83+3.1}
  } else if (mode === 'CloudHop') {
    eye={x:hero.x*.50+7.3,y:13.6+playerY*.82,z:hero.z*.68-13.4}
    aim={x:hero.x*.58,y:playerY*.88,z:hero.z*.68+1.9}
  } else if (mode === 'Spiral' || mode === 'Finale') {
    const u=mode==='Finale' ? finale : progress, angle=-.82+u*(mode==='Finale' ? .92 : 1.86)
    const h=mode==='Finale' ? mix(2,7,u) : playerY*.55+1.5
    aim={x:hero.x*.30,y:h,z:hero.z*.30}
    eye={x:aim.x+Math.sin(angle)*27,y:h+18,z:aim.z-Math.cos(angle)*27}
  } else {
    const menu=mode==='Menu', p=camera.position
    const yaw=.045*Math.sin(t*.12), wide=menu ? 1.09 : 1.68
    const x=finite(p.x), z=finite(p.z)
    const hasView=Math.hypot(x,z)>1
    eye={x:hasView ? wide*(x*Math.cos(yaw)+z*Math.sin(yaw)) : 18,
      y:hasView ? finite(p.y,16)*wide*1.10+.85 : 22,
      z:hasView ? wide*(z*Math.cos(yaw)-x*Math.sin(yaw)) : -24}
    aim={x:finite(camera.target.x),y:menu ? -1.25 : .35,z:finite(camera.target.z)}
    if (mode==='Intro') {
      const remaining=1-smooth(ctx.intro)
      eye.y+=5*remaining
      aim.y+=9*remaining
    }
  }
  if (entryView && ctx.modeAge<.8) {
    const u=smooth(ctx.modeAge/.8)
    for (const axis of ['x','y','z']) {
      eye[axis]=mix(entryView.eye[axis],eye[axis],u)
      aim[axis]=mix(entryView.aim[axis],aim[axis],u)
    }
  }
  previousView={eye:{...eye},aim:{...aim}}
  const shake=clamp(ctx.g.cameraShake)
  eye.x+=.22*shake*Math.sin(ctx.now*53)
  eye.y+=.22*shake*Math.cos(ctx.now*61)
  return {eye,aim}
}
function bossAnchor(ctx) {
  const {g,boss,mode,progress} = ctx
  const p = (mode==='Finale' ? g.finaleOrigin : null) ?? boss?.get_position?.() ??
    boss?.nodeId?.worldPosition ?? g.currentLevel?.get_boss_position?.()
  const bolt=g.bolts?.find(b=>!b.arrived)
  const anchor={x:finite(p?.x,finite(bolt?.targetX)),y:Math.max(3.55,finite(p?.y,finite(bolt?.targetY,4.2))),
    z:finite(p?.z,finite(bolt?.targetZ))}
  // The host's own 27-piece rig already animates its heart during the intro.
  // Apply the authored stagger once, relative to its resting pedestal height.
  if (mode==='Intro' && boss?.pieces?.length===27) anchor.y=5
  if (mode==='Path') {
    const end=ctx.path.cells[ctx.path.cells.length-1]
    anchor.x=finite(end?.gx,finite(g.bridge?.centerXForZ?.(20),11))-HALF
    anchor.y=3.55
    anchor.z=finite(end?.gz,21)-HALF+3.1
  }
  if (mode==='Spiral') anchor.y+=6.8*Math.sin(Math.PI*progress)
  if (mode==='CloudHop') anchor.y+=1.65*progress
  if (entryAnchor && ctx.modeAge < .65) {
    const u=smooth(ctx.modeAge/.65)
    for (const axis of ['x','y','z']) anchor[axis]=mix(entryAnchor[axis],anchor[axis],u)
  }
  return anchor
}

export function artFrame(g = game) {
  const now=get_time(), stopped=g.hitstopTimer > 0
  const paused=g.GameState?.Paused !== undefined && g.state===g.GameState.Paused
  const dt=paused || stopped ? 0 : Math.max(0,now-lastNow)
  clock+=dt
  lastNow=now
  const w=stage(g.levelIndex), menu=g.subMode==='Menu' || (g.GameState?.Menu !== undefined && g.state===g.GameState.Menu)
  const rawMode=menu ? 'Menu' : g.subMode ?? (g.GameState?.Transition !== undefined && g.state===g.GameState.Transition ? 'Morph' : 'Battle')
  const legacy=rawMode==='Bridge', mode=legacy ? 'Path' : rawMode
  const changed=mode!==lastMode || w!==lastStage || g!==lastGame
  const enteringBattle=mode==='Battle' && transitionKinds.has(lastMode) && g===lastGame
  if (changed) {
    landingShapes=enteringBattle || (mode==='Morph' && lastMode==='Path' && g===lastGame) ? lastShapes : null
    // Capture the actual island mask before gameplay repurposes it for the vortex.
    spiralStart=mode==='Spiral' && lastMode==='Battle' && g===lastGame ? tiles.map(({i})=>{
      const n=pool.get(i)
      return {x:n.x,z:n.z,top:n.y+n.sy*.5,size:n.sx,color:n.color,yaw:n.ry,roll:n.rz}
    }) : null
    entryView=g===lastGame ? previousView : null
    entryAnchor=g===lastGame ? lastAnchor : null
    pathChanges.clear()
    entryTime=clock
    lastStage=w
    lastMode=mode
    lastGame=g
  }
  const trans=g.worldTransition, travelling=transitionKinds.has(mode)
  const from=travelling ? stage(trans?.active!==false && trans?.fromStage>=0 ? trans.fromStage :
    legacy ? g.bridge?.fromAct : mode==='Morph' ? finite(g.morphFromAct,w) : canonicalFrom[mode]) : w
  const to=travelling ? stage(trans?.active!==false && trans?.toStage>=0 ? trans.toStage :
    mode==='Morph' ? finite(g.morphToAct,from+1) : from+1) : w
  const cut=g.spiralCutscene
  let fallback=0
  if (mode==='Path') fallback=legacy ? .48*clamp(g.bridge?.morphT)+.52*clamp(g.bridge?.progress) : g.windingPath?.progress
  if (mode==='Spiral') fallback=finite(cut?.timer)/finite(cut?.duration,7.5)
  if (mode==='LivingBridge') fallback=g.livingBridge?.progress
  if (mode==='CloudHop') fallback=g.cloudHop?.progress
  if (mode==='WaveMorph') fallback=(clock-entryTime)/3.5
  if (mode==='Morph') fallback=finite(g.morphTimer,g.transitionTimer)/finite(g.MORPH_DURATION,1.35)
  const progress=travelling ? clamp(trans?.active!==false ? finite(trans?.progress,fallback) : fallback) : 0
  const travel=travelling ? progress : -1
  const finale=mode==='Finale' ? clamp(g.finaleTimer/(g.FINALE_DURATION || 5.5)) : 0
  const intro=mode==='Intro' ? clamp(g.introTimer/(g.INTRO_DURATION || 2.4)) : 1
  const boss=g.currentLevel?.get_boss_base?.() ?? g.boss
  const liveMusic=finite(g.audio?.music_time?.(),finite(g.runElapsed))
  heldMusic=stopped ? (changed ? liveMusic : heldMusic ?? liveMusic) : undefined
  const music=heldMusic ?? liveMusic
  const beat=clamp(g.ui?.highlight), phaseAt=(x,z)=>phaseWeights(boss,music,x,z)
  const player=g.player, hp=player?.nodeId?.worldPosition ?? player?.currentPos
  const hero={x:finite(hp?.x,finite(player?.gridX,11)-HALF),z:finite(hp?.z,finite(player?.gridZ,11)-HALF)}
  const modeAge=clock-entryTime, ctx={g,from,to,progress,travel,finale,intro,boss,beat,music,hero,mode,legacy,
    t:clock,now,modeAge,age:Math.max(modeAge,progress*3,finite(trans?.timer)),dt,phaseAt,resetMask:changed,
    path:mode==='Path' ? pathData(g,legacy) : null,cloud:mode==='CloudHop' ? cloudData(g) : null,
    anchor:null,rings:[],ripples:[],cloudDetails:[],attacks:new Map(),decals:[]}
  ctx.anchor=bossAnchor(ctx)
  lastAnchor=menu ? null : ctx.anchor
  for (const r of g.floorRipples ?? []) {
    const p=(music-r.startTime)/r.duration
    if (p>=0 && p<1) ctx.ripples.push({x:finite(r.x),z:finite(r.z),radius:p*finite(r.maxRadius,6),
      strength:1-smooth((p-.72)/.28)})
  }
  if (mode==='Battle' || mode==='Finisher' || legacy) {
    for (const w of g.shockwaves ?? []) {
      const ring = breachRing(w,music,g.rhythm?.beats)
      if (ring) ctx.rings.push(ring)
    }
    for (const a of boss?.pendingAttacks ?? []) {
      const i=tileId(a.gridX,a.gridZ), old=ctx.attacks.get(i)
      if (!old || a.executeBeat<old.executeBeat || (a.executeBeat===old.executeBeat && a.carve)) ctx.attacks.set(i,a)
    }
  }
  visible.clear()
  const daylight=smooth(progress), floorColor=tint(worlds[from].sky,worlds[to].sky,daylight)
  // Match the web horizon's 620-unit span and keep its top face at -8.5.
  const ground=cube('ground',0,-8.5-620/2,0,620,floorColor,'ground')
  drawFloor(ctx)
  biomeScenery(w,clock,phaseAt,box,from,to,travel,finale)
  if (!menu) {
    bossFigure(from,ctx.anchor,clock,beat,0,1,box,0,{toStage:to,morph:progress,introT:intro,finaleT:finale,
      beat,heartPulse:g.bossHitPulse,chargeLevel:boss?.chargeLevel,hitFlash:clamp((boss?.hitFlashUntil-music)/.22),
      damageRatio:finite(boss?.damageRatio,boss?.maxHealth > 0 ? 1-boss.health/boss.maxHealth : 0),
      hitRecoil:boss?.hitRecoil ?? boss?.hitShake})
    drawCover(ctx)
  }
  const playerY=heroFigure(ctx)
  if (!menu) {
    if (mode==='Finisher') frame('finisher',ctx.anchor.x,ctx.anchor.y,ctx.anchor.z,
      mix(4.2,1.4,clamp(g.finisher?.progress)),.26,true)
    if (mode==='Path') {
      drawGate(ctx)
      const target=legacy ? tiles[[...(g.bridge?.beaconCells ?? [])][0]] : ctx.path.cells[ctx.path.next]
      const i=legacy ? target?.i : target ? tileId(target.gx,target.gz) : ctx.path.members?.has(ctx.path.next) ? ctx.path.next : -1
      if (tiles[i]) cube('path/guide',tiles[i].x,tops[i]+.48+.07*Math.sin(clock*3),tiles[i].z,.22,GOLD,'light',clock*.6)
      if (legacy) for (const [j,orb] of (g.bridge?.skyOrbs ?? []).entries()) {
        if (visible.size>=NODE_LIMIT) break
        if (orb.nodeId?.isAlive) cube('legacy/orb/'+j,orb.x,orb.nodeId.worldPosition.y,orb.z,.30,GOLD,'light')
      }
    }
    drawPillars(ctx)
    if (mode==='Battle' || mode==='Finisher') {
      drawBolts(ctx)
      drawNodes(ctx)
    }
    for (const {tile,shape} of ctx.cloudDetails) {
      if (visible.size+5 > NODE_LIMIT) break
      cloudDetails(tile,shape,clock)
    }
    drawBursts(ctx)
    if (mode==='Battle' || mode==='Finisher') {
      for (const decal of ctx.decals) {
        if (visible.size>=NODE_LIMIT) break
        const {key,tile,color,size,yaw}=decal
        cube(key,tile.x,tops[tile.i]+size*.52,tile.z,size,color,'signal',yaw)
      }
      if (!g.bolts) for (const [j,n] of (g.walls?.cubes ?? []).entries()) {
        const p=n.worldPosition
        if (visible.size>=NODE_LIMIT) break
        if (n.isAlive && p.y> -2.5 && n.localScale.x>.03) cube('legacy/bolt/'+j,p.x,p.y,p.z,.32,PALE_GOLD,'light')
      }
    }
  }
  for (const [key,n] of pool) if (!visible.has(n)) pool.delete(key)
  const view=cameraView(ctx,playerY)
  return {nodes:visible,ground,floorColor,airTint:tint(worlds[from].sun,worlds[to].sun,daylight),
    light:{x:1,y:mix(worlds[from].light[1],worlds[to].light[1],daylight),z:mix(worlds[from].light[2],worlds[to].light[2],daylight)},
    ...view,fov:Math.max(34,42-2.8*clamp(g.cameraPunch)),world:w,subMode:rawMode,beat,travel,finaleProgress:finale,bossAnchor:menu ? null : pool.get('boss/heart').worldPosition,
    phase:phaseAt(0,0)}
}
