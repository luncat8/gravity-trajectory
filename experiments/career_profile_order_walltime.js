/*
 * Wall-time target for scheduled ordinary-exploration search: the synchronous
 * careerPlan fan on the normal-play snapshots, control vs profile ordering.
 * Each repetition replays the campaign on a fresh page, so the measured
 * search runs with the deterministic cache/JIT state the campaign history
 * leaves behind; only the careerPlan call is timed. The median of REPS is
 * the reported cost; traces and exact exits are asserted identical across
 * repetitions and arms, so a wall-time change cannot hide a work change.
 * Run: node experiments/career_profile_order_walltime.js
 */
'use strict';

const assert = require('assert');
const { SNAPSHOTS, playToState, measureSearch } = require('./career_profile_order_playthroughs_lib.js');

const REPS = 3;

function median(values) {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)];
}

function measureArm(scenario, profileOrdering) {
	const { seed, flights, lateEquipment, research, nativeBatteryUpgrade } = scenario;
	const searchMs = [];
	let reference = null;
	for (let rep = 0; rep < REPS; rep++) {
		const state = playToState(seed, flights, lateEquipment, research, nativeBatteryUpgrade);
		const result = measureSearch(state, profileOrdering);
		searchMs.push(result.searchMs);
		const fingerprint = {
			profileOrdered: result.profileOrdered,
			traces: result.traces,
			scored: result.scored,
			book: result.book,
			exactExit: result.exactExit,
			winner: result.winner,
			bandMix: result.bandMix,
			refineRows: result.refineRows,
			snapshot: result.snapshot
		};
		if (reference === null) reference = fingerprint;
		else assert.deepStrictEqual(fingerprint, reference,
			'repetition ' + rep + ' diverged for seed ' + seed + ' at flight ' + flights);
	}
	return {
		profileOrdered: reference.profileOrdered,
		searchMs,
		medianMs: Number(median(searchMs).toFixed(3)),
		minMs: Math.min(...searchMs),
		maxMs: Math.max(...searchMs),
		traces: reference.traces,
		scored: reference.scored,
		book: reference.book,
		exactExit: reference.exactExit,
		winner: reference.winner
	};
}

console.log('scheduled ordinary exploration · wall-time target · fresh page per repetition · median of ' + REPS);
let controlTotalMs = 0;
let profileTotalMs = 0;
for (const scenario of SNAPSHOTS) {
	const control = measureArm(scenario, false);
	const profile = measureArm(scenario, true);
	assert.strictEqual(control.profileOrdered, 0,
		'control unexpectedly ordered for seed ' + scenario.seed + ' at flight ' + scenario.flights);
	assert.strictEqual(profile.profileOrdered, 1,
		'profile ordering did not activate for seed ' + scenario.seed + ' at flight ' + scenario.flights);
	for (const key of ['traces', 'scored', 'book', 'exactExit', 'winner']) {
		assert.deepStrictEqual(profile[key], control[key],
			key + ' changed for seed ' + scenario.seed + ' at flight ' + scenario.flights);
	}
	controlTotalMs += control.medianMs;
	profileTotalMs += profile.medianMs;
	console.log(JSON.stringify({
		scenario: scenario.name, seed: scenario.seed, flights: scenario.flights, control, profile,
		medianDeltaMs: Number((profile.medianMs - control.medianMs).toFixed(3))
	}));
}
console.log(JSON.stringify({
	comparisons: SNAPSHOTS.length, reps: REPS,
	controlMedianTotalMs: Number(controlTotalMs.toFixed(3)),
	profileMedianTotalMs: Number(profileTotalMs.toFixed(3)),
	medianDeltaTotalMs: Number((profileTotalMs - controlTotalMs).toFixed(3))
}));
