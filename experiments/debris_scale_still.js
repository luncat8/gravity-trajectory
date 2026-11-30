/*
 * Debris vs interference scale still: boots a career page (seed from argv,
 * default 42), steps the live debris field to a game time and writes one
 * PNG with the wear view (top) and the interference preview (bottom) over
 * the same flight area, planets dotted, plus contour cover shares. Used to
 * tune the debris halo scale so the wear map reads at the same scale as the
 * natural clouds. Not a test.
 *
 * Run: node experiments/debris_scale_still.js [seed] [seconds] [out.png]
 */
'use strict';

const fs = require('fs');
const zlib = require('zlib');
const vm = require('vm');
const path = require('path');
const root = path.join(__dirname, '..');
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const GravityGame = require(path.join(root, 'gravity_game.js'));
const OrbitWeather = require(path.join(root, 'orbit_weather.js'));
const { loadPage, mapSearch } = require('./dom_stub.js');

const seed = Number(process.argv[2] || 42);
const seconds = Number(process.argv[3] || 1800);
const out = process.argv[4] || path.join(require('os').tmpdir(), 'debris_scale_still.png');

const env = loadPage({ search: mapSearch(seed), storage: {} });
env.runFrames(2, 16);
const run = expr => vm.runInContext(expr, env.context);
const market = run('game.market');
const trade = run('tradeSim');
const runStep = Math.round(seconds / GravitySim.DT);
GravityGame.advanceDebris(market, trade, runStep);
const field = market.debris;

const padX = trade.areaPadX(), padY = trade.areaPadY();
const W = Math.round(trade.areaW() / 2), H = Math.round(trade.areaH() / 2);
const cloud = OrbitWeather.createField({ seed: trade.seed, width: trade.worldW,
	height: trade.worldH, periodic: false }, OrbitWeather.INTERFERENCE);
OrbitWeather.prepareField(cloud, GravitySim.gameSeconds(runStep));

const levels = OrbitWeather.CONTOURS;
const img = Buffer.alloc(W * H * 2 * 3);
const cover = [new Float64Array(levels.length), new Float64Array(levels.length)];
function paint(panel, sample, palette) {
	for (let j = 0; j < H; j++) {
		const y = -padY + (j + 0.5) * 2;
		for (let i = 0; i < W; i++) {
			const x = -padX + (i + 0.5) * 2;
			const v = sample(x, y);
			let level = 0;
			while (level < levels.length && v >= levels[level]) cover[panel][level++]++;
			const c = palette[level];
			const o = ((panel * H + j) * W + i) * 3;
			img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2];
		}
	}
	for (let k = 0; k < levels.length; k++) cover[panel][k] /= W * H;
}
paint(0, (x, y) => field ? GravityGame.debrisViewAt(field, x, y, 1) : 0, OrbitWeather.FILL[OrbitWeather.WEAR]);
paint(1, (x, y) => OrbitWeather.sampleField(cloud, x, y), OrbitWeather.FILL[OrbitWeather.INTERFERENCE]);

/* planets: white dots, sources (level > 0) ringed yellow; flight-area frame of the planet field */
function dot(panel, x, y, r, rgb) {
	const ci = (x + padX) / 2, cj = (y + padY) / 2;
	for (let j = Math.floor(cj - r); j <= cj + r; j++) {
		for (let i = Math.floor(ci - r); i <= ci + r; i++) {
			if (i < 0 || j < 0 || i >= W || j >= H) continue;
			const d = Math.hypot(i - ci, j - cj);
			if (d > r || (rgb[3] && d < r - 1.2)) continue;
			const o = ((panel * H + j) * W + i) * 3;
			img[o] = rgb[0]; img[o + 1] = rgb[1]; img[o + 2] = rgb[2];
		}
	}
}
for (let panel = 0; panel < 2; panel++) {
	for (let p = 0; p < trade.planetCount; p++) dot(panel, trade.planetX[p], trade.planetY[p], 2, [255, 255, 255]);
	if (!field) continue;
	for (let i = 0; i < field.scene.count; i++) {
		if (field.level[i] <= 0) continue;
		const p = field.planet[i];
		dot(panel, trade.planetX[p], trade.planetY[p], 5, [255, 220, 60, 1]);
	}
}

function png(width, height, rgb) {
	const raw = Buffer.alloc((width * 3 + 1) * height);
	for (let j = 0; j < height; j++) rgb.copy(raw, j * (width * 3 + 1) + 1, j * width * 3, (j + 1) * width * 3);
	const crcTable = new Int32Array(256).map((_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c;
	});
	const crc = buf => {
		let c = -1;
		for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
		return (c ^ -1) >>> 0;
	};
	const chunk = (type, data) => {
		const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type), data]);
		const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
		return Buffer.concat([len, body, sum]);
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4);
	head[8] = 8; head[9] = 2;
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.writeFileSync(out, png(W, H * 2, img));

const fmt = a => Array.from(a, v => (v * 100).toFixed(1) + '%').join(' ');
const sources = field ? Array.from(field.level).filter(v => v > 0).length : 0;
console.log('seed ' + seed + ' t=' + seconds + ' s, sources ' + sources + '/' + (field ? field.scene.count : 0) +
	', blobs ' + (field ? field.engine.live : 0));
console.log('wear cover   ' + fmt(cover[0]));
console.log('interf cover ' + fmt(cover[1]));
console.log('wrote ' + out);
