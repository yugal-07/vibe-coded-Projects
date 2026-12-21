// Arcade vehicle model. 2D physics on the ground plane: engine, braking, grip,
// steering and a two-circle capsule against buildings. Tuned for fun, not realism.

import { AI, VEHICLES, type VehicleSpec, type VehicleType } from './config';
import { resolveCircle, type WorldColliders } from './collision';
import { clamp, forwardX, forwardZ, wrapAngle, type Vec2 } from './math';

export interface VehicleControls {
  throttle: number;
  steer: number;
  brake: boolean;
  handbrake: boolean;
}

export type VehicleAI = 'none' | 'traffic' | 'guard' | 'parked';

export interface VehicleState {
  id: number;
  type: VehicleType;
  spec: VehicleSpec;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  /** Smoothed steering input, reused by the renderer for wheel + lean. */
  steer: number;
  /** Signed forward speed (m/s). */
  speed: number;
  health: number;
  wrecked: boolean;
  ai: VehicleAI;
  color: number;
  loopId: string | null;
  loopDist: number;
  loopDir: 1 | -1;
  stuck: number;
  horn: number;
  siren: boolean;
  /** Extra wait time before a traffic car moves again (stop for the player). */
  wait: number;
}

export function createVehicle(
  id: number,
  type: VehicleType,
  x: number,
  z: number,
  yaw: number,
  ai: VehicleAI = 'none',
  colorOverride?: number,
): VehicleState {
  const spec = VEHICLES[type] ?? VEHICLES.scooter;
  return {
    id,
    type: spec.id,
    spec,
    x,
    z,
    yaw,
    vx: 0,
    vz: 0,
    steer: 0,
    speed: 0,
    health: spec.health,
    wrecked: false,
    ai,
    color: colorOverride ?? spec.color,
    loopId: null,
    loopDist: 0,
    loopDir: 1,
    stuck: 0,
    horn: 0,
    siren: ai === 'guard',
    wait: 0,
  };
}

/** Radius of the single collision circle used for vehicle-vs-vehicle contact. */
export function vehicleContactRadius(v: VehicleState): number {
  return Math.max(v.spec.halfW + 0.25, v.spec.halfL * 0.72);
}

/**
 * Advance one vehicle. Returns the damage taken by world collisions this step.
 * Caller handles vehicle-vs-vehicle contacts and AI controls.
 */
export function stepVehicle(v: VehicleState, ctrl: VehicleControls, dt: number, colliders: WorldColliders): number {
  const spec = v.spec;
  if (v.wrecked) {
    v.vx *= Math.exp(-5 * dt);
    v.vz *= Math.exp(-5 * dt);
    v.x += v.vx * dt;
    v.z += v.vz * dt;
    v.speed = 0;
    return 0;
  }

  const fx = forwardX(v.yaw);
  const fz = forwardZ(v.yaw);
  // Side vector ("left" on the map). Lateral velocity is what grip kills.
  const sx = fz;
  const sz = -fx;
  let vF = v.vx * fx + v.vz * fz;
  let vS = v.vx * sx + v.vz * sz;

  v.steer += (clamp(ctrl.steer, -1, 1) - v.steer) * Math.min(1, dt * 9);
  const throttle = clamp(ctrl.throttle, -1, 1);

  if (throttle > 0) {
    if (vF < -0.3) vF += spec.brake * throttle * dt; // braking while rolling back
    else vF += spec.accel * throttle * dt;
  } else if (throttle < 0) {
    if (vF > 0.3) vF += spec.brake * throttle * dt; // brake first, then reverse
    else vF += spec.accel * 0.6 * throttle * dt;
  } else {
    vF *= Math.exp(-0.55 * dt); // engine braking
  }
  if (ctrl.brake) {
    const b = spec.brake * 1.15 * dt;
    vF = Math.abs(vF) <= b ? 0 : vF - Math.sign(vF) * b;
  }
  if (ctrl.handbrake) {
    const b = spec.brake * 1.35 * dt;
    vF = Math.abs(vF) <= b ? 0 : vF - Math.sign(vF) * b;
  }
  if (vF > spec.maxSpeed) vF -= (vF - spec.maxSpeed) * Math.min(1, dt * 2.5);
  if (vF < -spec.reverseSpeed) vF += (-spec.reverseSpeed - vF) * Math.min(1, dt * 2.5);

  // Steering: no turning at standstill, less turning at top speed.
  const absV = Math.abs(vF);
  const speedFactor = clamp(absV / 2.4, 0, 1) * (1 - 0.5 * clamp(absV / spec.maxSpeed, 0, 1));
  const yawRate = -v.steer * spec.steer * speedFactor * Math.sign(vF || 1);
  const newYaw = wrapAngle(v.yaw + yawRate * dt);

  // Lateral grip. Handbrake drops grip to make slides.
  const grip = ctrl.handbrake ? spec.grip * 0.1 : spec.grip;
  vS *= Math.exp(-grip * dt);

  const nx = forwardX(newYaw);
  const nz = forwardZ(newYaw);
  const nsx = nz;
  const nsz = -nx;
  v.vx = nx * vF + nsx * vS;
  v.vz = nz * vF + nsz * vS;
  v.yaw = newYaw;

  v.x += v.vx * dt;
  v.z += v.vz * dt;

  // World collision: front and rear circles along the vehicle axis.
  const off = Math.max(0, spec.halfL - spec.halfW);
  const r = spec.halfW + 0.02;
  let damage = 0;
  for (const s of [1, -1]) {
    if (off === 0 && s === -1) continue;
    const p = { x: v.x + nx * off * s, z: v.z + nz * off * s };
    const bx = p.x;
    const bz = p.z;
    if (resolveCircle(p, r, colliders)) {
      const dx = p.x - bx;
      const dz = p.z - bz;
      v.x += dx;
      v.z += dz;
      const d = Math.hypot(dx, dz);
      if (d > 1e-6) {
        const pnx = dx / d;
        const pnz = dz / d;
        const vn = v.vx * pnx + v.vz * pnz;
        if (vn < 0) {
          const impact = -vn;
          v.vx -= vn * pnx * 1.25;
          v.vz -= vn * pnz * 1.25;
          damage += Math.max(0, impact - 2.2) * 0.9;
        }
      }
    }
  }
  if (damage > 0.05) v.health = Math.max(0, v.health - damage);
  if (v.health <= 0 && !v.wrecked) {
    v.wrecked = true;
    v.vx = 0;
    v.vz = 0;
  }
  v.speed = v.vx * nx + v.vz * nz;
  return damage;
}

/** Elapsed-time-free steering controller: drive toward a point at a speed cap. */
export function pursue(v: VehicleState, tx: number, tz: number, speedCap: number): VehicleControls {
  const targetYaw = Math.atan2(tx - v.x, tz - v.z);
  const diff = wrapAngle(targetYaw - v.yaw);
  const steer = clamp(-diff * 2.4, -1, 1);
  let throttle = v.speed < speedCap ? 0.75 : 0;
  if (Math.abs(diff) > 1.1) throttle = Math.min(throttle, 0.3);
  return {
    throttle,
    steer,
    brake: v.speed > speedCap + 1.8,
    handbrake: false,
  };
}

/** A closed loop of points with cumulative length, for traffic and patrol driving. */
export class LoopPath {
  readonly points: Vec2[];
  readonly cum: number[];
  readonly total: number;

  constructor(points: Vec2[]) {
    this.points = points;
    this.cum = [0];
    let total = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      total += Math.hypot(b.x - a.x, b.z - a.z);
      this.cum.push(total);
    }
    this.total = total;
  }

  /** Position and heading at distance `d` along the loop (wraps). */
  at(d: number): { x: number; z: number; yaw: number } {
    let dist = ((d % this.total) + this.total) % this.total;
    for (let i = 0; i < this.points.length; i++) {
      const segLen = this.cum[i + 1] - this.cum[i];
      if (dist <= segLen || i === this.points.length - 1) {
        const a = this.points[i];
        const b = this.points[(i + 1) % this.points.length];
        const t = segLen > 1e-6 ? dist / segLen : 0;
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
      }
      dist -= segLen;
    }
    const p = this.points[0];
    return { x: p.x, z: p.z, yaw: 0 };
  }
}

/** Nearest position on the loop to (x, z), as a distance along the loop. */
export function nearestOnLoop(loop: LoopPath, x: number, z: number): number {
  let bestD = 0;
  let bestDist2 = Infinity;
  for (let i = 0; i < loop.points.length; i++) {
    const a = loop.points[i];
    const b = loop.points[(i + 1) % loop.points.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 1e-6 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d2 = (px - x) * (px - x) + (pz - z) * (pz - z);
    if (d2 < bestDist2) {
      bestDist2 = d2;
      const segLen = Math.sqrt(len2);
      bestD = loop.cum[i] + segLen * t;
    }
  }
  return bestD;
}

/**
 * Offset a closed polygon by `offset` metres to its left (left-hand traffic).
 * Points must be in map order; works for convex loops such as the campus grid.
 */
export function offsetLoop(points: [number, number][], offset: number): Vec2[] {
  const n = points.length;
  const lines: { ax: number; az: number; dx: number; dz: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    // Left normal of heading (ux, uz) on the map.
    const nx = uz;
    const nz = -ux;
    lines.push({ ax: a[0] + nx * offset, az: a[1] + nz * offset, dx: ux, dz: uz });
  }
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n];
    const l2 = lines[i];
    const det = l1.dx * l2.dz - l1.dz * l2.dx;
    if (Math.abs(det) < 1e-6) {
      out.push({ x: l2.ax, z: l2.az });
      continue;
    }
    const t = ((l2.ax - l1.ax) * l2.dz - (l2.az - l1.az) * l2.dx) / det;
    out.push({ x: l1.ax + l1.dx * t, z: l1.az + l1.dz * t });
  }
  return out;
}

/** Traffic controller: follow a lane loop with a look-ahead point. */
export function trafficControls(v: VehicleState, loop: LoopPath, blockAhead: boolean): VehicleControls {
  const lookahead = AI.trafficLookahead + Math.max(0, v.speed) * 0.55;
  const target = loop.at(v.loopDist + lookahead);
  const ctrl = pursue(v, target.x, target.z, AI.trafficSpeed);
  if (blockAhead || v.wait > 0) {
    ctrl.brake = true;
    ctrl.throttle = 0;
  }
  return ctrl;
}
