export const PHASE_MORPH_SECONDS = 3.2
export const clamp = value => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
export const mix = (a, b, t) => a + (b - a) * t
export function smooth(value) {
  const t = clamp(value)
  return t * t * (3 - 2 * t)
}
export function tint(a, b, weight) {
  const t = clamp(weight)
  const channel = shift => Math.round(mix((a >> shift) & 255, (b >> shift) & 255, t))
  return (channel(16) << 16) | (channel(8) << 8) | channel(0)
}

export const worlds = [
  { sky: 0x1b2434, shade: 0x4b5c74, sun: 0xe8e2d6, light: [1, .94, .84] },
  { sky: 0x1c2d38, shade: 0x3e626c, sun: 0xdce5e2, light: [1, .96, .88] },
  { sky: 0x231a1c, shade: 0x4d342e, sun: 0xecc474, light: [1, .84, .64] },
  { sky: 0x161e1c, shade: 0x374730, sun: 0xb7c288, light: [1, .90, .72] },
  { sky: 0x638bb3, shade: 0x607fa1, sun: 0xf4f0e6, light: [1, .97, .90] }
]

// The wave reaches the north edge last. At either endpoint the whole board agrees.
export const forestFront = (progress, z) => smooth((progress * 1.24 - clamp((z + 11) / 21)) / .24)
export const biomeProgress = (from, to, progress, z) =>
  from === 2 && to === 3 ? forestFront(progress, z) : smooth(progress)
export const terrace = radius => radius < 5.0 ? 0 : radius < 8.5 ? 1 : 2

export function phaseWeights(boss, musicTime, x = 0, z = 0) {
  const weight = change => {
    if (!Number.isFinite(change?.at)) return 0
    const delay = Math.min(1.15, Math.hypot(x - (change.x ?? 0), z - (change.z ?? 0)) * .045)
    return smooth((musicTime - change.at - delay) / PHASE_MORPH_SECONDS)
  }
  return [weight(boss?.phaseChanges?.[0]), weight(boss?.phaseChanges?.[1])]
}

export function phaseTile(world, tile, weights = [0, 0]) {
  const [first, last] = weights
  const ridge = .5 + .5 * Math.cos(tile.r * .72)
  const edge = clamp(tile.r / 13)
  const pattern = world === 2 ? (tile.calderaTier ?? terrace(tile.r)) / 2 : world === 3 ? edge : ridge
  const shade = (.12 * first + .20 * last) * pattern
  const lift = (.10 * first + .18 * last) * pattern
  return { lift, shade, body: lift, inset: .016 * shade }
}
