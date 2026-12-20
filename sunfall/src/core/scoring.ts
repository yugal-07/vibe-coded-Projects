// Pure scoring, chain/multiplier and rank system. No DOM, no Three.js.
import { RESULT_RANKS, SCORING } from './config';
import type { RankInfo, RunStats, ScoreEvent } from './types';

export class ScoreTracker {
  score = 0;
  distance = 0;
  shards = 0;
  nearMisses = 0;
  cleanHops = 0;
  gates = 0;
  hits = 0;
  topSpeed = 0;
  maxChain = 0;
  maxMultiplier = 1;
  duration = 0;
  chain = 0;
  chainTimer = 0;
  multiplier = 1;

  reset(): void {
    this.score = 0;
    this.distance = 0;
    this.shards = 0;
    this.nearMisses = 0;
    this.cleanHops = 0;
    this.gates = 0;
    this.hits = 0;
    this.topSpeed = 0;
    this.maxChain = 0;
    this.maxMultiplier = 1;
    this.duration = 0;
    this.chain = 0;
    this.chainTimer = 0;
    this.multiplier = 1;
  }

  /** Fraction of chain-timer remaining, 0..1, for the HUD chain bar. */
  get comboRatio(): number {
    return Math.max(0, Math.min(1, this.chainTimer / SCORING.chainTimerMax));
  }

  private recomputeMultiplier(): void {
    this.multiplier = Math.max(
      1,
      Math.min(SCORING.maxMultiplier, 1 + Math.floor(this.chain / SCORING.chainPerMultiplier)),
    );
    if (this.multiplier > this.maxMultiplier) this.maxMultiplier = this.multiplier;
    if (this.chain > this.maxChain) this.maxChain = this.chain;
  }

  private addChain(amount: number): void {
    this.chain += amount;
    this.chainTimer = SCORING.chainTimerMax;
    this.recomputeMultiplier();
  }

  private award(kind: ScoreEvent['kind'], basePoints: number, label: string): ScoreEvent {
    const points = Math.round(basePoints * this.multiplier);
    this.score += points;
    return { kind, points, label, chain: this.chain, multiplier: this.multiplier };
  }

  /** Advance timers, distance and distance score. Speed is m/s (for stats only). */
  update(dt: number, distanceDelta: number, speed: number): void {
    if (dt <= 0) return;
    this.duration += dt;
    this.distance += Math.max(0, distanceDelta);
    this.score += Math.max(0, distanceDelta) * SCORING.distancePerMeter;
    if (speed > this.topSpeed) this.topSpeed = speed;

    if (this.chainTimer > 0) {
      this.chainTimer = Math.max(0, this.chainTimer - dt);
    } else if (this.chain > 0) {
      this.chain = Math.max(0, this.chain - SCORING.chainDecayPerSec * dt);
      this.recomputeMultiplier();
    }
  }

  pickupShard(): ScoreEvent {
    const ev = this.award('shard', SCORING.shard, 'SHARD');
    this.shards++;
    this.addChain(SCORING.chainPerShard);
    return ev;
  }

  nearMiss(): ScoreEvent {
    const ev = this.award('nearMiss', SCORING.nearMiss, 'NEAR MISS');
    this.nearMisses++;
    this.addChain(SCORING.chainPerNearMiss);
    return ev;
  }

  cleanHop(): ScoreEvent {
    const ev = this.award('cleanHop', SCORING.cleanHop, 'CLEAN HOP');
    this.cleanHops++;
    this.addChain(SCORING.chainPerCleanHop);
    return ev;
  }

  passGate(): ScoreEvent {
    const ev = this.award('gate', SCORING.gate, 'SECTOR GATE');
    this.gates++;
    this.addChain(SCORING.chainPerGate);
    return ev;
  }

  pickupCell(): ScoreEvent {
    const ev = this.award('cell', SCORING.cell, 'AETHER CELL');
    this.addChain(SCORING.chainPerCell);
    return ev;
  }

  pickupShield(): ScoreEvent {
    return this.award('shield', SCORING.shield, 'SHIELD CELL');
  }

  registerHit(): ScoreEvent {
    this.hits++;
    this.chain = 0;
    this.chainTimer = 0;
    this.multiplier = 1;
    return { kind: 'hit', points: 0, label: 'SHIELD HIT', chain: 0, multiplier: 1 };
  }

  snapshot(sector = 0): RunStats {
    return {
      score: Math.round(this.score),
      distance: Math.floor(this.distance),
      shards: this.shards,
      nearMisses: this.nearMisses,
      cleanHops: this.cleanHops,
      gates: this.gates,
      hits: this.hits,
      topSpeed: this.topSpeed,
      maxChain: Math.floor(this.maxChain),
      maxMultiplier: this.maxMultiplier,
      sector,
      duration: this.duration,
    };
  }

  grade(): RankInfo {
    const row = RESULT_RANKS.find((r) => this.score >= r.min) ?? RESULT_RANKS[RESULT_RANKS.length - 1];
    return { grade: row.grade, title: row.title, color: row.color };
  }
}

/** Rank for an arbitrary stats snapshot (e.g. when loading a scoreboard record). */
export function rankForScore(score: number): RankInfo {
  const row = RESULT_RANKS.find((r) => score >= r.min) ?? RESULT_RANKS[RESULT_RANKS.length - 1];
  return { grade: row.grade, title: row.title, color: row.color };
}
