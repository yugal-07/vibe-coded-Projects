// World owns every visible 3D element and keeps it in sync with the simulation.
// SUNFALL // Temple Runner — flat-colour temple causeway, jungle canopy and ancient ruins.
import * as THREE from 'three';
import { PHYSICS, TRACK } from '../core/config';
import { getTrackPose, trackPoint, type TrackPose } from '../core/path';
import { getQualityPreset } from '../core/quality';
import { getSkin } from '../core/skins';
import { ThemeManager } from '../core/themeBlender';
import { getSectorTheme, sectorStartDistance } from '../core/themes';
import type { BikeSkin, QualityTier, Theme } from '../core/types';
import { CanopyFX } from './CanopyFX';
import { FlatSkyDome } from './FlatSkyDome';
import { ParticleSystem } from './Particles';
import { Planet } from './Planet';
import type { PlayerController } from './PlayerController';
import { ReflectionEnvironment } from './ReflectionEnv';
import { createSceneryChunk, type SceneryChunk } from './RuinsScenery';
import { createRunner, type RunnerModel } from './RunnerFactory';
import type { ObstacleDef, ObstacleKind, PickupDef, PickupKind, SimEvent } from './simContracts';
import { SpeedLines } from './SpeedLines';
import { TempleGate } from './TempleGate';
import { createBarricadeVisual, createPylonVisual, createWallVisual, type ObstacleVisual } from './TempleObstacles';
import { createCellVisual, createShardVisual, createShieldVisual, type PickupVisual } from './TemplePickups';
import { createTempleTrack, type TempleTrack } from './TempleTrack';
import { WeatherFX } from './WeatherFX';

export type WorldMode = 'attract' | 'countdown' | 'run' | 'gameover' | 'paused';

export interface WorldUpdateArgs {
  dt: number;
  time: number;
  player: PlayerController;
  mode: WorldMode;
  obstacles?: readonly ObstacleDef[] | null;
  pickups?: readonly PickupDef[] | null;
  reducedMotion?: boolean;
}

export interface WorldOptions {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  quality?: QualityTier;
  skin?: BikeSkin;
  reducedMotion?: boolean;
  initialSector?: number;
  seed?: number;
}

interface ChunkSlot {
  track: TempleTrack;
  scenery: SceneryChunk;
  startS: number;
}

interface ActiveObstacle {
  def: ObstacleDef;
  visual: ObstacleVisual;
  sig: string;
  seen: number;
}

interface ActivePickup {
  def: PickupDef;
  visual: PickupVisual;
  sig: string;
  seen: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  quat: THREE.Quaternion;
  phase: number;
}

// Reusable scratch objects — update() runs 60 times a second and must not allocate.
const _pose: TrackPose = getTrackPose(0);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _right = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _back = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _qTrack = new THREE.Quaternion();
const _qLocal = new THREE.Quaternion();
const _euler = new THREE.Euler();

const GOLD = 0xe3b24a;
const JADE = 0x7fc7a4;
const AMBER = 0xe88a2e;
const DUST = 0xe8d2a6;
const CRIMSON = 0xc8503a;

function obstacleFactory(kind: ObstacleKind): ObstacleVisual {
  if (kind === 'pylon') return createPylonVisual();
  if (kind === 'wall') return createWallVisual();
  return createBarricadeVisual();
}

function pickupFactory(kind: PickupKind): PickupVisual {
  if (kind === 'cell') return createCellVisual();
  if (kind === 'shield') return createShieldVisual();
  return createShardVisual();
}

/** Quaternion aligning local -Z with the track tangent, +Y with the track normal. */
function trackQuat(s: number, out: THREE.Quaternion): THREE.Quaternion {
  getTrackPose(s, _pose);
  _right.set(_pose.rx, 0, _pose.rz);
  _normal.set(_pose.nx, _pose.ny, _pose.nz);
  _back.set(-_pose.tx, -_pose.ty, -_pose.tz);
  _basis.makeBasis(_right, _normal, _back);
  return out.setFromRotationMatrix(_basis);
}

export class World {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly themeManager: ThemeManager;
  readonly particles: ParticleSystem;
  readonly speedLines: SpeedLines;

  private readonly sky: FlatSkyDome;
  private readonly planet: Planet;
  private readonly canopy: CanopyFX;
  private readonly weather: WeatherFX;
  private readonly reflectionEnv: ReflectionEnvironment;
  private readonly gates: [TempleGate, TempleGate];
  private readonly chunks: ChunkSlot[] = [];
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly runner: RunnerModel;
  private readonly fog: THREE.FogExp2;

  private skin: BikeSkin;
  private bikeSkinId: string;
  private quality: QualityTier;
  private reducedMotion: boolean;
  private citySeed: number;

  private gateSector = 0;
  private gatePulse = 0;
  private lastEnvId = '';
  private lastWeatherKey = '';
  private frameGen = 0;

  private readonly obstacleActive = new Map<number, ActiveObstacle>();
  private readonly pickupActive = new Map<number, ActivePickup>();
  private readonly freeObstacles: Record<ObstacleKind, ObstacleVisual[]> = {
    pylon: [],
    barricade: [],
    wall: [],
  };
  private readonly freePickups: Record<PickupKind, PickupVisual[]> = {
    shard: [],
    cell: [],
    shield: [],
  };

  constructor(opts: WorldOptions) {
    this.scene = opts.scene;
    this.camera = opts.camera;
    this.renderer = opts.renderer;
    this.quality = opts.quality ?? 'high';
    this.reducedMotion = Boolean(opts.reducedMotion);
    this.skin = opts.skin ?? getSkin('azure');
    this.bikeSkinId = this.skin.id;
    this.citySeed = (opts.seed ?? 20260717) >>> 0;
    this.themeManager = new ThemeManager(opts.initialSector ?? 0, 2.4);

    const initialTheme = this.themeManager.theme;

    // Atmosphere + fog.
    this.fog = new THREE.FogExp2(new THREE.Color(initialTheme.fog).getHex(), initialTheme.fogDensity);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(initialTheme.skyTop);

    // Warm sunlight + earthy bounce light.
    this.hemiLight = new THREE.HemisphereLight(
      new THREE.Color(initialTheme.hemiSky),
      new THREE.Color(initialTheme.hemiGround),
      1.05,
    );
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(new THREE.Color(initialTheme.sunCore), 1.55);
    this.sunLight.position.set(34, 58, 22);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Flat banded sky + sun/moon.
    this.sky = new FlatSkyDome(this.scene);
    this.sky.setQuality(this.quality);
    this.planet = new Planet(this.scene);
    this.planet.setQuality(this.quality);

    // Deep jungle canopy below the causeway.
    this.canopy = new CanopyFX(this.scene);
    this.canopy.setQuality(this.quality);

    // Stone causeway + ancient ruins chunks (recycled around the player).
    for (let i = 0; i < TRACK.chunkCount; i++) {
      const track = createTempleTrack(initialTheme, this.quality);
      const scenery = createSceneryChunk(initialTheme, this.quality);
      this.scene.add(track.group);
      this.scene.add(scenery.group);
      this.chunks.push({ track, scenery, startS: 0 });
    }

    // Soft reflection probe for metal/gold details.
    this.reflectionEnv = new ReflectionEnvironment(this.renderer);
    this.reflectionEnv.setQuality(this.quality);

    // Temple gates at zone boundaries.
    this.gates = [new TempleGate(initialTheme, this.quality), new TempleGate(initialTheme, this.quality)];
    this.scene.add(this.gates[0].group);
    this.scene.add(this.gates[1].group);

    // Weather particles (dust, drizzle, embers, fireflies).
    this.weather = new WeatherFX(this.scene, this.quality);
    this.lastWeatherKey = '';
    this.weather.setWeather(initialTheme.weather, initialTheme);

    // Gameplay FX.
    this.particles = new ParticleSystem(this.scene, this.quality);
    this.speedLines = new SpeedLines(this.scene, this.quality);
    this.speedLines.setColor(this.skin.trail);
    this.speedLines.setReducedMotion(this.reducedMotion);

    // The runner.
    this.runner = createRunner(this.skin);
    this.scene.add(this.runner.group);

    this.resetFor(0, 0, this.citySeed);
  }

  /** Snap/recycle the world around the start of a new run or attract loop. */
  resetFor(playerS: number, sectorIndex: number, seed = this.citySeed): void {
    this.citySeed = seed >>> 0;
    this.themeManager.snapTo(sectorIndex);
    this.gatePulse = 0;
    this.setSector(sectorIndex, false);
    this.alignChunks(playerS);
    this.clearPools();
    this.lastEnvId = '';
    this.lastWeatherKey = '';
  }

  private alignChunks(playerS: number): void {
    const base = Math.floor((playerS - 44) / TRACK.chunkLength) * TRACK.chunkLength;
    for (let i = 0; i < this.chunks.length; i++) {
      this.rebuildChunk(this.chunks[i], base + i * TRACK.chunkLength);
    }
  }

  private rebuildChunk(slot: ChunkSlot, startS: number): void {
    slot.startS = startS;
    const theme = this.themeManager.theme;
    slot.track.rebuild(startS, theme);
    const chunkIndex = Math.round(startS / TRACK.chunkLength);
    const seed = (this.citySeed + Math.imul(chunkIndex, 7919) + 0x9e3779b9) >>> 0;
    slot.scenery.rebuild(startS, seed, theme, this.quality);
  }

  private recycleChunks(playerS: number): void {
    let maxStart = -Infinity;
    for (const c of this.chunks) if (c.startS > maxStart) maxStart = c.startS;
    const cull = playerS - 48;
    for (const c of this.chunks) {
      let guard = 0;
      while (c.startS + TRACK.chunkLength < cull && guard++ < 8) {
        maxStart += TRACK.chunkLength;
        this.rebuildChunk(c, maxStart);
      }
    }
  }

  private clearPools(): void {
    for (const entry of this.obstacleActive.values()) {
      entry.visual.object.visible = false;
      this.freeObstacles[entry.def.kind].push(entry.visual);
    }
    this.obstacleActive.clear();
    for (const entry of this.pickupActive.values()) {
      entry.visual.object.visible = false;
      this.freePickups[entry.def.kind].push(entry.visual);
    }
    this.pickupActive.clear();
  }

  /** Move gates to the next two zone boundaries and start/snap the palette blend. */
  setSector(sectorIndex: number, transition: boolean): void {
    this.gateSector = sectorIndex;
    if (transition) this.themeManager.transitionTo(sectorIndex);
    else this.themeManager.snapTo(sectorIndex);
    this.gates[0].setS(sectorStartDistance(sectorIndex + 1));
    this.gates[1].setS(sectorStartDistance(sectorIndex + 2));
    if (transition) this.gatePulse = 1;
  }

  setQuality(q: QualityTier): void {
    if (q === this.quality) return;
    this.quality = q;
    this.sky.setQuality(q);
    this.planet.setQuality(q);
    this.canopy.setQuality(q);
    this.weather.setQuality(q);
    this.particles.setQuality(q);
    this.speedLines.setQuality(q);
    this.reflectionEnv.setQuality(q);
    for (let i = 0; i < this.chunks.length; i++) {
      this.rebuildChunk(this.chunks[i], this.chunks[i].startS);
    }
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.speedLines.setReducedMotion(on);
  }

  setSkin(skin: BikeSkin): void {
    this.skin = skin;
    this.bikeSkinId = skin.id;
    this.runner.setSkin(skin);
    this.speedLines.setColor(skin.trail);
  }

  setPixelRatio(ratio: number): void {
    this.particles.setPixelRatio(ratio);
  }

  /** Trigger particle bursts (and gate pulse) for a simulation event. */
  handleEvent(ev: SimEvent, player: PlayerController): void {
    const theme = this.themeManager.theme;
    switch (ev.type) {
      case 'shard':
        trackPoint(ev.pickup.s, ev.pickup.lateral, ev.pickup.y, _v1);
        this.particles.burst(_v1, 'shard', 8, GOLD);
        break;
      case 'cell':
        trackPoint(ev.pickup.s, ev.pickup.lateral, ev.pickup.y, _v1);
        this.particles.burst(_v1, 'heal', 14, AMBER);
        break;
      case 'shield':
        trackPoint(ev.pickup.s, ev.pickup.lateral, ev.pickup.y, _v1);
        this.particles.burst(_v1, 'heal', 18, JADE);
        break;
      case 'nearMiss':
        trackPoint(ev.obstacle.s, ev.obstacle.lateral, 1.4, _v1);
        this.particles.burst(_v1, 'spark', 6, DUST);
        break;
      case 'cleanHop':
        trackPoint(ev.obstacle.s, ev.obstacle.lateral, 0.5, _v1);
        this.particles.burst(_v1, 'land', 10, DUST);
        break;
      case 'hit': {
        trackPoint(player.s, player.lateral, 0.06 + player.y + 1.0, _v1);
        this.particles.burst(_v1, 'hit', ev.fatal ? 46 : 30, CRIMSON);
        if (ev.fatal) {
          trackPoint(player.s, player.lateral, 0.4 + player.y, _v3);
          this.particles.burst(_v3, 'land', 26, DUST);
        }
        break;
      }
      case 'gate':
        this.gatePulse = 1;
        trackPoint(player.s + 5, 0, 3.2, _v1);
        this.particles.burst(_v1, 'gate', 34, GOLD);
        break;
      case 'land':
        trackPoint(player.s, player.lateral, 0.12, _v1);
        this.particles.burst(_v1, 'land', 14, DUST);
        break;
      case 'jump':
        trackPoint(player.s, player.lateral, 0.12, _v1);
        this.particles.burst(_v1, 'land', 6, DUST);
        break;
      case 'boostStart':
        trackPoint(player.s, player.lateral, 0.15, _v1);
        this.particles.burst(_v1, 'boost', 8, theme.accent);
        break;
      default:
        break;
    }
  }

  update(args: WorldUpdateArgs): void {
    const { player, mode } = args;
    const dt = Number.isFinite(args.dt) ? Math.max(0, Math.min(args.dt, 0.1)) : 0;
    const time = Number.isFinite(args.time) ? args.time : 0;
    const reducedMotion = args.reducedMotion ?? this.reducedMotion;

    if (mode !== 'paused') {
      this.recycleChunks(player.s);
    }

    const theme = this.themeManager.update(dt);
    const themeSig = `${theme.id}:${Math.round(this.themeManager.mix * 24)}`;

    // Global scene state.
    this.fog.color.set(theme.fog);
    this.fog.density = theme.fogDensity;
    (this.scene.background as THREE.Color).set(theme.skyTop);
    this.hemiLight.color.set(theme.hemiSky);
    this.hemiLight.groundColor.set(theme.hemiGround);
    this.sunLight.color.set(theme.sunCore);

    // Sun follows the runner so nearby scenery stays lit.
    trackPoint(player.s + 10, 0, 0, _v1);
    this.sunLight.position.set(_v1.x + 34, _v1.y + 58, _v1.z + 22);
    this.sunLight.target.position.copy(_v1);
    this.sunLight.target.updateMatrixWorld();

    // Chunks.
    for (const c of this.chunks) {
      c.track.update(dt, time);
      c.scenery.update(dt, time);
    }

    // Soft environment map refresh on theme snap / first frame.
    if (this.lastEnvId !== theme.id) {
      this.lastEnvId = theme.id;
      this.reflectionEnv.update(theme);
      if (this.reflectionEnv.texture) {
        this.scene.environment = this.reflectionEnv.texture;
        this.scene.environmentIntensity = 0.42;
      }
    }

    // Gates.
    const pulse = this.gatePulse;
    this.gatePulse = Math.max(0, this.gatePulse - dt * 0.9);
    this.gates[0].update(dt, time, theme, pulse);
    this.gates[1].update(dt, time, theme, pulse * 0.35);

    // Sky, planet, canopy.
    this.camera.updateMatrixWorld();
    const camPos = _v1.setFromMatrixPosition(this.camera.matrixWorld);
    this.sky.update(dt, time, camPos, theme);
    this.planet.update(dt, time, camPos, theme);
    this.canopy.update(dt, time, player.s, theme);

    // Weather switches with the zone; colors always blend.
    const weatherKey = `${theme.weather}|${theme.id}`;
    if (this.lastWeatherKey !== weatherKey) {
      this.lastWeatherKey = weatherKey;
      this.weather.setWeather(theme.weather, theme);
    } else {
      this.weather.setTheme(theme);
    }
    this.weather.update(dt, time, this.camera, player.speed);

    // Obstacles + pickups stay synced to the spawner's active lists.
    this.syncObstacles(args.obstacles ?? null, theme, themeSig, time);
    this.syncPickups(args.pickups ?? null, theme, themeSig, time);

    // Runner.
    this.updateRunner(dt, time, player, mode);

    // Particles.
    this.particles.update(dt, time);

    // Sprint streak lines (only while actively sprinting).
    const active = mode === 'run' || mode === 'attract';
    const sprintIntensity = active && player.boosting ? 1 : 0;
    this.speedLines.setReducedMotion(reducedMotion);
    this.speedLines.update(dt, time, this.camera, sprintIntensity);
  }

  private syncObstacles(
    defs: readonly ObstacleDef[] | null,
    theme: Theme,
    sig: string,
    time: number,
  ): void {
    const gen = ++this.frameGen;
    if (defs) {
      for (let i = 0; i < defs.length; i++) {
        const def = defs[i];
        let entry = this.obstacleActive.get(def.id);
        if (!entry) {
          const pool = this.freeObstacles[def.kind];
          let visual = pool.pop();
          let isNew = false;
          if (!visual) {
            visual = obstacleFactory(def.kind);
            isNew = true;
            this.scene.add(visual.object);
          }
          visual.object.visible = true;
          visual.object.position.copy(trackPoint(def.s, def.lateral, 0, _v2));
          trackQuat(def.s, _qTrack);
          visual.object.quaternion.copy(_qTrack);
          visual.setTheme(theme);
          entry = { def, visual, sig, seen: gen };
          this.obstacleActive.set(def.id, entry);
          if (isNew) visual.update(time);
        } else {
          entry.def = def;
          entry.seen = gen;
          if (entry.sig !== sig) {
            entry.sig = sig;
            entry.visual.setTheme(theme);
          }
          entry.visual.update(time);
        }
      }
    }
    for (const [id, entry] of this.obstacleActive) {
      if (entry.seen !== gen) {
        entry.visual.object.visible = false;
        this.freeObstacles[entry.def.kind].push(entry.visual);
        this.obstacleActive.delete(id);
      }
    }
  }

  private syncPickups(
    defs: readonly PickupDef[] | null,
    theme: Theme,
    sig: string,
    time: number,
  ): void {
    const gen = this.frameGen;
    if (defs) {
      for (let i = 0; i < defs.length; i++) {
        const def = defs[i];
        if (def.collected) continue;
        let entry = this.pickupActive.get(def.id);
        if (!entry) {
          const pool = this.freePickups[def.kind];
          let visual = pool.pop();
          if (!visual) {
            visual = pickupFactory(def.kind);
            this.scene.add(visual.object);
          }
          visual.object.visible = true;
          visual.setTheme(theme);
          trackPoint(def.s, def.lateral, def.y, _v2);
          const quat = trackQuat(def.s, new THREE.Quaternion());
          entry = {
            def,
            visual,
            sig,
            seen: gen,
            baseX: _v2.x,
            baseY: _v2.y,
            baseZ: _v2.z,
            quat,
            phase: (def.id * 1.618) % (Math.PI * 2),
          };
          this.pickupActive.set(def.id, entry);
        } else {
          entry.def = def;
          entry.seen = gen;
          if (entry.sig !== sig) {
            entry.sig = sig;
            entry.visual.setTheme(theme);
          }
        }
      }
    }
    for (const [id, entry] of this.pickupActive) {
      if (entry.seen !== gen) {
        entry.visual.object.visible = false;
        this.freePickups[entry.def.kind].push(entry.visual);
        this.pickupActive.delete(id);
        continue;
      }
      const bob = Math.sin(time * 2.6 + entry.phase) * 0.12;
      const obj = entry.visual.object;
      obj.position.set(entry.baseX, entry.baseY + bob, entry.baseZ);
      obj.quaternion.copy(entry.quat);
      obj.rotateY(time * 2.4 + entry.phase);
      const s = 1 + Math.sin(time * 3.1 + entry.phase) * 0.035;
      obj.scale.setScalar(s);
    }
  }

  private updateRunner(dt: number, time: number, player: PlayerController, mode: WorldMode): void {
    if (this.bikeSkinId !== this.skin.id) this.setSkin(this.skin);
    const moving = mode === 'run' || mode === 'attract';
    // Feet sit on the causeway surface; airborne height comes from the jump.
    const footY = 0.04 + player.y;
    trackPoint(player.s, player.lateral, footY, _v1);
    this.runner.group.position.copy(_v1);

    trackQuat(player.s, _qTrack);
    const lateralN = THREE.MathUtils.clamp(player.lateralVel / PHYSICS.lateralMaxSpeed, -1, 1);
    const bank = moving ? -lateralN * 0.22 : 0;
    const yaw = moving ? -lateralN * 0.16 : 0;
    const pitch = moving ? THREE.MathUtils.clamp(player.vy * 0.02, -0.22, 0.22) : 0;
    _euler.set(pitch, yaw, bank, 'YXZ');
    _qLocal.setFromEuler(_euler);
    _qTrack.multiply(_qLocal);
    this.runner.group.quaternion.copy(_qTrack);

    const speedNorm = moving ? player.speedNorm : 0;
    const boosting = moving && player.boosting;
    const grounded = moving ? player.grounded : true;
    this.runner.update(dt, speedNorm, boosting, time, grounded, moving ? player.vy : 0);
  }

  dispose(): void {
    this.clearPools();
    for (const kind of ['pylon', 'barricade', 'wall'] as const) {
      for (const v of this.freeObstacles[kind]) v.dispose();
      this.freeObstacles[kind].length = 0;
    }
    for (const kind of ['shard', 'cell', 'shield'] as const) {
      for (const v of this.freePickups[kind]) v.dispose();
      this.freePickups[kind].length = 0;
    }
    for (const c of this.chunks) {
      c.track.dispose();
      c.scenery.dispose();
      this.scene.remove(c.track.group, c.scenery.group);
    }
    this.chunks.length = 0;
    for (const g of this.gates) {
      g.dispose();
      this.scene.remove(g.group);
    }
    this.runner.dispose();
    this.scene.remove(this.runner.group);
    this.sky.dispose();
    this.planet.dispose();
    this.canopy.dispose();
    this.weather.dispose();
    this.particles.dispose();
    this.speedLines.dispose();
    this.reflectionEnv.dispose();
    this.scene.remove(this.hemiLight, this.sunLight, this.sunLight.target);
    this.scene.environment = null;
    void getSectorTheme;
    void getQualityPreset;
    void _v3;
    void this.gateSector;
  }
}
