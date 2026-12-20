// SUNFALL — camera rig. Owns the single PerspectiveCamera and every view mode:
// chase, countdown intro, attract/title orbit, game-over orbit, shake and FOV kicks.
import * as THREE from 'three';
import { getTrackPose, trackPoint, type TrackPose } from '../core/path';
import { PHYSICS } from '../core/config';

export interface PlayerCameraTarget {
  s: number;
  lateral: number;
  /** Jump height above hover baseline (m). */
  y: number;
  /** Actual world-space bike center. */
  worldPos: THREE.Vector3;
}

type CameraMode = 'none' | 'chase' | 'countdown' | 'attract' | 'gameover';

const DEFAULT_FOV = 66;
const CAMERA_NEAR = 0.15;
const CAMERA_FAR = 2200;

const CHASE_FOV_BASE = 64;
const CHASE_FOV_MAX_SPEED = 70;
const CHASE_FOV_BOOST = 78;

const COUNTDOWN_DURATION = 3.2;
const COUNTDOWN_FOV_START = 46;
const COUNTDOWN_FOV_END = 64;
const COUNTDOWN_HERO_AHEAD = 4.2;
const COUNTDOWN_HERO_SIDE = 2.4;
const COUNTDOWN_HERO_HEIGHT = 1.35;

const ATTRACT_FOV = 54;
const ATTRACT_FOV_K = 3;

const GAMEOVER_FOV = 62;
const GAMEOVER_FOV_K = 3;
const GAMEOVER_RADIUS = 5.8;
const GAMEOVER_HEIGHT = 2.3;
const GAMEOVER_ORBIT_SPEED = 0.24; // rad/s
const GAMEOVER_SMOOTH_K = 4;

// Chase geometry (metres).
const CHASE_BEHIND = 6.4;
const CHASE_PULLBACK = 0.8;
const CHASE_HEIGHT = 2.7;
const CHASE_LOOK_AHEAD = 12;
const CHASE_LOOK_HEIGHT = 1.35;

// Smoothing / decay rates (1/s).
const CHASE_K = 8;
const LOOK_K = 9;
const VEL_K = 7;
const ROLL_K = 6;
const FOV_K = 5;
const SHAKE_DECAY = 5.5;
const KICK_DECAY = 5.5;

const MAX_SHAKE = 0.45;
const MAX_KICK = 14;

/** Sum of |d²x/ds²| amplitudes in path.ts; normalises curvature for banking roll. */
const MAX_CURVATURE = 0.00482;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => clamp(v, 0, 1);
const smoothstep = (t: number): number => t * t * (3 - 2 * t);
/** Critically damped-style exponential factor (dt-safe). */
const expLerp = (dt: number, k: number): number => 1 - Math.exp(-k * dt);
const sanitizeDt = (dt: number): number => (Number.isFinite(dt) && dt > 0 ? dt : 0);

// Reusable scratch objects — camera updates must not allocate.
const _pos = new THREE.Vector3();
const _look = new THREE.Vector3();
const _chasePos = new THREE.Vector3();
const _chaseLook = new THREE.Vector3();
const _heroLook = new THREE.Vector3();
const _orbitPos = new THREE.Vector3();
const _axisRight = new THREE.Vector3();
const _axisUp = new THREE.Vector3();
const _pose: TrackPose = {
  x: 0, y: 0, z: 0,
  tx: 0, ty: 0, tz: -1,
  rx: 1, rz: 0,
  nx: 0, ny: 1, nz: 0,
  curvature: 0,
};

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private readonly initialFov: number;
  private mode: CameraMode = 'none';
  private initialized = false;
  private clock = 0;

  // Chase smoothing state, kept track-relative so speed never adds distance lag.
  private prevLateral = 0;
  private lateralVel = 0;
  private smBehind = CHASE_BEHIND;
  private smLateral = 0;
  private smHeight = CHASE_HEIGHT;
  private smLookLat = 0;
  private smLookHeight = CHASE_LOOK_HEIGHT;
  private rollCurrent = 0;
  private lastSpeedNorm = 0;
  private lastBoosting = false;

  // FOV / transients.
  private fovCurrent: number;
  private fovKickDeg = 0;
  private shakeAmp = 0;

  // Game-over orbit.
  private gameOverAngle = 0;
  private gameOverPosValid = false;
  private readonly gameOverPos = new THREE.Vector3();

  constructor(aspect = 16 / 9, fov = DEFAULT_FOV) {
    this.camera = new THREE.PerspectiveCamera(
      fov,
      Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9,
      CAMERA_NEAR,
      CAMERA_FAR,
    );
    this.initialFov = fov;
    this.fovCurrent = fov;
    // Sensible default pose: chase view on the start line.
    trackPoint(-CHASE_BEHIND, 0, CHASE_HEIGHT, this.camera.position);
    trackPoint(CHASE_LOOK_AHEAD, 0, CHASE_LOOK_HEIGHT, _look);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(_look);
  }

  setAspect(aspect: number): void {
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setViewport(width: number, height: number): void {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    this.setAspect(width / height);
  }

  /** Clear smoothing state. */
  reset(): void {
    this.mode = 'none';
    this.initialized = false;
    this.clock = 0;
    this.prevLateral = 0;
    this.lateralVel = 0;
    this.smBehind = CHASE_BEHIND;
    this.smLateral = 0;
    this.smHeight = CHASE_HEIGHT;
    this.smLookLat = 0;
    this.smLookHeight = CHASE_LOOK_HEIGHT;
    this.rollCurrent = 0;
    this.lastSpeedNorm = 0;
    this.lastBoosting = false;
    this.fovCurrent = this.initialFov;
    this.fovKickDeg = 0;
    this.shakeAmp = 0;
    this.gameOverAngle = 0;
    this.gameOverPosValid = false;
    this.camera.fov = this.initialFov;
    trackPoint(-CHASE_BEHIND, 0, CHASE_HEIGHT, this.camera.position);
    trackPoint(CHASE_LOOK_AHEAD, 0, CHASE_LOOK_HEIGHT, _look);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(_look);
    this.camera.updateProjectionMatrix();
  }

  /** Additive camera shake (strength in meters/radians scale, decays exponentially). */
  shake(strength: number): void {
    if (!Number.isFinite(strength) || strength <= 0) return;
    this.shakeAmp = Math.min(this.shakeAmp + strength, MAX_SHAKE);
  }

  /** Transient FOV kick in degrees (e.g. near miss +3, boost engage +5), decays quickly. */
  fovKick(amount: number): void {
    if (!Number.isFinite(amount)) return;
    this.fovKickDeg = clamp(this.fovKickDeg + amount, -MAX_KICK, MAX_KICK);
  }

  /** Instant snap to chase view (on run start / resume). */
  snap(target: PlayerCameraTarget): void {
    const sn = clamp01(this.lastSpeedNorm);
    this.prevLateral = target.lateral;
    this.lateralVel = 0;
    this.smBehind = CHASE_BEHIND + CHASE_PULLBACK * sn;
    this.smLateral = target.lateral * 0.5;
    this.smHeight = CHASE_HEIGHT + 0.5 * target.y;
    this.smLookLat = target.lateral * 0.55;
    this.smLookHeight = CHASE_LOOK_HEIGHT + 0.4 * target.y;
    this.rollCurrent = 0;
    this.shakeAmp = 0;
    this.fovKickDeg = 0;
    this.fovCurrent = this.chaseFovTarget(sn, this.lastBoosting);
    this.initialized = true;
    this.mode = 'chase';
    this.applyChasePose(target, false);
  }

  /** Chase cam: smooth follow, slight lateral lead, looks ahead along the curve, FOV widens with speed/boost, subtle look-ahead banking on curves. */
  updateChase(
    dt: number,
    target: PlayerCameraTarget,
    speedNorm: number,
    boosting: boolean,
    reducedMotion: boolean,
  ): void {
    const step = sanitizeDt(dt);
    const sn = clamp01(speedNorm);
    this.lastSpeedNorm = sn;
    this.lastBoosting = boosting;
    // First frame (or returning from attract / game over): snap instead of flying in.
    if (!this.initialized || (this.mode !== 'chase' && this.mode !== 'countdown')) {
      this.snap(target);
    }
    this.mode = 'chase';
    this.stepTransients(step);
    this.stepChase(step, target, sn, boosting, reducedMotion);
    this.applyChasePose(target, reducedMotion);
  }

  /** Countdown intro: 3.2s cinematic sweeping from low front-3/4 hero angle around to the chase position; blends to chase by elapsed>=3.2. */
  updateCountdown(
    dt: number,
    target: PlayerCameraTarget,
    elapsed: number,
    reducedMotion = false,
  ): void {
    const t = Number.isFinite(elapsed) ? elapsed : 0;
    if (t >= COUNTDOWN_DURATION) {
      this.updateChase(dt, target, 0, false, reducedMotion);
      return;
    }
    const step = sanitizeDt(dt);
    this.lastSpeedNorm = 0;
    this.lastBoosting = false;
    if (!this.initialized) {
      this.snap(target);
    }
    this.mode = 'countdown';
    this.stepTransients(step);
    this.stepChase(step, target, 0, false, reducedMotion);
    trackPoint(target.s + CHASE_LOOK_AHEAD, this.smLookLat, this.smLookHeight, _chaseLook);
    _heroLook.copy(target.worldPos);

    const raw = clamp01(t / COUNTDOWN_DURATION);
    const u = reducedMotion ? 1 : smoothstep(raw);

    // Chase pose in bike-relative track coordinates.
    const chaseDs = -this.smBehind;
    const chaseDl = this.smLateral - target.lateral;
    const chaseR = Math.hypot(chaseDs, chaseDl);
    const chasePhi = Math.atan2(chaseDl, -chaseDs);
    // Hero pose: low front-right 3/4.
    const heroR = Math.hypot(COUNTDOWN_HERO_AHEAD, COUNTDOWN_HERO_SIDE);
    const heroPhi = Math.atan2(COUNTDOWN_HERO_SIDE, -COUNTDOWN_HERO_AHEAD);

    // Interpolate in polar coordinates around the bike so the camera sweeps
    // around its side instead of cutting straight through it.
    const r = heroR + (chaseR - heroR) * u;
    const phi = heroPhi + (chasePhi - heroPhi) * u;
    const ds = -r * Math.cos(phi);
    const dl = r * Math.sin(phi);
    const height = COUNTDOWN_HERO_HEIGHT + (this.smHeight - COUNTDOWN_HERO_HEIGHT) * u;
    trackPoint(target.s + ds, target.lateral + dl, height, _pos);

    // Hold on the bike first, then pan ahead as the camera swings behind.
    const lookMix = u * u;
    _look.lerpVectors(_heroLook, _chaseLook, lookMix);

    this.fovCurrent = reducedMotion
      ? CHASE_FOV_BASE
      : COUNTDOWN_FOV_START + (COUNTDOWN_FOV_END - COUNTDOWN_FOV_START) * u;
    this.applyCamera(_pos, _look, this.rollCurrent * u, reducedMotion);
  }

  /** Title/attract mode: slow cinematic dolly/orbit around the bike as it cruises; varies side angle, height 1.2-4.5m, distance 6-13m, looks at bike/slightly ahead; smooth periodic motion (sin/cos time). Always follows target.s. */
  updateAttract(
    dt: number,
    time: number,
    target: PlayerCameraTarget,
    reducedMotion = false,
  ): void {
    const step = sanitizeDt(dt);
    const tn = Number.isFinite(time) ? time : 0;
    this.lastSpeedNorm = 0;
    this.lastBoosting = false;
    if (!this.initialized) {
      this.snap(target);
    }
    this.mode = 'attract';
    this.stepTransients(step);
    this.rollCurrent = reducedMotion ? 0 : this.rollCurrent * Math.exp(-ROLL_K * step);

    let angle: number;
    let dist: number;
    let height: number;
    if (reducedMotion) {
      angle = 0.65;
      dist = 9.2;
      height = 2.8;
    } else {
      angle = tn * 0.21; // slow orbit, ~30s per lap
      dist = 9.2 + 3.0 * Math.sin(tn * 0.19 + 0.4); // 6.2..12.2 m (3D dist stays in 6..13)
      height = 2.85 + 1.65 * Math.sin(tn * 0.15 + 1.3); // 1.2..4.5 m above the track
    }
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    trackPoint(target.s - cosA * dist, target.lateral + sinA * dist, height, _pos);

    // Look at the bike when beside / in front, slightly ahead of it when behind.
    const behindFrac = Math.max(0, cosA);
    trackPoint(
      target.s + 6.5 * behindFrac,
      target.lateral * (1 - 0.4 * behindFrac),
      1.2 + 0.4 * target.y,
      _look,
    );

    this.fovCurrent += (ATTRACT_FOV - this.fovCurrent) * expLerp(step, ATTRACT_FOV_K);
    this.applyCamera(_pos, _look, this.rollCurrent, reducedMotion);
  }

  /** Game-over: slow orbit around crash spot, radius ~7.5m, height ~3m, looking at target.worldPos + (0,0.9,0). */
  updateGameOver(
    dt: number,
    target: PlayerCameraTarget,
    reducedMotion = false,
  ): void {
    const step = sanitizeDt(dt);
    this.lastSpeedNorm = 0;
    this.lastBoosting = false;
    if (!this.initialized) {
      this.snap(target);
    }
    const center = target.worldPos;
    if (this.mode !== 'gameover') {
      // Begin the orbit from the camera's current azimuth so the cut is seamless.
      const dx = this.camera.position.x - center.x;
      const dz = this.camera.position.z - center.z;
      this.gameOverAngle = Math.hypot(dx, dz) > 1e-3 ? Math.atan2(dx, dz) : 0;
      this.gameOverPosValid = false;
    }
    this.mode = 'gameover';
    this.stepTransients(step);

    if (!reducedMotion) this.gameOverAngle += step * GAMEOVER_ORBIT_SPEED;
    const a = this.gameOverAngle;
    _orbitPos.set(
      center.x + Math.sin(a) * GAMEOVER_RADIUS,
      center.y + GAMEOVER_HEIGHT,
      center.z + Math.cos(a) * GAMEOVER_RADIUS,
    );
    _look.set(center.x, center.y + 0.9, center.z);

    if (!this.gameOverPosValid) {
      this.gameOverPos.copy(_orbitPos);
      this.gameOverPosValid = true;
    } else {
      this.gameOverPos.lerp(_orbitPos, expLerp(step, GAMEOVER_SMOOTH_K));
    }

    this.rollCurrent = reducedMotion ? 0 : this.rollCurrent * Math.exp(-ROLL_K * step);
    this.fovCurrent += (GAMEOVER_FOV - this.fovCurrent) * expLerp(step, GAMEOVER_FOV_K);
    this.applyCamera(this.gameOverPos, _look, this.rollCurrent, reducedMotion);
  }

  // ---------------------------------------------------------------------------

  private chaseFovTarget(speedNorm: number, boosting: boolean): number {
    return (
      CHASE_FOV_BASE +
      (CHASE_FOV_MAX_SPEED - CHASE_FOV_BASE) * speedNorm +
      (boosting ? CHASE_FOV_BOOST - CHASE_FOV_MAX_SPEED : 0)
    );
  }

  private stepTransients(dt: number): void {
    this.clock += dt;
    if (dt <= 0) return;
    this.shakeAmp *= Math.exp(-SHAKE_DECAY * dt);
    if (this.shakeAmp < 1e-4) this.shakeAmp = 0;
    this.fovKickDeg *= Math.exp(-KICK_DECAY * dt);
    if (Math.abs(this.fovKickDeg) < 1e-3) this.fovKickDeg = 0;
  }

  private stepChase(
    dt: number,
    target: PlayerCameraTarget,
    speedNorm: number,
    boosting: boolean,
    reducedMotion: boolean,
  ): void {
    if (dt > 1e-5) {
      const maxLat = PHYSICS.lateralMaxSpeed;
      const rawVel = clamp((target.lateral - this.prevLateral) / dt, -maxLat * 1.5, maxLat * 1.5);
      this.lateralVel += (rawVel - this.lateralVel) * expLerp(dt, VEL_K);
    }
    this.prevLateral = target.lateral;

    const lead = clamp(this.lateralVel * 0.25, -1.25, 1.25);
    const behindDes = CHASE_BEHIND + CHASE_PULLBACK * speedNorm;
    const lateralDes = target.lateral * 0.5 + lead;
    const heightDes = CHASE_HEIGHT + 0.5 * target.y;
    const lookLatDes = target.lateral * 0.55;
    const lookHeightDes = CHASE_LOOK_HEIGHT + 0.4 * target.y;

    const posA = expLerp(dt, CHASE_K);
    this.smBehind += (behindDes - this.smBehind) * posA;
    this.smLateral += (lateralDes - this.smLateral) * posA;
    this.smHeight += (heightDes - this.smHeight) * posA;
    const lookA = expLerp(dt, LOOK_K);
    this.smLookLat += (lookLatDes - this.smLookLat) * lookA;
    this.smLookHeight += (lookHeightDes - this.smLookHeight) * lookA;

    let rollTarget = 0;
    if (!reducedMotion) {
      const pose = getTrackPose(target.s, _pose);
      // Normalised curvature (peak ≈ 0.0048) scaled by 1.6, plus steering lean.
      const curve = clamp(pose.curvature / MAX_CURVATURE, -1, 1) * 1.6;
      const steer = clamp(this.lateralVel / PHYSICS.lateralMaxSpeed, -1, 1);
      // Negative rotateZ rolls the camera right, i.e. into a right-hand curve.
      rollTarget = -clamp(curve * 0.045 + steer * 0.035, -0.095, 0.095);
    }
    this.rollCurrent = reducedMotion
      ? 0
      : this.rollCurrent + (rollTarget - this.rollCurrent) * expLerp(dt, ROLL_K);

    const fovDes = this.chaseFovTarget(speedNorm, boosting);
    this.fovCurrent += (fovDes - this.fovCurrent) * expLerp(dt, FOV_K);
  }

  private applyChasePose(target: PlayerCameraTarget, reducedMotion: boolean): void {
    trackPoint(target.s - this.smBehind, this.smLateral, this.smHeight, _chasePos);
    trackPoint(target.s + CHASE_LOOK_AHEAD, this.smLookLat, this.smLookHeight, _chaseLook);
    this.applyCamera(_chasePos, _chaseLook, this.rollCurrent, reducedMotion);
  }

  private applyCamera(pos: THREE.Vector3, look: THREE.Vector3, roll: number, reducedMotion: boolean): void {
    const cam = this.camera;
    cam.position.copy(pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);

    const amp = reducedMotion ? 0 : this.shakeAmp;
    let shakeX = 0;
    let shakeY = 0;
    let shakeRoll = 0;
    let pitch = 0;
    let yaw = 0;
    if (amp > 0) {
      const t = this.clock;
      shakeX = (Math.sin(t * 43.1) * 0.65 + Math.sin(t * 71.7 + 0.8) * 0.35) * amp;
      shakeY = (Math.sin(t * 37.7 + 1.3) * 0.65 + Math.sin(t * 63.3 + 2.4) * 0.35) * amp * 0.8;
      shakeRoll = Math.sin(t * 39.3 + 0.9) * amp * 0.05;
      pitch = Math.sin(t * 51.3 + 0.4) * amp * 0.035;
      yaw = Math.sin(t * 47.9 + 2.1) * amp * 0.03;
    }

    const totalRoll = roll + shakeRoll;
    if (totalRoll !== 0) cam.rotateZ(totalRoll);

    if (amp > 0) {
      _axisRight.set(1, 0, 0).applyQuaternion(cam.quaternion);
      _axisUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
      cam.position.addScaledVector(_axisRight, shakeX).addScaledVector(_axisUp, shakeY);
      if (pitch !== 0) cam.rotateX(pitch);
      if (yaw !== 0) cam.rotateY(yaw);
    }

    const nextFov = clamp(this.fovCurrent + this.fovKickDeg, 20, 120);
    if (Math.abs(cam.fov - nextFov) > 1e-4) {
      cam.fov = nextFov;
      cam.updateProjectionMatrix();
    }
  }
}
