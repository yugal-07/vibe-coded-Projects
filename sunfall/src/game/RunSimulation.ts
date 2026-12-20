// Headless run simulation: player physics + spawning + collisions + scoring.
// Drives the renderer layer (Game/World), tests and title-screen attract mode.
import { PHYSICS, SECTOR } from '../core/config';
import { ScoreTracker } from '../core/scoring';
import {
  sectorAtDistance,
  sectorBaseSpeed,
  sectorLength as sectorLenFor,
  sectorStartDistance,
} from '../core/themes';
import type { InputState, RunStats } from '../core/types';
import { resolveCollisions } from './Collision';
import { PlayerController } from './PlayerController';
import { Spawner } from './Spawner';
import type { RunSimulationOptions, SimEvent } from './simContracts';

const DEFAULT_SEED = 1337;
const MAX_DT = 0.05;
/** Small nudge past a sector boundary so sectorAtDistance lands in the requested sector. */
const START_EPSILON = 1e-3;
const SECTOR_RAMP_MAX = 5.5;
const MAX_BOOST = 100;

export class RunSimulation {
  readonly player: PlayerController;
  readonly spawner: Spawner;
  readonly score: ScoreTracker;
  sectorIndex: number = 0;
  sectorLocal: number = 0;
  sectorProgress: number = 0;
  sectorLength: number = 0;
  baseSpeed: number = 0;
  over: boolean = false;
  attract: boolean = false;
  seed: number = DEFAULT_SEED;
  events: SimEvent[] = [];

  constructor(opts?: RunSimulationOptions) {
    this.player = new PlayerController();
    this.spawner = new Spawner();
    this.score = new ScoreTracker();
    this.reset(opts);
  }

  reset(opts?: RunSimulationOptions): void {
    const seedOpt = opts?.seed;
    this.seed = typeof seedOpt === 'number' && Number.isFinite(seedOpt) ? seedOpt : DEFAULT_SEED;
    this.attract = Boolean(opts?.attract);
    const startOpt = opts?.startSector;
    const startSector =
      typeof startOpt === 'number' && Number.isFinite(startOpt)
        ? Math.max(0, Math.floor(startOpt))
        : 0;
    const startS = sectorStartDistance(startSector) + START_EPSILON;

    this.over = false;
    this.events = [];
    this.player.reset(startS);
    this.player.addBoost(MAX_BOOST);
    this.player.addShield(PHYSICS.shieldMax);
    this.score.reset();
    this.spawner.reset(this.seed, startS);

    const loc = sectorAtDistance(startS);
    this.sectorIndex = startSector;
    this.sectorLocal = loc.local;
    this.sectorProgress = loc.progress;
    this.sectorLength = sectorLenFor(startSector);
    this.baseSpeed = this.computeBaseSpeed();
    // Prime items ahead of the player before the first step.
    this.spawner.update(this.player.s, this.sectorIndex);
  }

  step(dt: number, input: InputState): void {
    if (this.over || !(dt > 0)) return;
    const stepDt = Math.min(dt, MAX_DT);

    const player = this.player;
    const prevS = player.s;

    // Speed uses the sector the player is leaving for this step.
    this.baseSpeed = this.computeBaseSpeed();
    player.update(stepDt, input, this.baseSpeed);
    this.score.update(stepDt, player.s - prevS, player.speed);
    this.spawner.update(player.s, this.sectorIndex);
    const collisions = resolveCollisions(
      player,
      this.spawner.obstacles,
      this.spawner.pickups,
      prevS,
      player.s,
    );

    // One-step player events first.
    if (player.justJumped) this.events.push({ type: 'jump' });
    if (player.justLanded) this.events.push({ type: 'land', impact: player.landImpact });
    if (player.boostingStarted) this.events.push({ type: 'boostStart' });

    // Hits: at most one damaging hit per step; attract mode never takes damage.
    if (!this.attract) {
      for (const obstacle of collisions.hits) {
        if (player.invuln > 0) continue;
        if (!player.takeHit()) continue;
        const event = this.score.registerHit();
        const fatal = player.shield <= 0;
        this.events.push({ type: 'hit', event, obstacle, shield: player.shield, fatal });
        if (fatal) this.over = true;
        break;
      }
    }

    for (const pickup of collisions.pickups) {
      if (pickup.kind === 'shard') {
        const event = this.score.pickupShard();
        this.events.push({ type: 'shard', event, pickup });
      } else if (pickup.kind === 'cell') {
        const event = this.score.pickupCell();
        player.addBoost(PHYSICS.cellBoostGain);
        this.events.push({ type: 'cell', event, pickup, boost: player.boost });
      } else {
        const event = this.score.pickupShield();
        player.addShield(1);
        this.events.push({ type: 'shield', event, pickup, shield: player.shield });
      }
    }

    for (const obstacle of collisions.cleanHops) {
      const event = this.score.cleanHop();
      this.events.push({ type: 'cleanHop', event, obstacle });
    }

    for (const obstacle of collisions.nearMisses) {
      const event = this.score.nearMiss();
      this.events.push({ type: 'nearMiss', event, obstacle });
    }

    // Sector / gate transitions (a large step may cross several boundaries).
    const loc = sectorAtDistance(player.s);
    while (this.sectorIndex < loc.index) {
      this.sectorIndex++;
      const event = this.score.passGate();
      this.events.push({ type: 'gate', event, sector: this.sectorIndex });
      this.events.push({ type: 'sector', sector: this.sectorIndex });
    }
    this.sectorIndex = loc.index;
    this.sectorLocal = loc.local;
    this.sectorProgress = loc.progress;
    this.sectorLength = loc.length;
  }

  stats(): RunStats {
    return this.score.snapshot(this.sectorIndex);
  }

  drainEvents(): SimEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  /** Current sector's visual theme index (sectorIndex % 4). */
  get themeIndex(): number {
    return this.sectorIndex % SECTOR.themeCount;
  }

  private computeBaseSpeed(): number {
    const raw =
      sectorBaseSpeed(this.sectorIndex) +
      Math.min(SECTOR_RAMP_MAX, this.sectorProgress * 6);
    return this.attract ? Math.min(raw, PHYSICS.attractSpeed) : raw;
  }
}
