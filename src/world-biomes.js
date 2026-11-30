import {biomeProgress, mix, tint, worlds} from './world-phases.js'

const banks = [
  [-15, -6, .68], [-15.5, 2, 1], [-14.8, 10, 1.05], [-6, 14.8, 1.1],
  [3, 14.8, 1.06], [13.8, 8, .89], [14.2, -3, .64], [-2, -15.1, .66]
]
function build(stage, bank) {
  const parts = []
  const [cx, cz, scale] = banks[bank]
  const vertical = Math.abs(cx) > Math.abs(cz)
  function add(along, y, across, edge, color) {
    parts.push({x: cx + (vertical ? across : along) * scale, y: -.6 + y * scale,
      z: cz + (vertical ? along : across) * scale, edge: edge * scale, color})
  }
  const palette = worlds[stage]
  if (stage === 4) {
    // A clipped 5×5 skirt, sixteen shoulders, five upper blocks and two high wisps.
    for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
      if (Math.abs(x) + Math.abs(z) < 4) add(x * .82, 1.7, z * .82, .88, 0xf6f6f2)
    }
    for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++)
      add((x - 1.65) * .80, 2.43, (z - 1.45) * .80, .85, 0xfcfbf6)
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++)
      if (Math.abs(x) + Math.abs(z) <= 1) add(x * .79 - .29, 3.18, z * .79, .84, 0xfffefa)
    add(-.54, 3.90, -.12, .68, 0xfffffb)
    add(-1.14, 3.69, .07, .54, 0xfffffb)
  } else if (stage === 3) {
    const bark = 0x514638
    for (let y = 0; y < 4; y++) add(0, .35 + y * .67, 0, .70, bark)
    add(-.55, 1.83, 0, .55, bark)
    add(-.85, 2.32, 0, .56, bark)
    for (let level = 0; level < 3; level++) {
      const width = 3 - level
      for (let x = -width; x <= width; x++) for (let z = -1; z <= 1; z++) {
        if (Math.abs(x) + Math.abs(z) > width || (x + bank) % 4 === 3 && z === 1) continue
        const shade = .19 + .18 * level + .12 * Math.cos(x * 2 + bank + z)
        add((x - .45) * .61, 2.65 + level * .64, z * .68, .75, tint(palette.shade, palette.sun, shade))
      }
    }
  } else if (stage === 1) {
    for (let foot = -2; foot <= 2; foot++) {
      const layers = 2 + (3 - Math.abs(foot)) * (bank % 2 + 1)
      for (let y = 0; y < layers; y++) {
        const side = .53 - .025 * y
        add(foot * .70, .29 + .53*y - .0125*y*y, .22 * Math.sin(foot * 3 + bank), side,
          tint(palette.shade, palette.sun, .20 + .75 * (y / layers)))
      }
    }
  } else {
    for (let x = -3; x <= 3; x++) for (let z = -1; z <= 1; z++) {
      const crest = stage === 2 ? 3 - Math.floor(Math.abs(x) / 2) : 1 + Math.round(1 + Math.sin(x * .76 + bank))
      const layers = Math.max(1, crest - Math.abs(z))
      for (let y = 0; y < layers; y++) {
        const color = stage === 2 ? [0x49332e, 0x9a583b, 0xd59d62][y] :
          tint(palette.shade, palette.sun, .18 + .16*y + .08*Math.cos(x + bank))
        add(x * .79, .36 + y * .76, z * .79, .80, color)
      }
    }
  }
  return parts
}
const layouts = worlds.map((_, stage) => banks.map((_, i) => build(stage, i)))
export const biomeCounts = layouts.map(b => b.reduce((sum, parts) => sum + parts.length, 0))
const quiet = () => [0, 0]
function position(p, stage, bank, time, phaseAt, victory) {
  const [a, b] = phaseAt(p.x, p.z)
  const cloud = stage === 4, sway = time * .24 + bank * 1.73
  return {...p, x: p.x + (cloud ? .23*Math.sin(sway) : 0),
    y: p.y + (cloud ? .19*Math.cos(sway) + victory*.8 : 0) + .11*a + .16*b,
    z: p.z + (cloud ? .17*Math.cos(sway) : 0)}
}

export function biomeScenery(w, t, phaseAt, box, from = w, to = w, travel = -1, victory = 0, sourcePhase = phaseAt) {
  for (let bank = 0; bank < banks.length; bank++) {
    const first = layouts[travel < 0 ? w : from][bank]
    const second = travel < 0 ? first : layouts[to][bank]
    for (let i = 0; i < Math.max(first.length, second.length); i++) {
      const a = first[i], b = second[i]
      const u = travel < 0 ? 0 : biomeProgress(from, to, travel, (b ?? a).z)
      if ((!a && u === 0) || (!b && u === 1)) continue
      const start = a && position(a, travel < 0 ? w : from, bank, t, sourcePhase ?? quiet, victory)
      const end = travel < 0 ? start : b && position(b, to, bank, t, quiet, victory)
      const p = start || {...end, y: -.9, edge: .025}
      const q = end || {...p, y: -.9, edge: .025}
      const size = mix(p.edge, q.edge, u), x = mix(p.x, q.x, u), z = mix(p.z, q.z, u)
      box('biome/' + bank + '/' + i, x, mix(p.y, q.y, u), z,
        size, size, size, tint(p.color, q.color, u), 'stone')
    }
  }
}
