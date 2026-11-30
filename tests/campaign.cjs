'use strict'

const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const esbuild = require('esbuild')

// Bundle the actual renderer, input dispatcher and event-emitting host without writing build artifacts.
const bundle = esbuild.buildSync({
  stdin: {
    contents: "export * from './session.js'; export { artFrame } from './world-art.js'; export { monolithFigure } from './world-scenery.js'; export { get_time, set_random_seed } from './host.js'",
    resolveDir: path.join(__dirname, '../src')
  },
  bundle: true, platform: 'node', format: 'cjs', write: false
})
const session = new Module('campaign')
session._compile(bundle.outputFiles[0].text, 'campaign-bundle.cjs')
const { game, boot, action, snapshot, audioEvents, artFrame, monolithFigure, get_time } = session.exports

const DT = 1 / 30
const EPS = 1e-8
const SIZE = 22
const stages = [
  ['I', 'Pearl Wave', 'Sealed Monolith', ['half-left', 'checker-4x4', 'cross-domino', 'half-right', 'checker-4x4', 'half-north', 'half-south']],
  ['II', 'Ring Archipelago', 'Parted Shell', ['needle-row', 'press-x', 'island-diag-a', 'needle-column', 'press-z', 'island-diag-b', 'causeway-sweep']],
  ['III', 'Golden Caldera', 'Shifting Cube', ['inner-terrace', 'caldera-sweep', 'mid-terrace', 'meteor-drop', 'outer-terrace', 'caldera-sweep']],
  ['IV', 'Shadow Grove', 'Cruciform Core', ['shadow-beams', 'checker-4x4', 'root-labyrinth', 'shadow-beams']],
  ['V', 'Sky Sanctuary', 'Celestial Sphere', ['starburst', 'press-x', 'sky-pillars', 'quadrant-a', 'press-z', 'starburst', 'quadrant-b', 'sky-pillars']]
]
const transitions = [
  ['Path', 'THE WINDING PATH'], ['Spiral', 'THE RISING SPIRAL'],
  ['LivingBridge', 'THE LIVING BRIDGE'], ['CloudHop', 'THE CLOUD ASCENT']
]
const moves = [[17, 0, 1], [30, -1, 0], [31, 0, -1], [32, 1, 0]]
function advance(dt, keys = []) {
  for (const key of keys) assert.ok(moves.some(([code]) => code === key), 'Expected WASD input, got ' + key)
  session.exports.advance(dt, keys)
}
const wait = [0, 0, 0]
const tile = (x, z) => SIZE * x + z
const here = () => tile(game.player.gridX, game.player.gridZ)
const music = () => game.audio.music_time()
const describe = () => `${game.subMode} / stage ${game.levelIndex + 1} / music ${music().toFixed(3)} / tile ${here()}`
const distance = (a, b) => Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) + Math.abs(a % SIZE - b % SIZE)
function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected} ± ${tolerance}, got ${actual}`)
}
function neighbor(idx, [, dx, dz]) {
  const x = Math.floor(idx / SIZE) + dx, z = idx % SIZE + dz
  return x >= 0 && x < SIZE && z >= 0 && z < SIZE ? tile(x, z) : -1
}
function keyTo(idx) {
  const move = moves.find(m => neighbor(here(), m) === idx)
  assert.ok(move, `Expected adjacent destination ${idx} from ${here()}`)
  return move[0]
}
function beatDue() {
  const { currentBeatIndex: i, beats } = game.rhythm
  if (i >= beats.length || beats[i] <= music()) return false
  // The host wraps before dispatching input on the first frame of the next loop.
  // Hit a cue in that final fractional frame on its early side, inside the timing window.
  if (music() + DT < beats[i] && !(music() + 2*DT >= game.audio.musicLength &&
    beats[i] < game.audio.musicLength && game.player.lastStepBeat !== i)) return false
  near(music() + DT, beats[i], DT + EPS, 'Input on the chart beat')
  return true
}

// Shortest walking distance, including the bridges around the Archipelago's central void.
function distancesTo(target, allowed = idx => game.arenaMask[idx]) {
  const distances = new Map([[target, 0]])
  for (const [idx, d] of distances) {
    for (const move of moves) {
      const next = neighbor(idx, move)
      if (allowed(next) && !distances.has(next)) distances.set(next, d + 1)
    }
  }
  return distances
}

// Use the pillar shadows, announced gate and expanding radius to plan one safe tile per beat.
function waveAt(w, idx) {
  const x = Math.floor(idx / SIZE) - 11 - w.originX, z = idx % SIZE - 11 - w.originZ
  const angle = Math.atan2(z, x) - w.safeAngle
  return { radius: Math.hypot(x, z), inGate: Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) <= w.safeHalfArc }
}
function unsafeDuring(w, idx, from, to) {
  if (w.shadowCells.has(idx) || to < w.expandTime || (from - w.expandTime) * w.speed > w.maxRadius) return false
  const { radius, inGate } = waveAt(w, idx)
  return !inGate && radius + .6 > Math.max(0, (from - w.expandTime) * w.speed) &&
    radius - .6 < Math.min(w.maxRadius, (to - w.expandTime) * w.speed)
}

function battleKeys(hunt) {
  const { boss, rhythm } = game
  const beat = rhythm.currentBeatIndex, time = music() + DT
  const targets = hunt ? game.resonanceNodes.filter(n => !n.result && n.chain.next === n.order && n.spawnTime <= time && time <= n.expireTime) : []
  const target = targets.sort((a, b) => a.targetTime - b.targetTime)[0]
  const distances = distancesTo(target?.idx ?? here())
  const horizon = boss.hazard_horizon(beat)
  function frameTime(b) {
    if (b >= rhythm.beats.length) {
      const first = rhythm.beats.findIndex(t => t >= game.audio.musicLoopStart)
      return game.audio.musicLength + rhythm.beats[first + b - rhythm.beats.length] - game.audio.musicLoopStart
    }
    const frame = time + Math.ceil((rhythm.beats[b] - time) / DT - EPS) * DT
    return frame >= game.audio.musicLength - EPS ? frame - DT : frame
  }
  const memo = new Map()

  // Search through the announced slam beat. Waiting is a legal step and is necessary at hold shrines.
  function plan(idx, b) {
    const cacheKey = b * SIZE * SIZE + idx
    if (memo.has(cacheKey)) return memo.get(cacheKey)
    let best = { cost: Infinity }
    for (const move of [wait, ...moves]) {
      const next = neighbor(idx, move)
      if (!game.arenaMask[next]) continue
      if (boss.tectonicSlabs.some(s => s.slamBeat === b && s.cellSet.has(next))) continue
      if (boss.pendingAttacks.some(a => a.executeBeat === b && tile(a.gridX, a.gridZ) === next)) continue
      if (game.shockwaves.some(w => unsafeDuring(w, next, frameTime(b), frameTime(b+1) - DT))) continue
      const d = distances.get(next)
      let cost = d + (move === wait ? 0 : .05)
      for (const w of game.shockwaves) {
        if (frameTime(b) <= w.expandTime + w.maxRadius / w.speed && !w.shadowCells.has(next) && !waveAt(w, next).inGate) {
          const x = Math.floor(next / SIZE) - 11 - w.originX, z = next % SIZE - 11 - w.originZ
          cost += (target ? .06 : .8) * Math.hypot(x - 3 * Math.cos(w.safeAngle), z - 3 * Math.sin(w.safeAngle))
        }
      }
      // Let the approach frame close before stepping directly onto a tap/chain.
      if (target && target.kind !== 'hold' && !d && rhythm.beats[b] < target.targetTime - .30) cost += 2
      if (b < horizon) cost += plan(next, b + 1).cost
      if (cost < best.cost) best = { cost, move }
    }
    memo.set(cacheKey, best)
    return best
  }

  const { move } = plan(here(), beat)
  assert.ok(move, 'No safe battle route: ' + describe())
  return move === wait ? [] : [move[0]]
}

function input(hunt = true) {
  if (music() + DT >= game.audio.musicLength - EPS || !beatDue()) return []
  switch (game.subMode) {
    case 'Battle': return battleKeys(hunt)
    case 'Path': return [keyTo(game.windingPath.cells[game.windingPath.nextTargetIdx].idx)]
    case 'LivingBridge': {
      const b = game.livingBridge
      const blocked = new Set(b.blockers.map(p => p.idx))
      const distances = distancesTo(tile(b.leftX, b.goalZ), i => b.cellSet.has(i) && !blocked.has(i))
      const step = moves.find(m => distances.get(neighbor(here(), m)) < distances.get(here()))
      assert.ok(step, 'No open branch to bridge exit: ' + describe())
      return [step[0]]
    }
    case 'CloudHop': {
      const h = game.cloudHop
      if (h.vault) return []
      const island = h.islands[h.activeIsland]
      const distances = distancesTo(island.launchCell, i => island.cells.has(i))
      const step = moves.find(m => distances.get(neighbor(here(), m)) < distances.get(here()))
      assert.ok(step, 'No route to launch pad')
      const landing = neighbor(here(), step)
      const nextBeat = game.rhythm.beats[game.rhythm.currentBeatIndex + 1] ?? game.audio.musicLength
      if (landing === h.strike?.idx && h.strike.slamTime < nextBeat - EPS) return []
      return [step[0]]
    }
    case 'Spiral': return game.spiralCutscene.rings.some(r => !r.result && Math.abs(game.spiralCutscene.timer + DT - r.hitTime) <= DT + EPS) ? [17] : []
    case 'Finisher': return Math.abs(music() + DT - game.finisher.hitTime) <= DT ? [17] : []
    default: return []
  }
}

const parts = new Set(['boss/heart', ...Array.from({ length: 26 }, (_, i) => 'boss/shell/' + i)])
function vector(v, label) {
  assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) &&
    (v.w === undefined || Number.isFinite(v.w)), 'Non-finite ' + label)
}
function sampleArt(s, seen) {
  const f = artFrame()
  assert.equal(f.subMode, s.subMode)
  assert.equal(f.world, s.level - 1)
  for (const v of [f.eye, f.aim, f.light]) vector(v, 'camera/light')
  assert.ok([f.fov, f.floorColor, f.airTint].every(Number.isFinite))
  const monolith = new Set(), fissures = new Set(), rendered = new Set()
  let heroes = 0, scenery = 0, floors = 0
  for (const node of f.nodes) {
    const { key, worldPosition: p, localRotation: r, localScale: q } = node
    for (const v of [p, r, q, node.Mesh.color]) vector(v, key)
    assert.ok(q.x > 0 && q.y > 0 && q.z > 0, 'Nonpositive scale: ' + key)
    if (key !== 'ground') {
      assert.equal(q.x, q.y, 'Unequal cube sides: ' + key)
      assert.equal(q.y, q.z, 'Unequal cube sides: ' + key)
    }
    if (Number.isInteger(key)) {
      floors++
      if (s.subMode === 'LivingBridge' && key === tile(0, 0) && f.travel > .45 && f.travel < .55) {
        assert.ok(node.Mesh.color.y > node.Mesh.color.x, 'South forest color ' + node.color.toString(16) + ' at ' + f.travel + ', height ' + p.y)
        seen.forestSouth = true
      }
      if (s.subMode === 'LivingBridge' && key === tile(0, 19)) {
        if (f.travel > .45 && f.travel < .55) assert.ok(node.Mesh.color.x > node.Mesh.color.y, 'North still in Golden Caldera')
        if (f.travel > .92 && node.Mesh.color.y > node.Mesh.color.x) seen.forestNorth = true
      }
      continue
    }
    rendered.add(key)
    if (key === 'player') {
      heroes++
      assert.equal(node.surface, 'hero')
      assert.ok(Math.max(q.x, q.y, q.z) < 1.5)
    }
    if (key.startsWith('boss/')) {
      assert.ok(!monolith.has(key) && !fissures.has(key), 'Duplicate boss cube ' + key)
      if (key.startsWith('boss/fissure/')) {
        assert.equal(node.surface, 'light')
        assert.ok([0xf2be5c, 0xffe4a0].includes(node.color))
        fissures.add(key)
      } else monolith.add(key)
    }
    if (s.subMode === 'Battle' && key.startsWith('biome/') && Math.max(q.x, q.z) > .20) {
      scenery++
      // Project the three rotated half-axes onto X and Z (XYZ Euler order).
      const cx = Math.cos(r.x), cy = Math.cos(r.y), cz = Math.cos(r.z)
      const sx = Math.sin(r.x), sy = Math.sin(r.y), sz = Math.sin(r.z)
      const rx = (q.x * Math.abs(cy * cz) + q.y * Math.abs(cy * sz) + q.z * Math.abs(sy)) / 2
      const rz = (q.x * Math.abs(sx * sz - cx * sy * cz) + q.y * Math.abs(sx * cz + cx * sy * sz) +
        q.z * Math.abs(cx * cy)) / 2
      assert.ok(p.x + rx <= -11.64 || p.x - rx >= 10.64 || p.z + rz <= -11.64 || p.z - rz >= 10.64,
        `${s.world} ${key} overlaps arena at (${p.x}, ${p.z})`)
    }
  }
  assert.equal(heroes, 1)
  assert.equal(floors, SIZE * SIZE)
  if (s.subMode !== 'Menu') assert.deepEqual(monolith, parts, 'Incomplete sculpture in ' + s.subMode)
  const blend = f.travel < 0 ? 0 : f.travel ** 2 * (3 - 2 * f.travel)
  const cracked = (s.level - 1 + blend) * .20 + s.damageRatio * .45 >= .16
  assert.deepEqual(fissures, new Set(cracked ? [0,1,2,3].map(i => 'boss/fissure/' + i) : []))
  if (s.subMode === 'Battle') assert.ok(scenery > 0)
  if (s.subMode === 'Battle' && !s.hitstop) for (const w of game.shockwaves) {
    if (music() < w.startTime || music() >= w.expandTime + w.maxRadius / w.speed) continue
    for (const j of w.coverPillars.keys()) for (const part of ['0', '1', 'cap']) {
      const key = `cover/${w.id}/${j}/${part}`
      assert.ok(rendered.has(key), 'Missing cover cube ' + key)
    }
  }
  if (s.subMode === 'Path') assert.equal(rendered.has('path/gate'), game.windingPath.gate.active)
  if (s.subMode === 'Spiral') for (const [j, r] of game.spiralCutscene.rings.entries()) {
    if (!r.result && game.spiralCutscene.timer >= r.spawnTime) {
      assert.ok(rendered.has('aerial/' + j + '/0/0'))
      seen.aerial.add(j)
    }
  }
  if (s.subMode === 'LivingBridge') for (const p of game.livingBridge.blockers) {
    if (s.hitstop > 0) continue // A new warning appears when the frozen visual clock resumes.
    assert.ok(rendered.has('pillar/' + p.id), 'Missing obsidian blocker: ' + p.id)
    if (!p.resolved) {
      assert.ok(rendered.has('pillar/' + p.id + '/warning'))
      seen.warned.add(p.id)
    }
  }
  assert.ok(f.nodes.size < 1320, `${f.nodes.size} visible nodes in ${s.subMode}`)
  return f.nodes.size
}

function assertCrossfades(events, tracks, loopVoices) {
  const plays = events.filter(e => e.kind === 'play' && e.path !== 'assets/audio/hit.ogg')
  const entries = plays.filter(p => !loopVoices.has(p.id))
  assert.deepEqual(entries.map(p => p.path), tracks.map(track => 'assets/audio/' + track + '.ogg'))
  assert.ok(entries.every(p => p.offset === 0))
  for (let i = 1; i < plays.length; i++) {
    const previous = plays[i-1], next = plays[i], track = next.path
    if (loopVoices.has(next.id)) continue
    assert.notEqual(next.id, previous.id)
    assert.equal(next.volume, 0)
    const atStart = events.filter(e => e.kind === 'volume' && e.emittedAt === next.emittedAt)
    assert.ok(atStart.some(e => e.id === previous.id && e.volume === 0 && e.seconds === 2), 'Outgoing ramp: ' + track)
    assert.ok(atStart.some(e => e.id === next.id && e.volume === game.audio.musicVolume && e.seconds === 2), 'Incoming ramp: ' + track)
    const stops = events.filter(e => e.kind === 'stop' && e.id === previous.id)
    assert.equal(stops.length, 1)
    const overlap = stops[0].emittedAt - next.emittedAt
    assert.ok(overlap >= 2 - EPS && overlap < 2 + DT + EPS, 'Outgoing voice must survive the full fade: ' + track)
  }
}

function assertSoundEffects() {
  const effects = new Set()
  for (const [i, event] of audioEvents.entries()) {
    if (event.kind !== 'sfx') continue
    const play = audioEvents[i+1], gain = audioEvents[i+2]
    assert.ok(event.gain > 0 && event.gain <= 1)
    assert.deepEqual([play.kind, play.path, play.emittedAt], ['play', 'assets/audio/hit.ogg', event.emittedAt])
    assert.deepEqual([gain.kind, gain.id, gain.volume], ['volume', play.id, event.gain])
    effects.add(event.sfx)
  }
  assert.deepEqual(effects, new Set(['hit','perfect','shatter','stage_break','slam','damage','miss','phase']))
}

function assertPath() {
  const p = game.windingPath
  assert.ok(p.active)
  assert.equal(p.cells.length, p.cellSet.size)
  assert.equal(p.goalIdx, p.cells.length - 1)
  assert.ok(p.nextTargetIdx > 0 && p.nextTargetIdx <= p.goalIdx)
  assert.equal(p.headIdx, Math.min(p.goalIdx, p.nextTargetIdx - 1 + 8))
  const directions = new Set(), mask = new Uint8Array(SIZE * SIZE)
  for (const [j, c] of p.cells.entries()) {
    assert.equal(c.idx, tile(c.gx, c.gz))
    assert.ok(p.cellSet.has(c.idx))
    const neighbors = moves.filter(m => p.cellSet.has(neighbor(c.idx, m)))
    assert.equal(neighbors.length, j === 0 || j === p.goalIdx ? 1 : 2, 'Path must be a single unbranched tile chain')
    if (j) {
      assert.equal(distance(p.cells[j - 1].idx, c.idx), 1)
      directions.add(c.idx - p.cells[j - 1].idx)
    }
    if (j > p.collapsedIdx && j <= p.headIdx) mask[c.idx] = 1
  }
  assert.ok(directions.size >= 3, 'Path must bend in both lateral directions')
  assert.deepEqual(game.arenaMask, mask)
  assert.equal(mask[here()], 1)
}

function enterMode(s) {
  const i = s.level - 1
  if (s.subMode === 'Battle') {
    assert.deepEqual([s.actLabel, s.world, s.bossForm], stages[i].slice(0, 3))
    assert.equal(s.boss, 'THE MONOLITH')
    assert.ok(game.boss instanceof game.Boss_Monolith)
    assert.equal(s.maxHealth, 200)
    assert.equal(s.health, 200 - 40 * i)
    assert.equal(game.boss.threshold, Math.max(1, s.health - 40))
    assert.equal(s.phase, s.level)
    assert.equal(game.arenaMask.length, 484)
    if (i === 1) {
      assert.equal(game.arenaMask[tile(11, 11)], 0)
      for (const x of [4, 17]) for (const z of [4, 17]) assert.equal(game.arenaMask[tile(x, z)], 1)
    }
  } else if (game.worldTransition.active) {
    const w = game.worldTransition
    assert.deepEqual([s.subMode, s.transitionName], transitions[i])
    assert.deepEqual([w.fromStage, w.toStage], [i, i + 1])
    assert.equal(s.health, 160 - 40 * i)
    if (s.subMode === 'Path') {
      assertPath()
      const p = game.windingPath
      assert.equal(p.goalIdx, 30)
      assert.equal(p.headIdx, 8)
      assert.equal(p.gateIdx, 15)
      assert.deepEqual(p.gate, { idx: 15, cellIdx: p.cells[15].idx, active: true, shattered: false })
    }
    if (s.subMode === 'Spiral') {
      const rings = game.spiralCutscene.rings, upcoming = game.rhythm.beats.filter(t => t > music())
      assert.equal(rings.length, 5)
      for (const [j, steps] of [3, 6, 9, 12, 14].entries()) {
        near(music() + rings[j].hitTime, upcoming[steps - 1], EPS, 'Spiral cue on the live chart')
        assert.ok(rings[j].spawnTime < rings[j].hitTime)
      }
    }
    if (s.subMode === 'LivingBridge') {
      const b = game.livingBridge, cells = new Set()
      assert.deepEqual([b.active, b.leftX, b.rightX, b.startZ, b.goalZ, b.crossRows],
        [true, 8, 13, 1, 20, [1,6,11,16,20]])
      for (let z = 1; z <= 20; z++) for (let x = 8; x <= 13; x++) {
        if (x === 8 || x === 13 || b.crossRows.includes(z)) cells.add(tile(x,z))
      }
      assert.deepEqual(b.cellSet, cells)
      assert.deepEqual(game.arenaMask, Uint8Array.from({ length: SIZE ** 2 }, (_, i) => Number(cells.has(i))))
      assert.deepEqual(b.bloomedCells, new Set([tile(8,1)]))
    }
    if (s.subMode === 'CloudHop') {
      const h = game.cloudHop, mask = new Uint8Array(SIZE ** 2)
      assert.equal(h.islands.length, 7)
      for (const [j, island] of h.islands.entries()) {
        assert.equal(island.id, j)
        near(island.y, .8 + .7*j, EPS, 'Terrace elevation')
        const center = tile(island.cx, island.cz), body = new Set()
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
          body.add(tile(island.cx + dx, island.cz + dz))
        assert.deepEqual(island.cells, new Set([...body, ...island.bridgeCells]))
        const bridge = [...island.bridgeCells].sort((a,b) => distance(a,center) - distance(b,center))
        assert.equal(bridge.length, 2)
        assert.deepEqual(bridge.map(i => distance(i,center)), [2,3])
        assert.equal(distance(...bridge), 1)
        assert.equal(island.launchCell, bridge[1])
        assert.equal(island.strikeCells.length, 1)
        assert.ok(body.has(island.strikeCells[0]) && island.strikeCells[0] !== center)
        for (const i of island.cells) {
          assert.equal(mask[i], 0, 'Terraces overlap')
          mask[i] = 1
        }
      }
      assert.equal(h.goalCell, h.islands[6].launchCell)
      assert.deepEqual(game.arenaMask, mask)
    }
  } else if (s.subMode === 'Finisher') {
    assert.equal(s.health, 1)
    assert.ok(game.finisher.active)
    const beats = game.rhythm.beats.filter(t => t > music())
    near(game.finisher.hitTime, beats[2], EPS, 'Finisher on third beat')
  } else if (s.subMode === 'Finale') {
    assert.equal(game.finisher.strikes, 1)
    assert.equal(game.finisher.misses, 0)
    assert.equal(s.health, 0)
    near(music(), 0, EPS, 'Serene Finale starts at zero')
  }
}

function evidence() {
  return {
    keys: new Set(), slams: new Set(), strikes: new Set(), chains: new Map(), volleys: 0,
    dodges: new Set(), coverDodges: new Set(), bridgeCells: new Set(), warned: new Set(), landedBlockers: new Set(),
    switches: 0, lastLane: 8, skyWarnings: new Set(), aerial: new Set(),
    cloudSteps: [], departures: [], landings: [], pathSteps: [], spiralHits: 0, collapsed: false,
    flying: new Set(), impacts: new Set(), holdPulses: new Map(), perfectNodes: 0,
    lifts: new Set()
  }
}

function assertSlab(s, stage) {
  const pattern = stages[stage][3]
  assert.equal(s.kind, pattern[s.sequence % pattern.length])
  if (['checker-4x4', 'press-x', 'press-z'].includes(s.kind)) {
    const center = 7 + (s.sequence % 3) * 3
    for (let idx = 0; idx < game.arenaMask.length; idx++) {
      const x = Math.floor(idx / SIZE), z = idx % SIZE
      const danger = s.kind === 'checker-4x4'
        ? (Math.floor(x / 4) + Math.floor(z / 4) + s.sequence) % 2 === 0
        : Math.abs((s.kind === 'press-x' ? x : z) - center) > 2
      assert.equal(s.cellSet.has(idx), Boolean(game.arenaMask[idx] && danger), `${s.kind} at (${x}, ${z})`)
    }
  }
  if (s.kind === 'meteor-drop' || s.kind === 'sky-pillars') {
    assert.equal(s.pillar.kind, stage === 2 ? 'meteor' : 'pillar')
    assert.equal(s.cellSet.size, stage === 2 ? 9 : 4)
    assert.equal(s.pillar.resolved, s.resolved)
    assert.equal(s.pillar.slamTime, s.slamTime)
  }
}

function battleTick(keys, seen) {
  const { boss, player, levelIndex: stage } = game
  const beat = game.rhythm.currentBeatIndex, time = music() + DT, hp = boss.health
  const nodes = game.resonanceNodes.filter(n => !n.result), waves = game.shockwaves.slice()
  const slabs = boss.tectonicSlabs.filter(s => !s.resolved)
  const bolts = game.bolts.filter(b => !b.arrived)
  const due = bolts.filter(b => time + 1e-10 >= b.startTime + b.duration)
  const start = here(), shatters = player.shatters, playerHp = player.hp
  const perfects = player.perfects
  const step = moves.find(m => keys.includes(m[0]))
  const landing = step ? neighbor(start, step) : start
  assert.equal(game.arenaMask[landing], 1)
  for (const slab of slabs) {
    const lift = boss.get_tile_lift(slab.cells[0], music())
    if (lift.danger > 0 && lift.lift > .1) seen.lifts.add(slab.id)
  }
  advance(DT, keys)
  if (game.subMode === 'Battle') assert.equal(here(), landing, 'WASD landing: ' + describe())
  if (step) seen.keys.add(step[0])
  for (const s of slabs) if (s.resolved) {
    assert.equal(beat, s.slamBeat)
    assertSlab(s, stage)
    assert.ok(seen.lifts.has(s.id), 'Slam must follow a raised warning: ' + s.kind)
    assert.ok(s.cells.length > 0 && !s.cellSet.has(landing), 'Caught in ' + s.kind)
    seen.slams.add(stage)
  }
  for (const n of nodes) {
    if (n.kind === 'hold' && n.lastPulse === beat && n.holdBeatsLeft === 1 && landing === n.idx)
      seen.holdPulses.set(n.id, beat)
    if (!n.triggered || n.result === 'cancel') continue
    near(n.resolvedTime, time, EPS, 'New node resolution')
    assert.ok(step || n.kind === 'hold')
    assert.equal(landing, n.idx, 'Node must activate on its own tile')
    assert.ok(['perfect', 'good'].includes(n.result))
    if (n.result === 'perfect') {
      near(n.resolvedTime, n.targetTime, .35, 'Perfect node timing')
      seen.perfectNodes++
    }
    if (game.subMode === 'Battle') {
      const kind = ['chain', 'shatter'].includes(n.kind) ? n.kind : 'strike'
      assert.ok(game.bolts.some(b => b.kind === kind && Math.abs(b.startTime - time) < EPS &&
        b.startX === n.gx - 11 && b.startZ === n.gz - 11), 'Node must emit a bolt from its tile')
    }
    if (n.kind === 'shatter') {
      const volley = game.bolts.filter(b => b.kind === 'shatter' && Math.abs(b.startTime - time) <= .12 + EPS)
      assert.deepEqual(volley.map(b => b.damage), [4,3,3])
      volley.forEach((b,j) => near(b.startTime, time + j*.06, EPS, 'Volley stagger'))
      assert.equal(player.shatters, shatters + 1)
      assert.equal(game.timingFeedback.kind, 'shatter')
      if (game.eventBanner.text === 'SHATTER VOLLEY') {
        assert.equal(game.eventBanner.sub, '10 DAMAGE')
        seen.volleyBanner = true
      }
      assert.ok(game.cameraPunch >= .9 && game.hitstopTimer >= .065)
      seen.volleys++
    } else {
      const bolt = game.bolts.find(b => Math.abs(b.startTime - time) < EPS && b.kind === (n.kind === 'chain' ? 'chain' : 'strike'))
      const base = n.kind === 'hold' ? 10 : n.kind === 'chain' ? 4 : 5
      const bonus = n.kind === 'chain' && n.nextIdx === -1 ? 6 : 0
      if (game.subMode === 'Battle') assert.equal(bolt?.damage, base + bonus + (n.kind !== 'hold' && n.result === 'perfect' ? 2 : 0))
    }
    seen.strikes.add(n.kind)
    if (n.kind === 'hold') {
      assert.equal(stage, 3)
      assert.equal(n.holdBeatsLeft, 0)
      assert.equal(seen.holdPulses.get(n.id), beat - 1, 'Two consecutive shrine beats')
    }
    if (n.kind === 'chain') {
      if (!seen.chains.has(n.chainId)) seen.chains.set(n.chainId, [])
      const chain = seen.chains.get(n.chainId)
      assert.equal(n.order, chain.length + 1)
      if (chain.length) assert.equal(chain[chain.length - 1].nextIdx, n.idx)
      chain.push(n)
    }
  }
  for (const w of waves) {
    assert.equal(w.safeHalfArc, .56)
    assert.ok(w.expandTime > w.startTime)
    assert.ok(w.coverPillars.length >= 1 && w.shadowCells.size >= 1)
    const { inGate, radius } = waveAt(w, landing)
    const front = (time - w.expandTime) * w.speed
    if (front >= 0 && front <= w.maxRadius && Math.abs(front - radius) < .6) {
      assert.ok(inGate || w.shadowCells.has(landing), 'Exposed to Breach Wave ' + w.id)
      assert.equal(player.hp, playerHp, 'Breach Wave damage')
      seen.dodges.add(w.id)
      if (!inGate && !w.pillarCells.has(landing)) seen.coverDodges.add(w.id)
    }
    assert.equal(w.hitPlayer, false, `Bot hit by wave at ${describe()}, runTime ${game.runElapsed}, started ${w.startTime}`)
  }
  assert.equal(player.perfects - perfects, nodes.filter(n => n.result === 'perfect').length)
  for (const b of bolts) {
    if (!b.arrived && time > b.startTime && time < b.startTime + b.duration) {
      assert.ok(Math.hypot(b.x - b.startX, b.y - b.startY, b.z - b.startZ) > 0)
      seen.flying.add(b.id)
    }
    if (b.arrived) {
      near(Math.hypot(b.x - b.targetX, b.y - b.targetY, b.z - b.targetZ), 0, EPS, 'Bolt arrival')
      assert.ok(seen.flying.has(b.id), 'Impact must follow flight')
      seen.impacts.add(b.kind)
    }
  }
  const damage = due.reduce((sum, b) => sum + b.damage, 0)
  if (damage) {
    assert.equal(game.bossHitPulse, 1)
    assert.ok(boss.hitRecoil > 0 && game.cameraPunch > 0)
    assert.ok(game.impactBursts.some(b => b.kind === 'boss'))
    if (game.subMode !== 'Battle') {
      assert.equal(game.hitstopTimer, .11)
      assert.ok(game.floorRipples.some(r => r.kind === 'stage'))
    }
  }
  for (const b of game.bolts) if (b.kind === 'pulse') assert.equal(b.damage, 3)
  assert.equal(boss.health, Math.max(Math.max(1, 160 - 40 * stage), hp - damage), 'Boss HP changes only on impact')
}

function transitionTick(mode, keys, seen) {
  const { windingPath: p, cloudHop: h, livingBridge: bridge, spiralCutscene: cut, player } = game
  const start = here(), island = h.activeIsland, hits = cut.hitsCount
  const shatters = player.shatters, combo = player.combo, hp = player.hp
  const move = moves.find(m => keys.includes(m[0]))
  const landing = move ? neighbor(start, move) : start
  if (mode === 'Path') {
    assertPath()
    if (p.collapsedIdx >= 0) seen.collapsed = true
    if (move) assert.equal(landing, p.cells[p.nextTargetIdx].idx)
  }
  if (mode === 'CloudHop' && h.strike) {
    assert.equal(h.strike.islandId, island)
    assert.ok(h.islands[island].strikeCells.includes(h.strike.idx))
    assert.ok(h.strike.spawnTime < h.strike.slamTime)
    seen.skyWarnings.add(island)
  }
  advance(DT, keys)
  if (mode === 'Path' && move) {
    if (game.subMode === 'Path') assert.equal(here(), landing)
    seen.pathSteps.push(landing)
    if (landing === p.gate.cellIdx) {
      assert.deepEqual([p.gate.active, p.gate.shattered], [false, true])
      assert.deepEqual([player.shatters, player.combo, player.hp], [shatters + 1, combo + 4, Math.min(5,hp + 1)])
      assert.ok(game.impactBursts.some(b => b.kind === 'gate'))
    }
  }
  if (mode === 'Spiral') {
    assert.equal(cut.hitsCount - hits, keys.includes(17) ? 1 : 0)
    if (cut.hitsCount > hits) assert.equal(player.hp, Math.min(5, hp + 1))
    seen.spiralHits += cut.hitsCount - hits
    if (game.subMode !== mode) assert.ok(cut.rings.every(r => r.hit && r.result === 'perfect'))
  }
  if (mode === 'LivingBridge') {
    const blockedRows = new Set()
    for (const p of bridge.blockers) {
      assert.equal(p.kind, 'blocker')
      assert.ok([bridge.leftX,bridge.rightX].includes(p.gx) && !bridge.crossRows.includes(p.gz))
      assert.ok(!blockedRows.has(p.gz), 'Both branches blocked')
      blockedRows.add(p.gz)
      assert.ok(p.spawnTime < p.slamTime)
      if (p.resolved) {
        assert.ok(seen.warned.has(p.id), 'Blocker landed without a warning')
        seen.landedBlockers.add(p.id)
      } else assert.ok(game.fallingPillars.includes(p))
    }
    assert.ok(bridge.cellSet.has(landing) && bridge.bloomedCells.has(landing))
    assert.equal(here(), landing, 'Bot hit an obsidian blocker')
    seen.bridgeCells.add(landing)
    assert.deepEqual(bridge.bloomedCells, seen.bridgeCells)
    if (move && move[1]) assert.ok(bridge.crossRows.includes(player.gridZ))
    if ([bridge.leftX,bridge.rightX].includes(player.gridX) && seen.lastLane !== player.gridX) {
      seen.switches++
      seen.lastLane = player.gridX
    }
  }
  if (mode === 'CloudHop') {
    const current = h.islands[island]
    if (move) {
      assert.ok(current.cells.has(landing))
      assert.equal(here(), landing, 'Cloud step: ' + describe() + ', elapsed ' + game.runElapsed)
      if (current.bridgeCells.has(landing)) seen.cloudSteps.push(landing)
      if (landing === current.launchCell) {
        seen.departures.push(island)
        if (island < 6) {
          assert.ok(h.vault?.superVault)
          assert.equal(player.combo, combo + 3, 'Launch step plus super vault')
        } else assert.equal(game.subMode, 'Battle')
      }
    }
    if (h.activeIsland !== island) {
      assert.equal(h.activeIsland, island + 1)
      assert.equal(here(), h.islands[island+1].entryCell)
      seen.landings.push(island+1)
    }
  }
}

function expectedTrack(s, mode) {
  if (s.subMode === 'Finale') return 'animus'
  if (mode === 'suite') {
    if (s.level === 5 || s.subMode === 'CloudHop') return 'animus'
    if (s.level === 4 || s.subMode === 'LivingBridge') return 'animus2'
  }
  return 'chrome'
}

function invariants(s) {
  assert.equal(game.can_parry(), false)
  assert.equal(s.canParry, false)
  assert.equal(s.parries, 0)
  assert.equal(game.player.parries, 0)
  if (game.boss) {
    assert.equal(game.boss.maxHealth, 200)
    assert.equal(s.health, game.boss.health)
    near(s.damageRatio, 1 - s.health / 200, EPS, 'Monolith damage ratio')
  }
  for (const value of [s.hitRecoil, s.cameraPunch, s.cameraTrauma, s.bossHitPulse, s.playerHurtFlash])
    assert.ok(value >= 0 && value <= 1)
  assert.ok(s.hitstop >= 0 && s.hitstop <= .11)
  near(game.cameraShake, s.cameraTrauma ** 2, EPS, 'Trauma squared')
}

function campaign(mode) {
  session.exports.set_random_seed(1) // Exercises both chain lengths on both soundtracks with the current attack cadence.
  const seen = evidence(), segments = [], menu = snapshot()
  assert.deepEqual([menu.state, menu.subMode, here()], ['Menu', 'Menu', tile(11, 4)])
  assert.equal(menu.musicMode, mode)
  const menuPlay = audioEvents.findIndex(e => e.kind === 'play' && e.id === game.audio.musicHandle)
  assert.equal(audioEvents[menuPlay].path, 'assets/audio/main_menu.ogg')
  let peak = sampleArt(menu, seen)
  invariants(menu)
  advance(DT, [17])
  assert.equal(game.subMode, 'Intro')
  const startTime = get_time()
  let previous, handle = game.audio.musicHandle, chartStart = startTime
  const loopVoices = new Set()
  for (let tick = 0; tick <= 300 / DT; tick++) {
    const s = snapshot()
    invariants(s)
    assert.equal(s.musicMode, mode)
    const track = expectedTrack(s, mode)
    assert.equal(game.audio.currentMusicId, 'assets/audio/' + track + '.ogg')
    assert.equal(game.audio.musicLength, { chrome: 144, animus2: 98.5, animus: 75 }[track])
    if (handle !== game.audio.musicHandle) {
      if (mode === 'single' && track === 'chrome') {
        // At natural EOF the host rolls the same score onto a new playback handle.
        // Require immediate, full-volume continuation with no crossfade or clock drift.
        const now = get_time(), elapsed = now - chartStart
        assert.ok(elapsed >= 144 - EPS && elapsed < 144 + DT + EPS)
        const events = audioEvents.filter(e => e.emittedAt === now)
        const play = events.find(e => e.kind === 'play' && e.id === game.audio.musicHandle)
        assert.equal(play.volume, game.audio.musicVolume)
        near(play.offset, elapsed - 144, EPS, 'Chrome loop overshoot')
        assert.ok(events.some(e => e.kind === 'stop' && e.id === handle && !e.seconds))
        assert.equal(game.audio.outgoingHandle, 0)
        loopVoices.add(play.id)
        chartStart += 144
      } else {
        assert.notEqual(s.subMode, previous, 'Music restarted within segment')
        assert.ok(s.subMode === 'Finale' || (mode === 'suite' && ['LivingBridge','CloudHop'].includes(s.subMode)))
        chartStart = get_time()
      }
      handle = game.audio.musicHandle
    }
    near(music(), get_time() - chartStart, EPS, 'Continuous chart clock')
    peak = Math.max(peak, sampleArt(s, seen))
    if (s.state === 'Victory') break
    assert.equal(s.state, 'Playing', describe())
    if (s.subMode !== previous) {
      enterMode(s)
      segments.push({ mode: s.subMode, name: s.subMode === 'Battle' ? s.actLabel + ' · ' + s.world :
        s.transitionName || s.subMode, tick, hp: s.health })
      if (s.subMode === 'Path') seen.pathRoute = game.windingPath.cells.slice(1).map(c => c.idx)
      if (s.subMode === 'CloudHop') seen.cloudRoute = game.cloudHop.islands.flatMap(i => [...i.bridgeCells].sort((a,b) => distance(a,i.entryCell) - distance(b,i.entryCell)))
      previous = s.subMode
    }
    const keys = input()
    if (s.subMode === 'Battle') battleTick(keys, seen)
    else if (game.worldTransition.active) transitionTick(s.subMode, keys, seen)
    else advance(DT, keys)
  }
  const end = snapshot(), ticks = Math.round(end.runTime / DT)
  assert.deepEqual([end.state, end.subMode, end.health], ['Victory', 'Finale', 0])
  near(end.runTime, get_time() - startTime, EPS, 'Active time from Intro entry through Victory')
  assert.deepEqual(segments.map(s => s.mode), ['Intro', 'Battle', 'Path', 'Battle', 'Spiral', 'Battle',
    'LivingBridge', 'Battle', 'CloudHop', 'Battle', 'Finisher', 'Finale'])
  assert.deepEqual(segments.map(s => s.hp), [200,200,160,160,120,120,80,80,40,40,1,0])
  assert.ok(end.runTime >= 100 && end.runTime <= 300, 'Full unpaused campaign must take 100–300 seconds')
  assert.deepEqual(seen.keys, new Set(moves.map(m => m[0])))
  assert.deepEqual(seen.slams, new Set([0,1,2,3,4]))
  assert.deepEqual(seen.strikes, new Set(['tap', 'hold', 'chain', 'shatter']))
  const complete = [...seen.chains.values()].filter(c => c.at(-1).nextIdx === -1)
  assert.deepEqual(new Set(complete.map(c => c.length)), new Set([2,3]), 'Both complete chain lengths')
  assert.ok(seen.perfectNodes && end.perfects && seen.volleys && seen.volleyBanner)
  assert.ok(seen.coverDodges.size, 'Dodge a Breach Wave behind a pillar outside the Safe Gate')
  assert.equal(end.shatters, seen.volleys + 1)
  for (const kind of ['strike','chain','pulse','shatter']) assert.ok(seen.impacts.has(kind), 'Missing bolt impact: ' + kind)
  assert.ok(seen.collapsed)
  assert.deepEqual(seen.pathSteps, seen.pathRoute)
  assert.equal(seen.spiralHits, 5)
  assert.equal(seen.aerial.size, 5)
  assert.ok(seen.switches && seen.landedBlockers.size)
  assert.ok(seen.forestSouth && seen.forestNorth, 'Forest wave must reach both ends of the bridge')
  assert.deepEqual(seen.departures, [0,1,2,3,4,5,6])
  assert.deepEqual(seen.landings, [1,2,3,4,5,6])
  assert.equal(seen.skyWarnings.size, 7)
  assert.deepEqual(seen.cloudSteps, seen.cloudRoute)
  const tracks = mode === 'suite' ? ['main_menu','chrome','animus2','animus','animus'] : ['main_menu','chrome','animus']
  assertCrossfades(audioEvents.slice(menuPlay), tracks, loopVoices)
  console.log(mode + ' | Menu → Victory | WASD only')
  for (const [i, s] of segments.entries()) {
    const frames = (segments[i + 1]?.tick ?? ticks) - s.tick
    const duration = { Intro: 2.4, Spiral: 7.5, Finale: 5.5 }[s.mode]
    if (duration) near(frames * DT, duration, EPS, s.name + ' duration')
    const hp = s.mode === 'Battle' ? ' | boss HP ' + s.hp + ' → ' + segments[i+1].hp : ''
    console.log(`  ${s.name} | ${frames} ticks | ${(frames * DT).toFixed(3)} s${hp}`)
  }
  console.log(`Active runTime | ${ticks} ticks at 30 Hz | ${end.runTime.toFixed(3)} s | peak visible nodes ${peak}`)
  console.log(`Combat | ${end.hits} hits | ${end.misses} ${end.misses === 1 ? 'miss' : 'misses'} | ${end.perfects} perfects | ${end.parries} parries | ${end.shatters} shatters (${seen.volleys} volleys + gate)`)
  console.log(`Combat | chains 2 and 3 | hold shrine completed | ${seen.dodges.size} Breach Waves dodged (${seen.coverDodges.size} behind cover) | best combo ${end.best} | HP ${end.hp}/5`)
  console.log(`Traversal | 30 path steps | 5 rings | ${seen.switches} lane switches | ${seen.landedBlockers.size} landed blockers | ${seen.bridgeCells.size} bloomed cells | 7 terraces, 6 super vaults`)
  console.log('Audio | ' + tracks.map(t => t + '.ogg').join(' → ') + ' | 2.0 s crossfades at offset 0 | natural track loops ' + loopVoices.size)
}

function until(predicate, seconds, step = () => advance(DT)) {
  for (let tick = 0; tick < Math.ceil(seconds / DT) && !predicate(); tick++) {
    assert.equal(snapshot().state, 'Playing', describe())
    step()
  }
  assert.ok(predicate(), 'Timed out: ' + describe())
}

function assertCleared() {
  for (const list of [game.resonanceNodes, game.shockwaves, game.bolts,
    game.fallingPillars, game.floorRipples, game.impactBursts, game.livingBridge.blockers,
    game.windingPath.cells, game.cloudHop.islands, game.spiralCutscene.rings]) assert.equal(list.length, 0)
  for (const scene of [game.worldTransition, game.windingPath, game.livingBridge, game.cloudHop, game.spiralCutscene, game.finisher])
    assert.equal(scene.active, false)
  assert.equal(game.livingBridge.bloomedCells.size, 0)
  assert.equal(game.livingBridge.cellSet.size, 0)
  assert.equal(game.finisher.strikes, 0)
  assert.equal(game.finaleTimer, 0)
}

function assertFresh(mode) {
  const s = snapshot()
  assert.equal(s.state, mode === 'Menu' ? 'Menu' : 'Playing')
  assert.equal(s.subMode, mode)
  assert.deepEqual([s.level, s.hp, s.health, s.maxHealth], [1, 5, 200, 200])
  assert.deepEqual([s.runTime, s.hits, s.misses, s.perfects, s.shatters, s.parries, s.combo, s.best], Array(8).fill(0))
  assert.equal(game.introTimer, 0)
  assert.equal(here(), tile(11, mode === 'Menu' ? 4 : 5))
  assert.ok(game.arenaMask.every(value => value === 1))
  assertCleared()
}

function pauseDuringFade() {
  const a = game.audio
  const ids = [a.musicHandle, a.outgoingHandle]
  assert.ok(ids.every(id => id > 0) && ids[0] !== ids[1])
  const time = music(), elapsed = game.runElapsed
  const deadlines = [a.fadeInStart, a.fadeInEnd, a.outgoingUntil]
  const remaining = deadlines.map(t => t - get_time())
  assert.ok(remaining[0] < 0 && remaining[1] > 0 && Math.abs(remaining[1] - remaining[2]) < EPS)
  let cursor = audioEvents.length
  function verifyPauseEvents(paused) {
    const events = audioEvents.slice(cursor)
    assert.deepEqual(events.map(e => [e.kind, e.id, e.paused]).sort((a,b) => a[1]-b[1]),
      ids.map(id => ['pause', id, paused]).sort((a,b) => a[1]-b[1]))
    cursor = audioEvents.length
  }
  action('Pause')
  assert.equal(snapshot().state, 'Paused')
  verifyPauseEvents(true)
  advance(3, [17]) // Past both original fade deadlines.
  assert.equal(music(), time)
  assert.equal(game.runElapsed, elapsed)
  assert.equal(a.musicPaused, true)
  assert.deepEqual([a.musicHandle, a.outgoingHandle], ids)
  assert.deepEqual([a.fadeInStart, a.fadeInEnd, a.outgoingUntil], deadlines)
  assert.equal(audioEvents.length, cursor)

  action('Resume')
  verifyPauseEvents(false)
  assert.equal(snapshot().state, 'Playing')
  assert.equal(a.musicPaused, false)
  near(music(), time, EPS, 'Music at resume')
  assert.equal(game.runElapsed, elapsed)
  for (const [i, t] of [a.fadeInStart, a.fadeInEnd, a.outgoingUntil].entries())
    near(t - get_time(), remaining[i], EPS, 'Fade phase at resume')
  advance(remaining[2] - DT / 2)
  assert.deepEqual([a.musicHandle, a.outgoingHandle], ids)
  assert.equal(audioEvents.length, cursor)
  advance(DT)
  assert.equal(a.outgoingHandle, 0)
  assert.equal(a.musicHandle, ids[0])
  assert.deepEqual(audioEvents.slice(cursor).map(e => [e.kind, e.id]), [['stop', ids[1]]])
  near(music() - time, remaining[2] + DT / 2, EPS, 'Resumed music')
  near(game.runElapsed - elapsed, remaining[2] + DT / 2, EPS, 'Resumed active clock')
}

function fallOffPath() {
  until(beatDue, 2)
  assertPath()
  const off = moves.find(m => !game.windingPath.cellSet.has(neighbor(here(), m)))
  assert.ok(off && game.arenaMask[neighbor(here(), off)] === 0)
  assert.ok(music() + DT >= game.player.iframesUntil)
  const hp = game.player.hp, safe = game.windingPath.cells[game.windingPath.nextTargetIdx-1].idx
  advance(DT, [off[0]])
  assert.equal(here(), safe, 'Path rescue returns to the last safe step')
  assert.equal(snapshot().playerHurtFlash, 1)
  assert.equal(game.player.hp, hp - 1)
  assert.equal(game.subMode, 'Path')
  assertPath()
}

function retryStage(stage, offset, track) {
  until(() => game.boss.health < 200 - stage*40, 35, play)
  const elapsed = game.runElapsed
  action('Pause')
  action('RetryAct')
  const s = snapshot()
  assert.deepEqual([s.state, s.subMode, s.level, s.hp, s.health, s.maxHealth, s.combo],
    ['Playing', 'Battle', stage+1, 5, 200-stage*40, 200, 0])
  assert.equal(s.runTime, elapsed)
  assert.equal(game.arenaMask[here()], 1)
  if (stage === 1) assert.equal(game.arenaMask[tile(11,11)], 0)
  assert.equal(game.boss.tectonicSlabs.length, 0)
  assert.equal(game.boss.pendingAttacks.length, 0)
  assertCleared()
  near(music(), offset, EPS, 'Retry chart clock')
  const voice = audioEvents.find(e => e.kind === 'play' && e.id === game.audio.musicHandle)
  assert.deepEqual([voice.path, voice.offset], ['assets/audio/' + track + '.ogg', offset])
  assert.equal(game.rhythm.currentBeatIndex, game.rhythm.beats.findIndex(t => t >= offset))
}

const play = () => advance(DT, input())

// Give each attack rotation enough beats to resolve in this separate run.
// The timed campaigns above pursue live nodes from their first battle beat.
function exercisePatterns(stage) {
  const pattern = stages[stage][3], banners = new Set()
  // The first rotation has two simultaneous meteors per drop and four staggered Sky Pillars.
  const remaining = pattern.map(kind => kind === 'meteor-drop' ? 2 : kind === 'sky-pillars' ? 4 : 1)
  until(() => remaining.every(count => count === 0) && !game.boss.pendingImpacts.length, 90, () => {
    assert.equal(game.subMode, 'Battle')
    const slabs = game.boss.tectonicSlabs.filter(s => !s.resolved)
    const hp = game.player.hp, waves = game.shockwaves.slice()
    advance(DT, input(false))
    banners.add(game.eventBanner.text)
    assert.equal(game.player.hp, hp, 'Damage during rotation: ' + describe())
    for (const w of waves) assert.equal(w.hitPlayer, false, 'Breach Wave hit during rotation')
    for (const s of slabs) if (s.resolved && s.sequence < pattern.length) {
      assertSlab(s, stage)
      assert.ok(!s.cellSet.has(here()))
      assert.ok(remaining[s.sequence] > 0, 'Unexpected extra slam: ' + s.kind)
      remaining[s.sequence]--
    }
  })
  if (pattern.includes('checker-4x4')) assert.ok(banners.has('GRAND CHECKERBOARD'))
  if (pattern.includes('press-x')) assert.ok(banners.has('CONVERGING WALLS'))
}

function edgeCases() {
  action('Restart')
  assertFresh('Intro')
  advance(.4)
  pauseDuringFade()
  until(() => game.subMode === 'Battle', 3)
  for (let stage = 0; stage < 5; stage++) {
    if (stage === 1) retryStage(stage, 0, 'chrome')
    if (stage === 4) retryStage(stage, 16.18, 'animus')
    exercisePatterns(stage)
    if (stage === 4) {
      for (const [mode,track] of [['single','chrome'], ['suite','animus']]) {
        action('ToggleMusicMode')
        assert.equal(snapshot().musicMode, mode)
        assert.equal(game.audio.currentMusicId, 'assets/audio/' + track + '.ogg')
        assert.equal(music(), 0)
      }
      break
    }
    const mode = transitions[stage][0]
    until(() => game.subMode === mode, 65, play)
    if (mode === 'Path') {
      fallOffPath()
      until(() => game.windingPath.nextTargetIdx === game.windingPath.gateIdx, 15, play)
      const hp = game.player.hp, combo = game.player.combo
      until(beatDue, 2)
      advance(DT, [keyTo(game.windingPath.gate.cellIdx)])
      assert.equal(here(), game.windingPath.gate.cellIdx)
      assert.ok(game.windingPath.gate.shattered)
      assert.equal(game.player.hp, hp + 1, 'Gate heals the injured runner')
      assert.equal(game.player.combo, combo + 4, 'Step onto the shatter gate')
    }
    if (mode === 'LivingBridge') {
      until(beatDue, 2)
      const hp = game.player.hp
      advance(DT, [30]) // West of the left ribbon.
      assert.deepEqual([game.subMode, here(), game.player.hp], [mode, tile(8,1), hp - 1])
      assert.ok(game.livingBridge.bloomedCells.has(here()))
    }
    if (mode === 'CloudHop') {
      const island = game.cloudHop.islands[0]
      until(beatDue, 2)
      advance(DT, [31]) // Step onto the southern rim, then into the void.
      assert.equal(here(), tile(island.cx, island.cz - 1))
      until(beatDue, 2)
      const hp = game.player.hp
      advance(DT, [31])
      assert.deepEqual([game.subMode, here(), game.player.hp], [mode, island.entryCell, hp - 1])
    }
    until(() => game.subMode === 'Battle' && game.levelIndex === stage+1, 40, play)
  }
  action('Restart')
  assertFresh('Intro')
  action('Quit')
  assertFresh('Menu')
  assert.equal(game.audio.outgoingHandle, 0)
  assert.equal(game.rhythm.beats.length, 0)
  console.log('Controls | Path, LivingBridge and CloudHop rescues | dual-voice Pause/Resume | Stage II retry at 0 s | Stage V suite retry at 16.18 s | Restart and Quit')
  console.log('Attacks | all five stage rotations resolved and dodged, including GRAND CHECKERBOARD (checker-4x4), CONVERGING WALLS (press-x and press-z), meteor-drop and sky-pillars')
}

function checkLoopEscape() {
  const beats = game.rhythm.beats, last = beats.length - 1
  const w = { originX: game.player.gridX - 11 - 2, originZ: game.player.gridZ - 11,
    startTime: beats[last-2], expandTime: beats[last], speed: 6.4, maxRadius: 17,
    safeAngle: Math.PI, safeHalfArc: .56, shadowCells: new Set(), hitPlayer: false }
  // Two tiles east of the origin: the wave arrives after Chrome ends and before its next pickup.
  const arrival = w.expandTime + 2 / w.speed
  assert.ok(arrival > 144 && arrival < 144 + beats[0])
  assert.equal(game.boss.slab_escape_tiles(last, last, null, null, [w]).size, 0)
  const open = { ...w, safeAngle: 0 }
  assert.ok(game.boss.slab_escape_tiles(last, last, null, null, [open]).has(here()))
  const sheltered = { ...w, shadowCells: new Set([here()]) }
  assert.ok(game.boss.slab_escape_tiles(last, last, null, null, [sheltered]).has(here()))
  const end = w.expandTime + w.maxRadius / w.speed
  const nextBeats = beats.filter(t => t + 144 <= end).length
  assert.equal(game.boss.hazard_horizon(last, [], [w]), last + nextBeats)
}

function checkRecoil() {
  function shellRadius(recoil) {
    const radii = []
    monolithFigure(0, { x: 0, y: 0, z: 0 }, 0, 0, 0, 1, (key,x,y,z) => {
      if (key.startsWith('boss/shell/')) radii.push(Math.hypot(x,y,z))
    }, 0, {hitRecoil: recoil})
    assert.equal(radii.length, 26)
    return radii
  }
  const rest = shellRadius(0)
  shellRadius(1).forEach((radius,i) => near(radius - rest[i], .65, EPS, 'Radial shell recoil'))
}

boot()
checkRecoil()
for (const [i,t] of game.make_animus_beats().slice(0,32).entries())
  near(t, .713 + i*.4987, .00051, 'Animus opening beat ' + i)
campaign('suite')
edgeCases()
assert.equal(game.UIAction.ToggleMusicMode, 13)
action('ToggleMusicMode')
campaign('single')
action('Quit')
action('ToggleMusicMode')
assert.equal(snapshot().musicMode, 'suite')
assertFresh('Menu')
action('Restart')
assertFresh('Intro')
assert.equal(game.audio.currentMusicId, 'assets/audio/chrome.ogg')
until(() => game.subMode === 'Battle', 3)
checkLoopEscape()
assertSoundEffects()
action('Quit')
assertFresh('Menu')
console.log('ToggleMusicMode | suite → single → suite passed')
console.log('Regression checks | Breach Wave escape across the track loop | shell recoil 0.65 | all 8 semantic SFX with SDK fallback')
