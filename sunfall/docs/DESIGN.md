# SUNFALL // Temple Runner — Design & Technical Design

> *The temple wakes. The sun is setting. Don't look back.*

This document is the working design reference for SUNFALL: art direction, the simulation contracts, the scoring maths, the rendering stack, UI state machine and the decisions that keep the whole thing coherent. Values quoted here come from `src/core/config.ts`, `src/core/themes.ts`, `src/core/scoring.ts` and the modules named beside them. When they disagree, the code is the source of truth.

## 1. Art direction

### 1.1 Pillars

1. **Temple-runner, not cyberpunk.** Ancient carved stone, jungle canopy, torchlight and sunset. Every surface is flat, matte or softly metallic stone, cloth, leaf and gold — no neon, no holograms, no sci-fi hardware.
2. **Flat colour first.** Geometry is flat-shaded low-poly with vertex colours and crisp shapes. The sky is seven solid bands. Clouds are two-tone cut-outs. Light is warm and directional; materials are non-emissive (only torch flames use an unlit material).
3. **Earthy palette.** Sandstone, terracotta, ochre, gold, jade and deep jungle green against parchment and jungle ink. Danger is painted in fixed terracotta/crimson/ochre so hazards always read against gold pickups.
4. **Storybook plate framing.** A warm colour grade, soft vignette and gentle bloom give the chase the feel of an illustrated plate rather than a glossy sci-fi HUD.
5. **Readable at speed.** Three lanes, clear silhouettes (tall pylon, broad wall, low striped beam), pickup trails marking safe lanes, and a HUD that shows only what the runner needs: zone, distance, score, multiplier, chain, coins, time, sprint, charms and momentum.

### 1.2 Palette tokens (`src/styles/artdirection.css`)

| Token | Hex | Role |
| --- | --- | --- |
| `--t-ink` | `#211710` | Text on parchment and light surfaces |
| `--t-ink-soft` | `#5A4635` | Secondary ink |
| `--t-deep` | `#3A2A1D` | Deep UI panels |
| `--t-jungle-dark` / `--t-jungle` | `#16231B` / `#243B2C` | App background and loading screen |
| `--t-leaf` / `--t-moss` | `#5E7A45` / `#8A9A5B` | Success, foliage, secondary accents |
| `--t-paper` / `--t-parchment` / `--t-cream` | `#F3E7CD` / `#E8D7B4` / `#FFF4DC` | Body text, cards, highlights |
| `--t-sand` / `--t-stone` / `--t-stone-dark` | `#D8BE8C` / `#9A7A54` / `#5C4530` | Borders, stone, muted UI |
| `--t-terracotta` / `--t-terracotta-bright` | `#B8502E` / `#E0703E` | Primary actions, brand "FALL" |
| `--t-ochre` / `--t-gold` | `#D99A3B` / `#E8B94A` | Highlights, focus, warnings, brand sun |
| `--t-crimson` / `--t-jade` | `#A63A2A` / `#3E8E6E` | Danger / jade charm |

Legacy CSS variables (`--cyan`, `--magenta`, `--glass`, …) are redirected to earthy equivalents at the top of the art-direction sheet so leftover rules inherit the palette automatically.

### 1.3 Typography (bundled via `@fontsource`)

| Face | Family | Use |
| --- | --- | --- |
| Display | **Cinzel** 700/900 | Wordmark, screen titles, headings, grade letter |
| Interface | **Barlow Condensed** 500–800 | HUD, buttons, labels, tables, keycaps |
| Prose | **Spectral** 500/600 + italic | Taglines, loading tips, flavour copy |

### 1.4 No-neon rules

- No glows, neon gradients, gradient-clipped text, scanline/HDR overlays or backdrop blur. The legacy `.fx-layer` overlays are disabled in CSS.
- Depth comes from solid offset drop shadows (`box-shadow: 4px 4px 0 …`), 2 px borders and flat fills.
- Warning paint stays fixed across zones (terracotta/crimson/ochre/cream) so hazards read against gold/jade/amber pickups; only torch flames and tiny dust/speed effects are unlit.
- HUD and menu copy uses short declarative labels in condensed caps; score and distance are the only primary-colour accents.

## 2. Core loop

Menu (attract mode runs a live, damage-free simulation behind it) → **Enter / Begin the Run** → 3-2-1 countdown → run until all three jade charms are lost → results and local leaderboard → retry or return to camp.

During a run the player constantly makes three decisions: **which lane**, **when to leap**, and **when to spend stamina**. Sprint raises speed and therefore distance score rate, at the cost of a stamina pool (100) that only regenerates at 6.5/s when not sprinting and is topped up by Sunfruit. Chain events (coins, near misses, leaps, gates) keep a 4 s timer alive; when it lapses the chain bleeds away, so safe coasting costs score.

A run ends when a hit lands with one charm remaining. The death sequence runs 1.25 s of slow motion and a game-over camera orbit before results are written.

## 3. Entities & collision rules

### 3.1 Player (`PlayerController`)

- Runs along track distance `s`; lateral offset is clamped to ±5.45 m (`TRACK.halfWidth − playerHalfWidth − 0.35`). Lanes sit at −3.5, 0 and +3.5 m.
- Longitudinal speed moves toward the current sector target: base `37 + 4.6 × sector + min(5.5, 6 × progress)` m/s, brake target is 62% of base (floor 23 m/s), sprint target is `base × 1.46` capped at 92 m/s. Hits multiply current speed by 0.55.
- Lateral control: target velocity up to 13.5 m/s scaled slightly with speed ratio; acceleration 100 m/s², damping 9.5 m/s² (12.5 m/s² when no steer is held).
- Jump: impulse 10.8 m/s against gravity 28 m/s² → apex ≈ 2.08 m, airtime ≈ 0.77 s. Input is buffered for 0.13 s. The player is grounded at `y = 0`; jump height is `y`.
- Stamina: sprint drains 27/s while active (requires > 0.25), regenerates 6.5/s otherwise; Sunfruit adds 34; a hit removes 12. Braking overrides sprint.
- Charms: 3 pips. A hit removes one, sets invulnerability to 1.7 s, slows the player and cuts 12 stamina. `addShield` restores a pip up to 3 (returns false if already full).
- Hits only register when `invuln === 0`; the hitbox is 0.6 m half-width × 0.95 m half-length.

### 3.2 Obstacles & pickups (`simContracts.ts`, `Spawner.ts`)

| Kind | Code | Half-width | Half-length | Height | Behaviour |
| --- | --- | --- | --- | --- | --- |
| Guardian Idol | `pylon` | 0.85 m | 0.8 m | 3.4 m | Solid — hit or near miss |
| Ruined Wall | `wall` | 1.55 m | 0.9 m | 3.6 m | Solid — hit or near miss |
| Fallen Beam | `barricade` | 1.5 m | 0.55 m | 0.7 m | Jumpable — clean leap or hit |
| Sun Coin | `shard` | — | — | y = 1.15 m | Score + chain |
| Sunfruit | `cell` | — | — | y = 1.25 m | Score + chain + 34 stamina |
| Jade Charm | `shield` | — | — | y = 1.25 m | Score + 1 charm |

All obstacles sit on lane centres. `pylon`+`pylon` and `pylon`+`wall` never overlap laterally; a full-width row is always three jumpable `barricade`s and appears with ≤ 10% chance (and never in the first 150 m of sector 0).

### 3.3 Swept collision (`Collision.ts`)

`resolveCollisions(player, obstacles, pickups, prevS, currS)` is pure and idempotent via flags on each item:

1. **Obstacle crossing** — skipped if already `passed` or if player front (`currS + 0.95`) has not reached the obstacle's near face (`o.s − o.halfLength`). Moving backwards crosses nothing.
2. **Lateral overlap** — `|lateral − o.lateral| < o.halfWidth + 0.6`.
3. **Vertical clear** — only `jumpable` obstacles and only when `player.y ≥ 0.95`.
   - overlap + not clear → `hit`, `passed`.
   - overlap + clear → `hopped`, `passed` → **clean leap**.
   - no overlap → if the obstacle is solid, `edgeGap = |Δlateral| − (halfWidth + 0.6) ≤ 1.25 m` → `nearMissed` → **near miss**; otherwise it just passes. Steering around a beam gives no near miss.
4. **Pickups** — collected when within a swept window (`prevS − 0.55 … currS + 0.95 + 0.55`) or forgiving window (`currS − 1.0 … currS + 1.2`), `|Δlateral| ≤ 1.35 m`, and `|player.y + 0.9 − p.y| ≤ 1.6 m`. The vertical tolerance lets low coins be grabbed on the ground and high arc coins while jumping.
5. **Fairness invariants** (enforced by `Spawner`):
   - Every row, and any ±5 m cluster, leaves at least one lane fully open (or is all jumpable barricades).
   - Rows keep ≥ 13.5 m clear of sector boundaries; pickups keep ≥ 10.5 m.
   - Pickups never overlap obstacle footprints with a 1.2 m pickup radius; coins keep ≥ 2.5 m in `s` from solid obstacles; no pickup stacks on another.
   - Items are generated up to `playerS + 360 m` and culled 35 m behind the player.

## 4. Scoring (`src/core/config.ts`, `src/core/scoring.ts`)

Distance adds `1.4 × metres` continuously and is **not** multiplied. Scoring events award `round(base × multiplier)`.

| Event | Base | Chain | Notes |
| --- | --- | --- | --- |
| Sun Coin | 25 | +1 | `pickupShard()` |
| Sunfruit | 45 | +1 | `pickupCell()` — stamina handled by sim |
| Jade Charm | 80 | 0 | `pickupShield()` — no chain |
| Near miss | 60 | +3 | `nearMiss()` |
| Clean leap | 35 | +2 | `cleanHop()` |
| Temple gate | 300 | +4 | `passGate()` |
| Hit | 0 | resets to 0 | `registerHit()` clears timer and multiplier |

- Chain timer: any chain event sets `chainTimer = 4.0 s`. While `chainTimer > 0` it drains; once at 0, `chain` decays at 6/s (can be fractional; only the floor is used).
- Multiplier: `max(1, min(10, 1 + floor(chain / 8)))`. ×10 is reached at chain 72. Tracked `maxChain` / `maxMultiplier` feed the results screen.
- Snapshot rounds score, floors distance, chain and sector.
- Ranks (`RESULT_RANKS`): S **SUNBORN** ≥ 30,000; A **TEMPLE BREAKER** ≥ 15,000; B **RELIC RUNNER** ≥ 6,500; C **WAYFARER** ≥ 2,200; D **NOVICE** ≥ 0.

## 5. Zones, palettes & progression (`src/core/themes.ts`)

| # | Zone | Sky (top / mid / bottom) | Sun core / edge | Track base / edge | Fog | Weather | Sun style |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | SUN GATE | `#1e4c63` / `#6e8f92` / `#f0b66e` | `#fff0c8` / `#e88a45` | `#b79a6e` / `#e3b24a` | `#d8ae78` | `motes` | banded |
| 1 | JADE CANOPY | `#24545c` / `#6fa69a` / `#dce3bc` | `#fff6d8` / `#e9cf8a` | `#8f9374` / `#d7be7c` | `#a8c3a0` | `rain` | eclipse |
| 2 | EMBER TEMPLE | `#2e1b1a` / `#6e3527` / `#dd7a3c` | `#ffd9a0` / `#ef6a30` | `#6f5a4a` / `#e0a055` | `#4d2b20` | `embers` | furnace |
| 3 | ECLIPSE SANCTUM | `#0f1a2b` / `#253c57` / `#b7a586` | `#f7f0dc` / `#c9b58a` | `#4a5058` / `#c9a45c` | `#162634` | `rift` | eclipse |

- Each theme also carries `primary`, `secondary`, `accent`, `building`, `window`, `hemiSky`, `hemiGround`, `particle` and `fogDensity` (`0.0023–0.0028`).
- **Sector length:** `1050 + 260 × floor(sector / 4)` metres — 1,050 m for sectors 0–3, 1,310 m for the next loop, and so on.
- **Speed floor:** `37 + 4.6 × sector` m/s, plus a per-sector ramp of `min(5.5, 6 × progress)`.
- **Loop labels:** after the first four zones, names gain `// MK II`, `// MK III`, … while reusing the same palettes. **Transitions:** `ThemeManager` cross-fades every colour over 2.4 s (`blendThemes`); weather and sun style snap at the midpoint. `World` re-materialises the two gates at the next boundaries and `Game` cheaply swaps the uniform theme without hard cuts.

## 6. Simulation contracts & step order

`simContracts.ts` freezes the data shared by the simulation, renderer and tests: `ObstacleDef`, `PickupDef`, `SpawnerUpdate`, `CollisionOutput`, `SimEvent` and `RunSimulationOptions`. The simulation has **no DOM or Three.js imports**.

`RunSimulation.reset({ seed = 1337, startSector = 0, attract = false })` seeds the spawner, places the player just past the sector start (`+1e-3 m`), fills stamina to 100 and charms to 3, primes the spawner at `player.s`, and stores sector progress/speed values.

`step(dt, input)` clamps `dt` to `MAX_DT = 0.05` and runs in this exact order:

1. `baseSpeed` computed from the sector being left.
2. `player.update(dt, input, baseSpeed)` — boost/brake, speed, steering, jump, gravity, advance `s`.
3. `score.update(dt, player.s − prevS, player.speed)` — distance score and chain timer/decay.
4. `spawner.update(player.s, sectorIndex)` — spawn rows ahead, cull behind.
5. `resolveCollisions(player, obstacles, pickups, prevS, player.s)`.
6. Emit player one-step events: `jump`, `land` (with impact), `boostStart`.
7. **Hits** (skipped entirely in attract mode): at most one damaging hit per step; skip if invulnerable; `takeHit()` → `registerHit()`; emit `hit` with shield count and `fatal`; set `over = true` if fatal, then stop checking hits.
8. Pickups in list order: shard → `pickupShard`; cell → `pickupCell` + `addBoost(34)`; shield → `pickupShield` + `addShield(1)`; emit corresponding events.
9. Clean leaps → `cleanHop`; near misses → `nearMiss` (coins first, then hops, then near misses in event order).
10. Sector loop: while `sectorIndex < loc.index`, increment, `passGate()`, emit `gate` and `sector` events (handles large steps crossing multiple gates in one tick). Refresh `sectorLocal`, `sectorProgress`, `sectorLength`.

`drainEvents()` empties the event queue for `Game`, while `stats()` returns the `ScoreTracker` snapshot. The title attract mode is the same class with `attract: true`, a random seed and speed capped at 30 m/s.

`Spawner` uses a private `Rng` (mulberry32) seeded per run; resetting with the same seed and start distance reproduces identical rows, ids and pickup placements. Seven row patterns (single pylon/wall, two solids + open lane, alternating slalom, one/two barricades, full-width barricade, solid + barricade) are chosen by difficulty weights; difficulty rises with sector index and local progress. Row spacing tightens from 34 m toward 18 m with a 16 m floor. Coin trails (3–5 coins at 4.0–4.4 m spacing) mark the safe lane and arc over full-width barricades.

## 7. World & rendering pipeline

`World` owns every visible object and keeps it in sync with the simulation. `Game` drives it each frame with `{ dt, time, player, mode, obstacles, pickups, reducedMotion }`, where mode is `attract | countdown | run | gameover | paused`.

| Module | Role |
| --- | --- |
| `TempleTrack.ts` | Recycled 48 m stone causeway chunk; 3 draw calls (road with tiling `CanvasTexture` + vertex-colour lane inlays; stone curbs/posts/moss; metallic gold inlays). |
| `RuinsScenery.ts` | 9 `InstancedMesh` layers per chunk: towers/ziggurats, trim blocks, columns & vines, guardian heads, broken arches, palm trunks, palm canopies, bushes, torch flames. Deterministic from chunk seed; keeps a clear corridor ≥ 10.2 m from track centre. |
| `TempleGate.ts` | Purely visual zone-boundary gateway (7 draw calls): twin towers, gold trim, rotating sun emblem, banners, foliage, flames. Two instances sit at the next two boundaries. |
| `RunnerFactory.ts` | Procedural flat-shaded explorer: 22 meshes, 9 shared materials, animated limbs, fedora, scarf ribbon and hip lantern; `setSkin` recolours for the four outfits. |
| `FlatSkyDome.ts` / `Planet.ts` / `CanopyFX.ts` | Sky dome with 7 crisp flat bands, flat two-tone clouds and sparse stars; shader sun billboard (banded/eclipse/furnace/rift, quality-scaled octaves); posterized treetop carpet and mist clearings far below. |
| `TempleObstacles.ts` / `TemplePickups.ts` | Pylon, barricade and wall visuals (5/4/5 draw calls) and coin, sunfruit and jade charm visuals (3/3/4). |
| `WeatherFX.ts` | Camera-centred GPU weather: rain streaks, sun motes, embers, drifting rift shards. |
| `Particles.ts` / `SpeedLines.ts` | Pooled CPU bursts in one `Points` draw call (capacity scales with quality); a single `LineSegments` sprint-streak tunnel, disabled by reduced motion. |
| `CameraRig.ts` | Chase camera (6.4 m behind, 2.7 m up, FOV 64→70 with speed→78 on sprint), 3.2 s countdown sweep (FOV 46→64), attract orbit (FOV 54), game-over orbit (radius 5.8, 0.24 rad/s), shake and FOV kicks. |
| `ReflectionEnv.ts` | Procedural equirectangular environment baked to PMREM for metallic reflections; rebuilt only on palette change. |
| `PostFX.ts` | Render → bloom → output → final grade pass, with direct render on Low. |

**Chunk streaming:** `TRACK.chunkCount = 9` slots cover 432 m; a slot passed by the player is rebuilt at the end of the window (causeway + scenery) with the theme resolved from the sector at that distance. Gates sit at sector start distances. **Event feedback:** `World.handleEvent` maps simulation events to particle bursts and gate pulses, `Game.handleRunEvent` adds HUD popups, camera shake/kicks and SFX, and the runner animates from speed, boost, grounded state and vertical velocity.

## 8. Post-processing & quality tiers

`PostFX` chains `RenderPass → UnrealBloomPass → OutputPass → SunfallFinalGrade`. The final pass runs in display sRGB and adds radial sprint blur (up to 6 taps), subtle chromatic aberration, a gentle warm grade, sprint contrast/edge light, vignette, an orange-red hit flash pulse, faint scanlines and luminance-scaled film grain. Reduced motion removes radial blur, CA and post shake effects.

| Setting | High | Medium | Low |
| --- | --- | --- | --- |
| Pixel ratio cap | 2 | 1.5 | 1 |
| Antialias | on | on | off |
| Composer / bloom | on (strength 0.24, threshold 0.92) | on (0.18, 0.94) | **off — direct render** |
| Chromatic aberration / blur taps | 0.5 / 6 | 0 / 3 | 0 / 0 |
| Particle capacity | 900 | 450 | 200 |
| Weather density | 1.0 | 0.55 | 0.25 |
| Speed lines | 140 | 80 | 36 |
| Scenery instances | full (4 towers, 2 arches, 30 palms…) | 3 / 1 / 20… | 2 / 1 / 12… |
| Reflection env size | 512×256 | 256×128 | 128×64 |
| Resolution scale | 1.0 | 1.0 | 0.85 |

`src/game/Game.ts` applies the tier live when settings change (pixel ratio, composer, world rebuild density). `recommendQualityTier()` suggests Low for ≤ 2 GB device memory, Medium for coarse pointers / ≤ 4 cores / ≤ 4 GB, otherwise High. The player's saved choice always wins.

## 9. UI screens & state machine

`#app[data-phase]` drives screen visibility and CSS. Phases:

```
loading → menu ⇄ countdown → playing ⇄ paused
                              ↓
                           gameover → countdown (retry) | menu
```

- **loading** — `main.ts` waits for fonts and `game.init()` progress, shows "LIGHTING THE TORCHES" and a minimum ~0.85 s splash.
- **menu** — live attract run renders behind a translucent backdrop; hero panel, runner wardrobe (outfits with unlock state), records strip (best score, farthest run, coins collected, runs logged), ticker, mute toggle, How-to-Play and Settings modals.
- **countdown** — 3-2-1 overlay over a hero camera sweep; `Esc`/`P` do not interrupt the countdown, and input is enabled once play starts.
- **playing** — HUD live; `Esc`/`P` pauses; `document.hidden` auto-pauses.
- **paused** — sim frozen, frame still rendered, audio ducked; resume, restart, or leave to menu.
- **gameover** — results replace the HUD: rank grade/title/colour, final score, new-best badge, eight tiles (distance, zone reached, coins, near misses, best multiplier, top momentum as % of max speed, clean leaps, run time), newly unlocked outfits, top-8 local board and lifetime coins. `Enter` retries; **Return to Camp** returns to the menu (Escape only toggles pause during play).

HUD elements (index.html): zone index/name/progress, distance, score + multiplier, chain bar, pause button, coins, time, sprint gauge and state ("SPRINTING", "STAMINA LOW", "BRAKING", "SHIFT / W TO SPRINT"), charm pips, momentum readout (km/h on a 100 km/h HUD scale, plus mode: STEADY / RUSHING / SLOWING / SPRINTING), control hints, popup layer, zone banner and damage flash.

Input (`InputController`) merges keyboard (`KeyboardEvent.code` with layout-safe key fallback), one standard gamepad (left stick or d-pad, A jump, RT/RB sprint, LT/LB brake, Start pause, 0.16 deadzone, 0.35 trigger threshold) and on-screen touch buttons shown only on coarse pointers. Jump presses are queued (max 2) so taps are not lost between frames. Input resets on window blur or hidden tab.

## 10. Audio (`src/audio/`)

- **`AudioEngine`** is the single facade: lazy `AudioContext` unlock on first gesture, master/music/SFX/engine sub-mixes into a compressor, volume application, mute, pause ducking (to 35%) and safe no-op wrappers so audio errors never break gameplay.
- **`MusicEngine`** — fully procedural WebAudio score, no sample files. 112 BPM (up to +4 BPM with intensity), 4/4 on a 16th grid, Am–F–C–G–Am–F–Dm–E, 8 bars per chord cycle. The run super-cycle is 32 bars: call (B), response/lift (C), break (Dbreak), lift (Dlift), build (A1), build with snare/riser (A2). Layers: kick, snare, hats, bass, pad, arp, lead and FX through filters, sidechain duck, convolution reverb and dotted-eighth ping-pong delay. Modes: **menu** (dreamy pads, half-time), **run** (full groove; intensity follows speed and sprint), **gameover** (descending Am–G–F–E pads, tolling bell, no drums).
- **`SfxEngine`** — synthesized one-shots sharing short reverb/echo sends: pickup (pitch climbs through a 13-step scale as the coin streak continues), near miss, clean hop, jump, land, hit, shield break, gate, cell, shield, boost start, countdown tick, game-over and UI click.
- **`EngineSound`** — continuous movement/effort drone (detuned core, whine, noise layers, boost whine, flutter LFO) whose mix follows speed, sprint and brake state.

## 11. Persistence (`src/core/storage.ts`)

- Key `neonfall.save.v1` (legacy name retained), JSON, version 1: `settings` (volumes 0–1, quality, outfit id, reducedMotion), `scores` (top 8 `{ score, distance, sector, shards, rank, date }`), `totalShards`, `totalRuns`, `bestScore`, `bestDistance`.
- Every read is defensive: corrupt JSON, missing fields, out-of-range volumes, unknown outfit ids or bad quality strings fall back to defaults. Storage write failures are swallowed so the game still runs for the session.
- `addRun` is pure: appends the run, sorts and slices to 8, updates best score/distance and lifetime totals, and reports whether the run was a new best plus any outfits whose unlock threshold was crossed by the new best.
- Outfit unlocks are permanent and keyed to `bestScore` (0 / 12,000 / 35,000 / 80,000). "Erase Record" resets the entire store to defaults.

## 12. Accessibility

- Full keyboard operation of menus, modals (Escape closes, focus moves into the dialog and is restored on close after the Game-over screen focuses Retry) and gameplay; `:focus-visible` gold outlines.
- Semantic landmarks, `aria-label`s on canvas/HUD/screens, `role="progressbar"` on loading, `aria-live` regions for countdown, score popups, zone banners and toasts, and `aria-pressed` on the mute button.
- **Reduced Motion** setting (persisted): removes camera shake, banking roll, FOV kicks, game-over orbit, speed lines, radial blur/CA and CSS animations; stylesheets also honour `prefers-reduced-motion` for pre-JS UI animation.
- Audio is fully optional via three volume sliders + mute; no gameplay information is conveyed by sound alone (popups, chain bar, charm pips and banners mirror every cue visually).
- Three quality tiers (including a direct-render Low path) and oversized touch controls; gamepad uses generous deadzone/trigger thresholds.

## 13. Tuning notes & open questions

- **Speed vs. jump geometry:** apex is 2.08 m against a 0.95 m clear threshold, and airtime covers roughly 20–50 m depending on speed — beams are forgiving if read early, and full-width rows rely on that margin. Tightening the clear threshold or jump impulse would make full-width rows feel harsh at 92 m/s.
- **Chain economics:** near misses (+3) and gates (+4) are the fastest routes to ×10; coins (+1) act as steady feeders. If ×10 arrives too early in Sector 1, raise `chainPerMultiplier` or reduce near-miss chain before touching base points.
- **Spawner difficulty:** `sector × 0.14 + progress × 0.12` saturates at 1.0 around Sector 7; beyond that only speed and gate frequency keep escalating. Slalom spacing and row-gap floors (16 m) are the main levers for late loops.
- **Attract mode:** shares the real simulation so menus always show honest gameplay, with a 30 m/s speed cap. Its random seed is refreshed on each return to the menu.
- **Open questions:** (1) Should chain decay pause during a clean leap or landing window? (2) Do sunfruit/charms need distinct silhouette cues at distance beyond colour? (3) Should the first loop be shorter (e.g. 850 m) so all four zones are seen sooner on a fresh save?
- **Known cleanup:** internal type names and the save key still use pre-reskin identifiers (`BikeSkin`, `neonfall.save.v1`) for compatibility — renaming needs a migration; several file headers still mention the old codename, and `PHYSICS` keeps unused tuning fields (`nearMissMinGap`, `nearMissMaxGap`, `hoverHeight`) whose live values are in `Collision.ts` and the renderer.
