// NEONFALL — central gameplay tuning. Change values here; everything else reads them.

export const TRACK = {
  halfWidth: 6.4,
  laneCenters: [-3.5, 0, 3.5] as const,
  laneWidth: 3.5,
  chunkLength: 48,
  chunkCount: 9,
  /** How far ahead of the player obstacles/gates are generated. */
  spawnAhead: 360,
  /** Objects behind this distance behind the player are recycled. */
  cullBehind: 28,
} as const;

export const PHYSICS = {
  baseSpeed: 37,
  maxSpeed: 92,
  minSpeed: 23,
  acceleration: 5.2,
  brakeDecel: 26,
  brakeMinFactor: 0.62,
  boostMultiplier: 1.46,
  lateralMaxSpeed: 13.5,
  lateralAccel: 100,
  lateralDamping: 9.5,
  jumpVelocity: 10.8,
  gravity: 28,
  hoverHeight: 0.82,
  playerHalfWidth: 0.6,
  playerHalfLength: 0.95,
  /** Player must be above this jump height to clear a low barrier. */
  barrierClearHeight: 0.95,
  shieldMax: 3,
  invulnDuration: 1.7,
  hitSlowFactor: 0.55,
  hitSlowTime: 0.45,
  boostDrainPerSec: 27,
  boostRegenPerSec: 6.5,
  cellBoostGain: 34,
  nearMissMinGap: 1.1,
  nearMissMaxGap: 2.7,
  /** Autopilot speed while idling on the title screen (m/s). */
  attractSpeed: 30,
} as const;

export const SCORING = {
  distancePerMeter: 1.4,
  shard: 25,
  nearMiss: 60,
  cleanHop: 35,
  gate: 300,
  cell: 45,
  shield: 80,
  chainPerShard: 1,
  chainPerNearMiss: 3,
  chainPerCleanHop: 2,
  chainPerGate: 4,
  chainPerCell: 1,
  chainTimerMax: 4.0,
  chainDecayPerSec: 6,
  chainPerMultiplier: 8,
  maxMultiplier: 10,
} as const;

export const SECTOR = {
  baseLength: 1050,
  lengthPerLoop: 260,
  baseSpeedStep: 4.6,
  themeCount: 4,
} as const;

export const STORAGE_KEY = 'neonfall.save.v1';

/** Speed in m/s -> displayed km/h. */
export const SPEED_TO_KMH = 3.6;

export const RESULT_RANKS = [
  { min: 30000, grade: 'S', title: 'SUNBORN', color: '#b8502e' },
  { min: 15000, grade: 'A', title: 'TEMPLE BREAKER', color: '#c98a2e' },
  { min: 6500, grade: 'B', title: 'RELIC RUNNER', color: '#3e8e6e' },
  { min: 2200, grade: 'C', title: 'WAYFARER', color: '#6e7f4e' },
  { min: 0, grade: 'D', title: 'NOVICE', color: '#8a7a66' },
] as const;
