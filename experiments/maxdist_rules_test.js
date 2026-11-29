/* Max-distance ranking and replay identity; no page or field build needed. */
'use strict';

const assert = require('assert');
const Game = require('../gravity_game.js');
const Sim = require('../gravity_sim.js');

const rules = [Game.RULE_MAXDIST_EMC, Game.RULE_MAXDIST_IMP];
const shot = Game.createShot(Game.SRC_PLANETS, 77, Game.angleUnits(0.25),
	170 * Game.SPEED_STEPS, Game.NO_ABORT);
const burn = Game.createBurn(10000, Game.angleUnits(0.5), 10 * Game.SPEED_STEPS);
const shotText = Game.encodeShot(shot);

for (const rule of rules) {
	const config = Game.RULES[rule];
	assert.strictEqual(config.maxDist, true);
	assert.strictEqual(config.maxShots, 1);
	assert.strictEqual(config.capSteps, Math.round(240 / Sim.DT));
	assert.strictEqual(config.returnToStart, rule === Game.RULE_MAXDIST_EMC);
	assert.strictEqual(config.allowImpulse, rule === Game.RULE_MAXDIST_IMP);
	const base = 'game=1&seed=7&rate=1&rule=' + rule;
	assert.strictEqual(Game.decodeLink(base).periodic, true);
	assert.strictEqual(Game.decodeLink(base + '&fft=0').periodic, false);
	assert.strictEqual(Game.decodeLink(base + '&fft=2'), null);
	for (const periodic of [false, true]) {
		const game = { seed: 7, rate: 1, rule, periodic, shots: [shot],
			visited: 4, steps: 20000, length: 1820.4 };
		const link = Game.encodeLink(game);
		assert.ok(link.includes('&fft=' + Number(periodic)));
		const decoded = Game.decodeLink('#' + link);
		assert.strictEqual(decoded.periodic, periodic);
		assert.strictEqual(decoded.length, 1820);
		assert.deepStrictEqual(decoded.shots, [shot]);
		assert.deepStrictEqual(decoded.end, { visited: 4, steps: 20000 });
		game.shots = [];
		assert.strictEqual(Game.decodeLink(Game.encodeLink(game)).periodic, periodic);
	}
	assert.strictEqual(Game.decodeLink(base + '&shots=' + shotText + '_' + shotText), null);
	for (const invalid of ['p78', 'p191', 'm0']) {
		assert.strictEqual(Game.decodeLink(base + '&shots=' + shotText.replace('p77', invalid)), null);
	}
	const burned = Game.decodeLink(base + '&shots=' + shotText + '-' + Game.encodeBurn(burn));
	if (config.allowImpulse) assert.deepStrictEqual(burned.shots[0].burns, [burn]);
	else assert.strictEqual(burned, null);
	const lateAbort = Game.createShot(shot.src, shot.origin, shot.angle, shot.speed, config.capSteps);
	assert.strictEqual(Game.decodeLink(base + '&shots=' + Game.encodeShot(lateAbort)), null);

	const a = { score: 1800, farthestStep: 100, slot: 0 };
	const compare = b => Game.compareScores(rule, a, b);
	assert.ok(compare({ score: 1700, farthestStep: 1, slot: 0 }) > 0);
	assert.ok(compare({ score: 1900, farthestStep: 200, slot: 1 }) < 0);
	assert.ok(compare({ score: 1800.4, farthestStep: 101, slot: 0 }) > 0,
		'earlier maximum wins within the score tolerance');
	assert.ok(compare({ score: 1800, farthestStep: 99, slot: 1 }) < 0);
	assert.ok(compare({ score: 1800, farthestStep: 100, slot: 1 }) > 0,
		'lower slot wins an otherwise identical result');
	assert.strictEqual(compare(a), 0);
	const rows = [a, { score: 1800, farthestStep: 100, slot: 1 },
		{ score: 1800, farthestStep: 101, slot: 0 },
		{ score: 0, farthestStep: 1, slot: 2 }];
	for (const left of rows) for (const right of rows) {
		assert.ok(Math.sign(Game.compareScores(rule, left, right)) ===
			-Math.sign(Game.compareScores(rule, right, left)));
	}
	assert.deepStrictEqual(rows.slice().reverse().sort((left, right) =>
		-Game.compareScores(rule, left, right)), rows);
}

/* Existing links keep their classic default and 3-digit periodic origins. */
assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1').periodic, false);
const classic = Game.encodeLink({ seed: 7, rate: 1, rule: Game.RULE_TOUR, shots: [] });
assert.strictEqual(classic, 'game=1&seed=7&rate=1');
assert.ok(Game.decodeLink('game=1&seed=7&rate=1&fft=1&shots=' + shotText.replace('p77', 'p191')));
console.log('maxdist rules: passed');
