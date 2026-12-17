/*
 * Measure whether offloading trajectory integration to GPU (WebGL2) is worth
 * it for both non-precalculated (direct N-body) and precalculated (classic
 * force grid & periodic FFT) gravity.
 *
 * Run: node experiments/gpu_traj_bench.js
 *
 * Measures:
 *  1. Real GravitySim.predictFast (and predict) wall time + ns/step across
 *     actual repo topologies/rosters (classic 26/48, periodic 64/104/192),
 *     plus 1800 s serial route traces.
 *  2. Bare semi-implicit Euler + gravity + impact (no predLog/ellipse dwell)
 *     to isolate the fraction of CPU time spent in gravity itself.
 *  3. Early-exit step distribution and warp-32 / warp-64 divergence ratio
 *     (mean(max_in_warp) / mean_steps) for angle-ordered ray batches.
 *  4. Float32 (GLSL highp float) vs Float64 landing-body & end-reason parity
 *     under the exact same semi-implicit Euler integrator.
 *  5. Scaled CPU time for real game batch sizes (1, 34, 48, 128, 256, 1024,
 *     4096 shots) compared against typical synchronous WebGL2 readback floors.
 *
 * For live browser WebGL2 dispatch + readback + shader timing on real GPU
 * hardware, pair with: python3 experiments/run_gpu-traj-bench.py
 */
'use strict';

const { performance } = require('perf_hooks');
const GravitySim = require('../gravity_sim.js');
const GravityFFT = require('../gravity_fft.js');
const Trade = require('../orbit_sim.js');
const Game = require('../gravity_game.js');
const PlanetGravity = require('../planet_gravity.js');

const DT = GravitySim.DT;
const MU = GravitySim.MU;
const SOFT2 = GravitySim.SOFT * GravitySim.SOFT;
const CARGO_R = GravitySim.CARGO_R;
const SPAWN_GAP = GravitySim.SPAWN_GAP;
const CAP_SEC = Game.CAP_SECONDS;
const MAX_STEPS = Math.round(CAP_SEC / DT);
const BATCH_SIZES = [1, 34, 48, 128, 256, 1024, 4096];
const SPEED_FRACS = [0.35, 0.55, 0.78, 1.0];
const fr = Math.fround;

function makeSim(seed, count, periodic, precalc, fieldStatic) {
	const trade = new Trade(seed, periodic ? { periodic: true } : undefined);
	const market = Game.createMarket();
	const mask = new Uint8Array(Trade.PLANETS);
	mask.fill(1, 0, count);
	Game.deriveEmptyWorlds(market, mask, count, trade.world);
	trade.setPlanetMask(mask);
	trade.setEmptyMask(market.empty, market.heavy);
	trade.advanceTo(420);
	trade.setPlanetLimit(count);

	const sim = new GravitySim(trade.worldW, trade.worldH);
	sim.setPeriodic(periodic);
	sim.setPlanets(trade.planetCount, trade.planetX, trade.planetY, trade.planetR,
		trade.orbitRX, trade.orbitRY, trade.orbitTiltCos, trade.orbitTiltSin);
	sim.setPlanetMask(mask);
	const strength = new Float64Array(Trade.PLANETS);
	for (let p = 0; p < count; p++) {
		strength[p] = p === trade.world.capitalPlanet || p === trade.world.arfPlanet ? 1
			: trade.colonyGravityMask[p] ? PlanetGravity.emptyGravity(seed, p)
				: Game.planetGravity(seed, p);
	}
	const fill = (t, outX, outY, n) => {
		for (let i = 0; i < n; i++) {
			outX[i] = trade.planetX[i];
			outY[i] = trade.planetY[i];
		}
	};
	sim.setField(count, trade.planetR, strength, fill, fieldStatic);
	if (precalc && !periodic) {
		sim.setPrecalc(true);
		GravitySim.readyPrecalc(sim);
	}
	if (periodic && fieldStatic) sim.ensurePeriodicGrid();
	return { sim, count, strength, trade };
}

/* Angle-ordered candidate rays grouped per origin planet (matches real fans) */
function buildRays(count, totalRays) {
	const rays = [];
	const perPlanet = 32;
	let p = 0;
	while (rays.length < totalRays) {
		for (let si = 0; si < SPEED_FRACS.length && rays.length < totalRays; si++) {
			const speed = GravitySim.SPEED_MIN +
				(GravitySim.SPEED_MAX - GravitySim.SPEED_MIN) * SPEED_FRACS[si];
			for (let ai = 0; ai < perPlanet && rays.length < totalRays; ai++) {
				const angle = ((ai + 0.5) / perPlanet) * Math.PI * 2;
				rays.push({ p: p % count, angle, speed });
			}
		}
		p++;
	}
	return rays;
}

function median(arr) {
	const s = arr.slice().sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length & 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function percentile(sorted, q) {
	if (!sorted.length) return 0;
	const idx = Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)));
	return sorted[idx];
}

function warpFactor(stepsArr, width) {
	let sumMax = 0;
	let sumAll = 0;
	let count = 0;
	for (let i = 0; i < stepsArr.length; i += width) {
		const end = Math.min(stepsArr.length, i + width);
		let mx = 0;
		for (let j = i; j < end; j++) {
			const v = stepsArr[j];
			if (v > mx) mx = v;
			sumAll += v;
		}
		sumMax += mx * (end - i);
		count += end - i;
	}
	return sumAll > 0 ? sumMax / sumAll : 1;
}

function bareTrace(sim, ray, useF32, snap, periodic) {
	const n = sim.bodyCount;
	const px = sim.planetX;
	const py = sim.planetY;
	const pr = sim.planetR;
	const str = sim.strength;
	const W = sim.worldW;
	const H = sim.worldH;
	const halfW = W * 0.5;
	const halfH = H * 0.5;
	const padX = sim.padX;
	const padY = sim.padY;
	const mu = MU * sim.gravityScale * (periodic ? GravityFFT.PERIODIC_STRENGTH : 1);
	const gap = pr[ray.p] + SPAWN_GAP;
	let x = px[ray.p] + Math.cos(ray.angle) * gap;
	let y = py[ray.p] + Math.sin(ray.angle) * gap;
	let vx = Math.cos(ray.angle) * ray.speed;
	let vy = Math.sin(ray.angle) * ray.speed;
	if (periodic) {
		x -= W * Math.floor(x / W);
		y -= H * Math.floor(y / H);
	}
	let dt = DT;
	if (useF32) {
		x = fr(x); y = fr(y); vx = fr(vx); vy = fr(vy); dt = fr(dt);
	}
	const out = { ax: 0, ay: 0 };
	const outEnd = { reason: GravitySim.END_TIME, body: -1, steps: 0, x: 0, y: 0 };
	const gx = snap ? snap.gridX : 0;
	const gy = snap ? snap.gridY : 0;
	const minX = snap && snap.minX !== undefined ? snap.minX : 0;
	const minY = snap && snap.minY !== undefined ? snap.minY : 0;
	const sax = snap ? snap.ax : null;
	const say = snap ? snap.ay : null;
	const mu32 = fr(mu);
	const fftScale32 = fr(MU * sim.gravityScale);
	const soft232 = fr(SOFT2);

	for (let s = 1; s <= MAX_STEPS; s++) {
		let ax = 0;
		let ay = 0;
		if (snap) {
			if (!useF32) {
				snap.sample(x, y, sim.gravityScale, out);
				ax = out.ax;
				ay = out.ay;
			} else if (periodic) {
				const fx = fr(x / fr(snap.dx));
				const fy = fr(y / fr(snap.dy));
				const ix0 = Math.floor(fx);
				const iy0 = Math.floor(fy);
				const tx = fr(fx - ix0);
				const ty = fr(fy - iy0);
				const x0 = ix0 & (gx - 1);
				const y0 = iy0 & (gy - 1);
				const x1 = (x0 + 1) & (gx - 1);
				const y1 = (y0 + 1) & (gy - 1);
				const i00 = y0 * gx + x0;
				const i10 = y0 * gx + x1;
				const i01 = y1 * gx + x0;
				const i11 = y1 * gx + x1;
				const a00x = fr(sax[i00]), a10x = fr(sax[i10]), a01x = fr(sax[i01]), a11x = fr(sax[i11]);
				const a00y = fr(say[i00]), a10y = fr(say[i10]), a01y = fr(say[i01]), a11y = fr(say[i11]);
				const ax0 = fr(a00x + fr(tx * fr(a10x - a00x)));
				const ax1 = fr(a01x + fr(tx * fr(a11x - a01x)));
				const ay0 = fr(a00y + fr(tx * fr(a10y - a00y)));
				const ay1 = fr(a01y + fr(tx * fr(a11y - a01y)));
				ax = fr(fftScale32 * fr(ax0 + fr(ty * fr(ax1 - ax0))));
				ay = fr(fftScale32 * fr(ay0 + fr(ty * fr(ay1 - ay0))));
			} else {
				const dx0 = snap.dx;
				const dy0 = snap.dy;
				if (x >= minX - dx0 && x <= minX + snap.worldW + dx0 &&
					y >= minY - dy0 && y <= minY + snap.worldH + dy0) {
					const fx = Math.max(0, Math.min(gx - 1, fr(fr(fr(x - fr(minX)) / fr(dx0)) - 0.5)));
					const fy = Math.max(0, Math.min(gy - 1, fr(fr(fr(y - fr(minY)) / fr(dy0)) - 0.5)));
					const x0 = Math.min(gx - 2, Math.floor(fx));
					const y0 = Math.min(gy - 2, Math.floor(fy));
					const tx = fr(fx - x0);
					const ty = fr(fy - y0);
					const i00 = y0 * gx + x0;
					const i10 = i00 + 1;
					const i01 = i00 + gx;
					const i11 = i01 + 1;
					const ax0 = fr(sax[i00] + fr(tx * fr(sax[i10] - sax[i00])));
					const ax1 = fr(sax[i01] + fr(tx * fr(sax[i11] - sax[i01])));
					const ay0 = fr(say[i00] + fr(tx * fr(say[i10] - say[i00])));
					const ay1 = fr(say[i01] + fr(tx * fr(say[i11] - say[i01])));
					ax = fr(ax0 + fr(ty * fr(ax1 - ax0)));
					ay = fr(ay0 + fr(ty * fr(ay1 - ay0)));
				} else {
					for (let i = 0; i < n; i++) {
						const st = fr(str[i]);
						if (st === 0) continue;
						const dx = fr(fr(px[i]) - x);
						const dy = fr(fr(py[i]) - y);
						const r2 = fr(fr(fr(dx * dx) + fr(dy * dy)) + soft232);
						const inv = fr(1 / Math.sqrt(r2));
						const a = fr(fr(mu32 * st) * fr(fr(inv * inv) * inv));
						ax = fr(ax + fr(dx * a));
						ay = fr(ay + fr(dy * a));
					}
				}
			}
		} else if (useF32) {
			for (let i = 0; i < n; i++) {
				const st = fr(str[i]);
				if (st === 0) continue;
				let dx = fr(fr(px[i]) - x);
				let dy = fr(fr(py[i]) - y);
				if (periodic) {
					dx = fr(dx - fr(W * Math.floor(dx / W + 0.5)));
					dy = fr(dy - fr(H * Math.floor(dy / H + 0.5)));
				}
				const r2 = fr(fr(fr(dx * dx) + fr(dy * dy)) + soft232);
				const inv = fr(1 / Math.sqrt(r2));
				const a = fr(fr(mu32 * st) * fr(fr(inv * inv) * inv));
				if (!periodic || dx !== -halfW) ax = fr(ax + fr(dx * a));
				if (!periodic || dy !== -halfH) ay = fr(ay + fr(dy * a));
			}
		} else {
			for (let i = 0; i < n; i++) {
				const st = str[i];
				if (st === 0) continue;
				let dx = px[i] - x;
				let dy = py[i] - y;
				if (periodic) {
					dx = GravityFFT.minImage(dx, W);
					dy = GravityFFT.minImage(dy, H);
				}
				const inv = 1 / (dx * dx + dy * dy + SOFT2);
				const a = mu * st * inv * Math.sqrt(inv);
				if (!periodic || dx !== -halfW) ax += dx * a;
				if (!periodic || dy !== -halfH) ay += dy * a;
			}
		}
		if (useF32) {
			vx = fr(vx + fr(ax * dt));
			vy = fr(vy + fr(ay * dt));
			x = fr(x + fr(vx * dt));
			y = fr(y + fr(vy * dt));
			if (periodic) {
				x = fr(x - fr(W * Math.floor(x / W)));
				y = fr(y - fr(H * Math.floor(y / H)));
			}
		} else {
			vx += ax * dt;
			vy += ay * dt;
			x += vx * dt;
			y += vy * dt;
			if (periodic) {
				x -= W * Math.floor(x / W);
				y -= H * Math.floor(y / H);
			}
		}
		let hit = -1;
		if (!useF32) {
			hit = sim.impact(x, y);
		} else {
			for (let i = 0; i < n; i++) {
				let dx = fr(px[i]) - x;
				let dy = fr(py[i]) - y;
				if (periodic) {
					dx -= W * Math.floor(dx / W + 0.5);
					dy -= H * Math.floor(dy / H + 0.5);
				}
				const reach = fr(pr[i] + CARGO_R);
				if (dx * dx + dy * dy <= reach * reach) { hit = i; break; }
			}
		}
		if (hit >= 0) {
			outEnd.reason = GravitySim.END_IMPACT;
			outEnd.body = hit;
			outEnd.steps = s;
			outEnd.x = x;
			outEnd.y = y;
			return outEnd;
		}
		if (!periodic && (x < -padX || x > W + padX || y < -padY || y > H + padY)) {
			outEnd.reason = GravitySim.END_EXIT;
			outEnd.body = -1;
			outEnd.steps = s;
			outEnd.x = x;
			outEnd.y = y;
			return outEnd;
		}
	}
	outEnd.steps = MAX_STEPS;
	outEnd.x = x;
	outEnd.y = y;
	return outEnd;
}

function benchCase(label, seed, count, periodic, precalc, fieldStatic, nRays) {
	const { sim } = makeSim(seed, count, periodic, precalc, fieldStatic);
	const snap = periodic && fieldStatic ? sim.ensurePeriodicGrid()
		: (precalc && !periodic ? sim.precalcGrid() : null);
	const rays = buildRays(count, nRays);
	const stepsArr = new Int32Array(nRays);

	/* For fieldAt on non-static periodic sims, populate both stepX and bodyX */
	if (!fieldStatic) {
		sim.fillStep(0);
		sim.fillField(0, sim.bodyX, sim.bodyY, count);
	}
	/* Warmup */
	for (let i = 0; i < Math.min(16, nRays); i++) {
		sim.predictFast(rays[i].p, rays[i].angle, rays[i].speed, CAP_SEC);
	}

	const tFast = [];
	let totalSteps = 0;
	let impacts = 0;
	let exits = 0;
	let timeouts = 0;
	for (let r = 0; r < 3; r++) {
		totalSteps = 0; impacts = 0; exits = 0; timeouts = 0;
		const t0 = performance.now();
		for (let i = 0; i < nRays; i++) {
			const ray = rays[i];
			sim.predictFast(ray.p, ray.angle, ray.speed, CAP_SEC);
			const st = sim.predSteps;
			totalSteps += st;
			if (r === 0) stepsArr[i] = st;
			if (sim.predReason === GravitySim.END_IMPACT) impacts++;
			else if (sim.predReason === GravitySim.END_EXIT) exits++;
			else timeouts++;
		}
		tFast.push(performance.now() - t0);
	}
	const fastMs = median(tFast);

	/* predict() with path storage on subset (128 rays) */
	const pathN = Math.min(128, nRays);
	let pathSteps = 0;
	const tp0 = performance.now();
	for (let i = 0; i < pathN; i++) {
		const ray = rays[i];
		sim.predictFull(ray.p, ray.angle, ray.speed, CAP_SEC);
		pathSteps += sim.predSteps;
	}
	const pathMs = performance.now() - tp0;

	/* Pure gravity fieldAt ns/sample (warmup + 100k interior points, median of 3) */
	const fOut = { ax: 0, ay: 0 };
	const fSamples = 80000;
	let fSum = 0;
	for (let i = 0; i < 4000; i++) {
		sim.fieldAt(0.1 * sim.worldW + (i % 97) * 5, 0.1 * sim.worldH + (i % 83) * 5, fOut);
		fSum += fOut.ax;
	}
	const fTimes = [];
	for (let r = 0; r < 3; r++) {
		const tf0 = performance.now();
		for (let i = 0; i < fSamples; i++) {
			const fx = ((i * 197) % 1000) * 0.0008 * sim.worldW + 0.1 * sim.worldW;
			const fy = ((i * 353) % 1000) * 0.0008 * sim.worldH + 0.1 * sim.worldH;
			sim.fieldAt(fx, fy, fOut);
			fSum += fOut.ax;
		}
		fTimes.push(performance.now() - tf0);
	}
	const nsField = (median(fTimes) * 1e6) / fSamples + (fSum === 1e300 ? 1 : 0);

	/* Bare f64 vs f32 (subset for parity + bare gravity/impact isolation) */
	const bareN = Math.min(nRays, periodic && !fieldStatic && count >= 104 ? 96 : 256);
	let bareSteps = 0;
	let sameReason = 0;
	let sameBody = 0;
	let impactPairs = 0;
	let bothImpactSame = 0;
	let stepWithin1 = 0;
	let stepWithin20 = 0;
	const tb0 = performance.now();
	const refs = new Array(bareN);
	let bareVsSimMismatch = 0;
	for (let i = 0; i < bareN; i++) {
		const o = bareTrace(sim, rays[i], false, snap, periodic);
		refs[i] = o;
		bareSteps += o.steps;
		if (o.steps !== stepsArr[i]) bareVsSimMismatch++;
	}
	const bareMs = performance.now() - tb0;

	for (let i = 0; i < bareN; i++) {
		const o32 = bareTrace(sim, rays[i], true, snap, periodic);
		const o64 = refs[i];
		if (o32.reason === o64.reason) {
			sameReason++;
			if (o32.body === o64.body) sameBody++;
		}
		if (o64.reason === GravitySim.END_IMPACT) {
			impactPairs++;
			if (o32.reason === GravitySim.END_IMPACT && o32.body === o64.body) bothImpactSame++;
		}
		const ds = Math.abs(o32.steps - o64.steps);
		if (ds <= 1) stepWithin1++;
		if (ds <= 20) stepWithin20++;
	}

	const sorted = Array.from(stepsArr).sort((a, b) => a - b);
	const meanSteps = totalSteps / nRays;
	const nsFast = (fastMs * 1e6) / totalSteps;
	const nsPath = (pathMs * 1e6) / Math.max(1, pathSteps);
	const nsBare = (bareMs * 1e6) / Math.max(1, bareSteps);
	const msPerShot = fastMs / nRays;

	return {
		label, count, periodic, precalc: Boolean(snap), nRays,
		meanSteps, medSteps: percentile(sorted, 0.5), p95Steps: percentile(sorted, 0.95), maxSteps: sorted[sorted.length - 1],
		impPct: 100 * impacts / nRays, exitPct: 100 * exits / nRays, timePct: 100 * timeouts / nRays,
		warp32: warpFactor(stepsArr, 32), warp64: warpFactor(stepsArr, 64),
		fastMs, msPerShot, nsFast, nsPath, nsBare, nsField,
		bareN,
		f32ReasonPct: 100 * sameReason / bareN,
		f32OutcomePct: 100 * sameBody / bareN,
		f32ImpactPct: impactPairs > 0 ? 100 * bothImpactSame / impactPairs : 100,
		f32Step1Pct: 100 * stepWithin1 / bareN,
		f32Step20Pct: 100 * stepWithin20 / bareN,
		bareVsSimMismatch
	};
}

function benchRoute(label, seed, count, precalc) {
	const { sim } = makeSim(seed, count, false, precalc, true);
	const rays = buildRays(count, 24);
	let bestSteps = 0;
	let totalSteps = 0;
	const t0 = performance.now();
	for (const ray of rays) {
		sim.routeBegin(ray.p, ray.angle, ray.speed, 1800, true);
		sim.routeStep(1e9);
		totalSteps += sim.predSteps;
		if (sim.predSteps > bestSteps) bestSteps = sim.predSteps;
	}
	const ms = performance.now() - t0;
	return { label, rays: rays.length, totalSteps, bestSteps, ms, ns: (ms * 1e6) / totalSteps };
}

console.log('=== CPU Trajectory Workload Profile (Node ' + process.version + ', CAP=' + CAP_SEC + 's / ' + MAX_STEPS + ' max steps) ===\n');

const rows = [
	benchCase('classic-26  direct', 7, 26, false, false, true, 384),
	benchCase('classic-26  precalc', 7, 26, false, true, true, 384),
	benchCase('classic-48  direct', 7, 48, false, false, true, 384),
	benchCase('classic-48  precalc', 7, 48, false, true, true, 384),
	benchCase('periodic-16 FFT', 7, 16, true, true, true, 128),
	benchCase('periodic-64 direct*', 7, 64, true, false, false, 128),
	benchCase('periodic-64 FFT', 7, 64, true, true, true, 256),
	benchCase('periodic-104 direct*', 7, 104, true, false, false, 96),
	benchCase('periodic-104 FFT', 7, 104, true, true, true, 256),
	benchCase('periodic-192 direct*', 7, 192, true, false, false, 64),
	benchCase('periodic-192 FFT', 7, 192, true, true, true, 256)
];

console.log('(* periodic direct = fieldStatic=false, same minimum-image sum as moving ports, with stationary coordinates)');
console.log('');
console.log('case                  | mean/med/p95 steps   | imp/exit/to% | warp32/64 | field ns | bare ns | fast ns | full ns | ms/shot');
console.log('----------------------+----------------------+--------------+-----------+----------+---------+---------+---------+--------');
for (const r of rows) {
	console.log(
		r.label.padEnd(21) + ' | ' +
		(r.meanSteps.toFixed(0).padStart(5) + '/' + r.medSteps.toFixed(0).padStart(5) + '/' + r.p95Steps.toFixed(0).padStart(5)).padEnd(20) + ' | ' +
		(r.impPct.toFixed(0).padStart(3) + '/' + r.exitPct.toFixed(0).padStart(3) + '/' + r.timePct.toFixed(0).padStart(3)).padEnd(12) + ' | ' +
		(r.warp32.toFixed(2) + '/' + r.warp64.toFixed(2)).padEnd(9) + ' | ' +
		r.nsField.toFixed(0).padStart(8) + ' | ' +
		r.nsBare.toFixed(0).padStart(7) + ' | ' +
		r.nsFast.toFixed(0).padStart(7) + ' | ' +
		r.nsPath.toFixed(0).padStart(7) + ' | ' +
		r.msPerShot.toFixed(3).padStart(7)
	);
}

console.log('\n=== Scaled CPU time (ms) by batch size (predictFast) ===');
console.log('case                  | ' + BATCH_SIZES.map(n => String(n).padStart(7)).join(' | '));
console.log('----------------------+-' + BATCH_SIZES.map(() => '-------').join('-+-'));
for (const r of rows) {
	console.log(
		r.label.padEnd(21) + ' | ' +
		BATCH_SIZES.map(n => (r.msPerShot * n).toFixed(1).padStart(7)).join(' | ')
	);
}

console.log('\n=== Float32 (GLSL highp float) vs Float64 parity (bare Euler + gravity + impact) ===');
console.log('case                  | n   | sameReason% | sameOutcome% | sameImpactBody% | |dSteps|<=1 | |dSteps|<=20');
console.log('----------------------+-----+-------------+--------------+-----------------+-------------+-------------');
for (const r of rows) {
	console.log(
		r.label.padEnd(21) + ' | ' +
		String(r.bareN).padStart(3) + ' | ' +
		(r.f32ReasonPct.toFixed(1) + '%').padStart(11) + ' | ' +
		(r.f32OutcomePct.toFixed(1) + '%').padStart(12) + ' | ' +
		(r.f32ImpactPct.toFixed(1) + '%').padStart(15) + ' | ' +
		(r.f32Step1Pct.toFixed(1) + '%').padStart(11) + ' | ' +
		(r.f32Step20Pct.toFixed(1) + '%').padStart(11) + ' (f64!=sim:' + r.bareVsSimMismatch + ')'
	);
}

console.log('\n=== Serial 1800s route traces (24 shots, classic-26) ===');
for (const rr of [benchRoute('classic-26 direct', 7, 26, false), benchRoute('classic-26 precalc', 7, 26, true)]) {
	console.log('  ' + rr.label.padEnd(20) + ': total=' + rr.ms.toFixed(1) + 'ms | steps=' + rr.totalSteps +
		' (max=' + rr.bestSteps + ') | ' + rr.ns.toFixed(1) + ' ns/step | per-shot=' + (rr.ms / rr.rays).toFixed(2) + 'ms');
}

console.log('\n=== Hardware readback break-even note ===');
console.log('Reference NVIDIA Chrome 151 run (experiments/logs/webgl-smoke-2026-12-17-05-12-50.log):');
console.log('  classic 128² (256 KiB): syncReadback = 4.19 ms (gpuTimer = 0.03 ms)');
console.log('  classic 256² (1 MiB):   syncReadback = 2.84 ms (gpuTimer = 0.02 ms)');
console.log('  FFT 512²     (4 MiB):   syncReadback = 13.16 ms (gpuTimer = 0.86 ms)');
console.log('GPU outcome-only readback is 16 bytes/shot (RGBA32F), or 48 bytes/shot with 256-bit visit mask.');
console.log('Full polyline readback (up to ' + MAX_STEPS + ' vec2/shot = ' + (MAX_STEPS * 8 / 1024).toFixed(0) + ' KiB/shot) is prohibitive at scale.');
console.log('Even if a tiny readback + dispatch costs 1-3 ms (and GPU compute ~0 ms), a batch below that CPU');
console.log('time cannot win wall-clock latency; run `python3 experiments/run_gpu-traj-bench.py` on real GPU hardware.');
