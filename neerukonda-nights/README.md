# NEERUKONDA NIGHTS — Vice Kampus

A GTA: Vice City–style open-world parody set on the SRM University AP campus, Amaravati.
Browser game built with Vite + TypeScript + Three.js. Student-made fan game.
All characters, crews and brands are fictional. No real people, no guns, no gore.

The full design and roadmap is in [`docs/PLAN.md`](docs/PLAN.md).

## Run it

```bash
cd neerukonda-nights
npm install
npm run dev          # http://127.0.0.1:5180
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the built site on http://127.0.0.1:4180 |
| `npm test` | Run the Vitest suite (31 tests for the simulation core) |
| `npm run typecheck` | TypeScript check only |
| `npm run validate-map` | Check `src/data/campus.layout.json` (ids, overlaps, roads) |

## Controls

| Input | On foot | In a vehicle |
| --- | --- | --- |
| `W` `A` `S` `D` / arrows | Move (camera-relative) | Throttle, brake/reverse, steer |
| Mouse (click the game view to lock) | Look around | Look around (camera re-centres after a moment) |
| `Shift` | Sprint (uses stamina) | — |
| `Space` | Jump | Handbrake |
| `E` | Interact: talk, shop, sleep & save, enter vehicle | Exit vehicle |
| `F` or left click | Melee with the selected item / throw a thrown item | — |
| `Q` / `R`, `1`–`6` | Switch item | Switch item |
| `T` | Next radio station | Next radio station |
| `M` | Campus map | Campus map |
| `P` / `Esc` | Pause (Resume / Quit to title) | Pause |

## What is in this build (vertical slice)

- **Simulation core (headless, tested):** fixed 60 Hz step, seeded RNG, deterministic.
  - On-foot controller with sprint, jump, stamina, melee and thrown items.
  - Arcade vehicle model (12 vehicle types), two-circle capsule collisions, vehicle-vs-vehicle
    impulses, wrecking, traffic loops and security jeep AI.
  - 31 pedestrians on sidewalk routes, 6 patrolling guards + spawned chasers, nav-grid A*.
  - **Discipline Stars** wanted system: heat, star thresholds, sight, hide zones, changing
    outfit (laundry) and respray logic, **Detained** (lose 20% money) and **Expelled** (attendance ≤ 75%).
  - Shops and economy: Food Court (Maggi), Pharmacy, Stationery, Laundry, Cycle stand repair,
    Xerox Anna, hostel bed sleep & save. 75 collectibles (50 Maggi packets, 25 lost ID cards).
  - Mission runtime with checkpoints via retry, timers, fail states and 3 playable Act 1 missions:
    *The 8 AM Roll Call*, *The Canteen Run*, *The Hot Parcel*.
  - Day/night clock (24 real minutes = 24 game hours) with 9 PM curfew and restricted Admin Hill.
  - Versioned save data (`localStorage`, key `neerukonda.save.v1`).
- **Campus map:** `src/data/campus.layout.json` — an L1 blockout of the real SRMAP layout:
  Central Plaza (30 m elliptical roof + amphitheatre), JC Bose / Homi Bhabha / C V Raman /
  S.R. blocks, X-Lab Auditorium, Hatchlab, Admin Block, Central Library, Food Court, Xerox,
  Stationery, Pharmacy, Laundry, Krishna / Godavari / Yamuna / Ganga (26 floors) / Vedavathi
  (15 floors) hostels, sports ground, Gate 3, Neerukonda Hill and lake.
  This is a plausible blockout from public descriptions — it still needs a traced layout from the
  real site to become accurate.
- **Rendering:** procedural flat-shaded Three.js world: painted ground texture (roads, paths, plaza,
  track), facade + lit-window textures, signs, trees and street lamps (instanced), sky shader with
  sun, stars, fog, day/night palette, directional shadow, vehicles, peds, guards, collectibles,
  mission beam, POI beacons, rotating minimap + full map.
- **UI:** title screen, HUD (attendance, Leave Letter, item, money, clock, stars, zone, mission card,
  speed/health), subtitles, toasts, radio popup, zone/mission banners, pause, map, fail modal
  (Retry / Abandon), Act 1 complete modal, Detained/Expelled overlay.
- **Audio:** procedural WebAudio — 4 radio stations (Radio Neerukonda 98.3, Auto FM, Exam FM,
  Gossip FM), synth SFX, engine and siren oscillators.

## Not done yet (see PLAN.md phases 5–7)

- Act 2 and Act 3 missions (9 more), boss fight, side jobs (races, auto fares, vigilante,
  Exam Week Rage, stunt jumps, Startup Bro chain), radio DJ lines, boats/weather, property,
  settings screen (volumes, quality, remap), touch controls, real traced campus layout,
  art polish (L2/L3 landmarks), more radio songs.

## Project layout

```
src/
  core/      pure simulation: config, math, collision, layout, nav, vehicle, missions, save, simulation
  render/    Three.js: world.ts (static), scene.ts (stage + entities), minimap.ts (2D maps)
  audio/     audio.ts (radio, SFX, engine)
  ui/        ui.ts (DOM HUD/screens)
  game/      game.ts (modes, loop, camera, events), input.ts
  data/      campus.layout.json
  main.ts, styles.css
tools/validate-layout.mjs
tests/core.test.ts
docs/PLAN.md
```
