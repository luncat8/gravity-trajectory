'use strict';
/* Unit tests for experiments/harness/{env,webgl,harness}.js (Node, no browser). */

const assert = require('assert');
const Env = require('./harness/env.js');
const WebGLHelper = require('./harness/webgl.js');
const BrowserTest = require('./harness/harness.js');

/* 1. Compact timestamp formats */
{
	const d = new Date(2026, 11, 17, 7, 8, 9, 42);
	assert.strictEqual(Env.stamp(d), '07:08:09.042');
	assert.strictEqual(Env.fileStamp(d), '2026-12-17-07-08-09');
	assert.match(Env.stamp(), /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
	assert.match(Env.fileStamp(), /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/);
}

/* 2. Browser & platform labels (compact, never raw UA) */
{
	const chromeUa = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.6312.86 Safari/537.36';
	assert.strictEqual(Env.browser(chromeUa), 'Chrome 123');
	assert.strictEqual(Env.platform(chromeUa), 'linux x86_64');
	const edgeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/123.0.0.0 Safari/537.36 Edg/123.0.2420.65';
	assert.strictEqual(Env.browser(edgeUa), 'Edge 123');
	assert.strictEqual(Env.platform(edgeUa), 'win x86_64');
	const ffUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:141.0) Gecko/20100101 Firefox/141.0';
	assert.strictEqual(Env.browser(ffUa), 'Firefox 141');
	assert.strictEqual(Env.platform(ffUa), 'mac');
	const safUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15';
	assert.strictEqual(Env.browser(safUa), 'Safari 18');
	const hlUa = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0.0.0 Safari/537.36';
	assert.strictEqual(Env.browser(hlUa), 'Chrome 131');
	const line = Env.line({
		browser: Env.browser(chromeUa),
		platform: Env.platform(chromeUa),
		gpu: { vendor: 'NVIDIA Corporation', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 Direct3D11 vs_5_0)' }
	});
	assert(!line.includes('Mozilla'), 'line must not contain raw UA');
	assert(!line.includes('4090'), 'line must not contain exact GPU model name');
	assert(line.includes('Chrome 123') && line.includes('gpu=hardware nvidia'));
}

/* 3. GPU label classification */
{
	assert.strictEqual(Env.gpu({ vendor: 'NVIDIA', renderer: 'RTX 4090', architecture: 'Ampere' }), 'nvidia/ampere');
	assert.strictEqual(WebGLHelper.gpuClass('Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11)'), 'hardware nvidia');
	assert.strictEqual(WebGLHelper.gpuClass('Google Inc. (AMD)', 'ANGLE (AMD, AMD Radeon RX 7900 XTX Direct3D11)'), 'hardware amd');
	assert.strictEqual(WebGLHelper.gpuClass('Intel', 'Mesa Intel(R) UHD Graphics 630'), 'hardware intel');
	assert.strictEqual(WebGLHelper.gpuClass('Apple', 'Apple M3 Max'), 'hardware apple');
	assert.strictEqual(WebGLHelper.gpuClass('Google Inc. (Google)', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))'), 'software swiftshader');
	assert.strictEqual(WebGLHelper.gpuClass('Mesa', 'llvmpipe (LLVM 17.0.6, 256 bits)'), 'software llvmpipe');
	assert.strictEqual(Env.gpu(null), 'none');
}

/* 4. readPixels bottom-up flip & drainErrors */
{
	const mockGl = {
		RGBA: 0x1908,
		UNSIGNED_BYTE: 0x1401,
		NO_ERROR: 0,
		INVALID_ENUM: 0x500,
		INVALID_OPERATION: 0x502,
		readPixels(x, y, w, h, fmt, type, buf) {
			/* GL bottom row y=0 is red, top row y=1 is blue */
			buf.set([
				255, 0, 0, 255, 255, 0, 0, 255,
				0, 0, 255, 255, 0, 0, 255, 255
			]);
		},
		_errs: [0x502, 0x500, 0],
		getError() { return this._errs.length ? this._errs.shift() : 0; }
	};
	const flipped = WebGLHelper.readPixels(mockGl, 2, 2);
	assert.deepStrictEqual(Array.from(flipped.slice(0, 4)), [0, 0, 255, 255], 'top row is blue after flip');
	assert.deepStrictEqual(Array.from(flipped.slice(8, 12)), [255, 0, 0, 255], 'bottom row is red after flip');
	assert.deepStrictEqual(WebGLHelper.drainErrors(mockGl), ['INVALID_OPERATION 0x502', 'INVALID_ENUM 0x500']);
	assert.deepStrictEqual(WebGLHelper.drainErrors(mockGl), []);
}

/* 5. Pixel stats and diff */
{
	const a = new Uint8ClampedArray([10, 20, 30, 255, 0, 0, 0, 0]);
	const b = new Uint8ClampedArray([12, 20, 27, 255, 0, 0, 0, 0]);
	const st = BrowserTest.analyzePixels(a, 2, 1);
	assert.strictEqual(st.count, 2);
	assert.strictEqual(st.nonZero, 1);
	assert.strictEqual(st.opaque, 1);
	assert.strictEqual(st.transparent, 1);
	const d = BrowserTest.diffPixels(a, b, { tolerance: 2 });
	assert.strictEqual(d.maxDiff, 3);
	assert.strictEqual(d.overTol, 1);
	assert.strictEqual(d.overFrac, 0.5);
}

/* 6. runSuite PASS, FAIL, and thrown exception */
(async () => {
	const ok = await BrowserTest.runSuite({
		id: 'demo-pass',
		run(ctx) {
			ctx.assert(1 + 1 === 2, 'math');
		}
	});
	assert.strictEqual(ok.passed, true);
	assert.strictEqual(ok.failures, 0);
	assert(ok.lines.every(l => /^\d{2}:\d{2}:\d{2}\.\d{3} /.test(l)), 'every log line starts with HH:MM:SS.mmm');

	const fail = await BrowserTest.runSuite({
		id: 'demo-fail',
		run(ctx) {
			ctx.assert(false, 'nope', 'expected');
		}
	});
	assert.strictEqual(fail.passed, false);
	assert.strictEqual(fail.failures, 1);

	const boom = await BrowserTest.runSuite({
		id: 'demo-boom',
		run() { throw new Error('boom'); }
	});
	assert.strictEqual(boom.passed, false);
	assert(boom.lines.some(l => l.includes('uncaught exception')));

	console.log('BROWSER HARNESS TEST OK: timestamps, labels, gpuClass, readPixels flip, drainErrors, pixel stats/diff, runSuite');
})().catch(err => {
	console.error(err);
	process.exit(1);
});
