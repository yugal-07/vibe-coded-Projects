// Mission definitions and small pure helpers. The runtime state machine lives in simulation.ts.

import type { PoiDef } from './layout';

export interface DialogLine {
  speaker: string;
  text: string;
}

export type StepDef =
  | { type: 'goto'; at: [number, number]; label: string; radius?: number; timeLimit?: number }
  | { type: 'talk'; poi: string; label: string; timeLimit?: number }
  | { type: 'collect'; poi: string; label: string; timeLimit?: number; wanted?: number }
  | { type: 'deliver'; poi: string; label: string; timeLimit?: number }
  | { type: 'escape'; label: string; timeLimit?: number };

export interface MissionDef {
  id: string;
  title: string;
  giver: string;
  startPoi: string;
  act: number;
  intro: DialogLine[];
  outro: DialogLine[];
  steps: StepDef[];
  reward: { money: number };
}

const XEROX = 'Xerox Anna';
const AUNTY = 'Food Court Aunty';

export const MISSIONS: MissionDef[] = [
  {
    id: 'act1_01_roll_call',
    title: 'The 8 AM Roll Call',
    giver: 'xerox_anna',
    startPoi: 'xerox_anna',
    act: 1,
    intro: [
      { speaker: XEROX, text: 'Bunny! Back from suspension and already broke?' },
      { speaker: XEROX, text: 'Take this sealed parcel to JC Bose V-Block. Before the roll call ends.' },
    ],
    outro: [
      { speaker: XEROX, text: 'Not bad. You still walk like a first-year.' },
      { speaker: XEROX, text: 'Food Court Aunty was asking for you. Go eat something.' },
    ],
    steps: [
      { type: 'deliver', poi: 'jc_bose', label: 'Deliver the parcel to JC Bose V-Block', timeLimit: 170 },
      { type: 'talk', poi: 'xerox_anna', label: 'Tell Xerox Anna the parcel is delivered' },
    ],
    reward: { money: 800 },
  },
  {
    id: 'act1_02_canteen_run',
    title: 'The Canteen Run',
    giver: 'food_court_aunty',
    startPoi: 'food_court_aunty',
    act: 1,
    intro: [
      { speaker: AUNTY, text: 'Five boxes of hot parotta. Three hostels. Before they go cold.' },
      { speaker: AUNTY, text: 'Take a scooter from the row outside. And no wheelies near my door.' },
    ],
    outro: [
      { speaker: AUNTY, text: 'My parottas are never late. You, I like.' },
      { speaker: XEROX, text: 'Aunty says you deliver fast. Good. I have a small errand at Gate 3.' },
    ],
    steps: [
      { type: 'deliver', poi: 'godavari', label: 'Deliver hot parotta to Godavari Block', timeLimit: 90 },
      { type: 'deliver', poi: 'yamuna', label: 'Deliver hot parotta to Yamuna Block', timeLimit: 70 },
      { type: 'deliver', poi: 'ganga', label: 'Deliver hot parotta to Ganga Block', timeLimit: 90 },
      { type: 'deliver', poi: 'hostel_room', label: 'Deliver the last box to Krishna Block', timeLimit: 80 },
    ],
    reward: { money: 650 },
  },
  {
    id: 'act1_03_hot_parcel',
    title: 'The Hot Parcel',
    giver: 'xerox_anna',
    startPoi: 'xerox_anna',
    act: 1,
    intro: [
      { speaker: XEROX, text: 'A sealed envelope is waiting at Gate 3. Pick it up. Bring it home.' },
      { speaker: XEROX, text: "Don't open it. And Bunny — someone will notice you took it." },
    ],
    outro: [
      { speaker: XEROX, text: 'Sealed, unopened, and you in one piece. You will do.' },
      { speaker: XEROX, text: 'Keep your head down for now. The Warden is asking questions.' },
    ],
    steps: [
      { type: 'collect', poi: 'main_gate', label: 'Pick up the envelope at Gate 3', wanted: 1, timeLimit: 200 },
      { type: 'escape', label: 'Lose the security — hide in your room', timeLimit: 180 },
      { type: 'deliver', poi: 'hostel_room', label: 'Bring the envelope to your room' },
    ],
    reward: { money: 1200 },
  },
];

export function missionById(id: string): MissionDef | undefined {
  return MISSIONS.find((m) => m.id === id);
}

/** The next unfinished mission in story order, if any. */
export function nextMission(completed: string[]): MissionDef | undefined {
  return MISSIONS.find((m) => !completed.includes(m.id));
}

/** The mission a giver would offer right now (only the current story mission). */
export function availableMissionFor(giver: string, completed: string[]): MissionDef | undefined {
  const next = nextMission(completed);
  if (!next) return undefined;
  return next.giver === giver ? next : undefined;
}

/** Total steps in a mission. */
export function stepCount(def: MissionDef): number {
  return def.steps.length;
}

/** The POI id a step interacts with, if any. */
export function stepPoi(step: StepDef): string | null {
  return step.type === 'talk' || step.type === 'collect' || step.type === 'deliver' ? step.poi : null;
}

/** Where the marker for a step sits. null = no fixed target (for example, "escape"). */
export function stepTarget(step: StepDef, poi: (id: string) => PoiDef | undefined): { x: number; z: number; radius: number } | null {
  if (step.type === 'goto') return { x: step.at[0], z: step.at[1], radius: step.radius ?? 4 };
  if (step.type === 'escape') return null;
  const p = poi(step.poi);
  if (!p) return null;
  return { x: p.at[0], z: p.at[1], radius: p.radius };
}
