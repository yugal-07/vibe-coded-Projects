// SUNFALL // Temple Runner — ancient ruins and jungle flanking the stone causeway.
//
// One recycled chunk spans TRACK.chunkLength metres of track; instances are placed
// over [startS - 3, startS + 51] so neighbouring chunks overlap and seams stay
// hidden. Everything sits in world coordinates from trackPoint(), the layout is
// deterministic from (seed, startS), and a clear corridor of |lateral| >= 10.2 m
// is kept free of scenery (torch posts sit on the causeway edge at
// TRACK.halfWidth + 1.3 by design).
//
// Draw calls per chunk: 9 InstancedMeshes — towers, trim blocks (gold caps /
// bands / banners / capitals), columns & vines, guardian heads, broken arches,
// palm trunks, palm canopies, bushes, torch flames — sharing 5 flat-colour
// materials. No textures, no additive / HDR / glowing shells; only the torch
// flames use an unlit material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TRACK } from '../core/config';
import { getTrackPose, trackPoint } from '../core/path';
import { hash2, Rng } from '../core/rng';
import type { QualityTier, Theme } from '../core/types';

const CHUNK_LENGTH = TRACK.chunkLength;
const S_OVERLAP_BEFORE = 3;
const S_OVERLAP_AFTER = 3;
/** Placement span: 54 m covering [startS - 3, startS + 51]. */
const S_SPAN = CHUNK_LENGTH + S_OVERLAP_BEFORE + S_OVERLAP_AFTER;
/** No scenery inside this distance from the track centreline (m). */
const MIN_LATERAL = 10.2;
/** Placement guard: MIN_LATERAL plus slack for track curvature over an object's footprint. */
const CORRIDOR = MIN_LATERAL + 0.15;
/** Torch posts stand on the causeway edge (the one deliberate exception). */
const TORCH_LATERAL = TRACK.halfWidth + 1.3;

/** Instance capacities (max across quality tiers, with headroom). */
const CAP = {
  tower: 16,
  block: 160,
  column: 64,
  head: 6,
  arch: 6,
  trunk: 100,
  canopy: 100,
  bush: 48,
  flame: 8,
} as const;

interface QualityCounts {
  towersPerSide: number;
  archesPerSide: number;
  heads: number;
  columnSlotsPerSide: number;
  palms: number;
  bushes: number;
  torches: number;
}

const QUALITY_COUNTS: Record<QualityTier, QualityCounts> = {
  high: { towersPerSide: 4, archesPerSide: 2, heads: 4, columnSlotsPerSide: 4, palms: 30, bushes: 22, torches: 4 },
  medium: { towersPerSide: 3, archesPerSide: 1, heads: 3, columnSlotsPerSide: 3, palms: 20, bushes: 15, torches: 3 },
  low: { towersPerSide: 2, archesPerSide: 1, heads: 2, columnSlotsPerSide: 2, palms: 12, bushes: 8, torches: 2 },
};

interface Footprint {
  s: number;
  lat: number;
  halfS: number;
  halfX: number;
}

// ── Geometry builders (unit-ish parts, flat vertex-grey shading baked in) ────

/** Attach a flat grey vertex colour so one instance colour can tint a merged multi-part geometry. */
function withShade(geo: THREE.BufferGeometry, shade: number): THREE.BufferGeometry {
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  colors.fill(shade);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Box with base at `y`, centred at (x, z). */
function boxPart(w: number, h: number, d: number, x: number, y: number, z: number, shade: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y + h * 0.5, z);
  return withShade(g, shade);
}

/** Squashed low-poly icosahedron blob centred at (x, y, z). */
function blobPart(radius: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, shade: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, 0);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return withShade(g, shade);
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('RuinsScenery: geometry merge failed');
  return merged;
}

/** Stepped ziggurat: unit footprint, unit height, base at y = 0, 5 tiers. */
function buildTowerGeometry(): THREE.BufferGeometry {
  return mergeParts([
    boxPart(1.0, 0.1, 1.0, 0, 0, 0, 0.8),
    boxPart(0.84, 0.24, 0.84, 0, 0.1, 0, 0.88),
    boxPart(0.68, 0.24, 0.68, 0, 0.34, 0, 0.93),
    boxPart(0.52, 0.22, 0.52, 0, 0.58, 0, 0.98),
    boxPart(0.36, 0.14, 0.36, 0, 0.8, 0, 1.03),
  ]);
}

/** Fluted column: square plinth + 8-sided tapered shaft + box capital. Unit height & width. */
function buildColumnGeometry(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.4, 0.47, 0.76, 8, 1);
  shaft.translate(0, 0.48, 0);
  withShade(shaft, 0.96);
  return mergeParts([
    boxPart(1.5, 0.1, 1.5, 0, 0, 0, 0.82),
    shaft,
    boxPart(1.28, 0.14, 1.28, 0, 0.86, 0, 0.9),
  ]);
}

/** Guardian stone head facing +Z (base at y = 0, ~2.6 m wide, 3.75 m tall). */
function buildHeadGeometry(): THREE.BufferGeometry {
  return mergeParts([
    boxPart(2.6, 0.5, 2.3, 0, 0, 0, 0.78), // plinth
    boxPart(2.05, 0.55, 1.8, 0, 0.5, 0.05, 0.86), // jaw
    boxPart(1.95, 1.35, 1.85, 0, 1.05, 0, 0.96), // face block
    boxPart(2.3, 0.28, 0.6, 0, 2.12, 0.85, 0.82), // brow ridge
    boxPart(0.42, 0.85, 0.42, 0, 1.38, 1.0, 1.0), // nose
    boxPart(0.42, 0.2, 0.16, -0.5, 1.86, 0.95, 0.3), // eye
    boxPart(0.42, 0.2, 0.16, 0.5, 1.86, 0.95, 0.3), // eye
    boxPart(0.95, 0.14, 0.16, 0, 1.2, 0.95, 0.42), // mouth
    boxPart(0.35, 0.95, 0.55, -1.1, 1.35, -0.05, 0.86), // ear
    boxPart(0.35, 0.95, 0.55, 1.1, 1.35, -0.05, 0.86), // ear
    boxPart(2.2, 0.5, 1.95, 0, 2.4, -0.1, 0.84), // headdress lower
    boxPart(1.7, 0.5, 1.55, 0, 2.9, -0.2, 0.92), // headdress mid
    boxPart(1.0, 0.35, 1.0, 0, 3.4, -0.25, 1.02), // headdress crown
  ]);
}

/** Broken gateway spanning along local Z: tall pillar + capital at -Z, broken stump at +Z, cantilevered lintel. */
function buildArchGeometry(): THREE.BufferGeometry {
  const chunk = new THREE.BoxGeometry(0.9, 0.5, 1.1);
  chunk.rotateZ(0.28);
  chunk.rotateX(0.12);
  chunk.translate(0.05, 3.62, 2.7);
  withShade(chunk, 0.86);
  return mergeParts([
    boxPart(1.9, 0.5, 1.9, 0, 0, -2.7, 0.8), // plinth A
    boxPart(1.25, 6.0, 1.25, 0, 0.5, -2.7, 0.94), // pillar A
    boxPart(1.75, 0.45, 1.75, 0, 6.5, -2.7, 1.0), // capital A
    boxPart(1.45, 0.7, 4.3, 0, 6.95, -1.55, 0.88), // lintel (ends at z = +0.6, leaving a gap)
    boxPart(1.2, 0.3, 1.8, 0, 7.65, -2.7, 0.95), // lintel cap
    boxPart(1.9, 0.5, 1.9, 0, 0, 2.7, 0.8), // plinth B
    boxPart(1.25, 2.9, 1.25, 0, 0.5, 2.7, 0.9), // broken pillar B
    chunk,
  ]);
}

/** Palm crown: four low-poly blobs merged into one geometry. */
function buildCanopyGeometry(): THREE.BufferGeometry {
  return mergeParts([
    blobPart(1.5, 1.3, 0.95, 1.3, 0, 1.0, 0, 1.0),
    blobPart(1.0, 1.15, 0.85, 1.15, 1.05, 0.35, 0.25, 0.86),
    blobPart(1.0, 1.1, 0.8, 1.1, -0.95, 0.3, -0.35, 0.78),
    blobPart(0.95, 1.1, 0.8, 1.1, 0.1, 0.25, 1.0, 0.9),
  ]);
}

/** Low bush / fern cluster. */
function buildBushGeometry(): THREE.BufferGeometry {
  return mergeParts([
    blobPart(1.0, 1.15, 0.7, 1.15, 0, 0.45, 0, 1.0),
    blobPart(0.72, 1.1, 0.75, 1.1, 0.85, 0.3, 0.35, 0.82),
    blobPart(0.66, 1.1, 0.75, 1.1, -0.75, 0.28, -0.4, 0.72),
  ]);
}

/** Tapered palm trunk, base at y = 0, unit height. */
function buildTrunkGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.17, 0.36, 1, 6, 1);
  g.translate(0, 0.5, 0);
  return g;
}

/** Flat low-poly flame: stretched octahedron, base near y = 0. */
function buildFlameGeometry(): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(0.3, 0);
  g.scale(1, 1.75, 1);
  g.translate(0, 0.5, 0);
  return g;
}

function makeInstanced(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Allocate the per-instance colour buffer once so rebuilds never reallocate it.
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = name;
  return mesh;
}

// ── Chunk ────────────────────────────────────────────────────────────────────

export interface SceneryChunk {
  readonly group: THREE.Group;
  rebuild(startS: number, seed: number, theme: Theme, quality: QualityTier): void;
  update(dt: number, time: number): void;
  dispose(): void;
}

class RuinsSceneryChunk implements SceneryChunk {
  readonly group: THREE.Group;

  private readonly towerGeo: THREE.BufferGeometry;
  private readonly blockGeo: THREE.BufferGeometry;
  private readonly columnGeo: THREE.BufferGeometry;
  private readonly headGeo: THREE.BufferGeometry;
  private readonly archGeo: THREE.BufferGeometry;
  private readonly trunkGeo: THREE.BufferGeometry;
  private readonly canopyGeo: THREE.BufferGeometry;
  private readonly bushGeo: THREE.BufferGeometry;
  private readonly flameGeo: THREE.BufferGeometry;

  private readonly matStone: THREE.MeshStandardMaterial;
  private readonly matBlock: THREE.MeshStandardMaterial;
  private readonly matTrunk: THREE.MeshStandardMaterial;
  private readonly matLeaf: THREE.MeshStandardMaterial;
  private readonly matFlame: THREE.MeshBasicMaterial;

  private readonly towerMesh: THREE.InstancedMesh;
  private readonly blockMesh: THREE.InstancedMesh;
  private readonly columnMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly archMesh: THREE.InstancedMesh;
  private readonly trunkMesh: THREE.InstancedMesh;
  private readonly canopyMesh: THREE.InstancedMesh;
  private readonly bushMesh: THREE.InstancedMesh;
  private readonly flameMesh: THREE.InstancedMesh;

  // Rebuild-only scratch (update() allocates nothing).
  private readonly _dummy = new THREE.Object3D();
  private readonly _v = new THREE.Vector3();
  private readonly _q = new THREE.Vector3();
  private readonly _col = new THREE.Color();

  // Theme-derived palette, linear working space.
  private readonly cStone = new THREE.Color();
  private readonly cBase = new THREE.Color();
  private readonly cAccent = new THREE.Color();
  private readonly cCloth = new THREE.Color();
  private readonly cLeaf = new THREE.Color();
  private readonly cFlame = new THREE.Color();
  private readonly cWood = new THREE.Color();
  private readonly cTrunk = new THREE.Color();
  private readonly cMoss = new THREE.Color();
  private readonly gDark = new THREE.Color();
  private readonly gMid = new THREE.Color();
  private readonly gLight = new THREE.Color();

  constructor(theme: Theme, quality: QualityTier) {
    this.group = new THREE.Group();
    this.group.name = 'RuinsScenery';

    // Flat earthy materials; instance colours + baked vertex greys supply all variation.
    this.matStone = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      flatShading: true,
      roughness: 0.95,
      metalness: 0,
    });
    this.matBlock = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      flatShading: true,
      roughness: 0.92,
      metalness: 0,
    });
    this.matTrunk = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      flatShading: true,
      roughness: 0.92,
      metalness: 0,
    });
    this.matLeaf = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      flatShading: true,
      roughness: 0.88,
      metalness: 0,
    });
    this.matFlame = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false });

    this.towerGeo = buildTowerGeometry();
    this.blockGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.columnGeo = buildColumnGeometry();
    this.headGeo = buildHeadGeometry();
    this.archGeo = buildArchGeometry();
    this.trunkGeo = buildTrunkGeometry();
    this.canopyGeo = buildCanopyGeometry();
    this.bushGeo = buildBushGeometry();
    this.flameGeo = buildFlameGeometry();

    this.towerMesh = makeInstanced(this.towerGeo, this.matStone, CAP.tower, 'ruins-towers');
    this.blockMesh = makeInstanced(this.blockGeo, this.matBlock, CAP.block, 'ruins-blocks');
    this.columnMesh = makeInstanced(this.columnGeo, this.matStone, CAP.column, 'ruins-columns');
    this.headMesh = makeInstanced(this.headGeo, this.matStone, CAP.head, 'ruins-heads');
    this.archMesh = makeInstanced(this.archGeo, this.matStone, CAP.arch, 'ruins-arches');
    this.trunkMesh = makeInstanced(this.trunkGeo, this.matTrunk, CAP.trunk, 'ruins-palm-trunks');
    this.canopyMesh = makeInstanced(this.canopyGeo, this.matLeaf, CAP.canopy, 'ruins-palm-canopies');
    this.bushMesh = makeInstanced(this.bushGeo, this.matLeaf, CAP.bush, 'ruins-bushes');
    this.flameMesh = makeInstanced(this.flameGeo, this.matFlame, CAP.flame, 'ruins-flames');

    this.group.add(
      this.towerMesh,
      this.blockMesh,
      this.columnMesh,
      this.headMesh,
      this.archMesh,
      this.trunkMesh,
      this.canopyMesh,
      this.bushMesh,
      this.flameMesh,
    );

    this.applyTheme(theme);
    this.rebuild(0, 1, theme, quality);
  }

  rebuild(startS: number, seed: number, theme: Theme, quality: QualityTier): void {
    this.applyTheme(theme);

    const q = QUALITY_COUNTS[quality] ?? QUALITY_COUNTS.high;
    const s0 = startS - S_OVERLAP_BEFORE;
    const rng = new Rng(hash2(seed >>> 0, Math.round(startS) + 0x51f15e));
    const rngTorch = rng.fork(1);
    const rngArch = rng.fork(2);
    const rngHead = rng.fork(3);
    const rngTower = rng.fork(4);
    const rngCol = rng.fork(5);
    const rngPalm = rng.fork(6);
    const rngBush = rng.fork(7);

    const dummy = this._dummy;
    const v = this._v;
    const col = this._col;

    let towerCount = 0;
    let blockCount = 0;
    let colCount = 0;
    let headCount = 0;
    let archCount = 0;
    let trunkCount = 0;
    let canopyCount = 0;
    let bushCount = 0;
    let flameCount = 0;

    /** Write one instance: base position, yaw (+ optional tilt), scale, tint. */
    const put = (
      mesh: THREE.InstancedMesh,
      idx: number,
      x: number,
      y: number,
      z: number,
      yaw: number,
      sx: number,
      sy: number,
      sz: number,
      c: THREE.Color,
      rx = 0,
      rz = 0,
    ): void => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(rx, yaw, rz);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      mesh.setColorAt(idx, c);
    };

    /** World position of a local point under yaw + uniform scale about the base. Returns the shared scratch `v`. */
    const toWorld = (bx: number, by: number, bz: number, yaw: number, sc: number, lx: number, ly: number, lz: number): THREE.Vector3 => {
      const cs = Math.cos(yaw);
      const sn = Math.sin(yaw);
      return v.set(bx + (cs * lx + sn * lz) * sc, by + ly * sc, bz + (-sn * lx + cs * lz) * sc);
    };

    // Per-side footprint reservations so ruins never intersect each other or the corridor.
    const reservations: Footprint[][] = [[], []];
    const isFree = (sign: number, s: number, lat: number, halfS: number, halfX: number): boolean => {
      if (Math.abs(lat) - halfX < CORRIDOR) return false;
      const list = reservations[sign > 0 ? 0 : 1];
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (Math.abs(s - f.s) < halfS + f.halfS + 0.3 && Math.abs(lat - f.lat) < halfX + f.halfX + 0.3) return false;
      }
      return true;
    };
    const reserve = (sign: number, s: number, lat: number, halfS: number, halfX: number): void => {
      reservations[sign > 0 ? 0 : 1].push({ s, lat, halfS, halfX });
    };

    // ── 1. Torch posts along the causeway edge, alternating sides ─────────────
    {
      const firstSide = rngTorch.chance(0.5) ? 1 : -1;
      const step = CHUNK_LENGTH / q.torches;
      for (let i = 0; i < q.torches; i++) {
        const s = startS + 1 + (i + 0.5) * step + rngTorch.range(-1.4, 1.4);
        const sign = firstSide * (i % 2 === 0 ? 1 : -1);
        const pose = getTrackPose(s);
        trackPoint(s, sign * TORCH_LATERAL, 0, v);
        const bx = v.x;
        const by = v.y;
        const bz = v.z;
        const yaw = Math.atan2(-pose.tx, -pose.tz) + rngTorch.range(-0.35, 0.35);
        const postBase = by - 0.4;
        const postH = 2.2;
        if (colCount < CAP.column) {
          col.copy(this.cWood).multiplyScalar(rngTorch.range(0.85, 1.1));
          put(this.columnMesh, colCount++, bx, postBase, bz, yaw, 0.36, postH, 0.36, col);
        }
        const top = postBase + postH;
        if (blockCount < CAP.block) {
          col.copy(this.cAccent).multiplyScalar(rngTorch.range(0.85, 1.0));
          put(this.blockMesh, blockCount++, bx, top - 0.3, bz, yaw, 0.52, 0.15, 0.52, col);
        }
        if (blockCount < CAP.block) {
          col.copy(this.cWood).multiplyScalar(rngTorch.range(0.6, 0.8));
          put(this.blockMesh, blockCount++, bx, top - 0.14, bz, yaw, 0.76, 0.3, 0.76, col);
        }
        if (flameCount < CAP.flame) {
          const fs = rngTorch.range(1.05, 1.38);
          col.copy(this.cFlame).multiplyScalar(rngTorch.range(0.86, 1.04));
          put(
            this.flameMesh,
            flameCount++,
            bx,
            top + 0.12,
            bz,
            rngTorch.range(0, Math.PI * 2),
            fs,
            fs * rngTorch.range(1.0, 1.25),
            fs,
            col,
          );
        }
      }
    }

    // ── 2. Stepped temple towers / ziggurats, lateral 28-116 m ────────────────
    {
      const bands: readonly (readonly [number, number])[] = [
        [21, 34],
        [40, 60],
        [68, 102],
      ];
      for (let si = 0; si < 2; si++) {
        const sign = si === 0 ? 1 : -1;
        const n = q.towersPerSide;
        for (let i = 0; i < n; i++) {
          for (let attempt = 0; attempt < 8; attempt++) {
            const s = startS - 2 + (i + rngTower.range(0.12, 0.88)) * (52 / n);
            const pick = rngTower.next();
            const band = pick < 0.34 ? bands[0] : pick < 0.68 ? bands[1] : bands[2];
            const w = band === bands[0] ? rngTower.range(6.2, 8.2) : rngTower.range(7.2, 10.4);
            const d = w * rngTower.range(0.82, 1.05);
            const halfX = w * 0.5 + 0.2;
            const halfS = Math.max(w, d) * 0.5 + 0.2;
            const latMin = band[0] + halfX;
            const latMax = band[1] - halfX;
            if (latMax <= latMin) continue;
            const latAbs = rngTower.range(latMin, latMax);
            if (!isFree(sign, s, sign * latAbs, halfS, halfX)) continue;
            reserve(sign, s, sign * latAbs, halfS, halfX);

            const pose = getTrackPose(s);
            const yaw = Math.atan2(-pose.tx, -pose.tz) + rngTower.range(-0.07, 0.07);
            trackPoint(s, sign * latAbs, 0, v);
            const bx = v.x;
            const by = v.y;
            const bz = v.z;

            const down = rngTower.range(8, 12);
            const lift = rngTower.chance(0.5) ? rngTower.range(15, 25) : rngTower.range(9, 15);
            const h = Math.min(36, down + lift);
            const baseY = by - down;
            const topY = baseY + h;

            if (towerCount < CAP.tower) {
              col.copy(this.cStone).multiplyScalar(rngTower.range(0.9, 1.1));
              put(this.towerMesh, towerCount++, bx, baseY, bz, yaw, w, h, d, col);
            }

            // Crown: moss cap on overgrown ruins, gold shrine cap otherwise.
            let mossy = false;
            if (rngTower.chance(0.36)) {
              if (blockCount < CAP.block) {
                mossy = true;
                col.copy(this.cMoss).multiplyScalar(rngTower.range(0.85, 1.1));
                put(this.blockMesh, blockCount++, bx, topY - 0.012 * h, bz, yaw, 0.47 * w, 0.08 * h, 0.47 * d, col);
              }
            } else if (blockCount < CAP.block) {
              col.copy(this.cAccent).multiplyScalar(rngTower.range(0.85, 1.05));
              put(this.blockMesh, blockCount++, bx, topY, bz, yaw, 0.41 * w, 0.055 * h, 0.41 * d, col);
            }
            // Gold trim band around the upper tier roof.
            if (!mossy && rngTower.chance(0.42) && blockCount < CAP.block) {
              col.copy(this.cAccent).multiplyScalar(rngTower.range(0.8, 1.0));
              put(this.blockMesh, blockCount++, bx, baseY + 0.8 * h, bz, yaw, 0.56 * w, 0.03 * h, 0.56 * d, col);
            }
            // Dark doorway on the tier-0 terrace facing the causeway.
            if (rngTower.chance(0.6) && blockCount < CAP.block) {
              const dw = toWorld(bx, baseY, bz, yaw, 1, -sign * (0.5 * w + 0.02), 0.012 * h, 0);
              col.copy(this.cStone).multiplyScalar(0.26);
              put(this.blockMesh, blockCount++, dw.x, dw.y, dw.z, yaw, 0.16, 0.082 * h, 0.2 * w, col);
            }
            break;
          }
        }
      }
    }

    // ── 3. Colossal guardian heads, lateral 11.5-18 m, facing the causeway ────
    {
      const firstSide = rngHead.chance(0.5) ? 1 : -1;
      const n = q.heads;
      for (let i = 0; i < n; i++) {
        for (let attempt = 0; attempt < 8; attempt++) {
          const s = startS + 6 + (i + 0.5) * (42 / n) + rngHead.range(-2.4, 2.4);
          const sign = firstSide * (i % 2 === 0 ? 1 : -1);
          const sc = rngHead.range(1.02, 1.32);
          const halfX = 1.36 * sc;
          const halfS = 1.3 * sc;
          if (CORRIDOR + halfX + 0.15 >= 17.5) continue;
          const latAbs = rngHead.range(CORRIDOR + halfX + 0.15, 17.5);
          if (!isFree(sign, s, sign * latAbs, halfS, halfX)) continue;
          reserve(sign, s, sign * latAbs, halfS, halfX);

          const pose = getTrackPose(s);
          // Head geometry faces +Z; aim +Z from the idol toward the track centreline.
          const yaw = Math.atan2(-sign * pose.rx, -sign * pose.rz) + rngHead.range(-0.22, 0.22);
          trackPoint(s, sign * latAbs, 0, v);
          const bx = v.x;
          const by = v.y;
          const bz = v.z;
          const baseY = by - rngHead.range(1.25, 1.9);

          if (headCount < CAP.head) {
            col.copy(this.cStone).multiplyScalar(rngHead.range(0.92, 1.08));
            put(this.headMesh, headCount++, bx, baseY, bz, yaw, sc, sc, sc, col);
          }
          // Headdress band: gold diadem or terracotta cloth wrap.
          if (blockCount < CAP.block) {
            col.copy(rngHead.chance(0.55) ? this.cAccent : this.cCloth).multiplyScalar(rngHead.range(0.85, 1.02));
            const bp = toWorld(bx, baseY, bz, yaw, sc, 0, 2.47, -0.1);
            put(this.blockMesh, blockCount++, bp.x, bp.y, bp.z, yaw, 2.32 * sc, 0.2 * sc, 2.07 * sc, col);
          }
          // Forehead gem.
          if (blockCount < CAP.block) {
            col.copy(this.cAccent).multiplyScalar(rngHead.range(0.9, 1.05));
            const gp = toWorld(bx, baseY, bz, yaw, sc, 0, 2.15, 1.15);
            put(this.blockMesh, blockCount++, gp.x, gp.y, gp.z, yaw, 0.34 * sc, 0.3 * sc, 0.14 * sc, col);
          }
          break;
        }
      }
    }

    // ── 4. Broken arches / gateways, lateral 12-30 m (span along the track) ───
    {
      for (let si = 0; si < 2; si++) {
        const sign = si === 0 ? 1 : -1;
        for (let i = 0; i < q.archesPerSide; i++) {
          for (let attempt = 0; attempt < 6; attempt++) {
            const s = startS + rngArch.range(3, 47);
            const sc = rngArch.range(0.95, 1.35);
            const halfX = 1.0 * sc;
            const halfS = 3.75 * sc;
            const latAbs = rngArch.range(CORRIDOR + halfX + 0.15, 29);
            if (!isFree(sign, s, sign * latAbs, halfS, halfX)) continue;
            reserve(sign, s, sign * latAbs, halfS, halfX);

            const pose = getTrackPose(s);
            const flip = rngArch.chance(0.5);
            const yaw = Math.atan2(-pose.tx, -pose.tz) + (flip ? Math.PI : 0) + rngArch.range(-0.06, 0.06);
            trackPoint(s, sign * latAbs, 0, v);
            const bx = v.x;
            const by = v.y;
            const bz = v.z;
            // Broken stump top lands around track level; tall pillar + lintel rise ~4-5 m above it.
            const baseY = by - 3.9 * sc - rngArch.range(-0.2, 1.1);

            if (archCount < CAP.arch) {
              col.copy(this.cStone).multiplyScalar(rngArch.range(0.9, 1.08));
              put(this.archMesh, archCount++, bx, baseY, bz, yaw, sc, sc, sc, col);
            }
            if (rngArch.chance(0.55) && blockCount < CAP.block) {
              const bw = toWorld(bx, baseY, bz, yaw, sc, 0, 4.75, -2.7);
              col.copy(this.cAccent).multiplyScalar(rngArch.range(0.82, 1.0));
              put(this.blockMesh, blockCount++, bw.x, bw.y, bw.z, yaw, 1.42 * sc, 0.26 * sc, 1.42 * sc, col);
            }
            // Vines dangling from the lintel.
            const vineN = rngArch.int(1, 3);
            for (let k = 0; k < vineN; k++) {
              if (colCount >= CAP.column) break;
              const lz = -3.2 + (k + rngArch.range(0.15, 0.85)) * (3.6 / vineN);
              const vp = toWorld(bx, baseY, bz, yaw, sc, rngArch.range(-0.55, 0.55), 6.92, lz);
              col.copy(rngArch.chance(0.5) ? this.gDark : this.gMid).multiplyScalar(rngArch.range(0.8, 1.05));
              put(this.columnMesh, colCount++, vp.x, vp.y, vp.z, yaw, 0.13, rngArch.range(1.5, 3.4), 0.13, col, Math.PI, 0);
            }
            break;
          }
        }
      }
    }

    // ── 5. Ruined columns along the causeway (pairs & rows), lateral 11-16.8 m ─
    {
      const addColumn = (sign: number, s: number, latAbs: number, w: number): void => {
        const pose = getTrackPose(s);
        const yaw = Math.atan2(-pose.tx, -pose.tz) + rngCol.range(-0.3, 0.3);
        trackPoint(s, sign * latAbs, 0, v);
        const bx = v.x;
        const by = v.y;
        const bz = v.z;
        const broken = rngCol.chance(0.3);
        const h = broken ? rngCol.range(1.8, 3.8) : rngCol.range(4.4, 8.0);
        const baseY = by - 1.5 + rngCol.range(-0.5, 0.4);
        const tilted = broken ? rngCol.chance(0.75) : rngCol.chance(0.28);
        const tiltMag = broken ? rngCol.range(0.14, 0.34) : rngCol.range(0.05, 0.12);
        // Leaning columns always keel away from the causeway so their tops never enter the corridor.
        const tiltZ = tilted ? -sign * tiltMag : 0;
        const tiltX = tilted ? rngCol.range(-0.1, 0.1) : 0;

        if (colCount < CAP.column) {
          col.copy(this.cStone).multiplyScalar(rngCol.range(0.88, 1.1));
          put(this.columnMesh, colCount++, bx, baseY, bz, yaw, w, h, w, col, tiltX, tiltZ);
        }
        if (tilted) {
          reserve(sign, s, sign * latAbs, 0.8 * w + 0.5, 0.76 * w + 0.5);
          return;
        }
        // Gold band around the shaft.
        if (!broken && h > 4.4 && rngCol.chance(0.42) && blockCount < CAP.block) {
          col.copy(this.cAccent).multiplyScalar(rngCol.range(0.82, 1.0));
          put(this.blockMesh, blockCount++, bx, baseY + h * 0.68, bz, yaw, w * 0.95, 0.26, w * 0.95, col);
        }
        // Terracotta banner hanging on the causeway-facing side, with a gold rod.
        if (!broken && h > 4.6 && rngCol.chance(0.34)) {
          const bh = Math.min(h * 0.42, rngCol.range(1.4, 2.4));
          const bw = w * rngCol.range(0.75, 0.95);
          const topY = baseY + h * 0.85;
          trackPoint(s, sign * (latAbs - (0.5 * w + 0.09)), 0, v);
          const px = v.x;
          const pz = v.z;
          if (blockCount < CAP.block) {
            col.copy(this.cCloth).multiplyScalar(rngCol.range(0.85, 1.08));
            put(this.blockMesh, blockCount++, px, topY - bh, pz, yaw, 0.07, bh, bw, col);
          }
          if (blockCount < CAP.block) {
            col.copy(this.cAccent).multiplyScalar(rngCol.range(0.85, 1.0));
            put(this.blockMesh, blockCount++, px, topY, pz, yaw, 0.11, 0.1, bw + 0.18, col);
          }
        }
        // Climbing vine hugging the shaft.
        if (!broken && rngCol.chance(0.32) && colCount < CAP.column) {
          trackPoint(s, sign * (latAbs - 0.46 * w), 0, v);
          const vx = v.x;
          const vz = v.z;
          col.copy(rngCol.chance(0.5) ? this.gDark : this.gMid).multiplyScalar(rngCol.range(0.85, 1.05));
          put(
            this.columnMesh,
            colCount++,
            vx,
            baseY,
            vz,
            yaw,
            0.15,
            h * rngCol.range(0.6, 0.88),
            0.15,
            col,
            rngCol.range(-0.05, 0.05),
            rngCol.range(-0.06, 0.06),
          );
        }
        reserve(sign, s, sign * latAbs, 0.8 * w + 0.3, 0.76 * w + 0.3);
      };

      for (let si = 0; si < 2; si++) {
        const sign = si === 0 ? 1 : -1;
        const n = q.columnSlotsPerSide;
        const slot = 52 / n;
        for (let i = 0; i < n; i++) {
          const sIn = startS - 2 + (i + 0.5) * slot + rngCol.range(-1.3, 1.3);
          const wIn = rngCol.range(0.72, 1.2);
          let latIn = rngCol.range(11.05, 12.9);
          const sOut = sIn + rngCol.range(-0.55, 0.55);
          const wOut = rngCol.range(0.72, 1.2);
          const latOut = latIn + rngCol.range(1.8, 3.1);
          const wantPair = rngCol.chance(0.62);
          if (!isFree(sign, sIn, sign * latIn, 0.78 * wIn, 0.78 * wIn)) {
            latIn += 0.9;
            if (!isFree(sign, sIn, sign * latIn, 0.78 * wIn, 0.78 * wIn)) continue;
          }
          // Check the outer column before reserving the inner one so pairs never block each other.
          const doOuter = wantPair && latOut <= 16.8 && isFree(sign, sOut, sign * latOut, 0.78 * wOut, 0.78 * wOut);
          addColumn(sign, sIn, latIn, wIn);
          if (doOuter) addColumn(sign, sOut, latOut, wOut);
        }
      }
    }

    // ── 6. Jungle palms, lateral 14-110 m, crowns around track level ─────────
    {
      const bands: readonly (readonly [number, number])[] = [
        [14, 30],
        [30, 64],
        [64, 110],
      ];
      for (let i = 0; i < q.palms; i++) {
        if (trunkCount >= CAP.trunk || canopyCount >= CAP.canopy) break;
        for (let attempt = 0; attempt < 10; attempt++) {
          const sign = rngPalm.chance(0.5) ? 1 : -1;
          const s = s0 + rngPalm.range(0, S_SPAN);
          const pick = rngPalm.next();
          const band = pick < 0.42 ? bands[0] : pick < 0.74 ? bands[1] : bands[2];
          const girth = rngPalm.range(0.9, 1.35);
          const cs = rngPalm.range(1.3, 1.9);
          // Canopy reach + trunk lean margin keep the crown outside the corridor.
          const latMin = Math.max(band[0], CORRIDOR + 2.35 * cs + 1.45);
          if (latMin >= band[1]) continue;
          const latAbs = rngPalm.range(latMin, band[1]);
          if (!isFree(sign, s, sign * latAbs, 1.1, 1.1)) continue;
          reserve(sign, s, sign * latAbs, 1.1, 1.1);

          const drop = rngPalm.range(9, 14);
          const h = Math.min(16, Math.max(9.5, drop + rngPalm.range(-3.2, 1.8)));
          trackPoint(s, sign * latAbs, 0, v);
          const bx = v.x;
          const by = v.y;
          const bz = v.z;

          dummy.position.set(bx, by - drop, bz);
          dummy.rotation.set(rngPalm.range(-0.05, 0.05), rngPalm.range(0, Math.PI * 2), rngPalm.range(-0.05, 0.05));
          dummy.scale.set(girth, h, girth);
          dummy.updateMatrix();
          this.trunkMesh.setMatrixAt(trunkCount, dummy.matrix);
          col.copy(this.cTrunk).multiplyScalar(rngPalm.range(0.82, 1.1));
          this.trunkMesh.setColorAt(trunkCount, col);
          trunkCount++;

          // Crown sits on the (possibly leaning) trunk top.
          const top = this._q.set(0, 1, 0).applyMatrix4(dummy.matrix);
          const greenPick = rngPalm.next();
          col.copy(greenPick < 0.3 ? this.gDark : greenPick < 0.76 ? this.gMid : this.gLight).multiplyScalar(rngPalm.range(0.88, 1.08));
          dummy.position.set(top.x, top.y - 0.3, top.z);
          dummy.rotation.set(rngPalm.range(-0.18, 0.18), rngPalm.range(0, Math.PI * 2), rngPalm.range(-0.18, 0.18));
          dummy.scale.set(cs, cs * rngPalm.range(0.86, 1.06), cs);
          dummy.updateMatrix();
          this.canopyMesh.setMatrixAt(canopyCount, dummy.matrix);
          this.canopyMesh.setColorAt(canopyCount, col);
          canopyCount++;
          break;
        }
      }
    }

    // ── 7. Low bushes / ferns peeking over the causeway flanks ───────────────
    {
      for (let i = 0; i < q.bushes; i++) {
        if (bushCount >= CAP.bush) break;
        for (let attempt = 0; attempt < 12; attempt++) {
          const sign = rngBush.chance(0.5) ? 1 : -1;
          const s = s0 + rngBush.range(0, S_SPAN);
          const bs = rngBush.range(1.05, 1.45);
          const halfX = 1.66 * bs;
          const latAbs = rngBush.range(CORRIDOR + halfX + 0.2, 27);
          if (!isFree(sign, s, sign * latAbs, 1.35 * bs, halfX)) continue;
          reserve(sign, s, sign * latAbs, 1.0 * bs, 1.0 * bs);

          trackPoint(s, sign * latAbs, 0, v);
          const bx = v.x;
          const by = v.y;
          const bz = v.z;
          const baseY = by - 1.4 + rngBush.range(-0.3, 0.25);
          const pick = rngBush.next();
          col.copy(pick < 0.3 ? this.gDark : pick < 0.78 ? this.gMid : this.gLight).multiplyScalar(rngBush.range(0.86, 1.08));
          put(
            this.bushMesh,
            bushCount++,
            bx,
            baseY,
            bz,
            rngBush.range(0, Math.PI * 2),
            bs,
            bs * rngBush.range(0.85, 1.1),
            bs,
            col,
            rngBush.range(-0.08, 0.08),
            rngBush.range(-0.08, 0.08),
          );
          break;
        }
      }
    }

    // ── Commit instance counts & buffers ──────────────────────────────────────
    const commit = (mesh: THREE.InstancedMesh, count: number): void => {
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    commit(this.towerMesh, towerCount);
    commit(this.blockMesh, blockCount);
    commit(this.columnMesh, colCount);
    commit(this.headMesh, headCount);
    commit(this.archMesh, archCount);
    commit(this.trunkMesh, trunkCount);
    commit(this.canopyMesh, canopyCount);
    commit(this.bushMesh, bushCount);
    commit(this.flameMesh, flameCount);
  }

  update(_dt: number, time: number): void {
    // Cheap uniform flicker of the unlit flames; no allocations, no matrix updates.
    const f = 0.9 + 0.07 * Math.sin(time * 11.3) + 0.03 * Math.sin(time * 23.7 + 1.1);
    this.matFlame.color.setScalar(f);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    this.towerGeo.dispose();
    this.blockGeo.dispose();
    this.columnGeo.dispose();
    this.headGeo.dispose();
    this.archGeo.dispose();
    this.trunkGeo.dispose();
    this.canopyGeo.dispose();
    this.bushGeo.dispose();
    this.flameGeo.dispose();
    this.matStone.dispose();
    this.matBlock.dispose();
    this.matTrunk.dispose();
    this.matLeaf.dispose();
    this.matFlame.dispose();
    this.towerMesh.dispose();
    this.blockMesh.dispose();
    this.columnMesh.dispose();
    this.headMesh.dispose();
    this.archMesh.dispose();
    this.trunkMesh.dispose();
    this.canopyMesh.dispose();
    this.bushMesh.dispose();
    this.flameMesh.dispose();
  }

  private applyTheme(theme: Theme): void {
    this.cStone.set(theme.building);
    this.cBase.set(theme.trackBase);
    this.cAccent.set(theme.accent);
    this.cCloth.set(theme.primary);
    this.cLeaf.set(theme.secondary);
    this.cFlame.set(theme.window);

    // Derived earth tones (linear working space).
    this.cWood.copy(this.cStone).lerp(this.cCloth, 0.35).multiplyScalar(0.34);
    this.cTrunk.copy(this.cCloth).lerp(this.cStone, 0.35).multiplyScalar(0.55);
    this.cMoss.copy(this.cLeaf).lerp(this.cStone, 0.25).multiplyScalar(0.72);
    this.gDark.copy(this.cLeaf).multiplyScalar(0.52).lerp(this.cBase, 0.06);
    this.gMid.copy(this.cLeaf).multiplyScalar(0.9);
    this.gLight.copy(this.cLeaf).lerp(this.cAccent, 0.34);
    // Torch flames burn warm orange rather than pale cream under the lights.
    this.cFlame.lerp(new THREE.Color('#ff7a2e'), 0.55);

    // Tiny self-colour fill so shadowed faces never crush to black under ACES.
    this.matStone.emissive.copy(this.cStone).multiplyScalar(0.06);
    this.matBlock.emissive.copy(this.cStone).multiplyScalar(0.06);
    this.matTrunk.emissive.copy(this.cTrunk).multiplyScalar(0.08);
    this.matLeaf.emissive.copy(this.cLeaf).multiplyScalar(0.06);
    this.matFlame.color.setScalar(1);
  }
}

export function createSceneryChunk(theme: Theme, quality: QualityTier): SceneryChunk {
  return new RuinsSceneryChunk(theme, quality);
}
