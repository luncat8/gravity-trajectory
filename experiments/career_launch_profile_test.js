/*
 * Launch profile vs exact departure: the analytical rail/escape estimate
 * (`GravityBot.careerLaunchProfile`) compared with the exact exit fan and
 * `careerDeparture` across seeded fields, ship masses, EMC tiers and charge
 * levels.
 *
 * Contract the fixture proves: the bands price the wells, not reachability.
 * Safety (asserted): a 'clear' claim never falls back to the launch world on
 * any exit bearing — the estimate is deterministic with no false-safe inside
 * its documented envelope (the gravity component). Calibration (measured):
 * 'clear' rows the exact fan cannot exit (cleared the well, no neighbour
 * reached) and 'captured' rows that still exit via below-escape hops; those
 * rates set how far the profile may rank without an exact check — reaching
 * any world always stays `careerDeparture`'s fact, and every band routes
 * decisive calls to it.
 * Run: node experiments/career_launch_profile_test.js   [SEEDS=n]
 */
'use strict';

const assert = require('assert');
const OrbitWorld = require('../orbit_world.js');
const OrbitSim = require('../orbit_sim.js');
const GravitySim = require('../gravity_sim.js');
const GravityGame = require('../gravity_game.js');
const OrbitTech = require('../orbit_tech.js');
const GravityBot = require('../gravity_bot.js');

/* --- pure estimate: formula, bands, record reuse ---------------------- */

const MU = GravitySim.MU;
const SOFT2 = GravitySim.SOFT2;
const UNMARGIN = GravityBot.CAREER_EXIT_UNCERTAINTY;
const out = {
	speedLimit: 0, energyKwh: 0, chargeMarginKwh: 0, launchable: false,
	escapeSpeed: 0, exitNeedSpeed: 0, exitFloorSpeed: 0, exitMargin: 0, exitBand: ''
};

function stubSim(strengths, xs, ys, radii) {
	return {
		gravityScale: 1, forceScale: 1, periodic: false, endless: false,
		worldW: OrbitWorld.WORLD_W, worldH: OrbitWorld.WORLD_H,
		bodyCount: strengths.length,
		strength: Float64Array.from(strengths),
		bodyX: Float64Array.from(xs), bodyY: Float64Array.from(ys),
		planetX: Float64Array.from(xs), planetY: Float64Array.from(ys),
		planetR: Float64Array.from(radii)
	};
}

for (const mass of [10, 24, 42]) {
	for (const catapult of [OrbitTech.CATAPULTS[0], OrbitTech.CATAPULTS[2], OrbitTech.CATAPULTS[4]]) {
		for (const charge of [0, 0.3, 5]) {
			const limit = OrbitTech.speedLimit(charge, mass, catapult, 0.8);
			const speed = limit * 0.9;
			const sim = stubSim([1], [0], [0], [10]);
			const result = GravityBot.careerLaunchProfile(out, sim, 0,
				mass, catapult, charge, 0.8, speed);
			assert.strictEqual(result, out, 'the caller-owned result is reused');
			assert.strictEqual(out.speedLimit, limit);
			assert.strictEqual(out.energyKwh, OrbitTech.launchEnergy(mass, catapult, speed));
			assert.strictEqual(out.chargeMarginKwh, charge - out.energyKwh);
			assert.strictEqual(out.launchable, speed > 0 && OrbitTech.canLaunch(charge, mass, catapult, speed, 0.8));
		}
	}
}

/* escape speed of one softened well: sqrt(2·mu·s/sqrt(R² + SOFT²)) from the
 * impact surface (all bearings share the depth of a lone central body) */
{
	const sim = stubSim([1], [0], [0], [10]);
	const depth = MU / Math.sqrt(100 + SOFT2);
	const escape = Math.sqrt(2 * depth);
	GravityBot.careerLaunchProfile(out, sim, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 400);
	assert.ok(Math.abs(out.escapeSpeed - escape) < 1e-9, 'single-well escape formula');
	assert.ok(Math.abs(out.exitNeedSpeed - escape * (1 + UNMARGIN)) < 1e-9);
	assert.ok(Math.abs(out.exitFloorSpeed - escape * (1 - UNMARGIN)) < 1e-9);
	assert.ok(Math.abs(out.exitMargin - (400 - out.exitNeedSpeed)) < 1e-9);
	assert.strictEqual(out.exitBand, 'clear');
	GravityBot.careerLaunchProfile(out, sim, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, out.exitNeedSpeed);
	assert.strictEqual(out.exitBand, 'clear', 'the upper corridor edge is inside the clear band');
	GravityBot.careerLaunchProfile(out, sim, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, out.exitNeedSpeed - 1e-6);
	assert.strictEqual(out.exitBand, 'boundary');
	GravityBot.careerLaunchProfile(out, sim, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, out.exitFloorSpeed + 1e-6);
	assert.strictEqual(out.exitBand, 'boundary');
	GravityBot.careerLaunchProfile(out, sim, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, out.exitFloorSpeed);
	assert.strictEqual(out.exitBand, 'captured', 'the lower corridor edge is inside the captured band');
	assert.ok(UNMARGIN > 0 && UNMARGIN < 0.5, 'a sane documented uncertainty margin');
}

/* the wells of the whole field are priced, not home alone: a heavy neighbour
 * raises the escape requirement (launch point at the home centre via R = 0,
 * where every bearing shares one exact depth) */
{
	const solo = stubSim([1], [0], [0], [0]);
	const pair = stubSim([1, 5], [0, 100], [0, 0], [0, 8]);
	const depth = MU / Math.sqrt(SOFT2) + 5 * MU / Math.sqrt(100 * 100 + SOFT2);
	const escape = Math.sqrt(2 * depth);
	GravityBot.careerLaunchProfile(out, solo, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 100);
	const soloEscape = out.escapeSpeed;
	GravityBot.careerLaunchProfile(out, pair, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 100);
	assert.ok(Math.abs(out.escapeSpeed - escape) < 1e-9, 'summed-well escape formula');
	assert.ok(out.escapeSpeed > soloEscape, 'a heavy neighbour must deepen the priced well');
}

/* a non-pushing field never binds a moving launch; a stationary query is not
 * a launch; periodic/endless fields have no calibrated model and are always
 * 'boundary' */
{
	const flat = stubSim([0], [0], [0], [10]);
	GravityBot.careerLaunchProfile(out, flat, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 50);
	assert.strictEqual(out.escapeSpeed, 0);
	assert.strictEqual(out.exitBand, 'clear');
	GravityBot.careerLaunchProfile(out, flat, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 0);
	assert.strictEqual(out.exitBand, 'captured');
	const pushing = stubSim([-1], [0], [0], [10]);
	GravityBot.careerLaunchProfile(out, pushing, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 1);
	assert.strictEqual(out.exitBand, 'clear');
	const periodic = stubSim([1], [0], [0], [10]);
	periodic.periodic = true;
	GravityBot.careerLaunchProfile(out, periodic, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 100);
	assert.strictEqual(out.exitBand, 'boundary', 'periodic fields stay on exact checks');
	const endless = stubSim([1], [0], [0], [10]);
	endless.endless = true;
	GravityBot.careerLaunchProfile(out, endless, 0, 10, OrbitTech.CATAPULTS[0], 1.5, 1, 100);
	assert.strictEqual(out.exitBand, 'boundary', 'endless fields stay on exact checks');
}

const noRail = GravityBot.careerLaunchProfile(out, stubSim([1], [0], [0], [10]), 0,
	10, null, 2, 1, 20);
assert.strictEqual(noRail.speedLimit, 0);
assert.strictEqual(noRail.energyKwh, Infinity);
assert.strictEqual(noRail.chargeMarginKwh, -Infinity);
assert.strictEqual(noRail.launchable, false);

/* --- seeded fixture: estimate bands vs exact exit and departure ------- */

const PLANETS = OrbitWorld.PLANETS;
const UNIVERSE = 13;
const SEEDS = Number(process.env.SEEDS || 5);
const SEED_LIST = [1, 2, 3, 42, 93293, 7, 11, 23, 55, 77].slice(0, SEEDS);
const MASSES = [10, 24, 38];
const GEARS = [
	[OrbitTech.CATAPULTS[0], OrbitTech.BATTERIES[0]],
	[OrbitTech.CATAPULTS[1], OrbitTech.BATTERIES[1]],
	[OrbitTech.CATAPULTS[2], OrbitTech.BATTERIES[2]]
];
const CHARGE_FRACTIONS = [0.25, 0.6, 1];
const mask = new Uint8Array(PLANETS);
mask.fill(1, 0, UNIVERSE);
const bot = new GravityBot(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);

function makeSeed(seed) {
	const trade = new OrbitSim(seed);
	trade.advanceTo(420);
	const strength = new Float64Array(PLANETS);
	for (let p = 0; p < UNIVERSE; p++) strength[p] = GravityGame.planetGravity(seed, p);
	const sim = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(mask);
	sim.setField(PLANETS, trade.planetR, strength, (t, outX, outY, count) => {
		for (let i = 0; i < count; i++) {
			outX[i] = trade.planetX[i];
			outY[i] = trade.planetY[i];
		}
	}, true);
	sim.setScales(1, 1);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, seed);
	const career = GravityGame.createCareer(GravityGame.createLedger());
	GravityGame.setCareerUniverse(career, mask, UNIVERSE);
	GravityGame.startCareer(career, sim, seed, trade, null, galaxy);
	bot.attachWorld(trade);
	bot.setPlanetMask(mask, UNIVERSE);
	bot.setScales(1, 1);
	bot.strength.set(strength);
	bot.probe.fieldT = trade.t;
	bot.probe.fieldRate = 1;
	return { trade, strength, career, sim };
}

/* snapped tier speeds exactly as `careerExitSpeed` probes them */
function tierSpeeds(cap) {
	const minU = GravitySim.SPEED_MIN * GravityGame.SPEED_STEPS;
	let capU = Math.floor(cap * GravityGame.SPEED_STEPS + 1e-9);
	const maxU = GravitySim.SPEED_MAX * GravityGame.SPEED_STEPS;
	if (capU > maxU) capU = maxU;
	if (capU < minU) return null;
	const marginU = Math.max(minU, Math.round(capU * 0.75));
	return [marginU / GravityGame.SPEED_STEPS, capU / GravityGame.SPEED_STEPS];
}

/* one launch per exit bearing: how many fall back to the launch world */
function fallbackBearingCount(planet, speed) {
	let home = 0;
	for (let a = 0; a < 16; a++) {
		const angle = (a + 0.5) / 16 * Math.PI * 2;
		bot.exitProbe.predictFast(planet, angle, speed, GravityGame.CAP_SECONDS);
		if (bot.exitProbe.predReason === GravitySim.END_IMPACT &&
			bot.exitProbe.predBody === planet) home++;
	}
	return home;
}

const tally = {
	rows: 0, capClear: 0, capBoundary: 0, capCaptured: 0,
	marginClear: 0, marginBoundary: 0, marginCaptured: 0,
	/* safety, asserted: a 'clear' claim contradicted by the physics */
	clearFallback: 0,
	/* calibration, measured: the bands vs the exact exit fan */
	capClearMissedExit: 0, capCapturedButExit: 0, capBoundaryExit: 0,
	marginClearMissedMargin: 0, marginCapturedButMargin: 0, marginBoundaryMargin: 0,
	starterRows: 0, starterClearMissed: 0, starterCapturedButExit: 0
};

function bandCount(tallyKey, band) {
	if (band === 'clear') tally[tallyKey + 'Clear']++;
	else if (band === 'captured') tally[tallyKey + 'Captured']++;
	else tally[tallyKey + 'Boundary']++;
}

const started = Date.now();
for (const seed of SEED_LIST) {
	const world = makeSeed(seed);
	const { career, sim } = world;
	bot.prepareCareerExitProbe(bot.probe);
	for (let planet = 0; planet < UNIVERSE; planet++) {
		for (const mass of MASSES) {
			for (const gear of GEARS) {
				const [catapult, battery] = gear;
				for (const fraction of CHARGE_FRACTIONS) {
					const charge = battery.capacity * fraction;
					const cap = OrbitTech.speedLimit(charge, mass, catapult, 1);
					const tiers = tierSpeeds(cap);
					if (!tiers) continue;
					const found = bot.careerExitSpeed(planet, cap);
					const exactExit = found > 0;
					const exactMargin = GravityGame.exitSpeedHasMargin(found, cap);
					tally.rows++;
					GravityBot.careerLaunchProfile(bot.careerProfileEstimate, sim, planet,
						mass, catapult, charge, 1, tiers[0]);
					const bandMargin = bot.careerProfileEstimate.exitBand;
					bandCount('margin', bandMargin);
					GravityBot.careerLaunchProfile(bot.careerProfileEstimate, sim, planet,
						mass, catapult, charge, 1, tiers[1]);
					const bandCap = bot.careerProfileEstimate.exitBand;
					bandCount('cap', bandCap);
					/* safety: no 'clear' claim may show a home fallback */
					if (bandMargin === 'clear' && fallbackBearingCount(planet, tiers[0]) > 0) {
						tally.clearFallback++;
						console.log('CLEAR-FALLBACK margin s' + seed + ' P' + planet + ' m' + mass +
							' ' + catapult.id + ' ch' + fraction);
					}
					if (bandCap === 'clear' && fallbackBearingCount(planet, tiers[1]) > 0) {
						tally.clearFallback++;
						console.log('CLEAR-FALLBACK cap s' + seed + ' P' + planet + ' m' + mass +
							' ' + catapult.id + ' ch' + fraction);
					}
					/* calibration: the same claims vs the exact exit fan */
					if (bandCap === 'clear' && !exactExit) {
						tally.capClearMissedExit++;
						console.log('CLEAR-MISS s' + seed + ' P' + planet + ' m' + mass +
							' ' + catapult.id + ' ch' + fraction + ' cap' + cap.toFixed(1));
					}
					if (bandCap === 'captured' && exactExit) tally.capCapturedButExit++;
					if (bandCap === 'boundary' && exactExit) tally.capBoundaryExit++;
					if (bandMargin === 'clear' && !exactMargin) tally.marginClearMissedMargin++;
					if (bandMargin === 'captured' && exactMargin) tally.marginCapturedButMargin++;
					if (bandMargin === 'boundary' && exactMargin) tally.marginBoundaryMargin++;
				}
			}
			/* exact careerDeparture fields vs the starter-state estimate:
			 * the same query careerDeparture makes for starterCanExit */
			const starterCap = OrbitTech.speedLimit(OrbitTech.BATTERIES[0].capacity,
				mass, OrbitTech.CATAPULTS[0], 1);
			const starterTiers = tierSpeeds(starterCap);
			if (!starterTiers) continue;
			const departure = bot.careerDeparture(career, planet, Infinity, mass, bot.probe, 1, false, true);
			GravityBot.careerLaunchProfile(bot.careerProfileEstimate, sim, planet,
				mass, OrbitTech.CATAPULTS[0], OrbitTech.BATTERIES[0].capacity, 1, starterTiers[0]);
			const bandStarter = bot.careerProfileEstimate.exitBand;
			tally.starterRows++;
			if (bandStarter === 'clear' && !departure.starterCanExit) tally.starterClearMissed++;
			if (bandStarter === 'captured' && departure.starterCanExit) tally.starterCapturedButExit++;
		}
	}
}

console.log('launch profile vs exact departure · seeds ' + SEED_LIST.join(','));
console.log('  ' + (Date.now() - started) + ' ms');
console.log(JSON.stringify(tally));
assert.strictEqual(tally.clearFallback, 0,
	"'clear' claimed where a bearing falls back to the launch world");
assert.ok(tally.capClear + tally.capBoundary + tally.capCaptured === tally.rows &&
	tally.marginClear + tally.marginBoundary + tally.marginCaptured === tally.rows,
	'the bands must partition the queries');
assert.ok(tally.rows > 1000, 'the fixture must cover a real matrix, got ' + tally.rows);
/* calibration tripwires: the measured rates (24 of 206 clear rows missed the
 * exact fan entirely, 1 starter row) must not drift unexamined */
assert.ok(tally.capClearMissedExit <= tally.capClear * 0.15,
	'cap-tier clear misses beyond the documented envelope: ' + tally.capClearMissedExit + '/' + tally.capClear);
assert.ok(tally.marginClearMissedMargin <= tally.marginClear * 0.3,
	'margin-tier clear misses beyond the documented envelope: ' + tally.marginClearMissedMargin + '/' + tally.marginClear);
assert.ok(tally.starterClearMissed <= Math.max(1, tally.starterRows * 0.02),
	'starter clear misses beyond the documented envelope: ' + tally.starterClearMissed + '/' + tally.starterRows);

/* --- exact potential-barrier lower bound: safety and field guards ---- */

{
	const policyOut = {};
	const lengthOffer = {
		discipline: GravityGame.SPORT_LENGTH, variant: '', planet: 4,
		minLength: 1800, minFarthest: 0
	};
	assert.strictEqual(GravityGame.sportPolicy(policyOut, lengthOffer), policyOut);
	assert.deepStrictEqual(policyOut, {
		objective: 'length', landingPolicy: 'acceptable', requiredBody: -1,
		allowCorrection: true, singleAttempt: false, minValue: 1800
	});
	GravityGame.sportPolicy(policyOut, {
		discipline: GravityGame.SPORT_MAXDIST, variant: 'emc-return', planet: 7,
		minLength: 0, minFarthest: 650
	});
	assert.deepStrictEqual(policyOut, {
		objective: 'farthest', landingPolicy: 'required', requiredBody: 7,
		allowCorrection: false, singleAttempt: true, minValue: 650
	});
	GravityGame.sportPolicy(policyOut, {
		discipline: GravityGame.SPORT_MAXDIST, variant: 'imp-landfar', planet: 9,
		minLength: 0, minFarthest: 700
	});
	assert.deepStrictEqual(policyOut, {
		objective: 'farthest', landingPolicy: 'acceptable', requiredBody: -1,
		allowCorrection: true, singleAttempt: true, minValue: 700
	});

	/* static bounded fields: zero exits at barrier * SAFE across extreme scales
	 * and a g=5 star neighbour; non-static/periodic/endless/precalc return 0 */
	const safe = GravityBot.CAREER_EXIT_BARRIER_SAFE;
	let barrierChecked = 0;
	let barrierPruned = 0;
	for (const gs of [0.5, 1, 2, 4]) {
		for (const seed of [1, 2, 3, 42, 93293]) {
			const trade = new OrbitSim(seed);
			trade.advanceTo(420);
			const strength = new Float64Array(PLANETS);
			for (let p = 0; p < UNIVERSE; p++) {
				strength[p] = p === 3 ? 5 : GravityGame.planetGravity(seed, p);
			}
			const sim = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
			sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
				trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
			sim.setPlanetMask(mask);
			sim.setField(PLANETS, trade.planetR, strength, (t, outX, outY, count) => {
				for (let i = 0; i < count; i++) {
					outX[i] = trade.planetX[i];
					outY[i] = trade.planetY[i];
				}
			}, true);
			sim.setScales(gs, 1);
			bot.attachWorld(trade);
			bot.setPlanetMask(mask, UNIVERSE);
			bot.setScales(gs, 1);
			bot.strength.set(strength);
			bot.probe.fieldT = trade.t;
			bot.probe.fieldRate = 1;
			bot.prepareCareerExitProbe(sim);
			for (let p = 0; p < UNIVERSE; p++) {
				const vb = bot.careerExitBarrier(p);
				if (!(vb > GravitySim.SPEED_MIN)) continue;
				barrierChecked++;
				const testSpeed = Math.min(GravitySim.SPEED_MAX, vb * safe - 1e-3);
				if (testSpeed < GravitySim.SPEED_MIN) continue;
				/* verify against an unpruned exact 16x2 exit fan */
				let exactHit = false;
				for (const frac of [0.75, 1]) {
					const spd = Math.max(GravitySim.SPEED_MIN, testSpeed * frac);
					for (let a = 0; a < 16; a++) {
						const ang = (a + 0.5) / 16 * Math.PI * 2;
						bot.exitProbe.predictFast(p, ang, spd, GravityGame.CAP_SECONDS);
						if (bot.exitProbe.predReason === GravitySim.END_IMPACT &&
							bot.exitProbe.predBody >= 0 && bot.exitProbe.predBody !== p) {
							exactHit = true;
							break;
						}
					}
					if (exactHit) break;
				}
				assert.strictEqual(exactHit, false,
					'barrier false-prune gs=' + gs + ' s=' + seed + ' P' + p + ' vb=' + vb.toFixed(2));
				const before = bot.careerActiveExitStats.exitBarrierPrunes;
				const beforeTraces = bot.careerActiveExitStats.exitTraces;
				assert.strictEqual(bot.careerExitSpeed(p, testSpeed), 0);
				if (bot.careerActiveExitStats.exitBarrierPrunes > before) {
					barrierPruned++;
					assert.strictEqual(bot.careerActiveExitStats.exitTraces, beforeTraces,
						'barrier prune must not run exit traces');
				}
			}
		}
	}
	assert.ok(barrierChecked > 50, 'expected substantial barrier coverage, got ' + barrierChecked);
	assert.ok(barrierPruned > 0, 'expected barrier pruning to fire on seeded high-G planets');
	bot.exitProbe.fieldStatic = false;
	assert.strictEqual(bot.careerExitBarrier(0), 0, 'moving fields skip the static barrier');
	bot.exitProbe.fieldStatic = true;
	bot.exitProbe.periodic = true;
	bot.exitProbe.periodicGrid_ = null;
	assert.strictEqual(bot.careerExitBarrier(0, 0xdeadbeef), 0, 'periodic fields without a solved grid skip the barrier');
	bot.exitProbe.periodic = false;
	bot.exitProbe.endless = true;
	assert.strictEqual(bot.careerExitBarrier(0), 0, 'endless fields skip the static barrier');
	bot.exitProbe.endless = false;
	bot.exitProbe.precalc = true;
	assert.strictEqual(bot.careerExitBarrier(0), 0, 'precalc fields skip the static barrier');
	bot.exitProbe.precalc = false;

	/* periodic FFT fields: zero false-prunes across extreme scales and a g=5
	 * star neighbour, using samplePhi and minImage embedded circles */
	let pChecked = 0;
	let pPruned = 0;
	const pMask = new Uint8Array(PLANETS);
	pMask.fill(1, 0, 32);
	for (const gs of [0.5, 1, 2, 4]) {
		for (const seed of [1, 42]) {
			const trade = new OrbitSim(seed, { periodic: true });
			trade.advanceTo(420);
			const strength = new Float64Array(PLANETS);
			for (let p = 0; p < 32; p++) {
				strength[p] = p === 3 ? 5 : GravityGame.planetGravity(seed, p);
			}
			const sim = new GravitySim(trade.worldW, trade.worldH);
			sim.setPeriodic(true);
			sim.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
				trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
			sim.setPlanetMask(pMask);
			sim.setField(PLANETS, trade.planetR, strength, (t, outX, outY, count) => {
				for (let i = 0; i < count; i++) {
					outX[i] = trade.planetX[i];
					outY[i] = trade.planetY[i];
				}
			}, true);
			sim.setScales(gs, 1);
			bot.attachWorld(trade);
			bot.setPlanetMask(pMask, 32);
			bot.setScales(gs, 1);
			bot.strength.set(strength);
			bot.probe.fieldT = trade.t;
			bot.probe.fieldRate = 1;
			bot.prepareCareerExitProbe(sim);
			for (let p = 0; p < 32; p++) {
				const vb = bot.careerExitBarrier(p);
				if (!(vb > GravitySim.SPEED_MIN)) continue;
				pChecked++;
				const testSpeed = Math.min(GravitySim.SPEED_MAX, vb * safe - 1e-3);
				if (testSpeed < GravitySim.SPEED_MIN) continue;
				let exactHit = false;
				for (const frac of [0.75, 1]) {
					const spd = Math.max(GravitySim.SPEED_MIN, testSpeed * frac);
					for (let a = 0; a < 16; a++) {
						const ang = (a + 0.5) / 16 * Math.PI * 2;
						bot.exitProbe.predictFast(p, ang, spd, GravityGame.CAP_SECONDS);
						if (bot.exitProbe.predReason === GravitySim.END_IMPACT &&
							bot.exitProbe.predBody >= 0 && bot.exitProbe.predBody !== p) {
							exactHit = true;
							break;
						}
					}
					if (exactHit) break;
				}
				assert.strictEqual(exactHit, false,
					'periodic barrier false-prune gs=' + gs + ' s=' + seed + ' P' + p + ' vb=' + vb.toFixed(2));
				const before = bot.careerActiveExitStats.exitBarrierPrunes;
				const beforeTraces = bot.careerActiveExitStats.exitTraces;
				assert.strictEqual(bot.careerExitSpeed(p, testSpeed), 0);
				if (bot.careerActiveExitStats.exitBarrierPrunes > before) {
					pPruned++;
					assert.strictEqual(bot.careerActiveExitStats.exitTraces, beforeTraces,
						'periodic barrier prune must not run exit traces');
				}
			}
		}
	}
	assert.ok(pChecked > 40, 'expected substantial periodic barrier coverage, got ' + pChecked);
	assert.ok(pPruned > 0, 'expected periodic barrier pruning to fire on seeded high-G planets');
	console.log('  barrier checked=' + barrierChecked + ' pruned=' + barrierPruned +
		' periodicChecked=' + pChecked + ' periodicPruned=' + pPruned);
}
console.log('career launch profile: ok');
