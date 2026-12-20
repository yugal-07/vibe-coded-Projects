# SUNFALL // Temple Runner

> **The temple wakes. The sun is setting. Don't look back.**

SUNFALL is a stylized, flat-colour 3D endless runner set on a carved stone causeway winding through ancient ruins and jungle. You are an explorer sprinting deeper into a waking temple as the sun goes down: thread gaps between guardian idols and ruined walls, leap low fallen beams, collect Sun Coins and sunfruit, and stack near misses into a ×10 chain multiplier. Three jade charms are all that stand between you and the dark.

Built with **Vite + TypeScript + Three.js (WebGL2)**. Every model, texture, sky and sound is generated procedurally at runtime — no external image or audio assets; fonts (Cinzel, Barlow Condensed, Spectral) are bundled through `@fontsource`.

## Feature highlights

- **Procedural stone causeway** — a deterministic trig path streamed in recycled 48 m chunks, 3 draw calls each (road, stone, gold) with flat-shaded vertex colours and a tiling stone-slab texture.
- **Ruins and jungle scenery** — 9 `InstancedMesh` layers per chunk: stepped ziggurats, guardian heads, broken arches, columns, palms, bushes and torch posts, deterministic from the chunk seed and clear of the running corridor.
- **Temple gates and explorer** — a procedural gateway (twin towers, banners, rotating sun emblem, braziers) marks each zone boundary; a flat-shaded explorer (fedora, scarf, satchel, hip lantern) with run/jump/land/scarf animation wears all four outfits.
- **Flat posterized world** — seven-band sky dome with flat two-tone clouds and sparse stars, a shader sun in banded / eclipse / furnace / rift styles, and `CanopyFX`'s flat treetop carpet far below the causeway.
- **Atmosphere** — per-zone GPU weather (motes, rain, embers, rift shards), pooled particles, sprint speed lines, and a procedural post chain: soft bloom, warm grade, vignette and hit flash (Low renders directly).
- **Four looping zones** — SUN GATE, JADE CANOPY, EMBER TEMPLE and ECLIPSE SANCTUM return as MK II, MK III and beyond with longer sectors and a higher speed floor.
- **Deterministic, fair pacing** — seeded `Spawner` always leaves an open lane (or a fully jumpable beam row) and keeps rows and pickups clear of zone gates.
- **Scoring, ranks and outfits** — decaying chain → ×10 multiplier, five ranks (D NOVICE to S SUNBORN) and four outfits unlocked by best score.
- **Audio and saves** — WebAudio synthwave-adventure score (112 BPM, menu/run/game-over modes), synthesized SFX and movement drone; top-8 leaderboard and settings in `localStorage`.
- **Play your way** — keyboard, gamepad and on-screen touch controls; Low / Medium / High quality and a reduced-motion toggle.

## Quick start

**Requirements:** Node.js 22.12+ (Vite 8 requirement), npm, and a modern browser with WebGL2.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + production bundle into dist/
npm run preview  # serve the production build on :4173
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server on `0.0.0.0:5173`. |
| `npm run build` | Run `tsc --noEmit`, then build a production bundle with Vite. |
| `npm run preview` | Preview the built bundle on `0.0.0.0:4173`. |
| `npm run typecheck` | TypeScript type-check only (`tsc --noEmit`). |
| `npm test` | Run the full Vitest suite once (175 tests across 6 files). |
| `npm run test:watch` | Run Vitest in watch mode. |

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Steer left / right | `A` / `D` or `←` / `→` | Left stick, or D-pad | ◀ / ▶ buttons |
| Leap (clears fallen beams) | `Space` | A | JUMP |
| Sprint (burns stamina, adds speed & score) | `W`, `Shift` or `↑` | RT / RB | SPRINT |
| Brake | `S` or `↓` | LT / LB | BRAKE |
| Pause / resume | `Esc` or `P` | Start | Pause button on HUD |
| Start / retry (menu & game over) | `Enter` | — | On-screen buttons |
| Mute / unmute | `M` (or speaker button) | — | Speaker button |

## How to play

Run as far as you can down the three-lane causeway, build a chain, and don't lose all three charms.

- **Sun Coins** (shards) add 25 points / +1 chain; shard trails mark the safe lane and arc over full-width beam rows.
- **Sunfruit** restores **+34 stamina** and adds 45 points / +1 chain (roughly every 230–330 m). **Jade Charms** restore one pip (max 3) and add 80 points (roughly every 650–900 m).
- **Guardian Idols** (pylons) and **Ruined Walls** are solid: a touch costs a charm, breaks your chain, slows you and grants 1.7 s of invulnerability. Skim a solid within 1.25 m for a **near miss** (+60 / +3 chain).
- **Fallen Beams** are low barricades: clear one by ≥ 0.95 m for a **clean leap** (+35 / +2 chain). A full row of three spans the track and must be jumped.
- **Sprint** drains stamina at 27/s, multiplies speed by 1.46 (cap 92 m/s) and regenerates at 6.5/s when idle; **Brake** slows to 62% of cruise speed.
- **Chain and multiplier** — events refresh a 4 s timer, then chain decays at 6/s. Multiplier is `1 + floor(chain / 8)`, capped at **×10** (chain 72+); score events are multiplied, distance score is not. A hit resets the chain.
- **Temple Gates** at each zone boundary award 300 points / +4 chain and swap the palette.
- **Game over** — losing your last charm ends the run (1.25 s slow-motion); the run joins the local top 8 and may unlock outfits.

### Scoring

| Source | Base points | Chain | Notes |
| --- | --- | --- | --- |
| Distance | 1.4 / m | — | Added continuously, not multiplied |
| Sun Coin | 25 | +1 | × multiplier |
| Sunfruit | 45 | +1 | +34 stamina |
| Jade Charm | 80 | — | Restores 1 charm |
| Near Miss | 60 | +3 | Skim a solid obstacle within 1.25 m |
| Clean Leap | 35 | +2 | Clear a beam by ≥ 0.95 m |
| Temple Gate | 300 | +4 | One per zone boundary crossed |

### Ranks

| Rank | Title | Minimum score |
| --- | --- | --- |
| S | SUNBORN | 30,000 |
| A | TEMPLE BREAKER | 15,000 |
| B | RELIC RUNNER | 6,500 |
| C | WAYFARER | 2,200 |
| D | NOVICE | 0 |

### Outfits

| Outfit | Internal id | Unlock (best score) | Look |
| --- | --- | --- | --- |
| THE WAYFARER | `azure` | Default | Dust-worn khakis, sun-red sash |
| CRIMSON OATH | `crimson` | 12,000 | Temple guard turned defector |
| JADE SCOUT | `venom` | 35,000 | Canopy greens and gold |
| SUN MONARCH | `solar` | 80,000 | Gilded robes of the last priest-king |

## Zones

| # | Zone | Tagline | Weather | Sun style |
| --- | --- | --- | --- | --- |
| 01 | **SUN GATE** | The stone remembers every footstep. | Sun motes | Banded |
| 02 | **JADE CANOPY** | The jungle keeps what it catches. | Rain | Eclipse |
| 03 | **EMBER TEMPLE** | Where the old fires still burn. | Embers | Furnace |
| 04 | **ECLIPSE SANCTUM** | Run where the sun cannot follow. | Rift shards | Eclipse |

Each sector is 1,050 m on the first loop and grows by 260 m per loop (MK II, MK III…). The speed floor rises 4.6 m/s per sector from 37 m/s, plus up to +5.5 m/s across each sector's progress. Themes cross-fade over 2.4 s at each gate.

## Project structure

```
game/
├── index.html            # Screens, HUD, modals and touch controls
├── src/
│   ├── main.ts           # Fonts, styles, loading sequence, Game bootstrap
│   ├── core/             # Pure, DOM-free: config, scoring, themes, themeBlender,
│   │                     # skins, storage, quality, path, rng, format, types
│   ├── game/             # Simulation: RunSimulation, PlayerController, Collision,
│   │                     # Spawner, simContracts; rendering: World, Game, TempleTrack,
│   │                     # RuinsScenery, TempleGate, RunnerFactory, TempleObstacles,
│   │                     # TemplePickups, FlatSkyDome, Planet, CanopyFX, WeatherFX,
│   │                     # PostFX, Particles, SpeedLines, CameraRig, ReflectionEnv
│   ├── audio/            # AudioEngine facade, MusicEngine, SfxEngine, EngineSound
│   ├── ui/               # Hud, MenuUI, SettingsUI, PauseUI, GameOverUI, HowToUI,
│   │                     # InputController, Popups, toast, AnimatedValue
│   └── styles/           # base, menu, hud, overlays, responsive, artdirection
└── tests/                # Vitest: core, path, scoring, simulation, storage, theme
```

## Tech notes

- **Stack:** Vite 8, TypeScript ~5.9, Three.js 0.187, Vitest 5, `@fontsource`; nothing beyond Three.js and fonts at runtime.
- **Headless deterministic simulation:** `RunSimulation` (seeded `Spawner`, `PlayerController`, `Collision`, `ScoreTracker`) runs without DOM or Three.js, driving gameplay, the title attract mode and the tests alike.
- **Render budget:** 3 draw calls per causeway chunk, 9 instanced scenery layers per chunk, overlapping chunks hide seams, 2 recycled gates, single-draw weather/particles/speed lines, camera-following sky and sun.
- **Quality tiers:** Low caps pixel ratio at 1, disables AA and post (direct render) and uses 0.85 resolution scale; Medium/High enable bloom + final grade with more particles, scenery, weather and sun octaves. **Reduced motion** tames shake, roll, FOV kicks, speed lines, post blur/CA and UI animation; CSS also honours `prefers-reduced-motion`.
- **Audio:** WebAudio only. 112 BPM Am–F–C–G–Am–F–Dm–E progression, 32-bar run super-cycle with call/response, break, lift and build sections; intensity follows speed and sprint.
- **Saves:** versioned JSON at `localStorage["neonfall.save.v1"]` (legacy key kept), defensively normalized, silent fallback when storage is unavailable.

## Browser requirements

- A modern browser with **WebGL2** and ES modules (current Chrome, Edge, Firefox, Safari).
- **Web Audio API** — unlocks on first user interaction; the game runs silently if audio is unavailable.
- `localStorage` is optional; gamepad uses the standard Gamepad API; touch controls appear on coarse-pointer devices.
- Built and tested on Node.js 22.12+.

## Testing

```bash
npm test
```

175 Vitest tests across 6 files cover RNG/formatting, outfits, zone/sector/blend maths, track path continuity, scoring/chain/multiplier/ranks, spawner determinism and fairness, player physics, swept collision, full simulation stepping, and save normalization/leaderboard logic.

---

*No external image or audio assets. Everything you see and hear is built from code.*
