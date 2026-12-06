/*
 * Paired non-inferiority A/B for the 0.8.2 rival-character dev matrix
 * (see archive/0.8.2-worklog.md). Reads the captured matrix log
 * (experiments/logs/0.8.2-rival-casts.all.txt) and, for every homogeneous
 * cast against `uniform`, computes the paired mean final-purse difference
 * per rival-game and its 95% bootstrap interval (10,000 draws, seed-level
 * resampling with all seats grouped, fixed recorded seed). The predeclared
 * margin is 10% of the control's paired mean final purse; the cast passes
 * when the interval's lower bound exceeds the negative margin.
 *
 * Run: node experiments/rival_cast_ab.js [logfile]
 */
'use strict';

const fs = require('fs');
const path = require('path');

const log = fs.readFileSync(process.argv[2] ||
	path.join(__dirname, 'logs/0.8.2-rival-casts.all.txt'), 'utf8');

/* casts → seed → seat → purse, plus per-cast aggregates and activity */
const casts = {};
let cast = null;
for (const line of log.split('\n')) {
	const head = line.match(/^=== CAST (.+) ===$/);
	if (head) { cast = head[1]; casts[cast] = { act: { built: 0, entries: 0, attempts: 0, wins: 0, n: 0 } }; continue; }
	if (!cast) continue;
	const purse = line.match(/^PURSE seed (\d+) R(\d+) (\w+) ([\d.]+)$/);
	if (purse) {
		casts[cast][Number(purse[1])] = casts[cast][Number(purse[1])] || {};
		casts[cast][Number(purse[1])][Number(purse[2])] = Number(purse[4]);
		continue;
	}
	const act = line.match(/^seed \d+ · .*· built (\d+) · entries (\d+) · attempts (\d+) · wins (\d+)/);
	if (act) {
		casts[cast].act.built += Number(act[1]);
		casts[cast].act.entries += Number(act[2]);
		casts[cast].act.attempts += Number(act[3]);
		casts[cast].act.wins += Number(act[4]);
		casts[cast].act.n += 1;
		continue;
	}
	const stats = line.match(/^STATS TOTAL · .* · property ([\d.]+)/);
	if (stats) casts[cast]._property = Number(stats[1]);
	const total = line.match(/^TOTAL rivals (\d+) · .* · dead pads (\d+)/);
	if (total) casts[cast]._total = { rivals: Number(total[1]), deadPads: Number(total[2]) };
}

const control = 'uniform,uniform';
if (!casts[control]) {
	console.error('control cast not found in the log');
	process.exit(1);
}

const uniform = casts[control];
const allSeeds = Object.keys(uniform).filter(k => /^\d+$/.test(k))
	.map(Number).sort((a, b) => a - b);
const games = [];
for (const seed of allSeeds) {
	for (const seat of Object.keys(uniform[seed]).map(Number)) {
		games.push({ seed, seat, control: uniform[seed][seat] });
	}
}
const controlMean = games.reduce((sum, g) => sum + g.control, 0) / games.length;
const margin = 0.10 * controlMean;

/* paired differences per game, grouped by seed for the bootstrap */
function verdict(name) {
	const cast = casts[name];
	const bySeed = {};
	for (const g of games) {
		if (!cast[g.seed] || cast[g.seed][g.seat] === undefined) {
			console.error(name + ': missing game seed ' + g.seed + ' R' + g.seat);
			process.exit(1);
		}
		const diff = cast[g.seed][g.seat] - g.control;
		(bySeed[g.seed] = bySeed[g.seed] || []).push(diff);
	}
	const seeds = Object.keys(bySeed).map(Number).sort((a, b) => a - b);
	const mean = seeds.reduce((sum, s) =>
		sum + bySeed[s].reduce((a, b) => a + b, 0) / bySeed[s].length, 0) / seeds.length;
	/* seed-level bootstrap: all seats of a drawn seed move together */
	let rng = 0x9e3779b9;
	const rnd = () => (rng = (rng * 1664525 + 1013904223) >>> 0) / 4294967296;
	const samples = [];
	for (let i = 0; i < 10000; i++) {
		let sum = 0, count = 0;
		for (let j = 0; j < seeds.length; j++) {
			const s = seeds[Math.floor(rnd() * seeds.length)];
			sum += bySeed[s].reduce((a, b) => a + b, 0);
			count += bySeed[s].length;
		}
		samples.push(sum / count);
	}
	samples.sort((a, b) => a - b);
	const lo = samples[Math.floor(0.025 * samples.length)];
	const hi = samples[Math.floor(0.975 * samples.length)];
	const pass = lo > -margin;
	const a = cast.act;
	const activity = a.n ? ' · activity built ' + (a.built / a.n).toFixed(1) +
		'/entries ' + (a.entries / a.n).toFixed(1) +
		'/attempts ' + (a.attempts / a.n).toFixed(1) +
		'/wins ' + (a.wins / a.n).toFixed(1) + ' per game' : '';
	const prop = cast._total && cast._total.deadPads !== undefined
		? ' · dead pads ' + cast._total.deadPads
		: '';
	const property = cast._property !== undefined ? ' · property ' + cast._property.toFixed(2) : '';
	console.log(name + ': paired mean Δ ' + (mean >= 0 ? '+' : '') +
		mean.toFixed(2) + ' cr · 95% CI [' + lo.toFixed(2) + ', ' + hi.toFixed(2) +
		'] · margin ' + margin.toFixed(2) + ' cr · ' +
		(pass ? 'NON-INFERIOR' : 'INFERIOR (lower bound below the negative margin)') +
		activity + property + prop);
	return pass;
}

console.log('control ' + control + ' mean final purse ' +
	controlMean.toFixed(2) + ' cr per rival-game over ' + games.length +
	' games (seeds ' + allSeeds[0] + '-' + allSeeds[allSeeds.length - 1] + ')');
let allPass = true;
for (const name of Object.keys(casts)) {
	if (name === control) continue;
	allPass = verdict(name) && allPass;
}
console.log(allPass ? 'A/B: every homogeneous cast is non-inferior to uniform' :
	'A/B: at least one homogeneous cast fails the 10% non-inferiority gate');
