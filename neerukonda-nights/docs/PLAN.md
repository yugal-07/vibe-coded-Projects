# NEERUKONDA VICE — Full Implementation Plan

A GTA: Vice City–style open-world game set on the SRM University AP campus, Amaravati.
Browser game. Vite + TypeScript + Three.js. Solo build. For fun, not for a CV.

> Working title: **NEERUKONDA VICE**. Other options: *Vice Kampus*, *SRM: Sunset Semester*.
> File: `neerukonda-vice/docs/PLAN.md` — change this plan as the game grows.

---

## 1. One-line pitch

You are a suspended final-year student who returns to SRM AP for one last semester.
Climb the campus underworld — hostel crews, day-scholar gangs, the food court mafia —
earn your degree back, and settle the score with the Warden before the sun sets over
Neerukonda Hill.

## 2. Design pillars

1. **Vice City feeling, campus size.** Warm sunset colours, synthwave radio, fast
   scooters, neon signs at night, palm trees, and a story told through phone calls
   and larger-than-life characters.
2. **A campus you recognise.** Every real landmark is in the right place on the map:
   the Central Plaza roof, X-Lab, the academic blocks, Gate 3, the food court, the
   hostels, the sports ground, and Neerukonda Hill.
3. **Funny, not violent.** No gore. Weapons are chappals, water balloons, chalk and
   ketchup sachets. "Defeated" means *detained* or *sent to the Dean*, not dead.
4. **Short sessions.** A mission takes 3–8 minutes. You can get in, cause trouble,
   and leave in 15 minutes.
5. **Parody-safe.** No real staff, real students, real politicians, real shop logos
   or real faces. Invented characters and invented brands only.
6. **Deterministic core, easy to test.** The game logic runs without a browser
   (no DOM, no Three.js), so the systems can be tested and tuned fast.

## 3. Scope: what "Vice City style" means here

### Must have (v1.0)

| GTA: Vice City element | NEERUKONDA VICE version |
| --- | --- |
| Open city map | One open campus map, about 1.2 km × 1.2 km, with roads, paths, buildings, lake and hill |
| Third-person on-foot control | Walk, run, jump, dodge, lock-on, use items |
| Vehicles | Cycle, scooter, bike, e-rickshaw, auto, bus, security jeep, golf cart, delivery van, tractor, boat |
| Story missions | 12 main missions in 3 acts, given by phone calls |
| Side jobs | Canteen deliveries, auto fares, campus races, security patrol, "Exam Week Rage", collectibles |
| Wanted system | **Discipline Stars** (1–5). Campus security chases you. Evade to lose them |
| Day/night cycle | 24-minute day. Curfew at 9 PM changes security density and missions |
| Radio stations | 4 parody stations with DJ talk and 80s-style synth music |
| Money and shops | Canteen, stationery shop, pharmacy, laundry, xerox shop, cycle stand |
| Safehouse | Your hostel bed. Eat Maggi to heal. Sleep to save |
| HUD and minimap | Health = Attendance %, money, item, clock, wanted stars, rotating minimap |
| Map screen | Full map with blips, mission markers, zoom and pan |
| Wasted / Busted | **Expelled** (health empty) and **Detained** (caught by security) |
| Save system | Auto-save on mission complete, manual save at the hostel bed |
| Phone | Mission list, calls, messages, camera (stretch) |

### Stretch (only after v1.0 works)

- Boats on the lake with a short jet-ski race.
- A small helicopter = camera drone mission.
- Touch controls for phones.
- A property system with passive income.
- Two-player split-screen mini-games.

### Explicitly out of scope (do not build)

- Multiplayer or online leaderboards.
- Interiors for every building. Only 4–5 key rooms: hostel room, canteen,
  Xerox shop, Principal's office, garage.
- Swimming, climbing, planes.
- Real people, real brands, real politics, gore.
- A second map. The campus *is* the map.

## 4. The world: districts and real landmarks

Map size: 1.2 km × 1.2 km. 1 unit = 1 metre. Origin (0, 0) at the middle of
Central Plaza. X = east, Z = south.

| # | District | Real SRMAP basis | Gameplay role |
| --- | --- | --- | --- |
| 1 | **Central Plaza** | 30 m high elliptical roof, amphitheater, academic blocks on the north and south edges | Heart of the map. Opening area, Act 3 finale, street performers, big fights |
| 2 | **Academic Row** | JC Bose V-Block, Homi Bhabha, C V Raman Block, S.R. Block, labs | "Downtown". Lab heist, exam missions, many students in the day |
| 3 | **X-Lab Auditorium** | Main auditorium (X-Lab), 1000 seats | Event missions, fest concert, cutscene stage |
| 4 | **Admin Hill** | Admin block, Principal's office, exam cell | High security. Attendance heist. Warden's office |
| 5 | **Hostel Valley** | Krishna, Godavari, Yamuna, Ganga (26 floors), Vedavathi (15 floors), new ladies hostel, international hostel | Home base, gang territory, night curfew patrols, vertical landmarks |
| 6 | **Food Court** | Food court, canteen, outlets (parody names), tuck shops | Safe zone, healing, shops, mission givers, hiding spot |
| 7 | **Sports Ground** | Athletics ground and courts | Races, bike stunts, "Exam Week Rage" arena, cricket side job |
| 8 | **Gate 3 Road** | Gate 3 entrance and the outside perimeter road | Map border. Security spawn, bus stop, delivery job start, escape route |
| 9 | **Library Square** | Central library | Hiding spot, quiet zone, collectible location |
| 10 | **Neerukonda Hill and Lake** | Neerukonda Hill view and the lake at its foot | Countryside. Sunset viewpoint, off-road cycle path, boat mission |
| 11 | **Hatchlab / Startup Hub** | Hatchlab Research Centre | Side mission chain, "Startup Bro" character |

**Fictional shop names** (never the real brands):
- "Sub-Way" → **Sub-Waay** / **Snack Junction**
- "Domino's" → **Domin-oh!**
- "Belgian Waffle" → **Waffle Wala**
- "Baskin-Robbins" → **31 Flavours of Tenali**

## 5. Story and characters

### Premise

You are **Aarav "Bunny" Reddy**, a final-year B.Tech student. Last semester you were
suspended for an attendance scam you did not commit. Now you are back on a
"probation semester". One year of your life is in the Warden's hands. You have
one semester to prove your innocence — and a campus full of crews who owe you
favours from before.

### Main characters (all invented, all parody)

| Character | Role | Vibe |
| --- | --- | --- |
| **Bunny** (player) | Returned final-year student | Cool, broke, sarcastic. Speaks in short lines |
| **Xerox Anna** | Fixer at the Xerox shop near the food court | Knows everything. Gives early jobs. Runs the "respray" (changes your vehicle colour and plate for a fee) |
| **Food Court Aunty** | Runs the canteen | Gives heal and delivery jobs. Knows the Warden's secrets |
| **The Warden** | Main villain | Runs the campus with "discipline". Wants to expel Bunny. Final boss |
| **Dean of Discipline** | Warden's right hand | Head of security. 3-star chases |
| **Security Anna** | Foot patrol guard | The first chase you ever see. Not a bad guy, just doing his job |
| **Ravi Bhai, Krishna Block** | Hostel crew boss (Hostel Syndicate) | Loud, loyal, owns the night mess |
| **Sneha, Day Scholar Cartel** | Day-scholar crew boss | Smart, owns the bike parking and the bus routes |
| **Tequila Teja** | Fest crew leader | Music, lights, drama. Act 2 ally |
| **Startup Bro** | Hatchlab founder | Speaks only in buzzwords. Side-mission chain |
| **Placement Uncle** | Runs the placement cell | Optional secret boss. "The interview" |

### Three acts

**Act 1 — "Welcome Back"** (Missions 1–4)
Bunny returns to campus. He has no money, no vehicle, and a curfew tag.
Xerox Anna gives him small jobs. He meets the hostel crew and the day-scholar crew,
buys his first scooter, and learns that the Warden has a file on him.
Ends with: Bunny finds his lab record missing from the Admin block's system.

**Act 2 — "The Kursi"** (Missions 5–9)
Student Council election season. Both crews want Bunny on their side. He steals back
his file, fixes the fest sound system, wins the sports ground race, and discovers
the Warden is selling "attendance fixes" to fund his own side business.
Ends with: the Warden takes Bunny's hostel room and freezes his attendance at 74%.

**Act 3 — "Sunset Semester"** (Missions 10–12)
Bunny unites both crews. They plan the final move at Central Plaza during the
college fest. The evidence goes out over Radio Neerukonda live on air.
Final boss: a chase and a battle with the Warden and the security force.
Ending: Bunny graduates. The Warden is transferred to "a distant branch".

---

## 6. Game systems

### 6.1 Player on foot

- **Move:** walk 2.5 m/s, run 5.5 m/s, sprint 7.5 m/s (drains a small stamina bar).
- **Jump:** small hop, clears curbs and low walls. No climbing.
- **Camera:** third-person orbit behind the shoulder. Mouse look, auto-follow, collision with walls.
- **Combat:** comic, non-gory. Light melee and a lock-on target (nearest enemy in front).
  Hits reduce the target's "patience" (health). At zero, the target sits down and gives up.
- **Health = Attendance %.** Starts at 100. Taking hits lowers it. Below 75% = **Expelled**.
  You respawn at the hostel room with 75% and lose some pocket money.
- **Armour = Leave Letter.** One free hit absorbed. Bought at the Xerox shop.
- **Items (weapon wheel, keys 1–4):**
  | Item | Type | Source |
  | --- | --- | --- |
  | Chappal | Melee, fast | Start item |
  | Water balloon | Thrown, splash stun | Stationery shop |
  | Chalk | Thrown, marks target | Stationery shop |
  | Laser pointer | Ranged, blinds and stuns | Stationery shop |
  | Ketchup sachet | Thrown, makes a fake "injury" scare | Canteen |
  | Duster | Heavy melee, slow | Academic block pickup |
- **Interact (E / F):** open doors, talk, enter vehicles, pick up collectibles.
- **Outfits:** Hosteller, Day Scholar, Fest Crew, Disguise (Warden's coat). Outfit
  changes affect security detection. Change at the hostel room or the laundry.

### 6.2 Vehicles

Arcade "raycast suspension" physics: each vehicle has 4 invisible wheels; each wheel
feels a spring and a damper against the ground. No heavy physics engine needed.

| Vehicle | Seats | Speed | Handling | Where to find it |
| --- | --- | --- | --- | --- |
| Cycle | 1 | 22 km/h | Nimble, can go on paths and hills | Cycle stands, hostel racks |
| Scooter (Activa-style) | 2 | 65 km/h | Easy, the main vehicle | Parked near hostels, food court |
| Motorbike | 2 | 95 km/h | Fast, leans in turns | Gate 3 parking |
| E-rickshaw | 4 | 30 km/h | Slow, tough, heavy | Gate 3, food court |
| Auto | 4 | 55 km/h | Bouncy, tight turns | Gate 3 road |
| College bus | 20 | 50 km/h | Huge, slow, hard to stop | Bus stop near Gate 3 (one route) |
| Security jeep | 4 | 75 km/h | Best for ramming, starts chases | Chased by it; steal it at 3 stars |
| Golf cart | 2 | 25 km/h | Slow, zero damage from bumps | Near sports ground |
| Delivery van | 2 | 60 km/h | Medium, mission vehicle | Food court back lane |
| Tractor | 1 | 20 km/h | Slow, unstoppable off-road | Neerukonda Hill fields |
| Boat | 3 | 45 km/h | On the lake only (stretch) | Lake jetty |

- **Enter/exit:** press Interact near a vehicle. The nearest door is used.
- **Damage:** vehicles have health. Smoke at 30%, fire at 10%, explode at 0 (comic
  puff of smoke; you get thrown out and lose a little attendance).
- **Repair/respray:** Xerox Anna changes colour and plate and clears wanted heat for a fee.
- **Radio:** plays on the last station while driving. Press `T` to change station.
- **Camera:** pulled back, looks into turns, widens at speed.
- **Sirens:** security jeep sirens replace the radio while chased.

### 6.3 NPCs, traffic and AI

- **Pedestrians:** students, faculty, security, food court staff, delivery riders.
  They walk sidewalk paths and follow simple schedules: class time, lunch rush,
  evening sports, night hostel curfew.
- **Reactions:** they ignore small things. At a crime scene they stop, take out
  phones to record (funny), and some run. Crew members with you cheer.
- **Traffic:** vehicles follow the road graph in lanes. They keep distance, stop for
  the player, and turn at junctions. Far traffic is simplified, then removed.
- **Security AI:** patrol routes, then chase on sight or on a wanted alert. They
  try to block the road at 3+ stars, and call for a jeep at 4+ stars.
- **AI levels of detail:** "hot" AI (near or chasing) updates every frame; "warm"
  AI every 0.25 s; "cold" AI is despawned.
- **Pathfinding:** A* over a navigation grid (2 m cells) built from the layout.
  On foot and in vehicles. Off-screen paths are cheap and rarely recomputed.

### 6.4 Discipline Stars (wanted system)

| Stars | What happens | How you get there |
| --- | --- | --- |
| 0 | Normal | — |
| 1 | Security on foot chases you | Public fight, breaking a shop, arguing with the Warden's poster |
| 2 | Security jeep joins | Hitting a guard, stealing a vehicle, trespassing in the Admin block |
| 3 | Roadblocks near Gate 3 | Hitting a jeep, entering a restricted zone at night |
| 4 | Campus-wide alert, bus routes blocked | Stealing the Warden's golf cart, big property damage |
| 5 | The Warden joins the chase personally | Final mission, or extreme chaos near Central Plaza |

- **Evade:** break line of sight and stay out of a 35 m radius for 8 seconds
  (longer at higher stars). Hide zones: food court, library, hostel room, canteen
  freezer, lake path. Change outfit at the laundry or respray a vehicle at Xerox Anna.
- **Detained:** guards touch you. Screen goes dark: *"You are Detained"*. Lose 20%
  pocket money and any mission progress. Respawn at the hostel room.
- **Heat decays** slowly when no guard sees you (1 star per 30 s).

### 6.5 Mission system

Missions are **data plus a small state machine**. No mission code is hard-wired into
the engine. Each mission is a TypeScript object with ordered steps:

```ts
{
  id: "act1_01_roll_call",
  title: "The 8 AM Roll Call",
  giver: "xerox_anna",
  unlock: [],
  start: { type: "phone_call", trigger: "enter_zone", zone: "hostel_room" },
  steps: [
    { type: "goto", target: "food_court", radius: 4 },
    { type: "talk", actor: "food_court_aunty" },
    { type: "deliver", item: "parotta", to: "jc_bose_vblock", timeLimit: 150 },
    { type: "escape", stars: 0, hideZone: "hostel_room" }
  ],
  fail: ["time_out", "health_below_75", "detained"],
  reward: { money: 800, unlock: ["mission:act1_02"], outfit: "day_scholar" },
  checkpoints: true
}
```

**Step types:** `goto`, `talk`, `enter_vehicle`, `follow`, `protect`, `collect`,
`deliver`, `race`, `chase`, `survive`, `fight`, `trigger_zone`, `cutscene`, `set_time`.

**Built once, reused everywhere:** markers, blips on minimap, cutscene camera moves,
subtitle dialog, fail/retry with checkpoints, rewards, phone notifications.

### 6.6 Main missions (12)

| # | Mission | Giver | Location | Goal | Unlocks |
| --- | --- | --- | --- | --- | --- |
| 1 | **The 8 AM Roll Call** | Xerox Anna | Hostel → Food Court → JC Bose | Collect a parcel and deliver it before the class roll call | Scooter, Act 1 |
| 2 | **Hostel Escape** | Ravi Bhai | Krishna Block → Gate 3 | Get past curfew without waking the Warden; use the laundry or back stairs | First bike, E-rickshaw fares |
| 3 | **Canteen Run** | Food Court Aunty | Food Court → all hostels | Deliver 5 hot parotta boxes in 4 minutes on a scooter | XP + money, delivery side job |
| 4 | **Lab Record Ransom** | Sneha | Day Scholar parking → Sports Ground | Chase a rival crew, bump them off the cycle track, take back your lab record | Auto, Act 1 ends |
| 5 | **Attendance Heist** | Xerox Anna | Admin Hill | Scout, sneak, and rewrite the attendance sheet. Guard patrols, cameras, one alarm | Act 2, Admin block opens |
| 6 | **Fest Sound Check** | Tequila Teja | X-Lab Auditorium → Food Court | Fix sound, lights, and a stolen generator before the fest | Stunt bike, Radio station 2 |
| 7 | **Wheels of Fire** | Sneha | Sports Ground | Win a 3-lap race against the Day Scholar crew | Outfit: Fest Crew |
| 8 | **Startup Pitch** | Startup Bro | Hatchlab → Central Plaza | Help Startup Bro "disrupt"… and escape angry investors | Outfit: Disguise, Xerox respray discount |
| 9 | **The File in the Warden's Office** | Warden | Admin Hill | You are tricked. The Warden takes your room. Freeze attendance at 74% | Act 3, 5 same time |
| 10 | **Unite the Crews** | Ravi Bhai | Krishna Block and Day Scholar parking | Do favours for both crews to end the war (3 short tasks) | Central Plaza finale unlock |
| 11 | **Live on Radio Neerukonda** | Tequila Teja | X-Lab → Radio tower | Steal the evidence tape and get it on air at Radio Neerukonda | 5 stars, final mission |
| 12 | **Sunset Semester** | The Warden | Central Plaza | Boss chase and fight. The Warden and security vs you and both crews | Win. Credits |

### 6.7 Side jobs and activities

| Activity | How it works | Reward |
| --- | --- | --- |
| **Canteen delivery** | Random order, timed delivery across campus | ₹150–400 |
| **Auto fare** | Pick up students, drive them to a building without crashing | ₹100–350 |
| **Cycle race** | 2-lap race at the sports ground | ₹500, leaderboard |
| **Security patrol** | Take a jeep and detain stray trouble-makers | ₹400, reduces wanted heat |
| **Exam Week Rage** | Timed chaos mode at Central Plaza. "Release stress" on 12 students in 90 s | ₹600, no stars at the end |
| **Collectibles** | 50 hidden Maggi packets and 25 lost ID cards around the map | Money + a secret vehicle at 50 |
| **Stunt jumps** | 10 marked ramps (cycle, scooter, bike). Some need speed, some need a roof | Money + outfit colour |
| **Food court arcade** | One tiny playable mini-game inside the canteen | Small money |
| **Startup Bro chain** | 3 silly jobs | Outfit, ₹2000 |

### 6.8 Economy and shops

- **Currency:** Pocket Money (₹). Start with ₹250.
- **Shops:**
  | Shop | Sells / does |
  | --- | --- |
  | Food court | Maggi/meal (heals 40%), ketchup sachets |
  | Stationery shop | Water balloons, chalk, laser pointer (ammo) |
  | Pharmacy | Small heal |
  | Laundry | Change outfit, instantly lose 1 star (if no guard sees you) |
  | Xerox Anna | Leave Letter (armour), vehicle respray and repair, mission giver |
  | Cycle stand | Repair a cycle or scooter |
- **Income:** missions, side jobs, collectibles. Stretch: buy the food court stall
  or the Xerox shop as an "outpost" for passive income after Act 2.

### 6.9 Day, night and weather

- **Day length:** 24 real minutes = 24 game hours. One game minute = one real second.
- **Timetable:** 8 AM–5 PM classes (crowded academic blocks), 12–2 PM lunch rush
  (food court), 5–8 PM sports ground and hangouts, 9 PM curfew (hostels, more guards).
- **Sun:** sets behind Neerukonda Hill. Sky palette moves from hot afternoon to
  Vice City pink/orange to deep blue night. Neon signs and windows light up at night.
- **Weather:** mostly clear. Occasional monsoon rain shower (3 min): wet road shine,
  puddles, lighter traffic. No storms at launch.

### 6.10 Radio and audio

| Station | Name | Vibe | Use |
| --- | --- | --- | --- |
| 1 | **Radio Neerukonda 98.3** | 80s synthwave/pop, English + Telugu mash | Default. DJ "RJ Sandy" talks between tracks, news flashes after Act 2 |
| 2 | **Auto FM** | Telugu mass beats and dappu | Auto, bus, e-rickshaw |
| 3 | **Exam FM** | Lo-fi study beats | Library, night, quiet missions |
| 4 | **Gossip FM** | Parody talk radio, campus news and jokes | Always good for a laugh; no music |

- **On foot:** music fades down, footsteps and campus ambience play.
- **All audio is generated in code (WebAudio)**, like SUNFALL. No sample files.
  Music runs on a 16th-note sequencer with a few patterns per station.
- **SFX:** pickup, punch (thud), splash, chappal slap, duster thud, vehicle engine, skid,
  crash, horn, siren, phone ring, mission pass/fail, cash, door, bell, crowd reaction.
- **Engine sound:** pitch and filter follow speed and throttle.

### 6.11 HUD, UI and screens

**Screen flow**
```
loading → title → (new / continue) → playing ⇄ pause (map, settings, controls)
                                   → mission failed → retry / return
                                   → detained / expelled → respawn
                                   → credits
```

**HUD**
- Bottom-left: Attendance % bar, Leave Letter (armour) pips.
- Bottom-right: money, clock, current item with ammo.
- Top-right: Discipline Stars (when wanted).
- Bottom-center (driving): speed and vehicle health.
- Minimap bottom-center-left: rotating round map, player arrow, road strips,
  blips (mission = yellow, safehouse = green, shop = blue, collectible = white question mark).
- Top-left: radio popup when you change station, phone notifications.
- Mission title on start, big fail text, subtitle bar for dialog.

**Other UI**
- **Full map** (`M`): zoom, pan, all blips, district names, legend.
- **Phone** (`Tab`): mission list, messages, call log.
- **Settings:** volume sliders (master, music, radio, SFX, engine), quality tier,
  reduced motion, subtitles, invert camera, key remapping, colour-blind blip shapes.
- **Quality tiers:** Low / Medium / High, like SUNFALL. Low = no shadows in the
  distance, fewer peds, no bloom.

### 6.12 Save system

- Key `neerukonda.save.v1`, JSON, versioned, in `localStorage`.
- Stores: mission progress, money, inventory, outfit, safehouse, unlocked vehicles,
  collectibles, settings, play time, current district.
- Auto-save: mission complete, collectible pickup, every 60 s while free-roaming.
- Manual save: sleep at the hostel bed (advances time to next morning).
- Every read is defensive. Bad or missing JSON falls back to defaults.

---

## 7. Technical architecture

### 7.1 Stack (same family as SUNFALL, so you already know it)

- **Build:** Vite + TypeScript (strict).
- **Rendering:** Three.js.
- **Physics:** custom arcade physics (no engine). See 7.7.
- **UI:** plain TypeScript + HTML/CSS screens (no React). Fast to load.
- **Audio:** WebAudio, fully procedural.
- **Fonts:** `@fontsource` (a bold display face + a condensed UI face).
- **Tests:** Vitest.
- **Runtime dependencies:** `three`, `@fontsource/*`. Nothing else.

### 7.2 Core idea: simulation is separate from rendering

Like SUNFALL, the whole game world runs in a **headless simulation**:

- Fixed timestep **60 Hz**. Rendering interpolates between sim steps.
- Sim knows nothing about Three.js, the DOM, or audio.
- Renderer reads a **snapshot** plus **events** each frame.
- Seeded random number generator (mulberry32). Same seed + same inputs = same result.
- Input is a plain command object (throttle, steer, jump, interact, item, camera yaw).

This gives fast tests, easy tuning, a debug replay, and no "physics differs on
another laptop" bugs.

### 7.3 Folder structure

```
neerukonda-vice/
├── index.html
├── docs/PLAN.md
├── public/data/campus.layout.json   # the map (built by tools)
├── tools/
│   ├── build-map.ts                 # layout JSON → collision, nav, render data
│   └── validate-layout.ts
├── src/
│   ├── main.ts                      # boot, screens, game loop glue
│   ├── core/                        # pure, DOM-free, testable
│   │   ├── config.ts                # tuning constants
│   │   ├── rng.ts, math.ts, vec.ts
│   │   ├── layout.ts                # layout types + loader
│   │   ├── worldState.ts            # snapshot of every entity
│   │   ├── player.ts                # on-foot controller
│   │   ├── vehicle.ts               # arcade vehicle model
│   │   ├── collision.ts             # capsule/OBB, vehicle sweep
│   │   ├── ai/                      # ped, traffic, security, pathfinding
│   │   ├── wanted.ts                # Discipline Stars logic
│   │   ├── missions/                # mission runtime + definitions
│   │   ├── economy.ts, inventory.ts
│   │   ├── time.ts                  # day/night clock + timetable
│   │   ├── save.ts
│   │   └── simulation.ts            # step order, spawns, culling, events
│   ├── render/
│   │   ├── scene.ts                 # renderer, lights, camera rigs
│   │   ├── sky.ts, weather.ts
│   │   ├── terrain.ts               # ground, roads, paths, hill, lake
│   │   ├── buildings.ts             # footprint → 3D stylised building
│   │   ├── props.ts                 # trees, lamps, signs (InstancedMesh)
│   │   ├── vehicles.ts, peds.ts, playerModel.ts
│   │   ├── markers.ts, effects.ts   # blips, particles, skid marks
│   │   └── minimap.ts, postfx.ts
│   ├── audio/                       # engine, sfx, radio, ambience, dj
│   ├── ui/                          # HUD, menu, map, phone, dialogs, settings
│   ├── data/                        # missions, dialog, radio, shops, names
│   └── styles/
└── tests/                           # sim, vehicle, ai, wanted, missions, save
```

### 7.4 Coordinates and scale

- 1 unit = 1 metre. +X east, +Z south, +Y up.
- Origin at Central Plaza centre. Map covers X, Z in [-600, 600].
- Chunk size: **64 m**. 19 × 19 = 361 chunks, mostly empty at the edges.
- Player walk speed 5.5 m/s feels right at this scale. A scooter crosses
  the whole campus (~1 km) in about 55 seconds.

### 7.5 Campus layout data (`campus.layout.json`)

The whole map is one JSON file. It is the single source of truth for rendering,
collision, AI and missions. Example:

```json
{
  "version": 1,
  "name": "SRM AP Amaravati (parody)",
  "bounds": [-600, -600, 600, 600],
  "zones": [
    { "id": "central_plaza", "name": "Central Plaza", "polygon": [[-80,-60],[80,-60],[80,60],[-80,60]],
      "type": "public", "curfewRestricted": false, "music": "radio_neerukonda" }
  ],
  "roads": [
    { "id": "ring_road", "width": 9, "lanes": 2, "points": [[-420,0],[-200,0],[0,0],[200,0],[420,0]],
      "sidewalks": true, "speedLimit": 30, "kind": "vehicle" }
  ],
  "paths": [
    { "id": "plaza_walk", "width": 3, "points": [[0,0],[40,0],[90,0]], "kind": "foot" }
  ],
  "buildings": [
    { "id": "xlab_audi", "name": "X-Lab Auditorium", "footprint": [[-40,180],[-10,180],[-10,215],[-40,215]],
      "floors": 3, "height": 14, "style": "hall", "entrance": [-25,215], "interior": null }
  ],
  "props": [
    { "type": "palm", "at": [10, 20], "seed": 7 },
    { "type": "street_light", "at": [12, 8], "seed": 2 }
  ],
  "pois": [
    { "id": "food_court", "kind": "shop", "zone": "food_court", "at": [120, 60], "actions": ["heal", "buy", "hide"] },
    { "id": "xerox_anna", "kind": "mission_giver", "at": [110, 90], "npc": "xerox_anna" },
    { "id": "hostel_bed", "kind": "save", "at": [180, -240] }
  ],
  "spawns": {
    "player_start": [170, -230, 0],
    "vehicles": [ { "type": "scooter", "at": [150, -200, 1.57] } ],
    "guards": [ { "at": [-100, 30, 0], "route": "admin_patrol" } ]
  },
  "nav": { "cell": 2, "blockedBy": ["buildings"] }
}
```

**Building styles:** `academic` (long glass blocks with sun-shades), `hostel`
(tall towers, balconies), `plaza_roof` (the big elliptical canopy), `hall`
(X-Lab), `food` (low, open, signboards), `admin`, `library` (round or wide).
The build tool turns each footprint into geometry and collision boxes.

**Map build pipeline:**
1. `tools/validate-layout.ts` — checks polygons are closed and simple, ids unique,
   roads connected, POIs inside zones.
2. `tools/build-map.ts` — computes collision OBBs, nav grid, road graph, chunk
   index, sidewalk paths. Writes the result for the runtime.
3. Game loads the built file at boot. No runtime parsing cost.

### 7.6 Rendering plan

- **Art style:** flat-shaded, sunlit, saturated Vice City palette. Not photoreal.
  Afternoon gold → sunset pink → neon night.
- **Ground:** one large plane with a painted road/sidewalk texture drawn on a
  canvas (from layout data), plus grass colour zones and the hill mesh.
- **Buildings:** generated from footprints. Floor bands, window grid texture,
  roof caps, signs with building names, entrance canopy. Iconic shapes are
  hand-tuned: the Central Plaza elliptical roof (curved canopy on columns),
  Ganga tower (26 floors), Vedavathi (15 floors), X-Lab dome/arch.
- **Chunks:** each 64 m chunk owns its building meshes (merged geometry),
  instanced props, and markers. Build/load within ~250 m of the player, free
  beyond 400 m. Keep the last 2 s of work in a frame budget (1 chunk per frame).
- **Instancing:** palms, bushes, lamps, benches, bins, desks, parked cycles all use
  `InstancedMesh`, one draw call per prop type per chunk.
- **Sky:** gradient dome + sun disc + flat clouds. Stars at night. Optional bloom
  at Medium/High.
- **Lights:** hemisphere + directional sun with a small shadow map that follows
  the player only (High). Night adds emissive windows and lamp glow sprites, not
  real point lights.
- **Vehicles and peds:** simple low-poly meshes built in code. Vehicles have 3–5
  wheel/body meshes and a lean. Peds are simple two-tone figures with walk-cycle
  bobbing (reuse SUNFALL's procedural character ideas).
- **Effects:** skid mark ribbons, dust puffs, water-splash bursts, rain lines,
  hit flash, mission marker beams.
- **Budget:** 60 fps on a mid laptop (integrated GPU). Max 600 draw calls, 150k
  triangles visible. One quality tier drops to 300 calls / 60k triangles.

### 7.7 Physics and collision

- **Ground:** flat at y = 0 inside campus; the hill is a height function with a
  walkable slope. Lake is a blocked region (boat only).
- **Buildings and walls:** axis-aligned or oriented boxes from footprints.
  Broadphase = 64 m grid hash. Narrowphase = capsule vs box (player) and
  circle vs box (vehicles, NPCs).
- **On foot:** move-and-slide. Step up curbs (0.25 m). Swept test for melee hits.
- **Vehicles:** arcade raycast-suspension model.
  - Each wheel: spring + damper along its normal, grip circle on the ground.
  - Lateral grip: slip-based friction. Low grip when braking hard or on grass.
  - Engine force curve, brake, handbrake, reverse. Bikes lean with steering.
  - Collisions: momentum transfer with walls and other vehicles, with a little
    bounce and damage.
  - Tuned for fun, not realism. A scooter should slide and whip around corners.
- **No rigid-body engine.** If we later need ragdolls or debris, consider Rapier —
  but only after the game is fun without it.

### 7.8 AI navigation

- **Road graph:** nodes at junctions and lane points, edges with lane offsets.
  Traffic uses it for lane following and turning.
- **Nav grid:** 2 m grid from the layout. Cells blocked by buildings are walls.
  A* with a small cost field for sidewalks and roads. Used by guards on foot,
  mission chasers, and to bring a vehicle close to a target.
- **Steering:** seek, arrive, separation, obstruction avoidance; recovery if stuck
  (reverse out after 1.5 s).
- **Every AI is pure data** (position, state, path, timer) so it runs in the sim.

### 7.9 Audio architecture

- Single `AudioEngine` with buses: master, music, radio, SFX, engine, ambience.
- Radio: 4 stations, each a small sequencer (patterns, drums, bass, lead, pads).
  Two songs per station minimum. DJ lines are short synthesized chord stings
  with text subtitles (no voice recordings needed).
- Vehicle engine: 2 oscillators + filtered noise, frequency maps to RPM.
- Positional SFX: distance attenuation and stereo pan from camera.
- Mute/pause ducking, like SUNFALL.

### 7.10 Dev tools (build these early; they save weeks)

- **Debug overlay** (`F3`): fps, draw calls, position, zone, sim tick, AI counts.
- **Free camera** (`F4`): fly anywhere to check the map.
- **Map editor mode** (`F5` in dev build): top-down view of the layout, drag
  buildings and POIs, export to `campus.layout.json`. Even a basic version
  beats editing JSON by hand.
- **Time slider** and **warp to district** commands.
- **Mission jump** console: start any mission, skip steps, force fail.
- **Teleport + spawn vehicle** hotkeys.

### 7.11 Performance targets

| Target | Value |
| --- | --- |
| Resolution | 1080p, 60 fps on a 2020 mid laptop with integrated GPU |
| Sim cost | under 3 ms per frame |
| Draw calls | under 600 |
| Memory | under 500 MB |
| Load time | first playable under 3 s on a fast connection |
| Save size | under 20 KB |

---

## 8. Content pipeline for the real SRM AP campus

**Step 1 — Collect (you do this; about one afternoon).**
- Student handbook campus map image (on srmap.edu.in).
- Satellite screenshot from Google Maps with a scale bar.
- GPS walk of the main roads and paths (phone app → GPX).
- Photo walk: 60–100 photos of every key landmark from several sides.
- Floor counts for each big building (Ganga 26, Vedavathi 15, the rest by eye).
- List of "must be recognisable" landmarks (at least: Central Plaza roof,
  X-Lab, the academic blocks, Gate 3, Food Court, the tower hostels, the lake
  and Neerukonda Hill).

**Step 2 — Trace the layout (I do this with you).**
- Draw roads, footprints and zones in a 2D tool over the satellite image:
  metres from a corner, or as a simple scaled sketch.
- Convert the sketch to `campus.layout.json`. You review it.

**Step 3 — Fidelity levels.**
- **L1 Blockout:** correct positions, sizes, floors. Boxes only. This is
  playable and enough to test driving and missions.
- **L2 Recognisable:** facade styles, signs, entrance canopies, trees, lamps,
  road markings. The map now *feels* like SRMAP.
- **L3 Hero details:** the plaza canopy structure, the amphitheater, the hill
  silhouette, hostels with balconies, the food court signs.

**Step 4 — Photo references are for the look only.**
Do not put Google satellite or Street View images into the game. Use them as
reference to trace geometry. Photos you took yourself are fine as reference.

---

## 9. Roadmap and milestones

Assumes about 10–12 hours per week, solo. Total: about 20–22 weeks for a v1.0.
Each milestone has a clear "done" test. Do not move on until it passes.

### Phase 0 — Setup and data (Week 1)
- Create the project: Vite + TypeScript + Three.js + Vitest, folder skeleton.
- Collect campus data (section 8, step 1).
- Write the layout schema v1 and a tiny test map (Central Plaza only).
- Build the tools: validate, build, debug overlay.
- **Done:** `npm run dev` shows an empty ground plane, works overlay, and a valid test layout.

### Phase 1 — Vertical slice: on foot at Central Plaza (Weeks 2–4)
- Headless sim: fixed step, rng, world state, player controller (walk/run/jump).
- Collision: capsule vs boxes, move-and-slide, curb step.
- Renderer: sky, ground, Central Plaza blockout (roof canopy + amphitheater + 2 blocks).
- Third-person camera with wall collision. One idle/walk character model.
- HUD stub: attendance bar + round minimap. Pause screen.
- **Done:** walk around a recognisable Central Plaza at 60 fps. Unit tests for
  player movement and collision pass. Sim runs in Node with no DOM.

### Phase 2 — Driving (Weeks 5–7)
- Scooter first, then cycle, auto/e-rickshaw, security jeep, college bus.
- Arcade vehicle model, enter/exit, vehicle health, camera, engine sound, horn.
- Campus road + sidewalk pass 1 from your traced layout. L1 blockout of the
  whole campus (all buildings as boxes at right places, at least roughly).
- Parked vehicles, vehicle spawns, respawn if flipped.
- **Done:** drive a scooter from Gate 3 to Central Plaza, hit a wall, flip, reset,
  and the handling is fun enough to repeat.

### Phase 3 — Living campus (Weeks 8–10)
- Peds on sidewalks with schedules and simple reactions.
- Traffic on the road graph; junction turns; stop for player.
- Security patrols, Discipline Stars 1–3, line-of-sight evade, Detained screen.
- Economy, shops, healing at the food court, hostel bed save, save/load.
- Day/night cycle, curfew behaviour, neon at night. Outfits (2 at first).
- **Done:** break a rule at Central Plaza, get a 1–2 star chase, hide in the
  food court, lose the stars, eat to heal, sleep to save, reload and continue.

### Phase 4 — Mission engine and Act 1 (Weeks 11–13)
- Mission runtime: all step types used in Act 1, checkpoints, fail/retry, rewards,
  cutscene camera, subtitle dialog, phone UI and calls.
- Xerox Anna, Food Court Aunty, one crew contact, dialog lines.
- Act 1 missions 1–4, plus canteen delivery side job.
- **Done:** play Act 1 from the start to mission 4 with no dev shortcuts.
  One tester who is not you finishes it without help.

### Phase 5 — Full map and Act 2 (Weeks 14–16)
- Build every landmark to L2, then L3 on hero buildings. Props, signage, lake,
  hill, path network, interiors (hostel room, canteen, Xerox shop).
- Act 2 missions 5–9. Side content: cycle race, auto fares, 20 collectibles,
  4 radio stations with 2 songs each. More vehicles: bike, delivery van, tractor.
- 4–5 star escalations, outfit disguises.
- **Done:** 10 missions playable back to back. The map looks like SRMAP to
  someone who studies there.

### Phase 6 — Act 3 and side content (Weeks 17–19)
- Act 3 missions 10–12, Warden boss, final chase at Central Plaza.
- Exam Week Rage, security patrol, stunt jumps, Startup Bro chain, remaining
  collectibles, secret vehicle, credits sequence.
- **Done:** reach the credits naturally. Side jobs are optional and fun.

### Phase 7 — Polish and release (Weeks 20–22)
- Art and lighting pass, final radio tracks and DJ lines, SFX mix.
- Balance pass on money, damage, wanted heat, mission timings.
- Performance pass to hit the budget in 7.11.
- Settings: volumes, quality, reduced motion, subtitles, key remap.
- Playtests: 5+ friends, watch them play, note every confusion and bug.
- Deploy a free static build (itch.io or GitHub Pages). Record a 60 s gameplay clip.
  Add a parody notice and credits on the title screen.
- **Done:** public link works on a fresh laptop. No known crash in 30 minutes of play.

**Rule for each phase:** ship a playable build at the end. Keep the last good
build. Never spend more than 3 days on a bug with no visible progress.

---

## 10. Testing and quality

- **Pure sim tests (Vitest):** player controller (speeds, jump, curb step),
  vehicle model (accel, top speed, brake, reverse, slip), collision (slide, corner
  snag, sweep), pathfinding on a small grid, wanted heat and evade timers,
  mission step machine (pass, fail, checkpoint, retry), economy and shop buys,
  save round-trip and corrupt-save fallback, day/night clock.
- **Soak test:** a scripted bot drives and walks for 10 real minutes of sim time
  (600 game minutes). No NaN, no tunnel through a wall, no stuck AI.
- **Determinism test:** same seed + scripted inputs = same snapshot hash.
- **Manual checklist per phase:** listed in the "Done" line of each milestone.
- **Playtests:** watch a friend play for 10 minutes. Note where they get stuck,
  confused, or bored. That is your next week's work.

---

## 11. Risks and how to handle them

| Risk | Chance | Fix |
| --- | --- | --- |
| Scope grows too big (this is the #1 risk) | High | The "out of scope" list in section 3 is a promise. Cut Act 2 side jobs before cutting the main story. Every phase ends with a playable build |
| Vehicle handling feels bad | Medium | Spend real time only in Phase 2. Tune with numbers from tests. Copy known arcade formulas, not realism |
| Mission scripting takes too long | Medium | Build the declarative step machine once, then data only. No custom code per mission unless a step type is missing |
| Campus layout is not accurate enough | Medium | L1 blockout first, correct it with your own feedback. Nobody outside SRMAP will notice 10 m; everyone inside will notice a wrong road |
| Art takes too long | High | Procedural box + style generator, instancing, signature shapes only for 5 hero buildings. Flat-shaded style hides simple geometry |
| Performance drops in a big city map | Low | Map is small. Chunking + instancing + LOD. Measure every phase |
| Legal or parody complaints | Low | Follow section 12 strictly. Invented names, no real logos, parody notice on the title screen, easy rename of any sign |
| University asks to take it down | Low | Keep every name and logo fictional; make it easy to rename the title and signs; don't publish photos of real staff |
| Burnout | Medium | Finish one phase, then take a break. Keep the game fun for yourself first |

---

## 12. Parody and content rules (strict)

1. **No real staff, students, guards or public figures.** Characters are roles and
   invented names only. No photos or likenesses.
2. **No real brands.** Use the parody shop names. All are explained as jokes,
   not sponsors.
3. **No gore, no guns, no death.** Items are comic. "Expelled" and "Detained"
   are the fail states. Targets "sit down" and give up.
4. **A parody notice on the title screen** and on the credits page, like
   fightkaro.com does: "A student-made parody fan game. Not connected to or
   endorsed by SRM University. All characters and brands are fictional."
5. **Real campus buildings are fine** (approved public landmarks), with real
   names only where they are harmless. If the university objects, rename signs
   in `campus.layout.json` with one edit.
6. **Safe for streaming:** clean language in story dialog (funny, not crude).

---

## 13. First tasks (start here)

- [ ] Create the project folder and tooling (Phase 0).
- [ ] Collect campus data: handbook map, satellite screenshot, GPS walk, photo walk.
- [ ] Agree the layout JSON schema (section 7.5) and build Central Plaza L1.
- [ ] Player on foot + camera + collision.
- [ ] Central Plaza blockout with the big roof.
- [ ] HUD stub + round minimap.
- [ ] First sim tests pass in Node.
- [ ] Decide the title and protagonist name.
- [ ] Then straight into Phase 2: the scooter.

## 14. Open decisions for you

- **Title:** NEERUKONDA VICE, Vice Kampus, or SRM: Sunset Semester?
- **Hero name:** Aarav "Bunny" Reddy, or another name?
- **Main controls:** keyboard + mouse? gamepad too?
- **Radio music:** keep fully procedural (free, safe, no downloads) or add short
  CC0 loops if procedural tracks sound thin?
- **Boat on the lake:** v1.0 or stretch?
- **First playtest group:** who are the 3–5 friends who will test each phase?

