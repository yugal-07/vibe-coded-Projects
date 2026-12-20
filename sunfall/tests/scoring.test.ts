import { describe, expect, it } from 'vitest';
import { RESULT_RANKS, SCORING } from '../src/core/config';
import { ScoreTracker, rankForScore } from '../src/core/scoring';

function expectFreshTracker(t: ScoreTracker): void {
  expect(t.score).toBe(0);
  expect(t.distance).toBe(0);
  expect(t.shards).toBe(0);
  expect(t.nearMisses).toBe(0);
  expect(t.cleanHops).toBe(0);
  expect(t.gates).toBe(0);
  expect(t.hits).toBe(0);
  expect(t.topSpeed).toBe(0);
  expect(t.maxChain).toBe(0);
  expect(t.maxMultiplier).toBe(1);
  expect(t.duration).toBe(0);
  expect(t.chain).toBe(0);
  expect(t.chainTimer).toBe(0);
  expect(t.multiplier).toBe(1);
  expect(t.comboRatio).toBe(0);
}

function trackerWithShards(n: number): ScoreTracker {
  const t = new ScoreTracker();
  for (let i = 0; i < n; i++) t.pickupShard();
  return t;
}

describe('ScoreTracker initial state', () => {
  it('starts with all documented defaults', () => {
    expectFreshTracker(new ScoreTracker());
  });

  it('defaults snapshot sector to 0', () => {
    const t = new ScoreTracker();
    expect(t.snapshot().sector).toBe(0);
    expect(t.snapshot(4).sector).toBe(4);
  });
});

describe('update()', () => {
  it('accumulates duration, distance and unscaled distance score, and tracks speed', () => {
    const t = new ScoreTracker();
    t.update(0.5, 10, 20);
    expect(t.duration).toBe(0.5);
    expect(t.distance).toBe(10);
    expect(t.score).toBeCloseTo(10 * SCORING.distancePerMeter, 10);
    expect(t.topSpeed).toBe(20);
    expect(t.chainTimer).toBe(0);

    t.update(0.25, 4.5, 30);
    expect(t.duration).toBeCloseTo(0.75, 10);
    expect(t.distance).toBeCloseTo(14.5, 10);
    expect(t.score).toBeCloseTo(14.5 * SCORING.distancePerMeter, 10);
    expect(t.topSpeed).toBe(30);
  });

  it('does not multiply distance score by the chain multiplier', () => {
    const t = trackerWithShards(8);
    expect(t.multiplier).toBe(2);
    const before = t.score;

    t.update(0.5, 100, 40);
    expect(t.score - before).toBeCloseTo(100 * SCORING.distancePerMeter, 10);
    expect(t.chain).toBe(8);
    expect(t.chainTimer).toBeCloseTo(3.5, 10);
    expect(t.multiplier).toBe(2);
  });

  it('ignores dt <= 0 entirely, including timers and speed', () => {
    const t = trackerWithShards(8);
    t.update(1.5, 10, 25);
    const before = {
      score: t.score,
      distance: t.distance,
      duration: t.duration,
      topSpeed: t.topSpeed,
      chain: t.chain,
      chainTimer: t.chainTimer,
      multiplier: t.multiplier,
    };

    t.update(0, 100, 99);
    t.update(-1, 100, 99);
    t.update(-0.0001, 50, 99);

    expect(t.score).toBe(before.score);
    expect(t.distance).toBe(before.distance);
    expect(t.duration).toBe(before.duration);
    expect(t.topSpeed).toBe(before.topSpeed);
    expect(t.chain).toBe(before.chain);
    expect(t.chainTimer).toBe(before.chainTimer);
    expect(t.multiplier).toBe(before.multiplier);
  });

  it('clamps negative distanceDelta to zero but still advances duration and speed', () => {
    const t = new ScoreTracker();
    t.update(0.5, -50, 12);
    expect(t.duration).toBe(0.5);
    expect(t.distance).toBe(0);
    expect(t.score).toBe(0);
    expect(t.topSpeed).toBe(12);

    t.update(0.25, 5, 10);
    t.update(0.25, -1, 10);
    expect(t.duration).toBe(1);
    expect(t.distance).toBe(5);
    expect(t.score).toBeCloseTo(5 * SCORING.distancePerMeter, 10);
  });

  it('tracks topSpeed as a running maximum', () => {
    const t = new ScoreTracker();
    t.update(0.1, 0, 20);
    t.update(0.1, 0, 10);
    t.update(0.1, 0, 35);
    t.update(0.1, 0, 5);
    expect(t.topSpeed).toBe(35);

    const t2 = new ScoreTracker();
    t2.update(1, 0, -10);
    expect(t2.topSpeed).toBe(0);
    t2.update(1, 0, 0);
    expect(t2.topSpeed).toBe(0);
    expect(t2.duration).toBe(2);
  });
});

describe('pickupShard() and multiplier tiers', () => {
  it('awards base shard points, increments shards, chain and resets chainTimer', () => {
    const t = new ScoreTracker();
    const ev = t.pickupShard();
    expect(ev).toEqual({ kind: 'shard', points: 25, label: 'SHARD', chain: 0, multiplier: 1 });
    expect(t.score).toBe(25);
    expect(t.shards).toBe(1);
    expect(t.chain).toBe(1);
    expect(t.chainTimer).toBe(SCORING.chainTimerMax);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(1);
    expect(t.maxMultiplier).toBe(1);
    expect(t.nearMisses).toBe(0);
    expect(t.cleanHops).toBe(0);
    expect(t.gates).toBe(0);
    expect(t.hits).toBe(0);
  });

  it('keeps x1 through chain 7 and increases to x2 at chain 8', () => {
    const t = new ScoreTracker();
    for (let i = 1; i <= 7; i++) {
      const ev = t.pickupShard();
      expect(ev).toEqual({ kind: 'shard', points: 25, label: 'SHARD', chain: i - 1, multiplier: 1 });
      expect(t.chain).toBe(i);
      expect(t.multiplier).toBe(1);
    }
    expect(t.score).toBe(175);
    expect(t.maxChain).toBe(7);
    expect(t.maxMultiplier).toBe(1);

    // Points use the multiplier from before the chain increment.
    const eighth = t.pickupShard();
    expect(eighth).toEqual({ kind: 'shard', points: 25, label: 'SHARD', chain: 7, multiplier: 1 });
    expect(t.chain).toBe(8);
    expect(t.shards).toBe(8);
    expect(t.multiplier).toBe(2);
    expect(t.maxChain).toBe(8);
    expect(t.maxMultiplier).toBe(2);
    expect(t.score).toBe(200);

    const ninth = t.pickupShard();
    expect(ninth).toEqual({ kind: 'shard', points: 50, label: 'SHARD', chain: 8, multiplier: 2 });
    expect(t.chain).toBe(9);
    expect(t.multiplier).toBe(2);
    expect(t.score).toBe(250);
  });

  it('follows 1 + floor(chain / 8), stepping through 2, 3, ... 9, 10 and capping at x10', () => {
    const t = new ScoreTracker();
    const expectedMultiplierAt = (chain: number): number => Math.min(10, 1 + Math.floor(chain / 8));
    const checkpoints: Record<number, number> = {};
    let expectedScore = 0;

    for (let i = 1; i <= 100; i++) {
      const preChain = i - 1;
      const preMult = expectedMultiplierAt(preChain);
      const ev = t.pickupShard();
      expectedScore += 25 * preMult;

      expect(ev).toEqual({
        kind: 'shard',
        points: 25 * preMult,
        label: 'SHARD',
        chain: preChain,
        multiplier: preMult,
      });
      expect(t.chain).toBe(i);
      expect(t.shards).toBe(i);
      expect(t.score).toBe(expectedScore);
      expect(t.multiplier).toBe(expectedMultiplierAt(i));
      expect(t.maxChain).toBe(i);
      expect(t.maxMultiplier).toBe(expectedMultiplierAt(i));
      expect(t.multiplier).toBeLessThanOrEqual(10);
      expect(t.maxMultiplier).toBeLessThanOrEqual(10);

      if ([8, 16, 64, 72, 80, 100].includes(i)) checkpoints[i] = t.multiplier;
    }

    expect(checkpoints).toEqual({ 8: 2, 16: 3, 64: 9, 72: 10, 80: 10, 100: 10 });
  });

  it('never lets multiplier exceed x10 on other chain pickups', () => {
    const t = new ScoreTracker();
    for (let i = 0; i < 20; i++) t.passGate(); // chain 80 -> capped x10
    expect(t.chain).toBe(80);
    expect(t.multiplier).toBe(10);
    expect(t.maxMultiplier).toBe(10);

    const ev = t.passGate();
    expect(ev).toEqual({
      kind: 'gate',
      points: 3000,
      label: 'SECTOR GATE',
      chain: 80,
      multiplier: 10,
    });
    expect(t.chain).toBe(84);
    expect(t.multiplier).toBe(10);
    expect(t.maxMultiplier).toBe(10);
    expect(t.maxChain).toBe(84);
  });

  it('resets a partially drained chainTimer on pickup', () => {
    const t = new ScoreTracker();
    t.pickupShard();
    t.update(1.5, 0, 0);
    expect(t.chainTimer).toBeCloseTo(2.5, 10);

    t.pickupShard();
    expect(t.chainTimer).toBe(4);
  });
});

describe('nearMiss()', () => {
  it('awards 60 base points, tracks nearMisses and adds 3 chain', () => {
    const t = new ScoreTracker();
    const ev = t.nearMiss();
    expect(ev).toEqual({ kind: 'nearMiss', points: 60, label: 'NEAR MISS', chain: 0, multiplier: 1 });
    expect(t.score).toBe(60);
    expect(t.nearMisses).toBe(1);
    expect(t.chain).toBe(3);
    expect(t.chainTimer).toBe(SCORING.chainTimerMax);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(3);
    expect(t.shards).toBe(0);
    expect(t.cleanHops).toBe(0);
    expect(t.gates).toBe(0);
  });

  it('applies the pre-chain multiplier at chain 7 and reaches x2 afterwards', () => {
    const t = trackerWithShards(7);
    expect(t.chain).toBe(7);
    expect(t.multiplier).toBe(1);

    const ev = t.nearMiss();
    expect(ev).toEqual({ kind: 'nearMiss', points: 60, label: 'NEAR MISS', chain: 7, multiplier: 1 });
    expect(t.nearMisses).toBe(1);
    expect(t.chain).toBe(10);
    expect(t.multiplier).toBe(2);
    expect(t.maxChain).toBe(10);
    expect(t.maxMultiplier).toBe(2);
    expect(t.score).toBe(175 + 60);
    expect(t.chainTimer).toBe(4);

    // Next near miss at chain 10 uses x2.
    const next = t.nearMiss();
    expect(next).toEqual({ kind: 'nearMiss', points: 120, label: 'NEAR MISS', chain: 10, multiplier: 2 });
    expect(t.chain).toBe(13);
    expect(t.multiplier).toBe(2);
    expect(t.nearMisses).toBe(2);
  });
});

describe('cleanHop()', () => {
  it('awards 35 base points, tracks cleanHops and adds 2 chain', () => {
    const t = new ScoreTracker();
    const ev = t.cleanHop();
    expect(ev).toEqual({ kind: 'cleanHop', points: 35, label: 'CLEAN HOP', chain: 0, multiplier: 1 });
    expect(t.score).toBe(35);
    expect(t.cleanHops).toBe(1);
    expect(t.chain).toBe(2);
    expect(t.chainTimer).toBe(SCORING.chainTimerMax);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(2);
    expect(t.shards).toBe(0);
    expect(t.nearMisses).toBe(0);
    expect(t.gates).toBe(0);
  });

  it('crosses the x2 threshold from chain 7', () => {
    const t = trackerWithShards(7);
    const ev = t.cleanHop();
    expect(ev).toEqual({ kind: 'cleanHop', points: 35, label: 'CLEAN HOP', chain: 7, multiplier: 1 });
    expect(t.cleanHops).toBe(1);
    expect(t.chain).toBe(9);
    expect(t.multiplier).toBe(2);
    expect(t.maxChain).toBe(9);
    expect(t.maxMultiplier).toBe(2);
  });

  it('uses the current x2 multiplier at chain 8', () => {
    const t = trackerWithShards(8);
    const ev = t.cleanHop();
    expect(ev).toEqual({ kind: 'cleanHop', points: 70, label: 'CLEAN HOP', chain: 8, multiplier: 2 });
    expect(t.chain).toBe(10);
    expect(t.multiplier).toBe(2);
  });
});

describe('passGate()', () => {
  it('awards 300 base points, increments gates and adds 4 chain', () => {
    const t = new ScoreTracker();
    const ev = t.passGate();
    expect(ev).toEqual({ kind: 'gate', points: 300, label: 'SECTOR GATE', chain: 0, multiplier: 1 });
    expect(t.score).toBe(300);
    expect(t.gates).toBe(1);
    expect(t.chain).toBe(4);
    expect(t.chainTimer).toBe(SCORING.chainTimerMax);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(4);
    expect(t.shards).toBe(0);
    expect(t.nearMisses).toBe(0);
    expect(t.cleanHops).toBe(0);
  });

  it('applies the pre-chain multiplier at chain 7', () => {
    const t = trackerWithShards(7);
    const ev = t.passGate();
    expect(ev).toEqual({ kind: 'gate', points: 300, label: 'SECTOR GATE', chain: 7, multiplier: 1 });
    expect(t.gates).toBe(1);
    expect(t.chain).toBe(11);
    expect(t.multiplier).toBe(2);
    expect(t.maxChain).toBe(11);
    expect(t.maxMultiplier).toBe(2);
  });

  it('uses the current x2 multiplier at chain 8', () => {
    const t = trackerWithShards(8);
    const ev = t.passGate();
    expect(ev).toEqual({ kind: 'gate', points: 600, label: 'SECTOR GATE', chain: 8, multiplier: 2 });
    expect(t.chain).toBe(12);
    expect(t.multiplier).toBe(2);
  });
});

describe('pickupCell()', () => {
  it('awards 45 base points, adds 1 chain, and does not increment shards or gates', () => {
    const t = new ScoreTracker();
    const ev = t.pickupCell();
    expect(ev).toEqual({ kind: 'cell', points: 45, label: 'AETHER CELL', chain: 0, multiplier: 1 });
    expect(t.score).toBe(45);
    expect(t.chain).toBe(1);
    expect(t.chainTimer).toBe(SCORING.chainTimerMax);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(1);
    expect(t.shards).toBe(0);
    expect(t.gates).toBe(0);
    expect(t.nearMisses).toBe(0);
    expect(t.cleanHops).toBe(0);
  });

  it('applies the current multiplier at chain 8 without touching shards', () => {
    const t = trackerWithShards(8);
    const ev = t.pickupCell();
    expect(ev).toEqual({ kind: 'cell', points: 90, label: 'AETHER CELL', chain: 8, multiplier: 2 });
    expect(t.chain).toBe(9);
    expect(t.shards).toBe(8);
    expect(t.gates).toBe(0);
    expect(t.multiplier).toBe(2);
  });
});

describe('pickupShield()', () => {
  it('awards 80 base points without changing chain or chainTimer', () => {
    const t = new ScoreTracker();
    const ev = t.pickupShield();
    expect(ev).toEqual({ kind: 'shield', points: 80, label: 'SHIELD CELL', chain: 0, multiplier: 1 });
    expect(t.score).toBe(80);
    expect(t.chain).toBe(0);
    expect(t.chainTimer).toBe(0);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(0);
    expect(t.shards).toBe(0);
    expect(t.hits).toBe(0);
  });

  it('uses the current multiplier and leaves existing chain and timer alone', () => {
    const t = trackerWithShards(8);
    t.update(1, 0, 0);
    expect(t.chainTimer).toBeCloseTo(3, 10);

    const ev = t.pickupShield();
    expect(ev).toEqual({ kind: 'shield', points: 160, label: 'SHIELD CELL', chain: 8, multiplier: 2 });
    expect(t.chain).toBe(8);
    expect(t.chainTimer).toBeCloseTo(3, 10);
    expect(t.multiplier).toBe(2);
    expect(t.maxChain).toBe(8);
    expect(t.maxMultiplier).toBe(2);
    expect(t.shards).toBe(8);
  });
});

describe('chain timer and decay', () => {
  it('counts chainTimer down while > 0 without decaying chain or multiplier', () => {
    const t = trackerWithShards(8);
    expect(t.chainTimer).toBe(4);
    expect(t.comboRatio).toBe(1);

    t.update(1, 0, 0);
    expect(t.chainTimer).toBeCloseTo(3, 10);
    expect(t.comboRatio).toBeCloseTo(0.75, 10);
    expect(t.chain).toBe(8);
    expect(t.multiplier).toBe(2);

    t.update(1.5, 0, 0);
    expect(t.chainTimer).toBeCloseTo(1.5, 10);
    expect(t.comboRatio).toBeCloseTo(0.375, 10);
    expect(t.chain).toBe(8);
    expect(t.multiplier).toBe(2);

    t.update(1.5, 0, 0);
    expect(t.chainTimer).toBe(0);
    expect(t.comboRatio).toBe(0);
    // Decay only begins on the update after the timer empties.
    expect(t.chain).toBe(8);
    expect(t.multiplier).toBe(2);
  });

  it('decays chain at chainDecayPerSec after timer expiry and lowers multiplier', () => {
    const t = trackerWithShards(16); // chain 16, x3
    expect(t.multiplier).toBe(3);
    expect(t.maxMultiplier).toBe(3);
    const scoreBefore = t.score;

    t.update(4, 0, 0);
    expect(t.chainTimer).toBe(0);
    expect(t.chain).toBe(16);
    expect(t.multiplier).toBe(3);

    t.update(0.25, 0, 0); // -1.5 -> 14.5; floor(14.5 / 8) = 1 -> x2
    expect(t.chain).toBeCloseTo(14.5, 10);
    expect(t.multiplier).toBe(2);
    expect(t.maxMultiplier).toBe(3);
    expect(t.maxChain).toBe(16);

    t.update(0.25, 0, 0); // -1.5 -> 13
    expect(t.chain).toBeCloseTo(13, 10);
    expect(t.multiplier).toBe(2);

    t.update(0.25, 0, 0); // -1.5 -> 11.5
    expect(t.chain).toBeCloseTo(11.5, 10);
    expect(t.multiplier).toBe(2);

    t.update(0.25, 0, 0); // -1.5 -> 10
    expect(t.chain).toBeCloseTo(10, 10);
    expect(t.multiplier).toBe(2);

    t.update(0.25, 0, 0); // -1.5 -> 8.5; still x2
    expect(t.chain).toBeCloseTo(8.5, 10);
    expect(t.multiplier).toBe(2);

    t.update(0.125, 0, 0); // -0.75 -> 7.75; floor(7.75 / 8) = 0 -> x1
    expect(t.chain).toBeCloseTo(7.75, 10);
    expect(t.multiplier).toBe(1);
    expect(t.maxMultiplier).toBe(3);
    expect(t.maxChain).toBe(16);
    expect(t.score).toBe(scoreBefore);
  });

  it('clamps decayed chain at 0 and never goes negative', () => {
    const t = trackerWithShards(1);
    t.update(4, 0, 0); // drain timer
    expect(t.chain).toBe(1);
    expect(t.chainTimer).toBe(0);

    t.update(1, 0, 0); // 1 - 6 -> clamped to 0
    expect(t.chain).toBe(0);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(1);
    expect(t.chainTimer).toBe(0);

    t.update(5, 0, 0);
    expect(t.chain).toBe(0);
    expect(t.multiplier).toBe(1);
    expect(t.chainTimer).toBe(0);
    expect(t.duration).toBe(10);
  });

  it('does not apply leftover dt to chain decay when the timer is drained in one frame', () => {
    const t = trackerWithShards(5); // chain 5
    t.update(10, 0, 0);
    expect(t.chainTimer).toBe(0);
    expect(t.chain).toBe(5);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(5);

    t.update(0.5, 0, 0); // -3 -> 2
    expect(t.chain).toBeCloseTo(2, 10);
    expect(t.multiplier).toBe(1);
  });

  it('comboRatio reflects chainTimer / chainTimerMax clamped to 0..1', () => {
    const t = new ScoreTracker();
    expect(t.comboRatio).toBe(0);

    t.chainTimer = SCORING.chainTimerMax;
    expect(t.comboRatio).toBe(1);

    t.chainTimer = SCORING.chainTimerMax / 2;
    expect(t.comboRatio).toBe(0.5);

    t.chainTimer = 1;
    expect(t.comboRatio).toBe(0.25);

    t.chainTimer = 0;
    expect(t.comboRatio).toBe(0);

    t.chainTimer = -3;
    expect(t.comboRatio).toBe(0);

    t.chainTimer = SCORING.chainTimerMax * 2;
    expect(t.comboRatio).toBe(1);
  });

  it('does nothing to chain when update runs at chain 0', () => {
    const t = new ScoreTracker();
    t.update(10, 0, 0);
    expect(t.chain).toBe(0);
    expect(t.chainTimer).toBe(0);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(0);
    expect(t.duration).toBe(10);
  });
});

describe('registerHit()', () => {
  it('resets chain, timer and multiplier, increments hits, keeps max stats and score', () => {
    const t = new ScoreTracker();
    for (let i = 0; i < 16; i++) t.pickupShard(); // chain 16 -> x3
    t.update(1, 10, 42);
    expect(t.chain).toBe(16);
    expect(t.multiplier).toBe(3);
    expect(t.maxChain).toBe(16);
    expect(t.maxMultiplier).toBe(3);
    expect(t.chainTimer).toBeCloseTo(3, 10);

    const scoreBefore = t.score;
    const ev = t.registerHit();
    expect(ev).toEqual({ kind: 'hit', points: 0, label: 'SHIELD HIT', chain: 0, multiplier: 1 });
    expect(t.hits).toBe(1);
    expect(t.chain).toBe(0);
    expect(t.chainTimer).toBe(0);
    expect(t.multiplier).toBe(1);
    expect(t.comboRatio).toBe(0);
    expect(t.score).toBe(scoreBefore);
    expect(t.maxChain).toBe(16);
    expect(t.maxMultiplier).toBe(3);
    expect(t.duration).toBe(1);
    expect(t.distance).toBe(10);
    expect(t.topSpeed).toBe(42);
  });

  it('increments hits on repeated hits and keeps the event shape consistent', () => {
    const t = new ScoreTracker();
    t.pickupShard();
    const first = t.registerHit();
    const second = t.registerHit();
    expect(first).toEqual({ kind: 'hit', points: 0, label: 'SHIELD HIT', chain: 0, multiplier: 1 });
    expect(second).toEqual({ kind: 'hit', points: 0, label: 'SHIELD HIT', chain: 0, multiplier: 1 });
    expect(t.hits).toBe(2);
    expect(t.score).toBe(25);
    expect(t.chain).toBe(0);
    expect(t.chainTimer).toBe(0);
    expect(t.multiplier).toBe(1);
  });

  it('restarts chains from x1 after a hit while preserving maxChain and maxMultiplier', () => {
    const t = trackerWithShards(10); // chain 10 -> x2
    t.registerHit();

    const ev = t.pickupShard();
    expect(ev).toEqual({ kind: 'shard', points: 25, label: 'SHARD', chain: 0, multiplier: 1 });
    expect(t.chain).toBe(1);
    expect(t.multiplier).toBe(1);
    expect(t.maxChain).toBe(10);
    expect(t.maxMultiplier).toBe(2);

    // A long update only drains the timer; the chain is not pushed negative.
    t.update(10, 0, 0);
    expect(t.chain).toBe(1);
    expect(t.multiplier).toBe(1);
  });

  it('allows maxChain and maxMultiplier to grow again after a hit', () => {
    const t = trackerWithShards(10); // maxChain 10, maxMultiplier 2
    t.registerHit();
    for (let i = 0; i < 16; i++) t.pickupShard();
    expect(t.chain).toBe(16);
    expect(t.multiplier).toBe(3);
    expect(t.maxChain).toBe(16);
    expect(t.maxMultiplier).toBe(3);
  });
});

describe('snapshot()', () => {
  it('returns rounded/floored RunStats with counters and sector', () => {
    const t = new ScoreTracker();
    t.update(1.25, 10.4, 32.5);
    t.pickupShard();
    t.pickupShard();
    t.pickupShard();

    expect(t.snapshot(2)).toEqual({
      score: 90,
      distance: 10,
      shards: 3,
      nearMisses: 0,
      cleanHops: 0,
      gates: 0,
      hits: 0,
      topSpeed: 32.5,
      maxChain: 3,
      maxMultiplier: 1,
      sector: 2,
      duration: 1.25,
    });
  });

  it('reports counters from all gameplay events', () => {
    const t = new ScoreTracker();
    t.pickupShard(); // score 25, chain 1, x1
    t.nearMiss(); // +60, chain 4, x1
    t.cleanHop(); // +35, chain 6, x1
    t.passGate(); // +300, chain 10, x2
    t.pickupCell(); // +90, chain 11, x2
    t.pickupShield(); // +160, no chain
    t.registerHit(); // reset chain
    t.update(0.5, 2.7, 55.5); // +3.78 distance score

    expect(t.snapshot(1)).toEqual({
      score: 674,
      distance: 2,
      shards: 1,
      nearMisses: 1,
      cleanHops: 1,
      gates: 1,
      hits: 1,
      topSpeed: 55.5,
      maxChain: 11,
      maxMultiplier: 2,
      sector: 1,
      duration: 0.5,
    });
  });

  it('rounds score and floors distance and maxChain', () => {
    const t = new ScoreTracker();
    t.score = 10.5;
    t.distance = 7.99;
    t.maxChain = 5.9;
    let stats = t.snapshot();
    expect(stats.score).toBe(11);
    expect(stats.distance).toBe(7);
    expect(stats.maxChain).toBe(5);

    t.score = 10.49;
    t.distance = 8;
    t.maxChain = 6;
    stats = t.snapshot();
    expect(stats.score).toBe(10);
    expect(stats.distance).toBe(8);
    expect(stats.maxChain).toBe(6);
  });

  it('uses the raw score rounding (not chain state) and leaves duration/topSpeed unrounded', () => {
    const t = new ScoreTracker();
    t.score = 123.456;
    t.distance = 99.999;
    t.duration = 12.345;
    t.topSpeed = 71.25;
    const stats = t.snapshot();
    expect(stats.score).toBe(123);
    expect(stats.distance).toBe(99);
    expect(stats.duration).toBe(12.345);
    expect(stats.topSpeed).toBe(71.25);
  });
});

describe('grade() and rankForScore()', () => {
  const cases: Array<{ score: number; grade: string; title: string; color: string }> = [
    { score: -1, grade: 'D', title: 'NOVICE', color: '#8a7a66' },
    { score: 0, grade: 'D', title: 'NOVICE', color: '#8a7a66' },
    { score: 2199.99, grade: 'D', title: 'NOVICE', color: '#8a7a66' },
    { score: 2200, grade: 'C', title: 'WAYFARER', color: '#6e7f4e' },
    { score: 6499.99, grade: 'C', title: 'WAYFARER', color: '#6e7f4e' },
    { score: 6500, grade: 'B', title: 'RELIC RUNNER', color: '#3e8e6e' },
    { score: 14999.99, grade: 'B', title: 'RELIC RUNNER', color: '#3e8e6e' },
    { score: 15000, grade: 'A', title: 'TEMPLE BREAKER', color: '#c98a2e' },
    { score: 29999.99, grade: 'A', title: 'TEMPLE BREAKER', color: '#c98a2e' },
    { score: 30000, grade: 'S', title: 'SUNBORN', color: '#b8502e' },
    { score: 1_000_000, grade: 'S', title: 'SUNBORN', color: '#b8502e' },
  ];

  it('rankForScore returns the expected rank at every boundary', () => {
    for (const c of cases) {
      expect(rankForScore(c.score)).toEqual({ grade: c.grade, title: c.title, color: c.color });
    }
  });

  it('rankForScore agrees with RESULT_RANKS mins', () => {
    for (const row of RESULT_RANKS) {
      expect(rankForScore(row.min)).toEqual({ grade: row.grade, title: row.title, color: row.color });
      if (row.min > 0) {
        expect(rankForScore(row.min - 0.01)).not.toEqual({
          grade: row.grade,
          title: row.title,
          color: row.color,
        });
      }
    }
  });

  it('grade() matches rankForScore across a range of tracker scores', () => {
    const scores = [0, 100, 2199, 2200, 2500, 6499, 6500, 10000, 14999, 15000, 20000, 29999, 30000, 35000, 123456];
    for (const score of scores) {
      const t = new ScoreTracker();
      t.score = score;
      const info = t.grade();
      expect(info).toEqual(rankForScore(score));
      const expected = RESULT_RANKS.find((r) => score >= r.min);
      expect(expected).toBeDefined();
      expect(info).toEqual({ grade: expected!.grade, title: expected!.title, color: expected!.color });
    }
  });

  it('grade() is updated by gameplay pickups crossing a threshold', () => {
    const t = new ScoreTracker();
    expect(t.grade().grade).toBe('D');

    // 74 gates * 300 = 22200 (multipliers only raise it) would cross C; do it stepwise.
    let safety = 0;
    while (t.score < 2200 && safety < 1000) {
      t.passGate();
      safety++;
    }
    expect(t.score).toBeGreaterThanOrEqual(2200);
    expect(t.grade().grade).toBe(rankForScore(t.score).grade);
    expect(t.grade().grade).not.toBe('D');
  });

  it('grades on the raw score while snapshot() rounds it', () => {
    const t = new ScoreTracker();
    t.score = 2199.7;
    expect(t.grade().grade).toBe('D');
    expect(rankForScore(2199.7).grade).toBe('D');
    expect(t.snapshot().score).toBe(2200);
  });
});

describe('reset()', () => {
  it('clears every field back to initial defaults', () => {
    const t = new ScoreTracker();
    t.update(2, 100, 88);
    for (let i = 0; i < 16; i++) t.pickupShard();
    t.nearMiss();
    t.cleanHop();
    t.passGate();
    t.pickupCell();
    t.pickupShield();
    t.registerHit();
    t.update(1, 25, 91);
    t.pickupShard();
    t.update(0.5, 5, 50);

    expect(t.score).toBeGreaterThan(0);
    expect(t.distance).toBeGreaterThan(0);
    expect(t.maxChain).toBeGreaterThan(0);
    expect(t.maxMultiplier).toBeGreaterThan(1);
    expect(t.hits).toBeGreaterThan(0);
    expect(t.gates).toBeGreaterThan(0);
    expect(t.duration).toBeGreaterThan(0);
    expect(t.topSpeed).toBeGreaterThan(0);
    expect(t.chainTimer).toBeGreaterThan(0);

    t.reset();
    expectFreshTracker(t);
    expect(t.snapshot()).toEqual({
      score: 0,
      distance: 0,
      shards: 0,
      nearMisses: 0,
      cleanHops: 0,
      gates: 0,
      hits: 0,
      topSpeed: 0,
      maxChain: 0,
      maxMultiplier: 1,
      sector: 0,
      duration: 0,
    });
    expect(t.grade().grade).toBe('D');

    // Scoring restarts cleanly from x1.
    const ev = t.pickupShard();
    expect(ev).toEqual({ kind: 'shard', points: 25, label: 'SHARD', chain: 0, multiplier: 1 });
    expect(t.score).toBe(25);
    expect(t.shards).toBe(1);
    expect(t.chain).toBe(1);
  });
});
