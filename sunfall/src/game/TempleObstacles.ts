// SUNFALL // Temple Runner — procedural ancient-temple hazard visuals (pylon, barricade, wall).
// Origin sits at the base center on the track surface (y = 0), centered laterally.
// Shared geometries are cached per kind for the app lifetime; materials are per instance
// and released by dispose(). Draw calls: pylon 5, barricade 4, wall 5.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Theme } from '../core/types';

export interface ObstacleVisual {
  readonly object: THREE.Object3D;
  setTheme(theme: Theme): void;
  update(time: number): void;
  dispose(): void;
}

// Warning paint stays fixed across themes so hazards contrast with gold pickups.
const PAINT = {
  terracotta: new THREE.Color('#B8502E'),
  crimson: new THREE.Color('#9E3526'),
  ochre: new THREE.Color('#D99A3B'),
  gold: new THREE.Color('#E2B24A'),
  cream: new THREE.Color('#F2E6CC'),
};

// Warm anchors the theme stone/cloth/gold colors are pulled toward.
const ANCHOR = {
  sandstone: new THREE.Color('#8a6a4b'),
  sandstoneLight: new THREE.Color('#d8c3a0'),
  crimson: new THREE.Color('#9E3526'),
  gold: new THREE.Color('#E2B24A'),
};

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

interface Placement {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

function place(g: THREE.BufferGeometry, p: Placement = {}): THREE.BufferGeometry {
  // Spin around Y first so X/Z tilts point in world space.
  if (p.ry) g.rotateY(p.ry);
  if (p.rx) g.rotateX(p.rx);
  if (p.rz) g.rotateZ(p.rz);
  g.translate(p.x ?? 0, p.y ?? 0, p.z ?? 0);
  return g;
}

function boxG(w: number, h: number, d: number, p?: Placement): THREE.BufferGeometry {
  return place(new THREE.BoxGeometry(w, h, d), p);
}

function cylG(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  segments: number,
  p?: Placement,
): THREE.BufferGeometry {
  return place(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), p);
}

type V3 = readonly [number, number, number];

/** Tapering four-sided monolith: base at y = 0, top at y = h, non-indexed flat faces. */
function frustumG(bw: number, bd: number, tw: number, td: number, h: number, p?: Placement): THREE.BufferGeometry {
  const hbw = bw / 2;
  const hbd = bd / 2;
  const htw = tw / 2;
  const htd = td / 2;
  const b00: V3 = [-hbw, 0, hbd];
  const b10: V3 = [hbw, 0, hbd];
  const b11: V3 = [hbw, 0, -hbd];
  const b01: V3 = [-hbw, 0, -hbd];
  const t00: V3 = [-htw, h, htd];
  const t10: V3 = [htw, h, htd];
  const t11: V3 = [htw, h, -htd];
  const t01: V3 = [-htw, h, -htd];
  const pos: number[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  };
  quad(b00, b10, t10, t00);
  quad(b11, b01, t01, t11);
  quad(b10, b11, t11, t10);
  quad(b01, b00, t00, t01);
  quad(t00, t10, t11, t01);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return place(g, p);
}

const UP = new THREE.Vector3(0, 1, 0);

function slantedBar(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  w: number,
  d: number,
): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(w, len, d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  const mid = a.add(b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

/** Flat leaf blade rooted at `p`, pointing along yaw with the tip lifted by negative pitch. */
function leafG(len: number, width: number, yaw: number, pitch: number, p: Placement): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(width, 0.025, len);
  g.translate(0, 0, len / 2);
  g.rotateX(pitch);
  g.rotateY(yaw);
  g.translate(p.x ?? 0, p.y ?? 0, p.z ?? 0);
  return g;
}

function paint(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  let g = geo;
  if (g.index) {
    g = g.toNonIndexed();
    geo.dispose();
  }
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(flat);
  if (!merged) throw new Error('TempleObstacles: failed to merge geometries');
  for (const g of parts) g.dispose();
  for (const g of flat) {
    if (!parts.includes(g)) g.dispose();
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Materials & instance plumbing
// ---------------------------------------------------------------------------

function makeStoneMaterial(color: string, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, flatShading: true });
}

function makePaintMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  });
}

function namedMesh(geometry: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

function makeDisposer(root: THREE.Object3D, materials: THREE.Material[]): () => void {
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    root.clear();
    for (const material of materials) material.dispose();
  };
}

function applyStone(theme: Theme, target: THREE.Color): void {
  target.set(theme.building).lerp(ANCHOR.sandstone, 0.28);
}

function applyStoneLight(theme: Theme, target: THREE.Color): void {
  target.set(theme.trackBase).lerp(ANCHOR.sandstoneLight, 0.32);
}

function applyCloth(theme: Theme, target: THREE.Color): void {
  target.set(theme.primary).lerp(ANCHOR.crimson, 0.4);
}

function applyGold(theme: Theme, target: THREE.Color): void {
  target.set(theme.accent).lerp(ANCHOR.gold, 0.35);
}

function applyLeaves(theme: Theme, target: THREE.Color): void {
  target.set(theme.secondary);
}

// ---------------------------------------------------------------------------
// Pylon — carved guardian stone idol (1.7w x 1.6d x 3.4h)
// ---------------------------------------------------------------------------

interface PylonGeometries {
  stone: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  gold: THREE.BufferGeometry;
  cloth: THREE.BufferGeometry;
}

let pylonGeometries: PylonGeometries | null = null;

function buildPylonGeometries(): PylonGeometries {
  const stone: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const paintParts: THREE.BufferGeometry[] = [];
  const gold: THREE.BufferGeometry[] = [];
  const cloth: THREE.BufferGeometry[] = [];

  // Stepped plinth (0.58 tall).
  stone.push(boxG(1.7, 0.24, 1.6, { y: 0.12 }));
  stone.push(boxG(1.44, 0.2, 1.34, { y: 0.34 }));
  trim.push(boxG(1.24, 0.14, 1.14, { y: 0.51 }));

  // Painted terracotta warning band with ochre diamonds around the second step.
  for (const s of [1, -1]) {
    paintParts.push(paint(boxG(1.36, 0.13, 0.03, { y: 0.34, z: s * 0.68 }), PAINT.terracotta));
    paintParts.push(paint(boxG(0.03, 0.13, 1.26, { x: s * 0.73, y: 0.34 }), PAINT.terracotta));
    for (const dx of [-0.45, 0, 0.45]) {
      paintParts.push(paint(boxG(0.085, 0.085, 0.03, { x: dx, y: 0.34, z: s * 0.7, rz: Math.PI / 4 }), PAINT.ochre));
    }
    for (const dz of [-0.42, 0, 0.42]) {
      paintParts.push(paint(boxG(0.03, 0.085, 0.085, { x: s * 0.75, y: 0.34, z: dz, rx: Math.PI / 4 }), PAINT.ochre));
    }
  }

  // Tapering dark sandstone monolith (y 0.58 -> 2.86).
  const BASE_Y = 0.58;
  const TOP_Y = 2.86;
  const H = TOP_Y - BASE_Y;
  const zAt = (y: number) => 0.46 - (0.15 * (y - BASE_Y)) / H;
  stone.push(frustumG(1.04, 0.92, 0.72, 0.58, H, { y: BASE_Y }));

  // Carved stern face + cracks on both long sides so it reads from every approach.
  for (const s of [1, -1]) {
    const faceY = (y: number, lift: number) => s * (zAt(y) + lift);

    // Brow slab.
    trim.push(boxG(0.74, 0.14, 0.13, { y: 2.5, z: faceY(2.5, 0.045) }));
    // Deep eye sockets with cream eyes and terracotta pupils.
    for (const ex of [-0.19, 0.19]) {
      paintParts.push(paint(boxG(0.22, 0.13, 0.05, { x: ex, y: 2.345, z: faceY(2.345, 0) }), PAINT.crimson));
      paintParts.push(paint(boxG(0.155, 0.08, 0.04, { x: ex, y: 2.345, z: faceY(2.345, 0.03) }), PAINT.cream));
      paintParts.push(paint(boxG(0.06, 0.08, 0.04, { x: ex * 0.88, y: 2.345, z: faceY(2.345, 0.05) }), PAINT.terracotta));
    }
    // Block nose with flared base, plus cheek slabs.
    trim.push(boxG(0.15, 0.36, 0.14, { y: 2.12, z: faceY(2.12, 0.045) }));
    trim.push(boxG(0.23, 0.1, 0.13, { y: 1.95, z: faceY(1.95, 0.04) }));
    for (const sx of [-1, 1]) {
      trim.push(boxG(0.15, 0.22, 0.09, { x: sx * 0.3, y: 2.06, z: faceY(2.06, 0.025) }));
    }
    // Gritted mouth + jaw block.
    paintParts.push(paint(boxG(0.42, 0.075, 0.04, { y: 1.72, z: faceY(1.72, 0.02) }), PAINT.crimson));
    for (const tx of [-0.115, 0, 0.115]) {
      paintParts.push(paint(boxG(0.065, 0.055, 0.03, { x: tx, y: 1.72, z: faceY(1.72, 0.042) }), PAINT.cream));
    }
    trim.push(boxG(0.5, 0.13, 0.11, { y: 1.6, z: faceY(1.6, 0.035) }));

    // Fine cracks.
    const crack = (x0: number, y0: number, x1: number, y1: number, w: number) => {
      paintParts.push(paint(slantedBar(x0, y0, faceY(y0, 0.008), x1, y1, faceY(y1, 0.008), w, 0.02), PAINT.crimson));
    };
    crack(-0.43, 0.82, -0.33, 1.28, 0.035);
    crack(-0.33, 1.28, -0.38, 1.44, 0.028);
    crack(0.42, 0.8, 0.36, 0.98, 0.03);
    crack(0.2, 2.62, 0.28, 2.78, 0.03);

    // Hanging terracotta sash with two gold stripes.
    const sashY = 1.12;
    const sashH = 0.8;
    const sashZ = zAt(sashY) + 0.04;
    const slabSlope = Math.atan((zAt(0.72) - zAt(1.52)) / sashH);
    cloth.push(boxG(0.46, sashH, 0.05, { y: sashY, z: s * sashZ, rx: -s * slabSlope }));
    cloth.push(boxG(0.28, 0.2, 0.05, { y: 0.69, z: s * (zAt(0.69) + 0.04), rx: -s * slabSlope }));
    for (const sy of [0.96, 1.3]) {
      const zc = sashZ + (sashY - sy) * Math.tan(slabSlope);
      gold.push(boxG(0.47, 0.08, 0.02, { y: sy, z: s * (zc + 0.035), rx: -s * slabSlope }));
    }
  }

  // Gold side flaps + stepped headdress cap (top at y = 3.40).
  for (const sx of [-1, 1]) {
    gold.push(boxG(0.11, 0.52, 0.34, { x: sx * 0.42, y: 2.64 }));
  }
  gold.push(boxG(0.9, 0.12, 0.76, { y: 2.92 }));
  gold.push(boxG(0.76, 0.12, 0.62, { y: 3.04 }));
  gold.push(cylG(0, 0.42, 0.3, 4, { y: 3.25, ry: Math.PI / 4 }));
  for (const s of [1, -1]) {
    gold.push(boxG(0.1, 0.1, 0.03, { y: 2.92, z: s * 0.385, rz: Math.PI / 4 }));
  }

  return {
    stone: merge(stone),
    trim: merge(trim),
    paint: merge(paintParts),
    gold: merge(gold),
    cloth: merge(cloth),
  };
}

function getPylonGeometries(): PylonGeometries {
  if (!pylonGeometries) pylonGeometries = buildPylonGeometries();
  return pylonGeometries;
}

export function createPylonVisual(): ObstacleVisual {
  const geo = getPylonGeometries();
  const stoneMat = makeStoneMaterial('#7d6248', 0.92);
  const trimMat = makeStoneMaterial('#c2ab86', 0.92);
  const paintMat = makePaintMaterial();
  const goldMat = makeStoneMaterial('#E2B24A', 0.85);
  const clothMat = makeStoneMaterial('#B8502E', 0.95);

  const root = new THREE.Group();
  root.name = 'temple-obstacle-pylon';
  root.add(
    namedMesh(geo.stone, stoneMat, 'pylon-stone'),
    namedMesh(geo.trim, trimMat, 'pylon-trim'),
    namedMesh(geo.paint, paintMat, 'pylon-paint'),
    namedMesh(geo.gold, goldMat, 'pylon-gold'),
    namedMesh(geo.cloth, clothMat, 'pylon-cloth'),
  );

  return {
    object: root,
    setTheme(theme) {
      applyStone(theme, stoneMat.color);
      applyStoneLight(theme, trimMat.color);
      applyGold(theme, goldMat.color);
      applyCloth(theme, clothMat.color);
    },
    update(_time) {},
    dispose: makeDisposer(root, [stoneMat, trimMat, paintMat, goldMat, clothMat]),
  };
}

// ---------------------------------------------------------------------------
// Barricade — low jumpable striped barrier (3.0w x 1.1d x 0.75h)
// ---------------------------------------------------------------------------

interface BarricadeGeometries {
  stone: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

let barricadeGeometries: BarricadeGeometries | null = null;

function buildBarricadeGeometries(): BarricadeGeometries {
  const stone: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const paintParts: THREE.BufferGeometry[] = [];
  const leaves: THREE.BufferGeometry[] = [];

  // Two square stone end blocks with painted bands and gold finials (top at y = 0.75).
  for (const sx of [-1, 1]) {
    const cx = sx * 1.17;
    stone.push(boxG(0.66, 0.08, 1.1, { x: cx, y: 0.04 }));
    stone.push(boxG(0.58, 0.54, 0.94, { x: cx, y: 0.35 }));
    trim.push(boxG(0.62, 0.08, 1.0, { x: cx, y: 0.66 }));
    paintParts.push(paint(boxG(0.18, 0.05, 0.18, { x: cx, y: 0.725 }), PAINT.gold));

    for (const s of [1, -1]) {
      paintParts.push(paint(boxG(0.58, 0.2, 0.03, { x: cx, y: 0.35, z: s * 0.48 }), PAINT.terracotta));
      for (const dx of [-0.17, 0, 0.17]) {
        paintParts.push(paint(boxG(0.09, 0.09, 0.03, { x: cx + dx, y: 0.35, z: s * 0.495, rz: Math.PI / 4 }), PAINT.ochre));
      }
    }
    paintParts.push(paint(boxG(0.03, 0.2, 0.94, { x: sx * 1.468, y: 0.35 }), PAINT.terracotta));
    for (const dz of [-0.25, 0.25]) {
      paintParts.push(paint(boxG(0.03, 0.09, 0.09, { x: sx * 1.483, y: 0.35, z: dz, rx: Math.PI / 4 }), PAINT.ochre));
    }

    // Small vine tufts spilling from the foot of each block.
    for (const s of [1, -1]) {
      const bx = cx - sx * 0.05;
      const bz = s * 0.38;
      leaves.push(leafG(0.26, 0.085, s * 0.35, -0.62, { x: bx, y: 0.09, z: bz }));
      leaves.push(leafG(0.2, 0.075, s * 0.75, -0.5, { x: bx + sx * 0.06, y: 0.09, z: bz }));
      leaves.push(leafG(0.3, 0.09, s * 0.05, -0.7, { x: bx + sx * 0.16, y: 0.1, z: bz }));
    }
  }

  // Fallen stone beam across (top at y = 0.73) with alternating painted hazard bands (top at y = 0.75).
  stone.push(cylG(0.132, 0.132, 2.36, 6, { y: 0.6, rz: Math.PI / 2, ry: Math.PI / 6 }));
  const bandX = [-0.8, -0.52, 0.52, 0.8];
  bandX.forEach((x, i) => {
    const color = i % 2 === 0 ? PAINT.terracotta : PAINT.ochre;
    paintParts.push(paint(cylG(0.15, 0.15, 0.24, 6, { x, y: 0.6, rz: Math.PI / 2, ry: Math.PI / 6 }), color));
  });

  // Terracotta plaque front/back with a bold cream upward arrow ("jump").
  for (const s of [1, -1]) {
    paintParts.push(paint(boxG(0.54, 0.3, 0.07, { y: 0.6, z: s * 0.15 }), PAINT.terracotta));
    for (const sx of [-1, 1]) {
      paintParts.push(paint(boxG(0.19, 0.06, 0.03, { x: sx * 0.065, y: 0.65, z: s * 0.2, rz: -sx * 0.72 }), PAINT.cream));
    }
    paintParts.push(paint(boxG(0.065, 0.15, 0.03, { y: 0.532, z: s * 0.2 }), PAINT.cream));
  }

  return {
    stone: merge(stone),
    trim: merge(trim),
    paint: merge(paintParts),
    leaves: merge(leaves),
  };
}

function getBarricadeGeometries(): BarricadeGeometries {
  if (!barricadeGeometries) barricadeGeometries = buildBarricadeGeometries();
  return barricadeGeometries;
}

export function createBarricadeVisual(): ObstacleVisual {
  const geo = getBarricadeGeometries();
  const stoneMat = makeStoneMaterial('#7d6248', 0.92);
  const trimMat = makeStoneMaterial('#c2ab86', 0.92);
  const paintMat = makePaintMaterial();
  const leavesMat = makeStoneMaterial('#4e7a3a', 0.9);

  const root = new THREE.Group();
  root.name = 'temple-obstacle-barricade';
  root.add(
    namedMesh(geo.stone, stoneMat, 'barricade-stone'),
    namedMesh(geo.trim, trimMat, 'barricade-trim'),
    namedMesh(geo.paint, paintMat, 'barricade-paint'),
    namedMesh(geo.leaves, leavesMat, 'barricade-leaves'),
  );

  return {
    object: root,
    setTheme(theme) {
      applyStone(theme, stoneMat.color);
      applyStoneLight(theme, trimMat.color);
      applyLeaves(theme, leavesMat.color);
    },
    update(_time) {},
    dispose: makeDisposer(root, [stoneMat, trimMat, paintMat, leavesMat]),
  };
}

// ---------------------------------------------------------------------------
// Wall — ruined temple wall / idol slab (3.1w x 1.8d x 3.6h)
// ---------------------------------------------------------------------------

interface WallGeometries {
  stone: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  gold: THREE.BufferGeometry;
  cloth: THREE.BufferGeometry;
}

let wallGeometries: WallGeometries | null = null;

function buildWallGeometries(): WallGeometries {
  const stone: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const paintParts: THREE.BufferGeometry[] = [];
  const gold: THREE.BufferGeometry[] = [];
  const cloth: THREE.BufferGeometry[] = [];

  // Dark stone side columns with plinths, gold collars and capitals.
  for (const sx of [-1, 1]) {
    const cx = sx * 1.15;
    stone.push(boxG(0.8, 0.34, 1.8, { x: cx, y: 0.17 }));
    trim.push(boxG(0.72, 0.12, 1.64, { x: cx, y: 0.4 }));
    stone.push(boxG(0.6, 2.34, 1.4, { x: cx, y: 1.63 }));
    gold.push(boxG(0.66, 0.1, 1.46, { x: cx, y: 2.8 }));
    trim.push(boxG(0.8, 0.24, 1.64, { x: sx * 1.13, y: 2.97 }));
    stone.push(boxG(0.86, 0.16, 1.76, { x: sx * 1.12, y: 3.17 }));

    // Painted band on the outer shaft face.
    paintParts.push(paint(boxG(0.04, 0.2, 1.4, { x: sx * 1.46, y: 0.72 }), PAINT.terracotta));
    for (const dz of [-0.38, 0, 0.38]) {
      paintParts.push(paint(boxG(0.035, 0.09, 0.09, { x: sx * 1.492, y: 0.72, z: dz, rx: Math.PI / 4 }), PAINT.ochre));
    }
  }
  // Front/back painted band on the right column (the left carries the banner).
  for (const s of [1, -1]) {
    paintParts.push(paint(boxG(0.6, 0.2, 0.04, { x: 1.15, y: 0.72, z: s * 0.715 }), PAINT.terracotta));
    for (const dx of [-0.16, 0, 0.16]) {
      paintParts.push(paint(boxG(0.09, 0.09, 0.035, { x: 1.15 + dx, y: 0.72, z: s * 0.74, rz: Math.PI / 4 }), PAINT.ochre));
    }
  }
  // Broken stump on the right column.
  stone.push(boxG(0.52, 0.2, 1.1, { x: 1.18, y: 3.34, rz: 0.08 }));

  // Base skirt + recessed infill slab (face at z = ±0.45, y 0.30 -> 3.00).
  stone.push(boxG(2.3, 0.3, 1.1, { y: 0.15 }));
  stone.push(boxG(2.26, 2.7, 0.9, { y: 1.65 }));

  // Gold vertical trim strips framing the carved panel.
  for (const s of [1, -1]) {
    for (const sx of [-1, 1]) {
      gold.push(boxG(0.055, 2.66, 0.03, { x: sx * 0.76, y: 1.65, z: s * 0.465 }));
    }
  }

  const SLAB_Z = 0.45;
  for (const s of [1, -1]) {
    const zf = (lift: number) => s * (SLAB_Z + lift);

    // Top + bottom carved glyph bands.
    const bands: ReadonlyArray<readonly [number, number]> = [
      [2.87, 0.16],
      [0.8, 0.18],
    ];
    for (const [by, bh] of bands) {
      paintParts.push(paint(boxG(1.42, bh, 0.04, { y: by, z: zf(0.015) }), PAINT.crimson));
      for (let i = -3; i <= 3; i++) {
        const color = i % 2 === 0 ? PAINT.cream : PAINT.ochre;
        paintParts.push(paint(boxG(0.11, bh - 0.06, 0.04, { x: i * 0.19, y: by, z: zf(0.035) }), color));
      }
    }

    // Gold forehead diamond.
    gold.push(boxG(0.18, 0.18, 0.04, { y: 2.64, z: zf(0.02), rz: Math.PI / 4 }));

    // Brow bar with ochre end caps.
    paintParts.push(paint(boxG(1.42, 0.16, 0.04, { y: 2.43, z: zf(0.015) }), PAINT.terracotta));
    for (const sx of [-1, 1]) {
      paintParts.push(paint(boxG(0.1, 0.1, 0.04, { x: sx * 0.6, y: 2.43, z: zf(0.035), rz: Math.PI / 4 }), PAINT.ochre));
    }

    // Wide stern eyes: crimson surround, cream, terracotta iris, crimson pupil.
    for (const ex of [-0.38, 0.38]) {
      paintParts.push(paint(boxG(0.48, 0.26, 0.04, { x: ex, y: 2.14, z: zf(0.01) }), PAINT.crimson));
      paintParts.push(paint(boxG(0.38, 0.16, 0.04, { x: ex, y: 2.14, z: zf(0.03) }), PAINT.cream));
      paintParts.push(paint(boxG(0.16, 0.16, 0.04, { x: ex * 0.92, y: 2.14, z: zf(0.05) }), PAINT.terracotta));
      paintParts.push(paint(boxG(0.07, 0.16, 0.04, { x: ex * 0.86, y: 2.14, z: zf(0.07) }), PAINT.crimson));
    }

    // Protruding stone nose.
    trim.push(boxG(0.22, 0.5, 0.14, { y: 1.9, z: zf(0.05) }));

    // Mouth with cream teeth, terracotta lip bar.
    paintParts.push(paint(boxG(0.88, 0.2, 0.04, { y: 1.47, z: zf(0.01) }), PAINT.crimson));
    for (let i = -2; i <= 2; i++) {
      paintParts.push(paint(boxG(0.11, 0.085, 0.04, { x: i * 0.155, y: 1.52, z: zf(0.03) }), PAINT.cream));
    }
    paintParts.push(paint(boxG(0.98, 0.08, 0.04, { y: 1.31, z: zf(0.015) }), PAINT.terracotta));

    // Terracotta collar stripe with ochre diamonds.
    paintParts.push(paint(boxG(1.42, 0.12, 0.04, { y: 1.1, z: zf(0.015) }), PAINT.terracotta));
    for (let i = -3; i <= 3; i++) {
      paintParts.push(paint(boxG(0.08, 0.08, 0.04, { x: i * 0.19, y: 1.1, z: zf(0.035), rz: Math.PI / 4 }), PAINT.ochre));
    }

    // Terracotta banner strip on the left column with gold rod, stripes and cream emblem.
    cloth.push(boxG(0.36, 1.92, 0.05, { x: -1.15, y: 1.76, z: s * 0.727 }));
    cloth.push(boxG(0.2, 0.28, 0.05, { x: -1.15, y: 0.68, z: s * 0.727 }));
    gold.push(boxG(0.46, 0.08, 0.12, { x: -1.15, y: 2.76, z: s * 0.735 }));
    gold.push(boxG(0.34, 0.06, 0.02, { x: -1.15, y: 2.35, z: s * 0.762 }));
    gold.push(boxG(0.34, 0.06, 0.02, { x: -1.15, y: 1.2, z: s * 0.762 }));
    paintParts.push(paint(boxG(0.15, 0.15, 0.025, { x: -1.15, y: 2.0, z: s * 0.7645, rz: Math.PI / 4 }), PAINT.cream));
  }

  // Broken jagged top silhouette (peak at ~3.59).
  stone.push(boxG(0.54, 0.6, 0.84, { x: -0.78, y: 3.28, rz: 0.04 }));
  trim.push(boxG(0.46, 0.34, 0.84, { x: -0.27, y: 3.16, rz: -0.07 }));
  stone.push(boxG(0.52, 0.46, 0.84, { x: 0.25, y: 3.22, rz: 0.05 }));
  trim.push(boxG(0.42, 0.22, 0.84, { x: 0.72, y: 3.1, rz: -0.09 }));

  return {
    stone: merge(stone),
    trim: merge(trim),
    paint: merge(paintParts),
    gold: merge(gold),
    cloth: merge(cloth),
  };
}

function getWallGeometries(): WallGeometries {
  if (!wallGeometries) wallGeometries = buildWallGeometries();
  return wallGeometries;
}

export function createWallVisual(): ObstacleVisual {
  const geo = getWallGeometries();
  const stoneMat = makeStoneMaterial('#7d6248', 0.92);
  const trimMat = makeStoneMaterial('#c2ab86', 0.92);
  const paintMat = makePaintMaterial();
  const goldMat = makeStoneMaterial('#E2B24A', 0.85);
  const clothMat = makeStoneMaterial('#B8502E', 0.95);

  const root = new THREE.Group();
  root.name = 'temple-obstacle-wall';
  root.add(
    namedMesh(geo.stone, stoneMat, 'wall-stone'),
    namedMesh(geo.trim, trimMat, 'wall-trim'),
    namedMesh(geo.paint, paintMat, 'wall-paint'),
    namedMesh(geo.gold, goldMat, 'wall-gold'),
    namedMesh(geo.cloth, clothMat, 'wall-cloth'),
  );

  return {
    object: root,
    setTheme(theme) {
      applyStone(theme, stoneMat.color);
      applyStoneLight(theme, trimMat.color);
      applyGold(theme, goldMat.color);
      applyCloth(theme, clothMat.color);
    },
    update(_time) {},
    dispose: makeDisposer(root, [stoneMat, trimMat, paintMat, goldMat, clothMat]),
  };
}
