// Procedural skyway path. Distance s is measured in meters; the track runs toward -Z.
// Deterministic pure functions — the world, spawner, player and tests all share them.
import * as THREE from 'three';

export interface TrackPose {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  nx: number;
  ny: number;
  nz: number;
  /** Signed lateral curvature (d²x/ds²), used for camera roll. */
  curvature: number;
}

export function trackCenterX(s: number): number {
  return (
    8.5 * Math.sin(s * 0.0085) +
    3.2 * Math.sin(s * 0.021 + 1.3) +
    1.35 * Math.sin(s * 0.0455 + 0.2)
  );
}

export function trackCenterY(s: number): number {
  return 2.1 * Math.sin(s * 0.0072 + 0.5) + 1.05 * Math.sin(s * 0.0185 + 2.1);
}

/** dx/ds */
export function trackSlopeX(s: number): number {
  return (
    8.5 * 0.0085 * Math.cos(s * 0.0085) +
    3.2 * 0.021 * Math.cos(s * 0.021 + 1.3) +
    1.35 * 0.0455 * Math.cos(s * 0.0455 + 0.2)
  );
}

/** dy/ds */
export function trackSlopeY(s: number): number {
  return (
    2.1 * 0.0072 * Math.cos(s * 0.0072 + 0.5) +
    1.05 * 0.0185 * Math.cos(s * 0.0185 + 2.1)
  );
}

/** d²x/ds² */
export function trackCurvature(s: number): number {
  return (
    -8.5 * 0.0085 * 0.0085 * Math.sin(s * 0.0085) -
    3.2 * 0.021 * 0.021 * Math.sin(s * 0.021 + 1.3) -
    1.35 * 0.0455 * 0.0455 * Math.sin(s * 0.0455 + 0.2)
  );
}

const _pose: TrackPose = {
  x: 0, y: 0, z: 0,
  tx: 0, ty: 0, tz: -1,
  rx: 1, rz: 0,
  nx: 0, ny: 1, nz: 0,
  curvature: 0,
};

export function getTrackPose(s: number, out: TrackPose = _pose): TrackPose {
  const dx = trackSlopeX(s);
  const dy = trackSlopeY(s);
  const len = Math.hypot(dx, dy, 1);
  const tx = dx / len;
  const ty = dy / len;
  const tz = -1 / len;

  // right = normalize(tangent × worldUp)
  const rLen = Math.hypot(tz, tx);
  const rx = -tz / rLen;
  const rz = tx / rLen;

  // normal = right × tangent
  const nx = -rz * ty; // (ry*tz - rz*ty) with ry=0 -> -rz*ty
  const ny = rz * tx - rx * tz;
  const nz = rx * ty;

  out.x = trackCenterX(s);
  out.y = trackCenterY(s);
  out.z = -s;
  out.tx = tx;
  out.ty = ty;
  out.tz = tz;
  out.rx = rx;
  out.rz = rz;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  out.curvature = trackCurvature(s);
  return out;
}

/**
 * World-space position on the track at distance s, lateral offset (meters, +right),
 * and height above the track surface. For long-lived storage pass your own `out`.
 */
export function trackPoint(
  s: number,
  lateral: number,
  height = 0,
  out: THREE.Vector3 = new THREE.Vector3(),
): THREE.Vector3 {
  const dx = trackSlopeX(s);
  const dy = trackSlopeY(s);
  const inv = 1 / Math.hypot(dx, dy, 1);
  const tx = dx * inv;
  const ty = dy * inv;
  const tz = -inv;
  const rx = 1 / Math.hypot(1, dx);
  const rz = dx / Math.hypot(1, dx);
  const nx = -rz * ty;
  const ny = rz * tx - rx * tz;
  const nz = rx * ty;
  const cx = trackCenterX(s);
  const cy = trackCenterY(s);
  return out.set(
    cx + rx * lateral + nx * height,
    cy + ny * height,
    -s + rz * lateral + nz * height,
  );
}
