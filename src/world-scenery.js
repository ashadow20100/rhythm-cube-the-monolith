import {clamp, mix, smooth, tint} from './world-phases.js'

const shell = []
for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) {
  if (x || y || z) shell.push({x, y, z, id: shell.length, dark: !!((x + y + z) & 1)})
}
const obsidian = [0x181c24, 0x1e282d, 0x342321, 0x1f2820, 0x222938]

function pose(stage, part, t, pulse) {
  const {x, y, z, id} = part
  if (stage === 4) {
    const h = 1 - 2 * (id + .5) / shell.length
    const a = id * 2.39996323 + t * .17
    const radius = 2.55 + .09 * pulse, r = radius * Math.sqrt(1 - h*h)
    return [r*Math.cos(a), h*radius, r*Math.sin(a), a, .18*Math.sin(a)]
  }
  if (stage === 3) {
    // Five blocks per column. The six remaining keystones float in the gaps.
    if (id < 20) {
      const col = id % 4, row = Math.floor(id / 4)
      const a = Math.PI * (.25 + col*.5) + .09*Math.sin(t*.44 + col)
      const r = 1.65 + .16*Math.cos(t*.56 + col) + .09*Math.abs(row-2)
      return [r*Math.cos(a), (row-2)*.82 + .19*Math.sin(t*.72+col), r*Math.sin(a), -a, .05*(row-2)]
    }
    const a = (id-20)*Math.PI/3 + t*.25, r = 2.4 + .20*Math.sin(a)
    return [r*Math.cos(a), 1.88*Math.sin(a*2 + .4), r*Math.sin(a), a, .4*Math.cos(a)]
  }
  const corner = x && y && z
  const gap = stage === 0 ? .74 : .89 + (corner ? .23 : 0)
  const turn = stage === 2 ? t*.36*(y === 0 ? -1 : 1) + y*.34 : 0
  return [(x*Math.cos(turn) + z*Math.sin(turn))*gap, y*(stage === 2 ? 1.27 : gap),
    (z*Math.cos(turn) - x*Math.sin(turn))*gap, turn, 0]
}

export function monolithFigure(stage, anchor, t, beat, heading, visibility, box, stride = 0, opts = {}) {
  const scale = clamp(visibility)
  if (!scale) return
  const from = Math.max(0, Math.min(4, Math.trunc(stage) || 0))
  const to = Math.max(0, Math.min(4, Math.trunc(opts.toStage ?? from + 1)))
  const u = smooth(opts.morph), intro = clamp(opts.introT ?? 1), end = clamp(opts.finaleT)
  const damage = clamp(opts.damageRatio), flash = clamp(opts.hitFlash)
  const crack = mix(clamp(from*.20 + damage*.45), clamp(to*.20 + damage*.45), u)
  const recoil = clamp(opts.hitRecoil ?? opts.hitShake), pulse = clamp(opts.beat ?? beat)
  const opening = 1 + .009*Math.sin(t*1.4) + .13*clamp(opts.chargeLevel)
  const yaw = heading + .08*Math.sin(t*.22), c = Math.cos(yaw), s = Math.sin(yaw)
  const rise = 10*end**1.3, descent = delay => 14*(1-smooth((intro-delay)/(1-delay)))
  const coreY = anchor.y + descent(.10) + rise
  const heartSize = scale*(.72 + .18*crack + .08*pulse)
  box('boss/heart', anchor.x, coreY, anchor.z, heartSize, heartSize, heartSize,
    tint(0xf2be5c, 0xffe4a0, crack*.65 + pulse*.35 + clamp(opts.heartPulse)), 'light', yaw + end*1.4, end*.32, 0)
  if (crack >= .16 && scale > .1) {
    const side = scale*(.22 + .18*crack + .05*pulse)
    const r = scale*(.59 + .38*crack + .06*pulse)
    for (let i=0; i<4; i++) {
      const a = yaw + t*.71 + i*Math.PI/2
      box('boss/fissure/'+i, anchor.x+r*Math.cos(a), coreY+r*.57*Math.sin(a+i), anchor.z+r*Math.sin(a),
        side, side, side, i%2 ? 0xf2be5c : 0xffe4a0, 'light', a, .54, .23)
    }
  }
  for (const part of shell) {
    const a = pose(from,part,t,pulse), b = u ? pose(to,part,t,pulse) : a
    const x = mix(a[0],b[0],u), y = mix(a[1],b[1],u), z = mix(a[2],b[2],u)
    const jag = Math.sin(part.id*17.31 + 1.4)
    const drift = (.22+.12*jag)*crack + .65*recoil + end*(1.3+.3*jag)
    const radial = opening + drift/Math.max(.001,Math.hypot(x,y,z))
    const wave = (part.y+1)*.09 + (part.z+1)*.045 + (part.x+1)*.023
    const base = part.dark ? tint(obsidian[from],obsidian[to],u) : 0xf3ede1
    const side = .72*scale
    const turn = b[3]-a[3]
    const facing = a[3] + u*Math.atan2(Math.sin(turn),Math.cos(turn))
    box('boss/shell/'+part.id, anchor.x+(x*c+z*s)*radial*scale, anchor.y+y*radial*scale+descent(wave)+rise,
      anchor.z+(z*c-x*s)*radial*scale, side, side, side, tint(base,0xffe4a0,flash*.85), 'stone',
      yaw+facing+crack*.38*jag+end*(1+part.id%3),
      mix(a[4],b[4],u)+crack*.55*Math.cos(part.id*3.71)+end*.53, (crack*.46+end)*jag)
  }
}

export const bossFigure = monolithFigure
