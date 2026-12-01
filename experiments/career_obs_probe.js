/* Diagnostic: two rival companies on the shared world clock; per rival the
 * flights, purse, pads and when the stock OBS-2 was fitted (0.8.8 slice F).
 * Run: SEEDS=42,9,7,31 STEPS=360000 node experiments/career_obs_probe.js (~4 min) */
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
const SEEDS = (process.env.SEEDS || '7,31,42,913').split(',').map(Number);
const STEPS = Number(process.env.STEPS || 200000);
const LEVEL = process.env.LEVEL || 'normal';

function makeWorld(seed) {
	const trade = new Sim(seed);
	trade.advanceTo(420);
	const gravity = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	gravity.setPlanets(PLANETS, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	const strength = new Float64Array(GravitySim.MAX_BODIES).fill(1);
	gravity.setField(PLANETS, trade.planetR, strength, function (t, outX, outY, count) {
		for (let i = 0; i < count; i++) { outX[i] = trade.planetX[i]; outY[i] = trade.planetY[i]; }
	}, true);
	gravity.fieldT = trade.t;
	gravity.fieldRate = RATE;
	const market = GravityGame.createMarket();
	GravityGame.resetMarket(market);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, seed);
	const playerLedger = GravityGame.createLedger();
	const player = GravityGame.createCareer(playerLedger);
	GravityGame.startCareer(player, gravity, seed, trade, null, galaxy);
	const bot = new GravityBot(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	bot.attachWorld(trade);
	bot.reset(seed, GravityGame.RULE_CAREER, LEVEL, GravityGame.PLAYER_USER,
		[GravityGame.PLAYER_BOT, GravityGame.PLAYER_BOT]);
	bot.startCareers(galaxy, seed, trade);
	return { trade, gravity, market, galaxy, player, bot };
}


const t0 = Date.now();
for (const seed of SEEDS) {
	const w = makeWorld(seed);
	const bought = w.bot.rivals.map(() => -1);
	for (let step = 1; step <= STEPS; step++) {
		GravityGame.careerAdvance(w.player, 1);
		w.bot.stepCareer(step, w.market, w.trade);
		w.trade.advanceTo(w.trade.t + DT * RATE);
		for (let i = 0; i < w.bot.count; i++) {
			const c = w.bot.rivals[i].career;
			if (bought[i] < 0 && c.ship.obs.strength >= 2) bought[i] = step;
		}
	}
	const out = w.bot.rivals.slice(0, w.bot.count).map((r, i) => {
		const c = r.career;
		return 'R' + i + ' flights ' + c.flights + ' purse ' + c.ledger.purse.toFixed(1) + ' pads ' + c.padCount +
			' obs ' + c.ship.obs.id + (bought[i] >= 0 ? '@' + (bought[i] * DT).toFixed(0) + 's' : '') + ' ended ' + c.ended;
	});
	console.log('seed', seed, out.join(' | '));
}
console.log('ms', Date.now() - t0);
