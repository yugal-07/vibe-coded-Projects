// SUNFALL — the jungle canopy far below the elevated causeway: a posterized,
// world-anchored treetop carpet with flat mist clearings and sparse sunlit tips.
import * as THREE from 'three';
import { trackCenterX, trackCenterY } from '../core/path';
import type { QualityTier, Theme } from '../core/types';

const CANOPY_DEPTH = 18;
const PLANE_SIZE = 900;
const AHEAD = 140;

const VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uScroll;
uniform float uDetail;
uniform vec3 uFog;
uniform vec3 uLeaf;
uniform vec3 uSun;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  return vec2(hash21(p + vec2(1.3, 7.7)), hash21(p + vec2(9.2, 3.1)));
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, float oct) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= oct) break;
    sum += amp * vnoise(p);
    norm += amp;
    p = rot * p * 2.03 + vec2(17.3, 9.1);
    amp *= 0.5;
  }
  return sum / max(norm, 0.0001);
}

// x = nearest site distance (F1), y = second nearest distance (F2), z = cell hash.
vec3 canopyCell(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  float id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash21(n + g + vec2(3.7, 5.1));
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return vec3(sqrt(f1), sqrt(f2), id);
}

void main() {
  vec2 world = vWorldPos.xz;

  // Four flat greens derived from the leaf color, lightest kissed by sunCore.
  vec3 deep = uLeaf * 0.32;
  vec3 dark = uLeaf * 0.50;
  vec3 mid = uLeaf * 0.75;
  vec3 light = mix(uLeaf, uSun, 0.15);

  // World-anchored crown lattice with a slow wind drift and subtle sway.
  vec2 p = world * 0.115;
  p += vec2(uTime * 0.0045, -uScroll * 0.02 + uTime * 0.002);
  p += 0.06 * vec2(
    sin(world.y * 0.045 + uTime * 0.32 + uScroll * 0.5),
    cos(world.x * 0.04 + uTime * 0.27 - uScroll * 0.4)
  );

  float cluster = fbm(p * 0.24 + vec2(13.7, 4.1), uDetail);
  vec2 warp = vec2(
    vnoise(p * 0.7 + vec2(3.1, 8.4)),
    vnoise(p * 0.7 + vec2(7.9, 1.2))
  ) - 0.5;
  vec3 cell = canopyCell(p + warp * 0.4);

  // Crown dome brighter toward its site, dark gaps where crowns meet.
  float dome = 1.0 - smoothstep(0.18, 0.72, cell.x);
  float gap = 1.0 - smoothstep(0.015, 0.11, cell.y - cell.x);
  float level = cluster * 0.62 + cell.z * 0.24 + dome * 0.26 - gap * 0.55;

  // Crisp narrow transitions keep each patch a flat posterized color.
  float w = 0.02;
  vec3 col = deep;
  col = mix(col, dark, smoothstep(0.26 - w, 0.26 + w, level));
  col = mix(col, mid, smoothstep(0.45 - w, 0.45 + w, level));
  col = mix(col, light, smoothstep(0.66 - w, 0.66 + w, level));

  // Sparse flat warm sunlit tips at crown centers.
  float warm = step(0.90, cell.z) * (1.0 - smoothstep(0.105, 0.13, cell.x));
  col = mix(col, uSun, warm * 0.85);

  // Flat mist/cloud clearings drifting over the canopy.
  float mistField = fbm(world * 0.0055 + vec2(uTime * 0.004, -uScroll * 0.03), min(uDetail, 3.0));
  float mist = smoothstep(0.55, 0.59, mistField);
  col = mix(col, uFog, mist * 0.75);

  // Manual far fade into the horizon haze (only gradient in the shader).
  float dist = length(world - cameraPosition.xz);
  col = mix(col, uFog, smoothstep(240.0, 420.0, dist));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class CanopyFX {
  readonly object: THREE.Object3D;

  private readonly scene: THREE.Scene;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;

  private readonly uniforms = {
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uDetail: { value: 3 },
    uFog: { value: new THREE.Color('#8fa88a') },
    uLeaf: { value: new THREE.Color('#3f7a2e') },
    uSun: { value: new THREE.Color('#ffe6a3') },
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.object = new THREE.Group();
    this.object.name = 'CanopyFX';

    // Single opaque pass: horizontal plane facing up, local y = 0.
    this.geometry = new THREE.PlaneGeometry(PLANE_SIZE, PLANE_SIZE, 1, 1);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      fog: false,
      transparent: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.FrontSide,
    });

    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.frustumCulled = false;
    this.object.add(mesh);

    // Safe placement even before the first update().
    this.object.position.set(trackCenterX(0), trackCenterY(0) - CANOPY_DEPTH, -AHEAD);
    scene.add(this.object);
  }

  update(dt: number, time: number, playerS: number, theme: Theme): void {
    void dt;
    const u = this.uniforms;
    u.uTime.value = time;
    u.uScroll.value = playerS * 0.01;
    u.uFog.value.set(theme.fog);
    u.uLeaf.value.set(theme.secondary);
    u.uSun.value.set(theme.sunCore);

    this.object.position.set(
      trackCenterX(playerS),
      trackCenterY(playerS) - CANOPY_DEPTH,
      -playerS - AHEAD,
    );
  }

  setQuality(q: QualityTier): void {
    this.uniforms.uDetail.value = q === 'low' ? 2 : q === 'medium' ? 3 : 4;
  }

  dispose(): void {
    this.scene.remove(this.object);
    this.geometry.dispose();
    this.material.dispose();
  }
}
