// SUNFALL // Temple Runner — ancient treasure pickup visuals (gold coin / sunfruit / jade charm).
// Geometry is merged per material and cached per kind for the app lifetime; materials are
// per instance so setTheme() is instance-safe, and dispose() releases them.
// Draw calls: gold coin 3, sunfruit 3, jade charm 4. Origin at center, ~0.8-0.9 m tall.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Theme } from '../core/types';

export interface PickupVisual {
  readonly object: THREE.Object3D;
  setTheme(theme: Theme): void;
  dispose(): void;
}

const GOLD = '#E2B24A';
const GOLD_LIGHT = '#F6D67C';
const GOLD_DARK = '#A9782B';
const AMBER = '#E88A2E';
const AMBER_LIGHT = '#F0A64A';
const JADE = '#3E8E6E';
const JADE_LIGHT = '#7FC7A4';
const LEAF = '#4E7A3F';
const CREAM = '#F2E6CC';

const scratchColor = new THREE.Color();

/** target = lerp(base, tint, amount). */
function setMixed(target: THREE.Color, base: string, tint: string, amount: number): void {
  target.set(base).lerp(scratchColor.set(tint), amount);
}

function standardMat(
  color: string,
  metalness: number,
  roughness: number,
  emissiveIntensity: number,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity,
    metalness,
    roughness,
    flatShading: true,
  });
}

function finishMesh(mesh: THREE.Mesh): THREE.Mesh {
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

interface Placement {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

function place(g: THREE.BufferGeometry, p: Placement = {}): THREE.BufferGeometry {
  if (p.ry) g.rotateY(p.ry);
  if (p.rx) g.rotateX(p.rx);
  if (p.rz) g.rotateZ(p.rz);
  g.translate(p.x ?? 0, p.y ?? 0, p.z ?? 0);
  return g;
}

/** Offset along +Y then spin around Z (radial placement in the XY plane). */
function radial(g: THREE.BufferGeometry, angle: number, radius: number): THREE.BufferGeometry {
  g.translate(0, radius, 0);
  g.rotateZ(angle);
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(flat);
  if (!merged) throw new Error('TemplePickups: failed to merge geometries');
  for (const g of parts) g.dispose();
  for (const g of flat) {
    if (!parts.includes(g)) g.dispose();
  }
  return merged;
}

function makeVisual(
  group: THREE.Group,
  materials: THREE.Material[],
  applyTheme: (theme: Theme) => void,
): PickupVisual {
  let disposed = false;
  return {
    object: group,
    setTheme(theme: Theme): void {
      if (!disposed) applyTheme(theme);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      group.clear();
      for (const m of materials) m.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Gold coin (shard) — thick standing coin, faces toward ±Z (cylinder axis
// rotated Y→Z), chunky raised rim, dark recessed channel, embossed sun with
// 8 rays + 4 glyph studs on both faces. Diameter ~0.80 m, thickness ~0.10 m.
// ---------------------------------------------------------------------------

interface CoinGeo {
  recess: THREE.BufferGeometry;
  face: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
}

let coinGeoCache: CoinGeo | null = null;

function getCoinGeo(): CoinGeo {
  if (coinGeoCache) return coinGeoCache;

  // Dark recessed body; sits just under the raised field and rim.
  const recess = place(new THREE.CylinderGeometry(0.36, 0.36, 0.07, 28), { rx: Math.PI / 2 });

  const faceParts: THREE.BufferGeometry[] = [];
  // Raised inner field.
  faceParts.push(place(new THREE.CylinderGeometry(0.265, 0.265, 0.088, 24), { rx: Math.PI / 2 }));
  // Central sun disc, protruding past the rim.
  faceParts.push(place(new THREE.CylinderGeometry(0.09, 0.09, 0.13, 12), { rx: Math.PI / 2 }));
  // 8 sun rays, offset half a step so the cardinal studs sit between them.
  for (let i = 0; i < 8; i++) {
    const ray = new THREE.BoxGeometry(0.044, 0.085, 0.12);
    faceParts.push(radial(ray, (i + 0.5) * (Math.PI / 4), 0.142));
  }
  // 4 glyph studs (diamonds) on the cardinals.
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2);
    faceParts.push(
      place(new THREE.BoxGeometry(0.052, 0.052, 0.124), {
        x: Math.cos(a) * 0.222,
        y: Math.sin(a) * 0.222,
        rz: Math.PI / 4,
      }),
    );
  }
  const face = merge(faceParts);

  // Raised outer rim: chunky faceted torus (outer radius 0.402, thickness 0.104).
  const rim = new THREE.TorusGeometry(0.35, 0.052, 6, 22);

  coinGeoCache = { recess, face, rim };
  return coinGeoCache;
}

interface CoinMats {
  recess: THREE.MeshStandardMaterial;
  face: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
}

function applyCoinTheme(m: CoinMats, theme: Theme): void {
  setMixed(m.face.color, GOLD, theme.accent, 0.25);
  m.face.emissive.copy(m.face.color);
  setMixed(m.rim.color, GOLD_LIGHT, theme.accent, 0.18);
  m.rim.emissive.copy(m.rim.color);
  setMixed(m.recess.color, GOLD_DARK, theme.accent, 0.15);
  m.recess.emissive.copy(m.recess.color);
}

export function createShardVisual(): PickupVisual {
  const g = getCoinGeo();
  const mats: CoinMats = {
    recess: standardMat(GOLD_DARK, 0.45, 0.48, 0.07),
    face: standardMat(GOLD, 0.45, 0.4, 0.1),
    rim: standardMat(GOLD_LIGHT, 0.45, 0.38, 0.09),
  };

  const group = new THREE.Group();
  group.name = 'pickup-gold-coin';
  group.add(
    finishMesh(new THREE.Mesh(g.recess, mats.recess)),
    finishMesh(new THREE.Mesh(g.face, mats.face)),
    finishMesh(new THREE.Mesh(g.rim, mats.rim)),
  );

  return makeVisual(group, [mats.recess, mats.face, mats.rim], (theme) => applyCoinTheme(mats, theme));
}

// ---------------------------------------------------------------------------
// Sunfruit (cell) — faceted amber-orange fruit orb (~0.72 m) with a lighter
// equatorial band, 5 flat leaf blades and a curled stem. Stays orange + green
// in every theme so it never reads as a gold coin.
// ---------------------------------------------------------------------------

interface FruitGeo {
  main: THREE.BufferGeometry;
  band: THREE.BufferGeometry;
  leaf: THREE.BufferGeometry;
}

const FRUIT_RADIUS = 0.36;
const FRUIT_Y = -0.05;
const FRUIT_BAND_HALF = 0.105;

let fruitGeoCache: FruitGeo | null = null;

/** Copy the non-indexed triangles of `src` whose centroid y passes `keep`. */
function subsetFaces(src: THREE.BufferGeometry, keep: (cy: number) => boolean): THREE.BufferGeometry {
  const pos = src.getAttribute('position');
  const nor = src.getAttribute('normal');
  const uv = src.getAttribute('uv');
  const p: number[] = [];
  const n: number[] = [];
  const u: number[] = [];
  for (let f = 0; f < pos.count; f += 3) {
    const cy = (pos.getY(f) + pos.getY(f + 1) + pos.getY(f + 2)) / 3;
    if (!keep(cy)) continue;
    for (let k = f; k < f + 3; k++) {
      p.push(pos.getX(k), pos.getY(k), pos.getZ(k));
      n.push(nor.getX(k), nor.getY(k), nor.getZ(k));
      if (uv) u.push(uv.getX(k), uv.getY(k));
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  if (uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  return out;
}

function getFruitGeo(): FruitGeo {
  if (fruitGeoCache) return fruitGeoCache;

  // Split the faceted orb into a standard amber body and a lighter belt.
  const orb = new THREE.IcosahedronGeometry(FRUIT_RADIUS, 1);
  const main = subsetFaces(orb, (cy) => Math.abs(cy) >= FRUIT_BAND_HALF);
  const band = subsetFaces(orb, (cy) => Math.abs(cy) < FRUIT_BAND_HALF);
  orb.dispose();
  main.translate(0, FRUIT_Y, 0);
  band.translate(0, FRUIT_Y, 0);

  const leafParts: THREE.BufferGeometry[] = [];
  const leafCount = 5;
  for (let i = 0; i < leafCount; i++) {
    const leaf = new THREE.ConeGeometry(0.085, 0.27, 4);
    leaf.translate(0, 0.135, 0); // root at local origin, tip at +Y
    leaf.scale(1, 1, 0.34); // flatten into a blade
    leaf.rotateX(1.02); // lean outward
    leaf.rotateY((i / leafCount) * Math.PI * 2 + 0.3);
    leaf.translate(0, 0.25, 0);
    leafParts.push(leaf);
  }
  // Short stem rooted in the orb top with a curled tendril.
  const stem = new THREE.CylinderGeometry(0.024, 0.03, 0.09, 5);
  stem.translate(0, 0.345, 0);
  const curl = new THREE.TorusGeometry(0.05, 0.022, 5, 8, Math.PI * 1.5);
  curl.rotateZ(-2.3);
  curl.translate(0.03, 0.4, 0);
  leafParts.push(stem, curl);
  const leaf = merge(leafParts);

  fruitGeoCache = { main, band, leaf };
  return fruitGeoCache;
}

export function createCellVisual(): PickupVisual {
  const g = getFruitGeo();
  const mainMat = standardMat(AMBER, 0, 0.62, 0.15);
  const bandMat = standardMat(AMBER_LIGHT, 0, 0.58, 0.14);
  const leafMat = standardMat(LEAF, 0, 0.72, 0.06);

  const group = new THREE.Group();
  group.name = 'pickup-sunfruit';
  group.add(
    finishMesh(new THREE.Mesh(g.main, mainMat)),
    finishMesh(new THREE.Mesh(g.band, bandMat)),
    finishMesh(new THREE.Mesh(g.leaf, leafMat)),
  );

  return makeVisual(group, [mainMat, bandMat, leafMat], () => {
    // Sunfruit keeps its fixed orange + leaf identity in every sector.
  });
}

// ---------------------------------------------------------------------------
// Jade charm (shield) — faceted jade diamond (~0.72 m body) with a stepped
// bottom drop, gold bezel ring around the middle, cream sun bead set in gold
// collars on both faces, and a short cord loop through the top tip.
// ---------------------------------------------------------------------------

interface CharmGeo {
  jade: THREE.BufferGeometry;
  jadeLight: THREE.BufferGeometry;
  gold: THREE.BufferGeometry;
  cream: THREE.BufferGeometry;
}

let charmGeoCache: CharmGeo | null = null;

function getCharmGeo(): CharmGeo {
  if (charmGeoCache) return charmGeoCache;

  // Main faceted diamond + stepped bottom drop.
  const diamond = new THREE.OctahedronGeometry(1, 0);
  diamond.scale(0.27, 0.29, 0.135);
  diamond.translate(0, 0.02, 0);
  const drop = new THREE.OctahedronGeometry(1, 0);
  drop.scale(0.1, 0.09, 0.075);
  drop.translate(0, -0.315, 0);
  const jade = merge([diamond, drop]);

  // Cord loop threaded over the top tip.
  const jadeLight = place(new THREE.TorusGeometry(0.05, 0.018, 5, 12), { y: 0.36 });

  // Gold bezel ring around the middle (deepened in Z to grip the crystal) + bead collars.
  const goldParts: THREE.BufferGeometry[] = [];
  const bezel = new THREE.TorusGeometry(0.285, 0.04, 6, 22);
  bezel.scale(1, 1, 1.3);
  bezel.translate(0, 0.02, 0);
  goldParts.push(bezel);
  goldParts.push(place(new THREE.TorusGeometry(0.085, 0.02, 5, 12), { y: 0.02, z: 0.095 }));
  goldParts.push(place(new THREE.TorusGeometry(0.085, 0.02, 5, 12), { y: 0.02, z: -0.095 }));
  const gold = merge(goldParts);

  // Cream sun bead poking through both faces.
  const cream = new THREE.IcosahedronGeometry(0.07, 1);
  cream.scale(1, 1, 2.2);
  cream.translate(0, 0.02, 0);

  charmGeoCache = { jade, jadeLight, gold, cream };
  return charmGeoCache;
}

interface CharmMats {
  jade: THREE.MeshStandardMaterial;
  jadeLight: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  cream: THREE.MeshStandardMaterial;
}

function applyCharmTheme(m: CharmMats, theme: Theme): void {
  setMixed(m.gold.color, GOLD, theme.accent, 0.25);
  m.gold.emissive.copy(m.gold.color);
}

export function createShieldVisual(): PickupVisual {
  const g = getCharmGeo();
  const mats: CharmMats = {
    jade: standardMat(JADE, 0.05, 0.35, 0.1),
    jadeLight: standardMat(JADE_LIGHT, 0.05, 0.35, 0.1),
    gold: standardMat(GOLD, 0.4, 0.38, 0.1),
    cream: standardMat(CREAM, 0.15, 0.45, 0.1),
  };

  const group = new THREE.Group();
  group.name = 'pickup-jade-charm';
  group.add(
    finishMesh(new THREE.Mesh(g.jade, mats.jade)),
    finishMesh(new THREE.Mesh(g.jadeLight, mats.jadeLight)),
    finishMesh(new THREE.Mesh(g.gold, mats.gold)),
    finishMesh(new THREE.Mesh(g.cream, mats.cream)),
  );

  return makeVisual(
    group,
    [mats.jade, mats.jadeLight, mats.gold, mats.cream],
    (theme) => applyCharmTheme(mats, theme),
  );
}
