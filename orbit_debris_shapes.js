/* Debris wear field — shapes engine (the gameplay truth). Debris is a fixed
 * pool of polar-noise blobs. A source spends a mass budget on new blobs on
 * its ring (renewable: the budget shrinks as the halo fills; the planet's
 * level scales the budget); blobs ride OrbitDebris.flowAt, widen by diffusion
 * and lose mass to OrbitDebris.clearAt. The sampled grid is a plain mass sum
 * of the blobs, so the same OrbitDebris.measure reads it as reads the WebGL
 * grid. Deterministic: a seeded stream and fixed OrbitDebris.DT steps, never
 * frames. Only the view may blend the last two states (splat's f); the
 * simulation, samples and checks always read exact states. */
(function (root) {
	'use strict';

	const isNode = typeof module !== 'undefined' && module.exports;
	const World = isNode ? require('./orbit_world.js') : root.OrbitWorld;
	const Scene = isNode ? require('./orbit_debris.js') : root.OrbitDebris;

	const MAX_BLOBS = 600;
	const ANGLES = 16;
	const TAU = Math.PI * 2;
	const SALT_SPAWN = 0xb10b;
	const SALT_RIM = 0x217;
	const SPAWN_PEAK = 0.45;	// new blob peak density × cap
	const SPAWN_TRIES = 6;	// candidate angles; the clumpiest wins
	const MIN_MASS = 2;	// a thinner blob is swept up as cleared
	const COS = new Float64Array(ANGLES), SIN = new Float64Array(ANGLES);
	for (let k = 0; k < ANGLES; k++) {
		COS[k] = Math.cos(TAU * k / ANGLES);
		SIN[k] = Math.sin(TAU * k / ANGLES);
	}

	function create(scene, gw, gh) {
		return {
			name: 'shapes', scene: scene, gw: gw, gh: gh,
			grid: new Float32Array(gw * gh),
			alive: new Uint8Array(MAX_BLOBS),
			x: new Float64Array(MAX_BLOBS), y: new Float64Array(MAX_BLOBS),
			m: new Float64Array(MAX_BLOBS), r2: new Float64Array(MAX_BLOBS),
			age: new Float64Array(MAX_BLOBS),
			/* previous step's state, for the view blend (see splat) */
			pAlive: new Uint8Array(MAX_BLOBS),
			px: new Float64Array(MAX_BLOBS), py: new Float64Array(MAX_BLOBS),
			pm: new Float64Array(MAX_BLOBS), pr2: new Float64Array(MAX_BLOBS),
			pAge: new Float64Array(MAX_BLOBS),
			view: new Float64Array(5),
			budget: new Float64Array(scene.count),
			rand: World.seedRandom((scene.p.seed ^ SALT_SPAWN) >>> 0),
			seedRim: (scene.p.seed ^ SALT_RIM) >>> 0,
			rim: new Float64Array(ANGLES), flow: new Float64Array(2), probe: new Float64Array(2),
			t: 0, steps: 0, live: 0, cursor: 0,
			produced: 0, cleared: 0, exported: 0, dropped: 0
		};
	}

	function haloMass(engine, i) {
		const s = engine.scene;
		const R2 = s.H[i] * s.H[i];
		let sum = 0;
		for (let b = 0; b < MAX_BLOBS; b++) {
			if (!engine.alive[b]) continue;
			const dx = Scene.delta(engine.x[b] - s.x[i], s.width, s.periodic);
			const dy = Scene.delta(engine.y[b] - s.y[i], s.height, s.periodic);
			if (dx * dx + dy * dy < R2) sum += engine.m[b];
		}
		return sum;
	}

	/* A full pool recycles its thinnest blob (lowest peak density, its mass
	 * booked as dropped): without it, old faint blobs that never leave a
	 * torus would hold every slot and starve the sources. */
	function freeSlot(engine) {
		for (let k = 0; k < MAX_BLOBS; k++) {
			const b = (engine.cursor + k) % MAX_BLOBS;
			if (!engine.alive[b]) { engine.cursor = b + 1; return b; }
		}
		let thin = 0;
		for (let b = 1; b < MAX_BLOBS; b++) {
			if (engine.m[b] * engine.r2[thin] < engine.m[thin] * engine.r2[b]) thin = b;
		}
		engine.dropped += engine.m[thin];
		engine.alive[thin] = 0;
		return thin;
	}

	/* Budget rate = produce · (cap · ringArea − halo mass): the blob form of
	 * the grid's produce · (cap · target − ρ) with the mean pulse ≈ 1; the
	 * pulse instead picks where on the ring the next blob appears. */
	function spawn(engine) {
		const s = engine.scene, p = s.p, rand = engine.rand;
		for (let i = 0; i < s.count; i++) {
			if (!s.source[i]) continue;
			const capMass = p.cap * s.ringArea[i] * s.level[i];
			engine.budget[i] += p.produce * Math.max(0, capMass - haloMass(engine, i)) * Scene.DT;
			const r = p.blobR * s.H[i];
			const mass = SPAWN_PEAK * p.cap * Math.PI * r * r / 3;
			while (engine.budget[i] >= mass) {
				engine.budget[i] -= mass;
				const b = freeSlot(engine);
				let bestA = 0, best = -1;
				for (let k = 0; k < SPAWN_TRIES; k++) {
					const a = TAU * rand();
					const w = Scene.pulseAt(s, i, Math.cos(a), Math.sin(a));
					if (w > best) { best = w; bestA = a; }
				}
				const d = (p.spawnU + Scene.RING_W * 1.2 * (rand() - 0.5)) * s.H[i];
				engine.alive[b] = 1;
				engine.x[b] = s.x[i] + d * Math.cos(bestA);
				engine.y[b] = s.y[i] + d * Math.sin(bestA);
				if (s.periodic) wrapBlob(engine, b);
				engine.m[b] = mass;
				engine.r2[b] = r * r;
				engine.age[b] = 0;
				engine.produced += mass;
			}
		}
	}

	/* a torus keeps every blob: it re-enters across the seam */
	function wrapBlob(engine, b) {
		const s = engine.scene;
		engine.x[b] = Scene.wrap(engine.x[b], s.width);
		engine.y[b] = Scene.wrap(engine.y[b], s.height);
	}

	function outside(engine, b) {
		const r = Math.sqrt(engine.r2[b]), x = engine.x[b], y = engine.y[b];
		const s = engine.scene;
		return x < -r || y < -r || x > s.width + r || y > s.height + r;
	}

	/* Flow averaged over the blob footprint (centre + 4 points at r/2):
	 * a centre sample keeps a ring blob fully held while its rim already sits
	 * where the grid engine's cells leak. Result in engine.flow. */
	function footprintFlow(engine, x, y, h) {
		const s = engine.scene, f = engine.flow, o = engine.probe;
		Scene.flowAt(s, x, y, f);
		let vx = f[0] * 2, vy = f[1] * 2;
		for (let k = 0; k < 4; k++) {
			Scene.flowAt(s, x + (k === 0 ? h : k === 1 ? -h : 0), y + (k === 2 ? h : k === 3 ? -h : 0), o);
			vx += o[0];
			vy += o[1];
		}
		f[0] = vx / 6;
		f[1] = vy / 6;
		return f;
	}

	/* Midpoint step through the footprint flow; kernel variance r²/8 grows by 2·D·dt. */
	function step(engine) {
		const s = Scene.prepare(engine.scene, engine.t), p = s.p, f = engine.flow, dt = Scene.DT;
		spawn(engine);
		let live = 0;
		for (let b = 0; b < MAX_BLOBS; b++) {
			if (!engine.alive[b]) continue;
			const x = engine.x[b], y = engine.y[b], h = Math.sqrt(engine.r2[b]) * 0.5;
			footprintFlow(engine, x, y, h);
			footprintFlow(engine, x + f[0] * dt * 0.5, y + f[1] * dt * 0.5, h);
			engine.x[b] = x + f[0] * dt;
			engine.y[b] = y + f[1] * dt;
			engine.r2[b] += 16 * p.spread * dt;
			engine.age[b] += dt;
			const lost = engine.m[b] * (1 - Math.exp(-Scene.clearAt(s, engine.x[b], engine.y[b]) * dt));
			engine.m[b] -= lost;
			engine.cleared += lost;
			if (s.periodic) wrapBlob(engine, b);
			else if (outside(engine, b)) { engine.exported += engine.m[b]; engine.alive[b] = 0; continue; }
			if (engine.m[b] < MIN_MASS) { engine.cleared += engine.m[b]; engine.alive[b] = 0; continue; }
			live++;
		}
		engine.live = live;
		engine.t += dt;
		engine.steps++;
	}

	/* Copy the current blob state aside: the view blends between this snapshot
	 * (state t − DT) and the state after the next step. Simulation state only,
	 * never touched by rendering. */
	function snapshot(engine) {
		engine.pAlive.set(engine.alive);
		engine.px.set(engine.x);
		engine.py.set(engine.y);
		engine.pm.set(engine.m);
		engine.pr2.set(engine.r2);
		engine.pAge.set(engine.age);
	}

	function run(engine, steps) {
		if (steps <= 0) return;
		for (let k = 1; k < steps; k++) step(engine);
		snapshot(engine);
		step(engine);
	}

	/* Polar-noise rim of blob b at age; returns the mean rim² so the
	 * splat keeps the blob's mass whatever its outline. */
	function prepareRim(engine, b, age) {
		const rim = engine.rim;
		let sum2 = 0;
		for (let k = 0; k < ANGLES; k++) {
			const n = Scene.noise3(engine.seedRim, COS[k] * 1.3 + b * 7.31, SIN[k] * 1.3, age / 80);
			rim[k] = 0.72 + 0.56 * n;
			sum2 += rim[k] * rim[k];
		}
		return sum2 / ANGLES;
	}

	/* One blob's mass contribution around (x, y) with peak 3m/(πr²·mean rim²).
	 * A torus writes the cells past a seam into their wrapped columns/rows. */
	function splatBlob(engine, grid, b, x, y, m, r2, age) {
		const gw = engine.gw, gh = engine.gh, rim = engine.rim;
		const s = engine.scene, cw = s.width / gw, ch = s.height / gh;
		const mean2 = prepareRim(engine, b, age);
		const peak = 3 * m / (Math.PI * r2 * mean2);
		const reach = Math.sqrt(r2) * 1.28, reach2 = reach * reach;
		let i0 = Math.floor((x - reach) / cw), i1 = Math.floor((x + reach) / cw);
		let j0 = Math.floor((y - reach) / ch), j1 = Math.floor((y + reach) / ch);
		if (!s.periodic) {
			i0 = Math.max(0, i0); i1 = Math.min(gw - 1, i1);
			j0 = Math.max(0, j0); j1 = Math.min(gh - 1, j1);
		}
		for (let j = j0; j <= j1; j++) {
			const dy = (j + 0.5) * ch - y;
			const row = (j < 0 ? j + gh : j >= gh ? j - gh : j) * gw;
			for (let i = i0; i <= i1; i++) {
				const dx = (i + 0.5) * cw - x;
				const d2 = dx * dx + dy * dy;
				if (d2 >= reach2) continue;
				const a = (Math.atan2(dy, dx) / TAU + 1) * ANGLES;
				const fa = Math.floor(a), k = fa % ANGLES, w = a - fa;
				const edge = rim[k] * (1 - w) + rim[(k + 1) % ANGLES] * w;
				const u2 = d2 / (r2 * edge * edge);
				if (u2 < 1) grid[row + (i < 0 ? i + gw : i >= gw ? i - gw : i)] += peak * (1 - u2) * (1 - u2);
			}
		}
	}

	/* Render state of blob b at blend f into the shared scratch (x, y, m, r2,
	 * age); null when the blob shows nothing at f. f = 1 is the exact
	 * simulation state. Blobs alive on both steps lerp, blobs born this step
	 * fade in, blobs cleared this step fade out at their previous place. */
	function renderBlob(engine, b, f) {
		const alive = engine.alive[b] === 1, was = engine.pAlive[b] === 1;
		if (!alive && !was) return null;
		const v = engine.view;
		/* a recycled slot holds a newborn: it fades in (the faint blob it
		 * replaced just goes) */
		if (alive && was && engine.age[b] > engine.pAge[b]) {
			/* a blob that crossed a torus seam lerps the short way */
			const s = engine.scene;
			v[0] = engine.px[b] + Scene.delta(engine.x[b] - engine.px[b], s.width, s.periodic) * f;
			v[1] = engine.py[b] + Scene.delta(engine.y[b] - engine.py[b], s.height, s.periodic) * f;
			v[2] = engine.pm[b] + (engine.m[b] - engine.pm[b]) * f;
			v[3] = engine.pr2[b] + (engine.r2[b] - engine.pr2[b]) * f;
			v[4] = engine.pAge[b] + (engine.age[b] - engine.pAge[b]) * f;
		} else if (alive) {
			v[0] = engine.x[b]; v[1] = engine.y[b]; v[3] = engine.r2[b]; v[4] = engine.age[b];
			v[2] = engine.m[b] * f;
		} else {
			v[0] = engine.px[b]; v[1] = engine.py[b]; v[3] = engine.pr2[b]; v[4] = engine.pAge[b];
			v[2] = engine.pm[b] * (1 - f);
		}
		return v[2] > 0.5 ? v : null;
	}

	/* Mass sum of all blobs on the cell-centred grid (density, not intensity).
	 * f in [0, 1] blends the previous step's state (f = 0) into the current
	 * one (f = 1) for the view only; metrics, samples and checks splat
	 * without f, which is always the exact simulation state. */
	function splat(engine, f) {
		const grid = engine.grid;
		grid.fill(0);
		const blend = f == null || f >= 1 ? 1 : f;
		for (let b = 0; b < MAX_BLOBS; b++) {
			const v = renderBlob(engine, b, blend);
			if (v) splatBlob(engine, grid, b, v[0], v[1], v[2], v[3], v[4]);
		}
		return grid;
	}

	/* Exact-equality fingerprint for the determinism check. */
	function checksum(engine) {
		let sum = engine.live;
		for (let b = 0; b < MAX_BLOBS; b++) {
			if (engine.alive[b]) sum += (b + 1) * (engine.x[b] * 1.37 + engine.y[b] * 0.61 + engine.m[b] * 2.11);
		}
		return sum;
	}

	/* ── 2D painter: the approved contour look (fill by levels reached, lines per level) ── */

	function createPainter(gw, gh) {
		const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
		if (canvas) { canvas.width = gw; canvas.height = gh; }
		const ctx = canvas ? canvas.getContext('2d') : null;
		return { gw: gw, gh: gh, canvas: canvas, ctx: ctx, image: ctx ? ctx.createImageData(gw, gh) : null };
	}

	function paint(painter, ctx, grid, w, h, gain) {
		const gw = painter.gw, gh = painter.gh, data = painter.image.data;
		const levels = Scene.CONTOURS, fill = Scene.FILL;
		for (let c = 0; c < gw * gh; c++) {
			const v = grid[c] * gain;
			let level = 0;
			while (level < levels.length && v >= levels[level]) level++;
			const color = fill[level], o = c * 4;
			data[o] = color[0]; data[o + 1] = color[1]; data[o + 2] = color[2]; data[o + 3] = 255;
		}
		painter.ctx.putImageData(painter.image, 0, 0);
		ctx.imageSmoothingEnabled = true;
		ctx.drawImage(painter.canvas, 0, 0, w, h);
		ctx.lineWidth = 1;
		for (let k = 0; k < levels.length; k++) {
			ctx.strokeStyle = Scene.LINES[k];
			contour(ctx, grid, gw, gh, levels[k] / gain, w / gw, h / gh);
		}
	}

	/* Marching squares between cell centres, emitted as short segments. */
	function contour(ctx, grid, gw, gh, th, sx, sy) {
		ctx.beginPath();
		for (let j = 0; j < gh - 1; j++) {
			for (let i = 0; i < gw - 1; i++) {
				const o = j * gw + i;
				const a = grid[o], b = grid[o + 1], c = grid[o + gw + 1], d = grid[o + gw];
				const code = (a >= th ? 1 : 0) | (b >= th ? 2 : 0) | (c >= th ? 4 : 0) | (d >= th ? 8 : 0);
				if (code === 0 || code === 15) continue;
				let n = 0, x0 = 0, y0 = 0;
				for (let e = 0; e < 4; e++) {
					let ex, ey;
					if (e === 0) { if ((code & 1) === ((code >> 1) & 1)) continue; ex = i + (th - a) / (b - a); ey = j; }
					else if (e === 1) { if (((code >> 1) & 1) === ((code >> 2) & 1)) continue; ex = i + 1; ey = j + (th - b) / (c - b); }
					else if (e === 2) { if (((code >> 3) & 1) === ((code >> 2) & 1)) continue; ex = i + (th - d) / (c - d); ey = j + 1; }
					else { if ((code & 1) === ((code >> 3) & 1)) continue; ex = i; ey = j + (th - a) / (d - a); }
					ex = (ex + 0.5) * sx; ey = (ey + 0.5) * sy;
					if (n & 1) { ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); }
					else { x0 = ex; y0 = ey; }
					n++;
				}
			}
		}
		ctx.stroke();
	}

	const api = { MAX_BLOBS, create, step, run, splat, checksum, createPainter, paint };
	if (isNode) module.exports = api;
	else root.OrbitDebrisShapes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
