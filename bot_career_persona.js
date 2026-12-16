/*
 * Rival characters (0.8.2): the immutable persona table, the seeded cast
 * draw, the one cast override parser shared by the page URL and the benches,
 * the shared race-evaluation scratch, and the persona shop block the shared
 * safety floor leaves eligible (the engine + tank pair a rocketeer or racer
 * fits).
 * not here: where a weight applies → bot_career_{score,shop,burn,shot}.js;
 * the fan that fills the race scratch → bot_career_shot.js;
 * assignment and persistence → bot_career_loop.js, saved_map.js
 *
 * Part of GravityBot (load order: PARTS in gravity_bot.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityBot.part('bot_career_persona.js', attach)
)(function (GravityBot, inner) {
	'use strict';
	const {
		GravitySim, GravityGame, OrbitWorld, OrbitTech, TAU, MAX_RIVALS, CAREER_BURN_MIN_GAIN,
		CAREER_PURSE_RESERVE, careerRefundEscrow, careerTraceIndex, careerNextItem, careerPrice
	} = inner;

	/* ── the persona table ────────────────────────────────────────────────
	 * Four preferences over one career controller. A row re-ranks legal
	 * actions; it never alters cash flow, legality or the candidate search.
	 * `bribes: null` keeps the seeded `careerBribeProne` roll (the uniform
	 * control and YOU); the four characters take the table's answer.
	 * 0.8.3 fast pass: the 0.8.2 paired A/B measured every starting row
	 * 3.5–4.3 cr behind the uniform control over 1200 s, so the deviations
	 * from unit weight were halved — flavor order kept. The re-run (see
	 * archive/0.8.3-worklog.md) left racer near parity and emissary above
	 * the control; builder and rocketeer still trail it in final *purse*,
	 * and a second halving probe changed nothing beyond seed noise — the
	 * residue is mechanism-level (pad property and burns/bribes, which the
	 * purse metric does not value), so it waits for the precision pass's
	 * asset-valued comparison, not more weight shaving. */
	const CAREER_CHARACTER_IDS = ['builder', 'emissary', 'rocketeer', 'racer'];
	const CAREER_CHARACTERS = {
		builder:   { id: 'builder',   property: 1.3, quest: 0.9, burn: 1.0, sport: 0.75, bribes: false },
		emissary:  { id: 'emissary',  property: 0.85, quest: 1.4, burn: 1.0, sport: 0.75, bribes: false },
		rocketeer: { id: 'rocketeer', property: 0.9, quest: 0.95, burn: 0.7, sport: 0.9, bribes: true },
		racer:     { id: 'racer',     property: 0.85, quest: 0.85, burn: 0.85, sport: 1.5, bribes: true },
		/* benchmark/debug control, not a fifth advertised character */
		uniform:   { id: 'uniform',   property: 1.0, quest: 1.0, burn: 1.0, sport: 1.0, bribes: null }
	};
	for (const id in CAREER_CHARACTERS) Object.freeze(CAREER_CHARACTERS[id]);
	Object.freeze(CAREER_CHARACTERS);
	Object.freeze(CAREER_CHARACTER_IDS);

	/* dedicated draw salt: independent of the task, sport, world and
	 * seat-search draws that already read a rival seed */
	const SALT_CHARACTER = 0x2b7e;

	/* The intrinsic value of one live qualifying attempt, in score terms: the
	 * appetite slack a persona's sport weight buys or pays when racing against
	 * the shared ordinary plan. Unit weight keeps the control policy. */
	const CAREER_RACE_UTILITY = 1;

	/* ── identity ── draw, resolve, assign */

	/* hash → ID: `hashBits(rivalSeed(seed, index), 5, SALT_CHARACTER)` modulo
	 * the four IDs in the fixed documented order above */
	GravityBot.prototype.careerCharacterDraw = function (seed, index) {
		return OrbitWorld.hashBits(GravityGame.rivalSeed(seed >>> 0, index), 5, SALT_CHARACTER) %
			CAREER_CHARACTER_IDS.length;
	};

	GravityBot.prototype.careerCharacterId = function (seed, index) {
		return CAREER_CHARACTER_IDS[this.careerCharacterDraw(seed, index)];
	};

	/* resolve the row without allocating; unknown or absent IDs are uniform */
	GravityBot.prototype.careerPersona = function (career) {
		const row = career && CAREER_CHARACTERS[career.character];
		return row || CAREER_CHARACTERS.uniform;
	};

	/* one rival slot: the cast override wins, then the seeded draw */
	GravityBot.prototype.careerCastId = function (index, seed) {
		if (this.careerCast && this.careerCast[index]) return this.careerCast[index];
		return this.careerCharacterId(seed, index);
	};

	/* Assign the identity and keep the saved bribe flag coherent with it. */
	GravityBot.prototype.careerApplyCharacter = function (career, id, index) {
		const row = CAREER_CHARACTERS[id] || CAREER_CHARACTERS.uniform;
		career.character = row.id;
		career.bribeProne = row.bribes === null ? this.careerBribeProne(index) : row.bribes;
		return row;
	};

	/* the company's first trace line: the ID and the resolved row */
	function personaTraceText(row) {
		return row.id + ' · prop ' + row.property + ' · quest ' + row.quest +
			' · burn ' + row.burn + ' · sport ' + row.sport + ' · bribes ' +
			(row.bribes === null ? 'seeded' : row.bribes ? 'yes' : 'no');
	}
	GravityBot.personaTraceText = personaTraceText;

	/* ── cast override ── one parser for the page URL and the benches */

	/* A comma list of 1..MAX_RIVALS known IDs (including `uniform` for
	 * controls). Rejects the whole list on any unknown ID — never shifts
	 * slots, ignores a name or truncates. Returns the ID array, or null with
	 * `fail(reason)` called. Overrides past a smaller roster stay valid for a
	 * later roster increase; slots past the list use the seeded draw. */
	GravityBot.parseCharacterCast = function (text, fail) {
		const reject = why => { if (fail) fail(why); return null; };
		if (typeof text !== 'string' || text.trim() === '') return reject('empty cast');
		const ids = text.split(',');
		if (ids.length > MAX_RIVALS) return reject('more than ' + MAX_RIVALS + ' slots');
		for (let i = 0; i < ids.length; i++) {
			if (!Object.prototype.hasOwnProperty.call(CAREER_CHARACTERS, ids[i])) {
				return reject('unknown character "' + ids[i] + '"');
			}
		}
		return ids;
	};

	/* a valid cast for a saved/imported record, or null (absent = seeded) */
	GravityBot.validCharacterCast = function (chars) {
		return Array.isArray(chars) && chars.length > 0 &&
			GravityBot.parseCharacterCast(chars.join(',')) !== null ? chars : null;
	};

	/* ── the shared race scratch (0.8.2 §1 prerequisite) ───────────────────
	 * One qualifying-candidate slot per search, shared by every character:
	 * the fan fills it, careerRaceIntent prices it against the ordinary plan
	 * and the winner is committed through the ordinary queued shot.
	 * Plan-shaped, so the winner can be flown as the plan. */
	const raceScratch = () => ({
		origin: -1, angleU: 0, speedU: 0, angle: 0, speed: 0, body: -1, score: -Infinity,
		taskPay: 0, cashNet: 0, padValue: 0, bribe: 0, fee: 0, energy: 0, wait: 0,
		exitCost: Infinity, exitSource: '', builds: false, fromBook: false, leg: GravityGame.LEG_NONE,
		length: 0, farthest: 0, steps: 0, burnGain: 0, burnBody: -1,
		fuelKg: 0, fuelProducedKg: 0, fuelBoughtKg: 0,
		cash: 0, credit: 0, questCash: 0, sportCredit: 0,
		qualifies: false, landAt: Infinity, ordinary: -Infinity, intent: false
	});
	GravityBot.prototype.careerRace = raceScratch();

	/* the live event this company may evaluate from `origin`, or null: not a
	 * fleet context, the start planet only, inside the window, attempt open */
	GravityBot.prototype.careerRaceLive = function (career, origin, runStep) {
		if (career.fleetShip || career.ended !== GravityGame.CAREER_OPEN || origin < 0) return null;
		const sport = GravityGame.sportStateOf(career);
		if (sport.kind !== GravityGame.TASK_COMPETE || origin !== sport.planet) return null;
		if (runStep > sport.deadline || !GravityGame.sportAttemptLive(career, sport)) return null;
		return sport;
	};

	GravityBot.prototype.careerRaceReset = function () {
		const race = this.careerRace;
		const stats = this.careerRaceSearchStats;
		stats.candidates = 0;
		stats.traces = 0;
		stats.qualified = 0;
		stats.exactExit = 0;
		stats.exitCacheHits = 0;
		stats.exitCacheMisses = 0;
		stats.exitBarrierPrunes = 0;
		stats.exitTraces = 0;
		stats.exitSteps = 0;
		stats.reachTraces = 0;
		race.qualifies = false;
		race.landAt = Infinity;
		race.score = -Infinity;
		race.ordinary = -Infinity;
		race.intent = false;
		race.origin = -1;
	};

	/* game steps from now until a candidate launched at `angle` lands: the
	 * barrel hold (an entered company on the race planet waits for the gun)
	 * plus the flight itself */
	GravityBot.prototype.careerRaceLandAt = function (career, origin, angle, steps, runStep) {
		const holdStep = GravityGame.sportHoldStep(career, origin, runStep);
		const period = GravityGame.turretPeriod(career.galaxy, origin);
		const gun = GravityGame.turretAngle(career.galaxy, origin, holdStep * GravitySim.DT);
		let delta = angle - gun;
		delta -= Math.floor(delta / TAU) * TAU;
		const wait = delta < 0.02 ? 0 : delta / TAU * period;
		return holdStep - runStep + Math.ceil(wait / GravitySim.DT) + steps;
	};

	/* ── the engine + tank shop block ──────────────────────────────────────
	 * A useful engine with a tank and affordable fuel: one rung per pass, the
	 * heavier fit must still leave the pad it stands on, and the purse covers
	 * engine, tank, a full tank of fuel and the launch reserve. `impOnly`
	 * gates a racer on a live IMP-landfar event (or none): an engine bought
	 * solely for an EMC-only event is no strategy. */
	function liveImpEvent(career) {
		const sport = GravityGame.sportStateOf(career);
		if (sport.kind !== GravityGame.TASK_COMPETE) return true;
		return sport.discipline === GravityGame.SPORT_MAXDIST && sport.variant === 'imp-landfar';
	}

	GravityBot.prototype.careerEngineShop = function (career, sim, runStep) {
		if (career.ended !== GravityGame.CAREER_OPEN || career.at < 0 || career.arrested ||
			career.evacuating) return false;
		if (!this.careerEngineWanted(career)) return false;
		const engine = careerNextItem(career, OrbitTech.KIND_ENGINE, OrbitTech.ENGINES,
			career.ship.engine);
		if (!engine) return false;
		const wantTank = !career.ship.tank || career.ship.tank.fuelCap <= 0;
		const tank = wantTank ? careerNextItem(career, OrbitTech.KIND_TANK, OrbitTech.TANKS,
			career.ship.tank) : career.ship.tank;
		if (wantTank && !tank) return false;
		const fuelKg = tank ? tank.fuelCap - career.ship.fuelKg : 0;
		const cost = (career.owned[engine.id] ? 0 : careerPrice(career, engine)) +
			(!tank || career.owned[tank.id] ? 0 : careerPrice(career, tank)) +
			fuelKg * GravityGame.fuelPrice(career);
		const keep = CAREER_PURSE_RESERVE + careerRefundEscrow(career) +
			GravityGame.repairCost(career);
		if (career.ledger.purse + 1e-9 < cost + keep) return false;
		/* the heavier hull has to leave where it stands on the rails already there */
		const mass = OrbitTech.refitMass({
			hold: career.ship.hold, engine: engine, tank: tank || career.ship.tank,
			obs: career.ship.obs, colonyKit: career.ship.colonyKit
		}, null, null, career.ship.cargoTons);
		const cash = career.ledger.purse - cost - careerRefundEscrow(career);
		const exit = this.careerDeparture(career, career.at, cash, mass, sim);
		if (!exit.ok || cash + 1e-9 < exit.cost) return false;
		if (!GravityGame.installPart(career, OrbitTech.KIND_ENGINE, engine)) return false;
		if (tank && tank !== career.ship.tank &&
			!GravityGame.installPart(career, OrbitTech.KIND_TANK, tank)) return false;
		const dry = career.ship.tank.fuelCap - career.ship.fuelKg;
		if (dry > 0 && career.ledger.purse + 1e-9 >=
			CAREER_PURSE_RESERVE + careerRefundEscrow(career) +
			GravityGame.fuelPrice(career) * dry) {
			GravityGame.buyFuel(career, dry);
		}
		this.traceAdd(careerTraceIndex(career), 'gear', 'P' + career.at + ' ' + engine.id +
			(tank && tank !== career.ship.tank ? '+' + tank.id : '') + ' · drive fitted', runStep);
		return true;
	};

	/* who buys a drive at all: the rocketeer always, the racer only for a
	 * live or absent IMP event; the other rows keep the shop they had */
	GravityBot.prototype.careerEngineWanted = function (career) {
		const id = this.careerPersona(career).id;
		if (id === 'rocketeer') return true;
		if (id === 'racer') return liveImpEvent(career);
		return false;
	};

	Object.assign(inner, {
		CAREER_CHARACTER_IDS, CAREER_CHARACTERS, CAREER_RACE_UTILITY
	});
	GravityBot.CAREER_CHARACTERS = CAREER_CHARACTERS;
	GravityBot.CAREER_CHARACTER_IDS = CAREER_CHARACTER_IDS;
	GravityBot.CAREER_RACE_UTILITY = CAREER_RACE_UTILITY;
	GravityBot.SALT_CHARACTER = SALT_CHARACTER;
});
