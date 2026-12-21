// Headless game simulation: fixed-step, DOM-free, deterministic with a seed.
// The renderer, audio and UI only read this state and consume events.

import {
  AI,
  CRIME,
  GUARD,
  ITEMS,
  ITEM_ORDER,
  PLAYER,
  PRICES,
  WANTED,
  WORLD,
  type ItemDef,
  type ItemId,
  type VehicleType,
} from './config';
import { insideSolid, lineClear, resolveCircle, type WorldColliders } from './collision';
import {
  buildCampusColliders,
  campusLayout,
  isCurfewClock,
  poiById,
  zoneAt,
  type GuardRouteDef,
  type Layout,
  type PathDef,
  type PoiDef,
} from './layout';
import { NavGrid } from './nav';
import {
  LoopPath,
  createVehicle,
  nearestOnLoop,
  offsetLoop,
  pursue,
  stepVehicle,
  trafficControls,
  vehicleContactRadius,
  type VehicleControls,
  type VehicleState,
} from './vehicle';
import {
  MISSIONS,
  availableMissionFor,
  nextMission,
  stepTarget,
  type MissionDef,
} from './missions';
import { defaultInventory, defaultSave, type SaveData } from './save';
import {
  clamp,
  dist,
  forwardX,
  forwardZ,
  mulberry32,
  wrapAngle,
  type InputState,
  type Vec2,
} from './math';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PlayerState {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  yaw: number;
  onGround: boolean;
  stamina: number;
  attackCooldown: number;
  /** > 0 while the melee swing animation plays. */
  attackAnim: number;
  itemCooldown: number;
  hurtFlash: number;
}

export interface PedState {
  id: number;
  x: number;
  z: number;
  yaw: number;
  route: number;
  s: number;
  speed: number;
  side: number;
  shirt: number;
  pants: number;
  stun: number;
  flee: number;
  hitFlash: number;
}

export type GuardMode = 'patrol' | 'chase' | 'search' | 'return' | 'stunned' | 'down' | 'leave';

export interface GuardState {
  id: number;
  x: number;
  z: number;
  yaw: number;
  routeId: string | null;
  s: number;
  dir: 1 | -1;
  health: number;
  mode: GuardMode;
  /** Seconds left in the current stun/down state. */
  stun: number;
  attackCd: number;
  path: Vec2[];
  pathIdx: number;
  pathTimer: number;
  lastSeenX: number;
  lastSeenZ: number;
  unseenTimer: number;
  searchTimer: number;
  temp: boolean;
  hitFlash: number;
  moveX: number;
  moveZ: number;
}

export interface Projectile {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  kind: ItemId;
  life: number;
}

export interface Collectible {
  id: string;
  kind: 'maggi' | 'idcard';
  x: number;
  z: number;
}

export interface WantedState {
  heat: number;
  stars: number;
  hiddenTimer: number;
  detainTimer: number;
}

export interface MissionRuntime {
  def: MissionDef;
  stepIndex: number;
  stepTime: number;
}

export interface MissionInfo {
  id: string;
  title: string;
  label: string;
  stepIndex: number;
  stepCount: number;
  hasTarget: boolean;
  x: number;
  z: number;
  radius: number;
  timeLeft: number | null;
}

export type SfxName =
  | 'pickup'
  | 'hit'
  | 'splash'
  | 'throw'
  | 'eat'
  | 'buy'
  | 'save'
  | 'phone'
  | 'objective'
  | 'fanfare'
  | 'fail'
  | 'enter'
  | 'exit'
  | 'radio'
  | 'deny'
  | 'detained'
  | 'expelled'
  | 'wanted'
  | 'crash';

export type SimEvent =
  | { type: 'sfx'; name: SfxName; x?: number; z?: number }
  | { type: 'toast'; text: string; tone?: 'info' | 'good' | 'bad' }
  | { type: 'dialog'; speaker: string; text: string }
  | { type: 'missionStart'; mission: MissionDef }
  | { type: 'missionStep'; label: string }
  | { type: 'missionComplete'; mission: MissionDef; allDone: boolean }
  | { type: 'missionFailed'; mission: MissionDef; reason: string }
  | { type: 'missionAbandoned' }
  | { type: 'save' }
  | { type: 'wanted'; stars: number }
  | { type: 'detained' }
  | { type: 'expelled' }
  | { type: 'vehicleEnter'; vehicleId: number; vehicleType: VehicleType; name: string }
  | { type: 'vehicleExit' }
  | { type: 'vehicleWrecked'; vehicleId: number }
  | { type: 'radio'; station: number }
  | { type: 'zone'; name: string }
  | { type: 'actComplete' };

interface RouteData {
  points: Vec2[];
  cum: number[];
  total: number;
  closed: boolean;
}

function buildRoute(points: [number, number][] | Vec2[], closed: boolean): RouteData {
  const pts: Vec2[] = points.map((p) => ('x' in p ? { x: p.x, z: p.z } : { x: p[0], z: p[1] }));
  const cum = [0];
  let total = 0;
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    total += Math.hypot(b.x - a.x, b.z - a.z);
    cum.push(total);
  }
  return { points: pts, cum, total, closed };
}

/** Point, heading and side normal at arc distance s on a route (ping-pong when open). */
function routeAt(route: RouteData, s: number): { x: number; z: number; yaw: number; nx: number; nz: number } {
  const n = route.points.length;
  const cycle = route.closed ? route.total : route.total * 2;
  let d = ((s % cycle) + cycle) % cycle;
  let back = false;
  if (!route.closed && d > route.total) {
    d = cycle - d;
    back = true;
  }
  const segs = route.closed ? n : n - 1;
  let seg = segs - 1;
  for (let i = 0; i < segs; i++) {
    if (d <= route.cum[i + 1]) {
      seg = i;
      break;
    }
  }
  const a = route.points[seg];
  const b = route.points[(seg + 1) % n];
  const segLen = route.cum[seg + 1] - route.cum[seg];
  const t = segLen > 1e-6 ? clamp((d - route.cum[seg]) / segLen, 0, 1) : 0;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  return {
    x: a.x + dx * t,
    z: a.z + dz * t,
    yaw: back ? Math.atan2(-ux, -uz) : Math.atan2(ux, uz),
    // Right-hand side of the segment on the map.
    nx: -uz,
    nz: ux,
  };
}

export interface SimOptions {
  seed?: number;
  save?: SaveData | null;
  /** Extra guard chasers that ignore the star level (tests). */
  disableAmbient?: boolean;
}

const OUTFITS = ['hosteller', 'day_scholar', 'disguise'];
const HIDE_POIS = ['food_court', 'library', 'hostel_room'];

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

export class Simulation {
  readonly layout: Layout;
  readonly colliders: WorldColliders;
  readonly nav: NavGrid;
  private rng: () => number;

  timeSec = 0;
  clock = WORLD.startClock;
  player: PlayerState;
  vehicles: VehicleState[] = [];
  drivingId: number | null = null;
  peds: PedState[] = [];
  guards: GuardState[] = [];
  projectiles: Projectile[] = [];
  collectibles: Collectible[] = [];
  wanted: WantedState = { heat: 0, stars: 0, hiddenTimer: 0, detainTimer: 0 };

  money = 250;
  attendance = 100;
  armor = 0;
  inventory: Record<ItemId, number> = defaultInventory();
  selectedItem: ItemId = 'chappal';
  completedMissions: string[] = [];
  mission: MissionRuntime | null = null;
  failedMission: MissionDef | null = null;
  failedReason = '';
  collected = new Set<string>();
  outfit = 'hosteller';
  radio = 0;
  shopIndex = 0;
  zoneId = '';
  stats = { missionsDone: 0, collectibles: 0, detentions: 0, playTimeSec: 0 };
  /** Set by the game layer after a mission fail so the retry/abandon screen can act. */
  actComplete = false;

  private events: SimEvent[] = [];
  private nextId = 1;
  private loops = new Map<string, LoopPath>();
  private pedRoutes: RouteData[] = [];
  private guardRoutes = new Map<string, RouteData>();
  private pressedInteract = false;
  private restrictedCooldown = 0;
  private jeepRamCd = 0;
  private ambient = true;

  constructor(layout: Layout = campusLayout, opts: SimOptions = {}) {
    this.layout = layout;
    this.rng = mulberry32(opts.seed ?? 20261221);
    this.colliders = buildCampusColliders(layout);
    this.nav = new NavGrid(this.colliders, AI.navCell);
    this.ambient = opts.disableAmbient !== true;

    const start = layout.spawns.player_start;
    this.player = {
      x: start[0],
      z: start[1],
      y: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      yaw: start[2],
      onGround: true,
      stamina: 100,
      attackCooldown: 0,
      attackAnim: 0,
      itemCooldown: 0,
      hurtFlash: 0,
    };

    this.spawnWorld();
    this.zoneId = zoneAt(layout, this.player.x, this.player.z)?.id ?? '';
    if (opts.save) this.applySave(opts.save);
  }

  // -------------------------------------------------------------------------
  // World setup
  // -------------------------------------------------------------------------

  private spawnWorld(): void {
    const layout = this.layout;
    // Parked vehicles + traffic.
    for (const v of layout.spawns.vehicles) {
      const car = createVehicle(this.nextId++, v.type as VehicleType, v.at[0], v.at[1], v.yaw, 'parked');
      resolveCircle(car, car.spec.halfW + 0.1, this.colliders);
      this.vehicles.push(car);
    }
    if (this.ambient) {
      for (const loopDef of layout.trafficLoops) {
        const lane = new LoopPath(offsetLoop(loopDef.points, 2.2));
        this.loops.set(loopDef.id, lane);
        for (let i = 0; i < loopDef.count; i++) {
          const type = loopDef.types[i % loopDef.types.length] as VehicleType;
          const d = ((i + 0.35) / loopDef.count) * lane.total;
          const at = lane.at(d);
          const car = createVehicle(this.nextId++, type, at.x, at.z, at.yaw, 'traffic');
          car.loopId = loopDef.id;
          car.loopDist = d;
          this.vehicles.push(car);
        }
      }
    }

    // Pedestrian routes.
    const pathById = new Map<string, PathDef>(layout.paths.map((p) => [p.id, p]));
    let pedId = 1;
    for (const pr of layout.pedRoutes) {
      const path = pathById.get(pr.path);
      if (!path) continue;
      const route = buildRoute(path.points, pr.loop ?? path.closed ?? false);
      const routeIdx = this.pedRoutes.push(route) - 1;
      for (let i = 0; i < pr.count; i++) {
        const s = ((i + 0.5) / pr.count) * route.total + (this.rng() - 0.5) * 4;
        const at = routeAt(route, s);
        const side = (this.rng() * 2 - 1) * Math.min(1.1, path.width * 0.35);
        const shirtPalette = [0xe8573d, 0x2f9e6e, 0x3f7ad6, 0xf2c14e, 0xb05fd6, 0xf0e6d2, 0xff7a59, 0x39b6c9];
        this.peds.push({
          id: pedId++,
          x: at.x + at.nx * side,
          z: at.z + at.nz * side,
          yaw: at.yaw,
          route: routeIdx,
          s,
          speed: 1.15 + this.rng() * 0.55,
          side,
          shirt: shirtPalette[Math.floor(this.rng() * shirtPalette.length)],
          pants: 0x2b3350,
          stun: 0,
          flee: 0,
          hitFlash: 0,
        });
      }
    }

    // Security patrols.
    let guardId = 1;
    for (const gr of layout.guardRoutes as GuardRouteDef[]) {
      this.guardRoutes.set(gr.id, buildRoute(gr.points, gr.closed));
      const route = this.guardRoutes.get(gr.id)!;
      for (let i = 0; i < gr.count; i++) {
        const s = (i / gr.count) * route.total;
        const at = routeAt(route, s);
        this.guards.push(this.makeGuard(guardId++, at.x, at.z, at.yaw, gr.id, s, i % 2 === 0 ? 1 : -1, false));
      }
    }

    // Collectibles: 50 Maggi packets and 25 lost ID cards, seeded.
    this.generateCollectibles();
  }

  private makeGuard(id: number, x: number, z: number, yaw: number, routeId: string | null, s: number, dir: 1 | -1, temp: boolean): GuardState {
    return {
      id,
      x,
      z,
      yaw,
      routeId,
      s,
      dir,
      health: GUARD.health,
      mode: temp ? 'chase' : 'patrol',
      stun: 0,
      attackCd: 0,
      path: [],
      pathIdx: 0,
      pathTimer: 0,
      lastSeenX: x,
      lastSeenZ: z,
      unseenTimer: 0,
      searchTimer: 0,
      temp,
      hitFlash: 0,
      moveX: 0,
      moveZ: 0,
    };
  }

  private generateCollectibles(): void {
    const [minX, minZ, maxX, maxZ] = this.layout.bounds;
    const maggiCount = 50;
    const idCount = 25;
    const rand = mulberry32(4242);
    const tryPlace = (id: string, kind: 'maggi' | 'idcard'): boolean => {
      for (let attempt = 0; attempt < 80; attempt++) {
        const x = minX + 40 + rand() * (maxX - minX - 80);
        const z = minZ + 40 + rand() * (maxZ - minZ - 80);
        if (insideSolid(this.colliders, x, z, 2.2)) continue;
        if (this.collectibles.some((c) => dist(c.x, c.z, x, z) < 9)) continue;
        this.collectibles.push({ id, kind, x, z });
        return true;
      }
      return false;
    };
    for (let i = 0; i < maggiCount; i++) tryPlace(`maggi_${i}`, 'maggi');
    for (let i = 0; i < idCount; i++) tryPlace(`id_${i}`, 'idcard');
  }

  // -------------------------------------------------------------------------
  // Events / helpers
  // -------------------------------------------------------------------------

  private emit(e: SimEvent): void {
    this.events.push(e);
  }

  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  get currentVehicle(): VehicleState | null {
    if (this.drivingId == null) return null;
    return this.vehicles.find((v) => v.id === this.drivingId) ?? null;
  }

  get isDriving(): boolean {
    return this.drivingId != null;
  }

  currentItem(): ItemDef {
    return ITEMS[this.selectedItem];
  }

  /** True while the player is inside a hide zone (food court, library, hostel room). */
  inHideZone(): boolean {
    if (this.drivingId != null) return false;
    for (const id of HIDE_POIS) {
      const poi = poiById(this.layout, id);
      if (poi && dist(this.player.x, this.player.z, poi.at[0], poi.at[1]) < poi.radius + 1.8) return true;
    }
    return false;
  }

  /** Nearest guard or keep-out check used by tests and AI. */
  guardsSee(x: number, z: number, range: number): boolean {
    for (const g of this.guards) {
      if (g.mode === 'down' || g.mode === 'stunned' || g.mode === 'leave') continue;
      if (dist(g.x, g.z, x, z) > range) continue;
      if (lineClear(this.colliders, g.x, g.z, x, z)) return true;
    }
    return false;
  }

  /** The nearest interactable POI to the player, if inside its radius (+ a small reach). */
  nearbyPoi(): PoiDef | null {
    let best: PoiDef | null = null;
    let bestD = Infinity;
    for (const poi of this.layout.pois) {
      if (poi.kind === 'landmark') continue;
      const d = dist(this.player.x, this.player.z, poi.at[0], poi.at[1]);
      if (d < poi.radius + 0.7 && d < bestD) {
        best = poi;
        bestD = d;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Main step
  // -------------------------------------------------------------------------

  step(dt: number, input: InputState): void {
    if (dt <= 0) return;
    this.timeSec += dt;
    this.stats.playTimeSec += dt;
    this.clock = (this.clock + dt * (1440 / WORLD.dayLengthSec)) % 1440;
    this.pressedInteract = input.interact;

    // Inventory selection.
    if (input.selectItem != null && ITEM_ORDER[input.selectItem]) {
      this.selectedItem = ITEM_ORDER[input.selectItem];
    } else if (input.itemNext || input.itemPrev) {
      const owned = ITEM_ORDER.filter((id) => this.inventory[id] > 0);
      if (owned.length > 0) {
        const cur = owned.indexOf(this.selectedItem);
        const step = input.itemNext ? 1 : -1;
        this.selectedItem = owned[(cur + step + owned.length) % owned.length] ?? owned[0];
      }
    }
    if (input.radioNext) {
      this.radio = (this.radio + 1) % 4;
      this.emit({ type: 'radio', station: this.radio });
      this.emit({ type: 'sfx', name: 'radio' });
    }

    // Timers.
    const p = this.player;
    p.attackCooldown = Math.max(0, p.attackCooldown - dt);
    p.itemCooldown = Math.max(0, p.itemCooldown - dt);
    p.attackAnim = Math.max(0, p.attackAnim - dt);
    p.hurtFlash = Math.max(0, p.hurtFlash - dt);
    this.restrictedCooldown = Math.max(0, this.restrictedCooldown - dt);

    if (this.drivingId != null) this.updateDriving(dt, input);
    else this.updateOnFoot(dt, input);

    this.updateTraffic(dt);
    this.updateGuardVehicles(dt);
    this.updateVehicleContacts();
    this.updatePeds(dt);
    this.updateGuards(dt);
    this.updateWanted(dt);
    this.updateProjectiles(dt);
    this.updateCollectibles();
    this.updateMission(dt);

    // Zone change banner.
    const zone = zoneAt(this.layout, p.x, p.z);
    if (zone && zone.id !== this.zoneId) {
      this.zoneId = zone.id;
      this.emit({ type: 'zone', name: zone.name });
    }
  }

  // -------------------------------------------------------------------------
  // On foot
  // -------------------------------------------------------------------------

  private updateOnFoot(dt: number, input: InputState): void {
    const p = this.player;

    // Camera-relative desired direction.
    const fx = input.lookX;
    const fz = input.lookZ;
    let mx = fx * input.fwd + -fz * input.strafe;
    let mz = fz * input.fwd + fx * input.strafe;
    const len = Math.hypot(mx, mz);
    if (len > 1e-4) {
      mx /= len;
      mz /= len;
    }
    const moving = len > 0.05;
    const sprinting = moving && input.sprint && p.stamina > 0.5;
    const speed = sprinting ? PLAYER.sprintSpeed : PLAYER.runSpeed;
    if (sprinting) p.stamina = Math.max(0, p.stamina - PLAYER.sprintDrain * dt);
    else p.stamina = Math.min(100, p.stamina + PLAYER.staminaRegen * dt);

    const targetVx = moving ? mx * speed : 0;
    const targetVz = moving ? mz * speed : 0;
    const accel = p.onGround ? 13 : 3.5;
    p.vx += (targetVx - p.vx) * Math.min(1, accel * dt);
    p.vz += (targetVz - p.vz) * Math.min(1, accel * dt);

    if (moving) {
      const targetYaw = Math.atan2(mx, mz);
      p.yaw = wrapAngle(p.yaw + wrapAngle(targetYaw - p.yaw) * Math.min(1, dt * 12));
    }

    if (input.jump && p.onGround) {
      p.vy = PLAYER.jumpVel;
      p.onGround = false;
    }
    p.y += p.vy * dt;
    if (!p.onGround) p.vy -= PLAYER.gravity * dt;
    if (p.y <= 0) {
      p.y = 0;
      p.vy = 0;
      p.onGround = true;
    }

    p.x += p.vx * dt;
    p.z += p.vz * dt;
    resolveCircle(p, PLAYER.radius, this.colliders);

    if (input.attack && p.attackCooldown <= 0) this.doAttack();
    if (input.interact) this.tryInteract();
  }

  private doAttack(): void {
    const p = this.player;
    const item = this.currentItem();
    if (item.kind === 'melee') {
      p.attackCooldown = item.cooldown;
      p.attackAnim = 0.28;
      const fx = forwardX(p.yaw);
      const fz = forwardZ(p.yaw);
      type Target = { kind: 'guard' | 'ped'; g?: GuardState; ped?: PedState; d: number };
      let best: Target | null = null;
      for (const g of this.guards) {
        if (g.mode === 'down' || g.mode === 'leave') continue;
        const d = dist(p.x, p.z, g.x, g.z);
        if (d > item.range + 0.6) continue;
        const dot = ((g.x - p.x) * fx + (g.z - p.z) * fz) / Math.max(d, 0.01);
        if (dot < 0.1 && d > 1.2) continue;
        if (!best || d < best.d) best = { kind: 'guard', g, d };
      }
      for (const ped of this.peds) {
        const d = dist(p.x, p.z, ped.x, ped.z);
        if (d > item.range) continue;
        const dot = ((ped.x - p.x) * fx + (ped.z - p.z) * fz) / Math.max(d, 0.01);
        if (dot < 0.1 && d > 1.2) continue;
        if (!best || d < best.d) best = { kind: 'ped', ped, d };
      }
      if (!best) {
        this.emit({ type: 'sfx', name: 'throw' });
        return;
      }
      this.emit({ type: 'sfx', name: 'hit', x: best.g?.x ?? best.ped?.x, z: best.g?.z ?? best.ped?.z });
      if (best.kind === 'guard' && best.g) {
        const g = best.g;
        this.hurtGuard(g, item.damage, item.stun);
      } else if (best.ped) {
        const ped = best.ped;
        ped.stun = Math.max(ped.stun, 3.2 + item.stun);
        ped.flee = 0;
        ped.hitFlash = 0.25;
        this.addHeat(CRIME.fight);
      }
      return;
    }

    // Thrown item.
    const count = this.inventory[item.id];
    if (!item.infinite && count <= 0) {
      this.emit({ type: 'toast', text: `No ${item.name} left. Buy more at the Stationery Shop.`, tone: 'info' });
      this.emit({ type: 'sfx', name: 'deny' });
      return;
    }
    p.attackCooldown = item.cooldown;
    p.attackAnim = 0.22;
    if (!item.infinite) this.inventory[item.id] = count - 1;
    const fx = forwardX(p.yaw);
    const fz = forwardZ(p.yaw);
    this.projectiles.push({
      id: this.nextId++,
      x: p.x + fx * 0.8,
      z: p.z + fz * 0.8,
      vx: fx * item.speed + p.vx * 0.3,
      vz: fz * item.speed + p.vz * 0.3,
      kind: item.id,
      life: item.range / item.speed,
    });
    this.emit({ type: 'sfx', name: item.id === 'water_balloon' ? 'splash' : 'throw', x: p.x, z: p.z });
  }

  private hurtGuard(g: GuardState, damage: number, stun: number): void {
    g.health -= damage;
    g.hitFlash = 0.25;
    this.addHeat(CRIME.hitGuard);
    if (g.health <= 0) {
      g.health = GUARD.health;
      g.mode = 'down';
      g.stun = 12;
      g.path = [];
      this.emit({ type: 'toast', text: 'Security Anna is taking a short break.', tone: 'info' });
    } else {
      g.stun = Math.max(g.stun, stun);
      if (g.stun > 0) g.mode = 'stunned';
    }
    // Any guard nearby hears the scuffle.
    for (const other of this.guards) {
      if (other !== g && other.mode === 'patrol' && dist(other.x, other.z, g.x, g.z) < GUARD.hearRange * 2 && this.wanted.stars > 0) {
        other.lastSeenX = this.player.x;
        other.lastSeenZ = this.player.z;
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const item = ITEMS[pr.kind];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      let done = pr.life <= 0;
      if (!done && insideSolid(this.colliders, pr.x, pr.z, 0.1)) {
        done = true;
        this.emit({ type: 'sfx', name: 'splash', x: pr.x, z: pr.z });
      }
      if (!done) {
        for (const g of this.guards) {
          if (g.mode === 'down' || g.mode === 'leave') continue;
          if (dist(pr.x, pr.z, g.x, g.z) < 1.0) {
            this.hurtGuard(g, item.damage, item.stun);
            this.emit({ type: 'sfx', name: pr.kind === 'water_balloon' ? 'splash' : 'hit', x: pr.x, z: pr.z });
            done = true;
            break;
          }
        }
      }
      if (!done) {
        for (const ped of this.peds) {
          if (dist(pr.x, pr.z, ped.x, ped.z) < 0.9) {
            ped.stun = Math.max(ped.stun, 2.5 + item.stun);
            ped.flee = 0;
            ped.hitFlash = 0.25;
            this.addHeat(CRIME.fight);
            this.emit({ type: 'sfx', name: pr.kind === 'water_balloon' ? 'splash' : 'hit', x: pr.x, z: pr.z });
            done = true;
            break;
          }
        }
      }
      if (done) this.projectiles.splice(i, 1);
    }
  }

  // -------------------------------------------------------------------------
  // Interaction
  // -------------------------------------------------------------------------

  private tryInteract(): void {
    const p = this.player;
    if (this.drivingId != null) {
      this.exitVehicle();
      return;
    }
    // 1. Vehicles.
    let bestVeh: VehicleState | null = null;
    let bestD = PLAYER.vehicleEnterRange;
    for (const v of this.vehicles) {
      if (v.wrecked) continue;
      const d = dist(p.x, p.z, v.x, v.z) - v.spec.halfL * 0.4;
      if (d < bestD) {
        bestD = d;
        bestVeh = v;
      }
    }
    if (bestVeh) {
      this.enterVehicle(bestVeh);
      return;
    }
    // 2. POIs. A mission step that needs this POI consumes the press.
    const poi = this.nearbyPoi();
    if (!poi) return;
    const step = this.mission?.def.steps[this.mission.stepIndex];
    if (step && (step.type === 'talk' || step.type === 'collect') && step.poi === poi.id) return;
    this.doPoiAction(poi);
  }

  private enterVehicle(v: VehicleState): void {
    const wasOwned = v.ai === 'traffic' || v.ai === 'guard';
    v.ai = 'none';
    v.siren = false;
    this.drivingId = v.id;
    const p = this.player;
    p.x = v.x;
    p.z = v.z;
    p.y = 0;
    p.vx = 0;
    p.vz = 0;
    p.vy = 0;
    this.emit({ type: 'vehicleEnter', vehicleId: v.id, vehicleType: v.type, name: v.spec.name });
    this.emit({ type: 'sfx', name: 'enter' });
    if (v.type === 'jeep') {
      this.emit({ type: 'toast', text: 'You took a security jeep. Bold.', tone: 'info' });
    }
    if (wasOwned && this.guardsSee(p.x, p.z, WANTED.sightRange)) {
      this.addHeat(CRIME.stealVehicle);
    }
  }

  private exitVehicle(): void {
    const v = this.currentVehicle;
    if (!v) {
      this.drivingId = null;
      return;
    }
    const fx = forwardX(v.yaw);
    const fz = forwardZ(v.yaw);
    const p = this.player;
    // Step out to the left side of the vehicle.
    p.x = v.x + fz * -(v.spec.halfW + 0.9);
    p.z = v.z + -fx * -(v.spec.halfW + 0.9);
    p.vx = 0;
    p.vz = 0;
    p.y = 0;
    p.yaw = v.yaw;
    resolveCircle(p, PLAYER.radius, this.colliders);
    if (dist(p.x, p.z, v.x, v.z) > v.spec.halfL + 2.5) {
      // Pushed far from the car (rare): just stand next to it.
      p.x = v.x + fz * (v.spec.halfW + 1.2);
      p.z = v.z + -fx * (v.spec.halfW + 1.2);
      resolveCircle(p, PLAYER.radius, this.colliders);
    }
    this.drivingId = null;
    this.emit({ type: 'vehicleExit' });
    this.emit({ type: 'sfx', name: 'exit' });
  }

  private doPoiAction(poi: PoiDef): void {
    switch (poi.kind) {
      case 'mission': {
        const giver = poi.npc ?? poi.id;
        const def = availableMissionFor(giver, this.completedMissions);
        if (def) {
          this.startMission(def);
        } else {
          const next = nextMission(this.completedMissions);
          const text = next ? 'Finish your current job first. Then come back.' : 'You cleared everything I had. Enjoy the sunset.';
          this.emit({ type: 'dialog', speaker: poi.name, text });
        }
        break;
      }
      case 'save': {
        this.clock = 6 * 60;
        this.attendance = 100;
        this.emit({ type: 'toast', text: 'You slept well. Attendance full. Game saved.', tone: 'good' });
        this.emit({ type: 'save' });
        this.emit({ type: 'sfx', name: 'save' });
        break;
      }
      case 'food': {
        if (this.attendance >= 100) {
          this.emit({ type: 'toast', text: 'You are full, topper. Come back when you are hungry.', tone: 'info' });
          break;
        }
        if (this.money < PRICES.maggi) {
          this.emit({ type: 'toast', text: 'Not enough pocket money for Maggi.', tone: 'bad' });
          this.emit({ type: 'sfx', name: 'deny' });
          break;
        }
        this.money -= PRICES.maggi;
        this.attendance = Math.min(100, this.attendance + 40);
        this.emit({ type: 'toast', text: `Hot Maggi — ₹${PRICES.maggi}. Attendance +40%.`, tone: 'good' });
        this.emit({ type: 'sfx', name: 'eat' });
        break;
      }
      case 'shop_stationery': {
        const offers: { item: ItemId; count: number; price: number; label: string }[] = [
          { item: 'water_balloon', count: 5, price: PRICES.balloons, label: 'Water Balloons ×5' },
          { item: 'chalk', count: 5, price: PRICES.chalk, label: 'Chalk ×5' },
          { item: 'laser', count: 5, price: PRICES.laser, label: 'Laser Pointer batteries ×5' },
          { item: 'ketchup', count: 5, price: PRICES.ketchup, label: 'Ketchup Sachets ×5' },
        ];
        const offer = offers[this.shopIndex % offers.length];
        if (this.money < offer.price) {
          this.emit({ type: 'toast', text: `${offer.label} costs ₹${offer.price}. You are short.`, tone: 'bad' });
          this.emit({ type: 'sfx', name: 'deny' });
          break;
        }
        this.money -= offer.price;
        this.inventory[offer.item] += offer.count;
        this.shopIndex++;
        this.emit({ type: 'toast', text: `Bought ${offer.label} for ₹${offer.price}.`, tone: 'good' });
        this.emit({ type: 'sfx', name: 'buy' });
        break;
      }
      case 'pharmacy': {
        if (this.attendance >= 100) {
          this.emit({ type: 'toast', text: 'You feel fine. Save your money.', tone: 'info' });
          break;
        }
        if (this.money < PRICES.pharmacy) {
          this.emit({ type: 'toast', text: 'Not enough money for medicine.', tone: 'bad' });
          this.emit({ type: 'sfx', name: 'deny' });
          break;
        }
        this.money -= PRICES.pharmacy;
        this.attendance = Math.min(100, this.attendance + 25);
        this.emit({ type: 'toast', text: `Took a tonic — ₹${PRICES.pharmacy}. Attendance +25%.`, tone: 'good' });
        this.emit({ type: 'sfx', name: 'eat' });
        break;
      }
      case 'laundry': {
        if (this.money < PRICES.laundry) {
          this.emit({ type: 'toast', text: 'Laundry costs ₹80.', tone: 'bad' });
          this.emit({ type: 'sfx', name: 'deny' });
          break;
        }
        this.money -= PRICES.laundry;
        const seen = this.guardsSee(this.player.x, this.player.z, WANTED.sightRange);
        this.outfit = OUTFITS[(OUTFITS.indexOf(this.outfit) + 1) % OUTFITS.length];
        if (this.wanted.stars > 0 && !seen) {
          this.wanted.stars = Math.max(0, this.wanted.stars - 1);
          this.wanted.heat = Math.min(this.wanted.heat, WANTED.thresholds[this.wanted.stars] + 1);
          if (this.wanted.stars === 0) this.clearWanted();
          this.emit({ type: 'wanted', stars: this.wanted.stars });
          this.emit({ type: 'toast', text: `Fresh outfit (${this.outfit.replace('_', ' ')}). They lost you.`, tone: 'good' });
        } else {
          this.emit({ type: 'toast', text: `Fresh outfit: ${this.outfit.replace('_', ' ')}.`, tone: 'good' });
        }
        this.emit({ type: 'sfx', name: 'buy' });
        break;
      }
      case 'repair': {
        let target: VehicleState | null = null;
        let bestD = 18;
        for (const v of this.vehicles) {
          if (v.wrecked) continue;
          if (v.health >= v.spec.health) continue;
          const d = dist(v.x, v.z, poi.at[0], poi.at[1]);
          if (d < bestD) {
            bestD = d;
            target = v;
          }
        }
        if (!target) {
          this.emit({ type: 'toast', text: 'No damaged vehicle nearby. Park one here first.', tone: 'info' });
          break;
        }
        if (this.money < PRICES.repair) {
          this.emit({ type: 'toast', text: 'Repair costs ₹80.', tone: 'bad' });
          this.emit({ type: 'sfx', name: 'deny' });
          break;
        }
        this.money -= PRICES.repair;
        target.health = target.spec.health;
        this.emit({ type: 'toast', text: `${target.spec.name} repaired for ₹${PRICES.repair}.`, tone: 'good' });
        this.emit({ type: 'sfx', name: 'buy' });
        break;
      }
      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Driving
  // -------------------------------------------------------------------------

  private updateDriving(dt: number, input: InputState): void {
    const v = this.currentVehicle;
    if (!v) {
      this.drivingId = null;
      return;
    }
    if (v.wrecked) {
      this.wreckExit(v);
      return;
    }
    if (input.interact) {
      this.exitVehicle();
      return;
    }
    const p = this.player;
    const controls: VehicleControls = {
      throttle: input.throttle,
      steer: input.steer,
      brake: input.brake,
      handbrake: input.handbrake,
    };
    const dmg = stepVehicle(v, controls, dt, this.colliders);
    if (dmg > 8) this.emit({ type: 'sfx', name: 'crash', x: v.x, z: v.z });
    p.x = v.x;
    p.z = v.z;
    p.yaw = v.yaw;

    // Ramming pedestrians and guards.
    const speed = Math.abs(v.speed);
    if (speed > 2.2) {
      const cr = vehicleContactRadius(v);
      for (const ped of this.peds) {
        if (ped.stun > 0) continue;
        if (dist(ped.x, ped.z, v.x, v.z) < cr + 0.5) {
          ped.stun = 4.5;
          ped.flee = 0;
          ped.hitFlash = 0.25;
          v.vx *= 0.9;
          v.vz *= 0.9;
          this.emit({ type: 'sfx', name: 'hit', x: ped.x, z: ped.z });
          if (speed > 4) this.addHeat(CRIME.hitPedVehicle);
        }
      }
      for (const g of this.guards) {
        if (g.mode === 'down' || g.mode === 'stunned' || g.mode === 'leave') continue;
        if (dist(g.x, g.z, v.x, v.z) < cr + 0.6) {
          g.health -= 30 * Math.min(1, speed / 8);
          g.hitFlash = 0.25;
          g.mode = 'stunned';
          g.stun = 1.8;
          g.path = [];
          if (g.health <= 0) {
            g.health = GUARD.health;
            g.mode = 'down';
            g.stun = 12;
          }
          v.vx *= 0.85;
          v.vz *= 0.85;
          this.addHeat(CRIME.hitGuardVehicle);
          this.emit({ type: 'sfx', name: 'hit', x: g.x, z: g.z });
        }
      }
    }
    if (v.wrecked) this.wreckExit(v);
  }

  private wreckExit(v: VehicleState): void {
    const p = this.player;
    this.emit({ type: 'vehicleWrecked', vehicleId: v.id });
    this.emit({ type: 'sfx', name: 'crash', x: v.x, z: v.z });
    this.emit({ type: 'toast', text: `${v.spec.name} is done for. You jumped clear.`, tone: 'bad' });
    this.drivingId = null;
    p.x = v.x + forwardZ(v.yaw) * 2.2;
    p.z = v.z - forwardX(v.yaw) * 2.2;
    p.y = 0;
    p.vx = 0;
    p.vz = 0;
    resolveCircle(p, PLAYER.radius, this.colliders);
    this.emit({ type: 'vehicleExit' });
    this.damagePlayer(15);
  }

  private damagePlayer(amount: number): void {
    let left = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, left);
      this.armor -= absorbed;
      left -= absorbed;
    }
    if (left > 0) {
      this.attendance -= left;
      this.player.hurtFlash = 0.35;
      this.emit({ type: 'sfx', name: 'hit' });
    }
    if (this.attendance <= PLAYER.expelledAt) this.bust('expelled');
  }

  // -------------------------------------------------------------------------
  // Traffic, guard jeeps, vehicle-vs-vehicle contacts
  // -------------------------------------------------------------------------

  private updateTraffic(dt: number): void {
    const p = this.player;
    for (const v of this.vehicles) {
      if (v.ai !== 'traffic') continue;
      if (v.wrecked) {
        v.vx *= Math.exp(-4 * dt);
        v.vz *= Math.exp(-4 * dt);
        continue;
      }
      const loop = v.loopId ? this.loops.get(v.loopId) : undefined;
      if (!loop) continue;
      v.loopDist = nearestOnLoop(loop, v.x, v.z);
      const fx = forwardX(v.yaw);
      const fz = forwardZ(v.yaw);
      let blocked = false;
      const dxp = p.x - v.x;
      const dzp = p.z - v.z;
      const dPlayer = Math.hypot(dxp, dzp);
      if (dPlayer < 8.5 && (dxp * fx + dzp * fz) / Math.max(dPlayer, 0.01) > 0.55) blocked = true;
      if (!blocked) {
        for (const o of this.vehicles) {
          if (o === v) continue;
          const dx = o.x - v.x;
          const dz = o.z - v.z;
          const d = Math.hypot(dx, dz);
          if (d < 9 && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.6) {
            blocked = true;
            break;
          }
        }
      }
      if (blocked) v.wait = 0.7;
      else v.wait = Math.max(0, v.wait - dt);
      const ctrl = trafficControls(v, loop, blocked || v.wait > 0);
      stepVehicle(v, ctrl, dt, this.colliders);
      if (!blocked && Math.abs(v.speed) < 0.35) {
        v.stuck += dt;
        if (v.stuck > 4) {
          const at = loop.at(v.loopDist + 14);
          v.x = at.x;
          v.z = at.z;
          v.yaw = at.yaw;
          v.vx = 0;
          v.vz = 0;
          v.stuck = 0;
        }
      } else {
        v.stuck = 0;
      }
    }
  }

  private updateGuardVehicles(dt: number): void {
    const p = this.player;
    this.jeepRamCd = Math.max(0, this.jeepRamCd - dt);
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.ai !== 'guard') continue;
      if (v.wrecked) {
        v.ai = 'parked';
        v.siren = false;
        continue;
      }
      const d = dist(v.x, v.z, p.x, p.z);
      if (this.wanted.stars === 0) {
        this.vehicles.splice(i, 1);
        continue;
      }
      let ctrl: VehicleControls;
      if (v.wait > 0) {
        v.wait -= dt;
        ctrl = { throttle: -0.8, steer: -v.steer, brake: false, handbrake: false };
      } else {
        ctrl = pursue(v, p.x, p.z, d < 14 ? 5 : 11);
        if (d < 9) {
          ctrl.brake = true;
          ctrl.throttle = 0;
        }
      }
      stepVehicle(v, ctrl, dt, this.colliders);
      if (Math.abs(v.speed) < 0.4) {
        v.stuck += dt;
        if (v.stuck > 2.2) {
          v.wait = 1.2;
          v.stuck = 0;
        }
      } else {
        v.stuck = 0;
      }
      if (this.drivingId == null && d < 3.2 && Math.abs(v.speed) > 4 && this.jeepRamCd <= 0) {
        this.jeepRamCd = 1.5;
        this.damagePlayer(18);
        if (!this.mission || this.attendance > PLAYER.expelledAt) {
          const ax = p.x - v.x;
          const az = p.z - v.z;
          const l = Math.hypot(ax, az) || 1;
          p.vx += (ax / l) * 6;
          p.vz += (az / l) * 6;
        }
      }
    }
  }

  private updateVehicleContacts(): void {
    const vs = this.vehicles;
    for (let i = 0; i < vs.length; i++) {
      for (let j = i + 1; j < vs.length; j++) {
        const a = vs[i];
        const b = vs[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minD = vehicleContactRadius(a) + vehicleContactRadius(b);
        if (Math.abs(dx) > minD || Math.abs(dz) > minD) continue;
        const d = Math.hypot(dx, dz);
        if (d >= minD || d < 1e-6) continue;
        const nx = dx / d;
        const nz = dz / d;
        const overlap = minD - d;
        const ma = a.spec.mass + (a.wrecked ? 100 : 0);
        const mb = b.spec.mass + (b.wrecked ? 100 : 0);
        const wa = mb / (ma + mb);
        const wb = ma / (ma + mb);
        a.x -= nx * overlap * wa;
        a.z -= nz * overlap * wa;
        b.x += nx * overlap * wb;
        b.z += nz * overlap * wb;
        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const vn = rvx * nx + rvz * nz;
        if (vn < 0) {
          const e = 0.2;
          const jimp = (-(1 + e) * vn) / (1 / ma + 1 / mb);
          a.vx -= (jimp * nx) / ma;
          a.vz -= (jimp * nz) / ma;
          b.vx += (jimp * nx) / mb;
          b.vz += (jimp * nz) / mb;
          const impact = -vn;
          if (impact > 3) {
            const dmg = (impact - 2.5) * 0.9;
            this.damageVehicle(a, dmg);
            this.damageVehicle(b, dmg * (a.spec.mass > b.spec.mass * 2 ? 0.4 : 1));
            this.emit({ type: 'sfx', name: 'crash', x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
          }
        }
      }
    }
  }

  private damageVehicle(v: VehicleState, dmg: number): void {
    if (v.wrecked) return;
    v.health = Math.max(0, v.health - dmg);
    if (v.health <= 0) {
      v.wrecked = true;
      v.vx = 0;
      v.vz = 0;
      v.siren = false;
      if (v.ai === 'guard') v.ai = 'parked';
    }
  }

  // -------------------------------------------------------------------------
  // Pedestrians
  // -------------------------------------------------------------------------

  private updatePeds(dt: number): void {
    const p = this.player;
    const danger = this.wanted.stars > 0 || p.attackAnim > 0.05;
    for (const ped of this.peds) {
      ped.hitFlash = Math.max(0, ped.hitFlash - dt);
      if (ped.stun > 0) {
        ped.stun -= dt;
        continue;
      }
      const dPlayer = dist(ped.x, ped.z, p.x, p.z);
      const route = this.pedRoutes[ped.route];
      if (!route) continue;
      if (ped.flee > 0) {
        ped.flee -= dt;
        ped.s += ped.speed * 2.5 * dt;
        // Scatter sideways off the path while fleeing, back toward it afterwards.
        ped.side += (Math.sign(ped.side || 1) * 3.0 - ped.side) * Math.min(1, dt * 3);
      } else {
        if (danger && dPlayer < AI.pedFleeRadius && this.rng() < 0.5) {
          ped.flee = 2.4 + this.rng() * 1.6;
          ped.side = ped.side >= 0 ? 1 : -1;
        }
        ped.s += ped.speed * dt;
        ped.side += (Math.sign(ped.side || 1) * Math.min(0.9, Math.abs(ped.side) + 0.2) - ped.side) * Math.min(1, dt * 1.5);
      }
      const at = routeAt(route, ped.s);
      ped.x = at.x + at.nx * ped.side;
      ped.z = at.z + at.nz * ped.side;
      ped.yaw = at.yaw;
    }
  }

  // -------------------------------------------------------------------------
  // Guards
  // -------------------------------------------------------------------------

  private nearestRouteS(route: RouteData, x: number, z: number): number {
    let bestS = 0;
    let best = Infinity;
    for (let i = 0; i < route.cum.length - 1; i++) {
      const a = route.points[i];
      const b = route.points[(i + 1) % route.points.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 1e-6 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1) : 0;
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const d = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d < best) {
        best = d;
        bestS = route.cum[i] + Math.sqrt(len2) * t;
      }
    }
    return bestS;
  }

  /** Follow the guard's nav path toward lastSeen (repathing) or an already built path. */
  private stepGuardAlongPath(g: GuardState, dt: number, speed: number, followTarget: boolean, reuse = false): void {
    g.pathTimer -= dt;
    if (!reuse && g.pathTimer <= 0) {
      g.path = this.nav.findPath(g.x, g.z, g.lastSeenX, g.lastSeenZ);
      g.pathIdx = 0;
      g.pathTimer = followTarget ? 0.6 : 1.2;
    }
    if (g.pathIdx >= g.path.length) return;
    let node = g.path[g.pathIdx];
    while (node && dist(g.x, g.z, node.x, node.z) < 1.3 && g.pathIdx < g.path.length - 1) {
      g.pathIdx++;
      node = g.path[g.pathIdx];
    }
    const dx = node.x - g.x;
    const dz = node.z - g.z;
    const l = Math.hypot(dx, dz) || 1;
    const mx = dx / l;
    const mz = dz / l;
    g.x += mx * speed * dt;
    g.z += mz * speed * dt;
    resolveCircle(g, 0.4, this.colliders);
    g.yaw = Math.atan2(mx, mz);
  }

  private updateGuards(dt: number): void {
    const p = this.player;
    const stars = this.wanted.stars;
    const hidden = this.inHideZone();
    for (let i = this.guards.length - 1; i >= 0; i--) {
      const g = this.guards[i];
      g.hitFlash = Math.max(0, g.hitFlash - dt);
      g.attackCd = Math.max(0, g.attackCd - dt);

      if (g.temp && stars === 0) {
        this.guards.splice(i, 1);
        continue;
      }
      if (g.mode === 'down' || g.mode === 'stunned') {
        g.stun -= dt;
        if (g.stun <= 0) {
          if (g.mode === 'down') {
            g.mode = g.temp ? (stars > 0 ? 'chase' : 'leave') : 'return';
            g.path = [];
            g.pathTimer = 0;
          } else {
            g.mode = stars > 0 ? 'chase' : g.temp ? 'leave' : 'return';
          }
        }
        continue;
      }
      if (g.mode === 'leave') {
        if (g.temp) {
          this.guards.splice(i, 1);
          continue;
        }
        g.mode = 'return';
        g.path = [];
        g.pathTimer = 0;
      }

      const dPlayer = dist(g.x, g.z, p.x, p.z);
      const canSee = dPlayer < GUARD.sightRange && !hidden && lineClear(this.colliders, g.x, g.z, p.x, p.z);

      if (stars > 0) {
        if (canSee) {
          g.lastSeenX = p.x;
          g.lastSeenZ = p.z;
          g.unseenTimer = 0;
        } else {
          g.unseenTimer += dt;
        }
        if (g.mode !== 'chase' && (canSee || dPlayer < GUARD.hearRange)) {
          g.mode = 'chase';
          g.path = [];
          g.pathTimer = 0;
          g.unseenTimer = 0;
        }
      } else if (g.mode === 'chase' || g.mode === 'search') {
        g.mode = g.temp ? 'leave' : 'return';
        g.path = [];
        g.pathTimer = 0;
      }

      if (g.mode === 'chase') {
        if (g.unseenTimer > 2.8) {
          g.mode = 'search';
          g.searchTimer = 4;
          g.path = [];
          g.pathTimer = 0;
        } else {
          if (dPlayer < 1.8 && g.attackCd <= 0) {
            g.attackCd = GUARD.attackCooldown;
            this.damagePlayer(GUARD.attackDamage);
            if (this.attendance <= PLAYER.expelledAt) return; // bust() already reset the world
            if (this.drivingId == null) {
              const ax = p.x - g.x;
              const az = p.z - g.z;
              const l = Math.hypot(ax, az) || 1;
              p.vx += (ax / l) * 4;
              p.vz += (az / l) * 4;
            }
            continue;
          }
          this.stepGuardAlongPath(g, dt, GUARD.chaseSpeed, true);
        }
        continue;
      }

      if (g.mode === 'patrol') {
        const route = g.routeId ? this.guardRoutes.get(g.routeId) : undefined;
        if (!route) continue;
        g.s += g.dir * GUARD.patrolSpeed * dt;
        if (route.closed) {
          g.s = ((g.s % route.total) + route.total) % route.total;
        } else if (g.s >= route.total) {
          g.s = route.total;
          g.dir = -1;
        } else if (g.s <= 0) {
          g.s = 0;
          g.dir = 1;
        }
        const at = routeAt(route, g.s);
        const dx = at.x - g.x;
        const dz = at.z - g.z;
        g.x = at.x;
        g.z = at.z;
        if (Math.hypot(dx, dz) > 1e-4) g.yaw = Math.atan2(dx, dz);
        continue;
      }

      if (g.mode === 'search') {
        g.searchTimer -= dt;
        if (canSee && dPlayer < 18) {
          g.mode = 'chase';
          g.unseenTimer = 0;
          g.lastSeenX = p.x;
          g.lastSeenZ = p.z;
          g.path = [];
          g.pathTimer = 0;
          continue;
        }
        const d = dist(g.x, g.z, g.lastSeenX, g.lastSeenZ);
        if (d > 2.2) {
          this.stepGuardAlongPath(g, dt, GUARD.walkSpeed * 1.6, false);
        } else {
          g.yaw += dt * 1.8;
          if (g.searchTimer <= 0) {
            g.mode = g.temp ? 'leave' : 'return';
            g.path = [];
            g.pathTimer = 0;
          }
        }
        continue;
      }

      if (g.mode === 'return') {
        const route = g.routeId ? this.guardRoutes.get(g.routeId) : undefined;
        if (!route) {
          g.mode = 'leave';
          continue;
        }
        const nearestS = this.nearestRouteS(route, g.x, g.z);
        const at = routeAt(route, nearestS);
        if (dist(g.x, g.z, at.x, at.z) < 2.5) {
          g.mode = 'patrol';
          g.s = nearestS;
          g.path = [];
        } else {
          g.pathTimer -= dt;
          if (g.path.length === 0 || g.pathTimer <= 0) {
            g.path = this.nav.findPath(g.x, g.z, at.x, at.z);
            g.pathIdx = 0;
            g.pathTimer = 1.2;
          }
          this.stepGuardAlongPath(g, dt, GUARD.walkSpeed * 1.7, false, true);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Discipline Stars (wanted system)
  // -------------------------------------------------------------------------

  /** Add heat. Stars follow from the heat thresholds in config. */
  addHeat(amount: number): void {
    if (amount <= 0) return;
    const prev = this.wanted.stars;
    this.wanted.heat = Math.min(WANTED.thresholds[5] + 40, this.wanted.heat + amount);
    let stars = 0;
    for (let i = 1; i <= WANTED.maxStars; i++) {
      if (this.wanted.heat >= WANTED.thresholds[i]) stars = i;
    }
    this.wanted.stars = stars;
    if (stars !== prev) {
      this.emit({ type: 'wanted', stars });
      if (stars > prev) {
        this.emit({ type: 'sfx', name: 'wanted' });
        if (prev === 0) {
          this.wanted.hiddenTimer = 0;
          const text = stars === 1 ? 'Discipline Star! Security is after you.' : `${stars} Discipline Stars! Security is on high alert.`;
          this.emit({ type: 'toast', text, tone: 'bad' });
        }
      }
    }
  }

  private clearWanted(): void {
    this.wanted.heat = 0;
    this.wanted.stars = 0;
    this.wanted.hiddenTimer = 0;
    this.wanted.detainTimer = 0;
    this.guards = this.guards.filter((g) => !g.temp);
    this.vehicles = this.vehicles.filter((v) => !(v.ai === 'guard' && v.id !== this.drivingId));
    for (const g of this.guards) {
      if (g.mode === 'chase' || g.mode === 'search') {
        g.mode = 'return';
        g.path = [];
        g.pathTimer = 0;
      }
    }
    this.emit({ type: 'wanted', stars: 0 });
  }

  private findGuardSpawn(): Vec2 | null {
    const p = this.player;
    for (let attempt = 0; attempt < 24; attempt++) {
      const a = this.rng() * Math.PI * 2;
      const d = GUARD.spawnDistance - 15 + this.rng() * 30;
      const x = p.x + Math.cos(a) * d;
      const z = p.z + Math.sin(a) * d;
      if (insideSolid(this.colliders, x, z, 1.0)) continue;
      return { x, z };
    }
    return null;
  }

  private ensureChasers(): void {
    if (!this.ambient) return;
    const stars = this.wanted.stars;
    if (stars <= 0) return;
    const foot = this.guards.filter((g) => g.temp).length;
    const needFoot = GUARD.chasers[stars] ?? 0;
    for (let i = foot; i < needFoot; i++) {
      const pos = this.findGuardSpawn();
      if (!pos) break;
      const g = this.makeGuard(this.nextId++, pos.x, pos.z, 0, null, 0, 1, true);
      g.lastSeenX = this.player.x;
      g.lastSeenZ = this.player.z;
      this.guards.push(g);
    }
    const jeeps = this.vehicles.filter((v) => v.ai === 'guard' && v.id !== this.drivingId).length;
    const needJeeps = GUARD.jeeps[stars] ?? 0;
    const lanes = [...this.loops.values()];
    for (let i = jeeps; i < needJeeps && lanes.length > 0; i++) {
      const lane = lanes[i % lanes.length];
      const base = nearestOnLoop(lane, this.player.x, this.player.z);
      const at = lane.at(base + 55 + i * 25 + 30);
      const car = createVehicle(this.nextId++, 'jeep', at.x, at.z, at.yaw, 'guard');
      this.vehicles.push(car);
    }
  }

  private updateWanted(dt: number): void {
    const p = this.player;
    const zone = zoneAt(this.layout, p.x, p.z);
    if (zone?.curfewRestricted && isCurfewClock(this.clock) && this.restrictedCooldown <= 0 && this.guardsSee(p.x, p.z, 26)) {
      this.restrictedCooldown = 3;
      this.addHeat(CRIME.restrictedZone);
      this.emit({ type: 'toast', text: 'Restricted zone after curfew! Security is watching.', tone: 'bad' });
    }
    if (this.wanted.stars === 0) {
      this.wanted.detainTimer = 0;
      this.wanted.hiddenTimer = 0;
      return;
    }
    this.ensureChasers();

    let seen = false;
    for (const g of this.guards) {
      if (g.mode !== 'chase') continue;
      if (dist(g.x, g.z, p.x, p.z) < WANTED.sightRange && lineClear(this.colliders, g.x, g.z, p.x, p.z)) {
        seen = true;
        break;
      }
    }
    if (this.inHideZone()) seen = false;
    if (seen) this.wanted.hiddenTimer = 0;
    else this.wanted.hiddenTimer += dt;
    const need = WANTED.hideBaseSec + WANTED.hidePerStarSec * this.wanted.stars;
    if (this.wanted.hiddenTimer >= need) {
      this.clearWanted();
      this.emit({ type: 'toast', text: 'You lost them. Discipline Stars cleared.', tone: 'good' });
      return;
    }

    // Detained: a guard (or a stopped jeep) holds you for a moment on foot.
    if (this.drivingId == null) {
      let close = false;
      for (const g of this.guards) {
        if (g.mode === 'down' || g.mode === 'stunned' || g.mode === 'leave') continue;
        if (dist(g.x, g.z, p.x, p.z) < GUARD.detainRadius && lineClear(this.colliders, g.x, g.z, p.x, p.z)) {
          close = true;
          break;
        }
      }
      if (!close) {
        for (const v of this.vehicles) {
          if (v.ai === 'guard' && !v.wrecked && dist(v.x, v.z, p.x, p.z) < 3.6 && Math.abs(v.speed) < 5) {
            close = true;
            break;
          }
        }
      }
      this.wanted.detainTimer = close ? this.wanted.detainTimer + dt : Math.max(0, this.wanted.detainTimer - dt * 2);
      if (this.wanted.detainTimer >= GUARD.detainTime) this.bust('detained');
    } else {
      this.wanted.detainTimer = 0;
    }
  }

  /** Busted: lose money, reset to the hostel room, fail the mission. */
  private bust(kind: 'detained' | 'expelled'): void {
    const p = this.player;
    if (this.drivingId != null) {
      const v = this.currentVehicle;
      if (v) {
        v.ai = 'parked';
        v.vx = 0;
        v.vz = 0;
        v.siren = false;
      }
      this.drivingId = null;
      this.emit({ type: 'vehicleExit' });
    }
    if (kind === 'detained') {
      this.money = Math.floor(this.money * (1 - PLAYER.detainedFee));
      this.stats.detentions++;
      this.attendance = Math.max(this.attendance, PLAYER.respawnAttendance);
    } else {
      this.attendance = PLAYER.respawnAttendance;
      this.armor = 0;
    }
    this.clearWanted();
    const start = this.layout.spawns.player_start;
    p.x = start[0];
    p.z = start[1];
    p.y = 0;
    p.vx = 0;
    p.vz = 0;
    p.vy = 0;
    p.yaw = start[2];
    p.stamina = 100;
    p.hurtFlash = 0.7;
    resolveCircle(p, PLAYER.radius, this.colliders);
    if (this.mission) {
      this.failMission(kind === 'detained' ? 'You were detained by security.' : 'Your attendance dropped below 75%. You were expelled.');
    }
    this.emit({ type: kind });
  }

  // -------------------------------------------------------------------------
  // Missions
  // -------------------------------------------------------------------------

  private startMission(def: MissionDef): void {
    this.mission = { def, stepIndex: 0, stepTime: 0 };
    this.failedMission = null;
    this.failedReason = '';
    this.emit({ type: 'missionStart', mission: def });
    this.emit({ type: 'sfx', name: 'phone' });
    for (const line of def.intro) this.emit({ type: 'dialog', speaker: line.speaker, text: line.text });
    this.emit({ type: 'missionStep', label: def.steps[0].label });
  }

  private completeMission(): void {
    const def = this.mission!.def;
    this.mission = null;
    if (!this.completedMissions.includes(def.id)) this.completedMissions.push(def.id);
    this.money += def.reward.money;
    this.stats.missionsDone++;
    const allDone = nextMission(this.completedMissions) === undefined;
    for (const line of def.outro) this.emit({ type: 'dialog', speaker: line.speaker, text: line.text });
    this.emit({ type: 'missionComplete', mission: def, allDone });
    this.emit({ type: 'sfx', name: 'fanfare' });
    this.emit({ type: 'toast', text: `Mission complete: ${def.title} (+₹${def.reward.money})`, tone: 'good' });
    if (allDone) {
      this.actComplete = true;
      this.emit({ type: 'actComplete' });
    }
  }

  private failMission(reason: string): void {
    if (!this.mission) return;
    const def = this.mission.def;
    this.mission = null;
    this.failedMission = def;
    this.failedReason = reason;
    this.emit({ type: 'missionFailed', mission: def, reason });
    this.emit({ type: 'sfx', name: 'fail' });
  }

  /** Restart the failed mission from its first step, at the giver. */
  retryMission(): void {
    const def = this.failedMission ?? this.mission?.def;
    if (!def) return;
    this.failedMission = null;
    this.failedReason = '';
    this.clearWanted();
    const poi = poiById(this.layout, def.startPoi);
    if (poi) {
      this.player.x = poi.at[0];
      this.player.z = poi.at[1] + 2.2;
      this.player.vx = 0;
      this.player.vz = 0;
      resolveCircle(this.player, PLAYER.radius, this.colliders);
    }
    this.attendance = Math.max(this.attendance, PLAYER.respawnAttendance);
    this.startMission(def);
  }

  abandonMission(): void {
    if (!this.mission && !this.failedMission) return;
    this.mission = null;
    this.failedMission = null;
    this.failedReason = '';
    this.emit({ type: 'missionAbandoned' });
  }

  private updateMission(dt: number): void {
    const m = this.mission;
    if (!m) return;
    const step = m.def.steps[m.stepIndex];
    m.stepTime += dt;
    if (step.timeLimit != null && m.stepTime > step.timeLimit) {
      this.failMission('Time ran out.');
      return;
    }
    const p = this.player;
    const target = stepTarget(step, (id) => poiById(this.layout, id));
    const atTarget = target ? dist(p.x, p.z, target.x, target.z) <= target.radius + (step.type === 'goto' ? 0 : 0.8) : false;
    let done = false;
    if (step.type === 'goto' || step.type === 'deliver') {
      done = atTarget;
    } else if (step.type === 'talk' || step.type === 'collect') {
      done = this.pressedInteract && atTarget && this.drivingId == null;
    } else if (step.type === 'escape') {
      done = this.wanted.stars === 0;
    }
    if (!done) return;
    m.stepIndex++;
    m.stepTime = 0;
    if (step.type === 'collect' && step.wanted) {
      this.addHeat(WANTED.thresholds[Math.min(step.wanted, WANTED.maxStars)] + 1);
    }
    this.emit({ type: 'sfx', name: 'objective' });
    if (m.stepIndex >= m.def.steps.length) {
      this.completeMission();
      return;
    }
    this.emit({ type: 'missionStep', label: m.def.steps[m.stepIndex].label });
  }

  /** Current objective + target marker for HUD and minimap. */
  get missionInfo(): MissionInfo | null {
    const m = this.mission;
    if (!m) return null;
    const step = m.def.steps[m.stepIndex];
    const target = stepTarget(step, (id) => poiById(this.layout, id));
    return {
      id: m.def.id,
      title: m.def.title,
      label: step.label,
      stepIndex: m.stepIndex,
      stepCount: m.def.steps.length,
      hasTarget: !!target,
      x: target?.x ?? 0,
      z: target?.z ?? 0,
      radius: target?.radius ?? 0,
      timeLeft: step.timeLimit != null ? Math.max(0, step.timeLimit - m.stepTime) : null,
    };
  }

  // -------------------------------------------------------------------------
  // Collectibles
  // -------------------------------------------------------------------------

  private updateCollectibles(): void {
    const p = this.player;
    for (const c of this.collectibles) {
      if (this.collected.has(c.id)) continue;
      if (dist(p.x, p.z, c.x, c.z) > 1.8) continue;
      this.collected.add(c.id);
      this.stats.collectibles++;
      const reward = c.kind === 'maggi' ? PRICES.collectibleMaggi : PRICES.collectibleId;
      this.money += reward;
      this.emit({ type: 'toast', text: c.kind === 'maggi' ? `Hidden Maggi packet found! +₹${reward}` : `Lost ID card found! +₹${reward}`, tone: 'good' });
      this.emit({ type: 'sfx', name: 'pickup' });
    }
  }

  // -------------------------------------------------------------------------
  // Save / load
  // -------------------------------------------------------------------------

  toSave(): SaveData {
    const p = this.player;
    return {
      version: 1,
      money: Math.floor(this.money),
      completedMissions: [...this.completedMissions],
      attendance: this.attendance,
      armor: this.armor,
      inventory: { ...this.inventory },
      selectedItem: this.selectedItem,
      clock: this.clock,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      collected: [...this.collected],
      outfit: this.outfit,
      radio: this.radio,
      stats: { ...this.stats },
    };
  }

  applySave(save: SaveData): void {
    this.money = save.money;
    this.attendance = clamp(save.attendance, 1, 100);
    this.armor = clamp(save.armor, 0, 100);
    this.inventory = { ...defaultInventory(), ...save.inventory } as Record<ItemId, number>;
    for (const id of ITEM_ORDER) if (this.inventory[id] == null) this.inventory[id] = 0;
    this.selectedItem = save.selectedItem;
    this.clock = save.clock;
    this.completedMissions = [...save.completedMissions];
    this.collected = new Set(save.collected);
    this.outfit = save.outfit;
    this.radio = save.radio % 4;
    this.stats = { ...save.stats };
    this.mission = null;
    this.failedMission = null;
    this.actComplete = this.completedMissions.length > 0 && nextMission(this.completedMissions) === undefined;
    const p = this.player;
    p.x = save.x;
    p.z = save.z;
    p.y = 0;
    p.yaw = save.yaw;
    p.vx = 0;
    p.vz = 0;
    p.vy = 0;
    p.stamina = 100;
    resolveCircle(p, PLAYER.radius, this.colliders);
    this.wanted = { heat: 0, stars: 0, hiddenTimer: 0, detainTimer: 0 };
  }
}
