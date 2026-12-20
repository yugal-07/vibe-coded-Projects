// SUNFALL // Temple Runner — carved stone causeway chunk.
// Builds one recycled 48 m chunk of the monumental stone causeway directly in world
// coordinates (the group stays at the origin) from the shared procedural path.
// Three meshes, three draw calls, flat earthy palette, everything non-emissive:
//   road  — tiling stone-slab ribbon (CanvasTexture) + darker lane inlays (vertex colour)
//   stone — curbs, retaining walls, carved posts and edge moss (vertex colours)
//   gold  — curb-top gold inlays and post caps (vertex colours, metallic, non-emissive)
import * as THREE from 'three';
import { TRACK } from '../core/config';
import { getTrackPose, trackPoint, type TrackPose } from '../core/path';
import { hash2, Rng } from '../core/rng';
import type { QualityTier, Theme } from '../core/types';

export interface TempleTrack {
  readonly group: THREE.Group;
  rebuild(startS: number, theme: Theme): void;
  update(dt: number, time: number): void;
  dispose(): void;
}

const W = TRACK.halfWidth; // 6.4
const LEN = TRACK.chunkLength; // 48
/** Geometry overlaps the chunk ends so neighbouring chunks never show a seam. */
const OVERLAP = 0.2;
const SEGS_LOW = 16;
const SEGS_HIGH = 24;

// Road surface.
const UV_V_SCALE = 1 / 4.0; // one 4 m stone-tile repeat per UV unit in v
const INLAY_LAT = 1.75;
const INLAY_HALF = 0.06; // 12 cm wide
const INLAY_H = 0.012;

// Curb, gold inlay strip, retaining wall.
const CURB_W = 0.38;
const CURB_H = 0.3;
const EDGE_OUT = 0.62; // curb outer slope ends / posts centre / wall top
const WALL_BOTTOM_LAT = 0.72;
const WALL_BOTTOM = -1.6;
const GOLD_IN = 0.08;
const GOLD_OUT = 0.3;
const GOLD_H = 0.315;

// Balustrade posts + caps.
const POST_SIZE = 0.55;
const POST_BOTTOM = -0.2;
const POST_TOP = 1.15;
const CAP_SIZE = 0.65;
const CAP_H = 0.14;
const POST_STEP = 8;
const POST_START = 4; // posts at +4, +12, ... +44 (never straddle a chunk seam)
const POSTS_PER_CHUNK = LEN / POST_STEP; // 6 per side

// Moss patches.
const MOSS_H = 0.02;
const MOSS_MAX_PER_SIDE = 4;

const BLACK = new THREE.Color(0, 0, 0);
const WHITE = new THREE.Color(1, 1, 1);

function makePose(): TrackPose {
  return {
    x: 0, y: 0, z: 0,
    tx: 0, ty: 0, tz: -1,
    rx: 1, rz: 0,
    nx: 0, ny: 1, nz: 0,
    curvature: 0,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Scale a colour in place and keep it inside the non-HDR [0, 1] range. */
function brighten(c: THREE.Color, f: number): void {
  c.r = clamp01(c.r * f);
  c.g = clamp01(c.g * f);
  c.b = clamp01(c.b * f);
}

function ratio(target: number, base: number): number {
  if (base <= 1e-5) return 1;
  return clamp01(target / base);
}

// ---------------------------------------------------------------------------
// Preallocated geometry writer (one per mesh).
// ---------------------------------------------------------------------------

class GeoWriter {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly color: Float32Array;
  readonly uv: Float32Array | null;
  readonly index: Uint16Array;
  readonly maxVerts: number;
  readonly maxIndices: number;
  vCount = 0;
  iCount = 0;

  constructor(maxVerts: number, maxIndices: number, withUV: boolean) {
    this.maxVerts = maxVerts;
    this.maxIndices = maxIndices;
    this.position = new Float32Array(maxVerts * 3);
    this.normal = new Float32Array(maxVerts * 3);
    this.color = new Float32Array(maxVerts * 3);
    this.uv = withUV ? new Float32Array(maxVerts * 2) : null;
    this.index = new Uint16Array(maxIndices);
  }

  reset(): void {
    this.vCount = 0;
    this.iCount = 0;
  }

  vertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    col: THREE.Color,
    u = 0,
    v = 0,
  ): number {
    const i = this.vCount;
    // Capacities are sized for the worst case; the guard only protects against overflow.
    if (i >= this.maxVerts) return this.maxVerts - 1;
    this.vCount = i + 1;
    const p = i * 3;
    this.position[p] = x;
    this.position[p + 1] = y;
    this.position[p + 2] = z;
    this.normal[p] = nx;
    this.normal[p + 1] = ny;
    this.normal[p + 2] = nz;
    this.color[p] = col.r;
    this.color[p + 1] = col.g;
    this.color[p + 2] = col.b;
    if (this.uv) {
      this.uv[i * 2] = u;
      this.uv[i * 2 + 1] = v;
    }
    return i;
  }

  tri(a: number, b: number, c: number): void {
    if (this.iCount + 3 > this.maxIndices) return;
    this.index[this.iCount++] = a;
    this.index[this.iCount++] = b;
    this.index[this.iCount++] = c;
  }

  /** Grid quad: a=(row i, col 0), b=(row i, col 1), c=(row i+1, col 0), d=(row i+1, col 1). */
  gridQuad(a: number, b: number, c: number, d: number, flip: boolean): void {
    if (flip) {
      this.tri(a, c, b);
      this.tri(b, c, d);
    } else {
      this.tri(a, b, c);
      this.tri(b, d, c);
    }
  }
}

interface MeshBuffers {
  geometry: THREE.BufferGeometry;
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  color: THREE.BufferAttribute;
  uv: THREE.BufferAttribute | null;
  index: THREE.BufferAttribute;
}

function makeMeshBuffers(w: GeoWriter, withUV: boolean): MeshBuffers {
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(w.position, 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(w.normal, 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(w.color, 3).setUsage(THREE.DynamicDrawUsage);
  const uv =
    withUV && w.uv ? new THREE.BufferAttribute(w.uv, 2).setUsage(THREE.DynamicDrawUsage) : null;
  const index = new THREE.BufferAttribute(w.index, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('color', color);
  if (uv) geometry.setAttribute('uv', uv);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  return { geometry, position, normal, color, uv, index };
}

/** Bounding sphere over the filled vertices only (unused capacity stays zeroed). */
function computeBounds(geometry: THREE.BufferGeometry, position: Float32Array, vCount: number): void {
  if (vCount <= 0) {
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const x = position[i * 3];
    const y = position[i * 3 + 1];
    const z = position[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let r2 = 0;
  for (let i = 0; i < vCount; i++) {
    const dx = position[i * 3] - cx;
    const dy = position[i * 3 + 1] - cy;
    const dz = position[i * 3 + 2] - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2) r2 = d2;
  }
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(r2));
}

function commitBuffers(b: MeshBuffers, w: GeoWriter): void {
  b.position.needsUpdate = true;
  b.normal.needsUpdate = true;
  b.color.needsUpdate = true;
  if (b.uv) b.uv.needsUpdate = true;
  b.index.needsUpdate = true;
  b.geometry.setDrawRange(0, w.iCount);
  computeBounds(b.geometry, w.position, w.vCount);
}

// ---------------------------------------------------------------------------
// Emitters.
// ---------------------------------------------------------------------------

/**
 * Swept face between two cross-section points (latA,hA) -> (latB,hB), from startS
 * across `segs` segments of length ds. Normals come from the path frame:
 * normal = normalize(across × tangent). `flip` mirrors winding/normal for the left side.
 */
function addSweepFace(
  w: GeoWriter,
  startS: number,
  ds: number,
  segs: number,
  latA: number,
  hA: number,
  latB: number,
  hB: number,
  col: THREE.Color,
  flip: boolean,
  pose: TrackPose,
  p: THREE.Vector3,
): void {
  const dLat = latB - latA;
  const dH = hB - hA;
  const sign = flip ? -1 : 1;
  let prevA = -1;
  let prevB = -1;
  for (let i = 0; i <= segs; i++) {
    const s = startS + i * ds;
    getTrackPose(s, pose);
    const ax = pose.rx * dLat + pose.nx * dH;
    const ay = pose.ny * dH;
    const az = pose.rz * dLat + pose.nz * dH;
    let nx = ay * pose.tz - az * pose.ty;
    let ny = az * pose.tx - ax * pose.tz;
    let nz = ax * pose.ty - ay * pose.tx;
    const inv = sign / (Math.hypot(nx, ny, nz) || 1);
    nx *= inv;
    ny *= inv;
    nz *= inv;

    trackPoint(s, latA, hA, p);
    const a = w.vertex(p.x, p.y, p.z, nx, ny, nz, col);
    trackPoint(s, latB, hB, p);
    const b = w.vertex(p.x, p.y, p.z, nx, ny, nz, col);

    if (i > 0) w.gridQuad(prevA, prevB, a, b, flip);
    prevA = a;
    prevB = b;
  }
}

/** Road / lane-inlay strip: u spans the full road width, v = absoluteS / 4. */
function addRoadStrip(
  w: GeoWriter,
  startS: number,
  ds: number,
  segs: number,
  latA: number,
  latB: number,
  h: number,
  col: THREE.Color,
  pose: TrackPose,
  p: THREE.Vector3,
): void {
  const uA = (latA + W) / (2 * W);
  const uB = (latB + W) / (2 * W);
  let prevA = -1;
  let prevB = -1;
  for (let i = 0; i <= segs; i++) {
    const s = startS + i * ds;
    getTrackPose(s, pose);
    const nx = pose.nx;
    const ny = pose.ny;
    const nz = pose.nz;
    const v = s * UV_V_SCALE;
    trackPoint(s, latA, h, p);
    const a = w.vertex(p.x, p.y, p.z, nx, ny, nz, col, uA, v);
    trackPoint(s, latB, h, p);
    const b = w.vertex(p.x, p.y, p.z, nx, ny, nz, col, uB, v);
    if (i > 0) w.gridQuad(prevA, prevB, a, b, false);
    prevA = a;
    prevB = b;
  }
}

/** Flat moss patch on the road, facing up (latLo < latHi, s0 < s1). */
function addFlatPatch(
  w: GeoWriter,
  s0: number,
  s1: number,
  latLo: number,
  latHi: number,
  h: number,
  col: THREE.Color,
  pose: TrackPose,
  p: THREE.Vector3,
): void {
  getTrackPose(s0, pose);
  const n0x = pose.nx;
  const n0y = pose.ny;
  const n0z = pose.nz;
  trackPoint(s0, latLo, h, p);
  const a = w.vertex(p.x, p.y, p.z, n0x, n0y, n0z, col);
  trackPoint(s0, latHi, h, p);
  const b = w.vertex(p.x, p.y, p.z, n0x, n0y, n0z, col);
  getTrackPose(s1, pose);
  const n1x = pose.nx;
  const n1y = pose.ny;
  const n1z = pose.nz;
  trackPoint(s1, latLo, h, p);
  const c = w.vertex(p.x, p.y, p.z, n1x, n1y, n1z, col);
  trackPoint(s1, latHi, h, p);
  const d = w.vertex(p.x, p.y, p.z, n1x, n1y, n1z, col);
  w.gridQuad(a, b, c, d, false);
}

function pushBoxFace(
  w: GeoWriter,
  corners: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  i3: number,
  nx: number,
  ny: number,
  nz: number,
  col: THREE.Color,
): void {
  const a = w.vertex(corners[i0 * 3], corners[i0 * 3 + 1], corners[i0 * 3 + 2], nx, ny, nz, col);
  const b = w.vertex(corners[i1 * 3], corners[i1 * 3 + 1], corners[i1 * 3 + 2], nx, ny, nz, col);
  const c = w.vertex(corners[i2 * 3], corners[i2 * 3 + 1], corners[i2 * 3 + 2], nx, ny, nz, col);
  const d = w.vertex(corners[i3 * 3], corners[i3 * 3 + 1], corners[i3 * 3 + 2], nx, ny, nz, col);
  w.tri(a, b, c);
  w.tri(a, c, d);
}

/**
 * Vertical box (gravity-aligned, yawed to the path): 5 faces, bottom skipped.
 * Corner bits: 4=+right, 2=+forward, 1=top. 20 vertices / 30 indices.
 */
function addBox(
  w: GeoWriter,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  rz: number,
  fx: number,
  fz: number,
  halfX: number,
  halfZ: number,
  yBottom: number,
  yTop: number,
  col: THREE.Color,
): void {
  const c = new Float32Array(24);
  for (let k = 0; k < 8; k++) {
    const sx = k & 4 ? 1 : -1;
    const sz = k & 2 ? 1 : -1;
    c[k * 3] = cx + rx * sx * halfX + fx * sz * halfZ;
    c[k * 3 + 1] = k & 1 ? yTop : yBottom;
    c[k * 3 + 2] = cz + rz * sx * halfX + fz * sz * halfZ;
  }
  pushBoxFace(w, c, 4, 6, 7, 5, rx, 0, rz, col); // +right
  pushBoxFace(w, c, 2, 0, 1, 3, -rx, 0, -rz, col); // -right
  pushBoxFace(w, c, 6, 2, 3, 7, fx, 0, fz, col); // +forward
  pushBoxFace(w, c, 0, 4, 5, 1, -fx, 0, -fz, col); // -forward (faces the player)
  pushBoxFace(w, c, 1, 5, 7, 3, 0, 1, 0, col); // +top
}

// ---------------------------------------------------------------------------
// Procedural stone-tile texture (neutral so material.color tints it).
// ---------------------------------------------------------------------------

function rgb(r: number, g: number, b: number): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return `rgb(${cr},${cg},${cb})`;
}

function paintStoneTexture(ctx: CanvasRenderingContext2D): void {
  const SIZE = 512;
  const CELL = 128; // 4 x 4 slabs per texture
  const SEAM = 6; // wrapped seam = 3 px + 3 px
  const rng = new Rng(0x5a17c0de);
  const baseR = 216;
  const baseG = 208;
  const baseB = 192; // #d8d0c0 neutral warm stone

  // Mortar seams.
  ctx.fillStyle = '#6f675a';
  ctx.fillRect(0, 0, SIZE, SIZE);

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const x0 = col * CELL + SEAM / 2;
      const y0 = row * CELL + SEAM / 2;
      const w = CELL - SEAM;
      const v = 0.88 + rng.next() * 0.24; // ±12% flat brightness per slab
      const r = baseR * v;
      const g = baseG * v;
      const b = baseB * v;
      ctx.fillStyle = rgb(r, g, b);
      ctx.fillRect(x0, y0, w, w);

      // Flat 2 px bevel: lit top/left, shaded bottom/right (no gradients).
      ctx.fillStyle = rgb(r * 1.05, g * 1.05, b * 1.05);
      ctx.fillRect(x0, y0, w, 2);
      ctx.fillRect(x0, y0, 2, w);
      ctx.fillStyle = rgb(r * 0.9, g * 0.9, b * 0.9);
      ctx.fillRect(x0, y0 + w - 2, w, 2);
      ctx.fillRect(x0 + w - 2, y0, 2, w);

      // Subtle chisel dots / chips.
      const dots = 8 + Math.floor(rng.next() * 6);
      for (let d = 0; d < dots; d++) {
        const dx = x0 + 7 + rng.next() * (w - 18);
        const dy = y0 + 7 + rng.next() * (w - 18);
        const dw = 2 + Math.floor(rng.next() * 4);
        const dh = 2 + Math.floor(rng.next() * 3);
        const f = rng.next() < 0.55 ? 0.84 : 1.07;
        ctx.fillStyle = rgb(r * f, g * f, b * f);
        ctx.fillRect(dx, dy, dw, dh);
      }

      // Occasional chipped corner (flat notch).
      if (rng.next() < 0.45) {
        const chipX = rng.next() < 0.5 ? x0 + 2 : x0 + w - 16;
        const chipY = rng.next() < 0.5 ? y0 + 2 : y0 + w - 16;
        ctx.fillStyle = rgb(r * 0.72, g * 0.72, b * 0.72);
        ctx.fillRect(chipX, chipY, 14, 14);
        ctx.fillStyle = rgb(r * 0.92, g * 0.92, b * 0.92);
        ctx.fillRect(chipX + 3, chipY + 3, 8, 8);
      }
    }
  }

  // A few dark cracks, clamped inside single slabs so the vertical tile repeat stays clean.
  ctx.strokeStyle = '#4a443c';
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  for (let k = 0; k < 7; k++) {
    const col = Math.floor(rng.next() * 4);
    const row = Math.floor(rng.next() * 4);
    const minX = col * CELL + 14;
    const maxX = (col + 1) * CELL - 14;
    const minY = row * CELL + 10;
    const maxY = (row + 1) * CELL - 10;
    let cx = col * CELL + 22 + rng.next() * (CELL - 44);
    let cy = row * CELL + 14 + rng.next() * 16;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    const steps = 3 + Math.floor(rng.next() * 2);
    for (let j = 0; j < steps; j++) {
      cx = Math.max(minX, Math.min(maxX, cx + (rng.next() - 0.35) * 22));
      cy = Math.max(minY, Math.min(maxY, cy + 14 + rng.next() * 14));
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Carved border motif bands near the road edges (u < 0.06 / u > 0.94).
  // Period 32 px so the dentil motif tiles with the vertical repeat.
  const BAND = 30;
  for (const mirror of [false, true]) {
    const bx = mirror ? SIZE - BAND : 0;
    const lx = (xl: number, wl: number): number => (mirror ? bx + (BAND - xl - wl) : bx + xl);
    ctx.fillStyle = '#b3aa98';
    ctx.fillRect(bx, 0, BAND, SIZE);
    for (let k = 0; k < SIZE / 32; k++) {
      const y = k * 32;
      ctx.fillStyle = '#968d7b';
      ctx.fillRect(lx(4, 18), y + 7, 18, 18);
      ctx.fillStyle = '#d8d1c2';
      ctx.fillRect(lx(9, 8), y + 12, 8, 8);
      ctx.fillStyle = '#8a8170';
      ctx.fillRect(lx(11, 4), y + 14, 4, 4);
    }
    // Carved groove and lit inner edge where the band meets the slab field.
    ctx.fillStyle = '#6c6457';
    ctx.fillRect(lx(24, 4), 0, 4, SIZE);
    ctx.fillStyle = '#e0dacd';
    ctx.fillRect(lx(28, 1), 0, 1, SIZE);
    ctx.fillStyle = '#5f584c';
    ctx.fillRect(lx(29, 1), 0, 1, SIZE);
  }
}

function createStoneTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    paintStoneTexture(ctx);
    const tex = new THREE.CanvasTexture(canvas);
    tex.name = 'temple-stone-tiles';
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Chunk factory.
// ---------------------------------------------------------------------------

export function createTempleTrack(theme: Theme, quality: QualityTier): TempleTrack {
  const segs = quality === 'low' ? SEGS_LOW : SEGS_HIGH;
  const rows = segs + 1;
  const withMoss = quality !== 'low';
  const posts = POSTS_PER_CHUNK * 2;
  const maxMossQuads = withMoss ? MOSS_MAX_PER_SIDE * 2 : 0;

  // Preallocated writers sized for the worst case.
  const roadW = new GeoWriter(rows * 6, segs * 18, true);
  const stoneW = new GeoWriter(
    16 * rows + posts * 20 + maxMossQuads * 4,
    48 * segs + posts * 30 + maxMossQuads * 6,
    false,
  );
  const goldW = new GeoWriter(4 * rows + posts * 20, 12 * segs + posts * 30, false);

  const roadB = makeMeshBuffers(roadW, true);
  const stoneB = makeMeshBuffers(stoneW, false);
  const goldB = makeMeshBuffers(goldW, false);

  // Materials. Vertex colours carry the palette (exact linear theme mixes, all <= 1).
  const texture = createStoneTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: texture,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });
  roadMat.name = 'temple-road-mat';
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
  });
  stoneMat.name = 'temple-stone-mat';
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.27,
  });
  goldMat.name = 'temple-gold-mat';

  const roadMesh = new THREE.Mesh(roadB.geometry, roadMat);
  roadMesh.name = 'temple-road';
  const stoneMesh = new THREE.Mesh(stoneB.geometry, stoneMat);
  stoneMesh.name = 'temple-stone';
  const goldMesh = new THREE.Mesh(goldB.geometry, goldMat);
  goldMesh.name = 'temple-gold';

  const group = new THREE.Group();
  group.name = 'temple-track';
  group.add(roadMesh, stoneMesh, goldMesh);

  // Scratch state reused across rebuilds.
  const pose = makePose();
  const pTmp = new THREE.Vector3();
  const tmpColor = new THREE.Color();

  const roadBase = new THREE.Color();
  const curbBase = new THREE.Color();
  const curbInner = new THREE.Color();
  const curbTop = new THREE.Color();
  const curbSlope = new THREE.Color();
  const wallColor = new THREE.Color();
  const postColor = new THREE.Color();
  const goldInlay = new THREE.Color();
  const capColor = new THREE.Color();
  const inlayTarget = new THREE.Color();
  const inlayFactor = new THREE.Color();
  const mossBase = new THREE.Color();
  const mossColor = new THREE.Color();

  function rebuild(startS: number, nextTheme: Theme): void {
    const s0 = Number.isFinite(startS) ? startS : 0;
    const sStart = s0 - OVERLAP;
    const ds = (LEN + 2 * OVERLAP) / segs;

    // ---- palette from theme (earthy, flat, non-emissive) ----
    roadBase.set(nextTheme.trackBase);
    brighten(roadBase, 1.2); // stone texture is ~0.6 linear, so lift the tint to read
    roadMat.color.copy(roadBase);

    curbBase.set(nextTheme.building).lerp(tmpColor.set(nextTheme.trackBase), 0.45);
    curbInner.copy(curbBase);
    brighten(curbInner, 0.88);
    curbTop.copy(curbBase);
    brighten(curbTop, 1.06);
    curbSlope.copy(curbBase);
    brighten(curbSlope, 0.78);

    wallColor.set(nextTheme.building).lerp(BLACK, 0.25);
    postColor.set(nextTheme.building).lerp(tmpColor.set(nextTheme.trackBase), 0.22);
    goldInlay.set(nextTheme.trackEdge);
    capColor.set(nextTheme.accent);

    // Lane inlay: darker warm stone = mix(trackBase, building), expressed as a vertex
    // colour factor relative to the lifted road tint (the shared map multiplies both).
    inlayTarget.set(nextTheme.trackBase).lerp(tmpColor.set(nextTheme.building), 0.62);
    inlayFactor.setRGB(
      ratio(inlayTarget.r, roadBase.r),
      ratio(inlayTarget.g, roadBase.g),
      ratio(inlayTarget.b, roadBase.b),
    );

    mossBase.set(nextTheme.secondary).lerp(tmpColor.set(nextTheme.trackBase), 0.12);

    // ---- road: ribbon + two 12 cm lane inlays ----
    roadW.reset();
    addRoadStrip(roadW, sStart, ds, segs, -W, W, 0, WHITE, pose, pTmp);
    addRoadStrip(roadW, sStart, ds, segs, -INLAY_LAT - INLAY_HALF, -INLAY_LAT + INLAY_HALF, INLAY_H, inlayFactor, pose, pTmp);
    addRoadStrip(roadW, sStart, ds, segs, INLAY_LAT - INLAY_HALF, INLAY_LAT + INLAY_HALF, INLAY_H, inlayFactor, pose, pTmp);

    // ---- stone: curbs + retaining wall ----
    stoneW.reset();
    goldW.reset();
    for (const side of [-1, 1] as const) {
      const flip = side < 0;
      addSweepFace(stoneW, sStart, ds, segs, side * W, 0, side * W, CURB_H, curbInner, flip, pose, pTmp);
      addSweepFace(stoneW, sStart, ds, segs, side * W, CURB_H, side * (W + CURB_W), CURB_H, curbTop, flip, pose, pTmp);
      addSweepFace(stoneW, sStart, ds, segs, side * (W + CURB_W), CURB_H, side * (W + EDGE_OUT), 0, curbSlope, flip, pose, pTmp);
      addSweepFace(stoneW, sStart, ds, segs, side * (W + EDGE_OUT), 0, side * (W + WALL_BOTTOM_LAT), WALL_BOTTOM, wallColor, flip, pose, pTmp);
    }

    // ---- gold: curb-top inlay strips (0.315 high, 15 mm above the curb top) ----
    for (const side of [-1, 1] as const) {
      const flip = side < 0;
      addSweepFace(goldW, sStart, ds, segs, side * (W + GOLD_IN), GOLD_H, side * (W + GOLD_OUT), GOLD_H, goldInlay, flip, pose, pTmp);
    }

    // ---- posts (dark stone) + caps (gold), 6 per side every 8 m ----
    for (let k = 0; k < POSTS_PER_CHUNK; k++) {
      const s = s0 + POST_START + k * POST_STEP;
      getTrackPose(s, pose);
      const fl = Math.hypot(pose.tx, pose.tz) || 1;
      const fx = pose.tx / fl;
      const fz = pose.tz / fl;
      const rx = -fz;
      const rz = fx;
      for (const side of [-1, 1] as const) {
        trackPoint(s, side * (W + EDGE_OUT), 0, pTmp);
        const cx = pTmp.x;
        const cy = pTmp.y;
        const cz = pTmp.z;
        addBox(stoneW, cx, cy, cz, rx, rz, fx, fz, POST_SIZE * 0.5, POST_SIZE * 0.5, cy + POST_BOTTOM, cy + POST_TOP, postColor);
        addBox(goldW, cx, cy, cz, rx, rz, fx, fz, CAP_SIZE * 0.5, CAP_SIZE * 0.5, cy + POST_TOP, cy + POST_TOP + CAP_H, capColor);
      }
    }

    // ---- moss patches hugging the road edges (skipped on low quality) ----
    if (withMoss) {
      const chunkIndex = Math.round(s0 / LEN);
      const mrng = new Rng(hash2(chunkIndex, 0x3055));
      const baseCount = quality === 'high' ? 3 : 2;
      for (const side of [-1, 1] as const) {
        const count = baseCount + (mrng.next() < 0.5 ? 1 : 0);
        const slotLen = LEN / count;
        for (let k = 0; k < count; k++) {
          const slotStart = s0 + k * slotLen;
          const p0 = slotStart + 1.2 + mrng.next() * (slotLen - 6.5);
          const maxLen = slotStart + slotLen - 0.8 - p0;
          const p1 = p0 + Math.max(1.0, Math.min(1.8 + mrng.next() * 2.4, maxLen));
          const width = 0.35 + mrng.next() * 0.55;
          const outer = 0.15 + mrng.next() * 0.25;
          const innerLat = W - outer - width;
          const outerLat = W - outer;
          const latLo = side > 0 ? innerLat : -outerLat;
          const latHi = side > 0 ? outerLat : -innerLat;
          mossColor.copy(mossBase);
          brighten(mossColor, 0.86 + mrng.next() * 0.2);
          addFlatPatch(stoneW, p0, p1, latLo, latHi, MOSS_H, mossColor, pose, pTmp);
        }
      }
    }

    commitBuffers(roadB, roadW);
    commitBuffers(stoneB, stoneW);
    commitBuffers(goldB, goldW);
  }

  function update(_dt: number, _time: number): void {
    // Static geometry; dust and motion effects live elsewhere.
  }

  function dispose(): void {
    roadB.geometry.dispose();
    stoneB.geometry.dispose();
    goldB.geometry.dispose();
    roadMat.dispose();
    stoneMat.dispose();
    goldMat.dispose();
    texture?.dispose();
    group.clear();
  }

  // Initial placement; World calls rebuild(startS, theme) as chunks recycle.
  rebuild(0, theme);

  return { group, rebuild, update, dispose };
}
