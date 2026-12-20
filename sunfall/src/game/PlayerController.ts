// NEONFALL — deterministic hoverbike movement & physics (no rendering).
import { PHYSICS, TRACK } from '../core/config';
import type { InputState } from '../core/types';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function moveToward(value: number, target: number, maxDelta: number): number {
  if (value < target) return Math.min(target, value + maxDelta);
  if (value > target) return Math.max(target, value - maxDelta);
  return target;
}

const JUMP_BUFFER_TIME = 0.13;
const LATERAL_EDGE_MARGIN = 0.35;
const BOOST_SAVE_HIT_COST = 12;
const MAX_DT = 0.05;

export class PlayerController {
  s: number = 0;
  prevS: number = 0;
  lateral: number = 0;
  lateralVel: number = 0;
  /** Jump height above hover baseline (0 grounded). */
  y: number = 0;
  vy: number = 0;
  grounded: boolean = true;
  speed: number = PHYSICS.baseSpeed;
  boost: number = 100;
  shield: number = PHYSICS.shieldMax;
  /** Seconds of invulnerability remaining. */
  invuln: number = 0;
  /** Actively boosting this step. */
  boosting: boolean = false;
  /** Actively braking this step. */
  braking: boolean = false;
  /** Seconds of buffered jump input remaining. */
  jumpBuffer: number = 0;
  /** One-step flags for RunSimulation/events (reset at start of each update). */
  justJumped: boolean = false;
  justLanded: boolean = false;
  landImpact: number = 0;
  boostingStarted: boolean = false;

  constructor(startS = 0) {
    this.reset(startS);
  }

  reset(startS = 0): void {
    const s0 = Number.isFinite(startS) ? startS : 0;
    this.s = s0;
    this.prevS = s0;
    this.lateral = 0;
    this.lateralVel = 0;
    this.y = 0;
    this.vy = 0;
    this.grounded = true;
    this.speed = PHYSICS.baseSpeed;
    this.boost = 100;
    this.shield = PHYSICS.shieldMax;
    this.invuln = 0;
    this.boosting = false;
    this.braking = false;
    this.jumpBuffer = 0;
    this.justJumped = false;
    this.justLanded = false;
    this.landImpact = 0;
    this.boostingStarted = false;
  }

  update(dt: number, input: InputState, baseSpeed: number): void {
    const wasBoosting = this.boosting;

    this.prevS = this.s;
    this.justJumped = false;
    this.justLanded = false;
    this.landImpact = 0;
    this.boostingStarted = false;
    this.boosting = false;
    this.braking = false;

    if (!(dt > 0)) return;
    dt = Math.min(dt, MAX_DT);

    const base = Number.isFinite(baseSpeed) && baseSpeed > 0 ? baseSpeed : PHYSICS.baseSpeed;

    // Timers.
    this.invuln = Math.max(0, this.invuln - dt);
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);

    // Boost / brake decision.
    const wantBoost = Boolean(input.boost) && !input.brake && this.boost > 0.25;
    let boostActive = wantBoost;
    if (boostActive) {
      this.boost = Math.max(0, this.boost - PHYSICS.boostDrainPerSec * dt);
      if (this.boost <= 0) boostActive = false;
    } else {
      this.boost = Math.min(100, this.boost + PHYSICS.boostRegenPerSec * dt);
    }
    this.boosting = boostActive;
    this.braking = Boolean(input.brake);
    if (boostActive && !wasBoosting) this.boostingStarted = true;

    // Longitudinal speed.
    if (this.braking) {
      const brakeTarget = Math.max(PHYSICS.minSpeed, base * PHYSICS.brakeMinFactor);
      const rate = this.speed > brakeTarget ? PHYSICS.brakeDecel : PHYSICS.acceleration;
      this.speed = moveToward(this.speed, brakeTarget, rate * dt);
    } else if (this.boosting) {
      const boostTarget = clamp(base * PHYSICS.boostMultiplier, PHYSICS.minSpeed, PHYSICS.maxSpeed);
      const rate = this.speed > boostTarget ? 8 : PHYSICS.acceleration * 3.5;
      this.speed = moveToward(this.speed, boostTarget, rate * dt);
    } else {
      const cruiseTarget = clamp(base, PHYSICS.minSpeed, PHYSICS.maxSpeed);
      const rate = this.speed > cruiseTarget ? 14 : PHYSICS.acceleration;
      this.speed = moveToward(this.speed, cruiseTarget, rate * dt);
    }

    // Lateral movement.
    const steerRaw = Number.isFinite(input.steer) ? input.steer : 0;
    const steer = clamp(steerRaw, -1, 1);
    const speedRatio = base > 0 ? Math.min(2, this.speed / base) : 1;
    const targetVel = steer * PHYSICS.lateralMaxSpeed * (0.88 + 0.12 * speedRatio);
    if (Math.abs(steer) > 0.01) {
      this.lateralVel = moveToward(this.lateralVel, targetVel, PHYSICS.lateralAccel * dt);
    } else {
      this.lateralVel = moveToward(this.lateralVel, 0, PHYSICS.lateralAccel * 1.25 * dt);
    }
    this.lateral += this.lateralVel * dt;
    const lateralLimit = TRACK.halfWidth - PHYSICS.playerHalfWidth - LATERAL_EDGE_MARGIN;
    if (this.lateral > lateralLimit) {
      this.lateral = lateralLimit;
      if (this.lateralVel > 0) this.lateralVel = 0;
    } else if (this.lateral < -lateralLimit) {
      this.lateral = -lateralLimit;
      if (this.lateralVel < 0) this.lateralVel = 0;
    }

    // Jumping.
    if (input.jumpPressed) this.jumpBuffer = JUMP_BUFFER_TIME;
    if (this.grounded && this.jumpBuffer > 0) {
      this.vy = PHYSICS.jumpVelocity;
      this.grounded = false;
      this.y = 0.001;
      this.jumpBuffer = 0;
      this.justJumped = true;
    }
    if (!this.grounded) {
      this.vy -= PHYSICS.gravity * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        this.landImpact = Math.abs(this.vy);
        this.y = 0;
        this.vy = 0;
        this.grounded = true;
        this.justLanded = true;
      }
    } else {
      this.y = 0;
      this.vy = 0;
    }

    // Distance.
    this.s += this.speed * dt;
  }

  /** Apply a hit if vulnerable. Returns true if damage was applied, false if invulnerable/already dead. */
  takeHit(): boolean {
    if (this.invuln > 0 || this.shield <= 0) return false;
    this.shield = Math.max(0, this.shield - 1);
    this.invuln = PHYSICS.invulnDuration;
    this.speed *= PHYSICS.hitSlowFactor;
    this.boost = Math.max(0, this.boost - BOOST_SAVE_HIT_COST);
    return true;
  }

  addBoost(amount: number): void {
    const delta = Number.isFinite(amount) ? amount : 0;
    this.boost = clamp(this.boost + delta, 0, 100);
  }

  /** Returns true if a shield pip was actually restored. */
  addShield(amount = 1): boolean {
    const delta = Number.isFinite(amount) ? amount : 0;
    if (delta <= 0 || this.shield >= PHYSICS.shieldMax) return false;
    this.shield = Math.min(PHYSICS.shieldMax, this.shield + delta);
    return true;
  }

  get jumpHeight(): number {
    return this.y;
  }

  get speedNorm(): number {
    return clamp(
      (this.speed - PHYSICS.minSpeed) / (PHYSICS.maxSpeed - PHYSICS.minSpeed),
      0,
      1,
    );
  }
}
