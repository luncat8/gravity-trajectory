/*
 * Fog-texture architecture benchmark: per-frame cost of the candidates for
 * the hidden-area mask (0.8.22 §8 follow-up).
 *
 *   A  screen punch        — the shipped geometry punch (discs, destination-out)
 *   B  mask stamp          — the same discs into a persistent world mask
 *   C  mask composite      — one scaled drawImage of the world mask (destination-out)
 *   D  path stroke         — the ship's whole path stroked as a brush (geometry)
 *   E  per-pixel putImageData — the full-screen CPU "draw pixels" approach
 *   F  churn step          — the shipped CPU noise step (tile put + re-tile)
 *   G  chunk composite     — endless candidate: visible 1024² chunks drawn scaled
 *
 * Runs on @napi-rs/canvas (skia, CPU rasterizer — no GPU). Browser canvases
 * GPU-accelerate fill/stroke/drawImage, so A–D/G are an upper bound there;
 * E is CPU-bound in every engine. Run: node experiments/fog_mask_bench.js
 */
'use strict';

let createCanvas;
try {
	({ createCanvas } = require('@napi-rs/canvas'));
} catch (err) {
	console.error('fog_mask_bench needs @napi-rs/canvas (prebuilt skia rasterizer):');
	console.error('  npm install --no-save @napi-rs/canvas');
	process.exit(1);
}

const WORLD_W = 3200;
const WORLD_H = 2000;
const SCREENS = [[1920, 1080, 1], [3840, 2160, 2]];
const FRAMES = 120;

function ms(label, fn, frames = FRAMES) {
	for (let i = 0; i < 10; i++) fn(i);          // warm-up
	const t0 = process.hrtime.bigint();
	for (let i = 0; i < frames; i++) fn(i);
	const t1 = process.hrtime.bigint();
	const per = Number(t1 - t0) / 1e6 / frames;
	console.log('  ' + label.padEnd(58) + per.toFixed(3) + ' ms/frame');
	return per;
}

function discs(n, w, h) {
	const out = [];
	for (let i = 0; i < n; i++) {
		out.push({ x: (i * 97) % w, y: (i * 61) % h, r: 60 + (i % 5) * 80 });
	}
	return out;
}

function punchDiscs(ctx, list, transform) {
	ctx.save();
	if (transform) transform(ctx);
	ctx.globalCompositeOperation = 'destination-out';
	ctx.fillStyle = '#fff';
	ctx.beginPath();
	for (const d of list) {
		ctx.moveTo(d.x + d.r, d.y);
		ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
	}
	ctx.fill();
	ctx.restore();
}

function stampDiscs(ctx, list) {
	ctx.fillStyle = '#fff';
	ctx.beginPath();
	for (const d of list) {
		ctx.moveTo(d.x + d.r, d.y);
		ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
	}
	ctx.fill();
}

function pathPoints(n, w, h) {
	const pts = [];
	let x = w / 2, y = h / 2;
	for (let i = 0; i < n; i++) {
		x = (x + Math.sin(i * 0.1) * 9 + 3 + w) % w;
		y = (y + Math.cos(i * 0.13) * 7 + 3 + h) % h;
		pts.push(x, y);
	}
	return pts;
}

for (const [W, H, dpr] of SCREENS) {
	console.log('\n== screen ' + W + '×' + H + ' @dpr' + dpr + ' (canvas ' + (W * dpr) + '×' + (H * dpr) + ') ==');
	const screen = createCanvas(W * dpr, H * dpr);
	const sctx = screen.getContext('2d');
	const mask = createCanvas(WORLD_W, WORLD_H);
	const mctx = mask.getContext('2d');
	const layer = createCanvas(W * dpr, H * dpr);
	const lctx = layer.getContext('2d');

	// noise layer content (as shipped: tiled256² tile)
	const tile = createCanvas(256, 256);
	const tctx = tile.getContext('2d');
	const timg = tctx.createImageData(256, 256);
	for (let i = 0; i < timg.data.length; i += 4) {
		const v = Math.random() < 0.31 ? 40 + Math.random() * 215 : 0;
		timg.data[i] = timg.data[i + 1] = timg.data[i + 2] = v;
		timg.data[i + 3] = 255;
	}
	tctx.putImageData(timg, 0, 0);
	for (let y = 0; y < H * dpr; y += 256) {
		for (let x = 0; x < W * dpr; x += 256) lctx.drawImage(tile, x, y);
	}

	const small = discs(8, WORLD_W, WORLD_H);
	const mid = discs(17, WORLD_W, WORLD_H);
	const big = discs(44, WORLD_W, WORLD_H);

	// world→screen transform for stamps measured in world coords
	const scale = (W * dpr) / WORLD_W;
	const offX = 0, offY = 0;
	const worldToScreen = (ctx) => {
		ctx.setTransform(scale, 0, 0, scale, offX, offY);
	};

	ms('A screen punch, 8 discs (destination-out)', () => {
		sctx.setTransform(1, 0, 0, 1, 0, 0);
		sctx.clearRect(0, 0, W * dpr, H * dpr);
		sctx.drawImage(layer, 0, 0);
		punchDiscs(sctx, small, null);
	});
	ms('A screen punch, 17 discs', () => {
		sctx.setTransform(1, 0, 0, 1, 0, 0);
		sctx.clearRect(0, 0, W * dpr, H * dpr);
		sctx.drawImage(layer, 0, 0);
		punchDiscs(sctx, mid, null);
	});
	ms('A screen punch, 44 discs', () => {
		sctx.setTransform(1, 0, 0, 1, 0, 0);
		sctx.clearRect(0, 0, W * dpr, H * dpr);
		sctx.drawImage(layer, 0, 0);
		punchDiscs(sctx, big, null);
	});

	ms('B mask stamp, 44 discs into 3200×2000 (source-over)', () => {
		stampDiscs(mctx, big);
	});

	ms('C mask composite: blit noise + 1 scaled drawImage mask', () => {
		sctx.setTransform(1, 0, 0, 1, 0, 0);
		sctx.clearRect(0, 0, W * dpr, H * dpr);
		sctx.drawImage(layer, 0, 0);
		sctx.globalCompositeOperation = 'destination-out';
		sctx.drawImage(mask, offX, offY, WORLD_W * scale, WORLD_H * scale);
		sctx.globalCompositeOperation = 'source-over';
	});

	ms('C′ mask composite, source-rect = visible world region only', () => {
		sctx.setTransform(1, 0, 0, 1, 0, 0);
		sctx.clearRect(0, 0, W * dpr, H * dpr);
		sctx.drawImage(layer, 0, 0);
		sctx.globalCompositeOperation = 'destination-out';
		const sw = Math.min(WORLD_W, Math.ceil((W * dpr) / scale));
		const sh = Math.min(WORLD_H, Math.ceil((H * dpr) / scale));
		sctx.drawImage(mask, 0, 0, sw, sh, offX, offY, sw * scale, sh * scale);
		sctx.globalCompositeOperation = 'source-over';
	});

	ms('C″ mask composite, smoothing off (nearest)', () => {
		sctx.setTransform(1, 0, 0, 1, 0, 0);
		sctx.clearRect(0, 0, W * dpr, H * dpr);
		sctx.drawImage(layer, 0, 0);
		sctx.globalCompositeOperation = 'destination-out';
		sctx.imageSmoothingEnabled = false;
		sctx.drawImage(mask, offX, offY, WORLD_W * scale, WORLD_H * scale);
		sctx.imageSmoothingEnabled = true;
		sctx.globalCompositeOperation = 'source-over';
	});

	for (const L of [1000, 10000, 50000]) {
		const pts = pathPoints(L, W * dpr, H * dpr);
		ms('D path stroke, ' + L + ' points, width 520 (destination-out)', () => {
			sctx.setTransform(1, 0, 0, 1, 0, 0);
			sctx.clearRect(0, 0, W * dpr, H * dpr);
			sctx.drawImage(layer, 0, 0);
			sctx.globalCompositeOperation = 'destination-out';
			sctx.strokeStyle = '#fff';
			sctx.lineWidth = 520 * scale;
			sctx.lineJoin = 'round';
			sctx.lineCap = 'round';
			sctx.beginPath();
			sctx.moveTo(pts[0], pts[1]);
			for (let i = 2; i < pts.length; i += 2) sctx.lineTo(pts[i], pts[i + 1]);
			sctx.stroke();
			sctx.globalCompositeOperation = 'source-over';
		});
	}

	const eimg = sctx.createImageData(W * dpr, H * dpr);   // hoisted: 132 MB at 4K
	ms('E per-pixel putImageData, full screen (CPU draw pixels)', () => {
		const d = eimg.data;
		for (let i = 0; i < d.length; i += 4) {
			const v = Math.random() < 0.31 ? 40 + Math.random() * 215 : 0;
			d[i] = d[i + 1] = d[i + 2] = v;
			d[i + 3] = 255;
		}
		sctx.putImageData(eimg, 0, 0);
	}, 30);

	ms('F churn step: tile 256² put + re-tile onto layer', () => {
		const upd = Math.floor(65536 * 0.12);
		for (let k = 0; k < upd; k++) {
			const idx = (Math.random() * 65536) | 0;
			const v = Math.random() < 0.31 ? 40 + Math.random() * 215 : 0;
			timg.data[idx * 4] = timg.data[idx * 4 + 1] = timg.data[idx * 4 + 2] = v;
		}
		tctx.putImageData(timg, 0, 0);
		lctx.clearRect(0, 0, W * dpr, H * dpr);
		for (let y = 0; y < H * dpr; y += 256) {
			for (let x = 0; x < W * dpr; x += 256) lctx.drawImage(tile, x, y);
		}
	}, 30);

	// G chunk composite: 1024² chunks tiling the viewport, worst case —
	// fully cleared (opaque) chunks, the state after heavy fog clearing
	for (const K of [6, 12]) {
		const chunk = createCanvas(1024, 1024);
		const cctx = chunk.getContext('2d');
		cctx.fillStyle = '#fff';
		cctx.fillRect(0, 0, 1024, 1024);
		const cs = (W * dpr) / 1024;
		const cols = Math.ceil((W * dpr) / (1024 * cs));
		ms('G chunk composite: ' + K + ' × 1024² chunks tiling the viewport', () => {
			sctx.setTransform(1, 0, 0, 1, 0, 0);
			sctx.clearRect(0, 0, W * dpr, H * dpr);
			sctx.drawImage(layer, 0, 0);
			sctx.globalCompositeOperation = 'destination-out';
			for (let i = 0; i < K; i++) {
				sctx.drawImage(chunk, (i % cols) * 1024 * cs, Math.floor(i / cols) * 1024 * cs,
					1024 * cs, 1024 * cs);
			}
			sctx.globalCompositeOperation = 'source-over';
		});
	}
}

console.log('\n(skia CPU rasterizer: browser GPU accelerates A–D/G fills, strokes and');
console.log(' drawImage scales; E is CPU-bound everywhere. Relative scaling still holds.)');
