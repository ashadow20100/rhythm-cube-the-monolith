import ReactEcs, { ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { action, snapshot } from './session.js'

type FightFields = {
  subMode?: string
  perfects?: number
  shatters?: number
  playerHurtFlash?: number
  bossHitPulse?: number
  damageRatio?: number
  hitRecoil?: number
  musicMode?: string
  timingKind?: string
  transitionName?: string
  transitionProgress?: number
  cutsceneBars?: number
  nearNode?: boolean
}
type FightSnapshot = Partial<Omit<ReturnType<typeof snapshot>, keyof FightFields>> & FightFields

const ivory = Color4.fromHexString('#f5f0e6ff')
const muted = Color4.fromHexString('#b5afa4ff')
const ink = Color4.fromHexString('#12151cff')
const charcoal = Color4.fromHexString('#12151ce0')
const matte = Color4.fromHexString('#12151cf2')
const hairline = Color4.fromHexString('#f5f0e633')
const gold = Color4.fromHexString('#e8b968ff')
const sunlit = Color4.fromHexString('#f2be5cff')
const clay = Color4.fromHexString('#c96b57ff')
const column = { flexDirection: 'column', alignItems: 'center', pointerFilter: 'none' } as const
const row = { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' } as const
const stages = [
  ['I', 'Pearl Wave', 'Sealed Monolith'],
  ['II', 'Ring Archipelago', 'Parted Shell'],
  ['III', 'Golden Caldera', 'Shifting Cube'],
  ['IV', 'Shadow Grove', 'Cruciform Core'],
  ['V', 'Sky Sanctuary', 'Celestial Sphere']
]
const journeys: Record<string, string> = {
  Path: 'THE WINDING PATH', Spiral: 'THE RISING SPIRAL', WaveMorph: 'THE LIVING WAVE',
  LivingBridge: 'THE LIVING BRIDGE', CloudHop: 'THE CLOUD ASCENT', Bridge: 'THE WINDING PATH'
}
const hints: Record<string, string> = {
  Path: 'WASD · Follow the Path', Bridge: 'WASD · Follow the Path',
  LivingBridge: 'WASD · Switch Lanes on Beat',
  Spiral: 'WASD · Aerial Resonance', CloudHop: 'WASD · Ascend the Clouds', Finisher: 'WASD · Shatter the Monolith'
}
const timing: Record<string, string> = {
  perfect: 'PERFECT', good: 'GOOD', shatter: 'SHATTER VOLLEY!', chain: 'CHAIN BREAK!', miss: 'OFF-BEAT', hit: 'HIT'
}

function clamp(value: number | undefined, max = 1) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : 0
}

function clock(seconds = 0) {
  const whole = Math.floor(clamp(seconds, Infinity))
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

function stageInfo(s: FightSnapshot) {
  const index = Math.floor(clamp((s.level ?? 1) - 1, 4))
  const [label, world, form] = stages[index]
  return { index, label: s.actLabel || label, world: s.world || world, form: s.bossForm || form }
}

function label(value: string, size: number, color = ivory, height = size + 10) {
  return <UiEntity uiTransform={{ width: '100%', height, pointerFilter: 'none' }}
    uiText={{ value, fontSize: size, color, textAlign: 'middle-center', textWrap: 'nowrap' }}/>
}

function button(value: string, command: string, primary = false, width = 228) {
  return <UiEntity uiTransform={{ width, height: 44, margin: 3, pointerFilter: 'block' }}
    uiBackground={{ color: primary ? gold : ink }}
    uiText={{ value, fontSize: 20, color: primary ? ink : ivory, textAlign: 'middle-center', textWrap: 'nowrap' }}
    onMouseDown={() => action(command)}/>
}

function rail(progress: number, color = gold, height = 2) {
  const width: `${number}%` = `${clamp(progress) * 100}%`
  return <UiEntity uiTransform={{ width: '100%', height, pointerFilter: 'none' }} uiBackground={{ color: hairline }}>
    <UiEntity uiTransform={{ width, height, pointerFilter: 'none' }} uiBackground={{ color }}/>
  </UiEntity>
}

function letterbox(edge: 'top' | 'bottom', height: number) {
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { [edge]: 0, left: 0 },
    width: '100%', height, pointerFilter: 'none' }} uiBackground={{ color: matte }}/>
}

function bossStatus(s: FightSnapshot) {
  const stage = stageInfo(s)
  const journey = journeys[s.subMode ?? '']
  const maxHealth = Math.max(1, s.maxHealth ?? 200)
  const subtitle = journey ? String(s.transitionName || journey).toUpperCase()
    : s.subMode === 'Finisher' ? 'FINAL RESONANCE' : `${stage.label} · ${String(stage.world).toUpperCase()} · ${stage.form}`
  return <UiEntity uiTransform={{ ...column, width: '46%', maxWidth: 660, padding: { left: 22, right: 22, top: 8, bottom: 8 } }}
    uiBackground={{ color: charcoal }}>
    {label('T H E   M O N O L I T H', 26)}
    {label(subtitle, 17, muted)}
    {rail((s.health ?? maxHealth) / maxHealth, (s.bossHitPulse ?? 0) > .1 ? sunlit : ivory, 3)}
    <UiEntity uiTransform={{ ...row, width: '100%', justifyContent: 'space-around' }}>
      {stages.map(([id], i) => <UiEntity key={id} uiTransform={{ width: '20%', height: 22, pointerFilter: 'none' }}
        uiText={{ value: i <= stage.index ? '◆' : '◇', fontSize: 14, color: i <= stage.index ? sunlit : muted,
          textAlign: 'middle-center' }}/>)}
    </UiEntity>
    {journey && (s.transitionProgress ?? 0) > 0 ? rail(s.transitionProgress ?? 0) : null}
  </UiEntity>
}

function status(s: FightSnapshot, barHeight: number) {
  const hp = Math.floor(clamp(s.hp ?? 5, 5))
  const pips = Array.from({ length: 5 }, (_, i) => i < hp ? '◆' : '◇').join(' ')
  return <UiEntity uiTransform={{ ...row, positionType: 'absolute', position: { top: 22 + barHeight, left: '7%' },
    width: '86%', justifyContent: 'space-between', alignItems: 'flex-start' }}>
    <UiEntity uiTransform={{ ...column, width: 170, padding: 8 }} uiBackground={{ color: charcoal }}>
      {label('COMBO', 16, muted)}
      {label(String(s.combo ?? 0), 40, s.combo ? sunlit : ivory, 48)}
    </UiEntity>
    {bossStatus(s)}
    <UiEntity uiTransform={{ ...column, width: 170, padding: 8 }} uiBackground={{ color: charcoal }}>
      {label(pips, 21, gold)}
      {label(clock(s.runTime), 17, muted)}
      {s.state === 'Playing' ? button('|| · F', 'Pause', false, 82) : null}
    </UiEntity>
  </UiEntity>
}

function eventBanner(s: FightSnapshot) {
  const mode = s.subMode ?? ''
  const journey = journeys[mode]
  const fallback = journey ? (s.transitionName || journey).toUpperCase()
    : mode === 'Intro' ? 'THE MONOLITH' : mode === 'Finisher' ? 'FINAL RESONANCE' : ''
  const headline = s.banner || s.title || fallback
  if (!headline) return null
  return <UiEntity uiTransform={{ ...column, positionType: 'absolute', position: { top: '33%', left: '25%' },
    width: '50%', padding: 8 }} uiBackground={{ color: charcoal }}>
    {s.title && s.title !== headline ? label(s.title, 20, ivory) : null}
    {label(headline.replace(/([A-Z])(?=[A-Z])/g, '$1\u200a'), 34, sunlit)}
    {s.bannerSub ? label(s.bannerSub, 20) : null}
    {s.subtitle && s.subtitle !== s.bannerSub ? label(s.subtitle, 19, ivory) : null}
  </UiEntity>
}

function beatPulse(s: FightSnapshot) {
  const phase = clamp(s.beatProgress)
  const flash = Math.max(clamp(s.beatHighlight), 1 - Math.min(1, phase * 6))
  const kind = (s.timingAge ?? Infinity) < .55 ? s.timingKind ?? '' : ''
  const feedbackColor = kind === 'miss' || kind === 'chain' || kind === 'hit' ? clay : sunlit
  return <UiEntity uiTransform={{ ...column, width: 300 }}>
    {label(timing[kind] ?? '', 17, feedbackColor, 24)}
    <UiEntity uiTransform={{ ...row, width: '100%', height: 28 }}>
      <UiEntity uiTransform={{ width: '43%', height: 2, pointerFilter: 'none' }} uiBackground={{ color: hairline }}/>
      <UiEntity uiTransform={{ width: '14%', height: 28, pointerFilter: 'none' }}
        uiText={{ value: flash > .52 ? '◆' : '◇', color: flash > .52 ? sunlit : gold,
          fontSize: Math.round(16 + 7 * flash), textAlign: 'middle-center' }}/>
      <UiEntity uiTransform={{ width: '43%', height: 2, pointerFilter: 'none' }} uiBackground={{ color: hairline }}/>
    </UiEntity>
  </UiEntity>
}

function controls(s: FightSnapshot, menu: boolean, barHeight: number) {
  const hint = hints[s.subMode ?? ''] || 'WASD · Step on Beat'
  return <UiEntity uiTransform={{ ...column, positionType: 'absolute', position: { bottom: 24 + barHeight, left: '25%' },
    width: '50%', padding: 10 }} uiBackground={{ color: charcoal }}>
    {menu ? label('Step onto START (W) or click PLAY · Best with headphones & sound on', 20) : beatPulse(s)}
    {menu ? <UiEntity uiTransform={row}>
      {button('PLAY', 'StartGame', true, 146)}{button('AUDIO', 'OpenSettings', false, 146)}
    </UiEntity> : label(hint, 19, ivory)}
  </UiEntity>
}

function volume(name: string, percent: number, down: string, up: string) {
  return <UiEntity uiTransform={row}>
    {button('−', down, false, 54)}
    <UiEntity uiTransform={{ ...column, width: 190 }}>{label(name + ' ' + Math.round(clamp(percent, 100)) + '%', 21)}</UiEntity>
    {button('+', up, false, 54)}
  </UiEntity>
}

function overlay(s: FightSnapshot) {
  const paused = s.state === 'Paused', lost = s.state === 'GameOver', won = s.state === 'Victory'
  if (!s.settings && !paused && !lost && !won && s.state !== 'Stats') return null
  const stage = stageInfo(s)
  const heading = s.settings ? 'AUDIO' : paused ? 'PAUSED' : lost ? 'SHATTERED'
    : won ? 'THE MONOLITH UNBOUND' : 'STAGE ' + stage.label + ' COMPLETE'
  const results = 'Best Combo ' + (s.best ?? 0) + '  ·  Accuracy ' + Math.round(clamp(s.accuracy, 100)) + '%'
  return <UiEntity uiTransform={{ ...column, width: 620, maxWidth: '90%', padding: 26, pointerFilter: 'block' }}
    uiBackground={{ color: matte }}>
    {rail(1, gold)}
    {label(heading, 36, lost ? clay : won ? sunlit : ivory, 76)}
    {s.settings ? <UiEntity uiTransform={column}>
      {volume('Music', s.music ?? 100, 'MusicVolDown', 'MusicVolUp')}
      {volume('SFX', s.effects ?? 100, 'SfxVolDown', 'SfxVolUp')}
      <UiEntity uiTransform={row}>
        <UiEntity uiTransform={{ ...column, width: 156 }}>{label('SOUNDTRACK', 20, muted)}</UiEntity>
        {button(s.musicMode === 'single' ? 'SINGLE TRACK' : 'SUITE (3-ACT)', 'ToggleMusicMode', false, 174)}
      </UiEntity>
      {button('Back', 'CloseSettings')}
    </UiEntity> : <UiEntity uiTransform={{ ...column, width: '100%' }}>
      {lost ? label('Stage ' + stage.label + ' · ' + stage.world, 22) : null}
      {won ? label('Clear Time ' + clock(s.runTime), 24) : null}
      {won || s.state === 'Stats' ? label('PERFECTS ' + (s.perfects ?? 0) + '  ·  SHATTERS ' + (s.shatters ?? 0), 20) : null}
      {!paused ? label(results, 20, muted, 42) : null}
      {paused ? button('Resume', 'Resume', true) : null}
      {paused || lost ? button('Restart', 'Restart', lost) : null}
      {paused ? button('Audio', 'OpenSettings') : null}
      {won ? button('Play Again', 'Restart', true) : null}
      {s.state === 'Stats' ? button('Continue', 'Continue', true) : null}
      {button('Main Menu', 'Quit')}
    </UiEntity>}
  </UiEntity>
}

function damageEdges(flash: number) {
  if (flash <= .05) return null
  const color = Color4.create(clay.r, clay.g, clay.b, clamp(flash) * .48)
  const thickness = 8
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 },
    width: '100%', height: '100%', pointerFilter: 'none' }}>
    {(['top', 'bottom', 'left', 'right'] as const).map(edge => {
      const horizontal = edge === 'top' || edge === 'bottom'
      const bounds = horizontal ? { position: { [edge]: 0, left: 0 }, width: '100%' as const, height: thickness }
        : { position: { [edge]: 0, top: thickness, bottom: thickness }, width: thickness }
      return <UiEntity key={edge} uiTransform={{ ...bounds, positionType: 'absolute', pointerFilter: 'none' }}
        uiBackground={{ color }}/>
    })}
  </UiEntity>
}

export function showCubeUI() {
  ReactEcsRenderer.setUiRenderer(() => {
    const s: FightSnapshot = snapshot() ?? {}
    const menu = !s.state || s.state === 'Menu'
    const active = !s.settings && (s.state === 'Playing' || s.state === 'Transition')
    const cinematic = s.subMode === 'Intro' || s.subMode === 'Finale' || s.subMode === 'WaveMorph'
    const bars = (s.cutsceneBars ?? 0) > .05 ? Math.round(44 * clamp(s.cutsceneBars)) : 0
    return <UiEntity uiTransform={{ ...column, width: '100%', height: '100%', justifyContent: 'center' }}>
      {bars > 0 ? letterbox('top', bars) : null}
      {bars > 0 ? letterbox('bottom', bars) : null}
      {active && !cinematic ? status(s, bars) : null}
      {active && s.subMode === 'WaveMorph' && (s.transitionProgress ?? 0) > 0 ?
        <UiEntity uiTransform={{ ...column, positionType: 'absolute', position: { top: bars + 22, left: '35%' },
          width: '30%', padding: 8 }} uiBackground={{ color: charcoal }}>
          {label((s.transitionName || journeys.WaveMorph).toUpperCase(), 17, ivory)}
          {rail(s.transitionProgress ?? 0)}
        </UiEntity> : null}
      {s.state === 'Playing' && active && s.subMode === 'WaveMorph' ?
        <UiEntity uiTransform={{ ...column, positionType: 'absolute', position: { top: bars + 22, right: '7%' } }}>
          {button('|| · F', 'Pause', false, 82)}
        </UiEntity> : null}
      {active ? eventBanner(s) : null}
      {(menu && !s.settings || active && !cinematic) ? controls(s, menu, bars) : null}
      {overlay(s)}
      {damageEdges(s.playerHurtFlash ?? 0)}
    </UiEntity>
  }, { virtualWidth: 1920, virtualHeight: 1080 })
}
