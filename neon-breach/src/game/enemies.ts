import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { AudioEngine } from './audio';
import { pointBlocked, resolveCircle, sampleFlow, segmentBlocked, segmentSteer, spawnPointAround, updateFlowField } from './city';
import { WORLD } from './constants';
import type { Effects } from './effects';
import { clamp, damp, easeOutCubic, rand, randBell, raySphere, TAU } from './utils';

export type EnemyKind = 'drone' | 'sentinel' | 'stalker' | 'titan';

interface EnemyParts {
  core?: THREE.Mesh;
  rings?: THREE.Mesh[];
  head?: THREE.Object3D;
  visor?: THREE.Mesh;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  legL?: THREE.Object3D;
  legR?: THREE.Object3D;
  kneeL?: THREE.Object3D;
  kneeR?: THREE.Object3D;
  muzzles: THREE.Object3D[];
}

/** Per-kind coloured-pencil material set (shared for the manager's lifetime). */
interface KindMats {
  armor: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  accent: THREE.MeshBasicMaterial;
  visor: THREE.MeshBasicMaterial;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  group: THREE.Group;
  scaleRoot: THREE.Object3D;
  modelScale: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  state: 'spawning' | 'active' | 'dying';
  stateT: number;
  dyingT: number;
  hitBaseY: number;
  bodyY: number;
  bodyR: number;
  critY: number;
  critR: number;
  critFwd: number;
  radius: number;
  parts: EnemyParts;
  glowMat: THREE.MeshBasicMaterial;
  glowBase: [number, number, number];
  sprite: THREE.Sprite;
  chargeSprite: THREE.Sprite;
  chargeMat: THREE.SpriteMaterial;
  fxColor: THREE.Color;
  flash: number;
  telegraph: number;
  attackCd: number;
  shootCd: number;
  chargeT: number;
  slamCd: number;
  slamT: number;
  lungeT: number;
  armKick: number;
  strafeDir: number;
  strafeT: number;
  gait: number;
  lastStep: number;
  phase: number;
  speedMul: number;
  dmgMul: number;
  enraged: boolean;
  stunnedTimer: number;
}

export interface EnemyHost {
  hurtPlayer(amount: number, from: THREE.Vector3): void;
  onKilled(e: Enemy, crit: boolean): void;
  shake(amount: number): void;
}

interface Projectile {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  sprite: THREE.Sprite;
  spriteMat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  size: number;
  fxColor: THREE.Color;
}

const MAX_PROJECTILES = 64;
const MAX_ENEMIES = 26;

export class EnemyManager {
  private readonly scene: THREE.Scene;
  private readonly effects: Effects;
  private readonly audio: AudioEngine;
  private readonly host: EnemyHost;
  private readonly glowTex: THREE.Texture;

  readonly enemies: Enemy[] = [];
  private nextId = 1;
  private playerPos = new THREE.Vector3(WORLD.SPAWN_X, 0, WORLD.SPAWN_Z);
  private playerVel = new THREE.Vector3();
  private elapsed = 0;
  private flowTimer = 0;
  private readonly flowTmp = { x: 0, z: 0 };

  // shared assets
  private readonly kinds: Record<EnemyKind, KindMats>;
  private readonly dark: THREE.MeshStandardMaterial;
  private readonly glowProto: THREE.MeshBasicMaterial;
  private readonly geo: Record<string, THREE.BufferGeometry>;
  private readonly projGeo: THREE.BufferGeometry;
  private readonly projSpriteProto: THREE.SpriteMaterial;

  // projectile
  private readonly proj: Projectile[] = [];
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  private readonly fanOrigin = new THREE.Vector3();
  private readonly fanDir = new THREE.Vector3();
  private readonly flashWarm = new THREE.Color(2.35, 1.2, 0.36);
  private readonly flashPink = new THREE.Color(2.3, 0.42, 1.15);
  private readonly flashBlaze = new THREE.Color(2.65, 0.9, 0.28);
  private readonly titanBoltColor = new THREE.Color(2.45, 0.85, 0.3);

  constructor(scene: THREE.Scene, effects: Effects, audio: AudioEngine, glowTex: THREE.Texture, host: EnemyHost) {
    this.scene = scene;
    this.effects = effects;
    this.audio = audio;
    this.glowTex = glowTex;
    this.host = host;

    // Per-kind coloured-pencil bodies: bright, saturated armour with a soft same-hue
    // emissive anchor so the sketch pass gives flat colour fills even in shade.
    const paint = (color: number, emissive: number, emissiveIntensity: number) =>
      new THREE.MeshStandardMaterial({
        color,
        metalness: 0.14,
        roughness: 0.56,
        envMapIntensity: 0.5,
        emissive,
        emissiveIntensity,
      });
    const glow = (r: number, g: number, b: number) => {
      const m = new THREE.MeshBasicMaterial({ toneMapped: false });
      m.color.setRGB(r, g, b);
      return m;
    };
    this.kinds = {
      drone: {
        armor: paint(0xf2a024, 0x6b3200, 0.3), // warm gold
        trim: paint(0xd96a18, 0x521f00, 0.34), // deep orange
        accent: glow(2.15, 1.5, 0.38),
        visor: glow(2.8, 1.7, 0.45),
      },
      sentinel: {
        armor: paint(0xe23a68, 0x5c0c22, 0.34), // crimson-rose
        trim: paint(0xef5a7a, 0x5e0f24, 0.32), // bright rose
        accent: glow(2.4, 0.62, 1.0),
        visor: glow(2.85, 0.72, 0.95),
      },
      stalker: {
        armor: paint(0xd43a9e, 0x5a0a42, 0.34), // magenta
        trim: paint(0xb8349c, 0x460a3a, 0.36), // plum-magenta
        accent: glow(2.35, 0.55, 1.65),
        visor: glow(2.8, 0.55, 1.55),
      },
      titan: {
        armor: paint(0xd23a1c, 0x6a1404, 0.36), // deep red-orange
        trim: paint(0xf2801e, 0x6e3606, 0.34), // bright orange
        accent: glow(2.8, 1.45, 0.4), // blaze vents
        visor: glow(3.0, 1.15, 0.32),
      },
    };
    this.dark = new THREE.MeshStandardMaterial({ color: 0x120f1c, metalness: 0.7, roughness: 0.52, envMapIntensity: 0.6 });
    this.glowProto = new THREE.MeshBasicMaterial({ toneMapped: false });

    const rb = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r);
    this.geo = {
      // drone
      droneBody: new THREE.IcosahedronGeometry(0.3, 1),
      droneArmor: new THREE.TorusGeometry(0.37, 0.075, 8, 26),
      droneEye: new THREE.SphereGeometry(0.105, 14, 10),
      droneSocket: new THREE.CylinderGeometry(0.14, 0.17, 0.07, 14),
      droneRingA: new THREE.TorusGeometry(0.53, 0.03, 6, 36),
      droneRingB: new THREE.TorusGeometry(0.58, 0.05, 8, 28),
      droneFin: new THREE.BoxGeometry(0.05, 0.24, 0.32),
      droneThruster: new THREE.ConeGeometry(0.1, 0.26, 10),
      // stalker
      stalkerBody: rb(0.46, 0.3, 0.95, 0.09),
      stalkerPlate: rb(0.34, 0.1, 0.55, 0.04),
      stalkerSpine: rb(0.1, 0.12, 0.4, 0.03),
      stalkerBlade: new THREE.BoxGeometry(0.05, 0.1, 0.85),
      stalkerFin: new THREE.BoxGeometry(0.05, 0.28, 0.22),
      // walkers
      pelvis: rb(0.5, 0.22, 0.34, 0.05),
      torso: rb(0.74, 0.64, 0.46, 0.09),
      chestPlate: rb(0.52, 0.36, 0.1, 0.04),
      core: new THREE.SphereGeometry(0.1, 12, 10),
      coreRing: new THREE.TorusGeometry(0.16, 0.032, 8, 24),
      backpack: rb(0.4, 0.44, 0.22, 0.05),
      vent: new THREE.BoxGeometry(0.08, 0.22, 0.03),
      head: rb(0.36, 0.26, 0.38, 0.06),
      visor: new THREE.BoxGeometry(0.28, 0.075, 0.05),
      jaw: rb(0.24, 0.08, 0.1, 0.025),
      antenna: new THREE.BoxGeometry(0.03, 0.15, 0.03),
      horn: new THREE.BoxGeometry(0.05, 0.24, 0.05),
      shoulder: rb(0.28, 0.26, 0.4, 0.07),
      upperArm: rb(0.18, 0.44, 0.2, 0.05),
      elbow: new THREE.SphereGeometry(0.095, 10, 8),
      forearm: rb(0.15, 0.42, 0.18, 0.045),
      fist: rb(0.16, 0.14, 0.18, 0.04),
      cannonHousing: new THREE.CylinderGeometry(0.11, 0.13, 0.52, 12),
      cannonShroud: rb(0.24, 0.2, 0.3, 0.05),
      cannonBarrel: new THREE.CylinderGeometry(0.048, 0.055, 0.42, 10),
      cannonTip: new THREE.CylinderGeometry(0.062, 0.062, 0.035, 10),
      shoulderCannon: rb(0.26, 0.24, 0.5, 0.06),
      shoulderBarrel: new THREE.CylinderGeometry(0.06, 0.07, 0.5, 10),
      thigh: rb(0.23, 0.46, 0.27, 0.06),
      shin: rb(0.2, 0.44, 0.24, 0.05),
      foot: rb(0.25, 0.13, 0.42, 0.045),
    };

    // projectile pool
    this.projGeo = new THREE.IcosahedronGeometry(1, 1);
    this.projSpriteProto = new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
      const mesh = new THREE.Mesh(this.projGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      const spriteMat = this.projSpriteProto.clone();
      const sprite = new THREE.Sprite(spriteMat);
      sprite.visible = false;
      this.scene.add(mesh);
      this.scene.add(sprite);
      this.proj.push({
        active: false,
        mesh,
        mat,
        sprite,
        spriteMat,
        vel: new THREE.Vector3(),
        life: 0,
        damage: 0,
        size: 0.12,
        fxColor: new THREE.Color(2.4, 0.82, 0.34),
      });
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.state !== 'dying') n++;
    return n;
  }

  get titan(): Enemy | null {
    for (const e of this.enemies) if (e.kind === 'titan' && e.state !== 'dying') return e;
    return null;
  }

  clear(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.group);
      e.glowMat.dispose();
      (e.sprite.material as THREE.SpriteMaterial).dispose();
      e.chargeMat.dispose();
    }
    this.enemies.length = 0;
    for (const p of this.proj) {
      p.active = false;
      p.mesh.visible = false;
      p.sprite.visible = false;
    }
  }

  /** Releases manager-lifetime shared materials/geometries (per-enemy assets are freed by clear()). */
  dispose(): void {
    this.clear();
    for (const k of Object.values(this.kinds)) {
      k.armor.dispose();
      k.trim.dispose();
      k.accent.dispose();
      k.visor.dispose();
    }
    this.dark.dispose();
    this.glowProto.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
    for (const p of this.proj) {
      p.mat.dispose();
      p.spriteMat.dispose();
    }
    this.projGeo.dispose();
    this.projSpriteProto.dispose();
  }

  // ------------------------------------------------------------------ spawning

  private pickSpawnPoint(kind: EnemyKind): THREE.Vector3 {
    const minR = kind === 'titan' ? 9.5 : 11.5;
    const maxR = kind === 'titan' ? 15 : 24;
    const p = spawnPointAround(this.playerPos.x, this.playerPos.z, minR, maxR, kind === 'titan' ? 1.15 : 0.85);
    return new THREE.Vector3(p.x, 0, p.z);
  }

  spawn(kind: EnemyKind, hp: number, speedMul: number, dmgMul: number): Enemy | null {
    if (this.enemies.length >= MAX_ENEMIES) return null;
    const pos = this.pickSpawnPoint(kind);

    // Per-kind readability: gold drone, crimson-rose sentinel, magenta stalker, blaze titan.
    let glowRgb: [number, number, number];
    if (kind === 'drone') glowRgb = [2.6, 1.55, 0.38];
    else if (kind === 'sentinel') glowRgb = [2.6, 0.4, 0.95];
    else if (kind === 'stalker') glowRgb = [2.5, 0.48, 1.45];
    else glowRgb = [2.75, 1.0, 0.34];

    const fxColor = new THREE.Color(glowRgb[0], glowRgb[1], glowRgb[2]);
    const glowMat = this.glowProto.clone();
    glowMat.color.setRGB(glowRgb[0], glowRgb[1], glowRgb[2]);

    const group = new THREE.Group();
    group.position.copy(pos);
    this.scene.add(group);

    const spriteMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: new THREE.Color(fxColor.r * 0.56, fxColor.g * 0.56, fxColor.b * 0.56),
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    group.add(sprite);

    const chargeMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: new THREE.Color(fxColor.r * 0.95 + 0.06, fxColor.g * 0.95 + 0.06, fxColor.b * 0.95 + 0.06),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const chargeSprite = new THREE.Sprite(chargeMat);
    chargeSprite.visible = false;
    group.add(chargeSprite);

    const e: Enemy = {
      id: this.nextId++,
      kind,
      group,
      scaleRoot: group,
      modelScale: 1,
      pos,
      vel: new THREE.Vector3(),
      yaw: Math.atan2(this.playerPos.x - pos.x, this.playerPos.z - pos.z),
      hp,
      maxHp: hp,
      state: 'spawning',
      stateT: 0,
      dyingT: 0,
      hitBaseY: 0,
      bodyY: 0,
      bodyR: 0.6,
      critY: 0,
      critR: 0.3,
      critFwd: 0,
      radius: 0.6,
      parts: { muzzles: [] },
      glowMat,
      glowBase: glowRgb,
      sprite,
      chargeSprite,
      chargeMat,
      fxColor,
      flash: 0,
      telegraph: 0,
      attackCd: rand(0.4, 1.0),
      shootCd: rand(1.2, 2.2),
      chargeT: 0,
      slamCd: 2.5,
      slamT: 0,
      lungeT: 0,
      armKick: 0,
      strafeDir: Math.random() < 0.5 ? -1 : 1,
      strafeT: rand(1.4, 3.0),
      gait: rand(0, TAU),
      lastStep: 0,
      phase: rand(0, TAU),
      speedMul,
      dmgMul,
      enraged: false,
      stunnedTimer: 0,
    };
    group.rotation.y = e.yaw;

    if (kind === 'drone') this.buildDrone(e);
    else if (kind === 'stalker') this.buildStalker(e);
    else if (kind === 'sentinel') this.buildWalker(e, 1.0, false);
    else this.buildWalker(e, 1.9, true);

    this.enemies.push(e);

    // portal effect
    const portalPos = this.tmpA.set(pos.x, 0, pos.z);
    this.effects.portal(portalPos, fxColor, kind === 'titan');
    this.audio.spawnPortal();
    return e;
  }

  // ------------------------------------------------------------------ model builders

  private mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, cast = true): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = cast;
    parent.add(m);
    return m;
  }

  private buildDrone(e: Enemy): void {
    const g = e.group;
    e.scaleRoot = g;
    e.modelScale = 1;
    e.bodyY = 0;
    e.bodyR = 0.64;
    e.critY = 0;
    e.critR = 0.32;
    e.critFwd = 0;
    e.radius = 0.58;

    const K = this.kinds.drone;
    this.mesh(g, this.geo.droneBody!, K.trim, 0, 0, 0, 0, 0, 0, false);
    this.mesh(g, this.geo.droneArmor!, K.armor, 0, 0, 0, Math.PI / 2, 0, 0, true);
    this.mesh(g, this.geo.droneSocket!, K.trim, 0, 0, 0.2, Math.PI / 2, 0, 0, false);
    const eye = this.mesh(g, this.geo.droneEye!, e.glowMat, 0, 0, 0.255, 0, 0, 0, false);
    e.parts.core = eye;

    const ringA = this.mesh(g, this.geo.droneRingA!, K.accent, 0, 0, 0, Math.PI / 2, 0, 0, false);
    const ringB = this.mesh(g, this.geo.droneRingB!, K.trim, 0, 0, 0, Math.PI / 2, 0, 0, true);
    e.parts.rings = [ringA, ringB];

    this.mesh(g, this.geo.droneFin!, K.armor, 0.47, 0.06, -0.1, 0, 0, -0.42, true);
    this.mesh(g, this.geo.droneFin!, K.armor, -0.47, 0.06, -0.1, 0, 0, 0.42, true);
    this.mesh(g, this.geo.droneThruster!, e.glowMat, 0, -0.42, 0, Math.PI, 0, 0, false);

    e.sprite.scale.setScalar(2.15);
    e.sprite.position.set(0, -0.05, 0);
  }

  private buildStalker(e: Enemy): void {
    const g = e.group;
    e.scaleRoot = g;
    e.modelScale = 1;
    e.bodyY = 0;
    e.bodyR = 0.66;
    e.critY = 0;
    e.critR = 0.3;
    e.critFwd = 0.42;
    e.radius = 0.56;

    const K = this.kinds.stalker;
    this.mesh(g, this.geo.stalkerBody!, K.trim, 0, 0, 0, 0, 0, 0, true);
    this.mesh(g, this.geo.stalkerPlate!, K.armor, 0, 0.14, -0.06, 0, 0, 0, true);
    this.mesh(g, this.geo.stalkerSpine!, K.accent, 0, 0.24, -0.14, 0, 0, 0, false);
    const eye = this.mesh(g, this.geo.droneEye!, e.glowMat, 0, 0.02, 0.45, 0, 0, 0, false);
    eye.scale.setScalar(0.78);
    e.parts.core = eye;
    // Swept blade wings
    for (const side of [-1, 1]) {
      this.mesh(g, this.geo.stalkerBlade!, K.trim, side * 0.34, 0.02, -0.05, 0, side * -0.35, side * 0.35, true);
      this.mesh(g, this.geo.stalkerBlade!, K.armor, side * 0.43, -0.07, -0.22, 0, side * -0.55, side * -0.18, true);
      this.mesh(g, this.geo.stalkerFin!, K.accent, side * 0.19, 0.12, -0.42, 0.35, 0, side * -0.5, true);
    }
    this.mesh(g, this.geo.droneThruster!, e.glowMat, 0, 0.0, -0.56, -Math.PI / 2, 0, 0, false);

    e.sprite.scale.setScalar(2.25);
    e.sprite.position.set(0, 0, 0);
    g.add(e.chargeSprite);
    e.chargeSprite.position.set(0, 0.02, 0.52);
    e.chargeSprite.scale.setScalar(1.05);
  }

  private buildWalker(e: Enemy, s: number, heavy: boolean): void {
    const g = e.group;
    const model = new THREE.Group();
    model.scale.setScalar(s);
    g.add(model);
    e.scaleRoot = model;
    e.modelScale = s;
    e.parts.muzzles = [];

    const K = this.kinds[heavy ? 'titan' : 'sentinel'];
    const A = K.armor;
    const T = K.trim;
    const D = this.dark;
    const gm = e.glowMat;
    const geo = this.geo;
    const add = (parent: THREE.Object3D, key: string, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, cast = true) =>
      this.mesh(parent, geo[key]!, mat, x, y, z, rx, ry, rz, cast);

    // hip block + torso
    add(model, 'pelvis', D, 0, 0.98, 0);
    add(model, 'torso', A, 0, 1.42, 0);
    add(model, 'chestPlate', T, 0, 1.47, 0.235, 0.05);
    add(model, 'coreRing', D, 0, 1.46, 0.3, 0, 0, 0, false);
    e.parts.core = add(model, 'core', gm, 0, 1.46, 0.305, 0, 0, 0, false);
    add(model, 'backpack', T, 0, 1.44, -0.31);
    const ventMat = heavy ? K.accent : gm;
    add(model, 'vent', ventMat, 0.11, 1.46, -0.43, 0, 0, 0, false);
    add(model, 'vent', ventMat, -0.11, 1.46, -0.43, 0, 0, 0, false);

    // neck + head
    const head = new THREE.Group();
    head.position.set(0, 1.84, 0.02);
    model.add(head);
    add(head, 'head', A, 0, 0.1, 0);
    e.parts.visor = add(head, 'visor', K.visor, 0, 0.11, 0.19, 0, 0, 0, false);
    add(head, 'jaw', T, 0, -0.015, 0.15);
    add(head, 'antenna', T, 0.13, 0.27, -0.06, 0, 0, 0, false);
    if (heavy) {
      add(head, 'horn', T, 0.2, 0.27, 0.0, 0, 0, -0.38, false);
      add(head, 'horn', T, -0.2, 0.27, 0.0, 0, 0, 0.38, false);
    }
    e.parts.head = head;

    // shoulders + bright accent stripes so walkers read at range
    add(model, 'shoulder', A, 0.54, 1.69, 0);
    add(model, 'shoulder', A, -0.54, 1.69, 0);
    add(model, 'visor', K.accent, 0.54, 1.72, 0.205, 0, 0, 0, false);
    add(model, 'visor', K.accent, -0.54, 1.72, 0.205, 0, 0, 0, false);

    // left arm
    const armL = new THREE.Group();
    armL.position.set(-0.55, 1.63, 0);
    model.add(armL);
    add(armL, 'upperArm', A, 0, -0.2, 0);
    this.mesh(armL, geo.elbow!, D, 0, -0.43, 0, 0, 0, 0, false);
    add(armL, 'forearm', T, 0, -0.62, 0.035, -0.16);
    add(armL, 'fist', D, 0, -0.85, 0.09);
    e.parts.armL = armL;

    // right arm: plasma cannon
    const armR = new THREE.Group();
    armR.position.set(0.55, 1.63, 0);
    model.add(armR);
    add(armR, 'upperArm', A, 0, -0.19, 0);
    add(armR, 'cannonShroud', T, 0, -0.4, 0.1);
    this.mesh(armR, geo.cannonHousing!, D, 0, -0.42, 0.22, Math.PI / 2, 0, 0, true);
    this.mesh(armR, geo.cannonBarrel!, D, 0, -0.42, 0.62, Math.PI / 2, 0, 0, false);
    this.mesh(armR, geo.cannonTip!, gm, 0, -0.42, 0.815, Math.PI / 2, 0, 0, false);
    const armMuzzle = new THREE.Object3D();
    armMuzzle.position.set(0, -0.42, 0.88);
    armR.add(armMuzzle);
    e.parts.armR = armR;
    e.parts.muzzles.push(armMuzzle);

    if (heavy) {
      // twin shoulder cannons
      for (const side of [-1, 1]) {
        const cg = new THREE.Group();
        cg.position.set(side * 0.6, 1.98, 0.1);
        model.add(cg);
        add(cg, 'shoulderCannon', A, 0, 0, 0);
        this.mesh(cg, geo.shoulderBarrel!, T, 0, 0, 0.38, Math.PI / 2, 0, 0, true);
        this.mesh(cg, geo.cannonTip!, gm, 0, 0, 0.62, Math.PI / 2, 0, 0, false);
        const mz = new THREE.Object3D();
        mz.position.set(0, 0, 0.68);
        cg.add(mz);
        e.parts.muzzles.push(mz);
      }
      // heavy knee guards
      add(model, 'horn', T, 0.2, 0.72, 0.15, 0.3, 0, 0.2, false);
      add(model, 'horn', T, -0.2, 0.72, 0.15, 0.3, 0, -0.2, false);
    }

    // legs
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.2, 0.95, 0);
      model.add(hip);
      add(hip, 'thigh', A, 0, -0.22, 0);
      add(hip, 'vent', K.accent, side * 0.13, -0.2, 0.02, 0, Math.PI / 2, 0, false);
      const knee = new THREE.Group();
      knee.position.set(0, -0.45, 0);
      hip.add(knee);
      add(knee, 'shin', T, 0, -0.2, 0);
      add(knee, 'foot', D, 0, -0.42, 0.07);
      if (side < 0) {
        e.parts.legL = hip;
        e.parts.kneeL = knee;
      } else {
        e.parts.legR = hip;
        e.parts.kneeR = knee;
      }
    }

    // hit spheres (base units * scale)
    e.bodyY = 1.08 * s;
    e.bodyR = 0.74 * s;
    e.critY = 1.95 * s;
    e.critR = (heavy ? 0.3 : 0.27) * s;
    e.critFwd = 0.08 * s;
    e.radius = (heavy ? 0.95 : 0.62) * s;

    e.sprite.scale.setScalar(heavy ? 5.6 : 2.95);
    e.sprite.position.set(0, 1.3 * s, 0);

    // Main muzzle anchor for charge glow (first = arm cannon for walkers)
    const mainMuzzle = heavy ? e.parts.muzzles[2]! : e.parts.muzzles[0]!;
    mainMuzzle.add(e.chargeSprite);
    e.chargeSprite.scale.setScalar(heavy ? 2.7 : 1.4);

    // Update matrix so muzzle world positions are valid right away.
    g.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ combat API

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, exclude?: Set<Enemy>): { enemy: Enemy; t: number; crit: boolean; point: THREE.Vector3 } | null {
    let bestT = maxDist;
    let bestEnemy: Enemy | null = null;
    let bestCrit = false;
    for (const e of this.enemies) {
      if (e.state === 'dying' || e.state === 'spawning') continue;
      if (exclude && exclude.has(e)) continue;
      const baseY = e.hitBaseY;
      const body = this.tmpA.set(e.pos.x, baseY + e.bodyY, e.pos.z);
      const tb = raySphere(origin, dir, body, e.bodyR);
      const crit = this.tmpB.set(
        e.pos.x + Math.sin(e.yaw) * e.critFwd,
        baseY + e.critY,
        e.pos.z + Math.cos(e.yaw) * e.critFwd,
      );
      const tc = raySphere(origin, dir, crit, e.critR);
      let t = -1;
      let isCrit = false;
      if (tc > 0 && (tb < 0 || tc <= tb + 0.9)) {
        t = tc;
        isCrit = true;
      } else if (tb > 0) {
        t = tb;
      }
      if (t > 0 && t < bestT) {
        bestT = t;
        bestEnemy = e;
        bestCrit = isCrit;
      }
    }
    if (!bestEnemy) return null;
    const point = new THREE.Vector3().copy(origin).addScaledVector(dir, bestT);
    return { enemy: bestEnemy, t: bestT, crit: bestCrit, point };
  }

  damage(e: Enemy, amount: number, crit: boolean): boolean {
    if (e.state === 'dying' || e.state === 'spawning') return false;
    e.hp -= amount;
    e.flash = 1;
    // small knockback from the hit
    if (e.kind !== 'titan') {
      e.vel.x *= 0.86;
      e.vel.z *= 0.86;
    }
    if (e.hp <= 0) {
      this.kill(e, crit);
    }
    return true;
  }

  private kill(e: Enemy, crit: boolean): void {
    e.hp = 0;
    e.state = 'dying';
    e.dyingT = 0;
    e.chargeT = 0;
    e.slamT = 0;
    e.telegraph = 0;
    e.chargeSprite.visible = false;
    const isTitan = e.kind === 'titan';
    const baseY = e.hitBaseY;
    const fxPos = this.tmpC.set(e.pos.x, baseY + (isTitan ? 2.2 : e.kind === 'drone' ? 0 : e.kind === 'stalker' ? 1.1 : 1.2), e.pos.z);
    if (isTitan) {
      this.effects.explode(fxPos, 2.4, e.fxColor, true);
      this.effects.shockwave(this.tmpA.set(e.pos.x, 0, e.pos.z), e.fxColor, 12);
      this.audio.kill(true);
      this.host.shake(1.1);
    } else {
      this.effects.explode(fxPos, e.kind === 'sentinel' ? 1.25 : e.kind === 'stalker' ? 1.05 : 0.95, e.fxColor, false);
      this.audio.kill(false);
      if (e.kind === 'sentinel') this.host.shake(0.25);
    }
    this.host.onKilled(e, crit);
  }

  private spawnProjectile(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    damage: number,
    fxColor: THREE.Color,
    size: number,
    spriteScale: number,
  ): void {
    const slot = this.proj.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.life = 3.6;
    slot.damage = damage;
    slot.size = size;
    slot.fxColor.copy(fxColor);
    slot.vel.copy(dir).multiplyScalar(speed);
    slot.mesh.position.copy(origin);
    slot.mesh.scale.setScalar(size);
    slot.mat.color.setRGB(fxColor.r + 0.1, fxColor.g + 0.1, fxColor.b + 0.1);
    slot.mesh.visible = true;
    slot.sprite.position.copy(origin);
    slot.sprite.scale.setScalar(spriteScale);
    slot.spriteMat.color.setRGB(fxColor.r, fxColor.g, fxColor.b);
    slot.spriteMat.opacity = 0.95;
    slot.sprite.visible = true;
  }

  private fireBolt(e: Enemy, muzzle: THREE.Object3D, target: THREE.Vector3, speed: number, damage: number, spread: number, size: number): void {
    const origin = muzzle.getWorldPosition(this.tmpA);
    const dir = this.tmpB.copy(target).sub(origin);
    const len = dir.length() || 1;
    dir.divideScalar(len);
    dir.x += randBell() * spread;
    dir.y += randBell() * spread * 0.7;
    dir.z += randBell() * spread;
    dir.normalize();
    this.spawnProjectile(origin, dir, speed, damage, e.fxColor, size, size * 9.5);
    this.effects.flash(origin, this.flashWarm, 0.9, 0.07);
    this.audio.enemyShoot();
  }

  // ------------------------------------------------------------------ update

  update(dt: number, elapsed: number, playerFeet: THREE.Vector3, playerVel: THREE.Vector3): void {
    this.elapsed = elapsed;
    this.playerPos.copy(playerFeet);
    this.playerVel.copy(playerVel);

    const px = playerFeet.x;
    const pz = playerFeet.z;
    const chestY = playerFeet.y + 1.15;
    this.flowTimer -= dt;
    if (this.flowTimer <= 0) {
      this.flowTimer = 0.2;
      updateFlowField(px, pz);
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      e.flash = Math.max(0, e.flash - dt * 6.5);
      e.lungeT = Math.max(0, e.lungeT - dt * 4.5);
      e.armKick = Math.max(0, e.armKick - dt * 6);

      // ------------------------------------------------------------ dying
      if (e.state === 'dying') {
        e.dyingT += dt;
        const t = clamp(e.dyingT / 0.42, 0, 1);
        const k = 1 - t;
        e.scaleRoot.scale.set(e.modelScale * (1 + t * 0.18), e.modelScale * Math.max(0.02, k * k), e.modelScale * (1 + t * 0.18));
        e.scaleRoot.rotation.x += dt * 2.2;
        e.group.position.y = e.kind === 'drone' || e.kind === 'stalker' ? e.group.position.y - dt * 1.5 : 0;
        const s = 1 - t;
        (e.sprite.material as THREE.SpriteMaterial).opacity = 0.62 * s;
        if (e.dyingT >= 0.42) {
          this.scene.remove(e.group);
          e.glowMat.dispose();
          (e.sprite.material as THREE.SpriteMaterial).dispose();
          e.chargeMat.dispose();
          this.enemies.splice(i, 1);
        }
        continue;
      }

      // ------------------------------------------------------------ spawning
      if (e.state === 'spawning') {
        e.stateT += dt;
        const k = easeOutCubic(clamp(e.stateT / 0.42, 0, 1));
        const base = e.modelScale;
        e.scaleRoot.scale.setScalar(Math.max(0.02, base * (0.08 + 0.92 * k)));
        const glowK = Math.min(2.0, 1 + (1 - k) * 1.4 + Math.sin(e.stateT * 30) * 0.25 * (1 - k));
        e.glowMat.color.setRGB(e.glowBase[0] * glowK, e.glowBase[1] * glowK, e.glowBase[2] * glowK);
        (e.sprite.material as THREE.SpriteMaterial).opacity = 0.25 + 0.55 * k;
        if (e.kind === 'drone' || e.kind === 'stalker') {
          e.hitBaseY = (e.kind === 'drone' ? 1.55 : 1.15) + Math.sin(elapsed * 2.2 + e.phase) * 0.2;
          e.group.position.set(e.pos.x, e.hitBaseY, e.pos.z);
          e.group.lookAt(px, e.hitBaseY, pz);
        } else {
          e.hitBaseY = 0;
          e.group.position.set(e.pos.x, 0, e.pos.z);
        }
        if (e.stateT >= 0.72) {
          e.state = 'active';
          e.stateT = 0;
          e.scaleRoot.scale.setScalar(base);
        }
        continue;
      }

      // ------------------------------------------------------------ active
      const dx = px - e.pos.x;
      const dz = pz - e.pos.z;
      const dist = Math.hypot(dx, dz) || 0.0001;
      const nx = dx / dist;
      const nz = dz / dist;
      const speedMul = e.speedMul * (e.enraged ? 1.35 : 1);
      const steer = segmentSteer(e.pos.x, e.pos.z, px, pz);
      const blocked = steer.blocked;
      let stX = steer.nx;
      let stZ = steer.nz;
      if (blocked) {
        if (sampleFlow(e.pos.x, e.pos.z, this.flowTmp)) {
          stX = this.flowTmp.x;
          stZ = this.flowTmp.z;
        }
        if (e.strafeT < 1.1) e.strafeT = 1.1;
      }

      e.strafeT -= dt;
      if (e.strafeT <= 0) {
        e.strafeT = rand(1.6, 3.4);
        e.strafeDir = Math.random() < 0.5 ? -1 : 1;
      }

      if (e.kind === 'drone') {
        // hover
        const targetY = 1.5 + Math.sin(elapsed * 2.3 + e.phase) * 0.24;
        e.hitBaseY = damp(e.hitBaseY, targetY, 6, dt);

        const approach = dist > 2.4 ? 1 : dist < 1.5 ? -0.7 : 0.1;
        const strafeAmt = 0.62;
        const mvx = blocked ? stX : nx * approach + -nz * e.strafeDir * strafeAmt;
        const mvz = blocked ? stZ : nz * approach + nx * e.strafeDir * strafeAmt;
        const vx = mvx * 5.0 * speedMul;
        const vz = mvz * 5.0 * speedMul;
        e.vel.x = damp(e.vel.x, vx, 3.2, dt);
        e.vel.z = damp(e.vel.z, vz, 3.2, dt);
        e.pos.x += e.vel.x * dt;
        e.pos.z += e.vel.z * dt;
        resolveCircle(e.pos, e.radius);

        e.group.position.set(e.pos.x, e.hitBaseY + Math.sin(elapsed * 5 + e.phase) * 0.03, e.pos.z);
        e.group.lookAt(px, e.hitBaseY, pz);
        e.group.rotation.z += Math.sin(elapsed * 2.6 + e.phase) * 0.16;

        // spin rings
        const rings = e.parts.rings!;
        rings[0]!.rotation.set(Math.PI / 2 + Math.sin(elapsed * 2.0 + e.phase) * 0.42, elapsed * 2.6 + e.phase, 0);
        rings[1]!.rotation.set(Math.PI / 2, -elapsed * 1.7 + e.phase, Math.sin(elapsed * 1.3 + e.phase) * 0.4);

        // zap attack
        e.attackCd -= dt;
        const reach = 2.75;
        if (dist < reach && Math.abs(e.hitBaseY - (playerFeet.y + 1.2)) < 2.2 && e.attackCd <= 0) {
          e.attackCd = 1.05;
          e.lungeT = 1;
          const dmg = 9 * e.dmgMul;
          this.host.hurtPlayer(dmg, e.pos);
          this.audio.zap();
          const fx = this.tmpA.set(e.pos.x, e.hitBaseY, e.pos.z);
          this.effects.ring(fx, e.fxColor, { from: 0.2, to: 1.4, life: 0.22, strength: 1.1, vertical: true, face: this.tmpC.set(px, chestY, pz) });
          this.effects.flash(fx, this.flashWarm, 1.1, 0.1);
          // recoil away from the player
          e.vel.x -= nx * 5.5;
          e.vel.z -= nz * 5.5;
        }
        // lunge scale pulse
        const lunge = 1 + e.lungeT * 0.18;
        e.scaleRoot.scale.set(lunge, lunge, lunge);
        this.updateGlow(e, 1);
        continue;
      }

      if (e.kind === 'stalker') {
        const targetY = 1.15 + Math.sin(elapsed * 2.8 + e.phase) * 0.16;
        e.hitBaseY = damp(e.hitBaseY, targetY, 7, dt);
        e.slamCd -= dt;
        e.attackCd -= dt;
        e.yaw = Math.atan2(dx, dz);
        let vx = 0;
        let vz = 0;
        if (e.slamT > 0) {
          // committed lunge
          e.slamT -= dt;
          const lungeSpeed = 13.5 * Math.max(0.8, speedMul);
          vx = nx * lungeSpeed;
          vz = nz * lungeSpeed;
          e.telegraph = 1;
          if (dist < 1.95 && Math.abs(e.hitBaseY - (playerFeet.y + 1.15)) < 2.2 && e.attackCd <= 0) {
            e.attackCd = 0.6;
            this.host.hurtPlayer(15 * e.dmgMul, e.pos);
            this.audio.zap();
            const fx = this.tmpA.set(e.pos.x + nx * 0.6, e.hitBaseY, e.pos.z + nz * 0.6);
            this.effects.flash(fx, this.flashPink, 1.3, 0.12);
            e.vel.x = -nx * 6;
            e.vel.z = -nz * 6;
            e.slamT = 0;
          }
          if (e.slamT <= 0) {
            e.telegraph = 0;
            e.slamCd = rand(1.7, 2.6) / Math.max(0.8, speedMul);
          }
        } else if (e.chargeT > 0) {
          // wind-up telegraph
          e.chargeT -= dt;
          e.telegraph = clamp(1 - e.chargeT / 0.42, 0, 1);
          vx = nx * 2.0;
          vz = nz * 2.0;
          if (e.chargeT <= 0) {
            e.telegraph = 0;
            e.slamT = 0.34;
            e.lungeT = 1;
            this.audio.enemyShoot();
          }
        } else {
          // orbit at mid range
          const want = 5.0;
          const approach = dist > want + 1.2 ? 0.9 : dist < want - 1.2 ? -0.7 : 0.08;
          const sp = 5.4 * speedMul;
          vx = (blocked ? stX : nx * approach + -nz * e.strafeDir * 0.95) * sp;
          vz = (blocked ? stZ : nz * approach + nx * e.strafeDir * 0.95) * sp;
          if (e.slamCd <= 0 && dist < 9.5 && dist > 1.2 && !blocked) e.chargeT = 0.42;
        }
        const accel = e.slamT > 0 ? 18 : 4.5;
        e.vel.x = damp(e.vel.x, vx, accel, dt);
        e.vel.z = damp(e.vel.z, vz, accel, dt);
        e.pos.x += e.vel.x * dt;
        e.pos.z += e.vel.z * dt;
        resolveCircle(e.pos, e.radius);
        e.group.position.set(e.pos.x, e.hitBaseY + Math.sin(elapsed * 6 + e.phase) * 0.03, e.pos.z);
        const roll = Math.sin(elapsed * 3.1 + e.phase) * 0.15 + (e.slamT > 0 ? 0 : e.strafeDir * 0.24);
        e.group.rotation.set(e.slamT > 0 ? -0.18 : 0, e.yaw, roll);
        const pulse = 1 + e.lungeT * 0.2 + e.telegraph * 0.08;
        e.scaleRoot.scale.set(pulse, pulse, pulse * (1 + e.lungeT * 0.16));
        if (e.chargeT > 0 || e.slamT > 0) {
          e.chargeSprite.visible = true;
          e.chargeMat.opacity = (0.45 + e.telegraph * 0.6) * 0.98;
          e.chargeSprite.scale.setScalar(1.0 + e.telegraph * 0.95);
        } else if (e.chargeSprite.visible) {
          e.chargeSprite.visible = false;
        }
        this.updateGlow(e, 1 + e.telegraph * 0.8);
        continue;
      }

      // ------------------------------------------------------------ walkers (sentinel + titan)
      const heavy = e.kind === 'titan';
      const baseSpeed = heavy ? 1.75 : 2.65;

      // enrage titan at low health
      if (heavy && !e.enraged && e.hp < e.maxHp * 0.35) {
        e.enraged = true;
        this.host.shake(0.5);
        this.audio.waveStart();
      }

      // face the player
      const targetYaw = Math.atan2(dx, dz);
      let dyaw = targetYaw - e.yaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      e.yaw += dyaw * Math.min(1, dt * (heavy ? 2.6 : 5.5));
      e.group.rotation.y = e.yaw;

      // movement
      const keepFar = heavy ? 11.5 : 11;
      const keepNear = heavy ? 5.2 : 6.2;
      const charging = e.chargeT > 0 || e.slamT > 0;
      let fwd = dist > keepFar ? 1 : dist < keepNear ? -0.9 : 0;
      if (charging) fwd *= 0.25;
      const strafeWeight = heavy ? 0.35 : 0.8;
      const wfwd = blocked ? Math.max(0.65, fwd) : fwd;
      const wStrafe = blocked ? 0.12 : strafeWeight;
      const vx = ((blocked ? stX : nx) * wfwd + -nz * e.strafeDir * wStrafe) * baseSpeed * speedMul;
      const vz = ((blocked ? stZ : nz) * wfwd + nx * e.strafeDir * wStrafe) * baseSpeed * speedMul;
      e.vel.x = damp(e.vel.x, vx, heavy ? 3.5 : 5, dt);
      e.vel.z = damp(e.vel.z, vz, heavy ? 3.5 : 5, dt);
      e.pos.x += e.vel.x * dt;
      e.pos.z += e.vel.z * dt;
      resolveCircle(e.pos, e.radius);
      e.hitBaseY = 0;
      e.group.position.set(e.pos.x, 0, e.pos.z);

      // gait + parts
      const spd = Math.hypot(e.vel.x, e.vel.z);
      const gaitAmt = clamp(spd / (baseSpeed * speedMul), 0, 1);
      e.gait += dt * (heavy ? 2.4 + spd * 1.7 : 3.2 + spd * 2.4);
      const swing = Math.sin(e.gait) * (heavy ? 0.42 : 0.55) * gaitAmt;
      const legL = e.parts.legL!;
      const legR = e.parts.legR!;
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      e.parts.kneeL!.rotation.x = Math.max(0, -Math.sin(e.gait)) * (heavy ? 0.5 : 0.7) * gaitAmt;
      e.parts.kneeR!.rotation.x = Math.max(0, Math.sin(e.gait)) * (heavy ? 0.5 : 0.7) * gaitAmt;

      const breath = Math.sin(elapsed * 1.7 + e.phase) * 0.02;
      const bodyBob = Math.abs(Math.sin(e.gait)) * (heavy ? 0.07 : 0.045) * gaitAmt;
      const model = e.scaleRoot;
      model.position.y = bodyBob;
      model.rotation.x = charging ? (e.slamT > 0 ? -0.1 : -0.05) : 0;
      model.rotation.z = Math.sin(e.gait) * 0.025 * gaitAmt;

      // arm poses
      const armL = e.parts.armL!;
      const armR = e.parts.armR!;
      armL.rotation.x = -0.12 - swing * 0.7 + breath;
      armL.rotation.z = -0.06;
      armR.rotation.x = -0.12 + swing * 0.55 - e.armKick * 0.45 - (e.chargeT > 0 ? 0.06 : 0) + breath * 0.6;
      if (e.slamT > 0) {
        // raise the left arm high before the slam
        const k = clamp(1 - e.slamT / 0.55, 0, 1);
        armL.rotation.x = -0.1 - k * 2.4;
      }
      // head aims at the player
      const head = e.parts.head!;
      head.rotation.x = clamp(-Math.atan2(chestY - (1.95 * e.modelScale), dist), -0.5, 0.5) * 0.7;
      head.rotation.y = clamp(dyaw, -0.5, 0.5) * 0.5;

      // heavy footsteps
      if (heavy) {
        const stepIndex = Math.floor(e.gait / Math.PI);
        if (stepIndex !== e.lastStep) {
          e.lastStep = stepIndex;
          if (gaitAmt > 0.2 && dist < 18) {
            this.audio.land();
            this.host.shake(0.16 * (1 - dist / 22));
          }
        }
      }

      // ------------------------------------------------------------ attacks
      e.attackCd -= dt;
      e.shootCd -= dt;
      e.slamCd -= dt;

      // melee swipe
      const meleeRange = heavy ? 3.6 : 2.2;
      if (dist < meleeRange && e.attackCd <= 0 && e.slamT <= 0) {
        e.attackCd = heavy ? 1.6 : 1.15;
        e.armKick = 1;
        const dmg = (heavy ? 18 : 12) * e.dmgMul;
        this.host.hurtPlayer(dmg, e.pos);
        this.audio.zap();
        this.effects.flash(
          this.tmpA.set(e.pos.x + nx * 1.0, 1.3 * e.modelScale, e.pos.z + nz * 1.0),
          heavy ? this.flashBlaze : this.flashWarm,
          heavy ? 2.2 : 1.1,
          0.12,
        );
      }

      if (heavy) {
        // --- boss slam
        if (e.slamT > 0) {
          e.slamT -= dt;
          e.telegraph = clamp(1 - e.slamT / 0.55, 0, 1);
          if (e.slamT <= 0) {
            e.telegraph = 0;
            e.slamCd = 3.4;
            e.armKick = 1;
            const fxFloor = this.tmpA.set(e.pos.x, 0.15, e.pos.z);
            this.effects.shockwave(fxFloor, e.fxColor, 9.5);
            this.audio.kill(true);
            this.host.shake(0.85);
            if (dist < 7.2 && playerFeet.y < 0.9) {
              this.host.hurtPlayer(24 * e.dmgMul, e.pos);
            }
          }
        } else if (e.slamCd <= 0 && dist < 5.0 && e.chargeT <= 0) {
          e.slamT = 0.55;
        }

        // --- fan volley
        if (e.chargeT > 0) {
          e.chargeT -= dt;
          e.telegraph = clamp(1 - e.chargeT / 0.5, 0, 1);
          if (e.chargeT <= 0) {
            e.telegraph = 0;
            e.armKick = 1;
            e.shootCd = rand(2.4, 3.1) / speedMul;
            const target = this.tmpC.set(px + this.playerVel.x * 0.18, chestY, pz + this.playerVel.z * 0.18);
            const muzzles = e.parts.muzzles;
            const shoulderL = muzzles[0]!;
            const shoulderR = muzzles[1]!;
            const base = shoulderL.getWorldPosition(this.tmpA);
            const baseDir = this.tmpB.copy(target).sub(base).normalize();
            const fan = 5;
            for (let k = 0; k < fan; k++) {
              const ang = (k - (fan - 1) / 2) * 0.115;
              const cs = Math.cos(ang);
              const sn = Math.sin(ang);
              // rotate around Y
              const dir = this.fanDir.set(baseDir.x * cs - baseDir.z * sn, baseDir.y, baseDir.x * sn + baseDir.z * cs);
              const mz = k % 2 === 0 ? shoulderL : shoulderR;
              const origin = mz.getWorldPosition(this.fanOrigin);
              dir.x += randBell() * 0.012;
              dir.normalize();
              this.spawnProjectile(origin, dir, 13.5, 13 * e.dmgMul, this.titanBoltColor, 0.16, 1.75);
            }
            this.effects.flash(base, this.flashBlaze, 2.4, 0.12);
            this.audio.enemyShoot();
          }
        } else if (e.shootCd <= 0 && e.slamT <= 0 && !segmentBlocked(e.pos.x, e.pos.z, px, pz, 0.2)) {
          e.chargeT = 0.5;
        }
      } else {
        // --- sentinel plasma bolt
        if (e.chargeT > 0) {
          e.chargeT -= dt;
          e.telegraph = clamp(1 - e.chargeT / 0.36, 0, 1);
          if (e.chargeT <= 0) {
            e.telegraph = 0;
            e.armKick = 1;
            e.shootCd = rand(1.45, 2.25) / speedMul;
            const target = this.tmpC.set(px + this.playerVel.x * 0.2, chestY + rand(-0.15, 0.1), pz + this.playerVel.z * 0.2);
            this.fireBolt(e, e.parts.muzzles[0]!, target, 15.5, 10 * e.dmgMul, 0.032, 0.115);
          }
        } else if (e.shootCd <= 0 && e.slamT <= 0 && dist < 30 && !segmentBlocked(e.pos.x, e.pos.z, px, pz, 0.2)) {
          e.chargeT = 0.36;
        }
      }

      // charge glow sprite
      if (e.telegraph > 0.02) {
        e.chargeSprite.visible = true;
        e.chargeMat.opacity = e.telegraph * 0.98;
        const cs = (heavy ? 1.8 : 1.0) * (0.5 + e.telegraph * 0.9);
        e.chargeSprite.scale.setScalar(cs);
      } else if (e.chargeSprite.visible) {
        e.chargeSprite.visible = false;
      }

      this.updateGlow(e, 1);
    }

    // separation between active enemies
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i]!;
      if (a.state !== 'active') continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j]!;
        if (b.state !== 'active') continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        const minD = a.radius + b.radius;
        if (d > 0.001 && d < minD) {
          const push = (minD - d) * 0.5;
          const ux = dx / d;
          const uz = dz / d;
          const aFix = a.kind === 'titan' ? 0 : b.kind === 'titan' ? 1 : 0.5;
          const bFix = b.kind === 'titan' ? 0 : a.kind === 'titan' ? 1 : 0.5;
          a.pos.x -= ux * push * 2 * aFix;
          a.pos.z -= uz * push * 2 * aFix;
          b.pos.x += ux * push * 2 * bFix;
          b.pos.z += uz * push * 2 * bFix;
        }
      }
    }

    for (const e of this.enemies) {
      if (e.state === 'active') resolveCircle(e.pos, e.radius);
    }

    this.updateProjectiles(dt, playerFeet);
  }

  private updateGlow(e: Enemy, mul: number): void {
    const k = Math.min(
      2.2,
      mul * (1 + e.flash * 2.0 + e.telegraph * 1.1 + (e.enraged ? 0.45 : 0)) * (0.92 + 0.08 * Math.sin(this.elapsed * 6 + e.phase)),
    );
    e.glowMat.color.setRGB(e.glowBase[0] * k, e.glowBase[1] * k, e.glowBase[2] * k);
  }

  private updateProjectiles(dt: number, playerFeet: THREE.Vector3): void {
    const px = playerFeet.x;
    const py = playerFeet.y;
    const pz = playerFeet.z;
    for (const p of this.proj) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        p.sprite.visible = false;
        continue;
      }
      const m = p.mesh.position;
      m.x += p.vel.x * dt;
      m.y += p.vel.y * dt;
      m.z += p.vel.z * dt;
      p.sprite.position.copy(m);
      // floor / building / boundary hit
      if (m.y <= 0.1 || pointBlocked(m.x, m.y, m.z)) {
        this.effects.impact(m.y <= 0.1 ? this.tmpA.set(m.x, 0.08, m.z) : m, p.fxColor, false);
        p.active = false;
        p.mesh.visible = false;
        p.sprite.visible = false;
        continue;
      }
      // player hit (vertical capsule approximated by a box check)
      const hitR = 0.42 + p.size;
      const dx = m.x - px;
      const dz = m.z - pz;
      if (dx * dx + dz * dz < hitR * hitR && m.y > py + 0.05 && m.y < py + 1.85) {
        this.host.hurtPlayer(p.damage, m);
        this.effects.impact(m, p.fxColor, true);
        p.active = false;
        p.mesh.visible = false;
        p.sprite.visible = false;
      }
    }
  }
}
