// NEONFALL — the giant celestial body in the sky (banded sun, eclipse, furnace, rift).
// A single camera-following shader billboard parked ~800 units out along a fixed direction.
import * as THREE from 'three';
import type { QualityTier, SunStyle, Theme } from '../core/types';

const SKY_DISTANCE = 800;
const PLANE_SIZE = 360;
const SKY_DIR = new THREE.Vector3(-0.05, 0.29, -1).normalize();
const STYLE_INDEX: Record<SunStyle, number> = { banded: 0, eclipse: 1, furnace: 2, rift: 3 };
const QUALITY_OCTAVES: Record<QualityTier, number> = { low: 2, medium: 3, high: 5 };

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uStyle;    // 0 banded, 1 eclipse, 2 furnace, 3 rift
uniform float uQuality;  // fbm octaves: low 2, medium 3, high 5
uniform vec3 uCore;
uniform vec3 uEdge;
uniform vec3 uSkyBottom;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
varying vec2 vUv;

float pfHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float pfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = pfHash(i);
  float b = pfHash(i + vec2(1.0, 0.0));
  float c = pfHash(i + vec2(0.0, 1.0));
  float d = pfHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float pfFbm(vec2 p) {
  float sum = 0.0;
  float norm = 0.0;
  float amp = 0.55;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    if (float(i) >= uQuality) break;
    sum += amp * pfNoise(p);
    norm += amp;
    p = rot * p * 2.02 + vec2(17.3, 9.1);
    amp *= 0.5;
  }
  return sum / max(norm, 1e-4);
}

// Gaussian band centered at center.
float pfBand(float x, float center, float width) {
  float d = (x - center) / width;
  return exp(-d * d);
}

// Angular kite-shard silhouette in polar space around angle a.
float pfShard(float ang, float r, float a, float rc, float w, float h) {
  float da = atan(sin(ang - a), cos(ang - a));
  vec2 q = vec2(da * r, r - rc);
  return abs(q.x) / w + abs(q.y) / h + 0.35 * max(q.y, 0.0) / h;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float t = uTime;
  float pulse = 0.93 + 0.07 * sin(t * 1.15);
  float ang = atan(p.y, p.x + 1e-5);

  // rgb is premultiplied: solid surface + emitted light. cover is opaque alpha.
  vec3 rgb = vec3(0.0);
  float cover = 0.0;
  float glowA = 0.0;

  if (uStyle < 0.5) {
    // ---- banded: huge synthwave sun, horizontal slice cutouts, warm halo ----
    float R = 0.60;
    float ny = clamp((p.y + R) / (2.0 * R), 0.0, 1.0);
    vec3 disc = mix(uEdge, uCore, smoothstep(0.0, 0.9, ny));
    disc = mix(disc, uAccent, 0.35 * smoothstep(0.55, 1.0, ny));
    float plasma = pfFbm(p * 2.4 + vec2(t * 0.05, -t * 0.04));
    disc *= 0.86 + 0.28 * plasma;

    float below = 0.10 - p.y;
    float slice = 1.0;
    if (below > 0.0) {
      float f = fract(below * 5.5);
      float k = clamp(below / 0.70, 0.0, 1.0);
      float gap = mix(0.06, 0.60, k * k);
      float aa = 0.05;
      slice = smoothstep(gap, gap + aa, f) * (1.0 - smoothstep(1.0 - aa, 1.0, f));
    }
    float discMask = smoothstep(R, R - 0.02, r);
    float rim = pfBand(r, R - 0.008, 0.026);
    float halo = exp(-max(r - R, 0.0) * 5.0) * (1.0 - smoothstep(0.70, 0.97, r)) * mix(1.0, 0.25, discMask);
    float warm = exp(-max(r - R, 0.0) * 14.0) * (1.0 - smoothstep(0.66, 0.92, r)) * mix(1.0, 0.3, discMask);

    rgb += disc * discMask * slice;
    cover = discMask * slice;
    rgb += mix(uAccent, uCore, 0.5) * rim * 0.65 * pulse * discMask;
    rgb += mix(uAccent, uCore, 0.6) * warm * 0.55 * pulse;
    rgb += mix(uEdge, uSecondary, 0.45) * halo * 0.40 * pulse;
    glowA = halo * 0.32 * pulse + warm * 0.35 * pulse + rim * 0.25 * pulse;
  } else if (uStyle < 1.5) {
    // ---- eclipse: dark moon, thin brilliant corona ring, lens halo ----
    float R = 0.44;
    float maria = 0.72 + 0.56 * pfFbm(p * 4.0 + vec2(t * 0.015, 0.0));
    vec3 moon = mix(uSkyBottom, uEdge, 0.22) * 0.042 * maria;
    float earthshine = smoothstep(R - 0.12, R, r) * smoothstep(0.05, 0.45, -p.y) * smoothstep(0.05, 0.45, -p.x);
    moon += uSkyBottom * 0.2 * earthshine;
    float discMask = smoothstep(R, R - 0.015, r);

    vec2 dirp = vec2(cos(ang), sin(ang));
    float ring = pfBand(r, R, 0.022);
    float streamers = 0.55 + 0.45 * pfNoise(dirp * 4.0 + vec2(t * 0.04, 0.0)) * pfNoise(dirp * 1.7 - vec2(0.0, t * 0.06));
    float corona = exp(-max(r - R, 0.0) * mix(8.5, 5.5, streamers)) * (0.5 + 0.5 * streamers) * (1.0 - discMask);
    float halo = exp(-r * r * 2.6) * (1.0 - smoothstep(0.58, 0.97, r)) * mix(0.16, 1.0, 1.0 - discMask);
    float px = p.x * p.x;
    float streak = pfBand(p.y, 0.0, 0.022) * exp(-px * px * 7.0);
    vec2 gp = p - vec2(-0.31, 0.31);
    float glint = exp(-dot(gp, gp) * 520.0);

    rgb += moon * discMask;
    cover = discMask;
    rgb += mix(uCore, uAccent, 0.35) * ring * 1.65 * pulse;
    rgb += mix(uEdge, uPrimary, 0.5) * corona * 0.5 * pulse;
    rgb += mix(uPrimary, uSecondary, 0.35) * halo * 0.24 * pulse;
    rgb += mix(uCore, uSecondary, 0.25) * streak * 0.5 * pulse;
    rgb += uCore * glint * 1.5 * pulse;
    glowA = ring * 0.6 * pulse + corona * 0.32 * pulse + halo * 0.3 * pulse + streak * 0.35 * pulse + glint * 0.5 * pulse;
  } else if (uStyle < 2.5) {
    // ---- furnace: brooding plasma orb, dark smoke bands, fiery halo ----
    float R = 0.54;
    vec2 q = p * 2.3;
    float n1 = pfFbm(q + vec2(t * 0.06, t * 0.04));
    float n2 = pfFbm(q * 1.85 + vec2(-t * 0.09, -n1 * 1.7) + 4.1);
    float plasma = n1 * 0.62 + n2 * 0.38;
    float heat = clamp(r / R + (plasma - 0.5) * 0.6, 0.0, 1.0);
    vec3 orb = mix(uCore, uEdge, smoothstep(0.08, 0.82, heat));
    orb = mix(orb, uSecondary, smoothstep(0.5, 1.0, heat) * 0.65);
    float band = sin(p.y * 8.5 + plasma * 6.0 + p.x * 1.5 + t * 0.22) * 0.5 + 0.5;
    float smoke = smoothstep(0.54, 0.94, band + (n2 - 0.5) * 0.55);
    orb *= 1.0 - 0.74 * smoke * smoothstep(0.08, 0.5, heat);
    float veins = smoothstep(0.58, 0.78, n1) * (1.0 - smoothstep(0.35, 0.82, heat));
    orb += uAccent * veins * 0.42;
    orb *= 1.0 - 0.32 * smoothstep(0.74, 1.0, r / R);

    float discMask = smoothstep(R, R - 0.022, r);
    float halo = exp(-max(r - R, 0.0) * 4.4) * (1.0 - smoothstep(0.66, 0.97, r)) * mix(0.25, 1.0, 1.0 - discMask);
    float flick = 0.85 + 0.15 * sin(t * 2.1 + r * 5.0);
    rgb += orb * discMask * (0.92 + 0.08 * pulse);
    cover = discMask;
    rgb += mix(uEdge, uSecondary, 0.35 + 0.25 * plasma) * halo * 0.5 * pulse * flick;
    glowA = halo * 0.42 * pulse;
  } else {
    // ---- rift: shattered violet singularity, bright ring, accretion arcs, shards ----
    float R = 0.44;
    vec3 inner = mix(vec3(0.004, 0.001, 0.012), uSkyBottom * 0.16, smoothstep(0.0, R, r));
    inner += uPrimary * 0.10 * exp(-r * 12.0);
    float discMask = smoothstep(R, R - 0.02, r);
    float ring = pfBand(r, R, 0.024 + 0.006 * sin(t * 1.7));

    float s0 = pfShard(ang, r, 0.62 + 0.04 * sin(t * 0.19), 0.63, 0.13, 0.10);
    float s1 = pfShard(ang, r, 2.48 + 0.04 * sin(t * 0.17 + 1.3), 0.58, 0.16, 0.12);
    float s2 = pfShard(ang, r, 3.86 + 0.04 * sin(t * 0.23 + 2.1), 0.69, 0.11, 0.09);
    float s3 = pfShard(ang, r, 5.22 + 0.04 * sin(t * 0.13 + 3.4), 0.56, 0.15, 0.11);
    float shape = min(min(s0, s1), min(s2, s3));
    float shardMask = smoothstep(1.0, 0.88, shape);
    float shardRim = smoothstep(0.78, 0.90, shape) * shardMask;
    float block = max(discMask, shardMask);

    float halo = exp(-max(r - R, 0.0) * 3.4) * (1.0 - smoothstep(0.56, 0.97, r)) * (1.0 - block);
    float swirl = pfFbm(p * 2.6 + vec2(t * 0.04, -t * 0.025));
    halo *= 0.7 + 0.55 * swirl;

    float open = 1.0 - shardMask;
    float a1 = pfBand(r, 0.56, 0.015) * smoothstep(0.45, 0.85, sin(ang * 2.0 - t * 0.55)) * open;
    float a2 = pfBand(r, 0.66, 0.012) * smoothstep(0.55, 0.90, sin(ang * 3.0 + t * 0.40 + 1.7)) * open;
    float a3 = pfBand(r, 0.76, 0.019) * smoothstep(0.60, 0.92, sin(ang - t * 0.30 + 4.0)) * open;

    rgb += inner * discMask;
    rgb += mix(uSkyBottom, vec3(0.012, 0.004, 0.035), 0.7) * 0.16 * shardMask;
    cover = block;
    rgb += mix(uPrimary, uCore, 0.5) * ring * 1.55 * pulse;
    rgb += uSecondary * a1 * 0.9 * pulse;
    rgb += uAccent * a2 * 1.0 * pulse;
    rgb += mix(uPrimary, uAccent, 0.4) * a3 * 0.55 * pulse;
    rgb += mix(mix(uPrimary, uSkyBottom, 0.38), uSecondary, 0.15 + 0.2 * swirl) * halo * 0.46 * pulse;
    rgb += mix(uAccent, uCore, 0.4) * shardRim * 1.2 * pulse;
    glowA = ring * 0.55 * pulse + (a1 + a2 + a3) * 0.45 * pulse + halo * 0.4 * pulse + shardRim * 0.35 * pulse;
  }

  // Circular alpha falloff so the plane border is never visible.
  float falloff = 1.0 - smoothstep(0.74, 0.97, r);
  vec3 outRgb = rgb * falloff;
  float outA = clamp(cover + glowA * 0.55, 0.0, 1.0) * falloff;
  gl_FragColor = vec4(outRgb, outA);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Planet {
  readonly group: THREE.Group;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly uniforms: {
    uTime: THREE.IUniform<number>;
    uStyle: THREE.IUniform<number>;
    uQuality: THREE.IUniform<number>;
    uCore: THREE.IUniform<THREE.Color>;
    uEdge: THREE.IUniform<THREE.Color>;
    uSkyBottom: THREE.IUniform<THREE.Color>;
    uPrimary: THREE.IUniform<THREE.Color>;
    uSecondary: THREE.IUniform<THREE.Color>;
    uAccent: THREE.IUniform<THREE.Color>;
  };
  private paletteKey = '';

  constructor(scene: THREE.Scene) {
    this.uniforms = {
      uTime: { value: 0 },
      uStyle: { value: 0 },
      uQuality: { value: QUALITY_OCTAVES.high },
      uCore: { value: new THREE.Color('#fff0a8') },
      uEdge: { value: new THREE.Color('#ff2d8a') },
      uSkyBottom: { value: new THREE.Color('#ff3d81') },
      uPrimary: { value: new THREE.Color('#4df3ff') },
      uSecondary: { value: new THREE.Color('#ff2d8a') },
      uAccent: { value: new THREE.Color('#ffcf5c') },
    };

    this.geometry = new THREE.PlaneGeometry(PLANE_SIZE, PLANE_SIZE);
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      // premultiplied NormalBlending = ONE, ONE_MINUS_SRC_ALPHA: glow adds, the dark disc still occludes.
      blending: THREE.NormalBlending,
      premultipliedAlpha: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.name = 'PlanetBillboard';
    mesh.renderOrder = -90;
    mesh.frustumCulled = false;

    this.group = new THREE.Group();
    this.group.name = 'Planet';
    this.group.add(mesh);
    scene.add(this.group);
  }

  update(_dt: number, time: number, camPos: THREE.Vector3, theme: Theme): void {
    this.group.position.copy(camPos).addScaledVector(SKY_DIR, SKY_DISTANCE);
    this.uniforms.uTime.value = time;
    this.uniforms.uStyle.value = STYLE_INDEX[theme.sunStyle];

    const key = `${theme.sunCore}|${theme.sunEdge}|${theme.skyBottom}|${theme.primary}|${theme.secondary}|${theme.accent}`;
    if (key !== this.paletteKey) {
      this.paletteKey = key;
      this.uniforms.uCore.value.set(theme.sunCore);
      this.uniforms.uEdge.value.set(theme.sunEdge);
      this.uniforms.uSkyBottom.value.set(theme.skyBottom);
      this.uniforms.uPrimary.value.set(theme.primary);
      this.uniforms.uSecondary.value.set(theme.secondary);
      this.uniforms.uAccent.value.set(theme.accent);
    }
  }

  setQuality(q: QualityTier): void {
    this.uniforms.uQuality.value = QUALITY_OCTAVES[q];
  }

  dispose(): void {
    this.group.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
