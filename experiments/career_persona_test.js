/*
 * Rival characters (0.8.2): the persona table and seeded cast draw, the cast
 * override parser, and the preference re-ranking — every character scores the
 * same raw money terms, only the persona delta differs, and a marginal
 * fixture flips the choice for exactly the persona it should. Headless,
 * node-only.
 * Run: node experiments/career_persona_test.js
 */
'use strict';

const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
const OrbitWorld = require(path.join(root, 'orbit_world.js'));
const OrbitTech = require(path.join(root, 'orbit_tech.js'));
const Sim = require(path.join(root, 'orbit_sim.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const GravityGame = require(path.join(root, 'gravity_game.js'));
const GravityBot = require(path.join(root, 'gravity_bot.js'));

const UNIVERSE = 13;
const DT = GravitySim.DT;
const ENTRY = GravityGame.COMPETE_ENTRY;
/* the own-rail landing worth (bot_career_score.js), mirrored for asserts */
const BUILT_PAD_VALUE = 2.5;
/* a departure stub rich enough for the claim pricing (battery + rail) */
const DEPARTURE = () => ({ ok: true, cost: 0, builds: false,
	canBuildStarter: true, source: 'own', physical: true, speed: 30,
	battery: { capacity: OrbitTech.BATTERIES[0].capacity },
	catapult: OrbitTech.CATAPULTS[0] });
let failures = 0;
function check(name, fn) {
	try { fn(); console.log('ok - ' + name); }
	catch (e) { failures++; console.log('FAIL - ' + name + ': ' + e.message); }
}
function finish() {
	if (failures > 0) { console.log(failures + ' failure(s)'); process.exit(1); }
	console.log('CAREER PERSONA OK · table, cast draw, marginal choices, live run');
}

/* ── the table and the draw ──────────────────────────────────────────── */

check('persona table: four IDs in order, frozen rows, uniform control', () => {
	assert.deepStrictEqual(GravityBot.CAREER_CHARACTER_IDS,
		['builder', 'emissary', 'rocketeer', 'racer']);
	const rows = GravityBot.CAREER_CHARACTERS;
	assert.deepStrictEqual(Object.keys(rows).sort(),
		['builder', 'emissary', 'racer', 'rocketeer', 'uniform']);
	for (const id in rows) {
		const row = rows[id];
		assert.strictEqual(row.id, id);
		for (const key of ['property', 'quest', 'burn', 'sport']) {
			assert.ok(Number.isFinite(row[key]) && row[key] > 0, id + '.' + key);
		}
		assert.strictEqual(Object.isFrozen(row), true, id + ' row frozen');
	}
	assert.deepStrictEqual(
		[rows.uniform.property, rows.uniform.quest, rows.uniform.burn, rows.uniform.sport],
		[1, 1, 1, 1], 'uniform is the unit-weight control');
	assert.strictEqual(rows.uniform.bribes, null, 'uniform keeps the seeded roll');
	assert.strictEqual(rows.builder.bribes, false);
	assert.strictEqual(rows.emissary.bribes, false);
	assert.strictEqual(rows.rocketeer.bribes, true);
	assert.strictEqual(rows.racer.bribes, true);
	assert.strictEqual(Object.isFrozen(rows), true);
});

check('the draw is a pure function of seed and rival index', () => {
	const bot = new GravityBot(1000, 1000);
	for (let seed = 1; seed <= 12; seed++) {
		for (let i = 0; i < 4; i++) {
			const id = bot.careerCharacterId(seed, i);
			assert.ok(GravityBot.CAREER_CHARACTER_IDS.includes(id));
			assert.strictEqual(bot.careerCharacterId(seed, i), id, 'repeatable');
			/* the draw must read the seat, not the controller state */
			const other = new GravityBot(500, 500);
			assert.strictEqual(other.careerCharacterId(seed, i), id);
		}
	}
	const seen = new Set();
	for (let seed = 1; seed <= 40; seed++) seen.add(bot.careerCharacterId(seed, 0));
	assert.ok(seen.size >= 3, 'the salt covers the table, got ' + seen.size);
});

check('careerApplyCharacter keeps the bribe flag coherent with the ID', () => {
	const bot = new GravityBot(1000, 1000);
	const career = GravityGame.createCareer(GravityGame.createLedger());
	bot.careerApplyCharacter(career, 'builder', 0);
	assert.strictEqual(career.character, 'builder');
	assert.strictEqual(career.bribeProne, false);
	bot.careerApplyCharacter(career, 'rocketeer', 0);
	assert.strictEqual(career.bribeProne, true);
	bot.careerApplyCharacter(career, 'racer', 3);
	assert.strictEqual(career.character, 'racer');
	assert.strictEqual(career.bribeProne, true);
	for (let i = 0; i < 6; i++) {
		bot.careerApplyCharacter(career, 'uniform', i);
		assert.strictEqual(career.character, 'uniform');
		assert.strictEqual(career.bribeProne, bot.careerBribeProne(i),
			'uniform keeps the seeded roll of seat ' + i);
	}
});

check('cast override wins per slot, dormant slots keep it, others draw', () => {
	const bot = new GravityBot(1000, 1000);
	assert.strictEqual(bot.careerCastId(0, 7), bot.careerCharacterId(7, 0), 'no override');
	bot.careerCast = ['racer'];
	assert.strictEqual(bot.careerCastId(0, 7), 'racer', 'override pins slot 0');
	assert.strictEqual(bot.careerCastId(1, 7), bot.careerCharacterId(7, 1), 'slot 1 draws');
	/* the dormant slot stays pinned for a later roster increase */
	assert.strictEqual(bot.careerCastId(3, 7), bot.careerCharacterId(7, 3));
	bot.careerCast = ['uniform', 'builder', 'emissary', 'rocketeer'];
	assert.strictEqual(bot.careerCastId(2, 7), 'emissary');
	assert.strictEqual(bot.careerCastId(4, 7), bot.careerCharacterId(7, 4), 'past the list');
});

check('the cast parser accepts known IDs and rejects the whole bad list', () => {
	assert.deepStrictEqual(GravityBot.parseCharacterCast('racer,uniform'), ['racer', 'uniform']);
	assert.deepStrictEqual(GravityBot.parseCharacterCast('builder,emissary,rocketeer,racer'),
		['builder', 'emissary', 'rocketeer', 'racer']);
	const notes = [];
	assert.strictEqual(GravityBot.parseCharacterCast('racer,bogus', n => notes.push(n)), null);
	assert.strictEqual(notes.length, 1, 'one visible note, no shifted slots');
	assert.strictEqual(GravityBot.parseCharacterCast(''), null);
	assert.strictEqual(GravityBot.parseCharacterCast(null), null);
	const long = [];
	for (let i = 0; i <= GravityBot.MAX_RIVALS; i++) long.push('racer');
	assert.strictEqual(GravityBot.parseCharacterCast(long.join(','), n => notes.push(n)), null);
	assert.strictEqual(notes.length, 2);
	assert.deepStrictEqual(GravityBot.validCharacterCast(['racer', 'builder']),
		['racer', 'builder']);
	assert.strictEqual(GravityBot.validCharacterCast(['nope']), null);
	assert.strictEqual(GravityBot.validCharacterCast('racer'), null);
	assert.strictEqual(GravityBot.validCharacterCast(null), null);
});

/* ── scoring: same raw terms, persona delta on top ───────────────────── */

/* one geometry + field for every scorer fixture, so the exit probe and the
 * two-leg plan price against a real field like the page's */
const FIELD_TRADE = new Sim(7);
const FIELD_MASK = new Uint8Array(OrbitWorld.PLANETS).fill(0);
FIELD_MASK.fill(1, 0, UNIVERSE);
const FIELD_STRENGTH = new Float64Array(GravitySim.MAX_BODIES).fill(0);
for (let p = 0; p < OrbitWorld.PLANETS; p++) {
	FIELD_STRENGTH[p] = FIELD_MASK[p] ? GravityGame.planetGravity(7, p) : 0;
}

/* one scorer with one probe, so every case differs only in its career row */
function scoreFixture(character) {
	const bot = new GravityBot(1000, 1000);
	const market = GravityGame.createMarket();
	const career = GravityGame.createCareer(GravityGame.createLedger(100));
	career.at = 0;
	career.hq = 0;
	career.index = 0;
	career.market = market;
	career.ship.mass = 10;
	career.pads[0].catapult = OrbitTech.CATAPULTS[0];
	bot.careerApplyCharacter(career, character, 0);
	bot.careerDeparture = DEPARTURE;
	bot.careerSiteValue = () => 0;
	const probe = bot.probe;
	probe.setField(OrbitWorld.PLANETS, FIELD_TRADE.planetR, FIELD_STRENGTH,
		(t, ox, oy, n) => {
			for (let i = 0; i < n; i++) {
				ox[i] = FIELD_TRADE.planetX[i];
				oy[i] = FIELD_TRADE.planetY[i];
			}
		}, true);
	probe.fieldT = FIELD_TRADE.t;
	probe.predReason = GravitySim.END_IMPACT;
	probe.predBody = 3;
	probe.predLength = 500;
	probe.predSteps = 600;
	probe.predFarthest = 0;
	probe.predLogCount = 1;
	probe.predLogPlanet[0] = 3;
	probe.predLogStep[0] = 600;
	/* the launch sim the scorer prices on: a real fielded world, its energy
	 * stubbed (the ship's rail pays nothing in the fixture) */
	const rail = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	rail.setField(OrbitWorld.PLANETS, FIELD_TRADE.planetR, FIELD_STRENGTH,
		(t, ox, oy, n) => {
			for (let i = 0; i < n; i++) {
				ox[i] = FIELD_TRADE.planetX[i];
				oy[i] = FIELD_TRADE.planetY[i];
			}
		}, true);
	rail.fieldT = FIELD_TRADE.t;
	rail.launchEnergy = () => 0;
	return { bot, market, career, probe, rail };
}

function raw(fix, score) {
	return {
		cash: fix.bot.careerEval.cash, credit: fix.bot.careerEval.credit,
		taskPay: fix.bot.careerEval.taskPay, cashNet: fix.bot.careerEval.cashNet,
		padValue: fix.bot.careerEval.padValue, exitCost: fix.bot.careerEval.exitCost,
		leg: fix.bot.careerEval.leg, bribe: fix.bot.careerEval.bribe, score
	};
}

function scoreLanding(fix, character) {
	if (character !== undefined) fix.bot.careerApplyCharacter(fix.career, character, 0);
	const score = fix.bot.careerScoreProbe(fix.career, fix.rail, 0, 100, fix.market, 0);
	assert.ok(Number.isFinite(score), 'fixture landing must score');
	return raw(fix, score);
}

check('uniform reproduces the control score with a zero persona delta', () => {
	const fix = scoreFixture('uniform');
	const out = scoreLanding(fix);
	assert.strictEqual(fix.bot.careerEval.persona, 0);
	assert.ok(Math.abs(out.score - (out.taskPay + out.padValue)) < 1e-9,
		'score is exactly the raw sum');
});

check('raw money terms are identical across personas, only the delta moves', () => {
	const control = scoreLanding(scoreFixture('uniform'));
	for (const id of ['builder', 'emissary', 'rocketeer', 'racer']) {
		const fix = scoreFixture(id);
		const out = scoreLanding(fix);
		for (const key of ['cash', 'credit', 'taskPay', 'cashNet', 'padValue', 'exitCost']) {
			assert.strictEqual(out[key], control[key], id + ' ' + key + ' unchanged');
		}
		assert.strictEqual(out.leg, control.leg);
		assert.strictEqual(out.bribe, control.bribe);
	}
});

check('quest weighting prices a delivery reward, once and on the same basis', () => {
	/* a loaded delivery whose landing completes it: reward 10 → emissary
	 * (quest 1.4) adds 0.4 × 10, racer (quest 0.85) subtracts 0.15 × 10 */
	const fix = scoreFixture('uniform');
	fix.career.contract = 0;
	fix.career.tasks[0] = {
		kind: GravityGame.TASK_DELIVERY, state: GravityGame.TASK_LOADED,
		from: 0, to: 3, reward: 10, tons: 1, fragile: false, deadline: 1e9,
		aboard: 0, medics: 0, patients: 0, capitalRefund: 0
	};
	const control = scoreLanding(fix, 'uniform');
	assert.strictEqual(fix.bot.careerEval.questCash, 10);
	const emissary = scoreLanding(fix, 'emissary');
	assert.ok(Math.abs(emissary.score - control.score - 4) < 1e-9,
		'emissary adds (1.4 − 1) × reward, got ' + (emissary.score - control.score));
	const racer = scoreLanding(fix, 'racer');
	assert.ok(Math.abs(racer.score - control.score + 1.5) < 1e-9, 'racer discounts it');
});

check('a sport prize is utility for the sport weight, never quest utility', () => {
	/* a live max-distance event the fixture's landing would win from the
	 * Capital: the entry credit is in the raw score, excluded from questCash */
	const fix = scoreFixture('uniform');
	fix.career.capitalPlanet = 0;
	fix.bot.probe.predFarthest = 500;
	const credit = (GravityGame.CAPITAL_REFUND - GravityGame.COMPETE_ENTRY) *
		GravityGame.LEG_CREDIT;
	for (const sport of [fix.career.sport, fix.career.tasks[GravityGame.COMPETE_SLOT]]) {
		sport.kind = GravityGame.TASK_COMPETE;
		sport.discipline = GravityGame.SPORT_MAXDIST;
		sport.variant = 'imp-landfar';
		sport.planet = 0;
		sport.minLength = 0;
		sport.minFarthest = 100;
		sport.baseReward = sport.pool = 5;
		sport.startsAt = 0;
		sport.deadline = 1e9;
		sport.enteredMask = 0;
		sport.attemptedMask = 0;
		sport.placedMask = 0;
		sport.winner = -1;
	}
	const control = scoreLanding(fix, 'uniform');
	assert.ok(Math.abs(fix.bot.careerEval.credit - credit) < 1e-9,
		'the entry credit is raw utility');
	assert.strictEqual(fix.bot.careerEval.sportCredit, credit);
	const emissary = scoreLanding(fix, 'emissary');
	assert.ok(Math.abs(emissary.score - control.score) < 1e-9,
		'the quest weight does not touch the sport prize');
});

check('property weighting scales the raw ownership benefit, not the costs', () => {
	/* a free claim on the landing planet: ownRaw is the claim's raw positive
	 * worth; exit cost, wear and the gravity penalty stay raw */
	const fix = scoreFixture('uniform');
	fix.bot.careerDeparture = () => ({ ...DEPARTURE(), cost: 2, builds: true });
	const control = scoreLanding(fix, 'uniform');
	const claimRaw = fix.bot.careerClaimRaw(fix.career, 3, -1,
		fix.bot.careerDeparture(), fix.career.ship.mass);
	assert.ok(claimRaw > 0, 'the stubbed claim has positive raw worth');
	const builder = scoreLanding(fix, 'builder');
	assert.ok(Math.abs(builder.score - control.score - 0.3 * claimRaw) < 1e-9,
		'builder adds (1.3 − 1) × claimRaw, got ' + (builder.score - control.score));
	const emissary = scoreLanding(fix, 'emissary');
	assert.ok(Math.abs(emissary.score - control.score + 0.15 * claimRaw) < 1e-9,
		'emissary discounts it');
	/* an own rail re-landed keeps its positive worth in ownRaw too */
	const home = scoreFixture('uniform');
	home.career.pads[3].catapult = OrbitTech.CATAPULTS[1];
	const homeControl = scoreLanding(home, 'uniform');
	const homeBuilder = scoreLanding(home, 'builder');
	const ownRaw = BUILT_PAD_VALUE +
		(OrbitTech.CATAPULTS[1].tier - 1) * 0.1;
	assert.ok(Math.abs(homeBuilder.score - homeControl.score - 0.3 * ownRaw) < 1e-9,
		'an own rail is property the same way');
});

check('a marginal quest flips only the emissary between two landings', () => {
	/* one bot, two candidate landings from the same pad: landing 3 claims a
	 * pad (raw claim worth 4), landing 5 completes a loaded delivery worth 3
	 * and claims nothing. Uniform and builder take the claim; the emissary's
	 * quest weight takes the delivery — the choice moved for exactly the
	 * persona it should. */
	function fixture(character, body, quest) {
		const fix = scoreFixture(character);
		fix.bot.careerDeparture = (career, planet) =>
			planet === 3 ? { ...DEPARTURE(), builds: true }
				: { ...DEPARTURE(), builds: false };
		fix.bot.probe.predBody = body;
		fix.bot.probe.predLogPlanet[0] = body;
		if (quest) {
			fix.career.contract = 0;
			fix.career.tasks[0] = {
				kind: GravityGame.TASK_DELIVERY, state: GravityGame.TASK_LOADED,
				from: 0, to: 5, reward: 1, tons: 1, fragile: false, deadline: 1e9,
				aboard: 0, medics: 0, patients: 0, capitalRefund: 0
			};
		}
		const score = fix.bot.careerScoreProbe(fix.career, fix.rail, 0, 100, fix.market, 0);
		assert.ok(Number.isFinite(score), 'candidate must score');
		return score;
	}
	const pick = character => fixture(character, 3, false) > fixture(character, 5, true)
		? 'claim' : 'quest';
	assert.strictEqual(pick('uniform'), 'claim');
	assert.strictEqual(pick('builder'), 'claim');
	assert.strictEqual(pick('emissary'), 'quest', 'the emissary quest weight flips up');
	assert.strictEqual(pick('racer'), 'quest', 'the racer quest discount flips down');
});

/* ── route coverage: a scoring lever, not a persona weight ────────────── */

/* One landing priced twice with the same probe: with the lever off the score
 * is the raw sum on every persona; with it on the score moves by exactly
 * `careerCoverValue` times the harvests the trace collects after the pad,
 * and it moves for every character alike — coverage is a plain score term,
 * not a persona delta. The origin's own row (still inside, or paid before the
 * shot) is never coverage. */
check('route coverage prices harvests after the pad, for every persona', () => {
	const planted = [3, 0, 3, 5];
	const setLog = fix => {
		fix.bot.probe.predLogCount = planted.length;
		for (let i = 0; i < planted.length; i++) {
			fix.bot.probe.predLogPlanet[i] = planted[i];
			fix.bot.probe.predLogStep[i] = 300 + i;
		}
	};
	const off = scoreLanding(scoreFixture('uniform'));
	for (const id of ['uniform', 'builder', 'emissary', 'rocketeer', 'racer']) {
		const fix = scoreFixture(id);
		setLog(fix);
		fix.bot.careerCoverValue = 0;
		const control = scoreLanding(fix);
		const controlPersona = fix.bot.careerEval.persona;
		assert.strictEqual(fix.bot.careerEval.cover, 0, id + ' prices nothing with the lever off');
		assert.ok(Math.abs(control.score - (control.taskPay + control.padValue -
			fix.bot.careerRadarAvoid(fix.career, 3, 0, control.taskPay + control.padValue,
				GravitySim.gameSeconds(600)) + fix.bot.careerEval.persona)) < 1e-9,
			id + ' keeps the control score with the lever off');
		fix.bot.careerCoverValue = 0.5;
		const priced = scoreLanding(fix);
		assert.strictEqual(fix.bot.careerEval.harvests, 3, id + ' counts the three rows after P0');
		assert.strictEqual(fix.bot.careerEval.cover, 1.5);
		assert.ok(Math.abs(priced.score - control.score - 1.5) < 1e-9,
			id + ' adds exactly the coverage term: ' + priced.score + ' vs ' + control.score);
		assert.strictEqual(priced.taskPay, control.taskPay, id + ' raw money unchanged');
		assert.strictEqual(fix.bot.careerEval.persona, controlPersona,
			id + ' coverage is not a persona delta');
	}
	assert.ok(Math.abs(scoreLanding(scoreFixture('uniform')).score - off.score) < 1e-9,
		'the default lever is off');
});

check('a marginal coverage edge flips a claim for a wider route', () => {
	/* Same claim-vs-quest pair as the persona flip above, sized so the raw
	 * money is close: landing 3 claims a pad (raw claim worth 4), landing 5
	 * completes a loaded delivery worth 0.5 and sweeps one more system on
	 * the way. Uniform takes the claim on raw money; pricing the second
	 * harvested system makes the wider route win. Only the new lever moved. */
	function fixture(cover, body, quest) {
		const fix = scoreFixture('uniform');
		fix.bot.careerCoverValue = cover;
		fix.bot.careerDeparture = (career, planet) =>
			planet === 3 ? { ...DEPARTURE(), builds: true }
				: { ...DEPARTURE(), builds: false };
		fix.bot.probe.predBody = body;
		const rows = body === 3 ? [3] : [5, 1];
		fix.bot.probe.predLogCount = rows.length;
		for (let i = 0; i < rows.length; i++) {
			fix.bot.probe.predLogPlanet[i] = rows[i];
			fix.bot.probe.predLogStep[i] = 300 + i;
		}
		if (!quest) return fix.bot.careerScoreProbe(fix.career, fix.rail, 0, 100, fix.market, 0);
		fix.career.contract = 0;
		fix.career.tasks[0] = {
			kind: GravityGame.TASK_DELIVERY, state: GravityGame.TASK_LOADED,
			from: 0, to: 5, reward: 0.5, tons: 1, fragile: false, deadline: 1e9,
			aboard: 0, medics: 0, patients: 0, capitalRefund: 0
		};
		return fix.bot.careerScoreProbe(fix.career, fix.rail, 0, 100, fix.market, 0);
	}
	const pick = cover => fixture(cover, 3, false) > fixture(cover, 5, true) ? 'claim' : 'route';
	assert.strictEqual(pick(0), 'claim', 'the control takes the claim');
	assert.strictEqual(pick(0.75), 'route', 'a wider route wins once coverage is priced');
});

check('the burn hurdle scales with the persona, a debug override wins', () => {
	const bot = new GravityBot(1000, 1000);
	const career = GravityGame.createCareer(GravityGame.createLedger());
	const base = 2; /* CAREER_BURN_MIN_GAIN, the measured default */
	for (const id of ['uniform', 'builder', 'emissary']) {
		bot.careerApplyCharacter(career, id, 0);
		assert.strictEqual(bot.careerBurnGainOf(career), base, id + ' keeps the default');
	}
	bot.careerApplyCharacter(career, 'rocketeer', 0);
	assert.ok(Math.abs(bot.careerBurnGainOf(career) - base * 0.7) < 1e-9);
	bot.careerApplyCharacter(career, 'racer', 0);
	assert.ok(Math.abs(bot.careerBurnGainOf(career) - base * 0.85) < 1e-9);
	bot.careerBurnGain = 99;
	assert.strictEqual(bot.careerBurnGainOf(career), 99, 'the bench knob still wins');
	bot.careerBurnGain = base;
});

/* ── the race entry gate: marginal pool, racer accepts, others decline ─ */

function entryFixture(character, pool) {
	const trade = new Sim(7);
	const market = GravityGame.createMarket();
	const mask = new Uint8Array(OrbitWorld.PLANETS).fill(0);
	mask.fill(1, 0, UNIVERSE);
	GravityGame.resetMarket(market);
	GravityGame.applyMarketUniverse(market, mask, UNIVERSE);
	GravityGame.applyMarketSpecials(market, trade.world);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, 7);
	GravityGame.bindRun(market, galaxy, trade.world);
	const sim = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	const strength = new Float64Array(GravitySim.MAX_BODIES).fill(0);
	for (let p = 0; p < OrbitWorld.PLANETS; p++) strength[p] = mask[p] ? GravityGame.planetGravity(7, p) : 0;
	sim.setField(OrbitWorld.PLANETS, trade.planetR, strength, (t, ox, oy, n) => {
		for (let i = 0; i < n; i++) { ox[i] = trade.planetX[i]; oy[i] = trade.planetY[i]; }
	}, true);
	sim.fieldT = trade.t;
	const career = GravityGame.createCareer(GravityGame.createLedger(100));
	GravityGame.setCareerUniverse(career, mask, UNIVERSE);
	GravityGame.startCareer(career, sim, 7, trade, null, galaxy);
	sim.bodyCount = UNIVERSE;
	career.index = 0;
	const bot = new GravityBot(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	bot.careerApplyCharacter(career, character, 0);
	/* a length race on the company's own pad: one other entrant, a marginal
	 * pool so the share is ENTRY − 0.2 */
	const sport = galaxy.sport;
	sport.kind = GravityGame.TASK_COMPETE;
	sport.discipline = GravityGame.SPORT_LENGTH;
	sport.planet = career.at;
	sport.minLength = 30;
	sport.minFarthest = 0;
	sport.variant = '';
	sport.baseReward = sport.pool = pool;
	sport.startsAt = 0;
	sport.deadline = 1e9;
	sport.enteredMask = 1 << 3;
	sport.attemptedMask = 0;
	sport.placedMask = 0;
	sport.winner = -1;
	/* the board mirror shows the event (what syncSportSlot does per career) */
	const mirror = career.tasks[GravityGame.COMPETE_SLOT];
	mirror.kind = GravityGame.TASK_COMPETE;
	mirror.planet = sport.planet;
	mirror.discipline = sport.discipline;
	mirror.minLength = sport.minLength;
	mirror.minFarthest = sport.minFarthest;
	mirror.variant = sport.variant;
	mirror.reward = sport.pool;
	mirror.startsAt = sport.startsAt;
	mirror.deadline = sport.deadline;
	/* a plan that meets the discipline from the standing rail */
	const plan = {
		origin: career.at, body: (career.at + 1) % UNIVERSE, angle: 1, speed: 100,
		length: 500, farthest: 0, steps: 600, fuelKg: 0, fee: 0, cashNet: 5,
		exitCost: 0, score: 4, intent: false
	};
	return { bot, career, sim, sport, plan };
}

check('the entry surplus gate: racer buys a losing share, uniform and builder wait', () => {
	/* one other entrant, pool 0.6 → the share is 0.3, a 0.20 loss on ENTRY */
	for (const id of ['uniform', 'builder', 'emissary']) {
		const f = entryFixture(id, 0.6);
		assert.strictEqual(f.bot.careerRaceEntry(f.career, f.sim, f.plan, 10), false,
			id + ' declines a below-stake share');
		assert.strictEqual(f.career.sportEntries, 0);
	}
	const racer = entryFixture('racer', 0.6);
	assert.strictEqual(racer.bot.careerRaceEntry(racer.career, racer.sim, racer.plan, 10),
		true, 'racer takes the appetite loss');
	assert.strictEqual(racer.career.sportEntries, 1, 'the entry counter moved');
	assert.strictEqual((racer.sport.enteredMask & (1 << racer.career.index)) !== 0, true);
	/* a healthy pool: every persona enters */
	for (const id of ['uniform', 'builder']) {
		const f = entryFixture(id, 4);
		assert.strictEqual(f.bot.careerRaceEntry(f.career, f.sim, f.plan, 10), true,
			id + ' takes a surplus share');
	}
});

/* ── the live run: assignment, first trace line, determinism, roster ─── */

function runWorld(seed, cast, seconds) {
	const trade = new Sim(seed);
	trade.advanceTo(420);
	const gravity = new GravitySim(trade.worldW, trade.worldH);
	gravity.setPlanets(OrbitWorld.PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	const mask = new Uint8Array(OrbitWorld.PLANETS).fill(0);
	mask.fill(1, 0, UNIVERSE);
	gravity.setPlanetMask(mask);
	const strength = new Float64Array(GravitySim.MAX_BODIES).fill(1);
	for (let p = 0; p < OrbitWorld.PLANETS; p++) {
		strength[p] = mask[p] ? GravityGame.planetGravity(seed, p) : 0;
	}
	gravity.setField(OrbitWorld.PLANETS, trade.planetR, strength, (t, ox, oy, n) => {
		for (let i = 0; i < n; i++) { ox[i] = trade.planetX[i]; oy[i] = trade.planetY[i]; }
	}, true);
	gravity.fieldT = trade.t;
	const market = GravityGame.createMarket();
	GravityGame.resetMarket(market);
	GravityGame.applyMarketUniverse(market, mask, UNIVERSE);
	GravityGame.applyMarketSpecials(market, trade.world);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, seed);
	GravityGame.bindRun(market, galaxy, trade.world);
	const bot = new GravityBot(trade.worldW, trade.worldH);
	bot.attachWorld(trade);
	bot.reset(seed, GravityGame.RULE_CAREER, 'normal', GravityGame.PLAYER_USER,
		[GravityGame.PLAYER_BOT, GravityGame.PLAYER_BOT]);
	bot.setPlanetMask(mask, UNIVERSE);
	for (let p = 0; p < OrbitWorld.PLANETS; p++) bot.strength[p] = strength[p];
	GravityGame.prepareCareerStarts(galaxy, trade.world, trade, mask, UNIVERSE,
		1 + bot.count, gravity);
	const player = GravityGame.createCareer(GravityGame.createLedger());
	GravityGame.setCareerUniverse(player, mask, UNIVERSE);
	GravityGame.startCareer(player, gravity, seed, trade, null, galaxy);
	bot.careerCast = cast || null;
	bot.startCareers(galaxy, seed, trade);
	for (let i = 0; i < galaxy.actors.length; i++) {
		const hq = galaxy.actors[i].hq;
		if (hq < 0) continue;
		strength[hq] = 1;
		bot.strength[hq] = 1;
	}
	const steps = Math.round(seconds / DT);
	for (let step = 1; step <= steps; step++) {
		GravityGame.careerAdvance(player, 1);
		bot.stepCareer(step, market, trade);
		trade.advanceTo(trade.t + DT);
	}
	return { trade, gravity, market, galaxy, player, bot, mask, strength };
}

function snapshot(w) {
	return w.bot.rivals.slice(0, w.bot.count).map(r => r.career.ledger.purse.toFixed(6) +
		'/' + r.career.flights + '/' + r.career.pads.filter(p => p.catapult).length)
		.join('|') + '#' + w.player.ledger.purse.toFixed(6);
}

check('a live run assigns the cast, traces the persona, and never crashes', () => {
	const w = runWorld(7, ['racer', 'builder'], 320);
	assert.strictEqual(w.bot.rivals[0].career.character, 'racer');
	assert.strictEqual(w.bot.rivals[1].career.character, 'builder');
	const first = w.bot.traceByActor[0][0].line;
	assert.ok(first.includes('racer · prop 0.85 · quest 0.85 · burn 0.85 · sport 1.5'),
		'the first trace line names the persona: ' + first);
	const second = w.bot.traceByActor[1][0].line;
	assert.ok(second.includes('builder · prop 1.3'), 'builder traced too');
	/* the run's money stayed lawful: purses and the fuel invariant */
	for (const r of w.bot.rivals) {
		assert.ok(r.career.ledger.purse >= -1e-9);
		assert.ok(r.career.ship.fuelKg <= r.career.ship.tank.fuelCap + 1e-9);
	}
});

check('the uniform cast is the control: two runs agree bit for bit', () => {
	const a = snapshot(runWorld(11, ['uniform', 'uniform'], 300));
	const b = snapshot(runWorld(11, ['uniform', 'uniform'], 300));
	assert.strictEqual(a, b, 'the uniform control is deterministic');
	const w = runWorld(11, ['uniform', 'uniform'], 1);
	for (const r of w.bot.rivals) {
		assert.strictEqual(r.career.character, 'uniform');
		assert.strictEqual(r.career.bribeProne, w.bot.careerBribeProne(
			w.bot.rivals.indexOf(r)));
	}
});

check('a roster addition follows the override, a re-add redraws the same ID', () => {
	const w = runWorld(7, ['racer', 'emissary', 'builder'], 40);
	const free = [];
	for (let p = 0; p < UNIVERSE; p++) {
		if (!w.mask[p]) continue;
		let hq = false;
		for (let i = 0; i < w.galaxy.actors.length; i++) {
			if (w.galaxy.actors[i].hq === p) hq = true;
		}
		if (!hq) free.push(p);
	}
	assert.ok(free.length > 0, 'the fixture has a free planet');
	const before = w.bot.count;
	w.bot.addCareerRival(w.galaxy, w.trade, free[0], w.trade.t / DT,
		GravityGame.START_PLANET);
	assert.strictEqual(w.bot.count, before + 1);
	assert.strictEqual(w.bot.rivals[before].career.character, 'builder',
		'the override covers the new slot');
	w.bot.removeCareerRival();
	assert.strictEqual(w.bot.count, before);
	w.bot.addCareerRival(w.galaxy, w.trade, free[0], w.trade.t / DT,
		GravityGame.START_PLANET);
	assert.strictEqual(w.bot.rivals[before].career.character, 'builder',
		'a removed and re-added slot follows the same rule');
	/* existing slots keep their IDs when another company joins */
	assert.strictEqual(w.bot.rivals[0].career.character, 'racer');
	assert.strictEqual(w.bot.rivals[1].career.character, 'emissary');
	/* slots past a shorter override use the hash draw */
	const short = runWorld(7, ['racer'], 1);
	assert.strictEqual(short.bot.rivals[1].career.character,
		short.bot.careerCharacterId(7, 1), 'unspecified slots draw');
});

check('the first trace line of a seeded cast names the drawn persona', () => {
	const w = runWorld(3, null, 40);
	for (let i = 0; i < w.bot.count; i++) {
		const id = w.bot.rivals[i].career.character;
		assert.ok(GravityBot.CAREER_CHARACTER_IDS.includes(id));
		assert.ok(w.bot.traceByActor[i][0].line.includes(id + ' · prop '),
			'trace names the drawn persona: ' + w.bot.traceByActor[i][0].line);
	}
});

finish();
