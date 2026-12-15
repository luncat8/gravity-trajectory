/*
 * Normal-play career snapshots: fly real hard-bot career legs, then compare
 * scheduled ordinary-exploration fans. A 35-flight research-enabled campaign
 * naturally buys EMC-2 pads; earned funds support post-play BAT-3/SP-3
 * upgrades for a boundary band, while a grant-assisted fixture unlocks EMC-3.
 * Snapshot machinery lives in career_profile_order_playthroughs_lib.js.
 * Run: node experiments/career_profile_order_playthroughs.js
 */
'use strict';

const assert = require('assert');
const { SNAPSHOTS, playToSnapshot } = require('./career_profile_order_playthroughs_lib.js');

console.log(
	'scheduled ordinary exploration · natural EMC-2, native-funded post-play battery-band and grant-assisted EMC-3 snapshots');
let totalTraces = 0;
let totalScored = 0;
let totalBook = 0;
let totalExactExit = 0;
for (const scenario of SNAPSHOTS) {
	const { seed, flights, lateEquipment, research, nativeBatteryUpgrade } = scenario;
	const control = playToSnapshot(seed, flights, false, lateEquipment, research, nativeBatteryUpgrade);
	const profile = playToSnapshot(seed, flights, true, lateEquipment, research, nativeBatteryUpgrade);
	assert.strictEqual(control.profileOrdered, 0,
		'control unexpectedly ordered for seed ' + seed + ' at flight ' + flights);
	assert.strictEqual(profile.profileOrdered, 1,
		'ordering did not activate for seed ' + seed + ' at flight ' + flights);
	assert.deepStrictEqual(profile.snapshot, control.snapshot,
		'control and profile playthroughs diverged before the measured snapshot for seed ' + seed);
	for (const key of ['traces', 'scored', 'book', 'exactExit', 'winner', 'bandMix', 'lateSetup']) {
		assert.deepStrictEqual(profile[key], control[key],
			key + ' changed for seed ' + seed + ' at flight ' + flights);
	}
	if (!scenario.allowEmptyRefine) {
		assert.ok(control.refineRows.length > 0,
			'hard-level coarse refinement seeds missing for seed ' + seed + ' at flight ' + flights);
	}
	assert.strictEqual(profile.refineRows.length, control.refineRows.length,
		'refinement candidate count changed for seed ' + seed + ' at flight ' + flights);
	const controlRanks = control.refineRows.map(row => row.score).sort((a, b) => b - a);
	const profileRanks = profile.refineRows.map(row => row.score).sort((a, b) => b - a);
	assert.deepStrictEqual(profileRanks, controlRanks,
		'coarse refinement-score ranks changed for seed ' + seed + ' at flight ' + flights);
	if (research && !lateEquipment && !nativeBatteryUpgrade) {
		assert.strictEqual(control.lateSetup, null,
			'natural late campaign must not stage any post-play purchases');
		assert.ok(control.snapshot.research >= 1 && control.snapshot.sciSpent > 0,
			'natural late snapshot must retain its researched campaign state');
		assert.ok(control.snapshot.ownedPads.some(pad => pad.catapult === 'EMC-2'),
			'natural late snapshot must retain a purchased EMC-2 pad');
	}
	if (lateEquipment) {
		assert.ok(control.snapshot.engine && control.snapshot.tank,
			'late fixture must carry an engine and tank');
		assert.ok(control.snapshot.fuelKg > 0,
			'late fixture must contain natively purchased fuel');
		assert.ok(control.snapshot.condition > 0 && control.snapshot.condition < 1,
			'late fixture must retain a worn, launchable ship');
		assert.ok(control.bandMix.capacity.clear > 0 && control.bandMix.capacity.boundary > 0,
			'late capacity profile must exercise clear and boundary bands');
		assert.ok(control.bandMix.charged.clear > 0 && control.bandMix.charged.boundary > 0,
			'late stored-charge profile must exercise clear and boundary bands');
	}
	if (nativeBatteryUpgrade) {
		const setup = control.lateSetup;
		assert.ok(setup && setup.purseBefore > setup.purseAfter,
			'native band fixture must spend earned campaign funds');
		assert.ok(Math.abs((setup.purseBefore - setup.purseAfter) - setup.buildCost) < 1e-8,
			'native band fixture must debit only the quoted ordinary gear price');
		assert.strictEqual(setup.capacityBand, 'boundary');
		assert.strictEqual(setup.chargedBand, 'boundary');
		assert.ok(control.bandMix.capacity.boundary > 0 && control.bandMix.charged.boundary > 0,
			'native capacity and stored charge must exercise the boundary band');
		assert.ok(control.snapshot.ownedPads.some(pad => pad.planet === setup.site &&
			pad.catapult === 'EMC-2' && pad.battery === 'BAT-3' && pad.panel === 'SP-3'),
			'native boundary site must keep its EMC-2 rail and legal BAT-3/SP-3 purchases');
		assert.ok(control.snapshot.purse >= setup.reserve,
			'native battery-band snapshot must retain its purse reserve');
	}
	totalTraces += control.traces;
	totalScored += control.scored;
	totalBook += control.book;
	totalExactExit += control.exactExit;
	console.log(JSON.stringify({ scenario: scenario.name, seed, flights, control, profile }));
}
console.log(JSON.stringify({ comparisons: SNAPSHOTS.length, totalTraces, totalScored, totalBook, totalExactExit }));
