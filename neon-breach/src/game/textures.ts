import * as THREE from 'three';
import { makeRng, TAU } from './utils';
import type { BuildingStyle } from './city';

function canvas2d(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function toTexture(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Wet, panel-built metal deck. One tile repeats across the whole arena. */
export function createFloorTextures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 1024;
  const rng = makeRng(90210);
  const albedo = canvas2d(size, size);
  const rough = canvas2d(size, size);
  const a = albedo.ctx;
  const r = rough.ctx;

  a.fillStyle = '#12161c';
  a.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(118,118,118)';
  r.fillRect(0, 0, size, size);

  const flecks = ['242, 234, 216', '63, 125, 131', '187, 138, 69', '178, 92, 61'];

  const cells = 4;
  const cs = size / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const px = x * cs;
      const py = y * cs;
      const v = 14 + Math.floor(rng() * 10);
      a.fillStyle = `rgb(${v + 2}, ${v + 5}, ${v + 8})`;
      a.fillRect(px + 3, py + 3, cs - 6, cs - 6);

      // Inner inset panel
      a.strokeStyle = 'rgba(63, 125, 131, 0.32)';
      a.lineWidth = 2;
      a.strokeRect(px + 20, py + 20, cs - 40, cs - 40);
      a.fillStyle = 'rgba(10, 14, 18, 0.6)';
      a.fillRect(px + 30, py + 30, cs - 60, cs - 60);

      // Panel seam
      a.strokeStyle = 'rgba(8, 9, 11, 0.95)';
      a.lineWidth = 7;
      a.strokeRect(px + 2, py + 2, cs - 4, cs - 4);
      a.strokeStyle = 'rgba(242, 234, 216, 0.16)';
      a.lineWidth = 1.5;
      a.strokeRect(px + 6, py + 6, cs - 12, cs - 12);

      // Corner bolts
      for (const [bx, by] of [
        [px + 14, py + 14],
        [px + cs - 14, py + 14],
        [px + 14, py + cs - 14],
        [px + cs - 14, py + cs - 14],
      ]) {
        a.fillStyle = 'rgba(242, 234, 216, 0.42)';
        a.beginPath();
        a.arc(bx, by, 3, 0, TAU);
        a.fill();
        a.fillStyle = 'rgba(15, 14, 12, 0.7)';
        a.beginPath();
        a.arc(bx + 1, by + 1, 1.6, 0, TAU);
        a.fill();
      }

      // Vent slots or hazard panel on some tiles
      if (rng() > 0.55) {
        a.fillStyle = 'rgba(8, 9, 11, 0.5)';
        for (let i = 0; i < 5; i++) a.fillRect(px + 50, py + 64 + i * 11, 100, 5);
      }
      if (rng() > 0.72) {
        a.save();
        a.beginPath();
        a.rect(px + cs - 104, py + cs - 66, 74, 26);
        a.clip();
        a.fillStyle = 'rgba(187, 138, 69, 0.78)';
        a.fillRect(px + cs - 104, py + cs - 66, 74, 26);
        a.fillStyle = 'rgba(38, 35, 31, 0.94)';
        for (let i = -4; i < 10; i++) {
          a.beginPath();
          a.moveTo(px + cs - 104 + i * 16, py + cs - 40);
          a.lineTo(px + cs - 96 + i * 16, py + cs - 66);
          a.lineTo(px + cs - 88 + i * 16, py + cs - 66);
          a.lineTo(px + cs - 96 + i * 16, py + cs - 40);
          a.closePath();
          a.fill();
        }
        a.restore();
      }

      // Per-panel roughness variation
      const rv = 104 + Math.floor(rng() * 54);
      r.fillStyle = `rgb(${rv},${rv},${rv})`;
      r.fillRect(px + 4, py + 4, cs - 8, cs - 8);
      // Seams are rough
      r.strokeStyle = 'rgb(215,215,215)';
      r.lineWidth = 8;
      r.strokeRect(px + 3, py + 3, cs - 6, cs - 6);
    }
  }

  // Fine grain
  for (let i = 0; i < 16000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const bright = rng() > 0.45;
    a.fillStyle = bright
      ? `rgba(${flecks[Math.floor(rng() * flecks.length)], 0.06})`
      : 'rgba(8, 9, 11, 0.08)';
    const s = rng() * 2.2 + 0.4;
    a.fillRect(x, y, s, s);
  }

  // Scuffs / streaks
  for (let i = 0; i < 70; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 20 + rng() * 110;
    const ang = (rng() - 0.5) * 0.5 + (rng() > 0.5 ? 0 : Math.PI / 2);
    const g = a.createLinearGradient(x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    const scuff = flecks[Math.floor(rng() * flecks.length)];
    g.addColorStop(0, `rgba(${scuff}, 0)`);
    g.addColorStop(0.5, `rgba(${scuff}, 0.11)`);
    g.addColorStop(1, `rgba(${scuff}, 0)`);
    a.strokeStyle = g;
    a.lineWidth = 0.8 + rng() * 1.6;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    a.stroke();

    // Matching roughness streak
    r.strokeStyle = 'rgba(40, 40, 40, 0.35)';
    r.lineWidth = 2;
    r.beginPath();
    r.moveTo(x, y);
    r.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    r.stroke();
  }

  // Wet puddles: smooth (low roughness) blobs with soft edges
  for (let i = 0; i < 16; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 55 + rng() * 150;
    const g = r.createRadialGradient(x, y, rad * 0.15, x, y, rad);
    g.addColorStop(0, 'rgba(22, 22, 22, 0.92)');
    g.addColorStop(0.55, 'rgba(34, 34, 34, 0.65)');
    g.addColorStop(1, 'rgba(60, 60, 60, 0)');
    r.fillStyle = g;
    r.beginPath();
    r.ellipse(x, y, rad, rad * (0.5 + rng() * 0.4), rng() * Math.PI, 0, TAU);
    r.fill();

    // Darken albedo slightly in the puddle
    const ag = a.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    ag.addColorStop(0, 'rgba(6, 8, 12, 0.46)');
    ag.addColorStop(1, 'rgba(6, 8, 12, 0)');
    a.fillStyle = ag;
    a.beginPath();
    a.ellipse(x, y, rad, rad * 0.75, rng() * Math.PI, 0, TAU);
    a.fill();
  }

  const map = toTexture(albedo.canvas, true);
  const roughnessMap = toTexture(rough.canvas, false);
  map.repeat.set(3, 3);
  roughnessMap.repeat.set(3, 3);
  return { map, roughnessMap };
}

// ------------------------------------------------------------------ per-style facade tiles

/** Coloured-pencil palette (RGB triples on dark warm ink). */
const P = {
  ink: '38, 35, 31',
  cream: '242, 234, 216',
  teal: '63, 125, 131',
  prussian: '62, 95, 133',
  ochre: '187, 138, 69',
  terracotta: '178, 92, 61',
  rose: '169, 88, 104',
};

const pc = (color: string, alpha = 1): string => `rgba(${color}, ${alpha})`;
const TILE = 256;

/**
 * Bright coloured-pencil marks (same hues as P, lifted so the sketch pass gives
 * them pencil fills + strong luma edges against the dark wall bases).
 */
const B = {
  cream: '248, 226, 172',
  stone: '244, 198, 128',
  teal: '92, 202, 200',
  prussian: '106, 168, 228',
  ochre: '242, 184, 88',
  ochre2: '226, 154, 68',
  terracotta: '236, 122, 74',
  rose: '232, 118, 138',
};
const GLASS_TOP = 'rgb(132, 220, 218)';
const GLASS_BOT = 'rgb(74, 158, 200)';
const GLASS_TOP2 = 'rgb(118, 182, 230)';
const GLASS_BOT2 = 'rgb(70, 134, 190)';
const WARM_TOP = 'rgb(250, 208, 124)';
const WARM_BOT = 'rgb(214, 140, 82)';

/** Diagonal pencil hatching clipped to a rectangle. */
function hatchRect(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  alpha: number,
  spacing: number,
  angle: number,
  lw = 1,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const diag = Math.hypot(w, h);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  for (let d = -diag / 2; d <= diag / 2; d += spacing * (0.7 + rng() * 0.6)) {
    const ox = cx + nx * d;
    const oy = cy + ny * d;
    const len = diag * (0.55 + rng() * 0.12);
    ctx.strokeStyle = pc(color, alpha * (0.55 + rng() * 0.45));
    ctx.lineWidth = lw * (0.7 + rng() * 0.6);
    ctx.beginPath();
    ctx.moveTo(ox - dx * len, oy - dy * len);
    ctx.lineTo(ox + dx * len, oy + dy * len);
    ctx.stroke();
  }
  ctx.restore();
}

/** Fine pencil grain, wrapped across the tile edges so adjacent tiles meet cleanly. */
function speckle(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  w: number,
  h: number,
  colors: string[],
  count = 480,
  alpha = 0.07,
): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 0.6 + rng() * 1.7;
    ctx.fillStyle = pc(colors[Math.floor(rng() * colors.length)]!, alpha * (0.4 + rng() * 0.6));
    ctx.fillRect(x, y, s, s);
    if (x < 3) ctx.fillRect(x + w, y, s, s);
    else if (x > w - 3) ctx.fillRect(x - w, y, s, s);
    if (y < 3) ctx.fillRect(x, y + h, s, s);
    else if (y > h - 3) ctx.fillRect(x, y - h, s, s);
  }
}

/** Seamless dark wall base: periodic tone bands + inset pencil hatching + wrapped grain. */
function wallBase(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  base: [number, number, number],
  grains: string[],
  w = TILE,
  h = TILE,
): void {
  for (let y = 0; y < h; y++) {
    const t = (y / h) * TAU;
    const k = Math.sin(t) * 5 + Math.sin(t * 3 + 1.1) * 2.2;
    ctx.fillStyle = `rgb(${Math.round(base[0] + k)}, ${Math.round(base[1] + k)}, ${Math.round(base[2] + k)})`;
    ctx.fillRect(0, y, w, 1);
  }
  hatchRect(ctx, rng, 7, 7, w - 14, h - 14, P.ink, 0.16, 6.5, -1.12, 1.5);
  hatchRect(ctx, rng, 7, 7, w - 14, h - 14, P.cream, 0.045, 9, 0.92, 1.2);
  speckle(ctx, rng, w, h, grains);
}

/** Hand-inked border (wide soft graphite pass + crisp ink pass). */
function inkRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lw = 2.5, alpha = 0.9): void {
  ctx.strokeStyle = pc(P.ink, alpha * 0.5);
  ctx.lineWidth = lw * 2.1;
  ctx.strokeRect(x, y, w, h);
  ctx.strokeStyle = pc(P.ink, alpha);
  ctx.lineWidth = lw;
  ctx.strokeRect(x, y, w, h);
}

function frameFill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, t: number, alpha = 1): void {
  ctx.fillStyle = pc(color, alpha);
  ctx.fillRect(x, y, w, t);
  ctx.fillRect(x, y + h - t, w, t);
  ctx.fillRect(x, y, t, h);
  ctx.fillRect(x + w - t, y, t, h);
}

/** Glazed panel with gradient, diagonal sheen and pencil hatching. Optional custom clip (arches). */
function glassPane(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  x: number,
  y: number,
  w: number,
  h: number,
  top: string,
  bottom: string,
  glint = 0.26,
  clipPath?: () => void,
): void {
  ctx.save();
  if (clipPath) clipPath();
  else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
  ctx.clip();
  const g = ctx.createLinearGradient(x, y, x + w * 0.15, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  const gw = Math.max(5, w * 0.15);
  ctx.fillStyle = pc(P.cream, glint);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.14, y);
  ctx.lineTo(x + w * 0.14 + gw, y);
  ctx.lineTo(x + w * 0.62 + gw * 0.45, y + h);
  ctx.lineTo(x + w * 0.62, y + h);
  ctx.closePath();
  ctx.fill();
  const gw2 = Math.max(2, w * 0.05);
  ctx.fillStyle = pc(P.cream, glint * 0.45);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.82, y);
  ctx.lineTo(x + w * 0.82 + gw2, y);
  ctx.lineTo(x + w * 1.02 + gw2, y + h);
  ctx.lineTo(x + w * 1.02, y + h);
  ctx.closePath();
  ctx.fill();
  hatchRect(ctx, rng, x, y, w, h, P.ink, 0.22, 4.8, -1.08, 1.3);
  ctx.restore();
}

/** Seamless running-bond masonry joints (horizontal courses wrap at y=0/h, vertical joints at x=0/w). */
function runningBond(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  courseH: number,
  unitW: number,
  color: string,
  alpha: number,
  highlight?: string,
  lw = 1.6,
  w = TILE,
  h = TILE,
): void {
  const rows = Math.round(h / courseH);
  const rowAlpha: number[] = [];
  for (let r = 0; r < rows; r++) rowAlpha.push(alpha * (0.78 + rng() * 0.22));
  for (let y = 0; y <= h; y += courseH) {
    const a = rowAlpha[Math.round(y / courseH) % rows]!;
    ctx.fillStyle = pc(color, a);
    ctx.fillRect(0, y - lw / 2, w, lw);
    if (highlight) {
      ctx.fillStyle = pc(highlight, a * 0.5);
      ctx.fillRect(0, y + lw / 2, w, 1.2);
    }
  }
  for (let r = 0; r < rows; r++) {
    const y0 = r * courseH;
    const off = (r % 2) * (unitW / 2);
    for (let x = off; x <= w; x += unitW) {
      const edge = x === 0 || x === w;
      const a = edge ? rowAlpha[r]! * 0.9 : alpha * (0.72 + rng() * 0.28);
      ctx.fillStyle = pc(color, a);
      ctx.fillRect(x - lw / 2, y0 + lw, lw, courseH - lw * 2);
    }
  }
}

/** Glass curtain-wall bay. */
function drawTower(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [26, 31, 42], [P.prussian, P.teal, P.cream]);
  // curtain-wall pier joints: ink seams + bright teal / ochre pencil lines
  ctx.fillStyle = pc(P.ink, 0.75);
  ctx.fillRect(12, 10, 3, TILE - 20);
  ctx.fillRect(TILE - 15, 10, 3, TILE - 20);
  ctx.fillRect(12, 10, TILE - 24, 3);
  ctx.fillRect(12, TILE - 13, TILE - 24, 3);
  ctx.fillStyle = pc(B.teal, 0.85);
  ctx.fillRect(17, 15, 3, TILE - 30);
  ctx.fillRect(TILE - 20, 15, 3, TILE - 30);
  ctx.fillStyle = pc(B.ochre, 0.85);
  ctx.fillRect(17, 16, TILE - 34, 3);
  ctx.fillRect(17, TILE - 19, TILE - 34, 3);

  // one big glazed curtain bay
  const gx = 26;
  const gy = 14;
  const gw = 204;
  const gh = 186;
  glassPane(ctx, rng, gx, gy, gw, gh, GLASS_TOP, GLASS_BOT, 0.3);
  // bright lit interiors behind the glass
  ctx.fillStyle = pc(B.ochre, 0.9);
  ctx.fillRect(gx + 12, gy + 18, 52, 13);
  ctx.fillStyle = pc(B.cream, 0.8);
  ctx.fillRect(gx + 14, gy + 36, 34, 7);
  ctx.fillStyle = pc(B.rose, 0.8);
  ctx.fillRect(gx + 12, gy + gh - 42, 42, 22);
  ctx.fillStyle = pc(B.teal, 0.9);
  ctx.fillRect(gx + gw * 0.46, gy + gh - 34, 38, 18);
  ctx.fillStyle = pc(B.ochre, 0.9);
  ctx.fillRect(gx + gw - 64, gy + gh - 46, 50, 26);
  // cool darker reflected block (still an ink-edged silhouette)
  ctx.fillStyle = pc(P.ink, 0.36);
  ctx.fillRect(gx + gw * 0.64, gy + 10, 48, 70);
  ctx.fillStyle = pc(B.prussian, 0.65);
  ctx.fillRect(gx + gw * 0.64 + 5, gy + 16, 13, 58);
  hatchRect(ctx, rng, gx, gy, gw, gh, P.ink, 0.16, 5.5, -1.08, 1.1);
  // 3-pane curtain wall: mullions + transom
  ctx.fillStyle = pc(P.ink, 0.95);
  for (const mx of [gx + gw / 3, gx + (gw * 2) / 3]) ctx.fillRect(mx - 3, gy, 6, gh);
  ctx.fillRect(gx, gy + gh * 0.44 - 2.5, gw, 5);
  ctx.fillStyle = pc(B.ochre, 0.8);
  ctx.fillRect(gx + gw / 3 + 3, gy, 2, gh);
  ctx.fillRect(gx + (gw * 2) / 3 + 3, gy, 2, gh);
  ctx.fillRect(gx, gy + gh * 0.44 + 2.5, gw, 2);
  // dark metal frame + bright ochre/cream pencil edge
  frameFill(ctx, gx, gy, gw, gh, P.ink, 6, 0.95);
  ctx.strokeStyle = pc(B.ochre, 0.9);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(gx + 7.5, gy + 7.5, gw - 15, gh - 15);
  ctx.strokeStyle = pc(B.cream, 0.6);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(gx + 10, gy + 10, gw - 20, gh - 20);
  inkRect(ctx, gx, gy, gw, gh, 2.2, 0.9);

  // spandrel panel band with bright trim
  const sy = 208;
  const sh = 34;
  const sg = ctx.createLinearGradient(0, sy, 0, sy + sh);
  sg.addColorStop(0, 'rgb(112, 132, 166)');
  sg.addColorStop(1, 'rgb(52, 64, 88)');
  ctx.fillStyle = sg;
  ctx.fillRect(20, sy, TILE - 40, sh);
  ctx.fillStyle = pc(B.ochre, 0.95);
  ctx.fillRect(20, sy + 4, TILE - 40, 5);
  ctx.fillStyle = pc(B.cream, 0.7);
  ctx.fillRect(20, sy + 9, TILE - 40, 2);
  ctx.fillStyle = pc(B.teal, 0.85);
  ctx.fillRect(20, sy + sh - 10, TILE - 40, 4);
  ctx.fillStyle = pc(P.ink, 0.9);
  ctx.fillRect(91, sy, 3, sh);
  ctx.fillRect(163, sy, 3, sh);
  hatchRect(ctx, rng, 20, sy, TILE - 40, sh, P.ink, 0.2, 4.5, -1.05, 1.2);
  inkRect(ctx, 20, sy, TILE - 40, sh, 2.2, 0.9);
}

/** Ribbon window band with stone spandrel. */
function drawOffice(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [42, 38, 33], [P.cream, P.ochre, P.terracotta]);
  // bright lintel / name band above the ribbon
  ctx.fillStyle = pc(B.ochre, 0.96);
  ctx.fillRect(14, 20, TILE - 28, 12);
  ctx.fillStyle = pc(B.cream, 0.7);
  ctx.fillRect(16, 22, TILE - 32, 3);
  hatchRect(ctx, rng, 14, 20, TILE - 28, 12, P.ink, 0.24, 4.5, -0.9, 1.2);
  inkRect(ctx, 14, 20, TILE - 28, 12, 2.2, 0.95);

  const wx = 12;
  const wy = 44;
  const ww = 232;
  const wh = 100;
  ctx.fillStyle = pc(P.ink, 0.75);
  ctx.fillRect(wx - 3, wy - 5, ww + 6, 5);
  glassPane(ctx, rng, wx, wy, ww, wh, GLASS_TOP2, GLASS_BOT2, 0.28);
  const panes = 3;
  const pw = ww / panes;
  // bright interior: ochre blinds left, lit ceiling + gold panel middle, rose/teal right
  ctx.fillStyle = pc(B.ochre, 0.92);
  ctx.fillRect(wx + 10, wy + 10, pw - 22, 16);
  ctx.fillStyle = pc(B.terracotta, 0.88);
  ctx.fillRect(wx + 10, wy + 30, pw - 22, 9);
  ctx.fillStyle = pc(B.cream, 0.8);
  ctx.fillRect(wx + pw + 14, wy + 12, pw - 26, 9);
  ctx.fillStyle = pc(B.ochre, 0.9);
  ctx.fillRect(wx + pw + 14, wy + 26, pw * 0.42, 34);
  ctx.fillStyle = pc(B.rose, 0.82);
  ctx.fillRect(wx + pw * 2 + 14, wy + 14, pw - 34, 10);
  ctx.fillStyle = pc(B.teal, 0.9);
  ctx.fillRect(wx + pw * 2 + 12, wy + wh - 42, pw - 26, 28);
  // venetian blind bars in right pane
  ctx.fillStyle = pc(P.ink, 0.55);
  for (let b = 0; b < 5; b++) ctx.fillRect(wx + pw * 2 + 12, wy + 30 + b * 9, pw - 26, 2.5);
  hatchRect(ctx, rng, wx, wy, ww, wh, P.ink, 0.15, 5.5, -1.08, 1.1);
  ctx.fillStyle = pc(P.ink, 0.95);
  for (let i = 1; i < panes; i++) ctx.fillRect(wx + i * pw - 3, wy, 6, wh);
  ctx.fillStyle = pc(B.ochre, 0.75);
  for (let i = 1; i < panes; i++) ctx.fillRect(wx + i * pw + 3, wy, 2, wh);
  frameFill(ctx, wx, wy, ww, wh, P.ink, 6, 0.95);
  ctx.strokeStyle = pc(B.ochre, 0.88);
  ctx.lineWidth = 2.2;
  ctx.strokeRect(wx + 8, wy + 8, ww - 16, wh - 16);
  inkRect(ctx, wx, wy, ww, wh, 2.2, 0.9);

  // bright sill bar
  ctx.fillStyle = pc(B.cream, 0.96);
  ctx.fillRect(10, wy + wh + 2, TILE - 20, 8);
  ctx.fillStyle = pc(B.ochre, 0.92);
  ctx.fillRect(10, wy + wh + 6, TILE - 20, 3);
  inkRect(ctx, 10, wy + wh + 2, TILE - 20, 8, 1.8, 0.92);

  // stone spandrel under the ribbon with bright joints + courses
  const sy = 160;
  const sh = 52;
  ctx.fillStyle = 'rgb(78, 72, 62)';
  ctx.fillRect(wx, sy, ww, sh);
  ctx.fillStyle = pc(B.ochre, 0.88);
  ctx.fillRect(wx, sy, ww, 4);
  ctx.fillStyle = pc(B.cream, 0.6);
  ctx.fillRect(wx, sy + 4, ww, 2);
  ctx.fillStyle = pc(B.ochre, 0.75);
  for (const cy of [sy + 22, sy + 40]) ctx.fillRect(wx, cy, ww, 2.5);
  ctx.fillStyle = pc(B.cream, 0.4);
  for (const cy of [sy + 24.5, sy + 42.5]) ctx.fillRect(wx, cy, ww, 1.2);
  for (const jx of [wx + ww / 4, wx + ww / 2, wx + (ww * 3) / 4]) {
    ctx.fillStyle = pc(P.ink, 0.9);
    ctx.fillRect(jx - 1.5, sy + 6, 3, sh - 6);
    ctx.fillStyle = pc(B.ochre, 0.6);
    ctx.fillRect(jx + 1.5, sy + 6, 1.5, sh - 6);
  }
  hatchRect(ctx, rng, wx, sy, ww, sh, P.ink, 0.2, 4.2, -0.6, 1.2);
  inkRect(ctx, wx, sy, ww, sh, 2.2, 0.9);
  ctx.fillStyle = pc(P.ink, 0.45);
  ctx.fillRect(wx, sy + sh + 2, ww, 5);
  // base trim line
  ctx.fillStyle = pc(B.teal, 0.85);
  ctx.fillRect(12, 232, TILE - 24, 3.5);
  ctx.fillStyle = pc(P.ink, 0.9);
  ctx.fillRect(12, 235.5, TILE - 24, 2);
}

/** One domestic sash window with sill, shutters and a window box. */
function drawApartment(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [44, 35, 34], [P.rose, P.cream, P.terracotta]);
  // floor trim line near the base
  ctx.fillStyle = pc(B.ochre, 0.88);
  ctx.fillRect(8, 234, TILE - 16, 3.5);
  ctx.fillStyle = pc(P.ink, 0.9);
  ctx.fillRect(8, 237.5, TILE - 16, 2);

  // bright louvred shutters flanking the opening
  for (const sx of [34, 192]) {
    ctx.fillStyle = pc(B.prussian, 0.97);
    ctx.fillRect(sx, 52, 30, 118);
    ctx.fillStyle = pc(B.teal, 0.8);
    ctx.fillRect(sx + 3, 56, 6, 110);
    ctx.fillStyle = pc(P.ink, 0.92);
    for (let i = 0; i < 8; i++) ctx.fillRect(sx + 6, 62 + i * 13, 20, 3);
    ctx.fillStyle = pc(B.cream, 0.65);
    for (let i = 0; i < 8; i++) ctx.fillRect(sx + 6, 65 + i * 13, 20, 1.4);
    hatchRect(ctx, rng, sx, 52, 30, 118, P.ink, 0.16, 4.5, -1.1, 1.2);
    inkRect(ctx, sx, 52, 30, 118, 2.4, 0.95);
  }

  // bright lintel
  ctx.fillStyle = pc(B.ochre, 0.97);
  ctx.fillRect(66, 36, 124, 12);
  ctx.fillStyle = pc(B.cream, 0.7);
  ctx.fillRect(70, 38, 116, 3);
  hatchRect(ctx, rng, 66, 36, 124, 12, P.ink, 0.24, 4, -0.6, 1.1);
  inkRect(ctx, 66, 36, 124, 12, 2.2, 0.92);

  const wx = 70;
  const wy = 52;
  const ww = 116;
  const wh = 112;
  // bright warm lit interior with rose curtains
  glassPane(ctx, rng, wx, wy, ww, wh, WARM_TOP, WARM_BOT, 0.26);
  ctx.save();
  ctx.beginPath();
  ctx.rect(wx, wy, ww, wh);
  ctx.clip();
  ctx.fillStyle = pc(B.rose, 0.92);
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(wx + 30, wy);
  ctx.quadraticCurveTo(wx + 16, wy + wh * 0.5, wx + 24, wy + wh);
  ctx.lineTo(wx, wy + wh);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(wx + ww, wy);
  ctx.lineTo(wx + ww - 30, wy);
  ctx.quadraticCurveTo(wx + ww - 16, wy + wh * 0.5, wx + ww - 24, wy + wh);
  ctx.lineTo(wx + ww, wy + wh);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = pc(P.ink, 0.6);
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(wx + 6 + i * 6, wy + 3);
    ctx.quadraticCurveTo(wx + 3 + i * 6, wy + wh * 0.5, wx + 7 + i * 6, wy + wh - 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx + ww - 6 - i * 6, wy + 3);
    ctx.quadraticCurveTo(wx + ww - 3 - i * 6, wy + wh * 0.5, wx + ww - 7 - i * 6, wy + wh - 2);
    ctx.stroke();
  }
  // lamp glow + teal vase/plant pot on the sill
  ctx.fillStyle = pc(B.cream, 0.85);
  ctx.fillRect(wx + 40, wy + 16, 34, 9);
  ctx.fillStyle = pc(B.ochre, 0.85);
  ctx.fillRect(wx + 40, wy + 30, 34, 22);
  ctx.fillStyle = pc(B.teal, 0.9);
  ctx.fillRect(wx + 80, wy + wh - 30, 14, 22);
  ctx.restore();
  hatchRect(ctx, rng, wx, wy, ww, wh, P.ink, 0.16, 5.5, -1.1, 1.1);

  // bright ochre frame + dark ink sash bars
  frameFill(ctx, wx, wy, ww, wh, B.ochre, 7, 0.97);
  frameFill(ctx, wx, wy, ww, wh, P.ink, 2.5, 0.95);
  ctx.fillStyle = pc(P.ink, 0.95);
  ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
  ctx.fillRect(wx, wy + wh * 0.5 - 2.5, ww, 5);
  ctx.fillStyle = pc(B.cream, 0.8);
  ctx.fillRect(wx + ww / 2 + 3, wy + 7, 2, wh - 14);
  ctx.fillRect(wx + 7, wy + wh * 0.5 + 2.5, ww - 14, 1.6);
  inkRect(ctx, wx, wy, ww, wh, 2.4, 0.95);

  // bright stone sill + shadow
  const sy = wy + wh;
  ctx.fillStyle = pc(B.cream, 0.97);
  ctx.fillRect(60, sy, 136, 12);
  ctx.fillStyle = pc(B.ochre, 0.92);
  ctx.fillRect(60, sy + 6, 136, 4);
  hatchRect(ctx, rng, 60, sy, 136, 12, P.ink, 0.22, 3.8, -0.5, 1.1);
  inkRect(ctx, 60, sy, 136, 12, 2.2, 0.92);
  ctx.fillStyle = pc(P.ink, 0.6);
  ctx.fillRect(64, sy + 14, 128, 5);

  // window box: teal foliage + rose blooms in a terracotta trough
  ctx.fillStyle = pc(B.teal, 0.95);
  for (const [bx, by, r] of [
    [82, 180, 10],
    [100, 174, 9],
    [120, 179, 11],
    [142, 173, 9],
    [160, 179, 11],
    [176, 176, 8],
  ] as const) {
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = pc(B.rose, 0.97);
  for (const [bx, by] of [
    [90, 171],
    [112, 166],
    [134, 172],
    [156, 167],
    [172, 173],
  ] as const) {
    ctx.beginPath();
    ctx.arc(bx, by, 4.5, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = pc(B.terracotta, 0.97);
  ctx.fillRect(64, 186, 128, 18);
  ctx.fillStyle = pc(B.ochre, 0.9);
  ctx.fillRect(64, 186, 128, 4.5);
  hatchRect(ctx, rng, 64, 186, 128, 18, P.ink, 0.24, 4, -0.7, 1.2);
  inkRect(ctx, 64, 186, 128, 18, 2.4, 0.95);
}

/** Bold brick industrial bay: two multi-pane factory windows, slatted roller door, sign, louvre and pipe. */
function drawIndustrial(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [46, 38, 30], [P.ochre, P.terracotta, P.cream]);
  runningBond(ctx, rng, 16, 32, B.ochre, 0.7, B.cream, 2);

  // two large bright multi-pane factory windows
  for (const wx of [18, 106]) {
    const wy = 22;
    const ww = 80;
    const wh = 82;
    ctx.fillStyle = pc(P.ink, 0.85);
    ctx.fillRect(wx - 5, wy - 7, ww + 10, 7);
    glassPane(ctx, rng, wx, wy, ww, wh, GLASS_TOP, GLASS_BOT, 0.3);
    // bright lit panes
    ctx.fillStyle = pc(B.ochre, 0.9);
    ctx.fillRect(wx + 5, wy + 5, ww / 2 - 10, wh / 2 - 9);
    ctx.fillStyle = pc(B.cream, 0.7);
    ctx.fillRect(wx + ww / 2 + 5, wy + 5, ww / 2 - 10, 14);
    ctx.fillStyle = pc(B.rose, 0.75);
    ctx.fillRect(wx + 5, wy + wh / 2 + 5, ww / 2 - 10, 16);
    ctx.fillStyle = pc(B.teal, 0.85);
    ctx.fillRect(wx + ww / 2 + 6, wy + wh / 2 + 7, 18, 18);
    hatchRect(ctx, rng, wx, wy, ww, wh, P.ink, 0.16, 4.8, -1.05, 1.1);
    // 2x2 ink mullions + bright offset lines
    ctx.fillStyle = pc(P.ink, 0.95);
    ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
    ctx.fillRect(wx, wy + wh / 2 - 3, ww, 6);
    ctx.fillStyle = pc(B.ochre, 0.75);
    ctx.fillRect(wx + ww / 2 + 3, wy, 1.8, wh);
    ctx.fillRect(wx, wy + wh / 2 + 3, ww, 1.8);
    // dark frame + bright ochre pencil edge
    frameFill(ctx, wx, wy, ww, wh, P.ink, 6, 0.95);
    ctx.strokeStyle = pc(B.ochre, 0.92);
    ctx.lineWidth = 2.2;
    ctx.strokeRect(wx + 8, wy + 8, ww - 16, wh - 16);
    inkRect(ctx, wx, wy, ww, wh, 2.2, 0.92);
    // bright sill
    ctx.fillStyle = pc(B.ochre, 0.97);
    ctx.fillRect(wx - 7, wy + wh, ww + 14, 9);
    ctx.fillStyle = pc(B.cream, 0.75);
    ctx.fillRect(wx - 5, wy + wh + 2, ww + 10, 2.5);
    inkRect(ctx, wx - 7, wy + wh, ww + 14, 9, 2, 0.92);
  }

  // hazard chevron band across the bay (period divides TILE so repeats meet cleanly)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 119, TILE, 11);
  ctx.clip();
  ctx.fillStyle = pc(B.ochre, 0.97);
  ctx.fillRect(0, 119, TILE, 11);
  ctx.fillStyle = pc(P.ink, 0.96);
  for (let i = 0; i < 8; i++) {
    const x0 = i * 32;
    ctx.beginPath();
    ctx.moveTo(x0, 119);
    ctx.lineTo(x0 + 14, 119);
    ctx.lineTo(x0 + 28, 130);
    ctx.lineTo(x0 + 14, 130);
    ctx.closePath();
    ctx.fill();
  }
  hatchRect(ctx, rng, 0, 119, TILE, 11, P.ink, 0.16, 4.5, -0.8, 1);
  ctx.restore();
  ctx.fillStyle = pc(P.ink, 0.96);
  ctx.fillRect(0, 117, TILE, 2.5);
  ctx.fillRect(0, 130, TILE, 2.5);

  // large bright slatted roller / loading door
  const dx = 18;
  const dy = 136;
  const dw = 122;
  const dh = 106;
  ctx.fillStyle = pc(P.ink, 0.9);
  ctx.fillRect(dx - 4, dy - 6, dw + 8, 6);
  for (let k = 0; k * 11 < dh; k++) {
    const y = dy + k * 11;
    const h = Math.min(11, dy + dh - y);
    ctx.fillStyle = pc(k % 2 === 0 ? B.ochre : B.ochre2, 0.97);
    ctx.fillRect(dx, y, dw, h);
    ctx.fillStyle = pc(P.ink, 0.92);
    ctx.fillRect(dx, y + h - 3, dw, 3);
    ctx.fillStyle = pc(B.cream, 0.65);
    ctx.fillRect(dx + 2, y + 1.5, dw - 4, 1.6);
  }
  // small bright teal vision panels in the door
  for (const vx of [dx + 16, dx + dw - 40]) {
    glassPane(ctx, rng, vx, dy + 28, 24, 26, GLASS_TOP, GLASS_BOT, 0.2);
    inkRect(ctx, vx, dy + 28, 24, 26, 2, 0.95);
  }
  hatchRect(ctx, rng, dx, dy, dw, dh, P.ink, 0.16, 5, -1.1, 1.2);
  frameFill(ctx, dx, dy, dw, dh, P.ink, 7, 0.95);
  ctx.strokeStyle = pc(B.ochre, 0.95);
  ctx.lineWidth = 2.2;
  ctx.strokeRect(dx + 9, dy + 9, dw - 18, dh - 18);
  inkRect(ctx, dx, dy, dw, dh, 2.4, 0.95);
  ctx.fillStyle = pc(B.terracotta, 0.95);
  ctx.fillRect(dx, dy + dh, dw, 6);
  inkRect(ctx, dx, dy + dh, dw, 6, 1.8, 0.9);

  // painted number sign board ("07")
  const sx = 150;
  const sy = 136;
  const sw = 62;
  const sh = 40;
  ctx.fillStyle = pc(B.ochre, 0.97);
  ctx.fillRect(sx, sy, sw, sh);
  ctx.fillStyle = pc(B.cream, 0.7);
  ctx.fillRect(sx + 3, sy + 3, sw - 6, 4);
  ctx.strokeStyle = pc(P.ink, 0.96);
  ctx.lineWidth = 4;
  ctx.strokeRect(sx + 12, sy + 12, 14, 22);
  ctx.fillStyle = pc(P.ink, 0.96);
  ctx.fillRect(sx + 36, sy + 12, 16, 4);
  ctx.fillRect(sx + 46, sy + 16, 4, 18);
  hatchRect(ctx, rng, sx, sy, sw, sh, P.ink, 0.16, 4.5, -0.9, 1.1);
  inkRect(ctx, sx, sy, sw, sh, 2.4, 0.95);

  // bright teal louvre vent below the sign
  const vx2 = 150;
  const vy2 = 184;
  const vw2 = 62;
  const vh2 = 58;
  ctx.fillStyle = pc(B.teal, 0.96);
  ctx.fillRect(vx2, vy2, vw2, vh2);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = pc(P.ink, 0.92);
    ctx.fillRect(vx2 + 6, vy2 + 8 + i * 8, vw2 - 12, 3);
    ctx.fillStyle = pc(B.cream, 0.65);
    ctx.fillRect(vx2 + 6, vy2 + 11 + i * 8, vw2 - 12, 1.5);
  }
  hatchRect(ctx, rng, vx2, vy2, vw2, vh2, P.ink, 0.16, 4.5, -1.0, 1.1);
  inkRect(ctx, vx2, vy2, vw2, vh2, 2.4, 0.95);

  // exterior drainpipe running full height (wraps cleanly across floors)
  const px = 220;
  ctx.fillStyle = pc(B.prussian, 0.96);
  ctx.fillRect(px, 0, 16, TILE);
  ctx.fillStyle = pc(B.teal, 0.9);
  ctx.fillRect(px + 2, 0, 5, TILE);
  ctx.fillStyle = pc(B.cream, 0.7);
  ctx.fillRect(px + 3, 0, 1.8, TILE);
  ctx.fillStyle = pc(P.ink, 0.96);
  ctx.fillRect(px - 2, 0, 2.5, TILE);
  ctx.fillRect(px + 15.5, 0, 2.5, TILE);
  hatchRect(ctx, rng, px - 2, 8, 20, TILE - 16, P.ink, 0.16, 5, -1.15, 1.1);
  // bright ochre pipe clamps
  for (const py of [16, 64, 112, 160, 208]) {
    ctx.fillStyle = pc(B.ochre, 0.97);
    ctx.fillRect(px - 5, py, 26, 8);
    ctx.fillStyle = pc(P.ink, 0.9);
    ctx.fillRect(px - 5, py + 7, 26, 2);
    ctx.fillRect(px - 5, py - 2, 26, 2);
  }
}

/** Storefront bay: full-width striped scalloped awning, sign board and display window. */
function drawShop(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [38, 32, 34], [P.terracotta, P.rose, P.cream]);

  const ay = 16;
  const ah = 46;
  const stripes = 8;
  const sw = TILE / stripes;
  const scallop = sw / 2;
  // shadow below the awning
  const shd = ctx.createLinearGradient(0, ay + ah, 0, ay + ah + 26);
  shd.addColorStop(0, pc(P.ink, 0.55));
  shd.addColorStop(1, pc(P.ink, 0));
  ctx.fillStyle = shd;
  ctx.fillRect(0, ay + ah, TILE, 26);
  // bright stripes with scalloped valance (8 across => seam falls on a boundary)
  for (let i = 0; i < stripes; i++) {
    const x0 = i * sw;
    ctx.fillStyle = i % 2 === 0 ? pc(B.terracotta, 0.97) : pc(B.cream, 0.97);
    ctx.beginPath();
    ctx.moveTo(x0, ay);
    ctx.lineTo(x0 + sw, ay);
    ctx.lineTo(x0 + sw, ay + ah);
    ctx.arc(x0 + sw / 2, ay + ah, scallop, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  }
  const ag = ctx.createLinearGradient(0, ay, 0, ay + ah);
  ag.addColorStop(0, pc(B.cream, 0.18));
  ag.addColorStop(0.5, pc(P.ink, 0));
  ag.addColorStop(1, pc(P.ink, 0.28));
  ctx.fillStyle = ag;
  ctx.fillRect(0, ay, TILE, ah);
  hatchRect(ctx, rng, 4, ay, TILE - 8, ah, P.ink, 0.18, 4.5, -1.15, 1.2);
  for (let i = 0; i < stripes; i++) {
    const x0 = i * sw;
    ctx.beginPath();
    ctx.arc(x0 + sw / 2, ay + ah, scallop, 0, Math.PI);
    ctx.strokeStyle = pc(P.ink, 0.92);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = pc(B.cream, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = pc(P.ink, 0.95);
  ctx.fillRect(0, ay - 2, TILE, 4);
  ctx.fillStyle = pc(B.ochre, 0.95);
  ctx.fillRect(0, ay - 6, TILE, 2.5);

  // bright teal sign board with ochre lettering blocks
  ctx.fillStyle = pc(B.teal, 0.97);
  ctx.fillRect(54, 76, 148, 24);
  ctx.fillStyle = pc(B.cream, 0.65);
  ctx.fillRect(57, 79, 142, 3);
  ctx.fillStyle = pc(B.ochre, 0.97);
  ctx.fillRect(68, 86, 30, 6);
  ctx.fillRect(104, 86, 44, 6);
  ctx.fillRect(154, 86, 24, 6);
  ctx.fillStyle = pc(B.rose, 0.97);
  ctx.fillRect(62, 86, 4, 6);
  hatchRect(ctx, rng, 54, 76, 148, 24, P.ink, 0.16, 4.5, -0.9, 1.1);
  inkRect(ctx, 54, 76, 148, 24, 2.2, 0.95);

  // storefront
  const wx = 20;
  const wy = 108;
  const ww = 216;
  const wh = 112;
  const ty = wy + 30;
  ctx.fillStyle = pc(P.ink, 0.8);
  ctx.fillRect(wx - 5, wy - 5, ww + 10, 5);
  glassPane(ctx, rng, wx, wy, ww, wh, GLASS_TOP, GLASS_BOT, 0.28);

  // left pane: bright ochre display interior with shelves and goods
  ctx.fillStyle = pc(B.ochre, 0.9);
  ctx.fillRect(wx + 8, ty + 6, 88, 66);
  ctx.fillStyle = pc(B.cream, 0.75);
  ctx.fillRect(wx + 12, ty + 10, 80, 7);
  const goodsColors = [B.cream, B.terracotta, B.teal, B.ochre, B.rose];
  for (const shelfY of [ty + 28, ty + 52]) {
    ctx.fillStyle = pc(P.ink, 0.92);
    ctx.fillRect(wx + 14, shelfY, 78, 3);
    for (let i = 0; i < 5; i++) {
      const hgt = 10 + rng() * 10;
      ctx.fillStyle = pc(goodsColors[Math.floor(rng() * goodsColors.length)]!, 0.96);
      ctx.fillRect(wx + 18 + i * 15, shelfY - hgt, 10, hgt);
      ctx.strokeStyle = pc(P.ink, 0.8);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(wx + 18 + i * 15, shelfY - hgt, 10, hgt);
    }
  }
  // right pane: bright cool glass, hanging lamp and a rose plinth display
  ctx.fillStyle = pc(B.prussian, 0.6);
  ctx.fillRect(wx + ww / 2 + 12, ty + 6, 86, 64);
  ctx.fillStyle = pc(B.cream, 0.9);
  ctx.beginPath();
  ctx.ellipse(wx + 162, ty + 16, 26, 8, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = pc(P.ink, 0.85);
  ctx.fillRect(wx + 124, ty + 56, 86, 3);
  ctx.fillStyle = pc(B.rose, 0.97);
  ctx.fillRect(wx + 142, ty + 32, 46, 24);
  ctx.strokeStyle = pc(B.cream, 0.85);
  ctx.lineWidth = 2;
  ctx.strokeRect(wx + 142, ty + 32, 46, 24);
  hatchRect(ctx, rng, wx, wy, ww, wh, P.ink, 0.15, 5.5, -1.08, 1.1);

  // bright transom lights + ink frame
  ctx.fillStyle = pc(B.cream, 0.92);
  ctx.fillRect(wx + 12, wy + 8, 86, 14);
  ctx.fillRect(wx + 114, wy + 8, 86, 14);
  ctx.fillStyle = pc(P.ink, 0.96);
  ctx.fillRect(wx, ty - 3, ww, 6);
  ctx.fillRect(wx + ww / 2 - 4, wy, 8, wh);
  ctx.fillStyle = pc(B.ochre, 0.9);
  ctx.fillRect(wx + ww / 2 + 4, wy, 2, wh);
  ctx.fillRect(wx, ty + 3, ww, 1.8);
  frameFill(ctx, wx, wy, ww, wh, P.ink, 7, 0.95);
  ctx.strokeStyle = pc(B.ochre, 0.95);
  ctx.lineWidth = 2.4;
  ctx.strokeRect(wx + 9, wy + 9, ww - 18, wh - 18);
  inkRect(ctx, wx, wy, ww, wh, 2.4, 0.92);

  // stall riser with bright trim
  ctx.fillStyle = 'rgb(64, 54, 46)';
  ctx.fillRect(18, 228, 220, 16);
  ctx.fillStyle = pc(B.ochre, 0.95);
  ctx.fillRect(18, 228, 220, 4);
  ctx.fillStyle = pc(B.terracotta, 0.85);
  ctx.fillRect(18, 240, 220, 2.5);
  hatchRect(ctx, rng, 18, 228, 220, 16, P.ink, 0.22, 4, -0.7, 1.2);
  inkRect(ctx, 18, 228, 220, 16, 2.2, 0.92);
}

/** Art-deco bay: fluted piers at the tile edges, narrow window, stepped trim and chevrons. */
function drawDeco(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [40, 34, 26], [P.ochre, P.cream, P.terracotta]);

  // fluted piers at both edges; identical fill at x=0/255 so they meet across the seam
  for (const px of [0, 212]) {
    ctx.fillStyle = 'rgb(58, 48, 34)';
    ctx.fillRect(px, 0, 44, TILE);
    hatchRect(ctx, rng, px, 0, 44, TILE, P.ink, 0.18, 5, -1.2, 1.2);
  }
  for (const gx of [10, 21, 32, 222, 233, 244]) {
    ctx.fillStyle = pc(P.ink, 0.92);
    ctx.fillRect(gx - 1.5, 0, 3, TILE);
    ctx.fillStyle = pc(B.ochre, 0.92);
    ctx.fillRect(gx + 2, 0, 3, TILE);
    ctx.fillStyle = pc(B.cream, 0.55);
    ctx.fillRect(gx + 4, 0, 1.2, TILE);
  }
  // bright ochre pier capitals and bases
  for (const px of [0, 212]) {
    ctx.fillStyle = pc(B.ochre, 0.97);
    ctx.fillRect(px + 2, 10, 40, 12);
    ctx.fillRect(px + 2, 232, 40, 12);
    ctx.fillStyle = pc(B.cream, 0.65);
    ctx.fillRect(px + 5, 12, 34, 3);
    ctx.fillRect(px + 5, 234, 34, 3);
    hatchRect(ctx, rng, px + 2, 10, 40, 12, P.ink, 0.24, 4, -0.8, 1.2);
    hatchRect(ctx, rng, px + 2, 232, 40, 12, P.ink, 0.24, 4, -0.8, 1.2);
    inkRect(ctx, px + 2, 10, 40, 12, 2.2, 0.95);
    inkRect(ctx, px + 2, 232, 40, 12, 2.2, 0.95);
  }
  // seam flute (split across both tile edges) + ink pier borders
  ctx.fillStyle = pc(P.ink, 0.92);
  ctx.fillRect(0, 0, 1.5, TILE);
  ctx.fillRect(TILE - 1.5, 0, 1.5, TILE);
  ctx.fillRect(43, 24, 3, 206);
  ctx.fillRect(210, 24, 3, 206);
  ctx.fillStyle = pc(B.ochre, 0.75);
  ctx.fillRect(47, 24, 2, 206);
  ctx.fillRect(206, 24, 2, 206);

  // narrow bright window
  const wx = 94;
  const wy = 58;
  const ww = 68;
  const wh = 126;
  glassPane(ctx, rng, wx, wy, ww, wh, GLASS_TOP, GLASS_BOT, 0.28);
  ctx.fillStyle = pc(B.ochre, 0.88);
  ctx.fillRect(wx + 4, wy + 6, ww - 8, 16);
  ctx.fillStyle = pc(B.rose, 0.8);
  ctx.fillRect(wx + 4, wy + 26, ww - 8, 8);
  ctx.fillStyle = pc(B.cream, 0.78);
  ctx.fillRect(wx + 6, wy + wh - 38, ww / 2 - 10, 30);
  hatchRect(ctx, rng, wx, wy, ww, wh, P.ink, 0.16, 5.5, -1.08, 1.1);
  ctx.fillStyle = pc(P.ink, 0.95);
  ctx.fillRect(wx + ww / 2 - 2.5, wy, 5, wh);
  ctx.fillRect(wx, wy + 48, ww, 5);
  ctx.fillRect(wx, wy + 88, ww, 4);
  ctx.fillStyle = pc(B.cream, 0.75);
  ctx.fillRect(wx + ww / 2 + 2.5, wy, 1.6, wh);
  frameFill(ctx, wx, wy, ww, wh, B.ochre, 8, 0.97);
  frameFill(ctx, wx, wy, ww, wh, P.ink, 3, 0.95);
  ctx.strokeStyle = pc(B.cream, 0.65);
  ctx.lineWidth = 1.4;
  ctx.strokeRect(wx + 8.5, wy + 8.5, ww - 17, wh - 17);
  inkRect(ctx, wx, wy, ww, wh, 2.4, 0.95);

  // sunburst rays above the window
  ctx.strokeStyle = pc(B.ochre, 0.95);
  ctx.lineWidth = 2.5;
  for (const rx of [104, 116, 128, 140, 152]) {
    ctx.beginPath();
    ctx.moveTo(rx, 14 + Math.abs(rx - 128) * 0.22);
    ctx.lineTo(rx, 27);
    ctx.stroke();
  }
  // stepped ziggurat trim
  const upper: Array<[number, number, string]> = [
    [78, 30, B.ochre],
    [90, 38, B.cream],
    [102, 46, B.ochre],
  ];
  for (const [sx, sy, col] of upper) {
    ctx.fillStyle = pc(col, 0.97);
    ctx.fillRect(sx, sy, TILE - sx * 2, 6.5);
    ctx.fillStyle = pc(P.ink, 0.5);
    ctx.fillRect(sx, sy + 4.5, TILE - sx * 2, 2);
    inkRect(ctx, sx, sy, TILE - sx * 2, 6.5, 1.5, 0.9);
  }
  const lower: Array<[number, number, string]> = [
    [102, 190, B.terracotta],
    [90, 198, B.cream],
    [78, 206, B.ochre],
  ];
  for (const [sx, sy, col] of lower) {
    ctx.fillStyle = pc(col, 0.97);
    ctx.fillRect(sx, sy, TILE - sx * 2, 6.5);
    ctx.fillStyle = pc(P.ink, 0.5);
    ctx.fillRect(sx, sy + 4.5, TILE - sx * 2, 2);
    inkRect(ctx, sx, sy, TILE - sx * 2, 6.5, 1.5, 0.9);
  }
  // bright chevron band
  ctx.strokeStyle = pc(P.ink, 0.95);
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(62, 220);
  ctx.lineTo(128, 238);
  ctx.lineTo(194, 220);
  ctx.stroke();
  ctx.strokeStyle = pc(B.ochre, 0.97);
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(64, 218.5);
  ctx.lineTo(128, 235.5);
  ctx.lineTo(192, 218.5);
  ctx.stroke();
  ctx.strokeStyle = pc(B.cream, 0.85);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(86, 217);
  ctx.lineTo(128, 228);
  ctx.lineTo(170, 217);
  ctx.stroke();
}

/** Classical civic bay: arched window with fanlight, keystone, bright pilasters and stone courses. */
function drawCivic(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [43, 42, 39], [P.cream, P.prussian, P.ochre]);
  runningBond(ctx, rng, 32, 64, B.ochre, 0.62, B.cream, 2);

  // bright cornice band at the top
  ctx.fillStyle = pc(B.ochre, 0.97);
  ctx.fillRect(8, 8, TILE - 16, 12);
  ctx.fillStyle = pc(B.cream, 0.7);
  ctx.fillRect(12, 11, TILE - 24, 3);
  hatchRect(ctx, rng, 8, 8, TILE - 16, 12, P.ink, 0.24, 4.5, -0.7, 1.1);
  inkRect(ctx, 8, 8, TILE - 16, 12, 2.2, 0.95);

  // bright stone pilasters with capitals and bases
  for (const px of [22, 198]) {
    ctx.fillStyle = pc(B.stone, 0.97);
    ctx.fillRect(px, 36, 36, 182);
    ctx.fillStyle = pc(B.cream, 0.8);
    ctx.fillRect(px + 4, 40, 5, 174);
    ctx.fillStyle = pc(P.ink, 0.88);
    ctx.fillRect(px + 13, 42, 2.5, 170);
    ctx.fillRect(px + 21, 42, 2.5, 170);
    ctx.fillRect(px + 29, 42, 2.5, 170);
    hatchRect(ctx, rng, px, 36, 36, 182, P.ink, 0.18, 4.5, -1.2, 1.2);
    inkRect(ctx, px, 36, 36, 182, 2.4, 0.95);
    // capital
    ctx.fillStyle = pc(B.ochre, 0.97);
    ctx.fillRect(px - 5, 20, 46, 16);
    ctx.fillStyle = pc(B.cream, 0.7);
    ctx.fillRect(px - 2, 23, 40, 4);
    hatchRect(ctx, rng, px - 5, 20, 46, 16, P.ink, 0.24, 4, -0.8, 1.1);
    inkRect(ctx, px - 5, 20, 46, 16, 2.2, 0.95);
    // base
    ctx.fillStyle = pc(B.ochre, 0.97);
    ctx.fillRect(px - 5, 214, 46, 16);
    ctx.fillStyle = pc(B.cream, 0.7);
    ctx.fillRect(px - 2, 217, 40, 4);
    hatchRect(ctx, rng, px - 5, 214, 46, 16, P.ink, 0.24, 4, -0.8, 1.1);
    inkRect(ctx, px - 5, 214, 46, 16, 2.2, 0.95);
  }

  const cx = 128;
  const spring = 94;
  const r = 46;
  const bottom = 184;
  const archPath = (): void => {
    ctx.beginPath();
    ctx.moveTo(cx - r, bottom);
    ctx.lineTo(cx - r, spring);
    ctx.arc(cx, spring, r, Math.PI, 0);
    ctx.lineTo(cx + r, bottom);
    ctx.closePath();
  };
  const ringPath = (): void => {
    ctx.beginPath();
    ctx.moveTo(cx - r - 9, bottom + 4);
    ctx.lineTo(cx - r - 9, spring);
    ctx.arc(cx, spring, r + 9, Math.PI, 0);
    ctx.lineTo(cx + r + 9, bottom + 4);
    ctx.closePath();
  };
  // bright stone surround
  ctx.save();
  ringPath();
  ctx.fillStyle = pc(B.stone, 0.96);
  ctx.fill();
  ctx.clip();
  hatchRect(ctx, rng, cx - r - 9, spring - r - 12, (r + 9) * 2, bottom - spring + r + 16, P.ink, 0.2, 4.2, -1.1, 1.2);
  ctx.restore();
  ringPath();
  ctx.strokeStyle = pc(P.ink, 0.95);
  ctx.lineWidth = 3.2;
  ctx.stroke();
  // voussoir joints
  ctx.strokeStyle = pc(P.ink, 0.88);
  ctx.lineWidth = 2.2;
  for (let i = 1; i < 10; i++) {
    const a = Math.PI + (i / 10) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r, spring + Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(a) * (r + 9), spring + Math.sin(a) * (r + 9));
    ctx.stroke();
  }
  // keystone
  ctx.fillStyle = pc(B.ochre, 0.97);
  ctx.beginPath();
  ctx.moveTo(cx - 9, spring - r - 15);
  ctx.lineTo(cx + 9, spring - r - 15);
  ctx.lineTo(cx + 6, spring - r - 1);
  ctx.lineTo(cx - 6, spring - r - 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = pc(B.cream, 0.65);
  ctx.fillRect(cx - 6, spring - r - 13, 12, 4);
  ctx.strokeStyle = pc(P.ink, 0.95);
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // arched bright glazing with interior hints
  glassPane(ctx, rng, cx - r, spring - r, r * 2, bottom - (spring - r), GLASS_TOP, GLASS_BOT, 0.28, archPath);
  ctx.save();
  archPath();
  ctx.clip();
  ctx.fillStyle = pc(B.ochre, 0.88);
  ctx.fillRect(cx - r + 4, spring + 10, 22, bottom - spring - 14);
  ctx.fillStyle = pc(B.rose, 0.82);
  ctx.fillRect(cx + 6, spring + 12, 24, 26);
  ctx.fillStyle = pc(B.cream, 0.8);
  ctx.fillRect(cx - r + 4, spring - r + 12, r * 2 - 8, 7);
  ctx.fillStyle = pc(B.teal, 0.85);
  ctx.fillRect(cx + 6, bottom - 34, r - 14, 22);
  hatchRect(ctx, rng, cx - r, spring - r, r * 2, bottom - (spring - r), P.ink, 0.16, 5.5, -1.08, 1.1);
  ctx.restore();
  // transom bar, centre mullion, fanlight spokes
  ctx.fillStyle = pc(P.ink, 0.95);
  ctx.fillRect(cx - r, spring - 2.5, r * 2, 5);
  ctx.fillRect(cx - 2.5, spring, 5, bottom - spring);
  ctx.fillStyle = pc(B.ochre, 0.7);
  ctx.fillRect(cx - r, spring + 2.5, r * 2, 1.6);
  ctx.fillRect(cx + 2.5, spring, 1.6, bottom - spring);
  ctx.strokeStyle = pc(P.ink, 0.95);
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  for (const a of [Math.PI * 1.5 - 0.62, Math.PI * 1.5, Math.PI * 1.5 + 0.62]) {
    ctx.moveTo(cx, spring);
    ctx.lineTo(cx + Math.cos(a) * r, spring + Math.sin(a) * r);
  }
  ctx.stroke();
  archPath();
  ctx.strokeStyle = pc(P.ink, 0.95);
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // bright stone sill + shadow
  ctx.fillStyle = pc(B.stone, 0.97);
  ctx.fillRect(76, 184, 104, 13);
  ctx.fillStyle = pc(B.cream, 0.75);
  ctx.fillRect(76, 184, 104, 4);
  hatchRect(ctx, rng, 76, 184, 104, 13, P.ink, 0.22, 3.8, -0.5, 1.1);
  inkRect(ctx, 76, 184, 104, 13, 2.2, 0.95);
  ctx.fillStyle = pc(P.ink, 0.55);
  ctx.fillRect(80, 199, 96, 5);
}

/** Brick loft bay with a large bright 3x3 factory window and fire-escape hints. */
function drawLoft(ctx: CanvasRenderingContext2D, rng: () => number): void {
  wallBase(ctx, rng, [46, 34, 30], [P.terracotta, P.rose, P.ochre]);
  runningBond(ctx, rng, 16, 32, B.ochre, 0.68, B.cream, 1.8);

  const fx = 44;
  const fy = 40;
  const fw = 168;
  const fh = 158;
  const ft = 8;
  const innerW = fw - ft * 2;
  const innerH = fh - ft * 2;
  const paneW = innerW / 3;
  const paneH = innerH / 3;
  glassPane(ctx, rng, fx + ft, fy + ft, innerW, innerH, GLASS_TOP, GLASS_BOT, 0.28);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const px = fx + ft + c * paneW;
      const py = fy + ft + r * paneH;
      const q = rng();
      if (q < 0.34) {
        ctx.fillStyle = pc(B.ochre, 0.9);
        ctx.fillRect(px + 2, py + 2, paneW - 4, paneH - 4);
        ctx.fillStyle = pc(B.cream, 0.8);
        ctx.fillRect(px + 6, py + 6, paneW - 22, 5);
      } else if (q < 0.6) {
        ctx.fillStyle = pc(B.teal, 0.8);
        ctx.fillRect(px + 2, py + 2, paneW - 4, paneH - 4);
        ctx.fillStyle = pc(B.cream, 0.7);
        ctx.fillRect(px + 6, py + 8, paneW - 18, 5);
      } else if (q < 0.78) {
        ctx.fillStyle = pc(B.rose, 0.82);
        ctx.fillRect(px + 4, py + 6, paneW - 8, paneH * 0.5);
      } else if (q < 0.9) {
        ctx.fillStyle = pc(B.prussian, 0.75);
        ctx.fillRect(px + 4, py + 4, paneW - 8, paneH - 8);
      }
    }
  }
  hatchRect(ctx, rng, fx + ft, fy + ft, innerW, innerH, P.ink, 0.16, 5.2, -1.08, 1.15);
  // mullion grid
  ctx.fillStyle = pc(P.ink, 0.96);
  for (let i = 1; i < 3; i++) {
    const mx = fx + ft + i * paneW;
    const my = fy + ft + i * paneH;
    ctx.fillRect(mx - 3, fy + ft, 6, innerH);
    ctx.fillRect(fx + ft, my - 3, innerW, 6);
  }
  ctx.fillStyle = pc(B.ochre, 0.75);
  for (let i = 1; i < 3; i++) {
    const mx = fx + ft + i * paneW;
    const my = fy + ft + i * paneH;
    ctx.fillRect(mx + 3, fy + ft, 2, innerH);
    ctx.fillRect(fx + ft, my + 3, innerW, 2);
  }
  // steel frame + bright ochre liner
  frameFill(ctx, fx, fy, fw, fh, P.ink, ft, 0.96);
  ctx.strokeStyle = pc(B.ochre, 0.9);
  ctx.lineWidth = 2.4;
  ctx.strokeRect(fx + 10, fy + 10, fw - 20, fh - 20);
  inkRect(ctx, fx, fy, fw, fh, 2.4, 0.92);

  // bright stone lintel + sill
  ctx.fillStyle = pc(B.stone, 0.97);
  ctx.fillRect(34, 24, 188, 12);
  ctx.fillStyle = pc(B.cream, 0.75);
  ctx.fillRect(34, 24, 188, 3.5);
  hatchRect(ctx, rng, 34, 24, 188, 12, P.ink, 0.2, 4, -0.6, 1.1);
  inkRect(ctx, 34, 24, 188, 12, 2.2, 0.95);
  ctx.fillStyle = pc(B.stone, 0.97);
  ctx.fillRect(34, 198, 188, 14);
  ctx.fillStyle = pc(B.cream, 0.75);
  ctx.fillRect(34, 198, 188, 4);
  hatchRect(ctx, rng, 34, 198, 188, 14, P.ink, 0.22, 4, -0.5, 1.1);
  inkRect(ctx, 34, 198, 188, 14, 2.2, 0.95);
  ctx.fillStyle = pc(P.ink, 0.6);
  ctx.fillRect(38, 214, 180, 5);

  // fire-escape hints: iron landing, railing and drop ladder inked over the glazing
  ctx.fillStyle = pc(P.ink, 0.96);
  ctx.fillRect(150, 184, 62, 6);
  for (const rx of [152, 172, 192, 210]) ctx.fillRect(rx - 1.5, 154, 3, 30);
  ctx.fillRect(150, 154, 62, 4);
  ctx.fillRect(166, 86, 4, 156);
  ctx.fillRect(186, 86, 4, 156);
  for (let ry = 96; ry < 240; ry += 16) ctx.fillRect(170, ry, 16, 3);
  // tiny bright highlights on the ladder rails so they read over brick too
  ctx.fillStyle = pc(B.cream, 0.5);
  ctx.fillRect(172.5, 90, 1.2, 148);
  ctx.fillRect(192.5, 90, 1.2, 148);
  ctx.fillRect(150, 156, 62, 1.2);
}

const FACADES: Record<BuildingStyle, { seed: number; draw: (ctx: CanvasRenderingContext2D, rng: () => number) => void }> = {
  tower: { seed: 5101, draw: drawTower },
  office: { seed: 5202, draw: drawOffice },
  apartment: { seed: 5303, draw: drawApartment },
  industrial: { seed: 5404, draw: drawIndustrial },
  shop: { seed: 5505, draw: drawShop },
  deco: { seed: 5606, draw: drawDeco },
  civic: { seed: 5707, draw: drawCivic },
  loft: { seed: 5808, draw: drawLoft },
};

/**
 * Per-style facade tiles, each one architectural bay wide × one floor tall and
 * seamlessly tileable (RepeatWrapping both axes, SRGB). Buildings tile them
 * baysW/baysD across and floors up.
 */
export function createFacadeTextures(): Record<BuildingStyle, THREE.CanvasTexture> {
  const out = {} as Record<BuildingStyle, THREE.CanvasTexture>;
  for (const style of Object.keys(FACADES) as BuildingStyle[]) {
    const { canvas, ctx } = canvas2d(TILE, TILE);
    const spec = FACADES[style];
    spec.draw(ctx, makeRng(spec.seed));
    out[style] = toTexture(canvas, true);
  }
  return out;
}

/** Sparse generic lit-window facade tile for the distant skyline (coloured-pencil palette on dark ink). */
export function createWindowTexture(): THREE.CanvasTexture {
  const rng = makeRng(4411);
  const { canvas, ctx } = canvas2d(TILE, TILE);
  wallBase(ctx, rng, [26, 29, 38], [P.prussian, P.teal, P.ochre]);

  // bright ledge lines across the tile (wrap cleanly)
  ctx.fillStyle = pc(B.ochre, 0.88);
  ctx.fillRect(0, 34, TILE, 3.5);
  ctx.fillRect(0, 236, TILE, 3.5);
  ctx.fillStyle = pc(P.ink, 0.92);
  ctx.fillRect(0, 37.5, TILE, 2);
  ctx.fillRect(0, 239.5, TILE, 2);
  ctx.fillStyle = pc(B.cream, 0.55);
  ctx.fillRect(0, 32, TILE, 1.5);
  ctx.fillRect(0, 234, TILE, 1.5);

  // one large bright warm lit window
  const wx = 70;
  const wy = 60;
  const ww = 116;
  const wh = 100;
  glassPane(ctx, rng, wx, wy, ww, wh, WARM_TOP, WARM_BOT, 0.28);
  ctx.fillStyle = pc(B.rose, 0.86);
  ctx.fillRect(wx + 6, wy + 6, 26, wh - 12);
  ctx.fillStyle = pc(B.ochre, 0.85);
  ctx.fillRect(wx + 38, wy + 12, 32, 24);
  ctx.fillStyle = pc(B.cream, 0.85);
  ctx.fillRect(wx + 80, wy + 8, 26, 10);
  ctx.fillStyle = pc(B.terracotta, 0.86);
  ctx.fillRect(wx + 64, wy + wh - 40, 40, 30);
  hatchRect(ctx, rng, wx, wy, ww, wh, P.ink, 0.16, 5.5, -1.08, 1.1);
  ctx.fillStyle = pc(P.ink, 0.96);
  ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
  ctx.fillRect(wx, wy + wh * 0.52 - 2.5, ww, 5);
  ctx.fillStyle = pc(B.ochre, 0.8);
  ctx.fillRect(wx + ww / 2 + 3, wy, 2, wh);
  ctx.fillRect(wx, wy + wh * 0.52 + 2.5, ww, 1.8);
  frameFill(ctx, wx, wy, ww, wh, P.ink, 6, 0.96);
  ctx.strokeStyle = pc(B.ochre, 0.92);
  ctx.lineWidth = 2.2;
  ctx.strokeRect(wx + 8, wy + 8, ww - 16, wh - 16);
  inkRect(ctx, wx, wy, ww, wh, 2.2, 0.92);
  // bright sill
  ctx.fillStyle = pc(B.ochre, 0.97);
  ctx.fillRect(wx - 8, wy + wh, ww + 16, 9);
  ctx.fillStyle = pc(B.cream, 0.7);
  ctx.fillRect(wx - 6, wy + wh + 2, ww + 12, 2.5);
  inkRect(ctx, wx - 8, wy + wh, ww + 16, 9, 2, 0.92);

  // one smaller bright teal lit window lower-right
  const sx = 164;
  const sy = 172;
  const sw = 60;
  const sh = 56;
  glassPane(ctx, rng, sx, sy, sw, sh, GLASS_TOP, GLASS_BOT, 0.26);
  ctx.fillStyle = pc(B.cream, 0.85);
  ctx.fillRect(sx + 6, sy + 6, sw - 12, 12);
  ctx.fillStyle = pc(B.rose, 0.82);
  ctx.fillRect(sx + 8, sy + sh - 24, sw - 16, 16);
  hatchRect(ctx, rng, sx, sy, sw, sh, P.ink, 0.16, 5, -1.08, 1.1);
  ctx.fillStyle = pc(P.ink, 0.96);
  ctx.fillRect(sx + sw / 2 - 2.5, sy, 5, sh);
  ctx.fillStyle = pc(B.ochre, 0.75);
  ctx.fillRect(sx + sw / 2 + 2.5, sy, 1.8, sh);
  frameFill(ctx, sx, sy, sw, sh, P.ink, 5, 0.96);
  ctx.strokeStyle = pc(B.ochre, 0.88);
  ctx.lineWidth = 1.8;
  ctx.strokeRect(sx + 7, sy + 7, sw - 14, sh - 14);
  inkRect(ctx, sx, sy, sw, sh, 2, 0.92);

  const tex = toTexture(canvas, true);
  // The skyline boxes have 0..1 face UVs, so bake a tile count to keep marks window-sized.
  tex.repeat.set(2, 10);
  return tex;
}

/** Soft radial glow sprite. */
export function createGlowTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = canvas2d(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Center floor emblem decal. */
export function createEmblemTexture(): THREE.CanvasTexture {
  const s = 1024;
  const { canvas, ctx } = canvas2d(s, s);
  const c = s / 2;
  ctx.clearRect(0, 0, s, s);
  ctx.translate(c, c);

  // Lifted palette hues so additive blending on the dark floor keeps them readable.
  const teal = '#4a8b91';
  const ochre = '#cc9850';
  const terracotta = '#b8603f';
  const cream = '#f2ead8';

  // Outer ring: soft glow stroke + crisp core
  ctx.strokeStyle = teal;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(0, 0, 440, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 440, 0, TAU);
  ctx.stroke();

  ctx.globalAlpha = 0.4;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 410, 0, TAU);
  ctx.stroke();

  // Bold segmented outer arcs
  ctx.strokeStyle = ochre;
  ctx.lineWidth = 26;
  ctx.globalAlpha = 0.22;
  for (let i = 0; i < 3; i++) {
    const a0 = -Math.PI / 2 + i * (TAU / 3) + 0.1;
    ctx.beginPath();
    ctx.arc(0, 0, 375, a0, a0 + TAU / 3 - 0.2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 14;
  for (let i = 0; i < 3; i++) {
    const a0 = -Math.PI / 2 + i * (TAU / 3) + 0.1;
    ctx.beginPath();
    ctx.arc(0, 0, 375, a0, a0 + TAU / 3 - 0.2);
    ctx.stroke();
  }

  // Tick marks
  ctx.strokeStyle = teal;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 3;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const long = i % 6 === 0;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (long ? 270 : 288), Math.sin(a) * (long ? 270 : 288));
    ctx.lineTo(Math.cos(a) * 318, Math.sin(a) * 318);
    ctx.stroke();
  }

  // Inner tech ring
  ctx.strokeStyle = ochre;
  ctx.globalAlpha = 0.62;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 258, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = terracotta;
  ctx.beginPath();
  ctx.arc(0, 0, 205, 0, TAU);
  ctx.stroke();

  // Wedge cutouts
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineWidth = 26;
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 380, Math.sin(a) * 380);
    ctx.lineTo(Math.cos(a) * 460, Math.sin(a) * 460);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  // Big center text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = teal;
  ctx.font = '700 198px Rajdhani, sans-serif';
  ctx.fillText('09', 4, -8);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(242, 234, 216, 0.97)';
  ctx.font = '700 190px Rajdhani, sans-serif';
  ctx.fillText('09', 0, -12);

  ctx.fillStyle = ochre;
  ctx.font = '400 32px "Share Tech Mono", monospace';
  ctx.fillText('S E C T O R', 0, -128);
  ctx.fillStyle = ochre;
  ctx.fillText('B R E A C H   P O I N T', 0, 118);

  // Corner brackets
  ctx.strokeStyle = teal;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 8;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(455, 330);
    ctx.lineTo(455, 395);
    ctx.lineTo(390, 395);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Billboard sign textures. Additive blending turns the dark ink background transparent. */
export function createSignTexture(
  variant: 'sector' | 'city' | 'warning',
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { canvas, ctx } = canvas2d(w, h);
  // Very dark warm ink: stays near-transparent under additive blending.
  ctx.fillStyle = '#141210';
  ctx.fillRect(0, 0, w, h);

  // Lifted pencil hues so additive signs read against the night scene.
  const teal = '#4f979d';
  const ochre = '#d49d52';
  const terracotta = '#c6603f';
  const cream = '#f2ead8';
  const acc = variant === 'warning' ? terracotta : variant === 'city' ? ochre : teal;
  const rng = makeRng(variant === 'sector' ? 7 : variant === 'city' ? 19 : 31);

  // Scanlines & glitch bands
  ctx.fillStyle = acc;
  ctx.globalAlpha = 0.08;
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
  ctx.globalAlpha = 0.16;
  for (let i = 0; i < 7; i++) ctx.fillRect(rng() * w, rng() * h, 60 + rng() * 240, 4 + rng() * 8);
  ctx.globalAlpha = 1;

  // Border
  ctx.strokeStyle = acc;
  ctx.lineWidth = 5;
  ctx.strokeRect(22, 22, w - 44, h - 44);
  ctx.lineWidth = 2;
  ctx.strokeRect(38, 38, w - 76, h - 76);
  // Corner notches
  ctx.fillStyle = acc;
  ctx.fillRect(22, 22, 70, 12);
  ctx.fillRect(22, 22, 12, 70);
  ctx.fillRect(w - 92, h - 34, 70, 12);
  ctx.fillRect(w - 34, h - 92, 12, 70);

  ctx.textBaseline = 'middle';

  if (variant === 'sector') {
    ctx.fillStyle = teal;
    ctx.font = '400 30px "Share Tech Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('// DISTRICT 09', 70, 108);
    ctx.textAlign = 'right';
    ctx.fillText('ORBITAL LINK: STABLE', w - 70, 108);
    ctx.textAlign = 'left';
    ctx.fillStyle = cream;
    ctx.font = '700 190px Rajdhani, sans-serif';
    ctx.fillText('SECTOR 09', 62, 262);
    ctx.fillStyle = ochre;
    ctx.font = '700 62px Rajdhani, sans-serif';
    ctx.fillText('BREACH PROTOCOL ACTIVE', 68, 392);
    ctx.fillStyle = teal;
    ctx.fillRect(68, 430, 580, 6);
    ctx.fillRect(668, 430, 80, 6);
    ctx.fillRect(768, 430, 24, 6);
  } else if (variant === 'city') {
    ctx.fillStyle = ochre;
    ctx.font = '400 30px "Share Tech Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('NIGHT DISTRICT // 2089', 70, 108);
    ctx.fillStyle = cream;
    ctx.font = '700 236px Rajdhani, sans-serif';
    ctx.fillText('NEON', 58, 262);
    ctx.fillStyle = teal;
    ctx.font = '700 132px Rajdhani, sans-serif';
    ctx.fillText('NEVER SLEEPS', 66, 408);
    ctx.fillStyle = ochre;
    for (let i = 0; i < 5; i++) ctx.fillRect(760 + i * 34, 360, 22, 62);
  } else {
    ctx.fillStyle = acc;
    ctx.font = '400 32px "Share Tech Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('!! CONTAINMENT ALERT !!', 70, 108);
    ctx.fillStyle = cream;
    ctx.font = '700 172px Rajdhani, sans-serif';
    ctx.fillText('DANGER', 62, 236);
    ctx.fillStyle = acc;
    ctx.font = '700 112px Rajdhani, sans-serif';
    ctx.fillText('LIVE FIRE ZONE', 66, 350);
    ctx.strokeStyle = acc;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(840, 150);
    ctx.lineTo(920, 290);
    ctx.lineTo(760, 290);
    ctx.closePath();
    ctx.stroke();
    ctx.font = '700 104px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', 840, 255);
    ctx.textAlign = 'left';
    ctx.fillRect(66, 410, 840, 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Small warning / lane-decal texture for the deck. */
export function createWarningTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const { canvas, ctx } = canvas2d(w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(187, 138, 69, 0.88)';
  ctx.fillRect(0, 0, w, h);
  for (let i = -2; i < 18; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(38, 35, 31, 0.95)' : 'rgba(178, 92, 61, 0.92)';
    ctx.beginPath();
    ctx.moveTo(i * 40, h);
    ctx.lineTo(i * 40 + 20, h);
    ctx.lineTo(i * 40 + 68, 0);
    ctx.lineTo(i * 40 + 48, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tileable wet asphalt for the open-city streets. */
export function createStreetTextures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512;
  const rng = makeRng(7331);
  const albedo = canvas2d(size, size);
  const rough = canvas2d(size, size);
  const a = albedo.ctx;
  const r = rough.ctx;
  a.fillStyle = '#0f1218';
  a.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(150,150,150)';
  r.fillRect(0, 0, size, size);

  const flecks = ['242, 234, 216', '79, 151, 157', '204, 154, 86', '178, 92, 61'];

  // Large worn patches
  for (let i = 0; i < 26; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 24 + rng() * 90;
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    const bright = rng() > 0.5;
    g.addColorStop(0, bright ? 'rgba(63, 125, 131, 0.22)' : 'rgba(8, 9, 11, 0.38)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    a.fillStyle = g;
    a.beginPath();
    a.arc(x, y, rad, 0, TAU);
    a.fill();
  }

  // Fine aggregate grain
  for (let i = 0; i < 9000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 0.6 + rng() * 1.6;
    a.fillStyle = rng() > 0.45
      ? `rgba(${flecks[Math.floor(rng() * flecks.length)], 0.07})`
      : 'rgba(8, 9, 11, 0.16)';
    a.fillRect(x, y, s, s);
  }

  // Tar seams / cracks
  for (let i = 0; i < 14; i++) {
    let x = rng() * size;
    let y = rng() * size;
    let ang = rng() * TAU;
    a.strokeStyle = 'rgba(10, 8, 7, 0.58)';
    a.lineWidth = 1 + rng() * 1.6;
    a.beginPath();
    a.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      ang += (rng() - 0.5) * 0.9;
      x += Math.cos(ang) * (12 + rng() * 20);
      y += Math.sin(ang) * (12 + rng() * 20);
      a.lineTo(x, y);
    }
    a.stroke();
  }

  // Tyre sheen streaks (ochre + dusty teal + terracotta bounce)
  for (let i = 0; i < 30; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 50 + rng() * 130;
    const ang = rng() > 0.5 ? 0 : Math.PI / 2;
    const g = a.createLinearGradient(x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    const q = rng();
    const sheen = q > 0.68 ? '204, 154, 86' : q > 0.34 ? '79, 151, 157' : '178, 92, 61';
    g.addColorStop(0, `rgba(${sheen}, 0)`);
    g.addColorStop(0.5, `rgba(${sheen}, 0.13)`);
    g.addColorStop(1, `rgba(${sheen}, 0)`);
    a.strokeStyle = g;
    a.lineWidth = 1.5 + rng() * 2.5;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    a.stroke();
  }

  // Puddles: smooth low-roughness blobs
  for (let i = 0; i < 18; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 22 + rng() * 62;
    const rx = rad;
    const ry = rad * (0.5 + rng() * 0.4);
    const rot = rng() * Math.PI;
    const rg = r.createRadialGradient(x, y, rad * 0.12, x, y, rad);
    rg.addColorStop(0, 'rgba(22, 22, 22, 0.94)');
    rg.addColorStop(0.6, 'rgba(40, 40, 40, 0.6)');
    rg.addColorStop(1, 'rgba(70, 70, 70, 0)');
    r.fillStyle = rg;
    r.beginPath();
    r.ellipse(x, y, rx, ry, rot, 0, TAU);
    r.fill();
    const ag = a.createRadialGradient(x, y, rad * 0.08, x, y, rad);
    ag.addColorStop(0, 'rgba(6, 8, 12, 0.56)');
    ag.addColorStop(1, 'rgba(6, 8, 12, 0)');
    a.fillStyle = ag;
    a.beginPath();
    a.ellipse(x, y, rx, ry, rot, 0, TAU);
    a.fill();
  }

  const map = toTexture(albedo.canvas, true);
  const roughnessMap = toTexture(rough.canvas, false);
  return { map, roughnessMap };
}
