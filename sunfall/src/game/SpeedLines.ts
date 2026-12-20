// NEONFALL — camera-attached anime/sci-fi speed streaks that sell boost velocity.
// One LineSegments draw call; motion, tapering and wrapping happen in the shader.
import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import type { QualityTier } from '../core/types';

const TUNNEL_LEN = 56; // z from -4 (near) to -60 (far) in camera space
const Z_NEAR = -4;
const Z_FAR = -60;
const RADIUS_MIN = 2.2;
const RADIUS_MAX = 16;
const SPEED_BASE = 28; // units/s as soon as streaks are visible
const SPEED_BOOST = 182; // extra units/s at full boost
const STREAK_COUNTS: Record<QualityTier, number> = { low: 36, medium: 80, high: 140 };
const MAX_STREAKS = STREAK_COUNTS.high;
const DEFAULT_COLOR = 0x66f5ff;

const VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uTravel;

attribute float aEnd; // 0 = tail (far), 1 = head (near)
attribute float aSeed;

varying float vAlpha;
varying float vSeed;

const float Z_FAR = ${Z_FAR.toFixed(1)};
const float Z_NEAR = ${Z_NEAR.toFixed(1)};

void main() {
  // position.xy = fixed point in the tunnel cross-section, position.z = wrap phase.
  float phase = fract(position.z + uTravel);
  float zHead = mix(Z_FAR, Z_NEAR, phase);
  float streakLen = mix(1.2, 8.0, uIntensity) * (0.55 + 0.9 * aSeed);
  float zTail = max(zHead - streakLen, Z_FAR);
  float z = mix(zTail, zHead, aEnd);

  float farFade = smoothstep(0.0, 0.12, phase);
  float nearFade = 1.0 - smoothstep(0.86, 1.0, phase);
  float flicker = 0.82 + 0.18 * sin(uTime * (5.0 + aSeed * 9.0) + aSeed * 37.0);
  float taper = mix(0.12, 1.0, aEnd);

  vAlpha = farFade * nearFade * flicker * taper;
  vSeed = aSeed;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, z, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uOpacity;

varying float vAlpha;
varying float vSeed;

void main() {
  // White-hot core tinted toward the theme colour.
  vec3 col = mix(uColor, vec3(1.0), 0.3 + 0.4 * vSeed * uIntensity);
  float vis = clamp(uIntensity * 1.25, 0.0, 1.0);
  float alpha = clamp(vAlpha * vis * uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(col * (0.55 + 0.8 * uIntensity), alpha);
  #include <colorspace_fragment>
}
`;

export class SpeedLines {
  readonly object: THREE.Object3D;

  private readonly line: THREE.LineSegments;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly positions = new Float32Array(MAX_STREAKS * 2 * 3);
  private readonly ends = new Float32Array(MAX_STREAKS * 2);
  private readonly seeds = new Float32Array(MAX_STREAKS * 2);
  private readonly posAttr: THREE.BufferAttribute;
  private readonly endAttr: THREE.BufferAttribute;
  private readonly seedAttr: THREE.BufferAttribute;
  private readonly uIntensity = { value: 0 };
  private readonly uTime = { value: 0 };
  private readonly uTravel = { value: 0 };
  private readonly uColor = { value: new THREE.Color(DEFAULT_COLOR) };
  private readonly uOpacity = { value: 1 };
  private travel = 0;
  private reducedMotion = false;

  constructor(scene: THREE.Scene, quality: QualityTier = 'high') {
    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.endAttr = new THREE.BufferAttribute(this.ends, 1);
    this.seedAttr = new THREE.BufferAttribute(this.seeds, 1);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aEnd', this.endAttr);
    this.geometry.setAttribute('aSeed', this.seedAttr);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uIntensity: this.uIntensity,
        uTime: this.uTime,
        uColor: this.uColor,
        uOpacity: this.uOpacity,
        uTravel: this.uTravel,
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.line = new THREE.LineSegments(this.geometry, this.material);
    this.line.name = 'SpeedLines';
    this.line.frustumCulled = false;
    this.line.renderOrder = 20;
    this.line.visible = false;
    this.object = this.line;
    scene.add(this.line);
    this.rebuild(quality);
  }

  setColor(color: string | number): void {
    this.uColor.value.set(color);
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    if (on) this.line.visible = false;
  }

  setQuality(q: QualityTier): void {
    this.rebuild(q);
  }

  /** intensity 0..1 (e.g. boost ramp). */
  update(dt: number, time: number, camera: THREE.Camera, intensity: number): void {
    const k = Math.min(1, Math.max(0, intensity));
    if (this.reducedMotion || k < 0.02) {
      this.line.visible = false;
      return;
    }

    // Ride the camera so the tunnel coordinates stay in camera space.
    camera.getWorldPosition(this.line.position);
    camera.getWorldQuaternion(this.line.quaternion);
    this.line.visible = true;

    const speed = SPEED_BASE + SPEED_BOOST * k;
    this.travel = (this.travel + (Math.max(0, dt) * speed) / TUNNEL_LEN) % 1;

    this.uIntensity.value = k;
    this.uTime.value = time;
    this.uTravel.value = this.travel;
  }

  dispose(): void {
    this.line.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private rebuild(quality: QualityTier): void {
    const count = STREAK_COUNTS[quality];
    const rand = mulberry32(0x51ee0 + count);
    for (let i = 0; i < count; i++) {
      // One streak per angular sector (jittered); area-weighted radius keeps
      // most streaks on the periphery so the centre track stays clear.
      const angle = ((i + rand() * 0.6) / count) * Math.PI * 2;
      const radius = RADIUS_MIN + (RADIUS_MAX - RADIUS_MIN) * Math.sqrt(rand());
      const phase = (i * 0.6180339887498949 + rand() * 0.2) % 1;
      const seed = rand();
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      const p = i * 6;
      this.positions[p] = x;
      this.positions[p + 1] = y;
      this.positions[p + 2] = phase;
      this.positions[p + 3] = x;
      this.positions[p + 4] = y;
      this.positions[p + 5] = phase;
      const v = i * 2;
      this.ends[v] = 0;
      this.ends[v + 1] = 1;
      this.seeds[v] = seed;
      this.seeds[v + 1] = seed;
    }
    this.posAttr.needsUpdate = true;
    this.endAttr.needsUpdate = true;
    this.seedAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, count * 2);
  }
}
