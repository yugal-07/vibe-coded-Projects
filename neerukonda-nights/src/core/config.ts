// Tuning constants for NEERUKONDA NIGHTS. Change gameplay feel here, not in systems.

export const WORLD = {
  /** Real seconds for one full 24-hour game day. 1440 s = 1 game minute per real second. */
  dayLengthSec: 1440,
  /** Start of a new game, in game minutes (08:00). */
  startClock: 8 * 60,
  curfewStart: 21 * 60,
  curfewEnd: 6 * 60,
};

export const PLAYER = {
  radius: 0.42,
  height: 1.8,
  walkSpeed: 2.8,
  runSpeed: 5.6,
  sprintSpeed: 7.8,
  sprintDrain: 16,
  staminaRegen: 11,
  jumpVel: 5.6,
  gravity: 16,
  meleeRange: 2.6,
  meleeCooldown: 0.45,
  startAttendance: 100,
  expelledAt: 75,
  respawnAttendance: 75,
  detainedFee: 0.2,
  vehicleEnterRange: 2.8,
  interactRange: 2.8,
};

export type ItemId = 'chappal' | 'water_balloon' | 'chalk' | 'laser' | 'ketchup' | 'duster';

export interface ItemDef {
  id: ItemId;
  name: string;
  kind: 'melee' | 'thrown';
  damage: number;
  stun: number;
  /** Projectile speed for thrown items (m/s). */
  speed: number;
  range: number;
  cooldown: number;
  infinite: boolean;
  blurb: string;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  chappal: { id: 'chappal', name: 'Chappal', kind: 'melee', damage: 25, stun: 0.2, speed: 0, range: PLAYER.meleeRange, cooldown: 0.42, infinite: true, blurb: 'Fast slap. The classic.' },
  water_balloon: { id: 'water_balloon', name: 'Water Balloon', kind: 'thrown', damage: 8, stun: 2.4, speed: 19, range: 26, cooldown: 0.6, infinite: false, blurb: 'Splash. Stuns the target.' },
  chalk: { id: 'chalk', name: 'Chalk', kind: 'thrown', damage: 12, stun: 0.1, speed: 24, range: 30, cooldown: 0.4, infinite: false, blurb: 'Thrown piece. Small damage.' },
  laser: { id: 'laser', name: 'Laser Pointer', kind: 'thrown', damage: 5, stun: 2.2, speed: 34, range: 22, cooldown: 0.7, infinite: false, blurb: 'Blinds and stuns from range.' },
  ketchup: { id: 'ketchup', name: 'Ketchup Sachet', kind: 'thrown', damage: 4, stun: 1.6, speed: 17, range: 20, cooldown: 0.6, infinite: false, blurb: 'Looks dramatic. Stuns for a second.' },
  duster: { id: 'duster', name: 'Duster', kind: 'melee', damage: 48, stun: 0.5, speed: 0, range: 2.8, cooldown: 0.85, infinite: false, blurb: 'Heavy hit. Slow swing.' },
};

export const ITEM_ORDER: ItemId[] = ['chappal', 'water_balloon', 'chalk', 'laser', 'ketchup', 'duster'];

export type VehicleType =
  | 'cycle'
  | 'scooter'
  | 'bike'
  | 'auto'
  | 'e_rickshaw'
  | 'bus'
  | 'jeep'
  | 'golf_cart'
  | 'van'
  | 'tractor'
  | 'car'
  | 'boat';

export interface VehicleSpec {
  id: VehicleType;
  name: string;
  /** Top speed in m/s. */
  maxSpeed: number;
  accel: number;
  brake: number;
  reverseSpeed: number;
  /** Steering rate (rad/s) at low speed. */
  steer: number;
  /** Lateral grip: higher = less slide. */
  grip: number;
  mass: number;
  health: number;
  halfW: number;
  halfL: number;
  /** Colour used by the renderer. */
  color: number;
}

export const VEHICLES: Record<VehicleType, VehicleSpec> = {
  cycle: { id: 'cycle', name: 'Cycle', maxSpeed: 6.4, accel: 4.6, brake: 9, reverseSpeed: 1.4, steer: 2.7, grip: 9, mass: 0.4, health: 30, halfW: 0.35, halfL: 0.9, color: 0x39b6c9 },
  scooter: { id: 'scooter', name: 'Scooter', maxSpeed: 18, accel: 7.6, brake: 15, reverseSpeed: 3, steer: 2.35, grip: 7.6, mass: 0.7, health: 60, halfW: 0.45, halfL: 1.0, color: 0xff5fa2 },
  bike: { id: 'bike', name: 'Motorbike', maxSpeed: 26, accel: 10.5, brake: 17, reverseSpeed: 3, steer: 2.1, grip: 7.2, mass: 0.8, health: 70, halfW: 0.45, halfL: 1.05, color: 0xffb23f },
  auto: { id: 'auto', name: 'Auto', maxSpeed: 15, accel: 6.6, brake: 13, reverseSpeed: 3, steer: 2.25, grip: 7.2, mass: 1.0, health: 85, halfW: 0.7, halfL: 1.3, color: 0x2f9e6e },
  e_rickshaw: { id: 'e_rickshaw', name: 'E-Rickshaw', maxSpeed: 8.6, accel: 3.4, brake: 9, reverseSpeed: 1.8, steer: 2.05, grip: 8.2, mass: 1.5, health: 115, halfW: 0.72, halfL: 1.35, color: 0xf2c14e },
  bus: { id: 'bus', name: 'College Bus', maxSpeed: 13.5, accel: 4.2, brake: 10, reverseSpeed: 2.5, steer: 1.25, grip: 8.6, mass: 6, health: 260, halfW: 1.25, halfL: 4.4, color: 0xe8573d },
  jeep: { id: 'jeep', name: 'Security Jeep', maxSpeed: 21, accel: 8.6, brake: 16, reverseSpeed: 3.5, steer: 1.85, grip: 7.8, mass: 2.2, health: 180, halfW: 0.95, halfL: 2.05, color: 0x2c3e73 },
  golf_cart: { id: 'golf_cart', name: 'Golf Cart', maxSpeed: 7.6, accel: 4.2, brake: 10, reverseSpeed: 2, steer: 2.4, grip: 9, mass: 0.7, health: 70, halfW: 0.6, halfL: 1.1, color: 0x8fd694 },
  van: { id: 'van', name: 'Delivery Van', maxSpeed: 17, accel: 6.6, brake: 13, reverseSpeed: 3, steer: 1.65, grip: 7.9, mass: 2.0, health: 130, halfW: 0.9, halfL: 2.2, color: 0xf0e6d2 },
  tractor: { id: 'tractor', name: 'Tractor', maxSpeed: 6.2, accel: 3.6, brake: 9, reverseSpeed: 1.5, steer: 2.0, grip: 9.2, mass: 2.5, health: 160, halfW: 0.85, halfL: 1.6, color: 0xd94f3d },
  car: { id: 'car', name: 'Sunset Hatchback', maxSpeed: 25, accel: 9.6, brake: 16, reverseSpeed: 3.5, steer: 1.95, grip: 7.9, mass: 1.3, health: 120, halfW: 0.85, halfL: 1.95, color: 0xff7a59 },
  boat: { id: 'boat', name: 'Lake Boat', maxSpeed: 12, accel: 5, brake: 6, reverseSpeed: 2, steer: 1.6, grip: 5, mass: 2, health: 100, halfW: 0.75, halfL: 1.9, color: 0x3fa7d6 },
};

export const GUARD = {
  health: 60,
  patrolSpeed: 1.6,
  walkSpeed: 3.2,
  chaseSpeed: 6.0,
  sightRange: 30,
  hearRange: 9,
  detainRadius: 1.6,
  detainTime: 0.7,
  attackDamage: 8,
  attackCooldown: 1.1,
  /** Extra guards spawned by star level. */
  chasers: [0, 2, 2, 3, 4, 5],
  jeeps: [0, 0, 1, 1, 2, 2],
  spawnDistance: 70,
};

export const WANTED = {
  /** heat needed for stars 1..5. Index 0 unused. */
  thresholds: [0, 20, 60, 120, 200, 320],
  hideBaseSec: 5,
  hidePerStarSec: 2,
  sightRange: 35,
  maxStars: 5,
  /** Heat is reduced to 0 when stars clear. */
  searchRadius: 40,
};

export const CRIME = {
  fight: 12,
  hitGuard: 26,
  hitGuardVehicle: 22,
  stealVehicle: 12,
  hitPedVehicle: 10,
  restrictedZone: 16,
  resprayClear: 1,
};

export const PRICES = {
  maggi: 60,
  pharmacy: 40,
  respray: 150,
  leaveLetter: 100,
  laundry: 80,
  repair: 80,
  balloons: 50,
  chalk: 40,
  laser: 80,
  ketchup: 30,
  collectibleMaggi: 50,
  collectibleId: 100,
};

export const MISSION = {
  rewardBonusPerStar: 0,
  defaultRadius: 4,
};

export const AI = {
  navCell: 4,
  guardRepathSec: 0.7,
  trafficSpeed: 6.2,
  trafficLookahead: 9,
  pedFleeRadius: 12,
};

export const SAVE_KEY = 'neerukonda.save.v1';
