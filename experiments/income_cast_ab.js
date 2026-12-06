/*
 * Paired income decomposition for the quest-vs-building A/B (0.8.3 follow-up):
 * parses the `INCOME seed N R1 …` lines career_gravity_bench prints with
 * INCOME=1, checks the purse identity per row and prints per-cast R1 means
 * plus the paired per-seed delta against the control cast. Coarse by design —
 * direction on the development seeds, not a precision claim.
 * Usage: node experiments/income_cast_ab.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const logs = path.join(__dirname, 'logs');
const CONTROL = 'uniform';
const CASTS = ['uniform', 'emissary', 'builder'];
const FIELDS = ['visit', 'quest', 'bribe', 'fees', 'fuel', 'maint', 'evac',
	'stake', 'build', 'fleet', 'sci', 'gift', 'profit', 'delivered', 'purse'];

function parse(cast) {
	const file = path.join(logs, '0.8.3-income-' + cast + '.txt');
	const text = fs.readFileSync(file, 'utf8');
	const bySeed = {};
	for (const line of text.split('\n')) {
		const head = line.match(/^INCOME seed (\d+) R1 (\S+) · (.+)$/);
		if (!head) continue;
		const row = { seed: Number(head[1]), char: head[2], tax: 0, taxPaid: 0 };
		const tax = head[3].match(/tax \+([\d.]+)\/−([\d.]+)/);
		if (tax) { row.tax = Number(tax[1]); row.taxPaid = Number(tax[2]); }
		for (const part of head[3].split(' · ')) {
			const kv = part.match(/^(\w+) ([-\d.]+)$/);
			if (kv && FIELDS.includes(kv[1])) row[kv[1]] = Number(kv[2]);
			if (kv && kv[1] === 'delivered') row.delivered = Number(kv[2]);
		}
		/* purse = grant + profit − property − science (+ gift), and profit only
		 * counts a flight's harvest when it lands: for a company still airborne
		 * at the cutoff the grant comes back inflated by that unsettled
		 * shotGain. The grant is the flat 6.00, so start − 6 = mid-flight
		 * harvest — it belongs to visit income the row has not yet counted. */
		row.start = row.purse - row.profit + row.build + row.fleet - row.sci - row.gift;
		row.fly = Math.max(0, row.start - 6);
		bySeed[row.seed] = row;
	}
	const seeds = Object.keys(bySeed).map(Number).sort((a, b) => a - b);
	if (!seeds.length) throw new Error('no INCOME lines in ' + file);
	return { seeds, bySeed };
}

const data = {};
for (const cast of CASTS) data[cast] = parse(cast);
const control = data[CONTROL];
const seeds = control.seeds;
for (const cast of CASTS) {
	const missing = seeds.filter(s => !data[cast].bySeed[s]);
	if (missing.length) throw new Error(cast + ' misses seeds ' + missing.join(','));
}

const meanOf = (set, f) => seeds.reduce((sum, s) => sum + set.bySeed[s][f], 0) / seeds.length;
console.log('seeds ' + seeds.join(',') + ' · control ' + CONTROL +
	' · unsettled fly (control) ' + seeds.map(s => control.bySeed[s].fly.toFixed(2)).join('/'));
for (const cast of CASTS) {
	console.log(cast + ' (' + data[cast].bySeed[seeds[0]].char + ') · ' +
		FIELDS.map(f => f + ' ' + meanOf(data[cast], f).toFixed(2)).join(' · ') +
		' · tax +' + meanOf(data[cast], 'tax').toFixed(2) +
		' · fly ' + meanOf(data[cast], 'fly').toFixed(2));
}
console.log('\npaired Δ vs ' + CONTROL + ' (per seed, R1):');
for (const cast of CASTS.slice(1)) {
	const rows = seeds.map(seed => {
		const a = data[cast].bySeed[seed], b = control.bySeed[seed];
		return { seed, d: Object.fromEntries(FIELDS.concat(['fly']).map(f => [f, a[f] - b[f]])) };
	});
	const mean = {};
	for (const f of FIELDS.concat(['fly'])) {
		mean[f] = rows.reduce((sum, r) => sum + r.d[f], 0) / rows.length;
	}
	const wins = rows.filter(r => r.d.purse > 0).length;
	console.log(cast + ' · Δpurse ' + rows.map(r => r.d.purse.toFixed(1)).join('/') +
		' · wins ' + wins + '/' + rows.length);
	console.log('  mean Δ · ' + FIELDS.concat(['fly']).map(f => f + ' ' + mean[f].toFixed(2)).join(' · '));
	/* the identity closes: Δpurse = Δprofit + Δfly − Δbuild − Δsci + Δgift */
	const gap = mean.purse - (mean.profit + mean.fly - mean.build - mean.fleet - mean.sci + mean.gift);
	console.log('  identity gap ' + gap.toFixed(3) + ' cr');
}
