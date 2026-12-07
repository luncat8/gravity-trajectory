/*
 * Paired character A/B on the saved seed lines of a career bench run (0.8.3
 * precision pass): two flag-matched runs of the same seeds — same SECONDS,
 * CHARS pinned per arm, same BRIBE — differ only by the cast, so every seed is
 * one paired observation. Reports R1 means, the paired per-seed Δ (purse and
 * income components), strict win/tie/loss counts and the matched flag, which
 * is what the persona calibration needs: a Δ is only a claim when the control
 * took the same bribe policy.
 * Usage: node experiments/cast_pair_ab.js <control.txt> <arm.txt> [...]
 *   Reads `seed …` lines and `INCOME …` lines only; the probe streams (LAND /
 *   HARVEST) are optional and ignored here.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const files = process.argv.slice(2);
if (files.length < 2) {
	console.error('usage: node experiments/cast_pair_ab.js <control.txt> <arm.txt> [...]');
	process.exit(2);
}

function parse(file) {
	const bySeed = {};
	const seeds = [];
	const text = fs.readFileSync(file, 'utf8');
	for (const line of text.split('\n')) {
		if (line.startsWith('seed ')) {
			const seed = Number(line.match(/^seed (\d+) /)[1]);
			if (bySeed[seed]) throw new Error('duplicate seed ' + seed + ' in ' + file);
			const row = bySeed[seed] = { seed };
			const hq = line.match(/^seed \d+ · HQ (.+?) · R1 /);
			if (!hq) throw new Error('seed line has no HQ roster in ' + file + ': ' + seed);
			row.hq = hq[1];
			for (const m of line.matchAll(/R(\d+) (\S+) · P(-?\d+) · purse (-?[\d.]+) · earned ([\d.]+) · (\d+) flights · (\d+) pads · built (\d+) · entries (\d+) · attempts (\d+) · wins (\d+) · reach ([\d.]+)/g)) {
				row['r' + m[1]] = {
					char: m[2], planet: Number(m[3]), purse: Number(m[4]),
					earned: Number(m[5]), flights: Number(m[6]), pads: Number(m[7]),
					built: Number(m[8]), entries: Number(m[9]), attempts: Number(m[10]),
					wins: Number(m[11]), reach: Number(m[12])
				};
			}
			seeds.push(seed);
			continue;
		}
		if (!line.startsWith('INCOME ')) continue;
		/* split on the separator and read key/value pairs: the log uses a real
		 * minus sign (U+2212) in negative amounts, so a numeric regex would
		 * silently drop every negative field */
		const parts = line.split(' · ');
		const head = parts[0].match(/^INCOME seed (\d+) R(\d+) (\S+)$/);
		if (!head) continue;
		const row = bySeed[head[1]];
		if (!row) continue;
		const fields = {};
		for (const part of parts.slice(1)) {
			const sp = part.indexOf(' ');
			fields[part.slice(0, sp)] = part.slice(sp + 1).replace('−', '-');
		}
		const num = key => Number(fields[key]);
		row['i' + head[2]] = {
			char: head[3], visit: num('visit'), quest: num('quest'), bribe: num('bribe'),
			taxIn: num('tax'), fees: num('fees'), fuel: num('fuel'),
			maint: num('maint'), evac: num('evac'), stake: num('stake'),
			build: num('build'), profit: num('profit'), delivered: num('delivered')
		};
	}
	if (!seeds.length) throw new Error('no seed lines in ' + file);
	return { file, seeds, bySeed };
}

const label = file => path.basename(file).replace(/\.txt$/, '');
const RIVAL = 1;
const control = parse(files[0]);
const arms = files.slice(1).map(parse);
const expectedSeeds = control.seeds.slice().sort((a, b) => a - b);
for (const set of [control, ...arms]) {
	const actualSeeds = set.seeds.slice().sort((a, b) => a - b);
	if (actualSeeds.length !== expectedSeeds.length ||
		actualSeeds.some((seed, i) => seed !== expectedSeeds[i])) {
		throw new Error(label(set.file) + ' seed set differs from ' + label(control.file));
	}
	for (const seed of expectedSeeds) {
		const row = set.bySeed[String(seed)];
		if (!row || !row['r' + RIVAL] || !row['i' + RIVAL]) {
			throw new Error(label(set.file) + ' misses R' + RIVAL + ' data for seed ' + seed);
		}
		if (row.hq !== control.bySeed[String(seed)].hq) {
			throw new Error(label(set.file) + ' HQ roster differs for seed ' + seed);
		}
		if (row['r' + RIVAL].char !== row['i' + RIVAL].char) {
			throw new Error(label(set.file) + ' character mismatch for seed ' + seed);
		}
	}
}

const rowOf = (set, seed) => set.bySeed[String(seed)];
const mean = (set, pick) => control.seeds.reduce((sum, s) => sum + pick(s), 0) /
	control.seeds.length;

const shape = (set, seed) => {
	const r = rowOf(set, seed)['r' + RIVAL];
	const inc = rowOf(set, seed)['i' + RIVAL] || {};
	return {
		purse: r.purse, earned: r.earned, flights: r.flights, pads: r.pads,
		built: r.built, wins: r.wins, reach: r.reach,
		visit: inc.visit || 0, quest: inc.quest || 0, bribe: inc.bribe || 0,
		profit: inc.profit || 0, maint: inc.maint || 0, build: inc.build || 0
	};
};

const n = control.seeds.length;
console.log('seeds ' + n + ' (' + control.seeds[0] + '–' + control.seeds[n - 1] + ') · R' + RIVAL +
	' · flag-matched cast A/B');
const HEAD = ['char', 'purse', 'profit', 'visit', 'quest', 'flights', 'pads', 'wins', 'reach'];
const head = set => {
	const r = rowOf(set, control.seeds[0])['r' + RIVAL];
	const cells = HEAD.map(k => k === 'char' ? r.char
		: k === 'profit' ? mean(set, s => shape(set, s).profit).toFixed(1)
		: k === 'visit' ? mean(set, s => shape(set, s).visit).toFixed(1)
		: k === 'quest' ? mean(set, s => shape(set, s).quest).toFixed(2)
		: mean(set, s => shape(set, s)[k]).toFixed(k === 'reach' ? 1 : k === 'flights' ? 1 : 2));
	return cells.join(' · ');
};
for (const set of [control, ...arms]) {
	console.log(label(set.file).padEnd(32) + ' · ' + HEAD.join(' · ') + '\n' +
		''.padEnd(32) + ' · ' + head(set));
}

const KEYS = ['purse', 'profit', 'visit', 'quest', 'bribe', 'flights', 'pads', 'wins'];
for (const arm of arms) {
	const deltas = control.seeds.map(seed => {
		const a = shape(arm, seed), b = shape(control, seed);
		if (Math.abs(a.bribe - b.bribe) > 0.005) {
			throw new Error(label(arm.file) + ' bribe mismatch against control at seed ' + seed);
		}
		const d = {};
		for (const k of KEYS) d[k] = a[k] - b[k];
		return { seed, d };
	});
	const meanOf = k => deltas.reduce((sum, r) => sum + r.d[k], 0) / n;
	console.log('\nΔ ' + label(arm.file) + ' − ' + label(control.file) + ' (per seed, R' + RIVAL + '):');
	console.log('  metric · mean Δ · paired SD · SE · 95% normal interval · W/T/L');
	for (const key of ['purse', 'profit', 'visit', 'quest', 'flights', 'pads', 'wins']) {
		const avg = meanOf(key);
		const sd = Math.sqrt(deltas.reduce((sum, row) => sum + (row.d[key] - avg) ** 2, 0) / Math.max(1, n - 1));
		const se = sd / Math.sqrt(n);
		const wins = deltas.filter(row => row.d[key] > 1e-9).length;
		const ties = deltas.filter(row => Math.abs(row.d[key]) <= 1e-9).length;
		console.log('  ' + key.padEnd(8) + ' · ' + avg.toFixed(2).padStart(7) +
			' · ' + sd.toFixed(2).padStart(7) + ' · ' + se.toFixed(2).padStart(6) +
			' · ' + (avg - 1.96 * se).toFixed(2) + '…' + (avg + 1.96 * se).toFixed(2) +
			' · ' + wins + '/' + ties + '/' + (n - wins - ties));
	}
	console.log('  Δpurse by seed ' + deltas.map(row => row.d.purse.toFixed(1)).join('/'));
	console.log('  Δbribe mean ' + meanOf('bribe').toFixed(2));
}
