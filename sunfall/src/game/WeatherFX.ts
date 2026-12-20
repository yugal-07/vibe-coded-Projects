// Per-sector atmospheric weather: camera-centered GPU particles.
// All motion and wrapping happens in the vertex shaders, so the CPU only feeds
// time/speed uniforms and copies the camera transform onto the root object.
import * as THREE from 'three';
import type { QualityTier, Theme, WeatherKind } from '../core/types';

const MODE_INDEX: Record<WeatherKind, number> = { rain: 0, motes: 1, embers: 2, rift: 3 };
const QUALITY_SCALE: Record<QualityTier, number> = { high: 1, medium: 0.55, low: 0.25 };

/** High-quality counts; scaled at runtime through geometry draw ranges. */
const RAIN_STREAKS = 900; // two vertices per streak
const POINT_MAX = 480;
const POINT_COUNTS: Record<Exclude<WeatherKind, 'rain'>, number> = { motes: 380, embers: 480, rift: 340 };

const RAIN_VERT = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
attribute float aEnd;

varying float vFade;

void main() {
  // position = per-streak random seed in [0, 1)^3
  vec3 seed = position;
  vec3 boxMin = vec3(-14.0, -7.0, -30.0);
  vec3 boxSize = vec3(28.0, 22.0, 27.0);

  float speed = clamp(uSpeed, 0.0, 120.0);
  float fall = (35.0 + speed * 0.08) * (0.78 + 0.44 * seed.z);
  vec3 vel = vec3(5.0 + seed.y * 3.0, -fall, 2.0 + speed * 0.22);

  // Seamless wrap: every streak lives in the same camera-local box forever.
  vec3 p = boxMin + mod(seed * boxSize + vel * uTime, boxSize);

  float len = 0.5 + 0.6 * seed.x;
  p += normalize(vel) * len * aEnd;

  float depth = -p.z;
  float fade = smoothstep(3.0, 7.0, depth) * (1.0 - smoothstep(23.0, 30.0, depth));
  fade *= smoothstep(-7.0, -4.0, p.y) * (1.0 - smoothstep(11.0, 15.0, p.y));
  fade *= 1.0 - smoothstep(11.0, 14.0, abs(p.x));

  vFade = fade * (0.22 + 0.3 * seed.x);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const RAIN_FRAG = /* glsl */ `
uniform vec3 uColor;

varying float vFade;

void main() {
  if (vFade <= 0.003) discard;
  gl_FragColor = vec4(uColor, vFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const POINTS_VERT = /* glsl */ `
uniform float uTime;
uniform int uMode;
uniform float uPointScale;

varying float vAlpha;

void main() {
  // position = per-particle random seed in [0, 1)^3
  vec3 seed = position;
  float t = uTime;
  vec3 p;
  float size;
  float alpha;

  if (uMode == 1) {
    // MOTES: slow sunlit dust drifting in a wide camera-centered volume (10-45 m).
    vec3 boxMin = vec3(-30.0, -10.0, -45.0);
    vec3 boxSize = vec3(60.0, 38.0, 55.0);
    vec3 drift = vec3(
      t * 0.55 + sin(t * 0.22 + seed.y * 41.0) * 1.6,
      t * 0.16 + sin(t * 0.17 + seed.x * 37.0) * 1.1,
      t * 0.35 + cos(t * 0.19 + seed.z * 43.0) * 1.4
    );
    p = boxMin + mod(seed * boxSize + drift, boxSize);
    float depth = -p.z;
    alpha = smoothstep(9.0, 14.0, depth) * (1.0 - smoothstep(36.0, 45.0, length(p)));
    alpha *= (0.30 + 0.32 * seed.x) * (0.72 + 0.28 * sin(t * (0.5 + seed.y) + seed.z * 60.0));
    size = 0.2 + 0.42 * seed.z;
  } else if (uMode == 2) {
    // EMBERS: rising with turbulence and flicker (4-28 m).
    vec3 boxMin = vec3(-16.0, -7.0, -28.0);
    vec3 boxSize = vec3(32.0, 24.0, 26.0);
    float rise = 1.3 + 1.9 * seed.z;
    vec3 turb = vec3(
      sin(t * (1.3 + seed.x * 1.6) + seed.y * 33.0),
      0.0,
      cos(t * (1.1 + seed.y * 1.4) + seed.z * 29.0)
    ) * 0.7;
    p = boxMin + mod(seed * boxSize + vec3(0.0, t * rise, 0.0) + turb, boxSize);
    float depth = -p.z;
    alpha = smoothstep(3.5, 7.0, depth) * (1.0 - smoothstep(20.0, 28.0, length(p)));
    alpha *= clamp(0.55 + 0.45 * sin(t * (5.0 + seed.x * 9.0) + seed.y * 55.0), 0.1, 1.0);
    alpha *= 0.5 + 0.4 * seed.z;
    size = 0.04 + 0.06 * seed.y;
  } else {
    // RIFT: slow drifting crystal shards with parallax and twinkle.
    vec3 boxMin = vec3(-26.0, -11.0, -40.0);
    vec3 boxSize = vec3(52.0, 36.0, 36.0);
    vec3 vel = vec3(0.45 + 0.5 * seed.x, 0.12 + 0.25 * seed.y, 0.85 + 0.5 * seed.z);
    vec3 drift = vec3(0.0, sin(t * 0.35 + seed.y * 23.0) * 0.5, 0.0);
    p = boxMin + mod(seed * boxSize + vel * t + drift, boxSize);
    float depth = -p.z;
    alpha = smoothstep(4.0, 8.5, depth) * (1.0 - smoothstep(30.0, 40.0, length(p)));
    float tw = 0.5 + 0.5 * sin(t * (1.6 + seed.x * 3.8) + seed.z * 70.0);
    alpha *= 0.15 + 0.85 * pow(tw, 3.0);
    size = 0.22 + 0.34 * seed.y;
  }

  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp(size * uPointScale / max(-mvPosition.z, 0.1), 1.0, 64.0);
  vAlpha = alpha;
}
`;

const POINTS_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform int uMode;

varying float vAlpha;

void main() {
  if (vAlpha <= 0.003) discard;

  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;

  vec3 col = uColor;
  float alpha;

  if (uMode == 1) {
    // Soft round sunlit speck.
    float soft = 1.0 - smoothstep(0.0, 1.0, r);
    soft *= soft;
    col = mix(uColor, vec3(1.0), soft * 0.35);
    alpha = soft * vAlpha;
  } else if (uMode == 2) {
    // Ember: hot core with a soft halo.
    float core = 1.0 - smoothstep(0.0, 0.5, r);
    float halo = 1.0 - smoothstep(0.0, 1.0, r);
    halo *= halo;
    col = mix(uColor, vec3(1.0, 0.92, 0.72), core * 0.7);
    alpha = (core * 0.85 + halo * 0.4) * vAlpha;
  } else {
    // Rift: tall diamond crystal shard plus a thin cross sparkle.
    float dia = abs(c.x) * 4.2 + abs(c.y) * 2.0;
    float body = 1.0 - smoothstep(0.25, 1.0, dia);
    float core = 1.0 - smoothstep(0.0, 0.55, dia);
    float spark =
      (1.0 - smoothstep(0.0, 0.045, abs(c.x))) * (1.0 - smoothstep(0.08, 0.5, abs(c.y))) +
      (1.0 - smoothstep(0.0, 0.045, abs(c.y))) * (1.0 - smoothstep(0.08, 0.5, abs(c.x)));
    col = mix(uColor, vec3(1.0), clamp(core + spark * 0.4, 0.0, 1.0) * 0.65);
    alpha = (body * 0.5 + core * 0.85 + spark * 0.3) * vAlpha;
  }

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class WeatherFX {
  readonly object: THREE.Object3D;

  private readonly lines: THREE.LineSegments;
  private readonly points: THREE.Points;
  private readonly rainGeometry: THREE.BufferGeometry;
  private readonly pointGeometry: THREE.BufferGeometry;
  private readonly rainMaterial: THREE.ShaderMaterial;
  private readonly pointsMaterial: THREE.ShaderMaterial;
  private readonly uniforms: {
    uMode: { value: number };
    uColor: { value: THREE.Color };
    uTime: { value: number };
    uSpeed: { value: number };
    uPointScale: { value: number };
  };

  private weather: WeatherKind | null = null;
  private quality: QualityTier;

  constructor(scene: THREE.Scene, quality: QualityTier = 'high') {
    this.quality = quality;

    this.uniforms = {
      uMode: { value: 0 },
      uColor: { value: new THREE.Color('#9be8ff') },
      uTime: { value: 0 },
      uSpeed: { value: 0 },
      uPointScale: { value: 700 },
    };

    // Rain streaks: LineSegments, two vertices per streak sharing one seed.
    const rainSeeds = new Float32Array(RAIN_STREAKS * 2 * 3);
    const rainEnds = new Float32Array(RAIN_STREAKS * 2);
    for (let i = 0; i < RAIN_STREAKS; i++) {
      const sx = Math.random();
      const sy = Math.random();
      const sz = Math.random();
      const a = i * 6;
      const b = i * 2;
      rainSeeds[a] = rainSeeds[a + 3] = sx;
      rainSeeds[a + 1] = rainSeeds[a + 4] = sy;
      rainSeeds[a + 2] = rainSeeds[a + 5] = sz;
      rainEnds[b] = 0;
      rainEnds[b + 1] = 1;
    }
    this.rainGeometry = new THREE.BufferGeometry();
    this.rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainSeeds, 3));
    this.rainGeometry.setAttribute('aEnd', new THREE.BufferAttribute(rainEnds, 1));
    this.rainGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1000);

    // Point particles (motes, embers, rift shards): one seed per particle.
    const pointSeeds = new Float32Array(POINT_MAX * 3);
    for (let i = 0; i < pointSeeds.length; i++) pointSeeds[i] = Math.random();
    this.pointGeometry = new THREE.BufferGeometry();
    this.pointGeometry.setAttribute('position', new THREE.BufferAttribute(pointSeeds, 3));
    this.pointGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1000);

    const materialParams = {
      uniforms: this.uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    };
    this.rainMaterial = new THREE.ShaderMaterial({
      ...materialParams,
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
    });
    this.pointsMaterial = new THREE.ShaderMaterial({
      ...materialParams,
      vertexShader: POINTS_VERT,
      fragmentShader: POINTS_FRAG,
    });

    this.lines = new THREE.LineSegments(this.rainGeometry, this.rainMaterial);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.points = new THREE.Points(this.pointGeometry, this.pointsMaterial);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;

    const group = new THREE.Group();
    group.name = 'WeatherFX';
    group.matrixAutoUpdate = false;
    group.add(this.lines, this.points);
    scene.add(group);
    this.object = group;

    this.applyState();
  }

  setWeather(weather: WeatherKind, theme: Theme): void {
    this.weather = weather;
    this.uniforms.uMode.value = MODE_INDEX[weather];
    this.uniforms.uColor.value.set(theme.particle);
    this.applyState();
  }

  setTheme(theme: Theme): void {
    this.uniforms.uColor.value.set(theme.particle);
  }

  setQuality(q: QualityTier): void {
    this.quality = q;
    this.applyState();
  }

  update(dt: number, time: number, camera: THREE.Camera, playerSpeed: number): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uSpeed.value = Math.max(0, Math.min(playerSpeed, 120));

    // Keep the particle volume in camera-local space.
    camera.updateMatrixWorld();
    this.object.matrix.copy(camera.matrixWorld);
    this.object.matrixWorldNeedsUpdate = true;

    // Point sprites are sized in meters: pixels = meters * focalScale / depth.
    const height = typeof window !== 'undefined' ? window.innerHeight * Math.min(window.devicePixelRatio || 1, 2) : 900;
    const focal = Math.max(camera.projectionMatrix.elements[5], 0.1);
    this.uniforms.uPointScale.value = Math.max(200, height) * 0.5 * focal;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.rainGeometry.dispose();
    this.pointGeometry.dispose();
    this.rainMaterial.dispose();
    this.pointsMaterial.dispose();
  }

  private applyState(): void {
    const weather = this.weather;
    const scale = QUALITY_SCALE[this.quality];

    this.lines.visible = weather === 'rain';
    this.points.visible = weather !== null && weather !== 'rain';

    const rainCount = weather === 'rain' ? Math.max(1, Math.round(RAIN_STREAKS * scale)) : 0;
    this.rainGeometry.setDrawRange(0, rainCount * 2);

    const pointCount = weather !== null && weather !== 'rain' ? Math.max(1, Math.round(POINT_COUNTS[weather] * scale)) : 0;
    this.pointGeometry.setDrawRange(0, pointCount);
  }
}
