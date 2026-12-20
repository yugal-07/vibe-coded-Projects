// NEONFALL — pooled particle bursts rendered in a single THREE.Points draw call.
// CPU-simulated in fixed typed arrays; positions/colors/sizes/alphas are compacted
// into dynamic buffer attributes each frame. Soft round sprites are computed in
// the fragment shader (no textures) and blended additively.
import * as THREE from 'three';
import type { QualityTier } from '../core/types';

export type ParticleKind = 'spark' | 'shard' | 'hit' | 'boost' | 'heal' | 'gate' | 'land';

const MAX_PARTICLES = 900;
const CAPACITY: Record<QualityTier, number> = { low: 200, medium: 450, high: 900 };

const rand = (min: number, max: number): number => min + Math.random() * (max - min);

// Scratch outputs so hot paths stay allocation-free.
let _dx = 0;
let _dy = 1;
let _dz = 0;
let _cr = 1;
let _cg = 1;
let _cb = 1;
const _col = new THREE.Color();
const _dir = new THREE.Vector3();

/** Random unit vector with an upward bias. Result in _dx/_dy/_dz. */
function randomDir(upBias: number): void {
  const y = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const x = r * Math.cos(a);
  const z = r * Math.sin(a);
  const yy = y + upBias;
  const len = Math.hypot(x, yy, z) || 1;
  _dx = x / len;
  _dy = yy / len;
  _dz = z / len;
}

/** Pick a palette colour (or the override) into _cr/_cg/_cb, with slight brightness jitter. */
function pickColor(palette: readonly number[], override?: string | number): void {
  if (override !== undefined) {
    _col.set(override);
    const k = rand(0.78, 1.15);
    _cr = Math.min(1, _col.r * k);
    _cg = Math.min(1, _col.g * k);
    _cb = Math.min(1, _col.b * k);
    return;
  }
  _col.setHex(palette[(Math.random() * palette.length) | 0]);
  _cr = _col.r;
  _cg = _col.g;
  _cb = _col.b;
}

const PALETTE = {
  spark: [0xffa22e, 0xffc857, 0xfff3d1, 0xff7a1f],
  shard: [0x4df3ff, 0x9df6ff, 0xffffff, 0x6fe9ff],
  hit: [0xff5a1f, 0xff2a2a, 0xffd24a, 0xff8a2a],
  hitEmber: [0x7a2c12, 0x5a1e0c, 0xa8431a],
  boost: [0x3fa9ff, 0x4df3ff, 0xbfe9ff],
  heal: [0x5dffa0, 0x2ee6c8, 0xc8ffe0],
  gate: [0xfff6d8, 0xffd166, 0xffb347, 0xffffff],
  land: [0xcfd6e6, 0x8f98b3, 0x8f98b3, 0xffd9a0],
  trail: [0x4df3ff, 0x7fb8ff, 0xffffff],
} as const;

function defaultCount(kind: ParticleKind): number {
  switch (kind) {
    case 'spark':
      return 12;
    case 'shard':
      return (rand(12, 19)) | 0; // 12..18
    case 'hit':
      return (rand(40, 61)) | 0; // 40..60
    case 'boost':
      return (rand(10, 17)) | 0; // 10..16
    case 'heal':
      return 20;
    case 'gate':
      return 40;
    case 'land':
      return (rand(10, 15)) | 0; // 10..14
  }
}

const VERT = /* glsl */ `
uniform float uPixelRatio;
attribute vec3 color;
attribute float size;
attribute float alpha;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  vAlpha = alpha;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mvPosition.z, 0.001);
  gl_PointSize = clamp(size * 520.0 * uPixelRatio / dist, 1.0, 64.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d2 = dot(p, p);
  if (d2 > 0.25) discard;
  float soft = 1.0 - sqrt(d2) * 2.0;
  float halo = soft * soft;
  float core = halo * halo * halo;
  float a = min(1.0, (halo * 0.7 + core * 0.6) * vAlpha);
  gl_FragColor = vec4(vColor * (0.85 + core), a);
}
`;

export class ParticleSystem {
  readonly points: THREE.Points;

  private readonly scene: THREE.Scene;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;

  private readonly outPos = new Float32Array(MAX_PARTICLES * 3);
  private readonly outCol = new Float32Array(MAX_PARTICLES * 3);
  private readonly outSize = new Float32Array(MAX_PARTICLES);
  private readonly outAlpha = new Float32Array(MAX_PARTICLES);

  private readonly px = new Float32Array(MAX_PARTICLES);
  private readonly py = new Float32Array(MAX_PARTICLES);
  private readonly pz = new Float32Array(MAX_PARTICLES);
  private readonly vx = new Float32Array(MAX_PARTICLES);
  private readonly vy = new Float32Array(MAX_PARTICLES);
  private readonly vz = new Float32Array(MAX_PARTICLES);
  private readonly life = new Float32Array(MAX_PARTICLES);
  private readonly maxLife = new Float32Array(MAX_PARTICLES);
  private readonly size = new Float32Array(MAX_PARTICLES);
  private readonly r = new Float32Array(MAX_PARTICLES);
  private readonly g = new Float32Array(MAX_PARTICLES);
  private readonly b = new Float32Array(MAX_PARTICLES);
  private readonly alpha0 = new Float32Array(MAX_PARTICLES);
  private readonly drag = new Float32Array(MAX_PARTICLES);
  private readonly gravity = new Float32Array(MAX_PARTICLES);
  private readonly alive = new Uint8Array(MAX_PARTICLES);

  private cap: number;
  private head = 0;
  private count = 0;

  constructor(scene: THREE.Scene, quality: QualityTier = 'high') {
    this.scene = scene;
    this.cap = CAPACITY[quality];

    this.posAttr = new THREE.BufferAttribute(this.outPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.outCol, 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.outSize, 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.outAlpha, 1).setUsage(THREE.DynamicDrawUsage);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colAttr);
    this.geometry.setAttribute('size', this.sizeAttr);
    this.geometry.setAttribute('alpha', this.alphaAttr);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
  }

  setPixelRatio(ratio: number): void {
    this.material.uniforms.uPixelRatio.value = ratio;
  }

  /** Shrink the active pool; slots past the new capacity are dropped immediately. */
  setQuality(q: QualityTier): void {
    const next = CAPACITY[q];
    if (next === this.cap) return;
    if (next < this.cap) {
      for (let i = next; i < this.cap; i++) {
        if (this.alive[i]) {
          this.alive[i] = 0;
          this.count--;
        }
      }
      this.head %= next;
    }
    this.cap = next;
  }

  /** Spawn a preset burst at `origin`, optionally overriding count and/or colour. */
  burst(origin: THREE.Vector3, kind: ParticleKind, count?: number, color?: string | number): void {
    const requested = count !== undefined ? Math.floor(count) : defaultCount(kind);
    if (!(requested > 0)) return;
    const n = Math.min(requested, this.cap);
    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;

    switch (kind) {
      case 'spark': {
        for (let i = 0; i < n; i++) {
          randomDir(0.25);
          const sp = rand(6, 17);
          pickColor(PALETTE.spark, color);
          this.emit(
            ox + _dx * 0.05, oy + _dy * 0.05, oz + _dz * 0.05,
            _dx * sp, _dy * sp, _dz * sp,
            rand(0.35, 0.8), rand(0.07, 0.13), rand(0.9, 1),
            1.6, -11,
          );
        }
        break;
      }
      case 'shard': {
        for (let i = 0; i < n; i++) {
          randomDir(0.55);
          const sp = rand(3.5, 8.5);
          pickColor(PALETTE.shard, color);
          this.emit(
            ox, oy, oz,
            _dx * sp, _dy * sp, _dz * sp,
            rand(0.3, 0.6), rand(0.1, 0.2), 1,
            1.8, -4.5,
          );
        }
        break;
      }
      case 'hit': {
        const emberCount = Math.round(n * 0.25);
        for (let i = 0; i < n; i++) {
          if (i < emberCount) {
            // Dark-ish embers that hang behind the blast.
            randomDir(0.45);
            const sp = rand(2.5, 7);
            pickColor(PALETTE.hitEmber, color);
            this.emit(
              ox, oy, oz,
              _dx * sp, _dy * sp, _dz * sp,
              rand(0.55, 1.1), rand(0.08, 0.16), rand(0.5, 0.75),
              1, -12,
            );
          } else if (Math.random() < 0.25) {
            // Long-lived streaks.
            randomDir(0.25);
            const sp = rand(13, 24);
            pickColor(PALETTE.hit, color);
            this.emit(
              ox, oy, oz,
              _dx * sp, _dy * sp, _dz * sp,
              rand(0.85, 1.1), rand(0.06, 0.1), 1,
              0.7, -18,
            );
          } else {
            randomDir(0.35);
            const sp = rand(7, 20);
            pickColor(PALETTE.hit, color);
            this.emit(
              ox, oy, oz,
              _dx * sp, _dy * sp, _dz * sp,
              rand(0.4, 0.75), rand(0.12, 0.26), 1,
              1.3, -18,
            );
          }
        }
        break;
      }
      case 'boost': {
        for (let i = 0; i < n; i++) {
          randomDir(0.15);
          const sp = rand(5, 12);
          pickColor(PALETTE.boost, color);
          this.emit(
            ox, oy, oz,
            _dx * sp, _dy * sp, _dz * sp,
            rand(0.2, 0.4), rand(0.1, 0.18), 0.95,
            3.2, -1,
          );
        }
        break;
      }
      case 'heal': {
        for (let i = 0; i < n; i++) {
          pickColor(PALETTE.heal, color);
          const a = Math.random() * Math.PI * 2;
          const rad = Math.random() * 0.35;
          this.emit(
            ox + Math.cos(a) * rad, oy + rand(-0.2, 0.2), oz + Math.sin(a) * rad,
            rand(-0.9, 0.9), rand(1.6, 4.2), rand(-0.9, 0.9),
            rand(0.5, 0.95), rand(0.08, 0.17), 1,
            1.4, 0.6,
          );
        }
        break;
      }
      case 'gate': {
        for (let i = 0; i < n; i++) {
          randomDir(0.8);
          const sp = rand(4, 13);
          pickColor(PALETTE.gate, color);
          this.emit(
            ox, oy, oz,
            _dx * sp, _dy * sp, _dz * sp,
            rand(0.6, 1.2), rand(0.12, 0.28), 1,
            1.2, -7,
          );
        }
        break;
      }
      case 'land': {
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = rand(1.2, 4);
          pickColor(PALETTE.land, color);
          this.emit(
            ox + Math.cos(a) * 0.15, oy + Math.random() * 0.1, oz + Math.sin(a) * 0.15,
            Math.cos(a) * sp, rand(0.6, 2.2), Math.sin(a) * sp,
            rand(0.3, 0.55), rand(0.12, 0.24), 0.85,
            2.6, -6,
          );
        }
        break;
      }
    }
  }

  /** Small engine/drift emission: a couple of short-lived motes drifting along `dir`. */
  trail(origin: THREE.Vector3, dir: THREE.Vector3, color?: string | number): void {
    _dir.copy(dir);
    if (_dir.lengthSq() > 1e-6) _dir.normalize();
    else _dir.set(0, 0, -1);
    const dxN = _dir.x;
    const dyN = _dir.y;
    const dzN = _dir.z;

    for (let i = 0; i < 2; i++) {
      randomDir(0.1);
      const sp = rand(0.6, 2.4);
      pickColor(PALETTE.trail, color);
      this.emit(
        origin.x + _dx * 0.06, origin.y + _dy * 0.06, origin.z + _dz * 0.06,
        dxN * sp + _dx * 0.5, dyN * sp + _dy * 0.5, dzN * sp + _dz * 0.5,
        rand(0.2, 0.36), rand(0.07, 0.12), 0.85,
        2.8, 0,
      );
    }
  }

  update(dt: number, _time: number): void {
    if (!(dt > 0) || this.count === 0) return;
    const step = Math.min(dt, 0.05);
    const { px, py, pz, vx, vy, vz, life, maxLife, drag, gravity, size, r, g, b, alpha0, alive } = this;
    const outPos = this.outPos;
    const outCol = this.outCol;
    const outSize = this.outSize;
    const outAlpha = this.outAlpha;

    let n = 0;
    for (let i = 0; i < this.cap; i++) {
      if (alive[i] === 0) continue;
      const l = life[i] - step;
      if (l <= 0) {
        alive[i] = 0;
        this.count--;
        continue;
      }
      life[i] = l;

      const damp = Math.exp(-drag[i] * step);
      const nvx = vx[i] * damp;
      const nvy = vy[i] * damp + gravity[i] * step;
      const nvz = vz[i] * damp;
      vx[i] = nvx;
      vy[i] = nvy;
      vz[i] = nvz;

      const x = px[i] + nvx * step;
      const y = py[i] + nvy * step;
      const z = pz[i] + nvz * step;
      px[i] = x;
      py[i] = y;
      pz[i] = z;

      const f = l / maxLife[i];
      const fadeIn = Math.min(1, 0.55 + (maxLife[i] - l) * 30);
      const fadeOut = Math.min(1, f * 2.5); // last 40% of life fades out
      const o = n * 3;
      outPos[o] = x;
      outPos[o + 1] = y;
      outPos[o + 2] = z;
      outCol[o] = r[i];
      outCol[o + 1] = g[i];
      outCol[o + 2] = b[i];
      outSize[n] = size[i] * (0.5 + 0.5 * f);
      outAlpha[n] = alpha0[i] * fadeIn * fadeOut;
      n++;
    }

    if (n > 0) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, n);
    this.points.visible = n > 0;
  }

  dispose(): void {
    this.scene.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
    this.alive.fill(0);
    this.count = 0;
    this.head = 0;
    this.geometry.setDrawRange(0, 0);
    this.points.visible = false;
  }

  /** Write one particle into the ring buffer, overwriting the oldest slot. Colour comes from _cr/_cg/_cb. */
  private emit(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size: number, alpha: number,
    drag: number, gravity: number,
  ): void {
    const i = this.head;
    this.head = (i + 1) % this.cap;
    if (!this.alive[i]) this.count++;
    this.alive[i] = 1;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.r[i] = _cr;
    this.g[i] = _cg;
    this.b[i] = _cb;
    this.alpha0[i] = alpha;
    this.drag[i] = drag;
    this.gravity[i] = gravity;
  }
}
