// Pure swept-path collision and event detection between the player and the
// obstacles/pickups ahead. Flags on reported objects are set so repeated calls
// are idempotent; invulnerability, scoring and cleanup live in RunSimulation.
import { PHYSICS } from '../core/config';
import type { CollisionOutput, CollisionPlayer, ObstacleDef, PickupDef } from './simContracts';

const PLAYER_HALF_WIDTH = PHYSICS.playerHalfWidth;
const PLAYER_HALF_LENGTH = PHYSICS.playerHalfLength;
const BARRIER_CLEAR_HEIGHT = PHYSICS.barrierClearHeight;

/** Gap from the player's side to a solid obstacle that still counts as a near miss (m). */
const NEAR_MISS_MAX_GAP = 1.25;

const PICKUP_LATERAL_RADIUS = 1.35;
const PICKUP_VERTICAL_TOLERANCE = 1.6;
/** Vertical offset of the player's pickup hitbox center above its jump height (m). */
const PICKUP_PLAYER_Y_OFFSET = 0.9;
const PICKUP_SWEEP_PAD = 0.55;
const PICKUP_FORGIVE_BEHIND = 1.0;
const PICKUP_FORGIVE_AHEAD = 1.2;

export function resolveCollisions(
  player: CollisionPlayer,
  obstacles: ObstacleDef[],
  pickups: PickupDef[],
  prevS: number,
  currS: number,
): CollisionOutput {
  const out: CollisionOutput = { hits: [], nearMisses: [], cleanHops: [], pickups: [] };

  // Moving backwards (reversing/teleport): nothing is newly crossed or collected.
  if (currS < prevS) return out;

  for (const o of obstacles) {
    if (o.passed) continue;

    // Player front (currS + halfLength) reaches the obstacle's near face
    // (o.s - o.halfLength). Testing currS alone catches obstacles tunnelled
    // through during a high-speed step.
    if (currS + PLAYER_HALF_LENGTH < o.s - o.halfLength) continue;

    const lateralOverlap =
      Math.abs(player.lateral - o.lateral) < o.halfWidth + PLAYER_HALF_WIDTH;
    const verticalClear = o.jumpable && player.y >= BARRIER_CLEAR_HEIGHT;

    if (lateralOverlap && !verticalClear) {
      o.hit = true;
      o.passed = true;
      out.hits.push(o);
    } else if (lateralOverlap && verticalClear) {
      o.hopped = true;
      o.passed = true;
      out.cleanHops.push(o);
    } else {
      // Only solid obstacles (anything but a jumpable barricade) award a near
      // miss for a close lateral pass; jumpable barricades cleared by steering
      // give nothing.
      const solid = o.kind !== 'barricade' || !o.jumpable;
      if (solid) {
        // Same sum as lateralOverlap, so no-overlap guarantees edgeGap >= 0;
        // epsilon keeps an exact 1.25 boundary from failing on float rounding.
        const edgeGap =
          Math.abs(player.lateral - o.lateral) - (o.halfWidth + PLAYER_HALF_WIDTH);
        if (edgeGap <= NEAR_MISS_MAX_GAP + 1e-9) {
          o.nearMissed = true;
          out.nearMisses.push(o);
        }
      }
      o.passed = true;
    }
  }

  for (const p of pickups) {
    if (p.collected) continue;

    const inSweep =
      p.s <= currS + PLAYER_HALF_LENGTH + PICKUP_SWEEP_PAD &&
      p.s >= prevS - PICKUP_SWEEP_PAD;
    const inForgiveWindow =
      p.s >= currS - PICKUP_FORGIVE_BEHIND && p.s <= currS + PICKUP_FORGIVE_AHEAD;
    if (!inSweep && !inForgiveWindow) continue;

    if (Math.abs(player.lateral - p.lateral) > PICKUP_LATERAL_RADIUS) continue;
    if (Math.abs(player.y + PICKUP_PLAYER_Y_OFFSET - p.y) > PICKUP_VERTICAL_TOLERANCE) continue;

    p.collected = true;
    out.pickups.push(p);
  }

  return out;
}
