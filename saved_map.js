/*
 * Saved maps: a start map is a proven career opening (seed, universe, seat plan)
 * and a run is that start plus an exact snapshot of the live state.
 *
 * Loading a start map skips `prepareCareerStarts`, which traces candidate HQs
 * for seconds of every career page boot; the plan it would compute is data.
 * Loading a run continues the same companies, clock and market.
 *
 * The file format is plain JS so `saved_maps.js` can be a classic script on the
 * page and a `require` in node. Saving appends the record to the in-memory list
 * and downloads the regenerated file; loading is just that file being present.
 *
 * Part of the page's flat classic-script family: no build, no modules, `file://`
 * friendly, guarded `module.exports`.
 */
(function (root) {
	'use strict';

	const OrbitWorld = typeof module !== 'undefined' && module.exports
		? require('./orbit_world.js')
		: root.OrbitWorld;
	const OrbitTech = typeof module !== 'undefined' && module.exports
		? require('./orbit_tech.js')
		: root.OrbitTech;
	const GravityGame = typeof module !== 'undefined' && module.exports
		? require('./gravity_game.js')
		: root.GravityGame;
	const OrbitSim = typeof module !== 'undefined' && module.exports
		? require('./orbit_sim.js')
		: root.OrbitSim;
	const PlanetGravity = typeof module !== 'undefined' && module.exports
		? require('./planet_gravity.js')
		: root.PlanetGravity;

	const FORMAT = 1;
	const GEAR_ID = /^(OBS|EMC|SP|BAT|HOLD|IMP|FT|HELP)-\d+$/;
	const TYPED = {
		Float64Array, Float32Array, Uint8Array, Int8Array, Uint16Array, Int16Array,
		Uint32Array, Int32Array, Uint8ClampedArray
	};

	/* keys that are live references or re-derived from the seed/universe */
	const CAREER_SKIP = ['galaxy', 'market', 'launchPads', 'planetMask', 'planetCount',
		/* the vessel's sim and the radar reveal memo (0.7.49) are live cache */
		'sim', 'radarStamp',
		/* the bought fleet (0.7.45) is captured record by record, its boards
		 * and swap scratch are live */
		'fleet', 'fleetTasks', 'contextBase',
		/* the scout aloft (0.8.21 §7) is a live flight record with its own sim
		 * and a company back-reference; a reload simply has no scout flying */
		'satellite'];
	/* the debris field (0.8.8) is captured explicitly as its own compact pool
	 * (captureState → GravityGame.captureDebris), not by the generic walk:
	 * the blob pool and RNG stream ride the run, the step stamp is live */
	const MARKET_SKIP = ['galaxy', 'planetMask', 'planetCount', 'debris', 'debrisStep',
		'star', 'gas', 'nonTrade'];
	const GALAXY_SKIP = ['actors', 'market', 'period', 'phase', 'auction'];
	/* a bought fleet ship (0.7.45) is saved like a rival record: the career
	 * back-reference, the sim, the shared task board and the queued turret
	 * are live; the flight block packs plain */
	const FLEET_SKIP = ['career', 'sim', 'tasks', 'turret', 'radarStamp', 'purseBefore'];
	const TRADE_SKIP = ['periodic', 'handleEvent', 'onColonyEvent', 'world', 'rand', 'events',
		'colonies', 'corruption', 'mapOut', 'log', 'planetMask', 'emptyMask', 'colonyGravityMask',
		'reportScale2', 'reportSec', 'reportJammers', 'reportField'];
	const RIVAL_SKIP = ['sim', 'career', 'ledger', 'turret'];
	/* a sim's geometry, field and refs are rebuilt; only the past is saved */
	const SHIP_KEYS = ['status', 'landedBody', 'origin', 'angle', 'speed', 'cargo',
		'endReason', 'endBody',
		'liveSteps', 'stepLimit', 'limitReason', 'flightTime', 'flightLength',
		'flightFieldT', 'acc', 'fieldT', 'fieldRate', 'visited', 'visitedCount',
		'visitStep', 'trailCount', 'trailStride', 'trailX', 'trailY'];
	/* the bot's YOU-as-bot turn state: the plan it already made and the gap
	 * timers around it decide when the next barrel turns */
	const PLANNER_SKIP = ['career', 'sim'];

	/* --- data trees -------------------------------------------------------- */

	function isPlain(value) {
		return value !== null && typeof value === 'object' &&
			!Array.isArray(value) && !ArrayBuffer.isView(value);
	}

	function packData(live, skip) {
		if (live === null || live === undefined) return null;
		const type = typeof live;
		if (type === 'number') return Number.isFinite(live) ? live : 0;
		if (type === 'string' || type === 'boolean') return live;
		if (type === 'function') return undefined;
		if (ArrayBuffer.isView(live)) {
			return { a: live.constructor.name, d: Array.prototype.slice.call(live) };
		}
		if (Array.isArray(live)) {
			const out = new Array(live.length);
			for (let i = 0; i < live.length; i++) out[i] = packData(live[i], skip);
			return out;
		}
		if (typeof live.id === 'string' && GEAR_ID.test(live.id)) return { g: live.id };
		const out = {};
		for (const key in live) {
			if (skip && skip.indexOf(key) >= 0) continue;
			const value = packData(live[key], skip);
			if (value !== undefined) out[key] = value;
		}
		return out;
	}

	let gearIndex = null;
	function gearById(id) {
		if (!gearIndex) {
			gearIndex = {};
			for (const kind in OrbitTech.TABLES) {
				const table = OrbitTech.TABLES[kind];
				for (let i = 0; i < table.length; i++) gearIndex[table[i].id] = table[i];
			}
		}
		return gearIndex[id] || null;
	}

	/* writes `data` back into the live object shape and returns the live value:
	 * objects and arrays are reused so references other code holds stay valid.
	 * Live keys the record does not carry are dropped, except the skipped ones,
	 * which are live references or seed-derived data. */
	function unpackData(live, data, skip) {
		if (data === null || data === undefined) return null;
		if (typeof data !== 'object') return data;
		if (Array.isArray(data)) {
			/* a short list written into a preallocated buffer (a ship's trail):
			 * the tail beyond the saved length is stale and never drawn */
			if (ArrayBuffer.isView(live)) {
				const count = Math.min(data.length, live.length);
				for (let i = 0; i < count; i++) live[i] = data[i];
				return live;
			}
			if (Array.isArray(live) && live.length === data.length) {
				for (let i = 0; i < data.length; i++) live[i] = unpackData(live[i], data[i], skip);
				return live;
			}
			const out = new Array(data.length);
			for (let i = 0; i < data.length; i++) out[i] = unpackData(undefined, data[i], skip);
			return out;
		}
		if (data.g !== undefined) return gearById(data.g);
		if (data.a !== undefined) {
			const source = data.d;
			if (ArrayBuffer.isView(live) && live.constructor.name === data.a &&
				live.length === source.length) {
				for (let i = 0; i < source.length; i++) live[i] = source[i];
				return live;
			}
			const array = new TYPED[data.a](source.length);
			for (let i = 0; i < source.length; i++) array[i] = source[i];
			return array;
		}
		const target = isPlain(live) ? live : {};
		for (const key in target) {
			if (skip && skip.indexOf(key) >= 0) continue;
			if (!(key in data)) delete target[key];
		}
		for (const key in data) target[key] = unpackData(target[key], data[key], skip);
		return target;
	}

	/* a live object that keeps unrelated keys: only the saved ones are written */
	function unpackKeys(live, data) {
		if (!data) return live;
		for (const key in data) live[key] = unpackData(live[key], data[key]);
		return live;
	}

	/* --- start records ----------------------------------------------------- */

	function finite(value, fallback) {
		return Number.isFinite(value) ? value : fallback;
	}

	function round(value) {
		return Math.round(value * 1e6) / 1e6;
	}

	/* the page's own experiment scales, two decimals, as the link format stores
	 * them: a seat plan is only valid for the field it was proven on */
	function scale(value) {
		return round(finite(value, 1));
	}

	function startFields(info) {
		const galaxy = info.galaxy;
		const seats = galaxy && galaxy.mapSeats ? galaxy.mapSeats.slice() : [];
		const fields = {
			seed: info.seed >>> 0,
			universe: info.universe,
			seats: seats,
			/* unrounded: an injected plan must be the plan the search returns */
			targetPay: finite(galaxy && galaxy.openingTargetPay, 0),
			rule: info.rule,
			bot: info.bot,
			player: info.player,
			cheat: info.cheat || null,
			/* rival characters (0.8.2): the override a restoring run pins */
			chars: info.chars || null,
			/* 0.7.47 WS5: the start mode the run used; a record owns its seats,
			 * so loading one always forces a planet start */
			startMode: info.startMode || 'planet',
			rate: round(finite(info.rate, 1)),
			gs: scale(info.gs),
			fs: scale(info.fs),
			ws: scale(info.ws),
			ps: scale(info.ps),
			rs: scale(info.rs),
			ys: scale(info.ys),
		ht: info.ht === true
	};
	if (info.endless === true || (info.cargo && info.cargo.endless === true)) {
		fields.endless = true;
	}
	if (!fields.endless && (info.fft === true || info.periodic === true || (info.trade && info.trade.periodic === true))) {
		fields.fft = true;
		/* the builder identity rides either field law (0.8.11 step 4) */
		if (info.gpu === true || (info.cargo && info.cargo.precalcBuilder === 'gpu')) fields.gpu = true;
	}
		if (info.rule === GravityGame.RULE_CAREER && info.er === true) {
			fields.er = true;
		}
		if (info.rule === GravityGame.RULE_CAREER_ADV && info.au === false) {
			fields.au = false;
		} else if (info.rule === GravityGame.RULE_CAREER && info.au === true) {
			fields.au = true;
		}
		if (info.rule === GravityGame.RULE_CAREER_ADV && info.fg === false) {
			fields.fg = false;
		} else if (info.rule === GravityGame.RULE_CAREER && info.fg === true) {
			fields.fg = true;
		}
		if (info.rule === GravityGame.RULE_CAREER_ADV && info.at === false) {
			fields.at = false;
		} else if (info.rule === GravityGame.RULE_CAREER && info.at === true) {
			fields.at = true;
		}
		if (!fields.fft && !fields.endless && (info.pg === true || info.precalc === true ||
			(info.cargo && info.cargo.precalc))) {
			fields.pg = true;
			if (info.gpu === true || (info.cargo && info.cargo.precalcBuilder === 'gpu')) fields.gpu = true;
		}
		/* start-gift budgets [all, bot, human]; absent = no gifts */
		const gift = info.gift;
		if (gift && (gift[0] > 0 || gift[1] > 0 || gift[2] > 0)) fields.gift = gift.slice(0, 3);
		return fields;
	}

	function activeGravity(seed, universe, mask) {
		const field = PlanetGravity.armed();
		if (!field || field.seed !== (seed >>> 0)) return null;
		let extent = universe | 0;
		if (mask) {
			for (let i = extent; i < mask.length; i++) {
				if (mask[i]) extent = i + 1;
			}
		}
		const count = Math.max(0, Math.min(extent, field.values.length));
		return count > 0 ? Array.from(field.values.subarray(0, count)) : null;
	}

	function mapLabel(fields) {
		return 'seed ' + fields.seed + ' · ' + fields.universe + ' planets · ' +
			fields.seats.length + ' seats' + (fields.endless ? ' · endless'
				: fields.fft ? ' · fft' + (fields.gpu ? ' · gpu grid' : '')
					: fields.pg ? (fields.gpu ? ' · gpu grid' : ' · pg') : '');
	}

	function startRecord(info) {
		const fields = startFields(info);
		const gravity = activeGravity(fields.seed, fields.universe, info.mask);
		const record = { v: FORMAT, kind: gravity ? 'field' : 'start', name: mapLabel(fields) };
		for (const key in fields) record[key] = fields[key];
		if (gravity) record.gravity = gravity;
		return record;
	}

	/* --- exact run state --------------------------------------------------- */

	function captureShips(info) {
		const ships = [];
		const sims = info.sims;
		for (let i = 0; i < sims.length; i++) {
			ships.push(packShipKeys(sims[i]));
		}
		return ships;
	}

	function packShipKeys(sim) {
		const out = {};
		for (let k = 0; k < SHIP_KEYS.length; k++) {
			const key = SHIP_KEYS[k];
			out[key] = packData(sim[key]);
		}
		/* a career flight has no step limit (Infinity); the run format carries
		 * finite numbers, so -1 stands for it and `restoreShipLimit` puts it
		 * back — a saved run must not resume with a cap of 0 */
		if (!Number.isFinite(sim.stepLimit)) out.stepLimit = -1;
		/* the trail buffers are preallocated for 4096 points; only the drawn
		 * prefix is history, and the rest would be most of the file */
		const count = Math.min(sim.trailCount, sim.trailX.length);
		out.trailX = Array.prototype.slice.call(sim.trailX, 0, count);
		out.trailY = Array.prototype.slice.call(sim.trailY, 0, count);
		return out;
	}

	/* opts.debris === false omits the debris pool (the recording frames: the
	 * pool would dwarf CAREER_LINK_LIMIT) — saved runs carry it, replay
	 * snapshots do not */
	function captureState(info, opts) {
		const galaxy = info.galaxy;
		const careers = [];
		for (let i = 0; i < galaxy.actors.length; i++) {
			careers.push(packData(galaxy.actors[i], CAREER_SKIP));
		}
			const rivals = [];
			for (let i = 0; i < info.rivals.length; i++) {
				rivals.push(packData(info.rivals[i], RIVAL_SKIP));
			}
			const fleet = info.game.career ? info.game.career.fleet : null;
			const fleetRecords = [];
			const fleetShips = [];
			for (let i = 0; fleet && i < fleet.length; i++) {
				const record = packData(fleet[i], FLEET_SKIP);
				if (fleet[i].turret) record.turret = packData(fleet[i].turret, ['pad']);
				fleetRecords.push(record);
				fleetShips.push(packShipKeys(fleet[i].sim));
			}
			const trade = info.trade;
		const state = {
			mask: maskBits(info.mask),
			clock: {
				tradeT: round(trade.t),
				clockSteps: info.clockSteps,
				paused: info.paused === true
			},
			trade: packData(trade, TRADE_SKIP),
			tradeEvents: {
				time: packData(trade.events.time),
				kind: packData(trade.events.kind),
				ref: packData(trade.events.ref),
				revision: packData(trade.events.revision),
				size: trade.events.size
			},
			tradeRand: typeof trade.rand.getState === 'function' ? trade.rand.getState() : null,
			colonies: packData(trade.colonies),
			market: packData(info.market, MARKET_SKIP),
			galaxy: packData(galaxy, GALAXY_SKIP),
			careers: careers,
			rivals: rivals,
			fleet: fleetRecords,
			fleetShips: fleetShips,
			planner: packData(info.planner, PLANNER_SKIP),
			page: packData(info.page),
			ships: captureShips(info),
			run: packData({
				steps: info.game.steps,
				length: info.game.length,
				doneSteps: info.game.doneSteps,
				visited: info.game.visited,
				shots: info.game.shots,
				slots: info.slots
			})
		};
		/* the debris pool + levels (0.8.8): saved with the run so the field
		 * resumes instead of being re-drawn; soft, not byte-to-byte */
		if (!opts || opts.debris !== false) state.debris = GravityGame.captureDebris(info.market);
		if (galaxy.auction) state.auction = packData(galaxy.auction);
		return state;
	}

	function runRecord(info, opts) {
		const record = startRecord(info);
		record.kind = 'run';
		record.name = 'run · ' + record.name + ' · step ' + info.clockSteps;
		record.state = captureState(info, opts);
		return record;
	}

	function matchesLaw(record, sim) {
		if ((record.fft !== undefined && typeof record.fft !== 'boolean') ||
			(record.pg !== undefined && typeof record.pg !== 'boolean') ||
			(record.gpu !== undefined && typeof record.gpu !== 'boolean') ||
			(record.gpu === true && record.pg !== true && record.fft !== true) ||
			(record.endless !== undefined && typeof record.endless !== 'boolean') ||
			(record.fft && record.pg) || (record.endless && record.fft) || (record.endless && record.pg)) return false;
		return Boolean(record.fft) === Boolean(sim && sim.periodic) &&
			Boolean(record.pg) === Boolean(sim && !sim.periodic && sim.precalc) &&
			Boolean(record.gpu) === Boolean(sim && sim.precalcBuilder === 'gpu') &&
			Boolean(record.endless) === Boolean(sim && sim.endless);
	}

	/* The saved state is written into the live objects a fresh `startGame` just
	 * built: `game.career`, the galaxy, the market and the trade sim are held by
	 * closures, so they must be mutated, never replaced. */
	function applyState(info, record) {
		const state = record.state;
		if (!state) return false;
		const trade = info.trade;
		if (Boolean(record.fft) !== Boolean(trade && trade.periodic) ||
			!matchesLaw(record, info.cargo)) return false;
		for (let i = 0; i < info.sims.length; i++) {
			if (!matchesLaw(record, info.sims[i])) return false;
		}
		if (state.tradeRand !== null && typeof trade.rand.setState === 'function') {
			trade.rand.setState(state.tradeRand);
		}
		unpackData(trade, state.trade, TRADE_SKIP);
		trade.events.time = unpackData(trade.events.time, state.tradeEvents.time);
		trade.events.kind = unpackData(trade.events.kind, state.tradeEvents.kind);
		trade.events.ref = unpackData(trade.events.ref, state.tradeEvents.ref);
		trade.events.revision = unpackData(trade.events.revision, state.tradeEvents.revision);
		trade.events.size = state.tradeEvents.size;
		trade.colonies = unpackData(trade.colonies, state.colonies);
		for (let i = 0; i < trade.colonies.length; i++) {
			const colony = trade.colonies[i];
			if (colony.map && colony.map.ease) colony.ease = colony.map.ease;
		}
		unpackData(info.market, state.market, MARKET_SKIP);
		if (record.rule === GravityGame.RULE_CAREER_ADV || record.er === true) {
			const maskArr = new Uint8Array(OrbitWorld.PLANETS);
			for (let i = 0; i < OrbitWorld.PLANETS; i++) maskArr[i] = state.mask[i] === '1' ? 1 : 0;
			const savedEmpty = info.market.empty.slice();
			GravityGame.deriveExplorerWorlds(info.market, maskArr, trade.world);
			/* preserve any empty worlds that were colonized mid-run */
			info.market.empty.set(savedEmpty);
			GravityGame.syncNonTradeMask(info.market);
			trade.setEmptyMask(info.market.nonTrade, info.market.nonTrade);
		} else {
			info.market.star.fill(0);
			info.market.gas.fill(0);
			GravityGame.syncNonTradeMask(info.market);
			trade.setEmptyMask(info.market.empty, info.market.heavy);
		}
		const galaxy = info.galaxy;
		unpackData(galaxy, state.galaxy, GALAXY_SKIP);
		galaxy.auction = state.auction ? unpackData(galaxy.auction, state.auction) : null;
		for (let i = 0; i < state.careers.length && i < galaxy.actors.length; i++) {
			unpackData(galaxy.actors[i], state.careers[i], CAREER_SKIP);
		}
		for (let i = 0; i < state.rivals.length && i < info.rivals.length; i++) {
			unpackData(info.rivals[i], state.rivals[i], RIVAL_SKIP);
		}
		if (state.planner && info.planner) {
			unpackData(info.planner, state.planner, PLANNER_SKIP);
		}
		GravityGame.refreshNetwork(galaxy);
		/* Relocate the sim, not the career: placeShip resets the selected rail
		 * and cannot handle a ship stranded in space (at = -1). */
		for (let i = 0; i < galaxy.actors.length && i < info.sims.length; i++) {
			const career = galaxy.actors[i];
			info.sims[i].relocate(career.at);
			unpackKeys(info.sims[i], state.ships[i]);
			if (info.sims[i].stepLimit < 0) info.sims[i].stepLimit = Infinity;
			info.sims[i].evacuationTrip = career.evacuating ? career : null;
		}
		/* bought ships (0.7.45): a loaded page starts with an empty career.fleet,
		 * so each saved record is rebuilt on the fresh career (its sim shares the
		 * flagship sim's now-restored geometry and field), then unpacked to the
		 * saved flight state and re-attached to the launch network. */
		if (state.fleet && info.game.career) {
			const career = info.game.career;
			const flagshipSim = info.sims[career.index];
			career.fleet = [];
			for (let i = 0; i < state.fleet.length; i++) {
				const f = GravityGame.restoreFleetShip(career, info.trade, flagshipSim, state.fleet[i]);
				unpackData(f, state.fleet[i], FLEET_SKIP);
				if (state.fleetShips && state.fleetShips[i]) {
					f.sim.relocate(f.at);
					unpackKeys(f.sim, state.fleetShips[i]);
					if (f.sim.stepLimit < 0) f.sim.stepLimit = Infinity;
				}
				f.sim.setLaunchNetwork(career.launchPads, f.ship);
				if (state.fleet[i].turret) {
					f.turret = unpackData({}, state.fleet[i].turret);
					f.turret.pad = GravityGame.padAt(career, f.turret.origin);
				}
			}
		}
		info.game.steps = state.run.steps;
		info.game.length = state.run.length;
		info.game.doneSteps = state.run.doneSteps;
		info.game.visited = state.run.visited;
		info.game.shots = unpackData(info.game.shots, state.run.shots);
		if (Array.isArray(state.run.slots) && Array.isArray(info.slots)) {
			for (let i = 0; i < state.run.slots.length && i < info.slots.length; i++) {
				info.slots[i] = state.run.slots[i];
			}
		}
		info.game.clockSteps = state.clock.clockSteps;
		info.cargo.fieldT = trade.t;
		info.cargo.fieldRate = info.rate;
		/* the debris pool rides the run (0.8.8): restored from the record
		 * when present (a soft resume), otherwise a fresh field at the
		 * restored clock — the levels re-derive from the market either way */
		GravityGame.restoreDebris(info.market, state.debris || null, trade, info.game.clockSteps);
		return true;
	}

	/* Canonical packed shapes let the replay importer reject incomplete state
	 * before it replaces a live run. Construct them only when importing. */
	let stateShapes = null;
	function runStateShapes() {
		if (stateShapes) return stateShapes;
		const trade = new OrbitSim(1);
		const galaxy = GravityGame.createGalaxy();
		GravityGame.resetGalaxy(galaxy, 1);
		stateShapes = {
			trade: packData(trade, TRADE_SKIP),
			tradeEvents: {
				time: packData(trade.events.time), kind: packData(trade.events.kind),
				ref: packData(trade.events.ref), revision: packData(trade.events.revision), size: 0
			},
			market: packData(GravityGame.createMarket(), MARKET_SKIP),
			galaxy: packData(galaxy, GALAXY_SKIP),
			career: packData(GravityGame.createCareer(GravityGame.createLedger()), CAREER_SKIP),
			colony: trade.colonies.length ? packData(trade.colonies[0]) : null
		};
		return stateShapes;
	}

	/* --- loading ----------------------------------------------------------- */

	let armed = null;

	function maskBits(mask) {
		let bits = '';
		for (let i = 0; i < OrbitWorld.PLANETS; i++) bits += mask && mask[i] ? '1' : '0';
		return bits;
	}

	/* arm a designed field before anything reads a planet strength; every other
	 * record disarms so a seed run after a field run reads the seeded draw */
	function applyField(record) {
		if (record && Array.isArray(record.gravity) && record.gravity.length > 0) {
			return PlanetGravity.arm(record.gravity, record.seed);
		}
		PlanetGravity.disarm();
		return null;
	}

	/* the record's plan is injected only into the world it was proven on */
	function applySeats(galaxy, world, trade, mask, count, wanted, sourceSim) {
		const record = armed;
		if (!record || !record.seats || record.seats.length !== wanted) return null;
		const recordPeriodic = record.fft === true;
		if (!matchesLaw(record, sourceSim)) return null;
		if (trade && recordPeriodic !== Boolean(trade.periodic)) return null;
		if ((world.seed >>> 0) !== (record.seed >>> 0) || count !== record.universe) return null;
		if (record.state && record.state.mask && record.state.mask !== maskBits(mask)) return null;
		const wantTag = Array.isArray(record.gravity) && record.gravity.length > 0
			? PlanetGravity.fieldTag(record.gravity) : 0;
		const liveField = PlanetGravity.armed();
		const liveTag = liveField && liveField.seed === (world.seed >>> 0) ? liveField.tag : 0;
		if (wantTag !== liveTag) return null;
		const gs = scale(sourceSim && sourceSim.gravityScale);
		const fs = scale(sourceSim && sourceSim.forceScale);
		const ps = scale(GravityGame.padScaleOf());
		const ys = scale(GravityGame.payScaleOf());
		if (gs !== scale(record.gs) || fs !== scale(record.fs) ||
			ps !== scale(record.ps) || ys !== scale(record.ys)) return null;
		armed = null;
		return GravityGame.rememberSeatPlan(galaxy, world, trade, mask, count, wanted,
			sourceSim, record.seats, record.targetPay);
	}

	function arm(record) {
		armed = record && record.seats ? record : null;
		return armed;
	}

	function armedRecord() {
		return armed;
	}

	function disarm() {
		armed = null;
	}

	/* a random record of `kind` ('start', 'run', or any) */
	function pick(records, kind, random) {
		const pool = [];
		for (let i = 0; i < records.length; i++) {
			if (!kind || records[i].kind === kind) pool.push(records[i]);
		}
		if (pool.length === 0) return null;
		const rng = random || Math.random;
		return pool[Math.floor(rng() * pool.length) % pool.length];
	}

	function hasKind(records, kind) {
		for (let i = 0; i < records.length; i++) {
			if (records[i].kind === kind) return true;
		}
		return false;
	}

	/* --- the file ---------------------------------------------------------- */

	const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

	function jsValue(value, depth) {
		const pad = '\t'.repeat(depth);
		if (value === null || value === undefined) return 'null';
		if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0';
		if (typeof value === 'boolean') return String(value);
		if (typeof value === 'string') return JSON.stringify(value);
		if (Array.isArray(value)) {
			if (value.length === 0) return '[]';
			let numbers = true;
			for (let i = 0; i < value.length; i++) {
				if (typeof value[i] !== 'number') { numbers = false; break; }
			}
			if (numbers) return '[' + value.join(', ') + ']';
			const rows = [];
			for (let i = 0; i < value.length; i++) {
				rows.push(pad + '\t' + jsValue(value[i], depth + 1));
			}
			return '[\n' + rows.join(',\n') + '\n' + pad + ']';
		}
		const keys = Object.keys(value);
		if (keys.length === 0) return '{}';
		const rows = [];
		for (let i = 0; i < keys.length; i++) {
			const key = IDENT.test(keys[i]) ? keys[i] : JSON.stringify(keys[i]);
			rows.push(pad + '\t' + key + ': ' + jsValue(value[keys[i]], depth + 1));
		}
		return '{\n' + rows.join(',\n') + '\n' + pad + '}';
	}

	const HEADER = '/* Saved maps: a start map is a proven career opening (seed, universe, seat\n' +
		' * plan); a run adds an exact snapshot of the live state. Written by the game\'s\n' +
		' * save action and by `node experiments/make_saved_maps.js` — edit by saving,\n' +
		' * not by hand. Loading is just this file being present. */\n';

	function fileText(records) {
		const body = jsValue(records || [], 1);
		return HEADER +
			'(function (root) {\n' +
			'\t\'use strict\';\n' +
			'\tconst MAPS = ' + body + ';\n' +
			'\tif (typeof module !== \'undefined\' && module.exports) module.exports = MAPS;\n' +
			'\telse root.SAVED_MAPS = MAPS;\n' +
			'})(typeof globalThis !== \'undefined\' ? globalThis : this);\n';
	}

	/* the browser half of "append and download": no storage, the file is the save */
	function download(records, name, doc) {
		const document = doc || (typeof window !== 'undefined' ? window.document : null);
		if (!document || typeof Blob !== 'function' || !root.URL) return false;
		const blob = new Blob([fileText(records)], { type: 'text/javascript' });
		const url = root.URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = name || 'saved_maps.js';
		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
		root.URL.revokeObjectURL(url);
		return true;
	}

	const GravityMaps = {
		FORMAT,
		TRADE_SKIP,
		startRecord,
		runRecord,
		captureState,
		runStateShapes,
		applyState,
		applyField,
		applySeats,
		arm,
		armed: armedRecord,
		disarm,
		pick,
		hasKind,
		fileText,
		download,
		packData,
		unpackData
	};

	if (typeof module !== 'undefined' && module.exports) module.exports = GravityMaps;
	else root.GravityMaps = GravityMaps;
})(typeof globalThis !== 'undefined' ? globalThis : this);
