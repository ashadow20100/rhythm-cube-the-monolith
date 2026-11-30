import * as game from './gameplay.js'
import {tickHost, camera, cubes, audioEvents} from './host.js'

export {game, camera, cubes, audioEvents}
export {hitstopTimer, cameraPunch, cameraTrauma, playerHurtFlash, bossHitPulse,
  impactBursts, floorRipples, fallingPillars, livingBridge, musicMode} from './gameplay.js'
export const names = game.STAGES.map(act => act.world)
export const bosses = game.STAGES.map(act => act.form)
const states = ['Menu', 'Playing', 'Paused', 'Transition', 'Stats', 'GameOver', 'Victory']
const comboSizes = [42, 56, 76, 100, 132]
const comboColors = ['#ede6d8', '#e8d7b4', '#e6c982', '#f2be5c', '#ffe4a0']

export function boot() {
  game.on_initialize()
  advance(1 / 60)
}

export function advance(dt, keys = []) {
  // Subdivide dropped frames while delivering each key press exactly once.
  const count = Math.max(1, Math.ceil(dt * 30))
  for (let i = 0; i < count; i++) {
    tickHost(dt / count, i === 0 ? keys : [])
    game.on_update()
  }
}

export function snapshot() {
  const p = game.player, u = game.ui, b = game.currentLevel?.get_boss_base()
  const act = game.STAGES[game.levelIndex]
  const tier = p.combo >= 32 ? 4 : p.combo >= 16 ? 3 : p.combo >= 8 ? 2 : p.combo >= 4 ? 1 : 0
  const attempts = p.totalHits + p.totalMisses
  const now = game.audio.music_time()
  const battle = game.state === game.GameState.Playing && game.subMode === 'Battle'
  const finale = game.subMode === 'Finale'
  const banner = game.eventBanner
  const showBanner = game.runElapsed < banner.until
  return {
    state: states[game.state], subMode: game.subMode, settings: u.settings, level: game.levelIndex + 1,
    actLabel: finale ? 'VICTORY' : act.label, world: act.world, boss: 'THE MONOLITH', bossForm: finale ? 'Unbound' : act.form,
    phase: b?.hp_phase() ?? 1, health: b?.health ?? 200, maxHealth: b?.maxHealth ?? 200,
    hp: p.hp, combo: p.combo, perfects: p.perfects, shatters: p.shatters, parries: 0,
    damageRatio: b?.damageRatio ?? 0, hitRecoil: b?.hitRecoil ?? 0,
    hitstop: game.hitstopTimer, cameraPunch: game.cameraPunch, cameraTrauma: game.cameraTrauma,
    playerHurtFlash: game.playerHurtFlash, bossHitPulse: game.bossHitPulse, musicMode: game.musicMode,
    best: p.bestCombo, hits: p.totalHits, misses: p.totalMisses,
    accuracy: attempts ? Math.round(100 * p.totalHits / attempts) : 0,
    runTime: game.runElapsed, beatHighlight: u.highlight,
    beatProgress: game.rhythm.beat_progress(now),
    timingKind: game.timingFeedback.kind, timingAge: game.runElapsed - game.timingFeedback.at,
    banner: showBanner ? banner.text : '', bannerSub: showBanner ? banner.sub : '', bannerColor: banner.color,
    transitionProgress: game.worldTransition.active ? game.worldTransition.progress : 0,
    transitionName: game.worldTransition.active ? game.worldTransition.name : '', cutsceneBars: game.cutsceneBars,
    canParry: false, nearNode: battle && game.near_node(now), finisherProgress: game.finisher.progress,
    comboSize: comboSizes[tier] * (1 + .08 * u.highlight), comboColor: comboColors[tier],
    zone: game.subMode === 'Menu' ? (['', 'START', 'MUSIC', 'SFX'][u.zone] || '') : '',
    mode: 'STRIKE', title: u.titleTime > 0 ? u.title : '',
    subtitle: u.titleTime > 0 ? u.subtitle : '',
    music: Math.round(game.audio.musicVolume * 100), effects: Math.round(game.audio.sfxVolume * 100)
  }
}

export function action(name) {
  if (name === 'Pause') return advance(0, [1])
  if (Object.prototype.hasOwnProperty.call(game.UIAction, name)) {
    game.choose(game.UIAction[name])
    advance(0)
  }
}
