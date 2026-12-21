// Small math helpers shared by the simulation, renderer and tests.

export interface Vec2 {
  x: number;
  z: number;
}

/** One frame of player intent. Edge flags (interact, attack, ...) are true for one sim step only. */
export interface InputState {
  /** Move input in camera space: forward (+1) / back (-1). */
  fwd: number;
  /** Strafe input in camera space: right (+1) / left (-1). */
  strafe: number;
  /** Camera look direction on the XZ plane (unit vector, points where the camera looks). */
  lookX: number;
  lookZ: number;
  sprint: boolean;
  jump: boolean;
  /** Driving input. */
  throttle: number;
  steer: number;
  brake: boolean;
  handbrake: boolean;
  /** Edge-triggered actions. */
  interact: boolean;
  attack: boolean;
  itemPrev: boolean;
  itemNext: boolean;
  radioNext: boolean;
  selectItem: number | null;
}

export function emptyInput(): InputState {
  return {
    fwd: 0,
    strafe: 0,
    lookX: 0,
    lookZ: -1,
    sprint: false,
    jump: false,
    throttle: 0,
    steer: 0,
    brake: false,
    handbrake: false,
    interact: false,
    attack: false,
    itemPrev: false,
    itemNext: false,
    radioNext: false,
    selectItem: null,
  };
}

export const TAU = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export function angleTo(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(bx - ax, bz - az);
}

export function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  return dx * dx + dz * dz;
}

/** Forward vector for a yaw using the game convention: forward = (sin yaw, cos yaw). */
export function forwardX(yaw: number): number {
  return Math.sin(yaw);
}
export function forwardZ(yaw: number): number {
  return Math.cos(yaw);
}

/** Deterministic PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatMoney(n: number): string {
  return '₹' + Math.round(n).toLocaleString('en-IN');
}

export function formatClock(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = Math.floor(m % 60);
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
