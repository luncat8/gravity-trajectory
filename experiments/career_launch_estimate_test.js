/* Exact rail-only estimator fixture; intentionally does not model escape. */
'use strict';
const assert = require('assert');
const OrbitTech = require('../orbit_tech.js');
const GravityBot = require('../gravity_bot.js');

const out = { speedLimit: 0, energyKwh: 0, chargeMarginKwh: 0, launchable: false };
for (const mass of [10, 24, 42]) {
	for (const catapult of [OrbitTech.CATAPULTS[0], OrbitTech.CATAPULTS[2], OrbitTech.CATAPULTS[4]]) {
		for (const charge of [0, 0.3, 5]) {
			const limit = OrbitTech.speedLimit(charge, mass, catapult, 0.8);
			const speed = limit * 0.9;
			const result = GravityBot.careerRailLaunchEstimate(out,
				mass, catapult, charge, 0.8, speed);
			assert.strictEqual(result, out, 'the caller-owned result is reused');
			assert.strictEqual(out.speedLimit, limit);
			assert.strictEqual(out.energyKwh, OrbitTech.launchEnergy(mass, catapult, speed));
			assert.strictEqual(out.chargeMarginKwh, charge - out.energyKwh);
			assert.strictEqual(out.launchable, speed > 0 && OrbitTech.canLaunch(charge, mass, catapult, speed, 0.8));
		}
	}
}
const noRail = GravityBot.careerRailLaunchEstimate(out, 10, null, 2, 1, 20);
assert.strictEqual(noRail.speedLimit, 0);
assert.strictEqual(noRail.energyKwh, Infinity);
assert.strictEqual(noRail.chargeMarginKwh, -Infinity);
assert.strictEqual(noRail.launchable, false);
console.log('career rail launch estimate: ok');
