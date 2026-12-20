import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  getTrackPose,
  trackCenterX,
  trackCenterY,
  trackCurvature,
  trackPoint,
  trackSlopeX,
  trackSlopeY,
  type TrackPose,
} from '../src/core/path';

const S_MAX = 20000;
const SAMPLE_STEPS = [0, 1, 10, 123.45, 700, 1000, 2500, 5000, 12345.6, 20000];
const H = 1e-3;

function finitePose(p: TrackPose): boolean {
  return [
    p.x, p.y, p.z,
    p.tx, p.ty, p.tz,
    p.rx, p.rz,
    p.nx, p.ny, p.nz,
    p.curvature,
  ].every(Number.isFinite);
}

describe('track center and slope functions', () => {
  it('are finite and smooth across s in [0, 20000]', () => {
    let prevX = trackCenterX(0);
    let prevY = trackCenterY(0);
    for (let s = 10; s <= S_MAX; s += 10) {
      const x = trackCenterX(s);
      const y = trackCenterY(s);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      // 10 m apart, lateral slope is at most ~0.21 and vertical ~0.04.
      expect(Math.abs(x - prevX)).toBeLessThan(2.2);
      expect(Math.abs(y - prevY)).toBeLessThan(0.5);
      prevX = x;
      prevY = y;
    }
  });

  it('analytical slopes match finite differences of center functions', () => {
    const h = H;
    for (let s = 0; s <= S_MAX; s += 10) {
      const fdX = (trackCenterX(s + h) - trackCenterX(s - h)) / (2 * h);
      const fdY = (trackCenterY(s + h) - trackCenterY(s - h)) / (2 * h);
      expect(Math.abs(trackSlopeX(s) - fdX)).toBeLessThan(1e-4);
      expect(Math.abs(trackSlopeY(s) - fdY)).toBeLessThan(1e-4);
    }
    for (const s of SAMPLE_STEPS) {
      const fdX = (trackCenterX(s + h) - trackCenterX(s - h)) / (2 * h);
      const fdY = (trackCenterY(s + h) - trackCenterY(s - h)) / (2 * h);
      expect(trackSlopeX(s)).toBeCloseTo(fdX, 4);
      expect(trackSlopeY(s)).toBeCloseTo(fdY, 4);
    }
  });

  it('analytical curvature matches finite difference of slopeX', () => {
    const h = H;
    for (let s = 0; s <= S_MAX; s += 25) {
      const fd = (trackSlopeX(s + h) - trackSlopeX(s - h)) / (2 * h);
      expect(Number.isFinite(trackCurvature(s))).toBe(true);
      expect(Math.abs(trackCurvature(s) - fd)).toBeLessThan(1e-5);
    }
    for (const s of SAMPLE_STEPS) {
      const fd = (trackSlopeX(s + h) - trackSlopeX(s - h)) / (2 * h);
      expect(trackCurvature(s)).toBeCloseTo(fd, 5);
    }
  });
});

describe('getTrackPose', () => {
  it('places the center at (trackCenterX, trackCenterY, -s)', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      expect(p.x).toBe(trackCenterX(s));
      expect(p.y).toBe(trackCenterY(s));
      expect(p.z).toBe(-s);
    }
  });

  it('returns finite values and a unit tangent matching normalized (dx, dy, -1)', () => {
    for (let s = 0; s <= S_MAX; s += 37.5) {
      const p = getTrackPose(s);
      expect(finitePose(p)).toBe(true);

      const len = Math.hypot(p.tx, p.ty, p.tz);
      expect(len).toBeCloseTo(1, 12);
      expect(p.tz).toBeLessThan(0);

      const dx = trackSlopeX(s);
      const dy = trackSlopeY(s);
      const expectedLen = Math.hypot(dx, dy, 1);
      expect(p.tx).toBeCloseTo(dx / expectedLen, 12);
      expect(p.ty).toBeCloseTo(dy / expectedLen, 12);
      expect(p.tz).toBeCloseTo(-1 / expectedLen, 12);
    }
  });

  it('returns a unit horizontal right vector pointing +x, perpendicular to tangent', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      expect(Math.hypot(p.rx, p.rz)).toBeCloseTo(1, 12);
      expect(p.rx).toBeGreaterThan(0);
      // Right has ry = 0, so tangent dot right is tx*rx + tz*rz.
      expect(p.tx * p.rx + p.tz * p.rz).toBeCloseTo(0, 12);
    }
    for (let s = 0; s <= 5000; s += 13.7) {
      const p = getTrackPose(s);
      expect(Math.hypot(p.rx, p.rz)).toBeCloseTo(1, 12);
      expect(p.rx).toBeGreaterThan(0);
      expect(p.tx * p.rx + p.tz * p.rz).toBeCloseTo(0, 12);
    }
  });

  it('returns a unit normal pointing upward, perpendicular to tangent and right', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      expect(Math.hypot(p.nx, p.ny, p.nz)).toBeCloseTo(1, 12);
      expect(p.ny).toBeGreaterThan(0);
      expect(p.tx * p.nx + p.ty * p.ny + p.tz * p.nz).toBeCloseTo(0, 12);
      expect(p.rx * p.nx + p.rz * p.nz).toBeCloseTo(0, 12);
    }
    for (let s = 0; s <= 5000; s += 17.3) {
      const p = getTrackPose(s);
      expect(Math.hypot(p.nx, p.ny, p.nz)).toBeCloseTo(1, 12);
      expect(p.ny).toBeGreaterThan(0);
      expect(p.tx * p.nx + p.ty * p.ny + p.tz * p.nz).toBeCloseTo(0, 12);
      expect(p.rx * p.nx + p.rz * p.nz).toBeCloseTo(0, 12);
    }
  });

  it('curvature matches the finite difference of slopeX', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      expect(p.curvature).toBe(trackCurvature(s));
      const fd = (trackSlopeX(s + H) - trackSlopeX(s - H)) / (2 * H);
      expect(p.curvature).toBeCloseTo(fd, 5);
    }
  });

  it('reuses a provided out object and is deterministic across calls', () => {
    const a = { ...getTrackPose(321.5) };
    expect(getTrackPose(321.5)).toEqual(a);

    const out = { ...getTrackPose(0) };
    const first = getTrackPose(777.7, out);
    expect(first).toBe(out);
    expect(out).toEqual({ ...getTrackPose(777.7) });

    const reused = getTrackPose(1234.5, out);
    expect(reused).toBe(out);
    expect(out.z).toBe(-1234.5);
    expect(out.x).toBe(trackCenterX(1234.5));

    expect(getTrackPose(321.5)).toEqual(a);
  });
});

describe('trackPoint', () => {
  it('equals the track center at lateral=0, height=0', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      const pt = trackPoint(s, 0, 0);
      expect(pt.x).toBeCloseTo(p.x, 12);
      expect(pt.y).toBeCloseTo(p.y, 12);
      expect(pt.z).toBeCloseTo(p.z, 12);
    }
  });

  it('shifts laterally along the right vector', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      for (const lateral of [-6.4, -3.5, 2.25, 6.4]) {
        const pt = trackPoint(s, lateral, 0);
        // Differences of large z values lose ~1e-12 precision, hence precision 10.
        expect(pt.x - p.x).toBeCloseTo(p.rx * lateral, 10);
        expect(pt.y - p.y).toBeCloseTo(0, 10);
        expect(pt.z - p.z).toBeCloseTo(p.rz * lateral, 10);
        expect(Math.hypot(pt.x - p.x, pt.z - p.z)).toBeCloseTo(Math.abs(lateral), 10);
      }
    }
  });

  it('shifts vertically along the normal and height raises world y', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      for (const height of [0.82, 1.5, 4]) {
        const pt = trackPoint(s, 0, height);
        expect(pt.x - p.x).toBeCloseTo(p.nx * height, 10);
        expect(pt.y - p.y).toBeCloseTo(p.ny * height, 10);
        expect(pt.z - p.z).toBeCloseTo(p.nz * height, 10);
        expect(pt.y).toBeGreaterThan(p.y);
        expect(pt.y - trackPoint(s, 3, 0).y).toBeCloseTo(p.ny * height, 10);
      }
    }
  });

  it('is left/right symmetric about the centerline', () => {
    for (const s of SAMPLE_STEPS) {
      const p = getTrackPose(s);
      for (const k of [1, 3.5, 6.4]) {
        const right = trackPoint(s, k, 0);
        const left = trackPoint(s, -k, 0);
        expect(right.x - p.x).toBeCloseTo(-(left.x - p.x), 12);
        expect(right.z - p.z).toBeCloseTo(-(left.z - p.z), 12);
        expect(right.y).toBeCloseTo(left.y, 12);
        expect(Math.hypot(right.x - left.x, right.z - left.z)).toBeCloseTo(2 * k, 12);
      }
    }
  });

  it('reuses a provided out Vector3 and returns deterministic results', () => {
    const out = new THREE.Vector3();
    const first = trackPoint(555, 3.5, 1.2, out);
    expect(first).toBe(out);
    const expected = trackPoint(555, 3.5, 1.2);
    expect(out.x).toBeCloseTo(expected.x, 12);
    expect(out.y).toBeCloseTo(expected.y, 12);
    expect(out.z).toBeCloseTo(expected.z, 12);

    const second = trackPoint(900, -2, 0.5, out);
    expect(second).toBe(out);
    const pose = getTrackPose(900);
    expect(out.x).toBeCloseTo(pose.x + pose.rx * -2 + pose.nx * 0.5, 10);
    expect(out.y).toBeCloseTo(pose.y + pose.ny * 0.5, 10);
    expect(out.z).toBeCloseTo(-900 + pose.rz * -2 + pose.nz * 0.5, 10);
    // Default calls produce independent objects.
    expect(trackPoint(10, 0)).not.toBe(trackPoint(10, 0));
  });
});

describe('track path integration', () => {
  it('advances ~10 m per 10 m step in xz without NaN/Infinity up to 5000 m', () => {
    let prev = trackPoint(0, 0, 0);
    for (let s = 10; s <= 5000; s += 10) {
      const pt = trackPoint(s, 0, 0);
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
      expect(Number.isFinite(pt.z)).toBe(true);
      // The xz chord slightly exceeds 10 m where the path slopes sideways
      // (max |dx/ds| ~ 0.2 -> up to ~2% stretch); it never falls below 10 m by more than rounding.
      const distXZ = Math.hypot(pt.x - prev.x, pt.z - prev.z);
      expect(distXZ).toBeGreaterThan(9.99);
      expect(distXZ).toBeLessThan(10.2);
      prev = pt;
    }

    for (let s = 0; s <= 5000; s += 0.5) {
      const p = getTrackPose(s);
      expect(finitePose(p)).toBe(true);
    }
  });
});
