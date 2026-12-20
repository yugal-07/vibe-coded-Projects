// SUNFALL // Temple Runner — procedural low-poly explorer (third-person chase view).
// Flat-shaded primitives + lofted rings only: no assets, no lights, no emissive/transparent materials.
// Forward is -Z, up is +Y. Origin sits on the ground between the feet (sole y = 0); body-space
// height is ~1.85 m to the fedora crease (head centre y 1.64, shoulders y 1.42, hips y 0.96,
// knee y 0.54) and the root group is scaled 1.12. World owns the root transform —
// update() only animates child pivots (`rig` and below). 22 meshes, 9 shared materials.
import * as THREE from 'three';
import type { BikeSkin } from '../core/types';

export interface RunnerModel {
  readonly group: THREE.Group;
  update(dt: number, speedNorm: number, boosting: boolean, time: number, grounded: boolean, vy: number): void;
  setSkin(skin: BikeSkin): void;
  dispose(): void;
}

type P3 = [number, number, number];

const HIP_Y = 0.96;
const TORSO_Y = 1.04;
const HEAD_Y = 1.50;
const SHOULDER_Y = 1.415;
const SHOULDER_X = 0.238;
const ELBOW_DROP = 0.27;
const KNEE_DROP = 0.42;
const ROOT_SCALE = 1.12;

const SCARF_SEG = 7;
const SCARF_LEN = 0.62;
const SCARF_W0 = 0.072;
const SCARF_W1 = 0.02;

// Fixed "earthy" tones that do not come from the skin.
const SKIN_TONE = 0xc98f63;
const HAIR_TONE = 0x3a2517;
const CANVAS_TONE = 0xd8c49c;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** Applies TRS in place and returns the geometry (rotation is Euler XYZ). */
function place(
  geo: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  geo.applyMatrix4(m);
  return geo;
}

/** Consumes the parts and merges their triangles into one flat-shaded geometry. */
function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const g of geos) {
    const src = g.index ? g.toNonIndexed() : g;
    const attr = src.getAttribute('position');
    for (let i = 0; i < attr.count; i++) pos.push(attr.getX(i), attr.getY(i), attr.getZ(i));
    if (src !== g) src.dispose();
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

interface Ring {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
}

/** Lofts closed elliptical rings stacked along +Y (outward winding, optional end caps). */
function loftY(rings: Ring[], sides: number, capStart = true, capEnd = true): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const r of rings) {
    const cx = r.cx ?? 0;
    const cz = r.cz ?? 0;
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      pos.push(cx + Math.cos(a) * r.rx, r.y, cz + Math.sin(a) * r.rz);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const a0 = i * sides;
    const b0 = (i + 1) * sides;
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      idx.push(a0 + j, b0 + j, b0 + k, a0 + j, b0 + k, a0 + k);
    }
  }
  const cap = (ringIndex: number, top: boolean): void => {
    const r = rings[ringIndex];
    const c = pos.length / 3;
    pos.push(r.cx ?? 0, r.y, r.cz ?? 0);
    const base = ringIndex * sides;
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      if (top) idx.push(c, base + k, base + j);
      else idx.push(c, base + j, base + k);
    }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(rings.length - 1, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function box(
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  return place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
}

function cyl(
  rTop: number,
  rBot: number,
  h: number,
  sides: number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  open = false,
): THREE.BufferGeometry {
  return place(new THREE.CylinderGeometry(rTop, rBot, h, sides, 1, open), x, y, z, rx, ry, rz);
}

function earthy(
  color: THREE.ColorRepresentation,
  roughness: number,
  metalness: number,
  doubleSide = false,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness,
    metalness,
    flatShading: true,
    side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
}

// ---------------------------------------------------------------------------
// Scarf strip (flat tapered ribbon extending +Z, deformed each frame by a bow wave)
// ---------------------------------------------------------------------------

function makeScarfStrip(): THREE.BufferGeometry {
  const pos = new Float32Array((SCARF_SEG + 1) * 6);
  const idx: number[] = [];
  for (let i = 0; i < SCARF_SEG; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, SCARF_LEN * 0.5), SCARF_LEN * 1.2);
  return geo;
}

function writeScarf(geo: THREE.BufferGeometry, side: number, amp: number, waveT: number): void {
  const attr = geo.getAttribute('position') as THREE.BufferAttribute;
  const arr = attr.array as Float32Array;
  for (let i = 0; i <= SCARF_SEG; i++) {
    const t = i / SCARF_SEG;
    const bow = amp * Math.pow(t, 1.5) * Math.sin(t * 5.2 - waveT + side * 0.9);
    const lat = amp * 0.75 * Math.pow(t, 1.4) * Math.sin(t * 4.1 - waveT * 0.85 + side * 1.6 + 0.6);
    const hw = SCARF_W0 + (SCARF_W1 - SCARF_W0) * t;
    const z = t * SCARF_LEN;
    const o = i * 6;
    arr[o] = -hw + lat;
    arr[o + 1] = bow;
    arr[o + 2] = z;
    arr[o + 3] = hw + lat;
    arr[o + 4] = bow;
    arr[o + 5] = z;
  }
  attr.needsUpdate = true;
  geo.computeVertexNormals();
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

export function createRunner(skin: BikeSkin): RunnerModel {
  // ---- Shared materials (retinted in place by setSkin) ----
  const bodyMat = earthy(skin.body, 0.92, 0); // shirt / sleeves
  const secondaryMat = earthy(skin.secondary, 0.95, 0); // trousers, boots, leather (pack, belt, satchel)
  const accentMat = earthy(skin.accent, 0.95, 0, true); // scarf, hat band
  const chromeMat = earthy(skin.chrome, 0.8, 0.15); // buckles, clasp, canteen
  const lanternMat = earthy(skin.trail, 0.9, 0); // lantern glass
  const flameMat = earthy(skin.thruster, 0.85, 0.12); // lantern cap/base/hanger
  const skinMat = earthy(SKIN_TONE, 0.9, 0);
  const hairMat = earthy(HAIR_TONE, 1, 0, true);
  const canvasMat = earthy(CANVAS_TONE, 0.95, 0); // fedora + bedroll

  const group = new THREE.Group();
  group.name = 'runner';
  group.scale.setScalar(ROOT_SCALE);

  const rig = new THREE.Group();
  rig.name = 'runner-rig';
  group.add(rig);

  // -------------------------------------------------------------------------
  // Geometry (lower-body pieces authored in body space, y from the ground)
  // -------------------------------------------------------------------------

  // Pelvis + belt + satchel on the right hip (all leather/secondary).
  const pelvisGeo = merge([
    loftY(
      [
        { y: 0.855, rx: 0.14, rz: 0.1 },
        { y: 0.925, rx: 0.172, rz: 0.122 },
        { y: 1.0, rx: 0.172, rz: 0.122 },
        { y: 1.07, rx: 0.158, rz: 0.11 },
      ],
      8,
    ),
    loftY(
      [
        { y: 1.032, rx: 0.176, rz: 0.126 },
        { y: 1.05, rx: 0.184, rz: 0.134 },
        { y: 1.088, rx: 0.178, rz: 0.128 },
      ],
      10,
    ),
    box(0.072, 0.18, 0.2, 0.198, 0.955, 0.07, 0, 0, -0.06), // satchel bag
    box(0.078, 0.085, 0.208, 0.208, 1.01, 0.07, 0, 0, -0.08), // satchel flap
    box(0.03, 0.095, 0.05, 0.18, 1.04, 0.07, 0, 0, -0.05), // satchel hanger
  ]);

  // Gold buckle, satchel clasp and metal canteen at the back-left of the belt (chrome).
  const hipsMetalGeo = merge([
    box(0.088, 0.07, 0.03, 0, 1.06, -0.137), // buckle
    box(0.022, 0.05, 0.05, 0.254, 0.985, 0.07), // satchel clasp
    place(new THREE.CylinderGeometry(0.058, 0.058, 0.045, 10), -0.105, 0.985, 0.152, Math.PI / 2, 0, 0), // canteen
    box(0.03, 0.04, 0.034, -0.105, 1.055, 0.152), // canteen cap
  ]);

  // Hip lantern, left side: warm glass (trail) in a warm metal frame (thruster).
  const lanternGlassGeo = cyl(0.037, 0.037, 0.115, 8, -0.23, 0.897, 0.06);
  const lanternMetalGeo = merge([
    cyl(0.02, 0.048, 0.036, 8, -0.23, 0.972, 0.06), // cap
    cyl(0.022, 0.022, 0.02, 6, -0.23, 0.997, 0.06), // chimney
    cyl(0.046, 0.038, 0.028, 8, -0.23, 0.826, 0.06), // base
    box(0.03, 0.08, 0.018, -0.207, 1.03, 0.06, 0, 0, 0.24), // hanger to belt
  ]);

  // Khaki shirt, hem flared under the belt, broad shoulders tapering to the collar.
  const shirtGeo = loftY(
    [
      { y: 1.005, rx: 0.178, rz: 0.128 },
      { y: 1.05, rx: 0.156, rz: 0.112 },
      { y: 1.13, rx: 0.152, rz: 0.108 },
      { y: 1.25, rx: 0.176, rz: 0.122 },
      { y: 1.37, rx: 0.205, rz: 0.132 },
      { y: 1.435, rx: 0.208, rz: 0.126 },
      { y: 1.49, rx: 0.135, rz: 0.095 },
    ],
    10,
  );

  // Rucksack + top flap + chest/shoulder straps + bedroll ties (leather/secondary).
  const packGeo = merge([
    loftY(
      [
        { y: 1.1, rx: 0.118, rz: 0.062, cz: 0.19 },
        { y: 1.15, rx: 0.152, rz: 0.082, cz: 0.185 },
        { y: 1.32, rx: 0.158, rz: 0.088, cz: 0.185 },
        { y: 1.4, rx: 0.145, rz: 0.08, cz: 0.18 },
        { y: 1.445, rx: 0.105, rz: 0.058, cz: 0.175 },
      ],
      8,
    ),
    box(0.26, 0.04, 0.15, 0, 1.455, 0.185, 0.05, 0, 0), // top flap
    box(0.048, 0.21, 0.03, 0.085, 1.325, -0.135, -0.06, 0, 0), // chest strap R
    box(0.048, 0.21, 0.03, -0.085, 1.325, -0.135, -0.06, 0, 0), // chest strap L
    box(0.048, 0.032, 0.24, 0.085, 1.506, 0.02), // shoulder strap R
    box(0.048, 0.032, 0.24, -0.085, 1.506, 0.02), // shoulder strap L
    box(0.026, 0.138, 0.138, 0.105, 1.445, 0.215), // bedroll tie R
    box(0.026, 0.138, 0.138, -0.105, 1.445, 0.215), // bedroll tie L
  ]);

  // Rolled blanket lashed across the top of the pack (canvas).
  const bedrollGeo = place(new THREE.CylinderGeometry(0.055, 0.055, 0.34, 8), 0, 1.445, 0.215, 0, 0, Math.PI / 2);

  // Bulky neck wrap the scarf strips emerge from (accent).
  const scarfWrapGeo = loftY(
    [
      { y: 1.455, rx: 0.132, rz: 0.108, cz: 0.008 },
      { y: 1.5, rx: 0.152, rz: 0.126, cz: 0.01 },
      { y: 1.545, rx: 0.122, rz: 0.102, cz: 0.012 },
      { y: 1.572, rx: 0.084, rz: 0.076, cz: 0.012 },
    ],
    8,
  );

  // Head + neck + nose + ears (skin).
  const headGeo = merge([
    cyl(0.052, 0.06, 0.16, 8, 0, 1.52, 0),
    place(new THREE.SphereGeometry(0.122, 8, 6), 0, 1.638, -0.006, 0, 0, 0, 0.92, 1.04, 0.96),
    box(0.03, 0.05, 0.045, 0, 1.632, -0.126, 0.15, 0, 0),
    place(new THREE.SphereGeometry(0.03, 6, 4), 0.112, 1.635, -0.002, 0, 0, 0, 0.6, 1.1, 0.9),
    place(new THREE.SphereGeometry(0.03, 6, 4), -0.112, 1.635, -0.002, 0, 0, 0, 0.6, 1.1, 0.9),
  ]);

  // Hair cap wrapping the back/sides/nape of the skull under the brim.
  const hairSphere = new THREE.SphereGeometry(0.128, 8, 5, 0, Math.PI * 2, 0, 1.82);
  hairSphere.rotateX(Math.PI / 2); // pole faces +Z (back of the head)
  const hairGeo = place(hairSphere, 0, 1.638, -0.006, 0, 0, 0, 0.93, 1.04, 0.97);

  // Canvas fedora: solid sloping brim (truncated cone) + creased crown, top at ~1.85 m.
  const hatGeo = merge([
    place(new THREE.CylinderGeometry(0.148, 0.302, 0.045, 12), 0, 1.713, 0, 0, 0, 0, 1, 1, 1.08),
    loftY(
      [
        { y: 1.715, rx: 0.146, rz: 0.157 },
        { y: 1.76, rx: 0.134, rz: 0.144 },
        { y: 1.815, rx: 0.123, rz: 0.133 },
        { y: 1.848, rx: 0.094, rz: 0.106 },
        { y: 1.838, rx: 0.028, rz: 0.042 },
      ],
      12,
    ),
  ]);

  // Hat band hugging the crown base (accent).
  const hatBandGeo = place(
    new THREE.CylinderGeometry(0.136, 0.149, 0.05, 12, 1, true),
    0,
    1.76,
    0,
    0,
    0,
    0,
    1,
    1,
    1.085,
  );

  // Arm segments, authored around their pivots (shared by both sides).
  const sleeveGeo = merge([
    new THREE.SphereGeometry(0.076, 8, 5), // shoulder
    cyl(0.072, 0.06, 0.235, 8, 0, -0.125, 0), // sleeve
    cyl(0.079, 0.074, 0.05, 8, 0, -0.255, 0), // rolled cuff
  ]);
  const forearmGeo = merge([
    new THREE.SphereGeometry(0.054, 7, 5), // elbow
    cyl(0.052, 0.042, 0.21, 8, 0, -0.115, 0), // forearm
    place(new THREE.SphereGeometry(0.056, 7, 5), 0, -0.272, -0.008, 0, 0, 0, 0.95, 1.25, 0.82), // fist
  ]);

  // Leg segments, authored around their pivots (shared by both sides).
  const thighGeo = merge([
    new THREE.SphereGeometry(0.088, 8, 5), // hip
    cyl(0.086, 0.07, 0.38, 8, 0, -0.21, 0),
  ]);
  const shinGeo = merge([
    new THREE.SphereGeometry(0.068, 8, 5), // knee
    cyl(0.066, 0.054, 0.28, 8, 0, -0.16, 0), // trouser shin
    cyl(0.072, 0.077, 0.045, 8, 0, -0.305, 0), // boot cuff
    cyl(0.07, 0.074, 0.13, 8, 0, -0.375, 0), // boot shaft
    box(0.11, 0.085, 0.24, 0, -0.4975, -0.06), // foot, sole at -0.54 (world y 0)
  ]);

  // -------------------------------------------------------------------------
  // Hierarchy
  // -------------------------------------------------------------------------
  const attach = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    name: string,
    offsetY = 0,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.y = offsetY;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Hips (pelvis, belt, satchel, canteen, lantern).
  const hips = new THREE.Group();
  hips.name = 'runner-hips';
  hips.position.set(0, HIP_Y, 0);
  rig.add(hips);
  attach(hips, pelvisGeo, secondaryMat, 'pelvis', -HIP_Y);
  attach(hips, hipsMetalGeo, chromeMat, 'hips-metal', -HIP_Y);
  attach(hips, lanternGlassGeo, lanternMat, 'lantern-glass', -HIP_Y);
  attach(hips, lanternMetalGeo, flameMat, 'lantern-metal', -HIP_Y);

  // Torso pivots at the waist.
  const torso = new THREE.Group();
  torso.name = 'runner-torso';
  torso.position.set(0, TORSO_Y, 0);
  rig.add(torso);
  attach(torso, shirtGeo, bodyMat, 'shirt', -TORSO_Y);
  attach(torso, packGeo, secondaryMat, 'pack', -TORSO_Y);
  attach(torso, bedrollGeo, canvasMat, 'bedroll', -TORSO_Y);
  attach(torso, scarfWrapGeo, accentMat, 'scarf-wrap', -TORSO_Y);

  // Head pivots at the neck so it can stay level while the torso leans.
  const headG = new THREE.Group();
  headG.name = 'runner-head';
  headG.position.set(0, HEAD_Y - TORSO_Y, 0);
  torso.add(headG);
  attach(headG, headGeo, skinMat, 'head', -HEAD_Y);
  attach(headG, hairGeo, hairMat, 'hair', -HEAD_Y);
  attach(headG, hatGeo, canvasMat, 'hat', -HEAD_Y);
  attach(headG, hatBandGeo, accentMat, 'hat-band', -HEAD_Y);

  // Trailing scarf strips anchored at the back of the neck wrap.
  const stripGeoL = makeScarfStrip();
  const stripGeoR = makeScarfStrip();
  writeScarf(stripGeoL, -1, 0.03, 0);
  writeScarf(stripGeoR, 1, 0.03, 0);
  const scarfL = new THREE.Mesh(stripGeoL, accentMat);
  scarfL.name = 'scarf-l';
  const scarfR = new THREE.Mesh(stripGeoR, accentMat);
  scarfR.name = 'scarf-r';
  for (const s of [scarfL, scarfR]) {
    s.castShadow = true;
    s.frustumCulled = false;
    torso.add(s);
  }
  scarfL.position.set(-0.058, 1.55 - TORSO_Y, 0.088);
  scarfR.position.set(0.058, 1.55 - TORSO_Y, 0.088);

  // Arms: shoulder pivot -> elbow pivot.
  const armR = new THREE.Group();
  armR.name = 'arm-r';
  armR.position.set(SHOULDER_X, SHOULDER_Y - TORSO_Y, 0);
  const armL = new THREE.Group();
  armL.name = 'arm-l';
  armL.position.set(-SHOULDER_X, SHOULDER_Y - TORSO_Y, 0);
  torso.add(armR, armL);
  const foreR = new THREE.Group();
  foreR.name = 'elbow-r';
  foreR.position.set(0, -ELBOW_DROP, 0);
  const foreL = new THREE.Group();
  foreL.name = 'elbow-l';
  foreL.position.set(0, -ELBOW_DROP, 0);
  armR.add(foreR);
  armL.add(foreL);
  attach(armR, sleeveGeo, bodyMat, 'sleeve-r');
  attach(armL, sleeveGeo, bodyMat, 'sleeve-l');
  attach(foreR, forearmGeo, skinMat, 'forearm-r');
  attach(foreL, forearmGeo, skinMat, 'forearm-l');

  // Legs: hip pivot -> knee pivot (children of rig, so hips can twist independently).
  const legR = new THREE.Group();
  legR.name = 'leg-r';
  legR.position.set(0.098, HIP_Y, 0);
  const legL = new THREE.Group();
  legL.name = 'leg-l';
  legL.position.set(-0.098, HIP_Y, 0);
  rig.add(legR, legL);
  const shinR = new THREE.Group();
  shinR.name = 'knee-r';
  shinR.position.set(0, -KNEE_DROP, 0);
  const shinL = new THREE.Group();
  shinL.name = 'knee-l';
  shinL.position.set(0, -KNEE_DROP, 0);
  legR.add(shinR);
  legL.add(shinL);
  attach(legR, thighGeo, secondaryMat, 'thigh-r');
  attach(legL, thighGeo, secondaryMat, 'thigh-l');
  attach(shinR, shinGeo, secondaryMat, 'shin-r');
  attach(shinL, shinGeo, secondaryMat, 'shin-l');

  // -------------------------------------------------------------------------
  // Animation state
  // -------------------------------------------------------------------------
  let phase = 0;
  let runMix = 0;
  let airMix = 0;
  let boostMix = 0;
  let waveT = 0;
  let disposed = false;

  const update = (
    dt: number,
    speedNorm: number,
    boosting: boolean,
    time: number,
    grounded: boolean,
    vy: number,
  ): void => {
    if (disposed) return;
    const step = dt > 0 ? Math.min(dt, 0.1) : 0;
    const speed = clamp01(speedNorm);

    // Advance the stride and blend weights.
    phase += step * (8 + speed * 7);
    runMix += ((grounded ? clamp01(speed * 3.2) : 0) - runMix) * Math.min(1, step * 9);
    airMix += ((grounded ? 0 : 1) - airMix) * Math.min(1, step * 11);
    boostMix += ((boosting ? 1 : 0) - boostMix) * Math.min(1, step * 8);
    waveT += step * (4.5 + speed * 10 + boostMix * 9);

    const r = runMix;
    const air = airMix;
    const g = 1 - air;
    const idle = (1 - r) * g;
    const s = Math.sin(phase);
    const c = Math.cos(phase);

    // Vertical bob (plus a soft breathing lift when idle; never dips the soles below y = 0).
    rig.position.y =
      0.05 * Math.abs(Math.sin(phase * 2)) * r * (1 + 0.35 * boostMix) + 0.01 * (1 - Math.cos(time * 2.3)) * idle;

    // Torso lean: forward with speed/boost, tilts back on rise and forward on fall.
    const leanBase = 0.12 + speed * 0.12 + boostMix * 0.15;
    const airTilt = clamp(vy * 0.055, -0.34, 0.3);
    const lean = leanBase - airTilt * air + 0.025 * Math.sin(phase * 2 + 0.5) * r;
    torso.rotation.set(-lean, -s * 0.13 * r, c * 0.03 * r);
    headG.rotation.set(
      -torso.rotation.x * 0.8 + 0.03 * Math.sin(phase * 2 + 0.8) * r + 0.012 * Math.sin(time * 2.3) * idle,
      -torso.rotation.y * 0.65,
      0,
    );
    hips.rotation.set(0, s * 0.07 * r, -c * 0.025 * r);

    // Legs: opposite ±0.85 rad swing; the knee folds up hard during the backswing.
    const swing = s * 0.85 * r;
    legR.rotation.set(lerp(swing, 0.82, air), 0, 0.1 * air);
    legL.rotation.set(lerp(-swing, -0.52, air), 0, -0.1 * air);
    const kneeRRun = 1.02 * Math.pow(Math.max(0, -c), 1.25);
    const kneeLRun = 1.02 * Math.pow(Math.max(0, c), 1.25);
    shinR.rotation.x = lerp(-kneeRRun * r, -0.3, air);
    shinL.rotation.x = lerp(-kneeLRun * r, -1.3, air);

    // Arms: swing opposite the legs with pumping elbows; raised out/up while airborne.
    const armSwing = s * 0.72 * r;
    const breathArm = 0.012 * Math.sin(time * 2.3) * idle;
    const armGX_R = -armSwing + 0.04 * idle + breathArm;
    const armGX_L = armSwing + 0.04 * idle + breathArm;
    const armOutZ = 0.13 + 0.05 * r;
    const armAirZ = 1.95 + clamp(vy * 0.045, -0.35, 0.35);
    armR.rotation.set(lerp(armGX_R, -0.22, air), 0, lerp(armOutZ, armAirZ, air));
    armL.rotation.set(lerp(armGX_L, -0.22, air), 0, -lerp(armOutZ, armAirZ, air));
    const elbowRRun = 0.55 + 0.62 * Math.max(0, -s);
    const elbowLRun = 0.55 + 0.62 * Math.max(0, s);
    foreR.rotation.x = lerp(lerp(0.16, elbowRRun, r), 0.42, air);
    foreL.rotation.x = lerp(lerp(0.16, elbowLRun, r), 0.42, air);

    // Scarf: drops to a near-horizontal stream when running, lifts with boost and air.
    const stripPitch =
      lerp(0.24, 0.1, r) - boostMix * 0.24 - air * 0.32 + 0.02 * Math.sin(time * 2.6) * idle;
    const flutter = 0.3 + r + boostMix;
    scarfL.rotation.x = stripPitch + 0.045 * Math.sin(waveT * 0.9 + 1.1) * flutter;
    scarfR.rotation.x = stripPitch + 0.045 * Math.sin(waveT * 0.9 + 2.7) * flutter;
    const yawBase = 0.14 + 0.06 * r;
    const yawOsc = 0.055 * flutter;
    scarfL.rotation.y = -(yawBase + yawOsc * Math.sin(waveT * 0.7 + 0.3));
    scarfR.rotation.y = yawBase + yawOsc * Math.sin(waveT * 0.7 + 1.9);

    const waveAmp = 0.03 + 0.045 * r + 0.045 * boostMix + 0.01 * air;
    writeScarf(stripGeoL, -1, waveAmp, waveT);
    writeScarf(stripGeoR, 1, waveAmp, waveT);
  };

  update(0, 0, false, 0, true, 0);

  return {
    group,

    update,

    setSkin(next: BikeSkin): void {
      bodyMat.color.set(next.body);
      secondaryMat.color.set(next.secondary);
      accentMat.color.set(next.accent);
      chromeMat.color.set(next.chrome);
      lanternMat.color.set(next.trail);
      flameMat.color.set(next.thruster);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh) return;
        geos.add(m.geometry);
        const mat = m.material;
        if (Array.isArray(mat)) for (const x of mat) mats.add(x);
        else if (mat) mats.add(mat);
      });
      for (const geo of geos) geo.dispose();
      for (const mat of mats) mat.dispose();
      group.clear();
    },
  };
}
