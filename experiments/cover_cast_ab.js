/*
 * Paired route-coverage analysis (0.8.3 scoring lever): parses the `HARVEST` /
 * `LAND` / `INCOME` probe lines and the per-company seed lines that
 * career_gravity_bench prints with `LAND=1 INCOME=1`, and compares one or more
 * `COVER=<cr>` arms against a control run of the same seeds. The lever's
 * target is route coverage — harvests per flight after the launch pad — so the
 * table leads with harvests, landings, harvests/flight and harvested income,
 * then the purse the arm ends with. Every arm must be flag-matched to the
 * control (same CHARS, BRIBE, SECONDS, SEEDS); the files are named on the
 * command line so the pairing is explicit.
 * Usage:
 *   node experiments/cover_cast_ab.js <control.txt> <arm.txt> [<arm2.txt> …]
 *   rows printed are R1 (the flag-matched rival seat).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const files = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const RIVAL = 1;
if (files.length < 2) {
	console.error('usage: node experiments/cover_cast_ab.js <control.txt> <arm.txt> [...]');
	process.exit(2);
}

function rowOf(bySeed, seed, rival, char) {
	const key = seed + ':' + rival;
	let row = bySeed[key];
	if (!row) {
		row = bySeed[key] = {
			seed: Number(seed), rival: Number(rival), char,
			landings: 0, harvests: 0, hAccrued: 0, hCollected: 0,
			lAccrued: 0, lCollected: 0, flight: 0, questLandings: 0,
			visit: 0, purse: NaN, flights: 0
		};
	}
	return row;
}

function parse(file) {
	const text = fs.readFileSync(file, 'utf8');
	const bySeed = {};
	const seedLine = /R(\d+) (\S+) · P(-?\d+) · purse (-?[\d.]+) · earned ([\d.]+) · (\d+) flights/g;
	for (const line of text.split('\n')) {
		let head = line.match(/^HARVEST seed (\d+) R(\d+) (\S+) · step (\d+) · P(\d+) · accrued ([\d.]+) · collected ([\d.]+)$/);
		if (head) {
			const row = rowOf(bySeed, head[1], head[2], head[3]);
			row.harvests += 1;
			row.hAccrued += Number(head[6]);
			row.hCollected += Number(head[7]);
			continue;
		}
		head = line.match(/^LAND seed (\d+) R(\d+) (\S+) · step (\d+) · P(\d+)→P(\d+) · accrued ([\d.]+) · collected ([\d.]+) · flight ([\d.]+) · quest (\S+)/);
		if (head) {
			const row = rowOf(bySeed, head[1], head[2], head[3]);
			row.landings += 1;
			row.lAccrued += Number(head[7]);
			row.lCollected += Number(head[8]);
			row.flight += Number(head[9]);
			if (head[10] !== 'none') row.questLandings += 1;
			continue;
		}
		head = line.match(/^INCOME seed (\d+) R(\d+) (\S+) · visit ([\d.]+)/);
		if (head) {
			rowOf(bySeed, head[1], head[2], head[3]).visit = Number(head[4]);
			continue;
		}
		if (!line.startsWith('seed ')) continue;
		const seed = line.match(/^seed (\d+) /)[1];
		for (const m of line.matchAll(seedLine)) {
			const row = rowOf(bySeed, seed, m[1], m[2]);
			row.purse = Number(m[3]);
			row.flights = Number(m[6]);
		}
	}
	const seeds = [...new Set(Object.keys(bySeed).map(k => Number(k.split(':')[0])))]
		.sort((a, b) => a - b);
	if (!seeds.length) throw new Error('no probe lines in ' + file);
	return { file, seeds, bySeed };
}

const label = file => path.basename(file).replace(/\.txt$/, '');
const control = parse(files[0]);
const arms = files.slice(1).map(parse);
const seeds = control.seeds;
for (const arm of arms) {
	const missing = seeds.filter(s => !arm.bySeed[s + ':' + RIVAL]);
	if (missing.length) throw new Error(label(arm.file) + ' misses R1 seeds ' + missing.join(','));
}

/* how many harvest events one flight collects on average, the lever's target */
const rowsFor = (set, seed) => set.bySeed[seed + ':' + RIVAL];
const perFlight = row => row.flights > 0 ? row.harvests / row.flights : 0;
function means(set) {
	const acc = { landings: 0, harvests: 0, hAccrued: 0, hCollected: 0, flight: 0,
		lAccrued: 0, questLandings: 0, visit: 0, purse: 0, flights: 0 };
	for (const seed of seeds) {
		const row = rowsFor(set, seed);
		for (const k in acc) acc[k] += row[k] === row[k] ? row[k] : 0;
	}
	for (const k in acc) acc[k] /= seeds.length;
	return acc;
}

function line(set) {
	const m = means(set);
	const hp = m.flights > 0 ? m.harvests / m.flights : 0;
	return label(set.file) +
		' · flights ' + m.flights.toFixed(2) +
		' · harvests ' + m.harvests.toFixed(2) +
		' · harvests/flight ' + hp.toFixed(3) +
		' · landings ' + m.landings.toFixed(2) +
		' · harvest accrued ' + m.hAccrued.toFixed(2) +
		' · harvest collected ' + m.hCollected.toFixed(2) +
		' · landing accrued ' + m.lAccrued.toFixed(2) +
		' · quest landings ' + m.questLandings.toFixed(2) +
		' · visit ' + m.visit.toFixed(2) +
		' · purse ' + m.purse.toFixed(2);
}

console.log('seeds ' + seeds.join(',') + ' · R' + RIVAL + ' rows · coverage lever (COVER=<cr> per harvest after the pad)');
console.log('control · ' + line(control).replace(/^\S+ · /, ''));
for (const arm of arms) console.log('arm     · ' + line(arm).replace(/^\S+ · /, ''));
console.log('');

const KEYS = ['harvests', 'flights', 'landings', 'hAccrued', 'hCollected', 'visit', 'purse'];
for (const arm of arms) {
	const deltas = seeds.map(seed => {
		const a = rowsFor(arm, seed), b = rowsFor(control, seed);
		const d = {};
		for (const k of KEYS) d[k] = a[k] - b[k];
		d.hp = perFlight(a) - perFlight(b);
		return { seed, d };
	});
	const mean = {};
	for (const k of [...KEYS, 'hp']) {
		mean[k] = deltas.reduce((sum, r) => sum + r.d[k], 0) / deltas.length;
	}
	const wins = k => deltas.filter(r => r.d[k] > 1e-9).length;
	console.log('Δ ' + label(arm.file) + ' vs ' + label(control.file) + ' (per seed, R' + RIVAL + '):');
	console.log('  Δharvests/flight ' + deltas.map(r => r.d.hp.toFixed(3)).join('/') +
		' · mean ' + mean.hp.toFixed(3) + ' (' + wins('hp') + '/' + deltas.length + ' up)');
	console.log('  Δharvests ' + deltas.map(r => r.d.harvests.toFixed(0)).join('/') +
		' · mean ' + mean.harvests.toFixed(2) +
		' · Δflights ' + deltas.map(r => r.d.flights.toFixed(0)).join('/') +
		' · mean ' + mean.flights.toFixed(2));
	console.log('  Δharvest-collected ' + deltas.map(r => r.d.hCollected.toFixed(1)).join('/') +
		' · mean ' + mean.hCollected.toFixed(2) +
		' · Δvisit ' + deltas.map(r => r.d.visit.toFixed(1)).join('/') +
		' · mean ' + mean.visit.toFixed(2));
	console.log('  Δpurse ' + deltas.map(r => r.d.purse.toFixed(1)).join('/') +
		' · mean ' + mean.purse.toFixed(2) + ' (' + wins('purse') + '/' + deltas.length + ' up)' +
		' · Δlandings mean ' + mean.landings.toFixed(2));
}
