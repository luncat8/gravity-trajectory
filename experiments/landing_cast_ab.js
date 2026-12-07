/*
 * Paired value-at-landing analysis for the quest-vs-building A/B (0.8.3
 * follow-up): parses the `HARVEST` / `LAND` probe lines career_gravity_bench
 * prints with LAND=1, checks the per-flight identity (the sum of a company's
 * flight visits equals its INCOME visit line) and prints per-cast R1 means
 * plus the paired per-seed delta against the control cast. The control is
 * flag-matched: `--nobribe` pairs the casts against the uniform control run
 * with BRIBE=0 (the emissary and builder rows never take bribes; the
 * uniform control's seeded roll is the confound). Coarse by design —
 * direction on the development seeds, not a precision claim.
 * Usage: node experiments/landing_cast_ab.js [--nobribe]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const logs = path.join(__dirname, 'logs');
const CONTROL = 'uniform';
const CASTS = ['uniform', 'emissary', 'builder'];
const NOBRIBE = process.argv.includes('--nobribe');
const controlFile = NOBRIBE ? '0.8.3-landing-uniform-nobribe.txt'
	: '0.8.3-landing-' + CONTROL + '.txt';

function parse(cast) {
	const file = path.join(logs, NOBRIBE && cast === CONTROL
		? controlFile : '0.8.3-landing-' + cast + '.txt');
	const text = fs.readFileSync(file, 'utf8');
	const bySeed = {};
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
		if (head) rowOf(bySeed, head[1], head[2], head[3]).visit = Number(head[4]);
	}
	const seeds = [...new Set(Object.keys(bySeed).map(k => Number(k.split(':')[0])))]
		.sort((a, b) => a - b);
	if (!seeds.length) throw new Error('no probe lines in ' + file);
	return { seeds, bySeed };
}

function rowOf(bySeed, seed, rival, char) {
	const key = seed + ':' + rival;
	let row = bySeed[key];
	if (!row) {
		row = bySeed[key] = { seed: Number(seed), rival: Number(rival), char,
			landings: 0, harvests: 0, hAccrued: 0, hCollected: 0,
			lAccrued: 0, lCollected: 0, flight: 0, questLandings: 0, visit: 0 };
	}
	return row;
}

const data = {};
for (const cast of CASTS) data[cast] = parse(cast);
const control = data[CONTROL];
const seeds = control.seeds;
for (const cast of CASTS) {
	const missing = seeds.filter(s => !data[cast].bySeed[s + ':1']);
	if (missing.length) throw new Error(cast + ' misses R1 seeds ' + missing.join(','));
}

const meanOf = (set, f) => seeds.reduce((sum, s) => sum + set.bySeed[s + ':1'][f], 0) / seeds.length;
const r1 = cast => data[cast].bySeed;
console.log('seeds ' + seeds.join(',') + ' · control ' + CONTROL +
	(NOBRIBE ? ' (BRIBE=0, flag-matched)' : '') +
	' · R1 rows · identity: Σ flight visits vs INCOME visit');
for (const cast of CASTS) {
	const row = r1(cast)[seeds[0] + ':1'];
	const landings = meanOf(data[cast], 'landings');
	console.log(cast + ' (' + row.char + ') · landings ' + landings.toFixed(2) +
		' · harvests ' + meanOf(data[cast], 'harvests').toFixed(2) +
		' · harvest accrued/landing ' +
		(meanOf(data[cast], 'hAccrued') / landings).toFixed(2) +
		' · harvest collected/landing ' +
		(meanOf(data[cast], 'hCollected') / landings).toFixed(2) +
		' · flight ' + meanOf(data[cast], 'flight').toFixed(2) +
		' · landing accrued ' + meanOf(data[cast], 'lAccrued').toFixed(2) +
		' · landing collected ' + meanOf(data[cast], 'lCollected').toFixed(2) +
		' · quest landings ' + meanOf(data[cast], 'questLandings').toFixed(2) +
		' · visit ' + meanOf(data[cast], 'visit').toFixed(2) +
		' · identity gap ' +
		(meanOf(data[cast], 'flight') - meanOf(data[cast], 'visit')).toFixed(3));
}
console.log('\npaired Δ vs ' + CONTROL + ' (per seed, R1):');
for (const cast of CASTS.slice(1)) {
	const rows = seeds.map(seed => {
		const a = r1(cast)[seed + ':1'], b = r1(CONTROL)[seed + ':1'];
		return { seed, d: {
			flight: a.flight - b.flight,
			hAccrued: a.hAccrued - b.hAccrued,
			hCollected: a.hCollected - b.hCollected,
			landings: a.landings - b.landings,
			harvests: a.harvests - b.harvests,
			visit: a.visit - b.visit
		} };
	});
	const mean = {};
	for (const k of Object.keys(rows[0].d)) {
		mean[k] = rows.reduce((sum, r) => sum + r.d[k], 0) / rows.length;
	}
	console.log(cast + ' · Δflight ' + rows.map(r => r.d.flight.toFixed(1)).join('/') +
		' · Δharvest-accrued ' + rows.map(r => r.d.hAccrued.toFixed(1)).join('/') +
		' · Δharvest-collected ' + rows.map(r => r.d.hCollected.toFixed(1)).join('/') +
		' · Δlandings ' + rows.map(r => r.d.landings.toFixed(0)).join('/'));
	console.log('  mean Δ · flight ' + mean.flight.toFixed(2) +
		' · harvest accrued ' + mean.hAccrued.toFixed(2) +
		' · harvest collected ' + mean.hCollected.toFixed(2) +
		' · landings ' + mean.landings.toFixed(2) +
		' · harvests ' + mean.harvests.toFixed(2) +
		' · visit ' + mean.visit.toFixed(2));
}
