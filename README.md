# Rhythm Cube: The Monolith

**Play live in Decentraland World (`rgl53.dcl.eth`):** [https://decentraland.org/jump?realm=rgl53.dcl.eth](https://decentraland.org/jump?realm=rgl53.dcl.eth)

A minimalist single-boss rhythm encounter built for **Decentraland SDK7** (with a shared **Three.js** standalone preview in [`play.html`](play.html)) for **Game Over 2026: The Final Boss Fight**.

> **Headphones & Music Recommended:** Every movement, boss telegraph, cover pillar, and stage climax is synchronized directly to the beat. Turn sound on and wear headphones for the best experience.

---

## Overview

Face **The Monolith** — a floating **3×3×3 architectural cube sculpture** (26 matte obsidian & warm alabaster shell cubes surrounding 1 sunlit golden Heart Cube) with **200 HP** across **5 escalating stages** and **4 distinct interactive traversal transitions**, completable in **~2.5–4 minutes**.

As the Monolith loses health across stages, its monochrome obsidian shell visibly **cracks, splits, and separates**, exposing glowing golden fissures and its blazing Heart until the final Resonance shatters it into 27 serene lanterns.

Every visual element — arena tiles, boss shell, fissures, rising alabaster cover pillars, falling meteors, resonance shrines, voxel trees, and 44-layer clouds — is built strictly from **pure cubes** in a monochrome obsidian, warm alabaster, sunlit gold, and subtle warm terracotta danger palette.

---

## Controls

Pure, single-mechanic **WASD on beat**:

| Action | Decentraland SDK7 | Standalone Web (`play.html`) | Touch / Mobile (`play.html`) |
| --- | --- | --- | --- |
| **Step / Strike / Shatter on beat** | `W` `A` `S` `D` | `W` `A` `S` `D` or Arrow keys | Swipe in any direction |
| **Pause** | `F` | `Esc` or Pause button | Pause button |
| **Start from Menu** | Step onto **START** (`W`) or click **PLAY** | Step onto **START** (`W`) or click **PLAY** | Tap **PLAY** |

### Core Rhythm Combat

- **Step on Beat (`WASD`):** Move across the living floor on the pulse to build **Combo** and fire automatic **Momentum Pulses**.
- **Resonance Nodes & Chains:** Step onto sunlit golden nodes and complete `1 → 2` and `1 → 2 → 3` dotted **Chains** on beat for heavy **Chain Break** damage.
- **Shatter Cores:** Spinning golden diamond nodes with tall beacon columns — step onto them on beat to unleash a **3-bolt Shatter Volley (`10 DMG`)**, visual hitstop, camera punch, and shell recoil.
- **Hold Shrines (Stage IV):** Stand on glowing gold shrines for 2 beats to trigger a **Resonance Surge (`10 DMG`)**.
- **Breach Waves & Rising Cover Pillars:** Two beats before a radial terracotta Breach Wave sweeps the arena, **alabaster Cover Pillars** rise near you and cast glowing sunlit safe shadows behind them — step behind a pillar (or through the open Safe Gate) on beat to stay protected.

---

## 5 Stages & 4 Interactive Transitions

1. **Intro Cutscene (2.4s)** — Letterbox framing as the 27-cube Monolith assembles above **Pearl Wave**.
2. **Stage I · Pearl Wave (200→160 HP)** — *Sealed Monolith* · Tectonic Lifts, **Grand Checkerboard**, Cross Domino lanes, and Cover-Pillar Breach Waves.
3. **Transition I→II · `THE WINDING PATH`** — 30-step **1-block-wide twisting stone path** crumbling behind you with a mid-path **Obsidian Shatter Gate** (`+1 HP` and combo on shatter).
4. **Stage II · Ring Archipelago (160→120 HP)** — *Cracked Monolith* · Four floating islands around a hollow abyss, Needle Eruptions, **Converging Walls**, Diagonal Island Surges, Causeway Sweeps, and `1 → 2` Chains.
5. **Transition II→III · `THE RISING SPIRAL` (7.5s)** — Interactive golden vortex ascent with **5 aerial resonance rings**.
6. **Stage III · Golden Caldera (120→80 HP)** — *Split Strata* · Three-tier concentric stepped amphitheater, Terrace Cascades, rotating Caldera Sweeps, physical falling **Meteor Drops**, and `1 → 2 → 3` Chains.
7. **Transition III→IV · `THE LIVING BRIDGE`** — **Forked 2-lane stone bridge** suspended over the caldera; switch lanes around falling obsidian blockers as the emerald **Living Forest Wave** blooms south-to-north behind your footsteps.
8. **Stage IV · Shadow Grove (80→40 HP)** — *Sundered Cross* · Rolling moss hills, pure-cube voxel trees, lantern spotlight, rotating Shadow Beams, **Grand Checkerboard**, Root Labyrinths, Breach Waves, and 2-beat Hold Shrines.
9. **Transition IV→V · `THE CLOUD ASCENT`** — **7 ascending white voxel cloud terraces** (`y = 0.8 → 5.0`) linked by narrow 1-block cloud bridges, Sky Strikes, and Golden Launch Pads (**Super Vault**).
10. **Stage V · Sky Sanctuary (40→1 HP)** — *Unbound Supernova* · Cerulean sky plaza ringed by 44-layer voxel clouds, Orbital Starbursts, **Converging Walls**, falling Sky Pillars, Quadrant Inversions, and Breach Waves.
11. **Finisher & Finale (5.5s)** — Final on-beat Resonance step shatters the Monolith into 27 sunlit lanterns rising skyward.

---

## Cohesive Soundtrack (`Synth Suite` & `Single Track`)

Switchable directly from the in-game **Audio** menu:
- **Synth Suite (Default):** Continuous `chrome.ogg` (124 BPM) across Stages I–III → smooth 2.0s crossfade into driving `animus2.ogg` (136 BPM) for `The Living Bridge` & Stage IV → smooth 2.0s crossfade into `animus.ogg` (120.3 BPM) starting on its ethereal arpeggios during `The Cloud Ascent` and dropping into its climax for Stage V & Finale.
- **Single Track:** Uninterrupted `chrome.ogg` from Intro through Stage V, fading gently to `animus.ogg` for the Finale.

---

## Running & Building

Requires **Node.js `>= 22.12.0`**.

```bash
npm ci
npm test           # Full pure-WASD 5-stage + 4-transition campaign, cover pillars & soundtrack checks
npm run build      # Compile Decentraland SDK7 scene (bin/index.js) + strict TypeScript check
npm run build:web  # Rebuild standalone offline play.html (~9.9 MB)
npm start          # Launch local Decentraland SDK7 preview
```

Open the folder containing [`scene.json`](scene.json) in **Decentraland Creator Hub**, or double-click [`play.html`](play.html) for an instant offline browser preview.
