import { describe, expect, it } from 'vitest';
import { PHYSICS, TRACK } from '../src/core/config';
import { sectorAtDistance, sectorStartDistance } from '../src/core/themes';
import type { InputState } from '../src/core/types';
import { resolveCollisions } from '../src/game/Collision';
import { PlayerController } from '../src/game/PlayerController';
import { RunSimulation } from '../src/game/RunSimulation';
import { OBSTACLE_DIMS, Spawner } from '../src/game/Spawner';
import type {
  CollisionPlayer,
  ObstacleDef,
  ObstacleKind,
  PickupDef,
  PickupKind,
  SimEvent,
} from '../src/game/simContracts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const NEUTRAL_INPUT: InputState = {
  steer: 0,
  boost: false,
  brake: false,
  jump: false,
  jumpPressed: false,
  pausePressed: false,
};

function makeInput(over: Partial<InputState> = {}): InputState {
  return { ...NEUTRAL_INPUT, ...over };
}

/** Frozen obstacle geometry from the contract (kept local so Collision tests stand alone). */
const CANONICAL_DIMS: Record<
  ObstacleKind,
  { halfWidth: number; halfLength: number; height: number; jumpable: boolean }
> = {
  pylon: { halfWidth: 0.85, halfLength: 0.8, height: 3.4, jumpable: false },
  wall: { halfWidth: 1.55, halfLength: 0.9, height: 3.6, jumpable: false },
  barricade: { halfWidth: 1.5, halfLength: 0.55, height: 0.7, jumpable: true },
};

interface ObstacleSpec {
  id: number;
  kind: ObstacleKind;
  s: number;
  lateral: number;
  halfWidth?: number;
  halfLength?: number;
  height?: number;
  jumpable?: boolean;
}

function makeObstacle(spec: ObstacleSpec): ObstacleDef {
  const dims = CANONICAL_DIMS[spec.kind];
  return {
    id: spec.id,
    kind: spec.kind,
    s: spec.s,
    lateral: spec.lateral,
    halfWidth: spec.halfWidth ?? dims.halfWidth,
    halfLength: spec.halfLength ?? dims.halfLength,
    height: spec.height ?? dims.height,
    jumpable: spec.jumpable ?? dims.jumpable,
    passed: false,
    nearMissed: false,
    hopped: false,
    hit: false,
  };
}

function makePickup(kind: PickupKind, id: number, s: number, lateral: number): PickupDef {
  return { id, kind, s, lateral, y: kind === 'shard' ? 1.15 : 1.25, collected: false };
}

function playerAt(s: number, lateral = 0, y = 0): CollisionPlayer {
  return { s, lateral, y };
}

function expectSortedByS(items: readonly { s: number }[]): void {
  for (let i = 1; i < items.length; i++) {
    expect(items[i].s).toBeGreaterThanOrEqual(items[i - 1].s);
  }
}

function laneIndexOf(lateral: number): number {
  return TRACK.laneCenters.findIndex((c) => Math.abs(c - lateral) < 1e-6);
}

const PICKUP_RADIUS = 1.2;

/** Fairness: never all three lanes solid-blocked in any row cluster (±0.01m). */
function fairnessViolations(obstacles: readonly ObstacleDef[]): string[] {
  const violations: string[] = [];
  const sorted = [...obstacles].sort((a, b) => a.s - b.s);
  const groups: ObstacleDef[][] = [];
  for (const o of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(o.s - last[0].s) <= 0.01) last.push(o);
    else groups.push([o]);
  }
  for (const group of groups) {
    const solidLanes = new Set<number>();
    for (const o of group) {
      const lane = laneIndexOf(o.lateral);
      if (lane < 0) {
        violations.push(`obstacle ${o.id} off lane center: lateral=${o.lateral}`);
        continue;
      }
      if (!o.jumpable) solidLanes.add(lane);
    }
    if (solidLanes.size >= 3) {
      violations.push(
        `row at s=${group[0].s.toFixed(2)} blocks all 3 lanes with solids: ` +
          group.map((o) => `${o.kind}@${o.lateral}`).join(','),
      );
    }
  }
  return violations;
}

function pickupOverlapViolations(
  obstacles: readonly ObstacleDef[],
  pickups: readonly PickupDef[],
): string[] {
  const violations: string[] = [];
  for (const p of pickups) {
    for (const o of obstacles) {
      const overlapS = Math.abs(p.s - o.s) < o.halfLength + PICKUP_RADIUS;
      const overlapLat = Math.abs(p.lateral - o.lateral) < o.halfWidth + PICKUP_RADIUS;
      if (overlapS && overlapLat) {
        violations.push(
          `pickup ${p.id} (${p.kind}@${p.s.toFixed(2)},${p.lateral}) overlaps ` +
            `obstacle ${o.id} (${o.kind}@${o.s.toFixed(2)},${o.lateral})`,
        );
      }
    }
  }
  return violations;
}

// ---------------------------------------------------------------------------
// Spawner
// ---------------------------------------------------------------------------

describe('Spawner', () => {
  it('exposes the frozen OBSTACLE_DIMS table', () => {
    expect(OBSTACLE_DIMS).toEqual(CANONICAL_DIMS);
  });

  it('is deterministic for the same seed and update sequence, including after reset', () => {
    const steps: Array<[number, number]> = [
      [0, 0],
      [120, 0],
      [300, 0],
      [700, 0],
      [1100, 1],
      [1800, 1],
      [2400, 2],
    ];
    const run = (seed: number) => {
      const sp = new Spawner(seed);
      const spawnedObstacles: ObstacleDef[] = [];
      const spawnedPickups: PickupDef[] = [];
      for (const [playerS, sector] of steps) {
        const u = sp.update(playerS, sector);
        spawnedObstacles.push(...u.spawnedObstacles);
        spawnedPickups.push(...u.spawnedPickups);
      }
      return {
        spawnedObstacles,
        spawnedPickups,
        activeObstacles: sp.obstacles,
        activePickups: sp.pickups,
      };
    };

    const a = run(1337);
    const b = run(1337);
    expect(a).toEqual(b);
    expect(a.activeObstacles.length).toBeGreaterThan(0);
    expect(a.spawnedObstacles.length).toBeGreaterThan(a.activeObstacles.length);
    expect(a.spawnedPickups.length).toBeGreaterThan(a.activePickups.length);

    // reset() rewinds the RNG, id counters and cursors to the same stream.
    const c = new Spawner(1337);
    c.update(5000, 3);
    c.reset(1337, 0);
    for (const [playerS, sector] of steps) c.update(playerS, sector);
    expect(c.obstacles).toEqual(a.activeObstacles);
    expect(c.pickups).toEqual(a.activePickups);
  });

  it('produces different layouts for different seeds', () => {
    const sig = (seed: number) => {
      const sp = new Spawner(seed);
      const u = sp.update(0, 0);
      return [...u.spawnedObstacles, ...u.spawnedPickups]
        .map((x) => `${x.kind}@${x.s.toFixed(3)}:${x.lateral}:${'y' in x ? x.y : ''}`)
        .join('|');
    };
    expect(sig(1)).not.toBe(sig(2));
  });

  it('initial update fills the horizon with sorted, lane-aligned, well-formed items', () => {
    const sp = new Spawner(42);
    const u = sp.update(0, 0);

    expect(u.spawnedObstacles.length).toBeGreaterThan(0);
    expect(u.spawnedPickups.length).toBeGreaterThan(0);
    expect(sp.obstacles.length).toBeGreaterThan(0);
    expect(sp.pickups.length).toBeGreaterThan(0);

    expectSortedByS(sp.obstacles);
    expectSortedByS(sp.pickups);
    expectSortedByS(u.spawnedPickups);

    const obstacleSs = sp.obstacles.map((o) => o.s);
    const pickupSs = sp.pickups.map((p) => p.s);
    expect(Math.max(...obstacleSs)).toBeGreaterThan(300);
    expect(Math.max(...obstacleSs)).toBeLessThanOrEqual(TRACK.spawnAhead + 1e-6);
    expect(Math.min(...obstacleSs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...pickupSs)).toBeGreaterThan(200);
    expect(Math.max(...pickupSs)).toBeLessThanOrEqual(TRACK.spawnAhead + 1e-6);
    expect(Math.min(...pickupSs)).toBeGreaterThanOrEqual(0);

    const laneCenters = [...TRACK.laneCenters];
    const obstacleIds = new Set<number>();
    for (const o of sp.obstacles) {
      expect(laneCenters).toContain(o.lateral);
      expect(Object.prototype.hasOwnProperty.call(OBSTACLE_DIMS, o.kind)).toBe(true);
      const dims = OBSTACLE_DIMS[o.kind];
      expect(o.halfWidth).toBe(dims.halfWidth);
      expect(o.halfLength).toBe(dims.halfLength);
      expect(o.height).toBe(dims.height);
      expect(o.jumpable).toBe(dims.jumpable);
      expect(o.passed).toBe(false);
      expect(obstacleIds.has(o.id)).toBe(false);
      obstacleIds.add(o.id);
    }

    const pickupIds = new Set<number>();
    for (const p of sp.pickups) {
      expect(laneCenters).toContain(p.lateral);
      expect(['shard', 'cell', 'shield']).toContain(p.kind);
      if (p.kind === 'shard') {
        // Flat shards sit at 1.15; arc shards over barricades rise above it.
        expect(p.y).toBeGreaterThanOrEqual(1.15 - 1e-9);
      } else {
        expect(p.y).toBeCloseTo(1.25, 6);
      }
      expect(p.collected).toBe(false);
      expect(pickupIds.has(p.id)).toBe(false);
      pickupIds.add(p.id);
    }
  });

  it('keeps rows fair, pickups clear and sector boundaries empty across seeds', () => {
    const seeds = [1, 7, 42, 1234, 99991];
    const boundaries = [sectorStartDistance(1), sectorStartDistance(2)];
    expect(boundaries).toEqual([1050, 2100]);

    for (const seed of seeds) {
      const sp = new Spawner(seed);
      sp.reset(seed, 0);
      const allObstacles: ObstacleDef[] = [];
      const allPickups: PickupDef[] = [];

      for (const playerS of [0, 600, 1200, 1800, 2400, 3000]) {
        const u = sp.update(playerS, sectorAtDistance(playerS).index);
        allObstacles.push(...u.spawnedObstacles);
        allPickups.push(...u.spawnedPickups);
      }

      expect(allObstacles.length).toBeGreaterThan(20);
      expect(allPickups.length).toBeGreaterThan(20);

      // Ids are unique across the whole generated stream.
      expect(new Set(allObstacles.map((o) => o.id)).size).toBe(allObstacles.length);
      expect(new Set(allPickups.map((p) => p.id)).size).toBe(allPickups.length);

      expect(fairnessViolations(allObstacles)).toEqual([]);
      expect(pickupOverlapViolations(allObstacles, allPickups)).toEqual([]);

      for (const boundary of boundaries) {
        for (const o of allObstacles) {
          expect(Math.abs(o.s - boundary)).toBeGreaterThanOrEqual(10);
        }
        for (const p of allPickups) {
          expect(Math.abs(p.s - boundary)).toBeGreaterThanOrEqual(10);
        }
      }
    }
  });

  it('culls items behind the player across updates and returns them in culled arrays', () => {
    const sp = new Spawner(55);
    const first = sp.update(0, 0);
    expect(first.spawnedObstacles.length).toBeGreaterThan(0);
    expect(first.spawnedPickups.length).toBeGreaterThan(0);

    const initialObstacleIds = new Set(sp.obstacles.map((o) => o.id));
    const initialPickupIds = new Set(sp.pickups.map((p) => p.id));
    const culledObstacleIds = new Set<number>();
    const culledPickupIds = new Set<number>();
    let culledObstacleCount = 0;
    let culledPickupCount = 0;

    for (let playerS = 50; playerS <= 2000; playerS += 50) {
      const u = sp.update(playerS, sectorAtDistance(playerS).index);

      for (const o of u.culledObstacles) {
        expect(o.s).toBeLessThan(playerS - 35 + 1e-9);
        expect(sp.obstacles.includes(o)).toBe(false);
        expect(culledObstacleIds.has(o.id)).toBe(false);
        culledObstacleIds.add(o.id);
        culledObstacleCount++;
      }
      for (const p of u.culledPickups) {
        expect(p.s).toBeLessThan(playerS - 35 + 1e-9);
        expect(sp.pickups.includes(p)).toBe(false);
        expect(culledPickupIds.has(p.id)).toBe(false);
        culledPickupIds.add(p.id);
        culledPickupCount++;
      }

      expectSortedByS(sp.obstacles);
      expectSortedByS(sp.pickups);
      for (const o of sp.obstacles) {
        expect(o.s).toBeGreaterThanOrEqual(playerS - 35 - 1e-9);
        expect(o.s).toBeLessThanOrEqual(playerS + TRACK.spawnAhead + 1e-6);
      }
      for (const p of sp.pickups) {
        expect(p.s).toBeGreaterThanOrEqual(playerS - 35 - 1e-9);
        expect(p.s).toBeLessThanOrEqual(playerS + TRACK.spawnAhead + 1e-6);
      }
    }

    expect(culledObstacleCount).toBeGreaterThan(0);
    expect(culledPickupCount).toBeGreaterThan(0);
    // Everything generated at the start is far behind the player by s=2000.
    for (const id of initialObstacleIds) expect(culledObstacleIds.has(id)).toBe(true);
    for (const id of initialPickupIds) expect(culledPickupIds.has(id)).toBe(true);
    for (const o of sp.obstacles) expect(o.s).toBeGreaterThanOrEqual(2000 - 35 - 1e-9);
    for (const p of sp.pickups) expect(p.s).toBeGreaterThanOrEqual(2000 - 35 - 1e-9);
  });
});

// ---------------------------------------------------------------------------
// PlayerController
// ---------------------------------------------------------------------------

describe('PlayerController', () => {
  it('reset() restores the documented defaults', () => {
    const ctrl = new PlayerController();
    expect(ctrl.s).toBe(0);
    expect(ctrl.lateral).toBe(0);
    expect(ctrl.grounded).toBe(true);
    expect(ctrl.boost).toBe(100);
    expect(ctrl.shield).toBe(PHYSICS.shieldMax);
    expect(ctrl.shield).toBe(3);
    expect(ctrl.invuln).toBe(0);
    expect(ctrl.y).toBe(0);
    expect(ctrl.speed).toBe(PHYSICS.baseSpeed);
    expect(ctrl.jumpHeight).toBe(0);
    expect(ctrl.speedNorm).toBeGreaterThanOrEqual(0);
    expect(ctrl.speedNorm).toBeLessThanOrEqual(1);

    // Dirty the state, then reset to a new start distance.
    ctrl.update(1 / 60, makeInput({ steer: 1, boost: true, jumpPressed: true }), PHYSICS.baseSpeed);
    ctrl.takeHit();
    ctrl.reset(42);
    expect(ctrl.s).toBe(42);
    expect(ctrl.lateral).toBe(0);
    expect(ctrl.grounded).toBe(true);
    expect(ctrl.boost).toBe(100);
    expect(ctrl.shield).toBe(3);
    expect(ctrl.invuln).toBe(0);
    expect(ctrl.y).toBe(0);
  });

  it('steering clamps lateral within the track edge margin and keeps speed sane', () => {
    const ctrl = new PlayerController();
    const limit = TRACK.halfWidth - PHYSICS.playerHalfWidth - 0.35;
    let prevS = ctrl.s;

    for (let i = 0; i < 180; i++) {
      ctrl.update(1 / 60, makeInput({ steer: 1 }), PHYSICS.baseSpeed);
      expect(Number.isFinite(ctrl.lateral)).toBe(true);
      expect(Math.abs(ctrl.lateral)).toBeLessThanOrEqual(limit + 1e-6);
      expect(Number.isFinite(ctrl.speed)).toBe(true);
      expect(ctrl.speed).toBeGreaterThan(0);
      expect(ctrl.s).toBeGreaterThan(prevS);
      prevS = ctrl.s;
    }
    expect(ctrl.lateral).toBeGreaterThan(0);
    expect(ctrl.lateral).toBeGreaterThan(limit - 0.05);
    expect(ctrl.lateral).toBeLessThanOrEqual(limit + 1e-6);

    ctrl.reset(0);
    for (let i = 0; i < 180; i++) {
      ctrl.update(1 / 60, makeInput({ steer: -1 }), PHYSICS.baseSpeed);
      expect(ctrl.lateral).toBeGreaterThanOrEqual(-limit - 1e-6);
    }
    expect(ctrl.lateral).toBeLessThan(0);
    expect(ctrl.lateral).toBeLessThan(-limit + 0.05);
  });

  it('jumps on jumpPressed and lands within 1.2s with an impact', () => {
    const ctrl = new PlayerController();
    ctrl.update(1 / 60, makeInput({ jumpPressed: true }), PHYSICS.baseSpeed);
    expect(ctrl.justJumped).toBe(true);
    expect(ctrl.grounded).toBe(false);
    expect(ctrl.y).toBeGreaterThan(0);
    expect(ctrl.jumpHeight).toBe(ctrl.y);

    const dt = 1 / 60;
    let landedAt = -1;
    let sawJustLanded = false;
    let impact = 0;
    for (let i = 1; i <= 72; i++) {
      ctrl.update(dt, makeInput(), PHYSICS.baseSpeed);
      if (ctrl.justLanded) {
        landedAt = i * dt;
        sawJustLanded = true;
        impact = ctrl.landImpact;
        expect(ctrl.grounded).toBe(true);
        expect(ctrl.y).toBe(0);
        break;
      }
    }
    expect(sawJustLanded).toBe(true);
    expect(landedAt).toBeGreaterThan(0);
    expect(landedAt).toBeLessThanOrEqual(1.2);
    expect(ctrl.grounded).toBe(true);
    expect(ctrl.y).toBe(0);
    expect(impact).toBeGreaterThan(0);
    expect(ctrl.landImpact).toBeGreaterThan(0);

    // One-step flag clears on the next update.
    ctrl.update(dt, makeInput(), PHYSICS.baseSpeed);
    expect(ctrl.justLanded).toBe(false);
    expect(ctrl.grounded).toBe(true);
    expect(ctrl.y).toBe(0);
  });

  it('boost drains the meter, exceeds cruise speed and flags boostingStarted once', () => {
    const ctrl = new PlayerController();
    const base = PHYSICS.baseSpeed;
    const speedNormBefore = ctrl.speedNorm;

    ctrl.update(1 / 60, makeInput({ boost: true }), base);
    expect(ctrl.boosting).toBe(true);
    expect(ctrl.boostingStarted).toBe(true);
    expect(ctrl.boost).toBeLessThan(100);

    ctrl.update(1 / 60, makeInput({ boost: true }), base);
    expect(ctrl.boosting).toBe(true);
    expect(ctrl.boostingStarted).toBe(false);

    for (let i = 2; i < 90; i++) {
      ctrl.update(1 / 60, makeInput({ boost: true }), base);
    }
    expect(ctrl.boosting).toBe(true);
    expect(ctrl.boost).toBeLessThan(100 - 20);
    expect(ctrl.boost).toBeGreaterThan(0);
    expect(ctrl.speed).toBeGreaterThan(base * 1.2);
    expect(ctrl.speed).toBeGreaterThan(base * PHYSICS.boostMultiplier - 1);
    expect(ctrl.speed).toBeLessThanOrEqual(PHYSICS.maxSpeed);
    expect(ctrl.speedNorm).toBeGreaterThan(speedNormBefore);
  });

  it('braking slows the player below base speed without dropping under minSpeed', () => {
    const ctrl = new PlayerController();
    const base = PHYSICS.baseSpeed;
    for (let i = 0; i < 30; i++) {
      ctrl.update(1 / 60, makeInput({ brake: true }), base);
    }
    expect(ctrl.speed).toBeLessThan(base);
    expect(ctrl.speed).toBeGreaterThanOrEqual(PHYSICS.minSpeed);
    expect(Number.isFinite(ctrl.speed)).toBe(true);
  });

  it('takeHit decrements shield, grants invulnerability and respects its window', () => {
    const ctrl = new PlayerController();
    expect(ctrl.takeHit()).toBe(true);
    expect(ctrl.shield).toBe(2);
    expect(ctrl.invuln).toBeGreaterThan(0);
    expect(ctrl.invuln).toBeLessThanOrEqual(PHYSICS.invulnDuration);

    // Immediate second hit is ignored while invulnerable.
    expect(ctrl.takeHit()).toBe(false);
    expect(ctrl.shield).toBe(2);

    // Simulate until invulnerability expires (update clamps dt, so step at 60 Hz).
    const dt = 1 / 60;
    let elapsed = 0;
    let steps = 0;
    while (ctrl.invuln > 0 && steps < 150) {
      ctrl.update(dt, makeInput(), PHYSICS.baseSpeed);
      elapsed += dt;
      steps++;
    }
    expect(ctrl.invuln).toBe(0);
    expect(elapsed).toBeGreaterThanOrEqual(PHYSICS.invulnDuration - 0.02);
    expect(elapsed).toBeLessThanOrEqual(PHYSICS.invulnDuration + 0.1);

    // Now vulnerable again.
    expect(ctrl.takeHit()).toBe(true);
    expect(ctrl.shield).toBe(1);
    ctrl.invuln = 0;
    expect(ctrl.takeHit()).toBe(true);
    expect(ctrl.shield).toBe(0);
    ctrl.invuln = 0;
    expect(ctrl.takeHit()).toBe(false);
    expect(ctrl.shield).toBe(0);
  });

  it('addShield refuses at max and restores a missing pip otherwise', () => {
    const ctrl = new PlayerController();
    expect(ctrl.addShield(1)).toBe(false);
    expect(ctrl.shield).toBe(PHYSICS.shieldMax);
    expect(ctrl.takeHit()).toBe(true);
    expect(ctrl.shield).toBe(2);
    expect(ctrl.addShield(1)).toBe(true);
    expect(ctrl.shield).toBe(3);
    expect(ctrl.addShield(1)).toBe(false);
    expect(ctrl.shield).toBe(3);
  });

  it('addBoost adds and clamps to 100', () => {
    const ctrl = new PlayerController();
    ctrl.boost = 20;
    ctrl.addBoost(PHYSICS.cellBoostGain);
    expect(ctrl.boost).toBe(20 + PHYSICS.cellBoostGain);
    ctrl.boost = 90;
    ctrl.addBoost(50);
    expect(ctrl.boost).toBe(100);
    ctrl.addBoost(1000);
    expect(ctrl.boost).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Collision
// ---------------------------------------------------------------------------

describe('resolveCollisions', () => {
  it('hits a pylon in the player lane, flagging it hit and passed', () => {
    const pylon = makeObstacle({ id: 1, kind: 'pylon', s: 10, lateral: 0 });
    const out = resolveCollisions(playerAt(12, 0), [pylon], [], 8, 12);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]).toBe(pylon);
    expect(out.nearMisses).toHaveLength(0);
    expect(out.cleanHops).toHaveLength(0);
    expect(pylon.hit).toBe(true);
    expect(pylon.passed).toBe(true);
  });

  it('does not hit a pylon when passing three meters away', () => {
    const pylon = makeObstacle({ id: 2, kind: 'pylon', s: 10, lateral: 0 });
    const out = resolveCollisions(playerAt(12, 3.0), [pylon], [], 8, 12);
    expect(out.hits).toHaveLength(0);
    expect(pylon.hit).toBe(false);
  });

  it('reports a near miss once for a close lateral pass', () => {
    const pylon = makeObstacle({ id: 3, kind: 'pylon', s: 10, lateral: 0 });
    // edgeGap = 1.95 - 0.85 - 0.6 = 0.5m.
    const first = resolveCollisions(playerAt(12, 1.95), [pylon], [], 8, 12);
    expect(first.hits).toHaveLength(0);
    expect(first.nearMisses).toHaveLength(1);
    expect(first.nearMisses[0]).toBe(pylon);
    expect(pylon.nearMissed).toBe(true);
    expect(pylon.hit).toBe(false);
    expect(pylon.passed).toBe(true);

    const second = resolveCollisions(playerAt(12, 1.95), [pylon], [], 11.5, 12);
    expect(second.hits).toHaveLength(0);
    expect(second.nearMisses).toHaveLength(0);
    expect(second.cleanHops).toHaveLength(0);
    expect(second.pickups).toHaveLength(0);
  });

  it('hits a barricade at ground level but clean-hops it when high enough', () => {
    const groundBarricade = makeObstacle({ id: 4, kind: 'barricade', s: 10, lateral: 0 });
    const grounded = resolveCollisions(playerAt(12, 0, 0), [groundBarricade], [], 8, 12);
    expect(grounded.hits).toHaveLength(1);
    expect(grounded.hits[0]).toBe(groundBarricade);
    expect(groundBarricade.hit).toBe(true);
    expect(groundBarricade.passed).toBe(true);

    const jumpedBarricade = makeObstacle({ id: 5, kind: 'barricade', s: 10, lateral: 0 });
    const airborne = resolveCollisions(playerAt(12, 0, 1.2), [jumpedBarricade], [], 8, 12);
    expect(airborne.hits).toHaveLength(0);
    expect(airborne.cleanHops).toHaveLength(1);
    expect(airborne.cleanHops[0]).toBe(jumpedBarricade);
    expect(jumpedBarricade.hopped).toBe(true);
    expect(jumpedBarricade.hit).toBe(false);
    expect(jumpedBarricade.passed).toBe(true);
  });

  it('collects a shard once when swept in the player lane', () => {
    const shard = makePickup('shard', 6, 11, 0);
    const first = resolveCollisions(playerAt(12, 0), [], [shard], 8, 12);
    expect(first.pickups).toHaveLength(1);
    expect(first.pickups[0]).toBe(shard);
    expect(shard.collected).toBe(true);

    const second = resolveCollisions(playerAt(12, 0), [], [shard], 11.5, 12);
    expect(second.pickups).toHaveLength(0);
  });

  it('does not collect a cell outside the player lateral reach', () => {
    const cell = makePickup('cell', 7, 11, 3.5);
    const out = resolveCollisions(playerAt(12, 0), [], [cell], 8, 12);
    expect(out.pickups).toHaveLength(0);
    expect(cell.collected).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// RunSimulation
// ---------------------------------------------------------------------------

type HitEvent = Extract<SimEvent, { type: 'hit' }>;
type ShardEvent = Extract<SimEvent, { type: 'shard' }>;
type GateEvent = Extract<SimEvent, { type: 'gate' }>;

function hitEvents(events: SimEvent[]): HitEvent[] {
  return events.filter((e): e is HitEvent => e.type === 'hit');
}

describe('RunSimulation', () => {
  it('initialises a fresh run at sector 0 with zeroed stats and items ahead', () => {
    const sim = new RunSimulation({ seed: 42 });
    expect(sim.sectorIndex).toBe(0);
    expect(sim.over).toBe(false);
    expect(sim.score.score).toBe(0);
    expect(Math.abs(sim.player.s)).toBeLessThan(0.01);
    expect(sim.player.shield).toBe(PHYSICS.shieldMax);
    expect(sim.stats()).toMatchObject({
      score: 0,
      distance: 0,
      shards: 0,
      nearMisses: 0,
      cleanHops: 0,
      gates: 0,
      hits: 0,
      sector: 0,
      duration: 0,
    });
    expect(sim.spawner.obstacles.length).toBeGreaterThan(0);
    expect(sim.spawner.obstacles.some((o) => o.s > sim.player.s)).toBe(true);
    expect(sim.themeIndex).toBe(0);
    expect(sim.drainEvents()).toEqual([]);
  });

  it('reset() returns to a clean state at the requested start sector', () => {
    const sim = new RunSimulation({ seed: 9, attract: true });
    for (let i = 0; i < 60; i++) sim.step(1 / 60, makeInput());
    expect(sim.score.score).toBeGreaterThan(0);
    expect(sim.score.distance).toBeGreaterThan(0);

    sim.reset({ seed: 42, startSector: 2 });
    expect(sim.sectorIndex).toBe(2);
    expect(sim.themeIndex).toBe(2);
    expect(sim.over).toBe(false);
    expect(sim.attract).toBe(false);
    expect(sim.score.score).toBe(0);
    expect(sim.stats().distance).toBe(0);
    expect(sim.stats().sector).toBe(2);
    expect(sim.events).toEqual([]);
    expect(sim.player.s).toBeCloseTo(sectorStartDistance(2), 0);
    expect(sim.player.shield).toBe(PHYSICS.shieldMax);
    expect(sim.spawner.obstacles.some((o) => o.s > sim.player.s)).toBe(true);
  });

  it('attract mode drives safely for 2 seconds without ending the run', () => {
    const sim = new RunSimulation({ seed: 42, attract: true });
    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) sim.step(dt, makeInput());

    expect(sim.over).toBe(false);
    expect(sim.player.shield).toBe(PHYSICS.shieldMax);
    const st = sim.stats();
    expect(sim.player.s).toBeGreaterThan(30);
    expect(st.distance).toBeGreaterThan(0);
    expect(st.score).toBeGreaterThan(0);
    expect(sim.drainEvents().some((e) => e.type === 'hit')).toBe(false);
  });

  it('takes three hits to end the run, honouring invulnerability, then freezes', () => {
    const sim = new RunSimulation({ seed: 42 });
    const lane = sim.player.lateral;
    let nextId = 900001;
    const placePylon = () => {
      sim.spawner.obstacles.length = 0;
      sim.spawner.pickups.length = 0;
      const o = makeObstacle({ id: nextId++, kind: 'pylon', s: sim.player.s + 0.5, lateral: lane });
      sim.spawner.obstacles.push(o);
      return o;
    };
    const dt = 1 / 60;

    // First hit: shield 3 -> 2.
    placePylon();
    sim.step(dt, makeInput());
    let hits = hitEvents(sim.drainEvents());
    expect(hits).toHaveLength(1);
    expect(hits[0].obstacle.id).toBe(900001);
    expect(hits[0].shield).toBe(2);
    expect(hits[0].fatal).toBe(false);
    expect(sim.player.shield).toBe(2);
    expect(sim.player.invuln).toBeGreaterThan(0);
    expect(sim.over).toBe(false);
    expect(sim.stats().hits).toBe(1);

    // Immediate follow-up while invulnerable: collision runs but no damage.
    const blocked = placePylon();
    sim.step(dt, makeInput());
    expect(blocked.passed).toBe(true);
    expect(hitEvents(sim.drainEvents())).toHaveLength(0);
    expect(sim.player.shield).toBe(2);
    expect(sim.over).toBe(false);
    expect(sim.stats().hits).toBe(1);

    // Second hit: shield 2 -> 1.
    sim.player.invuln = 0;
    placePylon();
    sim.step(dt, makeInput());
    hits = hitEvents(sim.drainEvents());
    expect(hits).toHaveLength(1);
    expect(hits[0].shield).toBe(1);
    expect(hits[0].fatal).toBe(false);
    expect(sim.player.shield).toBe(1);
    expect(sim.over).toBe(false);
    expect(sim.stats().hits).toBe(2);

    // Third hit: shield 1 -> 0, fatal.
    sim.player.invuln = 0;
    placePylon();
    sim.step(dt, makeInput());
    hits = hitEvents(sim.drainEvents());
    expect(hits).toHaveLength(1);
    expect(hits[0].shield).toBe(0);
    expect(hits[0].fatal).toBe(true);
    expect(sim.player.shield).toBe(0);
    expect(sim.over).toBe(true);
    expect(sim.stats().hits).toBe(3);
    expect(sim.stats().gates).toBe(0);

    // Once over, further steps do nothing.
    const sBefore = sim.player.s;
    const scoreBefore = sim.score.score;
    const distanceBefore = sim.score.distance;
    sim.step(dt, makeInput({ steer: 1, boost: true }));
    sim.step(dt, makeInput({ jumpPressed: true }));
    expect(sim.player.s).toBe(sBefore);
    expect(sim.score.score).toBe(scoreBefore);
    expect(sim.score.distance).toBe(distanceBefore);
    expect(sim.drainEvents()).toEqual([]);
  });

  it('attract mode never loses shield or ends the run through obstacles', () => {
    const sim = new RunSimulation({ seed: 42, attract: true });
    const lane = sim.player.lateral;
    const dt = 1 / 60;
    for (let i = 0; i < 4; i++) {
      sim.player.invuln = 0;
      sim.spawner.obstacles.length = 0;
      sim.spawner.pickups.length = 0;
      const o = makeObstacle({
        id: 910000 + i,
        kind: 'pylon',
        s: sim.player.s + 0.5,
        lateral: lane,
      });
      sim.spawner.obstacles.push(o);
      sim.step(dt, makeInput());
      const evs = sim.drainEvents();
      expect(o.passed).toBe(true); // collision really crossed it
      expect(evs.some((e) => e.type === 'hit')).toBe(false);
      expect(sim.player.shield).toBe(PHYSICS.shieldMax);
      expect(sim.over).toBe(false);
      expect(sim.stats().hits).toBe(0);
    }
  });

  it('crosses sector 1 with gate and sector events', () => {
    const sim = new RunSimulation({ seed: 7, startSector: 0 });
    sim.spawner.obstacles.length = 0;
    sim.spawner.pickups.length = 0;

    const boundary = sectorStartDistance(1);
    expect(boundary).toBe(1050);
    // Teleport just short of the boundary; unit-testing the transition.
    sim.player.s = boundary - 1;
    sim.player.prevS = boundary - 1;

    sim.step(1 / 30, makeInput());
    expect(sim.player.s).toBeGreaterThan(boundary);
    expect(sim.sectorIndex).toBe(1);
    expect(sim.themeIndex).toBe(1);
    expect(sim.stats().gates).toBeGreaterThanOrEqual(1);
    expect(sim.stats().sector).toBe(1);

    const evs = sim.drainEvents();
    const gates = evs.filter((e): e is GateEvent => e.type === 'gate');
    const gate = gates.find((e) => e.sector === 1);
    expect(gate).toBeDefined();
    const sectorEv = evs.find((e) => e.type === 'sector');
    expect(sectorEv).toBeDefined();
    expect(sectorEv && sectorEv.type === 'sector' ? sectorEv.sector : -1).toBe(1);
    expect(sim.drainEvents()).toEqual([]);
  });

  it('collects a placed shard and emits a shard event that drainEvents clears', () => {
    const sim = new RunSimulation({ seed: 42 });
    sim.spawner.obstacles.length = 0;
    sim.spawner.pickups.length = 0;

    const shard: PickupDef = {
      id: 900002,
      kind: 'shard',
      s: sim.player.s + 0.4,
      lateral: sim.player.lateral,
      y: 1.15,
      collected: false,
    };
    sim.spawner.pickups.push(shard);

    sim.step(1 / 60, makeInput());
    expect(shard.collected).toBe(true);
    expect(sim.score.shards).toBe(1);
    expect(sim.events.length).toBeGreaterThan(0);

    const evs = sim.drainEvents();
    const shardEvents = evs.filter((e): e is ShardEvent => e.type === 'shard');
    expect(shardEvents).toHaveLength(1);
    expect(shardEvents[0].pickup.id).toBe(900002);
    expect(shardEvents[0].event.kind).toBe('shard');
    expect(shardEvents[0].event.points).toBeGreaterThan(0);
    expect(sim.events).toEqual([]);
    expect(sim.drainEvents()).toEqual([]);
  });

  it('emits a jump event on the step jumpPressed is set', () => {
    const sim = new RunSimulation({ seed: 42, attract: true });
    sim.spawner.obstacles.length = 0;
    sim.spawner.pickups.length = 0;

    sim.step(1 / 60, makeInput({ jumpPressed: true }));
    const evs = sim.drainEvents();
    expect(evs.some((e) => e.type === 'jump')).toBe(true);
    expect(sim.player.justJumped).toBe(true);
    expect(sim.player.grounded).toBe(false);
    expect(sim.player.y).toBeGreaterThan(0);
  });
});
