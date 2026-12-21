import { describe, expect, it } from 'vitest';
import { campusLayout, buildCampusColliders, poiById, zoneAt, canopyColumns } from '../src/core/layout';
import { insideSolid, lineClear, resolveCircle } from '../src/core/collision';
import { NavGrid } from '../src/core/nav';
import { createVehicle, stepVehicle, offsetLoop, LoopPath, nearestOnLoop } from '../src/core/vehicle';
import { Simulation } from '../src/core/simulation';
import { emptyInput, dist, type InputState } from '../src/core/math';
import { PLAYER, VEHICLES, CRIME, WANTED, GUARD, WORLD } from '../src/core/config';
import { defaultSave, parseSave, serializeSave } from '../src/core/save';

const colliders = buildCampusColliders(campusLayout);

function run(sim: Simulation, seconds: number, input: InputState = emptyInput(), mutate?: (i: InputState) => void): void {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    if (mutate) mutate(input);
    input.interact = input.interact && i === 0 ? true : i === 0 ? input.interact : false;
    sim.step(1 / 60, input);
  }
}

function press(sim: Simulation, key: 'interact' = 'interact'): void {
  const input = emptyInput();
  input[key] = true;
  sim.step(1 / 60, input);
}

function place(sim: Simulation, x: number, z: number): void {
  sim.player.x = x;
  sim.player.z = z;
  sim.player.vx = 0;
  sim.player.vz = 0;
}

describe('layout and colliders', () => {
  it('has the main landmarks and quarters', () => {
    expect(campusLayout.buildings.length).toBeGreaterThanOrEqual(20);
    expect(poiById(campusLayout, 'central_plaza')).toBeTruthy();
    expect(poiById(campusLayout, 'xerox_anna')).toBeTruthy();
    expect(campusLayout.buildings.find((b) => b.id === 'ganga')?.floors).toBe(26);
    expect(campusLayout.buildings.find((b) => b.id === 'vedavathi')?.floors).toBe(15);
    expect(zoneAt(campusLayout, 0, 0)?.id).toBe('central_plaza');
    expect(zoneAt(campusLayout, 200, 190)?.id).toBe('hostel_valley');
    expect(zoneAt(campusLayout, 160, 30)?.id).toBe('food_court');
  });

  it('places 8 columns for the plaza roof', () => {
    const roof = campusLayout.structures.find((s) => s.id === 'plaza_roof')!;
    expect(canopyColumns(roof)).toHaveLength(8);
  });

  it('pushes a circle out of a building and keeps it out', () => {
    const p = { x: 29, z: 181 };
    expect(insideSolid(colliders, p.x, p.z)).toBe(true);
    resolveCircle(p, 0.42, colliders);
    expect(insideSolid(colliders, p.x, p.z)).toBe(false);
  });

  it('blocks line of sight through the library and allows it in the open', () => {
    expect(lineClear(colliders, -140, 40, -140, 80)).toBe(false);
    expect(lineClear(colliders, 0, 0, 0, 40)).toBe(true);
  });

  it('keeps the player out of the lake', () => {
    const p = { x: -285, z: 50 };
    resolveCircle(p, 0.42, colliders);
    expect(insideSolid(colliders, p.x, p.z, 0)).toBe(false);
  });
});

describe('navigation', () => {
  const nav = new NavGrid(colliders, 4);

  it('finds a walkable path from Krishna Block to Admin Block', () => {
    const path = nav.findPath(29, 168, 175, -36);
    expect(path.length).toBeGreaterThan(0);
    const end = path[path.length - 1];
    expect(dist(end.x, end.z, 175, -36)).toBeLessThan(6);
    for (const p of path) expect(insideSolid(colliders, p.x, p.z, 0.3)).toBe(false);
  });

  it('does not cut through a building', () => {
    // Straight line from west to east would cross the library; the path must go around.
    const path = nav.findPath(-140, 40, -140, 130);
    expect(path.length).toBeGreaterThan(0);
    for (const p of path) expect(insideSolid(colliders, p.x, p.z, 0.3)).toBe(false);
  });
});

describe('vehicle physics', () => {
  const open = { x: -150, z: 240, yaw: 0 };

  it('accelerates, turns and stops', () => {
    const v = createVehicle(1, 'scooter', open.x, open.z, open.yaw, 'none');
    for (let i = 0; i < 120; i++) stepVehicle(v, { throttle: 1, steer: 0, brake: false, handbrake: false }, 1 / 60, colliders);
    expect(v.speed).toBeGreaterThan(8);
    expect(v.z).toBeGreaterThan(open.z + 3);
    const yaw0 = v.yaw;
    for (let i = 0; i < 30; i++) stepVehicle(v, { throttle: 1, steer: 1, brake: false, handbrake: false }, 1 / 60, colliders);
    // Steer +1 = turn right = yaw decreases in this convention.
    expect(v.yaw).toBeLessThan(yaw0);
    for (let i = 0; i < 300; i++) stepVehicle(v, { throttle: 0, steer: 0, brake: true, handbrake: false }, 1 / 60, colliders);
    expect(Math.abs(v.speed)).toBeLessThan(0.1);
  });

  it('never exceeds its top speed much', () => {
    const v = createVehicle(2, 'scooter', open.x, open.z, open.yaw, 'none');
    for (let i = 0; i < 60 * 20; i++) stepVehicle(v, { throttle: 1, steer: 0, brake: false, handbrake: false }, 1 / 60, colliders);
    expect(v.speed).toBeLessThanOrEqual(VEHICLES.scooter.maxSpeed * 1.05);
  });

  it('crashes into a wall, stops and takes damage', () => {
    const v = createVehicle(3, 'scooter', 29, 170, 0, 'none'); // facing Krishna Block (z 180..214)
    for (let i = 0; i < 60 * 4; i++) stepVehicle(v, { throttle: 1, steer: 0, brake: false, handbrake: false }, 1 / 60, colliders);
    expect(v.z).toBeLessThan(180);
    expect(v.health).toBeLessThan(v.spec.health);
    expect(insideSolid(colliders, v.x, v.z)).toBe(false);
  });

  it('reverses when throttle is negative', () => {
    const v = createVehicle(4, 'auto', open.x, open.z, open.yaw, 'none');
    for (let i = 0; i < 90; i++) stepVehicle(v, { throttle: -1, steer: 0, brake: false, handbrake: false }, 1 / 60, colliders);
    expect(v.speed).toBeLessThan(-1);
    expect(v.z).toBeLessThan(open.z);
  });

  it('offsets a traffic loop to the left lane', () => {
    const loop = new LoopPath(offsetLoop([[-230, -300], [380, -300], [380, 300], [-230, 300]], 2.2));
    const at = loop.at(10); // eastbound on the north perimeter
    expect(at.z).toBeLessThan(-300);
    expect(at.z).toBeGreaterThan(-305);
    const d = nearestOnLoop(loop, at.x, at.z);
    expect(d).toBeGreaterThan(0);
  });
});

describe('simulation: on foot, vehicles, interactions', () => {
  it('is deterministic for the same seed and inputs', () => {
    const a = new Simulation(campusLayout, { seed: 7 });
    const b = new Simulation(campusLayout, { seed: 7 });
    const input = emptyInput();
    input.throttle = 1;
    for (let i = 0; i < 600; i++) {
      a.step(1 / 60, input);
      b.step(1 / 60, input);
    }
    expect(a.player.x).toBeCloseTo(b.player.x, 9);
    expect(a.player.z).toBeCloseTo(b.player.z, 9);
    expect(a.vehicles.length).toBe(b.vehicles.length);
    expect(a.vehicles[0].x).toBeCloseTo(b.vehicles[0].x, 9);
  });

  it('walks the player and blocks them at a wall', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    place(sim, 0, 150);
    const input = emptyInput();
    input.lookX = 0;
    input.lookZ = -1; // looking north
    input.fwd = 1;
    for (let i = 0; i < 120; i++) sim.step(1 / 60, input);
    expect(sim.player.z).toBeLessThan(140);

    place(sim, -45, -68); // just south of JC Bose Block (z -112..-74)
    for (let i = 0; i < 180; i++) sim.step(1 / 60, input);
    expect(sim.player.z).toBeGreaterThanOrEqual(-74 - 0.01);
  });

  it('enters and exits a parked scooter', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    const scooter = sim.vehicles.find((v) => v.type === 'scooter')!;
    place(sim, scooter.x - 0.8, scooter.z);
    press(sim);
    expect(sim.drivingId).toBe(scooter.id);
    const startX = sim.player.x;
    const input = emptyInput();
    input.throttle = 1;
    for (let i = 0; i < 90; i++) sim.step(1 / 60, input);
    expect(sim.player.x).toBeGreaterThan(startX + 3);
    expect(sim.drivingId).toBe(scooter.id);
    press(sim); // exit
    expect(sim.drivingId).toBeNull();
    expect(insideSolid(colliders, sim.player.x, sim.player.z)).toBe(false);
  });

  it('heals at the food court and sells items at the stationery shop', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    sim.attendance = 40;
    sim.money = 500;
    const food = poiById(campusLayout, 'food_court')!;
    place(sim, food.at[0], food.at[1] + 1);
    press(sim);
    expect(sim.attendance).toBe(80);
    expect(sim.money).toBe(440);

    const shop = poiById(campusLayout, 'stationery')!;
    place(sim, shop.at[0], shop.at[1] + 1);
    const balloons = sim.inventory.water_balloon;
    press(sim);
    expect(sim.inventory.water_balloon).toBe(balloons + 5);
    expect(sim.money).toBe(390);
  });

  it('sleeps in the hostel room: saves and resets the clock', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    sim.clock = 23 * 60;
    sim.attendance = 60;
    const room = poiById(campusLayout, 'hostel_room')!;
    place(sim, room.at[0], room.at[1] + 1);
    press(sim);
    expect(sim.clock).toBe(6 * 60);
    expect(sim.attendance).toBe(100);
    expect(sim.drainEvents().some((e) => e.type === 'save')).toBe(true);
  });

  it('advances the game clock through a day', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    sim.clock = WORLD.startClock;
    run(sim, 60);
    expect(sim.clock).toBeCloseTo(WORLD.startClock + 60, 5);
  });

  it('picks up a collectible once', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    const c = sim.collectibles[0];
    const before = sim.money;
    place(sim, c.x, c.z);
    run(sim, 0.2);
    expect(sim.collected.has(c.id)).toBe(true);
    expect(sim.money).toBe(before + 50);
    const again = sim.money;
    run(sim, 0.2);
    expect(sim.money).toBe(again);
  });
});

describe('simulation: Discipline Stars', () => {
  it('raises stars from heat and clears them after hiding', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    sim.guards = [];
    sim.addHeat(CRIME.fight);
    expect(sim.wanted.stars).toBe(0);
    sim.addHeat(CRIME.hitGuard);
    expect(sim.wanted.stars).toBe(1);
    const need = WANTED.hideBaseSec + WANTED.hidePerStarSec;
    run(sim, need - 1.5);
    expect(sim.wanted.stars).toBe(1);
    run(sim, 2.5);
    expect(sim.wanted.stars).toBe(0);
    expect(sim.wanted.heat).toBe(0);
  });

  it('detains the player, takes a fee and respawns at the hostel', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    sim.money = 1000;
    place(sim, 0, 140);
    const g = sim.guards[0];
    g.x = 0.6;
    g.z = 140;
    g.mode = 'chase';
    g.attackCd = 999;
    sim.addHeat(WANTED.thresholds[1]);
    expect(sim.wanted.stars).toBe(1);
    run(sim, GUARD.detainTime + 0.3);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === 'detained')).toBe(true);
    expect(sim.money).toBe(800);
    expect(sim.player.z).toBeCloseTo(campusLayout.spawns.player_start[1], 1);
    expect(sim.wanted.stars).toBe(0);
  });

  it('a guard chases and attacks a wanted player on foot', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    place(sim, 0, -20);
    const g = sim.guards[1];
    g.x = 0;
    g.z = -26;
    g.mode = 'chase';
    g.lastSeenX = 0;
    g.lastSeenZ = -20;
    sim.addHeat(WANTED.thresholds[1]);
    const att = sim.attendance;
    run(sim, 2.5);
    expect(sim.attendance).toBeLessThan(att);
  });
});

describe('simulation: missions', () => {
  function talkTo(sim: Simulation, poiId: string): void {
    const poi = poiById(campusLayout, poiId)!;
    place(sim, poi.at[0], poi.at[1] + 1.5);
    press(sim);
  }

  it('plays mission 1 from Xerox Anna to JC Bose and back', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    const startMoney = sim.money;
    talkTo(sim, 'xerox_anna');
    expect(sim.mission?.def.id).toBe('act1_01_roll_call');
    expect(sim.drainEvents().some((e) => e.type === 'missionStart')).toBe(true);

    const target = poiById(campusLayout, 'jc_bose')!;
    place(sim, target.at[0], target.at[1] - 1);
    run(sim, 0.1);
    expect(sim.mission?.stepIndex).toBe(1);

    talkTo(sim, 'xerox_anna');
    expect(sim.mission).toBeNull();
    expect(sim.completedMissions).toContain('act1_01_roll_call');
    expect(sim.money).toBe(startMoney + 800);
    expect(sim.stats.missionsDone).toBe(1);
  });

  it('fails a mission when time runs out and can retry it', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    talkTo(sim, 'xerox_anna');
    expect(sim.mission).not.toBeNull();
    place(sim, 29, 168);
    run(sim, 171);
    const ev = sim.drainEvents();
    expect(ev.some((e) => e.type === 'missionFailed')).toBe(true);
    expect(sim.mission).toBeNull();
    expect(sim.failedMission?.id).toBe('act1_01_roll_call');

    sim.retryMission();
    expect(sim.mission?.def.id).toBe('act1_01_roll_call');
    expect(sim.mission?.stepIndex).toBe(0);
    expect(sim.failedMission).toBeNull();
    sim.abandonMission();
    expect(sim.mission).toBeNull();
  });

  it('mission 3: picking up the envelope raises one star and you must lose it before delivering', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    sim.guards = [];
    sim.completedMissions = ['act1_01_roll_call', 'act1_02_canteen_run'];
    talkTo(sim, 'xerox_anna');
    expect(sim.mission?.def.id).toBe('act1_03_hot_parcel');
    expect(sim.mission?.stepIndex).toBe(0);

    talkTo(sim, 'main_gate'); // collect
    expect(sim.mission?.stepIndex).toBe(1);
    expect(sim.wanted.stars).toBe(1);

    // Trying to deliver while wanted does nothing (escape step is not done).
    const room = poiById(campusLayout, 'hostel_room')!;
    place(sim, room.at[0], room.at[1] + 1.5);
    run(sim, WANTED.hideBaseSec + WANTED.hidePerStarSec + 0.5);
    expect(sim.wanted.stars).toBe(0);
    // Inside the hostel room hide zone the escape step completes, and the delivery
    // right after it completes on the next step (the room is the delivery point).
    expect(sim.mission).toBeNull();
    expect(sim.completedMissions).toContain('act1_03_hot_parcel');
    expect(sim.actComplete).toBe(true);
  });

  it('only offers the next story mission to the right giver', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    talkTo(sim, 'food_court_aunty');
    expect(sim.mission).toBeNull();
    talkTo(sim, 'xerox_anna');
    expect(sim.mission?.def.id).toBe('act1_01_roll_call');
  });

  it('fails the active mission when the player is detained', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    talkTo(sim, 'xerox_anna');
    place(sim, 0, 140);
    const g = sim.guards[0];
    g.x = 0.5;
    g.z = 140;
    g.mode = 'chase';
    g.attackCd = 999;
    sim.addHeat(WANTED.thresholds[1]);
    run(sim, GUARD.detainTime + 0.4);
    expect(sim.mission).toBeNull();
    expect(sim.failedMission?.id).toBe('act1_01_roll_call');
  });
});

describe('save data', () => {
  it('round-trips a simulation through serialize and parse', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    sim.money = 4321;
    sim.clock = 500;
    sim.attendance = 88;
    sim.inventory.laser = 3;
    sim.completedMissions = ['act1_01_roll_call'];
    sim.outfit = 'day_scholar';
    const json = serializeSave(sim.toSave());
    const parsed = parseSave(json)!;
    expect(parsed).not.toBeNull();

    const sim2 = new Simulation(campusLayout, { seed: 99, save: parsed });
    expect(sim2.money).toBe(4321);
    expect(sim2.clock).toBe(500);
    expect(sim2.attendance).toBe(88);
    expect(sim2.inventory.laser).toBe(3);
    expect(Number.isFinite(Number(sim.inventory.chappal))).toBe(false); // Infinity in memory
    expect(serializeSave(sim2.toSave())).toBe(json);
    expect(sim2.completedMissions).toEqual(['act1_01_roll_call']);
    expect(sim2.player.x).toBeCloseTo(sim.player.x, 6);
  });

  it('rejects broken or foreign saves', () => {
    expect(parseSave(null)).toBeNull();
    expect(parseSave('not json')).toBeNull();
    expect(parseSave('{"version":2}')).toBeNull();
    expect(parseSave(JSON.stringify({ ...defaultSave([0, 0, 0]), version: 2 }))).toBeNull();
    expect(parseSave(JSON.stringify({ ...defaultSave([0, 0, 0]), money: 'lots' }))).toBeNull();
  });

  it('clamps odd values in an otherwise valid save', () => {
    const s = { ...defaultSave([29, 168, 3.14]), attendance: 999, money: -50, clock: 3000, radio: 9 };
    const p = parseSave(JSON.stringify(s))!;
    expect(p.attendance).toBe(100);
    expect(p.money).toBe(0);
    expect(p.clock).toBe(3000 % 1440);
    expect(p.radio).toBe(9);
  });
});

describe('player rules', () => {
  it('uses the config start values', () => {
    const sim = new Simulation(campusLayout, { disableAmbient: true });
    expect(sim.player.x).toBe(campusLayout.spawns.player_start[0]);
    expect(sim.money).toBe(250);
    expect(sim.attendance).toBe(PLAYER.startAttendance);
  });
});
