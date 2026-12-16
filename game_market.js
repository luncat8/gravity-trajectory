/*
 * Visit-profit market: per-planet growing profit, the flight ledger, harvest
 * and stay-pay, predicted harvest, the universe mask.
 * not here: landing settlement → game_flight.js; contract payouts → game_contracts.js
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_market.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const {
		GravitySim, OrbitWorld, OrbitEcon, OrbitTech, PlanetGravity, ExplorerRoster, MONEY, estScratch,
		BRIBE_OPEN, COMMERCIAL_PAD, CAPITAL_VISIT_PAY, specialPlanetsOn, payScaleOf, planetGravity,
		OrbitWeather
	} = inner;

	/*
	 * Visit-profit collection modes. `HARVEST_ENTRY` is the rule: the first
	 * encounter with a system pays everything it has accrued since the last one
	 * and stamps its clock, so a long flight that crosses the same system again
	 * later collects what regrew in between. The experimental `HARVEST_TICK`
	 * also pays, on every step the ship stays inside, what re-accrued during
	 * that step — a slow or looping pass earns more than a fly-by. Career only;
	 * `estimateProfit` prices whichever mode is active, from the trace's
	 * dwell trail (0.7.39-plan-harvest-ticks.md).
	 */
	const HARVEST_ENTRY = 0;
	const HARVEST_TICK = 1;
	let harvestMode = HARVEST_ENTRY;

	function initSteps() {
		return Math.round(MONEY.initSec / GravitySim.DT);
	}

	/*
	 * Shared per-planet state for a game run; player and rivals harvest from
	 * the same table. The political half (0.5.12) is the same kind of shared
	 * ground: rot, the visit that carried a bribe, the rebellion clock and the
	 * seized rail of each planet. `galaxy` is bound by bindRun and is what
	 * makes the political clock run at all; `politicsSeed`/`politicsSerial`
	 * are the deterministic stream every roll reads.
	 */
	function createMarket() {
		const market = {
			lastVisitStep: new Float64Array(OrbitWorld.PLANETS),
			/* the rot clock, separate from the value clock: it is stamped by a
			 * *report*, never by a bribe, and a bribe restores it (0.7.16) */
			reportStep: new Float64Array(OrbitWorld.PLANETS),
			/* the report step standing before the current landing, kept so a
			 * bribe can take the landing's report back */
			reportPrev: new Float64Array(OrbitWorld.PLANETS),
			corruptionFloor: new Float64Array(OrbitWorld.PLANETS),
			permanentCorruption: false,
			visitPay: new Float64Array(OrbitWorld.PLANETS),
			quiet: new Uint8Array(OrbitWorld.PLANETS),
			corruption: new Float64Array(OrbitWorld.PLANETS),
			bribeVisitStep: new Int32Array(OrbitWorld.PLANETS),
			rebel: new Uint8Array(OrbitWorld.PLANETS),
			seized: new Uint8Array(OrbitWorld.PLANETS),
			rebelSinceStep: new Int32Array(OrbitWorld.PLANETS),
			patients: new Uint8Array(OrbitWorld.PLANETS),
			rebelCooldownStep: new Int32Array(OrbitWorld.PLANETS),
			lastCheckEpoch: new Int32Array(OrbitWorld.PLANETS),
			/* planet jammers (game_politics.js): up/down, and the last epoch rolled */
			jammer: new Uint8Array(OrbitWorld.PLANETS),
			jammerEpoch: new Int32Array(OrbitWorld.PLANETS),
			rebelPads: new Array(OrbitWorld.PLANETS),
			/* uninhabited worlds (0.7.44): a landing pays nothing, no rail stands
			 * there and nothing can be built until a kit founds the colony */
			empty: new Uint8Array(OrbitWorld.PLANETS),
			/* worlds whose gravity was drawn from the uninhabited band; unlike
			 * `empty` this survives founding, so the well a colony was built in
			 * is the one every readout keeps pricing */
			heavy: new Uint8Array(OrbitWorld.PLANETS),
			/* explorer roster traits (0.8.21): lone stars (5g hazard, no pads,
			 * no founding, fly-by profit still grows), gas-atmosphere worlds,
			 * and the combined non-trade mask (`empty | star`) handed to OrbitSim */
			star: new Uint8Array(OrbitWorld.PLANETS),
			gas: new Uint8Array(OrbitWorld.PLANETS),
			nonTrade: new Uint8Array(OrbitWorld.PLANETS),
			stamp: 0,
			k: MONEY.k,
			arfPlanet: -1,
			capitalPlanet: -1,
			politicsSeed: 1,
			politicsSerial: 0,
			politicsStep: -1,
			politicsSec: 0,
			/* the debris wear field (0.8.8 slice D, game_debris.js): built
			 * lazily on the first clock step, saved with the run */
			debris: null,
			debrisStep: -1,
			galaxy: null
		};
		resetMarket(market);
		return market;
	}

	function resetMarket(market) {
		market.lastVisitStep.fill(-initSteps());
		market.reportStep.fill(-initSteps());
		market.reportPrev.fill(-initSteps());
		market.corruptionFloor.fill(OrbitEcon.CORRUPTION_TRADITION);
		market.permanentCorruption = false;
		market.visitPay.fill(0);
		market.quiet.fill(0);
		market.stamp += 1;
		market.k = MONEY.k;
		market.arfPlanet = -1;
		market.capitalPlanet = -1;
		market.corruption.fill(OrbitEcon.CORRUPTION_TRADITION);
		market.bribeVisitStep.fill(BRIBE_OPEN);
		market.rebel.fill(0);
		market.seized.fill(0);
		market.rebelSinceStep.fill(0);
		market.patients.fill(0);
		market.rebelCooldownStep.fill(0);
		market.lastCheckEpoch.fill(-1);
		market.jammer.fill(0);
		market.jammerEpoch.fill(-1);
		market.rebelPads.fill(null);
		market.empty.fill(0);
		market.heavy.fill(0);
		market.star.fill(0);
		market.gas.fill(0);
		market.nonTrade.fill(0);
		market.politicsSeed = 1;
		market.politicsSerial = 0;
		market.politicsStep = -1;
		market.politicsSec = 0;
		market.debris = null;
		market.debrisStep = -1;
		market.galaxy = null;
	}

	/*
	 * One run, one political world: the market owns the shared arrays and the
	 * galaxy names the careers they act on. Called by the page and by benches;
	 * without it every political rule is inert, which keeps the historical
	 * career numbers of `career_bench` untouched.
	 */
	function bindRun(market, galaxy, world) {
		market.galaxy = galaxy || null;
		market.politicsSeed = world ? world.seed >>> 0 : 1;
		if (!galaxy) return market;
		galaxy.market = market;
		for (let i = 0; i < galaxy.actors.length; i++) galaxy.actors[i].market = market;
		return market;
	}

	/* wire the seeded world's specials into the shared market (career runs only);
	 * with the A/B switch off the indices stay -1 and every planet pays normally */
	function applyMarketSpecials(market, world) {
		if (specialPlanetsOn() && world) {
			market.arfPlanet = world.arfPlanet;
			market.capitalPlanet = world.capitalPlanet;
			market.corruption[market.arfPlanet] = 0;
			market.corruption[market.capitalPlanet] = 0;
		} else {
			market.arfPlanet = -1;
			market.capitalPlanet = -1;
		}
		if (world) market.politicsSeed = world.seed >>> 0;
	}

	/* ── empty heavy worlds (0.7.44) ──────────────────────────────────────── */

	/*
	 * The universe's colonization targets are the ~20 % of its planets that
	 * start uninhabited: `emptyCount = max(1, round(settledCount · 0.2))`,
	 * taken from the tail of the in-play indices so the settled worlds keep
	 * their seed positions and every recorded opening seat stays meaningful.
	 * The count solves the plan's formula with the settled share it leaves:
	 * 16 total → 13 settled + 3 empty. The Capital and A.R.F. are people
	 * worlds and never empty.
	 */
	function emptyCountFor(count) {
		let empty = 0;
		for (let i = 0; i < 4; i++) {
			const next = Math.max(1, Math.round((count - empty) * 0.2));
			if (next === empty) break;
			empty = next;
		}
		return Math.min(empty, count);
	}

	/* mark the run's empty worlds into `market` (`world` only names the
	 * specials, which are never empty); the heavy band flags the drawn wells */
	function deriveEmptyWorlds(market, mask, count, world) {
		market.empty.fill(0);
		market.heavy.fill(0);
		market.star.fill(0);
		market.gas.fill(0);
		market.nonTrade.fill(0);
		if (world) market.politicsSeed = world.seed >>> 0;
		const armed = PlanetGravity.armed();
		if (armed && (!world || armed.seed === (world.seed >>> 0))) {
			market.stamp += 1;
			return 0;
		}
		const skip = specialPlanetsOn() && world ? 1 : 0;
		let want = emptyCountFor(count);
		const limit = mask ? OrbitWorld.PLANETS
			: (world && world.planetCount ? world.planetCount : OrbitWorld.CLASSIC_PLANETS);
		for (let p = limit - 1; p >= 0 && want > 0; p--) {
			if (mask && mask[p] !== 1) continue;
			if (skip && (p === world.capitalPlanet || p === world.arfPlanet)) continue;
			market.empty[p] = 1;
			market.heavy[p] = 1;
			market.nonTrade[p] = 1;
			market.corruption[p] = 0;
			market.corruptionFloor[p] = 0;
			want -= 1;
		}
		market.stamp += 1;
		return emptyCountFor(count) - want;
	}

	/* mark the Explorer roster (`0.8.21` §1): lone stars, uninhabited empty
	 * worlds, and gas-atmosphere worlds into `market`. Unlike classic career's
	 * tail-empty rule, Explorer worlds keep natural `planetGravity(seed, p)`
	 * on planets (`heavy` stays 0) while stars pin `ExplorerRoster.STAR_GRAVITY`. */
	function deriveExplorerWorlds(market, mask, world, opts) {
		market.empty.fill(0);
		market.heavy.fill(0);
		market.star.fill(0);
		market.gas.fill(0);
		market.nonTrade.fill(0);
		if (world) market.politicsSeed = world.seed >>> 0;
		if (!world) {
			market.stamp += 1;
			return market;
		}
		ExplorerRoster.derive(world, mask, opts, market);
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			if (market.star[p] || market.empty[p]) {
				market.corruption[p] = 0;
				market.corruptionFloor[p] = 0;
			}
		}
		market.stamp += 1;
		return market;
	}

	/* The practice's own gas roster (0.8.22 §6): the plain career field derives
	 * no gas at all (its roster is off), so the practice panel's `gas worlds`
	 * is what gives a practice its atmospheres. Like `deriveExplorerWorlds`
	 * the pick is seeded and visual-class-first — worlds drawn as gas giants
	 * first, ice giants next, ordinary worlds last — so the sky matches the
	 * sprite. `nonTrade` is untouched: a gas world is a people world with an
	 * atmosphere, not an empty one. Count 0 clears the mask and the panel's
	 * whole atmosphere row goes inert with it. */
	function derivePracticeGas(market, mask, world, count, out) {
		const gas = out && out.length >= OrbitWorld.PLANETS ? out : market.gas;
		gas.fill(0);
		if (!world || !(count > 0)) {
			market.gas.fill(0);
			market.stamp += 1;
			return gas;
		}
		/* rank the buildable worlds the way `ExplorerRoster.pickGas` does
		 * (visual class, then the gas salt), and keep the first `count` */
		const candidates = [];
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			if (mask && mask[p] === 0) continue;
			if (world.planetKind[p] !== OrbitWorld.KIND_NORMAL) continue;
			candidates.push(p);
		}
		const types = world.planetType;
		const tierOf = p => {
			if (!types) return 2;
			const t = types[p];
			return t === OrbitWorld.TYPE_GAS ? 0 : t === OrbitWorld.TYPE_ICE ? 1 : 2;
		};
		const seed = world.seed >>> 0;
		candidates.sort((a, b) => tierOf(a) - tierOf(b) ||
			OrbitWorld.hashBits(seed, a, ExplorerRoster.GAS_SALT) -
			OrbitWorld.hashBits(seed, b, ExplorerRoster.GAS_SALT) || a - b);
		const limit = Math.min(count, candidates.length);
		for (let i = 0; i < limit; i++) gas[candidates[i]] = 1;
		market.stamp += 1;
		return gas;
	}

	/* keep `nonTrade` coherent when a colony is founded (`empty[p] = 0`) or a
	 * planet joins a live universe */
	function syncNonTradeMask(market) {
		if (!market) return null;
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			market.nonTrade[p] = market.empty[p] === 1 || market.star[p] === 1 ? 1 : 0;
		}
		return market.nonTrade;
	}

	/* an uninhabited world of this company's run */
	function emptyWorld(career, planet) {
		return planet >= 0 && career != null && career.market != null &&
			career.market.empty[planet] === 1;
	}

	/* a lone star (`5g` hazard) of this company's run */
	function starWorld(career, planet) {
		return planet >= 0 && career != null && career.market != null &&
			career.market.star[planet] === 1;
	}

	/* a gas-atmosphere planet of this company's run */
	function gasWorld(career, planet) {
		return planet >= 0 && career != null && career.market != null &&
			career.market.gas[planet] === 1;
	}

	/* gas-atmosphere rules (0.8.21 §5, gas-amount edge 0.8.22): the drag +
	 * FC-1 collection toggle, default on in `careerAdv`, a classic `career`
	 * opts in. Radii derive from the run's gas mask, each world's base
	 * port-orbit disc (the mean of the semi-axes) and the world's seeded gas
	 * amount — never the weather/OBS-scaled ellipse. A thin envelope stays
	 * close to the core (`GAS_RADIUS_MIN`), a giant reaches the drawn orbit;
	 * the planet's own landing disc is always covered. */
	let atmosOn = false;

	function setAtmosphereRule(on) {
		atmosOn = Boolean(on);
		return atmosOn;
	}

	function atmosphereOn() {
		return atmosOn;
	}

	/* the practice's atmosphere radius scale (0.8.22 §6): the panel's
	 * `atmosphere radius ×` multiplies every gas disc, the same way the
	 * density scale the sims carry multiplies the gas inside it, so the drawn
	 * disc and the flown law agree. Threaded as an argument, never stored: a
	 * saved map or a link re-derives its discs from the profile it carries. */
	function setAtmosphereRadiusScale(mul) {
		return Number.isFinite(mul) && mul >= 0 ? mul : 1;
	}

	/* the disc edge of one gas world (px): the draft's `f(gas amount, size)`,
	 * the mean port-orbit radius scaled by the world's seeded gas amount */
	function gasAtmosphereRadius(trade, seed, planet, out, radiusMul, key = planet) {
		const base = (trade.orbitRX[planet] + trade.orbitRY[planet]) / 2;
		if (!(base > 0)) return 0;
		const amount = ExplorerRoster.gasAmount(seed >>> 0, key);
		const share = ExplorerRoster.GAS_RADIUS_MIN + ExplorerRoster.GAS_RADIUS_SPAN * amount;
		const scale = radiusMul === undefined ? 1 : setAtmosphereRadiusScale(radiusMul);
		let r = base * share * scale;
		/* the edge never sinks inside the world's own core */
		const core = trade.planetR ? trade.planetR[planet] + 8 : 0;
		if (r < core) r = core;
		if (out) out[planet] = r;
		return r;
	}

	/* The fuel-gas discs: the sky a ram scoop fills from, and the plain rules'
	 * only sky. `count` only when the caller asked for every-world air, so the
	 * two readers share one edge and one seeded gas amount. */
	function atmosphereRadii(market, trade, out, radiusMul, keys) {
		return deriveAtmosRadii(market, trade, out, radiusMul, false, keys);
	}

	/* Every in-play world's air (the practice's "all atmospheres" box): a
	 * world that is not a fuel gas world carries a thinner envelope, its disc
	 * still reaching the mean port orbit and never inside the core. Air
	 * everywhere is still fuel only at the gas giants — `gasRadii` stays the
	 * scoop set, so the drawn sky and the brake widen while the tank fills
	 * where it filled before. Hidden worlds and unworldly cores carry none,
	 * so the fog boundary and the drawn set never disagree. */
	/* Explorer special worlds use the thin braking-only atmosphere. */
	function explorerAtmosphereRadii(market, trade, out, radiusMul) {
		return deriveAtmosRadii(market, trade, out, radiusMul, false, null, true);
	}

	function worldAtmosphereRadii(market, trade, out, radiusMul, keys) {
		return deriveAtmosRadii(market, trade, out, radiusMul, true, keys);
	}

	function deriveAtmosRadii(market, trade, out, radiusMul, everyWorld, keys, specialWorlds) {
		const radii = out || new Float64Array(OrbitWorld.PLANETS);
		radii.fill(0);
		if (!atmosOn || !market || !market.gas || !trade || !trade.orbitRX) return null;
		const count = Math.min(OrbitWorld.PLANETS, trade.planetCount || OrbitWorld.PLANETS);
		const scale = setAtmosphereRadiusScale(radiusMul);
		/* the run's seed keys the gas amount; absent politicsSeed falls back to
		 * the deterministic unsigned seed `-1 >>> 0` */
		const seed = Number.isFinite(market.politicsSeed) ? market.politicsSeed : -1;
		let any = 0;
		for (let p = 0; p < count; p++) {
			let r = 0;
			if (market.gas[p] === 1 && (!market.star || market.star[p] !== 1)) {
				r = gasAtmosphereRadius(trade, seed, p, null, scale, keys ? keys[p] : p);
			} else if ((everyWorld || (specialWorlds && trade.world &&
				(p === trade.world.capitalPlanet || p === trade.world.arfPlanet))) &&
				planetAiry(market, trade, p)) {
				r = everydayAtmosphereRadius(trade, seed, p, scale, keys ? keys[p] : p);
			}
			if (r > 0) { radii[p] = r; any++; }
		}
		/* no air at all: sims keep their zero-cost null fast path */
		return any > 0 ? radii : null;
	}

	/* the worlds the plain rules never breathe on anyway: an in-play people
	 * world with a real core (a lone star is a hazard, not a sky) */
	function planetAiry(market, trade, planet) {
		if (market.star && market.star[planet] === 1) return false;
		const core = trade.planetR ? trade.planetR[planet] : 0;
		return core > 0;
	}

	/* a non-fuel world's envelope, in px: the same seeded draw and the same
	 * `f(size, gas amount)` shape as a fuel gas world, but on the thinner
	 * `EVERY_GAS_RADIUS_MIN…SPAN` band — a skin that still brakes a dive and
	 * never reaches the drawn orbit, so the fat, dark discs stay the worlds
	 * that refuel and the thin skins stay the worlds that only slow a ship */
	function everydayAtmosphereRadius(trade, seed, planet, radiusMul, key = planet) {
		const base = (trade.orbitRX[planet] + trade.orbitRY[planet]) / 2;
		if (!(base > 0)) return 0;
		const amount = ExplorerRoster.gasAmount(seed >>> 0, key);
		const share = ExplorerRoster.EVERY_GAS_RADIUS_MIN +
			ExplorerRoster.EVERY_GAS_RADIUS_SPAN * amount;
		const scale = radiusMul === undefined ? 1 : setAtmosphereRadiusScale(radiusMul);
		let r = base * share * scale;
		const core = trade.planetR ? trade.planetR[planet] + 8 : 0;
		if (r < core) r = core;
		return r;
	}

	/* how many of the run's in-play worlds are still uninhabited */
	function emptyInPlay(career) {
		const market = career.market;
		if (!market) return 0;
		let count = 0;
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			if (market.empty[p] === 1 &&
				(!career.planetMask || career.planetMask[p] === 1)) count += 1;
		}
		return count;
	}

	/* the well a career planet actually sits in: founded empty worlds keep
	 * the heavy draw they were colonized under, so deep/fragile tags and
	 * every gravity readout agree with the live field. Lone stars carry the
	 * fixed `STAR_GRAVITY` (`5g`). The draw keys on the WORLD seed
	 * (`politicsSeed`, set by bindRun) — gravity is a property of the shared
	 * world, never of the company reading it. */
	function careerGravity(career, planet) {
		const market = career && career.market;
		if (market && market.star[planet] === 1) {
			return ExplorerRoster.STAR_GRAVITY;
		}
		if (market && market.heavy[planet] === 1) {
			return PlanetGravity.emptyGravity(market.politicsSeed, planet);
		}
		if (market) return planetGravity(market.politicsSeed, planet);
		return planetGravity(career ? career.seed >>> 0 : 0, planet);
	}

	/* cap·(1 − e^(−k·age/cap)): initial slope k, asymptote cap at infinite age */
	function planetProfitAtStep(lastStep, runStep, k) {
		const age = (runStep - lastStep) * GravitySim.DT;
		if (age <= 0) return 0;
		return -MONEY.cap * Math.expm1(-age * (k === undefined ? MONEY.k : k) / MONEY.cap);
	}

	/* the political clock of a step, in game seconds. Every
	 * `OrbitEcon.*_SECONDS` rate is priced in these, `ARREST_SECONDS` included,
	 * so one clock and no rate: the background animation cannot move rot. */
	function politicsSeconds(market, step) {
		return GravitySim.gameSeconds(step);
	}

	/* the rail the rebels run on `planet`, or null; a seized rail outlives the
	 * rebellion as a commercial one */
	function rebelRail(career, planet) {
		const market = career.market;
		return market && market.seized[planet] ? (market.rebelPads[planet] || COMMERCIAL_PAD) : null;
	}

	/*
	 * The one special-aware visit value every harvest and estimate reads:
	 * A.R.F. pays 0, the Capital charges a flat −3 on each entry, every other
	 * planet grows toward the cap. A rebellious planet multiplies its growing
	 * value by the fly-by ramp. Every planet still stamps lastVisitStep, so
	 * the market clock advances exactly as a normal visit would.
	 */
	/* Unscaled visit curve: neglect rot reads this so `pay ×` stays orthogonal
	 * to `rot ×` even when low `pay ×` caps collected payouts below 1.00. */
	function planetProfitUnscaledAt(market, planet, at, lastStep) {
		/* an uninhabited world has no market: it pays nothing until founded,
		 * while its clock still stamps like any other visit */
		if (market.empty[planet] === 1) return 0;
		/* a lone star is a hazard, not a port (0.8.21 §6): no visit profit */
		if (market.star[planet] === 1) return 0;
		if (planet === market.capitalPlanet) return CAPITAL_VISIT_PAY;
		if (planet === market.arfPlanet) return 0;
		const pay = planetProfitAtStep(lastStep, at, market.k);
		if (!market.rebel[planet]) return pay;
		const age = politicsSeconds(market, at) -
			politicsSeconds(market, market.rebelSinceStep[planet]);
		return pay * OrbitEcon.flybyMultiplier(age);
	}

	function planetProfitAt(market, planet, at, lastStep) {
		if (planet === market.capitalPlanet) return CAPITAL_VISIT_PAY;
		if (planet === market.arfPlanet) return 0;
		return planetProfitUnscaledAt(market, planet, at, lastStep) * payScaleOf();
	}

	/* the planet's value: what the next visitor collects. The rot reads
	 * `reportStep` instead — a bribe moves this clock and not that one. */
	function planetProfit(market, planet, runStep) {
		return planetProfitAt(market, planet, runStep, market.lastVisitStep[planet]);
	}

	/* a reported visit stamps the rot clock; the previous report is kept one
	 * landing deep, so the bribe that buys this report back can restore it */
	function stampReport(market, planet, runStep) {
		market.reportPrev[planet] = market.reportStep[planet];
		market.reportStep[planet] = runStep;
	}

	/* `fee` is what the current flight's launch cost, so `last` nets it out */
	function createLedger(purse0) {
		return {
			purse: purse0 === undefined ? MONEY.purse0 : purse0,
			fee: MONEY.cost,
			last: 0,
			shotGain: 0,
			shotVisits: 0,
			lastPlanet: -1,
			/* the ship carries a fitted observation device (refitShip keeps it) */
			reports: true,
			inside: new Uint8Array(GravitySim.MAX_BODIES),
			entered: new Int32Array(GravitySim.MAX_BODIES),
			/* worlds that came inside on this step (OBS-dt pays them from the
			 * next one, so the trace's dwell trail and the live loop agree) */
			fresh: new Uint8Array(GravitySim.MAX_BODIES)
		};
	}

	function resetLedger(ledger, purse0) {
		ledger.purse = purse0 === undefined ? MONEY.purse0 : purse0;
		ledger.fee = MONEY.cost;
		ledger.last = 0;
		ledger.shotGain = 0;
		ledger.shotVisits = 0;
		ledger.lastPlanet = -1;
		ledger.reports = true;
		ledger.inside.fill(0);
		ledger.fresh.fill(0);
	}

	/* deducts the launch fee and marks the launch base as already inside so departure pays 0 */
	function openFlight(ledger, sim, fee) {
		ledger.purse -= fee;
		ledger.fee = fee;
		ledger.shotGain = 0;
		ledger.shotVisits = 0;
		ledger.lastPlanet = -1;
		ledger.inside.fill(0);
		sim.markSystemsAt(sim.cargo.x, sim.cargo.y, ledger.inside);
	}

	function beginFlight(ledger, sim) {
		openFlight(ledger, sim, MONEY.cost);
	}

	/*
	 * One fly-visit: collect the value, stamp the clock, and let the rulers
	 * breathe — a visit is the only thing that clears rot, and it also opens a
	 * fresh window for one bribe (the rulers only complain once per visit).
	 */
	/* the visit law's one test (0.6.1): a visit is a report — it pays, clears
	 * the value and decays rot — only when the company's ship carries the
	 * device and the planet has not gone quiet. The Capital and A.R.F. are
	 * outside it: their flat entry price is not a report. A caller with no
	 * ledger at hand (a neutral estimate) prices a ship that reports. */
	function visitReports(ledger, market, planet) {
		if (planet === market.capitalPlanet || planet === market.arfPlanet) return true;
		return !market.quiet[planet] && (!ledger || ledger.reports);
	}

	/*
	 * The OBS report range (0.8.8 slices E, D′): the interference I at a
	 * planet's centre shrinks its system ellipse to `1 − 0.9 · I` of the port
	 * orbit, never below the landing disc — the range never reaches zero and
	 * a landing still reports. I is the natural field plus every jammer's
	 * field, capped at 1: a jammer is a round field peaking at JAMMER_PEAK on
	 * its planet and falling linearly to 0 at 1.5 × its port orbit's major
	 * semi-axis, so overlapping jammers stack. The peak leaves ×0.5 on a
	 * jammer's own planet in clear weather. The Capital and
	 * A.R.F. keep the full area: their entry price is not a report. Career
	 * only: one table on the trade world, rebuilt when the world second or
	 * the jammer set changes, read live by every career sim (harvest, traces,
	 * the helper, bots) and by the drawn area. Seed, geometry, time and the
	 * saved jammers rebuild it, so the table itself is never saved; any
	 * caller may refresh it. Traces read the current table: the moving
	 * weather and future jammers are not predicted. Each ship's sim fits
	 * its ellipses at the ship's OBS reach (slice F, OrbitTech.obsReach),
	 * so the table's cut multiplies a stronger device's wider area.
	 */
	const REPORT_CUT = 0.9;
	const JAMMER_PEAK = 0.5 / REPORT_CUT;
	const JAMMER_REACH = 1.5;

	function jammerReach(trade, planet) {
		const rx = trade.orbitRX[planet], ry = trade.orbitRY[planet];
		return JAMMER_REACH * (rx >= ry ? rx : ry);
	}

	/* the summed jammer field at a world point (minimum image on a torus) */
	function jammerAt(market, trade, x, y) {
		const W = trade.worldW, H = trade.worldH;
		let sum = 0;
		for (let j = 0; j < OrbitWorld.PLANETS; j++) {
			if (!market.jammer[j]) continue;
			let dx = x - trade.planetX[j];
			let dy = y - trade.planetY[j];
			if (trade.periodic) {
				dx -= W * Math.round(dx / W);
				dy -= H * Math.round(dy / H);
			}
			const fall = 1 - Math.sqrt(dx * dx + dy * dy) / jammerReach(trade, j);
			if (fall > 0) sum += JAMMER_PEAK * fall;
		}
		return sum;
	}

	/* the interference the OBS meets: natural field (prepared for the time
	 * wanted) plus the jammers, capped at 1 — the range law's and the
	 * interference view's one value */
	function interferenceAt(market, trade, field, x, y) {
		const value = OrbitWeather.sampleField(field, x, y) + jammerAt(market, trade, x, y);
		return value < 1 ? value : 1;
	}

	function reportTableCurrent(market, trade, sec) {
		if (trade.reportSec !== sec) return false;
		const seen = trade.reportJammers;
		for (let p = 0; p < OrbitWorld.PLANETS; p++) if (seen[p] !== market.jammer[p]) return false;
		return true;
	}

	function advanceReportRange(market, trade, runStep) {
		if (!trade || !trade.reportScale2) return;
		const scale2 = trade.reportScale2;
		if (!market || !market.galaxy) {
			if (trade.reportSec === -1) return;
			scale2.fill(1);
			trade.reportJammers.fill(0);
			trade.reportSec = -1;
			return;
		}
		const sec = Math.floor(GravitySim.gameSeconds(runStep) + 1e-9);
		if (reportTableCurrent(market, trade, sec)) return;
		trade.reportSec = sec;
		trade.reportJammers.set(market.jammer);
		if (!trade.reportField) {
			trade.reportField = OrbitWeather.createField(trade.world, OrbitWeather.INTERFERENCE);
		}
		const field = OrbitWeather.prepareField(trade.reportField, sec);
		for (let p = 0; p < OrbitWorld.PLANETS; p++) {
			if (!planetInPlay(market, p) || p === market.capitalPlanet || p === market.arfPlanet) {
				scale2[p] = 1;
				continue;
			}
			const minor = Math.min(trade.orbitRX[p], trade.orbitRY[p]);
			const floor = (trade.planetR[p] + GravitySim.CARGO_R) / minor;
			const cut = 1 - REPORT_CUT * interferenceAt(market, trade, field, trade.planetX[p], trade.planetY[p]);
			const k = cut > floor ? cut : floor;
			scale2[p] = k * k;
		}
	}

	function harvestPlanet(ledger, market, planet, runStep) {
		market.bribeVisitStep[planet] = BRIBE_OPEN;
		ledger.shotVisits += 1;
		ledger.lastPlanet = planet;
		if (!visitReports(ledger, market, planet)) {
			/* nothing reported: the value is neither paid nor cleared, so it
			 * keeps growing until a report or the lord's bribe cashes it. This
			 * landing leaves no report to take back, so a bribe taken on it
			 * keeps the rot clock on the last report that did reach the Capital */
			market.reportPrev[planet] = market.reportStep[planet];
			market.visitPay[planet] = 0;
			return 0;
		}
		const pay = planetProfit(market, planet, runStep);
		market.lastVisitStep[planet] = runStep;
		stampReport(market, planet, runStep);
		market.visitPay[planet] = pay;
		market.stamp += 1;
		if (planet !== market.capitalPlanet && planet !== market.arfPlanet &&
			market.corruption[planet] > 0) {
			market.corruption[planet] = Math.max(market.corruptionFloor[planet],
				market.corruption[planet] - OrbitEcon.CORRUPTION_VISIT_DECAY);
		}
		ledger.purse += pay;
		ledger.shotGain += pay;
		return pay;
	}

	/*
	 * One step of the experimental stay-pay: every system the ship is inside
	 * pays what re-accrued since its last stamp, so a system the ship never
	 * leaves keeps paying instead of sitting at the value it had on entry. The
	 * systems it launched from are inside already, so their stored value — pad
	 * time included — is collected by the first flight step; stamping them at
	 * launch instead would delete that value from the shared market, which is
	 * the one thing this mode must not do.
	 *
	 * Deliberately no `market.stamp` bump: that one invalidates a rival's
	 * sliced plan, and a drip on every step would leave no plan ever
	 * finishing. No `shotVisits` either: lingering in a system is not another
	 * encounter.
	 */
	function harvestStay(ledger, market, sim, runStep) {
		const count = sim.planetCount;
		const inside = ledger.inside;
		let gained = 0;
		for (let p = 0; p < count; p++) {
			if (!inside[p] || !visitReports(ledger, market, p)) continue;
			const pay = planetProfit(market, p, runStep);
			if (pay <= 0) continue;
			market.lastVisitStep[p] = runStep;
			stampReport(market, p, runStep);
			ledger.purse += pay;
			ledger.shotGain += pay;
			gained += pay;
		}
		return gained;
	}

	/*
	 * advances one step of harvesting for either the player or a rival. The
	 * inside mask is always updated: it is what both laws read. Under OBS-dt the
	 * world pays only while the ship stays inside, so an entry — and a landing —
	 * pays nothing at all (0.8.21 §7).
	 */
	function stepHarvest(ledger, market, sim, runStep) {
		const count = sim.stepInsideAt(sim.cargo.x, sim.cargo.y, ledger.inside, ledger.entered);
		if (obsDtOn) {
			const fresh = ledger.fresh;
			for (let i = 0; i < count; i++) fresh[ledger.entered[i]] = 1;
			const dwelled = harvestDwell(ledger, market, sim, runStep, OrbitTech.obsReach(sim.ship));
			for (let i = 0; i < count; i++) fresh[ledger.entered[i]] = 0;
			return dwelled;
		}
		let gained = 0;
		for (let i = 0; i < count; i++) {
			gained += harvestPlanet(ledger, market, ledger.entered[i], runStep);
		}
		if (harvestMode === HARVEST_TICK) gained += harvestStay(ledger, market, sim, runStep);
		if (sim.status === GravitySim.STATUS_ENDED &&
			sim.endReason === GravitySim.END_IMPACT &&
			sim.endBody >= 0 && !ledger.inside[sim.endBody]) {
			ledger.inside[sim.endBody] = 1;
			gained += harvestPlanet(ledger, market, sim.endBody, runStep);
		}
		return gained;
	}

	function endFlight(ledger) {
		ledger.last = ledger.shotGain - ledger.fee;
		return ledger.shotGain;
	}

	/* the page's experimental panel drives the collection mode for every ledger */
	function setHarvestMode(mode) {
		harvestMode = mode === HARVEST_TICK ? HARVEST_TICK : HARVEST_ENTRY;
		return harvestMode;
	}

	function harvestModeOf() {
		return harvestMode;
	}

	/*
	 * reportUntil is the exclusive flight step when the device wears out.
	 * Specials remain payable without reports; omitted means the live ledger.
	 * An optional `{ body, value }` landing scratch receives the last value the
	 * walk accrues on that body whether or not the visit reported it: the
	 * rulers' bribe cashes exactly that value, so a dead device makes the visit
	 * pay nothing while the bribe still prices it.
	 *
	 * `dwells` (optional, one per row) is the stay-pay trail: under
	 * HARVEST_TICK each row also pays the steps its system stayed inside after
	 * the row's step — a step-0 (spawn-inside) row pays steps 1 .. dwell, an
	 * entry row pays its entry then steps + 1 .. steps + dwell — each gated by
	 * reportUntil, until the trail runs out. The drip sum mirrors `harvestStay`
	 * step by step: the exponential curve (and a rebel's fly-by ramp) is not
	 * linear, so a closed form over `paidDwell` would not match within 1e-12.
	 * Omitted `dwells`, or HARVEST_ENTRY, prices entries only — step-0 rows
	 * then pay nothing, exactly as the live entry rule does.
	 * `total` runs through the drip loop so every value joins the accumulator
	 * in the live `stepHarvest` order and the sums match bit for bit.
	 */
	function stayPayLog(market, planet, baseStep, from, to, reportUntil, total) {
		for (let s = from; s <= to; s++) {
			if (reportUntil !== undefined && s >= reportUntil) break;
			const at = baseStep + s;
			const value = planetProfitAt(market, planet, at, estScratch[planet]);
			total += value;
			estScratch[planet] = at;
		}
		return total;
	}

	/* OBS-dt dwell pricing: the same `dwellStep` the live flight runs, against
	 * the estimate's stamp copy, so a trace prices the exact income */
	function dwellPayLog(market, planet, baseStep, from, to, reportUntil, total, strength) {
		for (let s = from; s <= to; s++) {
			if (reportUntil !== undefined && s >= reportUntil) break;
			total += dwellStep(market, planet, baseStep + s, estScratch, strength);
		}
		return total;
	}

	/*
	 * The OBS-dt walk: an entry pays nothing, a row pays one dwell step for each
	 * step the ship stayed inside after it. The live loop skips the entry step
	 * too (a world that just came inside pays from the next step), and a spawn
	 * row (`s0 === 0`) pays steps 1 .. dwell, so live and trace agree step for
	 * step.
	 */
	function walkDwellLog(market, baseStep, planets, steps, count, ledger, reportUntil, landing, dwells, strength) {
		let total = 0;
		for (let i = 0; i < count; i++) {
			const planet = planets[i];
			const s0 = steps[i];
			const dwell = dwells !== undefined ? dwells[i] : 0;
			if (landing !== undefined && planet === landing.body && s0 > 0) {
				landing.value = planetProfitAt(market, planet, baseStep + s0, estScratch[planet]);
			}
			if (dwell < 1 || !dwellReports(ledger, market, planet)) continue;
			if (reportUntil !== undefined && (market.quiet[planet] || s0 >= reportUntil)) continue;
			total = dwellPayLog(market, planet, baseStep, s0 === 0 ? 1 : s0 + 1,
				s0 + dwell, reportUntil, total, strength);
		}
		return total;
	}

	function walkProfitLog(market, baseStep, planets, steps, count, ledger, reportUntil, landing, dwells) {
		const ticks = harvestMode === HARVEST_TICK;
		let total = 0;
		for (let i = 0; i < count; i++) {
			const planet = planets[i];
			const s0 = steps[i];
			const dwell = ticks && dwells !== undefined ? dwells[i] : 0;
			const special = planet === market.capitalPlanet || planet === market.arfPlanet;
			/* a spawn-inside row has no entry: the launch marked the system
			 * inside before step 1. Only the stay-pay runs, and never on the
			 * Capital (−3) or A.R.F. (0), whose pay would fail the drip gate. */
			if (s0 === 0) {
				if (dwell < 1 || special) continue;
				if (reportUntil === undefined ? !visitReports(ledger, market, planet)
					: market.quiet[planet]) continue;
				total = stayPayLog(market, planet, baseStep, 1, dwell, reportUntil, total);
				continue;
			}
			const at = baseStep + s0;
			const value = planetProfitAt(market, planet, at, estScratch[planet]);
			if (landing !== undefined && planet === landing.body) landing.value = value;
			const reports = special ? true : reportUntil === undefined
				? visitReports(ledger, market, planet)
				: !(market.quiet[planet] || s0 >= reportUntil);
			if (!reports) continue;
			total += value;
			estScratch[planet] = at;
			if (dwell >= 1 && !special) {
				total = stayPayLog(market, planet, baseStep, s0 + 1, s0 + dwell, reportUntil, total);
			}
		}
		return total;
	}

	/* `strength` is the flying ship's OBS reach; omitted it is the live ship's
	 * device (a trace on behalf of the company's own ship) */
	function estimateProfitLog(market, baseStep, planets, steps, count, ledger, reportUntil, landing, dwells, strength) {
		if (count === 0) return 0;
		estScratch.set(market.lastVisitStep);
		if (obsDtOn) {
			return walkDwellLog(market, baseStep, planets, steps, count, ledger,
				reportUntil, landing, dwells, strength === undefined ? 1 : strength);
		}
		return walkProfitLog(market, baseStep, planets, steps, count, ledger, reportUntil, landing, dwells);
	}

	/* exact predicted harvest along a traced probe, dwell trail included */
	function estimateProfit(market, baseStep, sim, ledger, reportUntil, landing) {
		return estimateProfitLog(market, baseStep, sim.predLogPlanet, sim.predLogStep,
			sim.predLogCount, ledger, reportUntil, landing, sim.predLogDwell,
			OrbitTech.obsReach(sim.ship));
	}

	/*
	 * OBS-dt-1 continuous observation (0.8.21 §7): with the rule on, a visit
	 * stops paying a lump sum and a fitted device earns per game second spent
	 * inside a world's report ellipse instead.
	 *
	 * One dwell second pays `OBS_DT_SHARE · strength · V`, a share of the
	 * world's live accrued value V, and drains `OBS_DT_DRAIN` of that income
	 * from V (the stamp walks back along the growth curve, so a later visitor
	 * finds what the observer left). Income is therefore bounded by
	 * `V / OBS_DT_DRAIN` per world, not by V — which is what makes the drafted
	 * anchor reachable: one ship-wear cycle (100 game s, 2 cr repair) on a
	 * neglected world (V = MONEY.cap = 4) pays 8.11 cr = 2 × EMC-1 (3.04) + the
	 * repair (2) + 0.03, measured on the live law (experiments/explorer_star_obs_sat_test.js);
	 * a clean world pays 1.2 cr over the same cycle and a 3 s fly-by 0.63 cr. The
	 * e-folding time of V is `1 / (OBS_DT_SHARE · OBS_DT_DRAIN)` ≈ 36 game s, so
	 * most of a world's value is converted inside one wear cycle; the long-run
	 * asymptote is the growth rate over the drain (`k / OBS_DT_DRAIN` ≈ 5.6 cr/min,
	 * less than a flight's visits and paid for in wear).
	 * Rot decays continuously while the device reports, so watching a rotten
	 * world is also the cheap way to clean it.
	 */
	const OBS_DT_SHARE = 0.055;
	const OBS_DT_DRAIN = 0.5;
	const OBS_DT_CORRUPTION_DECAY = OrbitEcon.CORRUPTION_REPORT_RATE;
	let obsDtOn = false;

	function setObsDtRule(on) {
		obsDtOn = Boolean(on);
		return obsDtOn;
	}

	function obsDtRule() {
		return obsDtOn;
	}

	/* the market half of the dwell gate: an inhabited, settled, unquiet world.
	 * The specials keep their entry pay and a hazard pays nothing at all. */
	function dwellPlace(market, planet) {
		return planet >= 0 && planet !== market.capitalPlanet && planet !== market.arfPlanet &&
			market.empty[planet] !== 1 && market.star[planet] !== 1 && market.quiet[planet] !== 1;
	}

	/* a world the continuous device can report on: a `dwellPlace` the ship's own
	 * device still answers for (fitted and unbroken) — the same gate the entry
	 * visit uses */
	function dwellReports(ledger, market, planet) {
		return dwellPlace(market, planet) && visitReports(ledger, market, planet);
	}

	/* the stamp that leaves `residual` of the value accrued at `at` (inverse of
	 * planetProfitAtStep; a float step, so the clock keeps sub-step precision) */
	function drainedStep(market, at, residual) {
		if (!(residual > 0)) return at;
		const cap = MONEY.cap;
		const kept = residual < cap ? residual : cap * (1 - 1e-12);
		const age = -(cap / market.k) * Math.log1p(-kept / cap);
		return at - age / GravitySim.DT;
	}

	/* one dwell step against the stamps in `stamps` — the market's clock live,
	 * the estimate's scratch copy inside a trace — so prediction and the flight
	 * that follows it price the very same pay and drain */
	function dwellStep(market, planet, at, stamps, strength) {
		const base = planetProfitAtStep(stamps[planet], at, market.k);
		if (!(base > 0)) return 0;
		const pay = base * OBS_DT_SHARE * strength * GravitySim.DT;
		stamps[planet] = drainedStep(market, at, base - pay * OBS_DT_DRAIN);
		const age = politicsSeconds(market, at) - politicsSeconds(market, market.rebelSinceStep[planet]);
		return pay * (market.rebel[planet] ? OrbitEcon.flybyMultiplier(age) : 1) * payScaleOf();
	}

	/* the live dwell of one step: every reported world the ship is inside pays,
	 * and its rot decays; never bumps `market.stamp` — a per-step stamp would
	 * invalidate every rival's sliced plan (harvestStay makes the same call) */
	function harvestDwell(ledger, market, sim, runStep, strength) {
		if (!(strength > 0) || !ledger.reports) return 0;
		const covered = ledger.inside;
		const count = sim.planetCount;
		let gained = 0;
		const fresh = ledger.fresh;
		for (let p = 0; p < count; p++) {
			if (!covered[p] || fresh[p] || !dwellReports(ledger, market, p)) continue;
			const pay = dwellStep(market, p, runStep, market.lastVisitStep, strength);
			if (pay <= 0) continue;
			if (market.corruption[p] > market.corruptionFloor[p]) {
				market.corruption[p] = Math.max(market.corruptionFloor[p],
					market.corruption[p] - OBS_DT_CORRUPTION_DECAY * GravitySim.DT);
			}
			ledger.purse += pay;
			ledger.shotGain += pay;
			gained += pay;
		}
		return gained;
	}

	/* the device's live rate on a world at `runStep` (cr per game second), what
	 * the planet pill prints in OBS-dt mode; the caller passes the ship whose
	 * device reports (0 without a fitted one) */
	function dwellRate(market, planet, runStep, ship) {
		/* no rule, no payable world, no fitted device or a dead ship reports nothing */
		if (!obsDtOn || !dwellPlace(market, planet) ||
			!ship || !ship.obs || !ship.obs.fitted || !(ship.condition > 0)) return 0;
		const strength = OrbitTech.obsReach(ship);
		if (!(strength > 0)) return 0;
		const base = planetProfitAtStep(market.lastVisitStep[planet], runStep, market.k);
		return base > 0 ? base * OBS_DT_SHARE * strength * payScaleOf() : 0;
	}

	/* the generated universe is always PLANET_MAX planets; a run plays a subset.
	 * `mask[i] === 1` marks a planet in play and `count` is how many there are.
	 * The visit profit grows faster on a smaller world (k scales by
	 * PLANET_MAX / count) so a 13-planet career regenerates profit 2× as fast
	 * as the 26-planet default and the economy keeps pace. */
	function setCareerUniverse(career, mask, count) {
		career.planetMask = mask;
		career.planetCount = count;
	}

	function applyMarketUniverse(market, mask, count) {
		/* planets that join a live universe are settled ground: a company HQ
		 * lands there at once, never an uninhabited wild or a hazard star.
		 * The opening derive runs after this at startGame and re-marks its own set. */
		if (market.planetMask) {
			for (let p = 0; p < OrbitWorld.PLANETS; p++) {
				if (mask[p] === 1 && market.planetMask[p] !== 1) {
					market.empty[p] = 0;
					market.heavy[p] = 0;
					market.star[p] = 0;
					market.gas[p] = 0;
					market.nonTrade[p] = 0;
				}
			}
		}
		market.planetMask = mask;
		market.planetCount = count;
		market.k = MONEY.k * (OrbitWorld.DEFAULT_PLANETS / count);
	}

	/* a planet of the run's universe is in play when it is not masked out */
	function planetInPlay(career, planet) {
		return planet >= 0 && planet < OrbitWorld.PLANETS &&
			(career.planetMask ? career.planetMask[planet] === 1
				: planet < (career.planetCount || OrbitWorld.CLASSIC_PLANETS));
	}

	/* a colony sits on a planet of the run only when that planet is in play */
	function colonyInPlay(career, colony) {
		return planetInPlay(career, colony.planet) &&
			!emptyWorld(career, colony.planet) &&
			!starWorld(career, colony.planet);
	}

	Object.assign(GravityGame, {
		HARVEST_ENTRY, HARVEST_TICK, setHarvestMode, harvestMode: harvestModeOf, initSteps,
		createMarket, resetMarket, planetProfit, planetProfitAt, planetProfitUnscaledAt,
		applyMarketSpecials, bindRun, politicsSeconds, rebelRail, stampReport, visitReports,
		REPORT_CUT, JAMMER_PEAK, JAMMER_REACH, jammerReach, jammerAt, interferenceAt,
		advanceReportRange, createLedger, resetLedger, beginFlight, stepHarvest, harvestPlanet, endFlight,
		estimateProfit, estimateProfitLog, setCareerUniverse, applyMarketUniverse, planetInPlay,
		colonyInPlay, emptyCountFor, deriveEmptyWorlds, deriveExplorerWorlds, syncNonTradeMask,
		emptyWorld, starWorld, gasWorld, emptyInPlay, careerGravity,
		setAtmosphereRule, atmosphereOn, atmosphereRadii, explorerAtmosphereRadii, worldAtmosphereRadii,
		gasAtmosphereRadius, derivePracticeGas, setAtmosphereRadiusScale,
		setObsDtRule, obsDtRule, dwellRate, dwellReports, dwellStep, OBS_DT_SHARE, OBS_DT_DRAIN
	});
	Object.assign(inner, {
		createMarket, resetMarket, applyMarketSpecials, politicsSeconds, rebelRail,
		planetProfitUnscaledAt, planetProfit, resetLedger, openFlight, visitReports, endFlight,
		walkProfitLog, estimateProfitLog, applyMarketUniverse, planetInPlay, colonyInPlay,
		deriveEmptyWorlds, deriveExplorerWorlds, syncNonTradeMask,
		emptyWorld, starWorld, gasWorld, emptyInPlay, careerGravity,
		setAtmosphereRule, atmosphereOn, atmosphereRadii, explorerAtmosphereRadii, worldAtmosphereRadii,
		gasAtmosphereRadius, derivePracticeGas, setAtmosphereRadiusScale,
		setObsDtRule, obsDtRule, dwellRate, dwellReports, dwellStep, OBS_DT_SHARE, OBS_DT_DRAIN
	});
});
