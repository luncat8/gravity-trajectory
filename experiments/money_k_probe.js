/*
 * Visit-profit regeneration probe (0.8.3 §visit regeneration): runs the career
 * bench world at KMULT × the base `MONEY.k` and reports the two things the
 * balance note asks for — how much of the map sits at high visit value, and
 * what faster regeneration does to rot, rebellions and company income spread.
 * Coarse by design: direction on the development seeds, not a precision claim.
 * Run: KMULT=2.5 SEEDS=1-6 SECONDS=800 node experiments/money_k_probe.js
 */
'use strict';
const path = require('path');
const root = path.join(__dirname, '..');
const OrbitWorld = require(path.join(root, 'orbit_world.js'));
const OrbitTech = require(path.join(root, 'orbit_tech.js'));
const Sim = require(path.join(root, 'orbit_sim.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const GravityGame = require(path.join(root, 'gravity_game.js'));
const GravityBot = require(path.join(root, 'gravity_bot.js'));

const DT = GravitySim.DT;
const RATE = 1;
const PLANETS = OrbitWorld.PLANETS;
const KMULT = Number(process.env.KMULT || 1);
if (!(KMULT > 0)) throw new Error('KMULT must be > 0');
const SECONDS = Number(process.env.SECONDS || 800);
const parseSeeds = value => {
	const [from, to] = value.split('-');
	if (to === undefined) return [Number(from)];
	const list = [];
	for (let seed = Number(from); seed <= Number(to); seed++) list.push(seed);
	return list;
};
const SEEDS = parseSeeds(process.env.SEEDS || '1-6');

/* the probe changes the law, so it says so loudly and keeps the base readable */
const BASE_K = GravityGame.MONEY.k;
GravityGame.MONEY.k = BASE_K * KMULT;

const mask = new Uint8Array(PLANETS);
const UNIVERSE = 13;
mask.fill(1, 0, UNIVERSE);

function makeWorld(seed) {
	const trade = new Sim(seed);
	trade.advanceTo(420);
	const gravity = new GravitySim(trade.worldW, trade.worldH);
	gravity.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	gravity.setPlanetMask(mask);
	const strength = new Float64Array(GravitySim.MAX_BODIES).fill(1);
	for (let p = 0; p < PLANETS; p++) strength[p] = mask[p] ? GravityGame.planetGravity(seed, p) : 0;
	gravity.setField(PLANETS, trade.planetR, strength, function (t, outX, outY, count) {
		for (let i = 0; i < count; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	}, true);
	gravity.fieldT = trade.t;
	gravity.fieldRate = RATE;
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
	GravityGame.prepareCareerStarts(galaxy, trade.world, trade, mask, UNIVERSE,
		1 + bot.count, gravity);
	for (let i = 0; i < galaxy.actors.length; i++) {
		const hq = galaxy.actors[i].hq;
		if (hq >= 0) strength[hq] = 1;
	}
	const player = GravityGame.createCareer(GravityGame.createLedger());
	GravityGame.setCareerUniverse(player, mask, UNIVERSE);
	GravityGame.startCareer(player, gravity, seed, trade, null, galaxy);
	bot.startCareers(galaxy, seed, trade);
	return { trade, gravity, market, galaxy, player, bot, strength };
}

/* how much of the map is worth visiting right now: share of settled worlds at
 * least half / four fifths of the cap, and the mean value */
function supply(market, step) {
	let half = 0, most = 0, sum = 0, n = 0;
	for (let p = 0; p < UNIVERSE; p++) {
		if (market.empty[p]) continue;
		if (p === market.capitalPlanet || p === market.arfPlanet) continue;
		const value = GravityGame.planetProfit(market, p, step);
		if (value >= GravityGame.MONEY.cap / 2) half += 1;
		if (value >= GravityGame.MONEY.cap * 0.8) most += 1;
		sum += value;
		n += 1;
	}
	return { half, most, mean: sum / n };
}

const steps = Math.round(SECONDS / DT);
const midSteps = Math.round(steps / 2);
const totals = { rebel: 0, seized: 0, rot: 0, visit: 0, earned: 0, purse: 0,
	halfMid: 0, halfEnd: 0, mostEnd: 0, meanMid: 0, meanEnd: 0, spread: 0, companies: 0 };
console.log('K_MULT ' + KMULT + ' · base k ' + BASE_K + ' → ' + GravityGame.MONEY.k +
	' (career universe scales it ×' + (OrbitWorld.DEFAULT_PLANETS / UNIVERSE) + ')' +
	' · seeds ' + SEEDS[0] + '-' + SEEDS[SEEDS.length - 1] + ' · ' + SECONDS + ' s');
for (const seed of SEEDS) {
	const w = makeWorld(seed);
	let mid = null;
	for (let step = 1; step <= steps; step++) {
		GravityGame.careerAdvance(w.player, 1);
		w.bot.stepCareer(step, w.market, w.trade);
		w.trade.advanceTo(w.trade.t + DT * RATE);
		if (step === midSteps) mid = supply(w.market, step);
	}
	const end = supply(w.market, steps);
	let reb = 0, seized = 0, rot = 0;
	for (let p = 0; p < UNIVERSE; p++) {
		if (w.market.rebel[p]) reb += 1;
		if (w.market.seized[p]) seized += 1;
		rot += w.market.corruption[p];
	}
	rot /= UNIVERSE;
	const incomes = w.bot.rivals.slice(0, w.bot.count).map(r => r.career.visitIncome);
	const spread = Math.max(...incomes) / Math.max(1e-9, Math.min(...incomes));
	totals.rebel += reb; totals.seized += seized; totals.rot += rot;
	totals.halfMid += mid.half; totals.halfEnd += end.half; totals.mostEnd += end.most;
	totals.meanMid += mid.mean; totals.meanEnd += end.mean; totals.spread += spread;
	totals.companies += w.bot.count;
	for (let i = 0; i < w.bot.count; i++) {
		const c = w.bot.rivals[i].career;
		totals.visit += c.visitIncome; totals.earned += c.earned; totals.purse += c.ledger.purse;
	}
	console.log('seed ' + seed +
		' · planets ≥½cap mid ' + mid.half + ' end ' + end.half + ' ≥80% ' + end.most +
		' · mean value mid ' + mid.mean.toFixed(2) + ' end ' + end.mean.toFixed(2) +
		' · rot ' + rot.toFixed(1) + ' · rebel ' + reb + ' seized ' + seized +
		' · visit ' + incomes.map(v => v.toFixed(1)).join('/') +
		' · spread ×' + spread.toFixed(1) +
		' · purse ' + w.bot.rivals.slice(0, w.bot.count)
			.map(r => r.career.ledger.purse.toFixed(1)).join('/'));
}
const n = SEEDS.length;
console.log('TOTAL kmult ' + KMULT +
	' · rebel ' + (totals.rebel / n).toFixed(1) + '/seed · seized ' + (totals.seized / n).toFixed(1) +
	' · rot ' + (totals.rot / n).toFixed(1) +
	' · planets ≥½cap mid ' + (totals.halfMid / n).toFixed(1) + ' end ' + (totals.halfEnd / n).toFixed(1) +
	' · ≥80% end ' + (totals.mostEnd / n).toFixed(1) +
	' · mean value mid ' + (totals.meanMid / n).toFixed(2) + ' end ' + (totals.meanEnd / n).toFixed(2) +
	' · visit income/company ' + (totals.visit / totals.companies).toFixed(2) +
	' · contracts/company ' + (totals.earned / totals.companies).toFixed(2) +
	' · purse/company ' + (totals.purse / totals.companies).toFixed(2) +
	' · spread ×' + (totals.spread / n).toFixed(1));
