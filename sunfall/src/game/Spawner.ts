// NEONFALL — deterministic procedural layout of obstacles and pickups.
//
// The Spawner walks a cursor forward along the endless skyway, emitting rows of
// obstacles and trails of pickups up to `playerS + TRACK.spawnAhead`, while
// culling anything that falls further than 35m behind the player.
//
// Design guarantees:
//  - Deterministic: a private Rng drives every random choice; resetting with the
//    same seed + startS reproduces the exact same stream and ids.
//  - Fair: every row (and any ±5m cluster) leaves a continuous corridor of at
//    least one fully open lane for a 0.6m-half-width player, or is made solely
//    of full-width jumpable barricades. Rows never sit within ±13m of a sector
//    gate, and pickups never sit within ±10m of a gate.
//  - Pickup-safe: no pickup's (s, lateral) footprint overlaps any obstacle bound
//    (player pickup radius 1.2m), and shards keep ≥2.5m clearance from solids.
import { TRACK } from '../core/config';
import { Rng } from '../core/rng';
import { sectorAtDistance } from '../core/themes';
import type {
  ObstacleDef,
  ObstacleKind,
  PickupDef,
  PickupKind,
  SpawnerUpdate,
} from './simContracts';

export interface ObstacleDims {
  halfWidth: number;
  halfLength: number;
  height: number;
  jumpable: boolean;
}

/**
 * Canonical obstacle geometry. Lateral positions are always lane centers
 * (`TRACK.laneCenters`); obstacles in adjacent lanes never overlap each other.
 */
export const OBSTACLE_DIMS: Record<ObstacleKind, ObstacleDims> = {
  pylon: { halfWidth: 0.85, halfLength: 0.8, height: 3.4, jumpable: false },
  wall: { halfWidth: 1.55, halfLength: 0.9, height: 3.6, jumpable: false },
  barricade: { halfWidth: 1.5, halfLength: 0.55, height: 0.7, jumpable: true },
};

/** Pickup center heights above the track surface. */
const PICKUP_Y: Record<PickupKind, number> = {
  shard: 1.15,
  cell: 1.25,
  shield: 1.25,
};

const LANES = TRACK.laneCenters;
const SPAWN_AHEAD = TRACK.spawnAhead;
/** Items behind `playerS - CULL_BEHIND` are removed from the active lists. */
const CULL_BEHIND = 35;

/** First row distance ahead of `startS` after a reset. */
const FIRST_ROW_OFFSET = 34;
/** Rows keep this far away from any sector boundary (spec: no row within ±13m). */
const ROW_BOUNDARY_CLEARANCE = 13.5;
/** Pickups keep this far away from any sector boundary (spec: skip within ±10m). */
const PICKUP_BOUNDARY_CLEARANCE = 10.5;
/** Pickup pickup radius used for obstacle-overlap checks. */
const PICKUP_RADIUS = 1.2;
/** Shards (and other pickups) keep this far in s from solid obstacles. */
const SOLID_CLEARANCE = 2.5;
/** Pickup trails stay this far from the row anchors they sit between. */
const INTERVAL_MARGIN = 2.6;
/** Shard line spacing around 4.2m. */
const SHARD_SPACING_MIN = 4.0;
const SHARD_SPACING_MAX = 4.4;
/** Full-width jumpable barricades never appear more often than this. */
const MAX_FULL_BARRICADE_CHANCE = 0.1;

const CELL_SPACING_MIN = 230;
const CELL_SPACING_MAX = 330;
const SHIELD_SPACING_MIN = 650;
const SHIELD_SPACING_MAX = 900;

type PatternId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

interface PlannedObstacle {
  kind: ObstacleKind;
  /** Lane index 0..2 (left, center, right). */
  lane: number;
  /** Offset along s from the row anchor. */
  ds: number;
}

interface RowPlan {
  obstacles: PlannedObstacle[];
  /** Lanes completely free of solid obstacles and barricades at this row anchor. */
  safeLanes: number[];
  /** True when the row is three barricades spanning the full track width. */
  fullBarricade: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function byS(a: { s: number }, b: { s: number }): number {
  return a.s - b.s;
}

/**
 * Procedural obstacle/pickup generator.
 *
 * `update(playerS, sectorIndex)` is cheap when no new rows are due (a single
 * comparison plus culling of the list heads), so it is safe to call every frame.
 */
export class Spawner {
  /** Active obstacles, always sorted ascending by `s`. */
  readonly obstacles: ObstacleDef[] = [];
  /** Active pickups, always sorted ascending by `s`. */
  readonly pickups: PickupDef[] = [];

  private rng: Rng = new Rng(1);
  private seed = 1;
  private nextObstacleId = 1;
  private nextPickupId = 1;
  /** Absolute s of the next row anchor to generate. */
  private nextRowS = FIRST_ROW_OFFSET;
  /** Last occupied s of the most recently generated row (end of a slalom). */
  private prevRowEndS = 0;
  /** Preferred lane for the next shard trail (keeps pickups flowing). */
  private lastSafeLane = 1;
  /** Absolute s schedules for special pickups. */
  private nextCellS = 0;
  private nextShieldS = 0;

  constructor(seed = 1) {
    this.reset(seed, 0);
  }

  /**
   * Clear all state and re-seed the generator.
   * The cursor starts at `startS + 34`; call `update(startS, startSectorIndex)`
   * right afterwards to materialise the initial rows. Ids and RNG reset, so the
   * same `seed` + `startS` + update sequence yields identical results.
   */
  reset(seed: number = this.seed, startS = 0): void {
    // `>>> 0` matches mulberry32's unsigned seeding so `seed` is stable.
    this.seed = seed >>> 0;
    this.rng = new Rng(this.seed);
    this.obstacles.length = 0;
    this.pickups.length = 0;
    this.nextObstacleId = 1;
    this.nextPickupId = 1;
    this.prevRowEndS = startS;
    this.nextRowS = startS + FIRST_ROW_OFFSET;
    this.lastSafeLane = 1;
    this.nextCellS = startS + this.rng.range(CELL_SPACING_MIN, CELL_SPACING_MAX);
    this.nextShieldS = startS + this.rng.range(SHIELD_SPACING_MIN, SHIELD_SPACING_MAX);
  }

  /**
   * Advance generation up to `playerS + TRACK.spawnAhead`, cull items behind
   * the player and report everything that was spawned or removed.
   *
   * `sectorIndex` is only a hint — every candidate row computes its sector from
   * its absolute s so generation stays correct across sector boundaries.
   */
  update(playerS: number, sectorIndex: number): SpawnerUpdate {
    // Hint only: each row calls sectorAtDistance(rowS) itself.
    void sectorIndex;

    const spawnedObstacles: ObstacleDef[] = [];
    const spawnedPickups: PickupDef[] = [];
    const culledObstacles: ObstacleDef[] = [];
    const culledPickups: PickupDef[] = [];

    const limit = playerS + SPAWN_AHEAD;
    while (this.nextRowS <= limit) {
      const rowS = this.nextValidRowS(this.nextRowS);
      if (rowS > limit) {
        // Don't emit a row past the spawn horizon; wait for the next update.
        this.nextRowS = rowS;
        break;
      }
      this.generateRow(rowS, limit, spawnedObstacles, spawnedPickups);
    }

    if (spawnedPickups.length > 1) spawnedPickups.sort(byS);

    const cut = playerS - CULL_BEHIND;
    this.cull(this.obstacles, cut, culledObstacles);
    this.cull(this.pickups, cut, culledPickups);

    return { spawnedObstacles, spawnedPickups, culledObstacles, culledPickups };
  }

  // ---------------------------------------------------------------------------
  // Row generation
  // ---------------------------------------------------------------------------

  private generateRow(
    rowS: number,
    limit: number,
    outObstacles: ObstacleDef[],
    outPickups: PickupDef[],
  ): void {
    const loc = sectorAtDistance(rowS);
    // 0 at sector 0 start -> 1 around sector 7+; also ramps with sector progress.
    const difficulty = clamp(loc.index * 0.14 + loc.progress * 0.12, 0, 1);
    // Full-width barricade gate: never before sector 0 local 150m.
    const allowFullBarricade = loc.index > 0 || loc.local > 150;

    const plan = this.planRow(rowS, limit, difficulty, allowFullBarricade);

    let lastS = rowS;
    for (const o of plan.obstacles) {
      const s = rowS + o.ds;
      if (s > lastS) lastS = s;
      const def = this.makeObstacle(o.kind, s, o.lane);
      this.obstacles.push(def);
      outObstacles.push(def);
    }

    const trailLane = this.chooseTrailLane(plan.safeLanes, plan.fullBarricade);
    this.generatePickups(this.prevRowEndS, rowS, plan, trailLane, outPickups);
    this.prevRowEndS = lastS;

    // Row spacing tightens smoothly with sector and local progress.
    const baseGap = clamp(34 - loc.index * 2.6 - loc.progress * 2.5, 18, 34);
    const gap = Math.max(16, baseGap + this.rng.range(-2.5, 2.5));
    // For slalom rows `lastS` is the final pylon, so the next row clears it.
    this.nextRowS = lastS + gap;
  }

  /** Pick a weighted pattern for the given difficulty and build its layout. */
  private planRow(
    rowS: number,
    limit: number,
    difficulty: number,
    allowFullBarricade: boolean,
  ): RowPlan {
    const pattern = this.selectPattern(difficulty, allowFullBarricade);
    switch (pattern) {
      case 'A': {
        const lane = this.rng.int(0, 2);
        return this.singlePlan('pylon', lane);
      }
      case 'B': {
        const lane = this.rng.int(0, 2);
        return this.singlePlan('wall', lane);
      }
      case 'C': {
        // Two solid obstacles in two lanes, leaving one lane completely open
        // (worst-case open corridor between two walls is 3.9m > 3.0m).
        const freeLane = this.rng.int(0, 2);
        const wallChance = 0.2 + 0.4 * difficulty;
        const obstacles: PlannedObstacle[] = [];
        for (let lane = 0; lane < 3; lane++) {
          if (lane === freeLane) continue;
          obstacles.push({
            kind: this.rng.chance(wallChance) ? 'wall' : 'pylon',
            lane,
            ds: 0,
          });
        }
        return { obstacles, safeLanes: [freeLane], fullBarricade: false };
      }
      case 'D': {
        // Slalom: 2-3 pylons alternating left/right lanes spaced 9-12m apart.
        const plan = this.planSlalom(rowS, limit, difficulty);
        if (plan) return plan;
        // Could not fit two valid pylons (boundary/horizon): fall back to A.
        return this.singlePlan('pylon', this.rng.int(0, 2));
      }
      case 'E': {
        // Low barricades in 1 or 2 lanes, at least one lane stays passable.
        const two = this.rng.chance(0.35 + 0.45 * difficulty);
        const blocked: number[] = [];
        if (two) {
          const openLane = this.rng.int(0, 2);
          for (let lane = 0; lane < 3; lane++) {
            if (lane !== openLane) blocked.push(lane);
          }
        } else {
          blocked.push(this.rng.int(0, 2));
        }
        const safeLanes: number[] = [];
        for (let lane = 0; lane < 3; lane++) {
          if (!blocked.includes(lane)) safeLanes.push(lane);
        }
        return {
          obstacles: blocked.map((lane) => ({ kind: 'barricade' as const, lane, ds: 0 })),
          safeLanes,
          fullBarricade: false,
        };
      }
      case 'F': {
        // Full-width low barricades: jumpable across all three lanes.
        return {
          obstacles: [
            { kind: 'barricade', lane: 0, ds: 0 },
            { kind: 'barricade', lane: 1, ds: 0 },
            { kind: 'barricade', lane: 2, ds: 0 },
          ],
          safeLanes: [],
          fullBarricade: true,
        };
      }
      case 'G': {
        // Solid pylon/wall in one lane + barricade in another; third lane free.
        const barricadeLane = this.rng.int(0, 2);
        const others: number[] = [];
        for (let lane = 0; lane < 3; lane++) {
          if (lane !== barricadeLane) others.push(lane);
        }
        const solidLane = others[this.rng.int(0, others.length - 1)];
        const freeLane = others[0] === solidLane ? others[1] : others[0];
        const solidKind: ObstacleKind =
          this.rng.chance(0.3 + 0.4 * difficulty) ? 'wall' : 'pylon';
        return {
          obstacles: [
            { kind: solidKind, lane: solidLane, ds: 0 },
            { kind: 'barricade', lane: barricadeLane, ds: 0 },
          ],
          safeLanes: [freeLane],
          fullBarricade: false,
        };
      }
    }
  }

  /** Single obstacle in one lane; the other two lanes stay fully open. */
  private singlePlan(kind: ObstacleKind, lane: number): RowPlan {
    const safeLanes: number[] = [];
    for (let l = 0; l < 3; l++) {
      if (l !== lane) safeLanes.push(l);
    }
    return {
      obstacles: [{ kind, lane, ds: 0 }],
      safeLanes,
      fullBarricade: false,
    };
  }

  /**
   * Slalom points run left/right alternately (lanes 0 and 2) so the center
   * lane is always open through the whole sequence. Points that would land in
   * a sector-gate clearance zone or past the spawn horizon are dropped; if
   * fewer than two remain the caller falls back to a single pylon.
   */
  private planSlalom(rowS: number, limit: number, difficulty: number): RowPlan | null {
    const startLane = this.rng.chance(0.5) ? 0 : 2;
    const otherLane = 2 - startLane;
    const count = this.rng.chance(0.15 + 0.45 * difficulty) ? 3 : 2;

    const points: PlannedObstacle[] = [];
    let ds = 0;
    for (let i = 0; i < count; i++) {
      if (i > 0) ds += this.rng.range(9, 12);
      const s = rowS + ds;
      if (s > limit || this.isNearBoundary(s, ROW_BOUNDARY_CLEARANCE)) continue;
      points.push({ kind: 'pylon', lane: i % 2 === 0 ? startLane : otherLane, ds });
    }
    if (points.length < 2 || points[0].ds !== 0) return null;
    return { obstacles: points, safeLanes: [1], fullBarricade: false };
  }

  /**
   * Weighted pattern choice. Full-width barricades are pre-rolled with their
   * own capped chance (≤10%) so the other patterns always share the remainder.
   */
  private selectPattern(difficulty: number, allowFullBarricade: boolean): PatternId {
    if (allowFullBarricade) {
      const fullChance = Math.min(
        MAX_FULL_BARRICADE_CHANCE,
        0.025 + 0.075 * difficulty,
      );
      if (this.rng.chance(fullChance)) return 'F';
    }
    const wA = 4.2 - 2.8 * difficulty; // single pylon: dominant early
    const wB = 1.8 + 0.4 * difficulty; // single wall
    const wC = 0.8 + 2.2 * difficulty; // two solids, one lane open
    const wD = 0.9 + 1.4 * difficulty; // slalom
    const wE = 1.0 + 1.4 * difficulty; // barricade row (1-2 lanes)
    const wG = Math.max(0, difficulty - 0.15) * 2.4; // solid + barricade combo
    const total = wA + wB + wC + wD + wE + wG;
    let roll = this.rng.next() * total;
    if ((roll -= wA) < 0) return 'A';
    if ((roll -= wB) < 0) return 'B';
    if ((roll -= wC) < 0) return 'C';
    if ((roll -= wD) < 0) return 'D';
    if ((roll -= wE) < 0) return 'E';
    return 'G';
  }

  /**
   * Keep rows outside the ±13m gate zones. If a candidate is too close to a
   * boundary we push it forward past the clearance band, which only ever grows
   * the gap from the previous row (never below the 16m floor).
   */
  private nextValidRowS(s: number): number {
    let cur = s;
    for (let i = 0; i < 8; i++) {
      if (cur < 0) {
        cur = ROW_BOUNDARY_CLEARANCE;
        continue;
      }
      const loc = sectorAtDistance(cur);
      if (loc.local < ROW_BOUNDARY_CLEARANCE) {
        cur += ROW_BOUNDARY_CLEARANCE - loc.local;
        continue;
      }
      const toEnd = loc.length - loc.local;
      if (toEnd < ROW_BOUNDARY_CLEARANCE) {
        cur += ROW_BOUNDARY_CLEARANCE - toEnd;
        continue;
      }
      return cur;
    }
    return cur;
  }

  /** True when `s` is within `clearance` of any sector boundary. */
  private isNearBoundary(s: number, clearance: number): boolean {
    const loc = sectorAtDistance(s);
    return loc.local < clearance || loc.length - loc.local < clearance;
  }

  // ---------------------------------------------------------------------------
  // Pickups
  // ---------------------------------------------------------------------------

  /** Prefer continuity: reuse the last trail lane when the row allows it. */
  private chooseTrailLane(safeLanes: number[], fullBarricade: boolean): number {
    if (fullBarricade || safeLanes.length === 0) {
      this.lastSafeLane = 1;
      return 1;
    }
    let lane = this.lastSafeLane;
    if (!safeLanes.includes(lane)) lane = this.rng.pick(safeLanes);
    this.lastSafeLane = lane;
    return lane;
  }

  /**
   * Fill the corridor between the previous row (`prevEndS`) and the newly
   * generated row anchor (`curRowS`): shard line/arc first, then any due cell
   * or shield. Everything respects obstacle bounds and gate clearances.
   */
  private generatePickups(
    prevEndS: number,
    curRowS: number,
    plan: RowPlan,
    trailLane: number,
    out: PickupDef[],
  ): void {
    const minS = prevEndS + INTERVAL_MARGIN;
    const maxS = curRowS - INTERVAL_MARGIN;
    if (maxS <= minS) return;

    // 1) Shards guiding the safe path (or arcing over a full barricade).
    if (plan.fullBarricade) {
      this.spawnShardArc(trailLane, minS, maxS, out);
    } else {
      this.spawnShardLine(trailLane, minS, maxS, out);
    }

    // Lane preference for specials: trail lane first, then other safe lanes.
    const lanes: number[] = [];
    if (plan.fullBarricade || plan.safeLanes.length === 0) {
      lanes.push(1, 0, 2);
    } else {
      lanes.push(trailLane);
      for (const l of plan.safeLanes) {
        if (l !== trailLane) lanes.push(l);
      }
    }

    // 2) Cells every ~230-330m, then shields every ~650-900m.
    while (this.nextCellS <= maxS) {
      const placed = this.placeSpecial('cell', this.nextCellS, lanes, minS, maxS, out);
      if (!placed) break; // retry in the next corridor (e.g. gate clearance zone)
      this.nextCellS = placed.s + this.rng.range(CELL_SPACING_MIN, CELL_SPACING_MAX);
    }
    while (this.nextShieldS <= maxS) {
      const placed = this.placeSpecial('shield', this.nextShieldS, lanes, minS, maxS, out);
      if (!placed) break;
      this.nextShieldS = placed.s + this.rng.range(SHIELD_SPACING_MIN, SHIELD_SPACING_MAX);
    }
  }

  /** Flat 3-5 shard line in the safe lane, ending just before the upcoming row. */
  private spawnShardLine(
    lane: number,
    minS: number,
    maxS: number,
    out: PickupDef[],
  ): void {
    const spacing = this.rng.range(SHARD_SPACING_MIN, SHARD_SPACING_MAX);
    let count = this.rng.int(3, 5);
    while (count > 1 && maxS - spacing * (count - 1) < minS) count--;
    const startS = maxS - spacing * (count - 1);
    if (startS < minS) return;

    const lateral = LANES[lane];
    for (let i = 0; i < count; i++) {
      const s = startS + spacing * i;
      if (!this.isPickupSpotFree(s, lateral)) continue;
      this.addPickup(this.makePickup('shard', s, lateral, PICKUP_Y.shard), out);
    }
  }

  /**
   * Arc of shards leading up to a full-width barricade:
   * `y = 1.15 + arcHeight * sin(pi * t)`. The arc stays in s BEFORE the
   * barricade (max s = curRowS - 2.6) so no pickup's (s, lateral) footprint
   * overlaps the barricade bounds, as required by the pickup invariant.
   */
  private spawnShardArc(
    lane: number,
    minS: number,
    maxS: number,
    out: PickupDef[],
  ): void {
    const spacing = this.rng.range(SHARD_SPACING_MIN, SHARD_SPACING_MAX);
    let count = this.rng.int(3, 5);
    while (count > 1 && maxS - spacing * (count - 1) < minS) count--;
    const startS = maxS - spacing * (count - 1);
    if (startS < minS) return;

    const arcHeight = this.rng.range(1.05, 1.45);
    const lateral = LANES[lane];
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0.5;
      const s = startS + spacing * i;
      if (!this.isPickupSpotFree(s, lateral)) continue;
      const y = PICKUP_Y.shard + arcHeight * Math.sin(Math.PI * t);
      this.addPickup(this.makePickup('shard', s, lateral, y), out);
    }
  }

  /**
   * Find a free slot for a cell/shield near `scheduledS` within [minS, maxS],
   * preferring the given lanes and searching outward in 0.5m steps.
   */
  private placeSpecial(
    kind: 'cell' | 'shield',
    scheduledS: number,
    lanes: number[],
    minS: number,
    maxS: number,
    out: PickupDef[],
  ): PickupDef | null {
    const preferred = clamp(scheduledS, minS, maxS);
    const maxSteps = Math.min(32, Math.ceil((maxS - minS) * 2));
    for (const lane of lanes) {
      const lateral = LANES[lane];
      for (let k = 0; k <= maxSteps * 2; k++) {
        const mag = Math.ceil(k / 2) * 0.5;
        const step = k === 0 ? 0 : k % 2 === 1 ? mag : -mag;
        const s = preferred + step;
        if (s < minS || s > maxS) continue;
        if (!this.isPickupSpotFree(s, lateral)) continue;
        const def = this.makePickup(kind, s, lateral, PICKUP_Y[kind]);
        this.addPickup(def, out);
        return def;
      }
    }
    return null;
  }

  /**
   * True when a pickup at (s, lateral) is allowed:
   *  - away from sector gates by >10m,
   *  - ≥2.5m in s from any solid obstacle,
   *  - no (s, lateral) overlap with any obstacle bounds + pickup radius 1.2m,
   *  - not stacked on top of another pickup.
   */
  private isPickupSpotFree(s: number, lateral: number): boolean {
    if (this.isNearBoundary(s, PICKUP_BOUNDARY_CLEARANCE)) return false;

    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const ds = Math.abs(s - o.s);
      if (!o.jumpable && ds < SOLID_CLEARANCE) return false;
      if (
        ds < o.halfLength + PICKUP_RADIUS &&
        Math.abs(lateral - o.lateral) < o.halfWidth + PICKUP_RADIUS
      ) {
        return false;
      }
    }

    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (Math.abs(s - p.s) < 1.5 && Math.abs(lateral - p.lateral) < 1.2) {
        return false;
      }
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Item helpers
  // ---------------------------------------------------------------------------

  private makeObstacle(kind: ObstacleKind, s: number, lane: number): ObstacleDef {
    const dims = OBSTACLE_DIMS[kind];
    return {
      id: this.nextObstacleId++,
      kind,
      s,
      lateral: LANES[lane],
      halfWidth: dims.halfWidth,
      halfLength: dims.halfLength,
      height: dims.height,
      jumpable: dims.jumpable,
      passed: false,
      nearMissed: false,
      hopped: false,
      hit: false,
    };
  }

  private makePickup(
    kind: PickupKind,
    s: number,
    lateral: number,
    y: number,
  ): PickupDef {
    return {
      id: this.nextPickupId++,
      kind,
      s,
      lateral,
      y,
      collected: false,
    };
  }

  /** Insert into the active pickup list (and spawned output) keeping s sorted. */
  private addPickup(def: PickupDef, out: PickupDef[]): void {
    const arr = this.pickups;
    let i = arr.length;
    while (i > 0 && arr[i - 1].s > def.s) i--;
    arr.splice(i, 0, def);
    out.push(def);
  }

  /** Remove items with `s < cut` from the front of a sorted array. */
  private cull<T extends { s: number }>(arr: T[], cut: number, out: T[]): void {
    let n = 0;
    const len = arr.length;
    while (n < len && arr[n].s < cut) {
      out.push(arr[n]);
      n++;
    }
    if (n > 0) arr.splice(0, n);
  }
}
