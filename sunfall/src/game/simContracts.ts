// Frozen contracts between the simulation modules (Spawner, PlayerController,
// Collision, RunSimulation), tests, and the renderer layer (World/Game).
import type { RunStats, ScoreEvent } from '../core/types';

export type ObstacleKind = 'pylon' | 'barricade' | 'wall';
export type PickupKind = 'shard' | 'cell' | 'shield';

export interface ObstacleDef {
  id: number;
  kind: ObstacleKind;
  /** Distance along the track (m). */
  s: number;
  /** Lateral offset from track center (m, +right). */
  lateral: number;
  halfWidth: number;
  halfLength: number;
  height: number;
  /** True for low barriers the player can clear by jumping. */
  jumpable: boolean;
  /** Set by collision when the obstacle has been crossed/resolved. */
  passed: boolean;
  nearMissed: boolean;
  hopped: boolean;
  hit: boolean;
}

export interface PickupDef {
  id: number;
  kind: PickupKind;
  s: number;
  lateral: number;
  /** Height of pickup center above track surface (m). */
  y: number;
  collected: boolean;
}

export interface SpawnerUpdate {
  spawnedObstacles: ObstacleDef[];
  spawnedPickups: PickupDef[];
  /** Obstacles removed behind the player this update. */
  culledObstacles: ObstacleDef[];
  culledPickups: PickupDef[];
}

export interface CollisionPlayer {
  s: number;
  lateral: number;
  /** Jump height above the hover baseline (0 when grounded). */
  y: number;
}

export interface CollisionOutput {
  hits: ObstacleDef[];
  nearMisses: ObstacleDef[];
  cleanHops: ObstacleDef[];
  pickups: PickupDef[];
}

export type SimEvent =
  | { type: 'shard'; event: ScoreEvent; pickup: PickupDef }
  | { type: 'nearMiss'; event: ScoreEvent; obstacle: ObstacleDef }
  | { type: 'cleanHop'; event: ScoreEvent; obstacle: ObstacleDef }
  | { type: 'cell'; event: ScoreEvent; pickup: PickupDef; boost: number }
  | { type: 'shield'; event: ScoreEvent; pickup: PickupDef; shield: number }
  | { type: 'gate'; event: ScoreEvent; sector: number }
  | { type: 'hit'; event: ScoreEvent; obstacle: ObstacleDef; shield: number; fatal: boolean }
  | { type: 'jump' }
  | { type: 'land'; impact: number }
  | { type: 'boostStart' }
  | { type: 'sector'; sector: number };

export interface RunSimulationOptions {
  seed?: number;
  /** Start at the beginning of this sector (used for tests / attract variety). */
  startSector?: number;
  /** Attract mode never ends and never takes damage. */
  attract?: boolean;
}

export interface SimulationStats extends RunStats {}
