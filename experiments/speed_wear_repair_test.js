/* Career speed ceilings, optional free-fly speed wear, and repair equipment. */
'use strict';

const assert = require('assert');
const Game = require('../gravity_game.js');
const Sim = require('../gravity_sim.js');
const Tech = require('../orbit_tech.js');
const World = require('../orbit_world.js');

const near = (actual, expected, epsilon, label) => assert.ok(Math.abs(actual - expected) <= epsilon,
	`${label}: ${actual} != ${expected}`);

assert.strictEqual(Game.speedWearMultiplier(0), 1);
assert.strictEqual(Game.speedWearMultiplier(50), 2);
assert.strictEqual(Game.speedWearMultiplier(100), 17);

const sim = new Sim(World.WORLD_W, World.WORLD_H);
const ship = { mass: 1, fuelKg: 160, engine: Tech.ENDLESS_ENGINES[1] };
sim.setLaunchNetwork([{ catapult: Tech.CATAPULTS[4], chargeKwh: 1000, reservedKwh: 0 }], ship);
assert.ok(sim.speedLimit(0) <= Sim.SPEED_MAX, 'the physical speed ceiling remains capped by default');
sim.removeSpeedCeiling = true;
assert.ok(sim.speedLimit(0) > Sim.SPEED_MAX, 'opt-in practice removes only the artificial 320 cap');
sim.status = Sim.STATUS_FLYING;
sim.liveSteps = 0;
sim.stepLimit = Infinity;
sim.ship = ship;
assert.ok(sim.burnLimit() > Sim.SPEED_MAX, 'opt-in impulse ceiling follows engine, fuel and thrust physics');

const units = Game.speedUnits(700);
const encoded = Game.encodeShot(Game.createShot(Game.SRC_PLANETS, 0, 0, units, Game.NO_ABORT, []));
const decoded = Game.decodeShot(encoded);
assert.ok(decoded);
assert.strictEqual(decoded.speed, units, 'high-speed shots survive the share codec');

const career = Game.createCareer(Game.createLedger(100));
career.at = 0;
career.ship.engine = Tech.ENDLESS_ENGINES[0];
career.ship.tank = Tech.ENDLESS_TANKS[1];
career.ship.fuelKg = 160;
career.ship.condition = 1;
career.flying = true;
const hullWithoutETank = Tech.shipStrength(Object.assign({}, career.ship, { tank: Tech.TANKS[0] }), 0);
const hullWithETank = Tech.shipStrength(career.ship, 0);
near(hullWithETank - hullWithoutETank, 400, 1e-9, 'FT-e3 adds 400 hull points');

Game.setFreeFly(true);
Game.setPracticeSpeedWear(career, false);
assert.strictEqual(Game.wearFactor(career), 0, 'practice wear stays disabled by default');
assert.strictEqual(Game.spaceWear(career, Sim.stepsForGameSeconds(1), 100), 0);

Game.setPracticeSpeedWear(career, true);
career.ship.repairDrone = Tech.REPAIR_DRONES[2];
career.ship.fuelKg = 160;
career.ship.condition = 1;
const strength = Game.shipStrength(career);
Game.careerAdvanceShip(career, Sim.stepsForGameSeconds(1), true, 50);
near(career.ship.condition, 1, 1e-12, 'RD-3 repairs the 2 points of speed wear at 50 px/s');
near(career.ship.fuelKg, 160 - 2 / 100, 1e-9, 'fuel is charged only for applied repair');

career.ship.condition = 1;
career.ship.fuelKg = 0;
Game.careerAdvanceShip(career, Sim.stepsForGameSeconds(1), true, 100);
near(career.ship.condition, 1 - 17 / strength, 1e-12, 'without fuel, high-speed damage is not repaired');
assert.strictEqual(career.ship.fuelKg, 0, 'the drone cannot borrow fuel');
const damaged = career.ship.condition;
Game.setPracticeSpeedWear(career, false);
Game.careerAdvanceShip(career, Sim.stepsForGameSeconds(1), true, 100);
near(career.ship.condition, damaged, 1e-12, 'turning optional wear off does not repair the hull');

const ordinary = Game.createCareer(Game.createLedger(100));
ordinary.at = 0;
Game.setFreeFly(false);
const purse = ordinary.ledger.purse;
assert.ok(Game.fitRepairDrone(ordinary, Tech.REPAIR_DRONES[0]));
near(purse - ordinary.ledger.purse, 10, 1e-9, 'RD-1 has the draft price');
assert.strictEqual(ordinary.ship.repairDrone, Tech.REPAIR_DRONES[0]);
assert.ok(Game.stowRepairDrone(ordinary));

assert.strictEqual(Tech.REPAIR_DRONES[1].repairRate, 2 * Tech.REPAIR_DRONES[0].repairRate);
assert.strictEqual(Tech.REPAIR_DRONES[2].repairRate, Tech.REPAIR_DRONES[1].repairRate);
assert.strictEqual(Tech.REPAIR_DRONES[2].fuelEfficiency, 2 * Tech.REPAIR_DRONES[1].fuelEfficiency);

Game.setFreeFly(true);
Game.setPracticeSpeedWear(career, true);
career.ship.repairDrone = null;
career.ship.condition = 1;
const oneSec = Sim.stepsForGameSeconds(1);
near(Game.forecastCondition(career, 1, oneSec, 0, 0, false, 100), 1 - 17 / strength, 1e-12,
	'in-flight forecast uses spaceSpeed without charging launch wear');
near(Game.forecastWearCost(career, 1, oneSec, 0, 0, false, 100),
	(17 / strength) * 2, 1e-12, 'forecast wear cost agrees with fixed-speed space wear');
near(Game.debrisWearCost(career, oneSec, 0.5, 100),
	Game.debrisWear(career, oneSec, 0.5, 100) * 2, 1e-12,
	'debris wear cost forwards flight speed');
console.log('SPEED WEAR + REPAIR EQUIPMENT OK');
