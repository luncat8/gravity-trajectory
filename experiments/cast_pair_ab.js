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
			if (bySeed[seed]) continue;
			const row = bySeed[seed] = { seed };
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
for (const set of [control, ...arms]) {
	for (const seed of control.seeds) {
		if (!set.bySeed[String(seed)] || !set.bySeed[String(seed)]['r' + RIVAL]) {
			throw new Error(label(set.file) + ' misses seed ' + seed);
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
		const d = {};
		for (const k of KEYS) d[k] = a[k] - b[k];
		return { seed, d };
	});
	const meanOf = k => deltas.reduce((sum, r) => sum + r.d[k], 0) / n;
	const wins = deltas.filter(r => r.d.purse > 1e-9).length;
	const ties = deltas.filter(r => Math.abs(r.d.purse) <= 1e-9).length;
	const losses = n - wins - ties;
	const winsProfit = deltas.filter(r => r.d.profit > 1e-9).length;
	console.log('\nΔ ' + label(arm.file) + ' − ' + label(control.file) + ' (per seed, R' + RIVAL + '):');
	console.log('  Δpurse ' + deltas.map(r => r.d.purse.toFixed(1)).join('/'));
	console.log('  mean Δ · purse ' + meanOf('purse').toFixed(2) +
		' (strict ' + wins + 'W/' + ties + 'T/' + losses + 'L)' +
		' · profit ' + meanOf('profit').toFixed(2) +
		' (' + winsProfit + 'W/' + deltas.filter(r => Math.abs(r.d.profit) <= 1e-9).length + 'T/' +
		(n - winsProfit - deltas.filter(r => Math.abs(r.d.profit) <= 1e-9).length) + 'L)' +
		' · visit ' + meanOf('visit').toFixed(2) +
		' · quest ' + meanOf('quest').toFixed(2) +
		' · bribe ' + meanOf('bribe').toFixed(2) +
		' · flights ' + meanOf('flights').toFixed(2) +
		' · pads ' + meanOf('pads').toFixed(2) +
		' · wins ' + meanOf('wins').toFixed(2));
	const sd = Math.sqrt(deltas.reduce((sum, r) => sum + (r.d.purse - meanOf('purse')) ** 2, 0) / Math.max(1, n - 1));
	console.log('  paired Δpurse sd ' + sd.toFixed(2) + ' · se ' + (sd / Math.sqrt(n)).toFixed(2) +
		' · 95% ' + (meanOf('purse') - 1.96 * sd / Math.sqrt(n)).toFixed(2) + '…' +
		(meanOf('purse') + 1.96 * sd / Math.sqrt(n)).toFixed(2));
}
