// NEONFALL — post-processing chain: RenderPass → UnrealBloom → OutputPass → custom grade pass.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { QualityTier } from '../core/types';

export interface PostFXParams {
  boost: number;
}

type QualityPreset = {
  composer: boolean;
  bloom: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  chroma: number;
  blurStrength: number;
  blurTaps: number;
};

// Bloom built-in halves its own render targets inside UnrealBloomPass.setSize.
const PRESETS: Record<QualityTier, QualityPreset> = {
  high: {
    composer: true,
    bloom: true,
    bloomStrength: 0.24,
    bloomRadius: 0.35,
    bloomThreshold: 0.92,
    chroma: 0.5,
    blurStrength: 1.0,
    blurTaps: 6,
  },
  medium: {
    composer: true,
    bloom: true,
    bloomStrength: 0.18,
    bloomRadius: 0.3,
    bloomThreshold: 0.94,
    chroma: 0.0,
    blurStrength: 0.55,
    blurTaps: 3,
  },
  low: {
    composer: false,
    bloom: false,
    bloomStrength: 0.0,
    bloomRadius: 0.0,
    bloomThreshold: 1.0,
    chroma: 0.0,
    blurStrength: 0.0,
    blurTaps: 0,
  },
};

// This pass runs AFTER OutputPass, so colors are display-referred sRGB (0..1).
const FinalGradeShader = {
  name: 'SunfallFinalGrade',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uBoost: { value: 0 },
    uHit: { value: 0 },
    uChroma: { value: 1 },
    uReducedMotion: { value: 0 },
    uAspect: { value: 16 / 9 },
    uBlurStrength: { value: 1 },
    uBlurTaps: { value: 6 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uBoost;
    uniform float uHit;
    uniform float uChroma;
    uniform float uReducedMotion;
    uniform float uAspect;
    uniform float uBlurStrength;
    uniform float uBlurTaps;
    varying vec2 vUv;

    float hash21(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    // 6-tap (or fewer at medium) radial blur toward screen center; sharp at center.
    vec3 radialBlur(vec2 uv) {
      vec3 sum = texture2D(tDiffuse, uv).rgb;
      float total = 1.0;
      float taps = max(uBlurTaps, 1.0);
      float amt = uBoost * 0.018 * uBlurStrength * (1.0 - uReducedMotion);
      vec2 centered = (uv - 0.5) * vec2(uAspect, 1.0);
      float edge = clamp(length(centered) * 1.7, 0.0, 1.0);
      vec2 toCenter = vec2(0.5) - uv;
      float dist = amt * edge;
      if (dist > 0.00001) {
        for (int i = 1; i <= 6; i++) {
          float fi = float(i);
          if (fi <= taps) {
            float f = fi / taps;
            vec2 tapUv = clamp(uv + toCenter * dist * f, 0.001, 0.999);
            sum += texture2D(tDiffuse, tapUv).rgb;
            total += 1.0;
          }
        }
      }
      return sum / total;
    }

    void main() {
      vec2 uv = vUv;
      vec2 p = uv - 0.5;
      vec2 pa = p * vec2(uAspect, 1.0);
      float pLen = length(p);
      float screenLen = length(pa);
      float cornerDist = max(length(vec2(0.5 * uAspect, 0.5)), 0.0001);
      float vd = screenLen / cornerDist; // 0 center .. ~1 corners

      // --- radial speed blur + chromatic aberration ---
      vec3 col = radialBlur(uv);

      float caScale = (0.0004 + uBoost * 0.0016 + uHit * 0.0032) * uChroma * (1.0 - uReducedMotion);
      if (caScale > 0.00001) {
        vec2 dir = pLen > 0.00001 ? p / pLen : vec2(0.0);
        vec2 caOff = dir * screenLen * caScale * 2.0;
        vec2 rUv = clamp(uv + caOff, 0.001, 0.999);
        vec2 bUv = clamp(uv - caOff, 0.001, 0.999);
        col.r = texture2D(tDiffuse, rUv).r;
        col.b = texture2D(tDiffuse, bUv).b;
      }

      col = clamp(col, 0.0, 1.0);

      // --- gentle warm color grade: natural saturation, no lifted tints ---
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, 1.04);
      col = col * vec3(1.015, 1.0, 0.975);
      col = clamp(col, 0.0, 1.0);

      // --- sprint: slight contrast pop + warm sunset edge light ---
      float vigMask = smoothstep(0.32, 1.0, vd); // 0 center -> 1 corners
      if (uBoost > 0.001) {
        vec3 sCurve = col * col * (3.0 - 2.0 * col);
        col = mix(col, sCurve, uBoost * 0.08);
        col += vec3(1.0, 0.78, 0.42) * uBoost * vigMask * 0.09;
      }

      // --- vignette (frames the scene like a storybook plate) ---
      float vigDark = 0.25 + uBoost * 0.08;
      col *= mix(1.0, 1.0 - vigDark, vigMask);

      // --- hit flash: orange-red radial/edge pulse ---
      if (uHit > 0.001) {
        float hitMask = 0.10 + 0.36 * vigMask;
        col += vec3(0.82, 0.30, 0.14) * uHit * hitMask;
        col = mix(col, col * vec3(1.05, 0.96, 0.92), uHit * 0.45);
      }

      col = clamp(col, 0.0, 1.0);

      // --- scanlines: subtle 2px horizontal pattern at 0.025 ---
      float scan = 0.5 + 0.5 * sin(gl_FragCoord.y * 3.14159265);
      col *= 1.0 - 0.012 * scan;

      // --- film grain: animated hash, luminance-scaled, 0.035 opacity ---
      float lum2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float t = floor(uTime * 24.0);
      float grain = hash21(gl_FragCoord.xy + vec2(t * 13.7, t * 7.3)) - 0.5;
      col += grain * 0.028 * mix(1.0, 0.55, lum2);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostFX {
  readonly composer: EffectComposer;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;
  private readonly finalPass: ShaderPass;

  private quality: QualityTier;
  private composerEnabled = true;
  private reducedMotion = false;

  private time = 0;
  private hit = 0;
  private boost = 0;
  private boostTarget = 0;
  private aspect = 16 / 9;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    quality: QualityTier = 'high',
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;

    this.composer = new EffectComposer(renderer);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    const size = renderer.getSize(new THREE.Vector2());
    const fullW = Math.max(1, Math.floor(size.x * renderer.getPixelRatio()));
    const fullH = Math.max(1, Math.floor(size.y * renderer.getPixelRatio()));
    const preset = PRESETS[quality];
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(fullW, fullH),
      preset.bloomStrength,
      preset.bloomRadius,
      preset.bloomThreshold,
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.finalPass = new ShaderPass(FinalGradeShader);
    this.composer.addPass(this.finalPass);

    if (size.x > 0 && size.y > 0) this.aspect = size.x / size.y;

    this.applyPreset(preset);
    this.finalPass.uniforms['uAspect'].value = this.aspect;
  }

  setSize(width: number, height: number, pixelRatio?: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const pr = Math.max(0.25, pixelRatio ?? this.renderer.getPixelRatio());

    this.aspect = w / h;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.finalPass.uniforms['uAspect'].value = this.aspect;
  }

  setQuality(quality: QualityTier): void {
    this.quality = quality;
    this.applyPreset(PRESETS[quality]);
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.finalPass.uniforms['uReducedMotion'].value = on ? 1 : 0;
  }

  update(dt: number, params: PostFXParams): void {
    const d = dt > 0 && Number.isFinite(dt) ? dt : 0;

    this.time += d;
    this.hit = Math.max(0, this.hit - 3.5 * d);

    this.boostTarget = Math.min(1, Math.max(0, Number.isFinite(params.boost) ? params.boost : 0));
    const k = 1 - Math.exp(-8 * d);
    this.boost += (this.boostTarget - this.boost) * k;
    this.boost = Math.min(1, Math.max(0, this.boost));

    const u = this.finalPass.uniforms;
    u['uTime'].value = this.time;
    u['uBoost'].value = this.boost;
    u['uHit'].value = this.hit;
  }

  triggerHit(): void {
    this.hit = 1;
    this.finalPass.uniforms['uHit'].value = this.hit;
  }

  render(): void {
    if (!this.composerEnabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.composer.render();
  }

  dispose(): void {
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.finalPass.dispose();
    this.composer.dispose();
  }

  private applyPreset(preset: QualityPreset): void {
    this.composerEnabled = preset.composer;
    this.bloomPass.enabled = preset.bloom;
    this.bloomPass.strength = preset.bloomStrength;
    this.bloomPass.radius = preset.bloomRadius;
    this.bloomPass.threshold = preset.bloomThreshold;
    this.outputPass.enabled = preset.composer;
    this.finalPass.enabled = preset.composer;

    const u = this.finalPass.uniforms;
    u['uChroma'].value = preset.chroma;
    u['uBlurStrength'].value = preset.blurStrength;
    u['uBlurTaps'].value = preset.blurTaps;
    u['uReducedMotion'].value = this.reducedMotion ? 1 : 0;
  }
}
