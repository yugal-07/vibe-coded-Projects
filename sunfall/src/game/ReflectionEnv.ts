// Procedural equirectangular environment -> PMREM for PBR metal reflections.
// World calls update(theme) only when the sector palette changes; each rebuild
// disposes the previous PMREM target and canvas texture to avoid GPU leaks.

import * as THREE from 'three';
import type { QualityTier, Theme } from '../core/types';
import { hashString, mulberry32 } from '../core/rng';

const SIZES: Record<QualityTier, readonly [number, number]> = {
  high: [512, 256],
  medium: [256, 128],
  low: [128, 64],
};

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number): number => {
    const va = (pa >> shift) & 255;
    const vb = (pb >> shift) & 255;
    return Math.round(va + (vb - va) * t);
  };
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function paintEnvironment(ctx: CanvasRenderingContext2D, w: number, h: number, theme: Theme): void {
  const horizon = h * 0.52;
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, w, h);

  // Flat posterized sky bands (no smooth gradients).
  const bands = 6;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    const col = t < 0.5
      ? mixHex(theme.skyTop, theme.skyMid, t * 2)
      : mixHex(theme.skyMid, theme.skyBottom, (t - 0.5) * 2);
    ctx.fillStyle = col;
    ctx.fillRect(0, (horizon * i) / bands, w, horizon / bands + 1);
  }

  // Flat sun disc with a single halo ring.
  const sx = w * 0.5;
  const sy = horizon * 0.52;
  const sr = h * 0.11;
  ctx.fillStyle = rgba(theme.sunEdge, 0.35);
  ctx.beginPath();
  ctx.arc(sx, sy, sr * 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = theme.sunCore;
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.fill();

  // Distant ruin silhouettes on the horizon.
  ctx.fillStyle = mixHex(theme.building, theme.fog, 0.45);
  for (let i = 0; i < 9; i++) {
    const bw = w * (0.03 + ((i * 37) % 10) * 0.008);
    const bh = h * (0.04 + ((i * 53) % 11) * 0.012);
    const x = ((i + 0.5) / 9) * w + (((i * 17) % 7) - 3) * 2;
    ctx.fillRect(x - bw * 0.5, horizon - bh, bw, bh);
  }

  // Lower hemisphere: flat jungle canopy bands.
  ctx.fillStyle = mixHex(theme.secondary, theme.fog, 0.35);
  ctx.fillRect(0, horizon, w, (h - horizon) * 0.35);
  ctx.fillStyle = mixHex(theme.secondary, '#1c140d', 0.4);
  ctx.fillRect(0, horizon + (h - horizon) * 0.35, w, (h - horizon) * 0.4);
  ctx.fillStyle = mixHex(theme.secondary, '#120d08', 0.7);
  ctx.fillRect(0, horizon + (h - horizon) * 0.75, w, (h - horizon) * 0.25);

  // Flat gold trim ring around the horizon (like temple gold leaf).
  ctx.fillStyle = rgba(theme.accent, 0.55);
  ctx.fillRect(0, horizon - 1, w, Math.max(2, h * 0.012));

  // Scattered warm torch dots along the jungle edge.
  const rand = mulberry32(hashString(theme.id) + 7);
  for (let i = 0; i < 22; i++) {
    const x = rand() * w;
    const y = horizon + rand() * (h - horizon) * 0.3;
    const r = Math.max(1, h * (0.008 + rand() * 0.012));
    ctx.fillStyle = rgba(theme.window, 0.75);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export class ReflectionEnvironment {
  private readonly pmrem: THREE.PMREMGenerator;
  private canvas: HTMLCanvasElement | null = null;
  private canvasTexture: THREE.CanvasTexture | null = null;
  private target: THREE.WebGLCubeRenderTarget | null = null;
  private lastTheme: Theme | null = null;
  private quality: QualityTier = 'high';
  private disposed = false;

  constructor(renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  get texture(): THREE.Texture | null {
    return this.target !== null ? this.target.texture : null;
  }

  update(theme: Theme): void {
    if (this.disposed) return;
    this.lastTheme = theme;
    if (typeof document === 'undefined') return;

    const [width, height] = SIZES[this.quality];
    let canvas = this.canvas;
    if (canvas === null) {
      canvas = document.createElement('canvas');
      this.canvas = canvas;
    }
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    paintEnvironment(ctx, width, height, theme);

    const canvasTexture = new THREE.CanvasTexture(canvas);
    canvasTexture.mapping = THREE.EquirectangularReflectionMapping;
    canvasTexture.colorSpace = THREE.SRGBColorSpace;
    canvasTexture.needsUpdate = true;

    const target = this.pmrem.fromEquirectangular(canvasTexture);

    this.disposeCurrent();
    this.canvasTexture = canvasTexture;
    this.target = target;
  }

  setQuality(q: QualityTier): void {
    if (q === this.quality) return;
    this.quality = q;
    // Rebuild at the new resolution right away if a theme was already rendered.
    if (this.lastTheme !== null) this.update(this.lastTheme);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeCurrent();
    this.pmrem.dispose();
    this.canvas = null;
    this.lastTheme = null;
  }

  private disposeCurrent(): void {
    if (this.target !== null) {
      this.target.dispose();
      this.target = null;
    }
    if (this.canvasTexture !== null) {
      this.canvasTexture.dispose();
      this.canvasTexture = null;
    }
  }
}
