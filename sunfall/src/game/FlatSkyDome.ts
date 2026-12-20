// SUNFALL — flat posterized sky dome: crisp horizontal colour bands, two-tone cel clouds, sparse stars.
import * as THREE from 'three';
import type { QualityTier, Theme } from '../core/types';

const SKY_RADIUS = 900;
const BAND_COUNT = 7;
/** Linear luminance ceiling (~#E8E0C8) so ACES + bloom leave the flat bands alone. */
const MAX_BAND_LUM = 0.74;
const CREAM = new THREE.Color('#e8e0c8');
const STAR_COLOR = new THREE.Color('#ece3cc');
const COLOR_LERP_RATE = 3.5;
/** skyTop linear luminance below which stars fade in (full stars below 0.03). */
const STAR_DARK_LUM = 0.08;
const STAR_FADE_RANGE = 0.05;
/** Placeholder palette shown only if the dome is rendered before its first update(). */
const INITIAL_BANDS = [
  '#3a2a20',
  '#e6c58a',
  '#d9a45e',
  '#b98752',
  '#8f6a48',
  '#55545a',
  '#2f3a48',
] as const;

const VERTEX = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uBands[7];
uniform float uTime;
uniform float uOctaves; // cloud fbm octaves: low 2, medium 3, high 4
uniform float uLayers;  // 2 layers, 3 on high
uniform vec3 uCloudLight;
uniform vec3 uCloudDark;
uniform float uStars;   // 0..1 fade for dark skies
uniform vec3 uStarColor;

varying vec3 vWorldPos;

// Band edges in elevation space e = dir.y * 0.5 + 0.5 (horizon 0.5, zenith 1.0).
// Bands: 0 below horizon | 1 dust | 2 skyBottom | 3 blend | 4 skyMid | 5 blend | 6 skyTop.
const float AA = 0.002;
const float E0 = 0.500;
const float E1 = 0.530;
const float E2 = 0.565;
const float E3 = 0.605;
const float E4 = 0.650;
const float E5 = 0.715;

// Planet.ts sun direction normalize(-0.05, 0.29, -1); clouds keep this area clear.
const vec3 SUN_DIR = vec3(-0.047966, 0.278204, -0.959324);

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x);
  float b = mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x);
  float c = mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x);
  float d = mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}

float fbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.55;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uOctaves) break;
    sum += amp * vnoise(p);
    norm += amp;
    p = p * 2.07 + vec3(13.7, -7.1, 5.3);
    amp *= 0.5;
  }
  return sum / max(norm, 1e-4);
}

// Poster cloud layer: hard body threshold with a lighter core, mid-band elevation mask,
// circular clearing around the sun. Returns rgb + coverage.
vec4 cloudLayer(vec3 dir, float e, vec3 p, float th, float core, float eLo, float eHi, vec3 light, vec3 dark) {
  float band = smoothstep(eLo, eLo + 0.008, e) * (1.0 - smoothstep(eHi - 0.008, eHi, e));
  if (band <= 0.0) return vec4(0.0);
  float sunAng = acos(clamp(dot(dir, SUN_DIR), -1.0, 1.0));
  float sunClear = smoothstep(0.303, 0.311, sunAng);
  if (sunClear <= 0.0) return vec4(0.0);
  // Fewer octaves widen the noise range; lift the threshold so cloud density stays steady.
  float n = fbm(p) - (4.0 - uOctaves) * 0.018;
  float body = smoothstep(th, th + 0.006, n);
  float coreMask = smoothstep(th + core, th + core + 0.006, n);
  return vec4(mix(dark, light, coreMask), body * band * sunClear);
}

void main() {
  vec3 dir = normalize(vWorldPos - cameraPosition);
  float e = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

  // Flat poster sky: seven solid bands, hairline anti-aliased edges only.
  vec3 col = uBands[0];
  col = mix(col, uBands[1], smoothstep(E0 - AA, E0 + AA, e));
  col = mix(col, uBands[2], smoothstep(E1 - AA, E1 + AA, e));
  col = mix(col, uBands[3], smoothstep(E2 - AA, E2 + AA, e));
  col = mix(col, uBands[4], smoothstep(E3 - AA, E3 + AA, e));
  col = mix(col, uBands[5], smoothstep(E4 - AA, E4 + AA, e));
  col = mix(col, uBands[6], smoothstep(E5 - AA, E5 + AA, e));

  // Sparse flat stars: tiny discs in the top two bands, dark skies only.
  if (uStars > 0.001) {
    float starBand = smoothstep(E4 - AA, E4 + AA, e);
    float density = 0.009 * uStars;
    vec3 sp = dir * 110.0;
    vec3 cell = floor(sp);
    vec3 rnd = hash33(cell + vec3(5.2, 1.3, 7.7));
    if (starBand > 0.0 && rnd.x < density) {
      vec3 n0 = normalize(cell + 0.5);
      vec3 tx = normalize(cross(n0, vec3(0.0, 1.0, 0.0)) + vec3(0.00001, 0.0, 0.00001));
      vec3 ty = cross(n0, tx);
      vec3 rnd2 = hash33(cell + vec3(11.1, 3.7, 5.9));
      vec2 jitter = (rnd2.xy - 0.5) * 0.5;
      vec3 starDir = normalize(n0 + (tx * jitter.x + ty * jitter.y) / 110.0);
      float d = 110.0 * length(dir - starDir);
      float rad = 0.13 + 0.11 * rnd.y;
      float disc = 1.0 - smoothstep(rad - 0.03, rad + 0.03, d);
      float twinkle = 0.72 + 0.28 * sin(uTime * (0.9 + 1.6 * rnd.z) + rnd2.z * 6.2831853);
      col = mix(col, uStarColor, disc * starBand * uStars * twinkle);
    }
  }

  // Flat two-tone clouds drifting slowly through the mid bands (elevation 0.52..0.78).
  if (uLayers > 0.5) {
    float t = uTime;

    // High wisps (high quality only).
    if (uLayers > 1.5) {
      vec3 pc = vec3(dir.x, dir.y * 7.5, dir.z) * 1.9 + vec3(27.1, 1.3, 8.4) + vec3(t * 0.007, 0.0, -t * 0.003);
      vec3 lc = mix(uCloudLight, uBands[5], 0.22);
      vec3 dc = mix(uCloudDark, uBands[5], 0.22);
      vec4 c = cloudLayer(dir, e, pc, 0.645, 0.04, 0.645, 0.78, lc, dc);
      col = mix(col, c.rgb, c.a);
    }

    // Upper puff bank.
    vec3 pa = vec3(dir.x, dir.y * 5.6, dir.z) * 2.15 + vec3(11.3, 4.7, 2.1) + vec3(t * 0.011, 0.0, t * 0.004);
    vec4 ca = cloudLayer(dir, e, pa, 0.615, 0.045, 0.605, 0.78, uCloudLight, uCloudDark);
    col = mix(col, ca.rgb, ca.a);

    // Lower, slightly dustier bank.
    vec3 pb = vec3(dir.x, dir.y * 5.0, dir.z) * 3.25 + vec3(3.7, 9.2, 5.9) + vec3(-t * 0.008, 0.0, t * 0.005);
    vec3 lb = mix(uCloudLight, uBands[2], 0.20);
    vec3 db = mix(uCloudDark, uBands[2], 0.20);
    vec4 cb = cloudLayer(dir, e, pb, 0.635, 0.045, 0.525, 0.70, lb, db);
    col = mix(col, cb.rgb, cb.a);
  }

  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function capLuminance(c: THREE.Color, maxLum: number): void {
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (lum > maxLum) c.multiplyScalar(maxLum / lum);
}

export class FlatSkyDome {
  readonly mesh: THREE.Mesh;

  private readonly geometry: THREE.SphereGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly bandColors: THREE.Color[];
  private readonly targetBands: THREE.Color[];
  private readonly cloudLight = new THREE.Color();
  private readonly cloudDark = new THREE.Color();
  private readonly targetCloudLight = new THREE.Color();
  private readonly targetCloudDark = new THREE.Color();
  private readonly scratchBottom = new THREE.Color();
  private readonly scratchMid = new THREE.Color();
  private readonly scratchTop = new THREE.Color();
  private readonly scratchSun = new THREE.Color();
  private readonly scratchFog = new THREE.Color();
  private readonly uniforms: {
    uBands: { value: THREE.Color[] };
    uTime: { value: number };
    uOctaves: { value: number };
    uLayers: { value: number };
    uCloudLight: { value: THREE.Color };
    uCloudDark: { value: THREE.Color };
    uStars: { value: number };
    uStarColor: { value: THREE.Color };
  };

  private starQuality = 1;
  private targetStars = 0;
  private primed = false;
  private lastTime = 0;

  constructor(scene: THREE.Scene) {
    this.bandColors = INITIAL_BANDS.map((hex) => new THREE.Color(hex));
    this.targetBands = INITIAL_BANDS.map((hex) => new THREE.Color(hex));
    this.cloudLight.set('#e8dcc0');
    this.cloudDark.set('#b5a688');
    this.targetCloudLight.copy(this.cloudLight);
    this.targetCloudDark.copy(this.cloudDark);

    this.uniforms = {
      uBands: { value: this.bandColors },
      uTime: { value: 0 },
      uOctaves: { value: 4 },
      uLayers: { value: 3 },
      uCloudLight: { value: this.cloudLight },
      uCloudDark: { value: this.cloudDark },
      uStars: { value: 0 },
      uStarColor: { value: STAR_COLOR.clone() },
    };

    this.geometry = new THREE.SphereGeometry(SKY_RADIUS, 48, 32);
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'FlatSkyDome';
    this.mesh.renderOrder = -100;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(dt: number, time: number, camPos: THREE.Vector3, theme: Theme): void {
    if (Number.isFinite(camPos.x) && Number.isFinite(camPos.y) && Number.isFinite(camPos.z)) {
      this.mesh.position.copy(camPos);
    }

    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const t = Number.isFinite(time) ? time : this.lastTime;
    this.lastTime = t;
    this.uniforms.uTime.value = t;

    this.buildTargets(theme);

    if (!this.primed) {
      for (let i = 0; i < BAND_COUNT; i++) this.bandColors[i].copy(this.targetBands[i]);
      this.cloudLight.copy(this.targetCloudLight);
      this.cloudDark.copy(this.targetCloudDark);
      this.uniforms.uStars.value = this.targetStars;
      this.primed = true;
      return;
    }

    const k = 1 - Math.exp(-step * COLOR_LERP_RATE);
    if (k <= 0) return;
    for (let i = 0; i < BAND_COUNT; i++) this.bandColors[i].lerp(this.targetBands[i], k);
    this.cloudLight.lerp(this.targetCloudLight, k);
    this.cloudDark.lerp(this.targetCloudDark, k);
    const u = this.uniforms.uStars;
    u.value += (this.targetStars - u.value) * k;
  }

  setQuality(q: QualityTier): void {
    if (q === 'low') {
      this.uniforms.uOctaves.value = 2;
      this.uniforms.uLayers.value = 2;
      this.starQuality = 0;
    } else if (q === 'medium') {
      this.uniforms.uOctaves.value = 3;
      this.uniforms.uLayers.value = 2;
      this.starQuality = 0.6;
    } else {
      this.uniforms.uOctaves.value = 4;
      this.uniforms.uLayers.value = 3;
      this.starQuality = 1;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private buildTargets(theme: Theme): void {
    const bottom = this.scratchBottom.set(theme.skyBottom);
    const mid = this.scratchMid.set(theme.skyMid);
    const top = this.scratchTop.set(theme.skyTop);
    const sun = this.scratchSun.set(theme.sunCore);
    const fog = this.scratchFog.set(theme.fog);
    const bands = this.targetBands;

    bands[0].copy(fog).multiplyScalar(0.78);
    bands[1].copy(bottom).lerp(sun, 0.35); // flat warm dust strip on the horizon
    bands[2].copy(bottom);
    bands[3].copy(bottom).lerp(mid, 0.5);
    bands[4].copy(mid);
    bands[5].copy(mid).lerp(top, 0.55);
    bands[6].copy(top);
    for (let i = 0; i < BAND_COUNT; i++) capLuminance(bands[i], MAX_BAND_LUM);

    const light = this.targetCloudLight.copy(bottom).lerp(CREAM, 0.55);
    capLuminance(light, MAX_BAND_LUM);
    this.targetCloudDark.copy(light).multiplyScalar(0.72);

    const lumTop = 0.2126 * top.r + 0.7152 * top.g + 0.0722 * top.b;
    const fade = clamp01((STAR_DARK_LUM - lumTop) / STAR_FADE_RANGE);
    this.targetStars = fade * this.starQuality;
  }
}
