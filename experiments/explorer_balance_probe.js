/*
 * Seeded balance pass for the Explorer systems (`0.8.21` §5–§7): numbers, not
 * a verdict. On a booted `careerAdv` page per seed it measures
 *   - OBS-dt: what one wear cycle (100 s) of loiter pays on a neglected and
 *     on a clean world, a 3 s fly-by, and the scout's half-power device, on
 *     the 32-body market's own growth rate `k`
 *   - SAT-1: a fan of scout launches from the Capital rail — would-be OBS-0.5
 *     dwell income against the scout's price + fee (the draft's open
 *     question), bodies revealed per launch, and how many die in a star
 *   - stars: the share of a starter-kit flagship fan from the Capital that
 *     ends in a burn-up (the endgame risk the roster puts on the map)
 *   - gas worlds: the share of an FT-1 + FC-1 fan that crosses an atmosphere,
 *     the fuel it scoops and its value against the collector's price, the
 *     speed `ATMOS_DRAG` takes per crossing and how often drag changes the
 *     flight's outcome, plus the launch-speed cost of the collector's 10 t
 *
 * Run: node experiments/explorer_balance_probe.js [SEEDS=1,2,3] [ANGLES=48]
 * Output: markdown tables on stdout; the kept run and its readings:
 * experiments/logs/0.8.21-explorer-balance.txt.
 */
'use strict';

const { loadPage } = require('./dom_stub.js');

const SEEDS = (process.env.SEEDS || '1,2,3,4,5,6').split(',').map(Number);
const ANGLES = Number(process.env.ANGLES || 48);
const SCOUT_SPEEDS = [120, 200, 300];
const SHIP_SPEEDS = [0.5, 0.75, 1.0];   /* shares of the rail's speed cap */
const WEAR_CYCLE_S = 100;
const FLYBY_S = 3;

const fix = (v, d) => (Number.isFinite(v) ? v.toFixed(d === undefined ? 2 : d) : '—');
const pct = (n, d) => (d > 0 ? Math.round(100 * n / d) + ' %' : '—');
const median = (list) => {
	if (!list.length) return NaN;
	const sorted = list.slice().sort((a, b) => a - b);
	return sorted[sorted.length >> 1];
};
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);

/* every probe reads the page's own module instances (the vm context), never
 * a second `require` of the same file */
function bootWorld(seed) {
	const page = loadPage({ search: '?mode=careerAdv&seed=' + seed + '&au=0' });
	const ctx = page.context;
	/* the parked human ship carries the fog preview; every probe flies the
	 * true world (what a launched vessel inherits), so lift the swap once */
	ctx.eval('if (fogPredSim) { fogSwapOut(fogPredSim); fogPredSim = null; }');
	return {
		seed, ctx,
		Game: ctx.GravityGame, Sim: ctx.GravitySim, Tech: ctx.OrbitTech, Fog: ctx.ExplorerFog,
		game: ctx.GravityScene.game, career: ctx.GravityScene.game.career,
		market: ctx.GravityScene.game.market, trade: ctx.eval('tradeSim'), sim: ctx.eval('cargoSim')
	};
}

/* ── OBS-dt on this market's k ─────────────────────────────────────────── */

function dwellPay(w, strength, seconds, ageSeconds) {
	const DT = w.Sim.DT;
	const stamps = new Float64Array(w.market.lastVisitStep.length);
	const start = 100000;
	const planet = settledWorld(w);
	stamps[planet] = start - Math.round(ageSeconds / DT);
	let paid = 0;
	const steps = Math.round(seconds / DT);
	for (let i = 0; i < steps; i++) paid += w.Game.dwellStep(w.market, planet, start + i, stamps, strength);
	return paid;
}

function settledWorld(w) {
	const m = w.market;
	for (let p = 0; p < m.planetMask.length; p++) {
		if (!m.planetMask[p] || p === m.capitalPlanet || p === m.arfPlanet) continue;
		if (m.empty[p] || m.star[p] || m.quiet[p] || m.rebel[p]) continue;
		return p;
	}
	throw new Error('no settled world on seed ' + w.seed);
}

function obsDtRow(w) {
	const neglected = 1e6;   /* game seconds: far past the cap's saturation */
	return {
		k: w.market.k,
		neglected100: dwellPay(w, 1, WEAR_CYCLE_S, neglected),
		clean100: dwellPay(w, 1, WEAR_CYCLE_S, 0),
		flyby3: dwellPay(w, 1, FLYBY_S, neglected),
		scout100: dwellPay(w, 0.5, WEAR_CYCLE_S, neglected),
		obs2_100: dwellPay(w, 2, WEAR_CYCLE_S, neglected)
	};
}

/* ── a fan of flights from the Capital rail ────────────────────────────── */

/* one flight of `ship` from `planet`; `onStep` sees the sim after each step;
 * returns the ended sim */
function fly(w, ship, planet, angle, speed, onStep) {
	const sim = w.Game.careerShipSim(w.career, w.trade, w.sim, ship);
	sim.stepLimit = w.Game.CAP_STEPS;
	sim.relocate(planet);
	sim.launch(planet, angle, speed);
	let guard = 0;
	while (sim.status === w.Sim.STATUS_FLYING && guard++ < w.Game.CAP_STEPS + 2) {
		sim.stepOne();
		if (onStep) onStep(sim);
	}
	return sim;
}

function endKind(w, sim) {
	if (sim.endReason !== w.Sim.END_IMPACT) return 'time';
	if (w.market.star[sim.endBody]) return 'star';
	if (w.market.empty[sim.endBody]) return 'empty';
	return 'land';
}

function fogField(w) {
	return {
		count: w.market.planetMask.length, planetX: w.trade.planetX, planetY: w.trade.planetY,
		mask: w.market.planetMask, periodic: true, width: w.sim.worldW, height: w.sim.worldH
	};
}

/* the scout fan: would-be OBS-0.5 dwell income on a scratch ledger against
 * price + fee, bodies revealed from the company's current map, star deaths */
function scoutRows(w) {
	const Game = w.Game;
	const planet = w.career.at;
	const field = fogField(w);
	const ledger = Game.createLedger();
	ledger.reports = true;
	const stamps0 = Float64Array.from(w.market.lastVisitStep);
	const rot0 = Float64Array.from(w.market.corruption);
	const out = { shots: 0, income: [], net: [], positive: 0, revealed: [], ends: { land: 0, empty: 0, star: 0, time: 0 }, cost: [] };
	for (let a = 0; a < ANGLES; a++) {
		const angle = (a / ANGLES) * Math.PI * 2;
		for (const speed of SCOUT_SPEEDS) {
			const ship = w.Tech.satelliteShip();
			const fee = Game.launchFee(w.career, planet, speed, ship.mass);
			if (!Number.isFinite(fee)) continue;
			const cost = w.Tech.SATELLITE.cost + fee;
			const revealed = Uint8Array.from(w.career.revealed);
			const known = revealed.reduce((n, v) => n + v, 0);
			ledger.purse = 0;
			ledger.shotGain = 0;
			ledger.inside.fill(0);
			ledger.fresh.fill(0);
			let step = 0;
			const sim = fly(w, ship, planet, angle, speed, (s) => {
				Game.stepHarvest(ledger, w.market, s, step++);
				w.Fog.revealShip(revealed, field, s.cargo.x, s.cargo.y, ship);
			});
			w.Fog.revealCircle(revealed, field, sim.cargo.x, sim.cargo.y, w.Fog.R_BASE);
			w.market.lastVisitStep.set(stamps0);
			w.market.corruption.set(rot0);
			out.shots++;
			out.income.push(ledger.purse);
			out.net.push(ledger.purse - cost);
			out.cost.push(cost);
			if (ledger.purse > cost) out.positive++;
			out.revealed.push(revealed.reduce((n, v) => n + v, 0) - known);
			out.ends[endKind(w, sim)]++;
		}
	}
	return out;
}

/* the starter flagship fan at shares of the Capital rail's speed cap */
function shipFan(w, ship, onStep) {
	const planet = w.career.at;
	const pad = w.Game.padAt(w.career, planet);
	const cap = w.Tech.speedLimit(pad.chargeKwh, ship.mass, pad.catapult, w.sim.forceScale);
	const out = { cap, shots: 0, ends: { land: 0, empty: 0, star: 0, time: 0 }, sims: [] };
	for (let a = 0; a < ANGLES; a++) {
		const angle = (a / ANGLES) * Math.PI * 2;
		for (const share of SHIP_SPEEDS) {
			const speed = Math.min(cap * share, w.Sim.SPEED_MAX);
			const sim = fly(w, ship, planet, angle, speed, onStep);
			out.shots++;
			out.ends[endKind(w, sim)]++;
			out.sims.push({ angle, speed, sim });
		}
	}
	return out;
}

function starRow(w) {
	const fan = shipFan(w, w.career.ship);
	return { cap: fan.cap, shots: fan.shots, ends: fan.ends };
}

/* the collector fan: an FT-1 + FC-1 fit of the starter ship, each shot flown
 * twice (drag on / off) to see what the atmosphere does to the outcome */
function gasRows(w) {
	const Tech = w.Tech;
	const ship = Object.assign({}, w.career.ship, { tank: Tech.TANKS[1], fuelCollector: true, fuelKg: 0 });
	ship.mass = Tech.shipMass(ship, ship.cargoTons);
	const atmosR = w.sim.atmosR;
	const out = { gas: 0, shots: 0, crossed: 0, kg: [], lost: [], changed: 0, captured: 0, capWith: 0, capWithout: 0, speedShare: 0 };
	for (let p = 0; p < w.market.planetMask.length; p++) out.gas += (w.market.planetMask[p] && w.market.gas[p]) ? 1 : 0;
	const planet = w.career.at;
	const pad = w.Game.padAt(w.career, planet);
	const bare = Object.assign({}, ship, { fuelCollector: false });
	bare.mass = Tech.shipMass(bare, bare.cargoTons);
	out.capWith = Tech.speedLimit(pad.chargeKwh, ship.mass, pad.catapult, w.sim.forceScale);
	out.capWithout = Tech.speedLimit(pad.chargeKwh, bare.mass, pad.catapult, w.sim.forceScale);
	if (!atmosR || out.gas === 0) return out;
	const inside = (s) => {
		for (let p = 0; p < s.planetCount; p++) {
			if (!(atmosR[p] > 0) || !w.market.planetMask[p]) continue;
			const dx = w.ctx.GravityFFT.minImage(s.cargo.x - s.planetX[p], s.worldW);
			const dy = w.ctx.GravityFFT.minImage(s.cargo.y - s.planetY[p], s.worldH);
			if (dx * dx + dy * dy < atmosR[p] * atmosR[p]) return true;
		}
		return false;
	};
	for (let a = 0; a < ANGLES; a++) {
		const angle = (a / ANGLES) * Math.PI * 2;
		for (const share of SHIP_SPEEDS) {
			const speed = Math.min(out.capWith * share, w.Sim.SPEED_MAX);
			let crossed = false;
			let stepsInside = 0;
			ship.fuelKg = 0;
			let densitySum = 0;
			const sim = fly(w, ship, planet, angle, speed, (s) => {
				if (!inside(s)) return;
				stepsInside++;
				/* the drag is `ATMOS_DRAG · Σd`, so its Δv is the density
				 * integral along the crossing, not a constant per step */
				densitySum += w.Sim.ATMOS_DRAG * s._gasDensity;
				crossed = true;
			});
			/* the twin without the atmosphere rule: same aim, same clock */
			const twin = w.Game.careerShipSim(w.career, w.trade, w.sim, bare);
			twin.setAtmosphere(null);
			twin.stepLimit = w.Game.CAP_STEPS;
			twin.relocate(planet);
			twin.launch(planet, angle, speed);
			let guard = 0;
			while (twin.status === w.Sim.STATUS_FLYING && guard++ < w.Game.CAP_STEPS + 2) twin.stepOne();
			out.shots++;
			if (!crossed) continue;
			out.crossed++;
			out.kg.push(ship.fuelKg);
			/* the drag is a constant deceleration, so its Δv is the time inside */
			out.lost.push(densitySum * w.Sim.DT);
			if (sim.endBody !== twin.endBody || sim.endReason !== twin.endReason) out.changed++;
			if (sim.endReason === w.Sim.END_IMPACT && w.market.gas[sim.endBody]) out.captured++;
		}
	}
	return out;
}

/* ── report ───────────────────────────────────────────────────────────── */

const rows = [];
for (const seed of SEEDS) {
	const t0 = Date.now();
	const w = bootWorld(seed);
	const obs = obsDtRow(w);
	const scout = scoutRows(w);
	const star = starRow(w);
	const gas = gasRows(w);
	rows.push({ seed, obs, scout, star, gas, ms: Date.now() - t0 });
	process.stderr.write('seed ' + seed + ' · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s\n');
}

const w0 = rows.length ? bootWorld(SEEDS[0]) : null;
const emc1 = w0 ? w0.Tech.CATAPULTS[0].buildCost : NaN;
const fuelPrice = w0 ? w0.Game.FUEL_PRICE : NaN;
const fcCost = w0 ? w0.Tech.FUEL_COLLECTOR.cost : NaN;

console.log('# Explorer balance probe · ' + new Date().toISOString().slice(0, 10) +
	' · seeds ' + SEEDS.join(',') + ' · ' + ANGLES + ' angles');
console.log('');
console.log('## OBS-dt (cr per loiter; OBS-1 unless noted; EMC-1 = ' + fix(emc1) + ' cr)');
console.log('');
console.log('| seed | k (cr/s) | neglected 100 s | clean 100 s | fly-by 3 s | OBS-0.5 100 s | OBS-2 100 s |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) {
	console.log('| ' + r.seed + ' | ' + fix(r.obs.k, 4) + ' | ' + fix(r.obs.neglected100) + ' | ' + fix(r.obs.clean100) +
		' | ' + fix(r.obs.flyby3) + ' | ' + fix(r.obs.scout100) + ' | ' + fix(r.obs.obs2_100) + ' |');
}
console.log('');
console.log('## SAT-1 scout fan from the Capital rail (speeds ' + SCOUT_SPEEDS.join('/') + ' px/s)');
console.log('');
console.log('| seed | shots | price+fee (median) | would-be OBS-0.5 income median / max | net > 0 | bodies revealed median / max | land | empty | star | time cap |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
	const s = r.scout;
	console.log('| ' + r.seed + ' | ' + s.shots + ' | ' + fix(median(s.cost)) + ' | ' + fix(median(s.income)) + ' / ' + fix(Math.max(...s.income)) +
		' | ' + pct(s.positive, s.shots) + ' | ' + median(s.revealed) + ' / ' + Math.max(...s.revealed) +
		' | ' + pct(s.ends.land, s.shots) + ' | ' + pct(s.ends.empty, s.shots) + ' | ' + pct(s.ends.star, s.shots) + ' | ' + pct(s.ends.time, s.shots) + ' |');
}
console.log('');
console.log('## Starter flagship fan from the Capital rail (' + SHIP_SPEEDS.join('/') + ' of the rail cap)');
console.log('');
console.log('| seed | rail cap px/s | shots | land | empty | star burn-up | time cap |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) {
	const s = r.star;
	console.log('| ' + r.seed + ' | ' + fix(s.cap, 0) + ' | ' + s.shots + ' | ' + pct(s.ends.land, s.shots) + ' | ' + pct(s.ends.empty, s.shots) +
		' | ' + pct(s.ends.star, s.shots) + ' | ' + pct(s.ends.time, s.shots) + ' |');
}
console.log('');
console.log('## Gas atmospheres: FT-1 + FC-1 fan from the Capital rail (FC-1 ' + fix(fcCost) + ' cr, fuel ' + fix(fuelPrice) + ' cr/kg)');
console.log('');
console.log('| seed | gas worlds | shots | crossed an atmosphere | kg scooped median / max | fuel value median (cr) | passes to repay FC-1 | drag Δv per crossing median / max (px/s) | outcome changed by drag | captured by the gas world | rail cap with / without FC-1 |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
	const g = r.gas;
	const value = median(g.kg) * fuelPrice;
	console.log('| ' + r.seed + ' | ' + g.gas + ' | ' + g.shots + ' | ' + pct(g.crossed, g.shots) + ' | ' + fix(median(g.kg), 1) + ' / ' + fix(g.kg.length ? Math.max(...g.kg) : NaN, 1) +
		' | ' + fix(value) + ' | ' + (value > 0 ? Math.ceil(fcCost / value) : '—') +
		' | ' + fix(median(g.lost), 1) + ' / ' + fix(g.lost.length ? Math.max(...g.lost) : NaN, 1) +
		' | ' + pct(g.changed, g.crossed) + ' | ' + pct(g.captured, g.crossed) +
		' | ' + fix(g.capWith, 0) + ' / ' + fix(g.capWithout, 0) + ' |');
}
console.log('');
console.log('boot + probes: ' + rows.map(r => r.seed + ':' + (r.ms / 1000).toFixed(1) + 's').join(' '));
