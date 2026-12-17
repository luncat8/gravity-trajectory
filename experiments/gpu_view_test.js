'use strict';
/* Unit tests for 0.8.11 step-4 review fixes and step-5 GPU view/weather passes
 * using recording mock WebGL2, WebGL1 and Canvas2D contexts (no real GPU).
 */

const assert = require('assert');
const GravityGPU = require('../gravity_gpu.js');
const GravityGrid = require('../gravity_grid.js');
const GravityFFT = require('../gravity_fft.js');
const GravitySim = require('../gravity_sim.js');
const GravityField = require('../gravity_field.js');

function makeMockWebGL2() {
	const log = {
		contextOpts: null,
		texImage2D: 0,
		texSubImage2D: 0,
		checkFbo: 0,
		drawArrays: 0,
		readPixels: 0,
		maxReadNeeded: 0,
		readBufferTooSmall: false,
		detachedAttachments: 0,
		textureUnitsBound: [null, null, null, null],
		activeUnit: 0,
		fboAttachments: new Map(),
		boundFbo: null,
		shaderSources: [],
		nextId: 1,
		errors: [],
		failNextRead: false
	};
	const gl = {
		VERTEX_SHADER: 0x8b31,
		FRAGMENT_SHADER: 0x8b30,
		COMPILE_STATUS: 0x8b81,
		LINK_STATUS: 0x8b82,
		TEXTURE_2D: 0x0de1,
		TEXTURE0: 0x84c0,
		TEXTURE1: 0x84c1,
		TEXTURE2: 0x84c2,
		TEXTURE_MIN_FILTER: 0x2801,
		TEXTURE_MAG_FILTER: 0x2800,
		TEXTURE_WRAP_S: 0x2802,
		TEXTURE_WRAP_T: 0x2803,
		NEAREST: 0x2600,
		CLAMP_TO_EDGE: 0x812f,
		RGBA32F: 0x8814,
		R32F: 0x822e,
		RGBA: 0x1908,
		RED: 0x1903,
		FLOAT: 0x1406,
		FRAMEBUFFER: 0x8d40,
		COLOR_ATTACHMENT0: 0x8ce0,
		COLOR_ATTACHMENT1: 0x8ce1,
		FRAMEBUFFER_COMPLETE: 0x8cd5,
		DEPTH_TEST: 0x0b71,
		BLEND: 0x0be2,
		CULL_FACE: 0x0b44,
		STENCIL_TEST: 0x0b90,
		TRIANGLES: 0x0004,
		MAX_TEXTURE_SIZE: 0x0d33,
		NO_ERROR: 0,
		INVALID_ENUM: 0x500,
		INVALID_VALUE: 0x501,
		INVALID_OPERATION: 0x502,
		INVALID_FRAMEBUFFER_OPERATION: 0x506,
		OUT_OF_MEMORY: 0x505,
		QUERY_RESULT_AVAILABLE: 0x8867,
		QUERY_RESULT: 0x8866,
		isContextLost: () => false,
		getExtension(name) {
			if (name === 'EXT_color_buffer_float') return {};
			return null;
		},
		getParameter(p) {
			if (p === gl.MAX_TEXTURE_SIZE) return 4096;
			return 0;
		},
		createShader: () => ({ id: log.nextId++ }),
		shaderSource(s, src) { log.shaderSources.push(src); },
		compileShader() {},
		getShaderParameter: () => true,
		getShaderInfoLog: () => '',
		deleteShader() {},
		createProgram: () => ({ id: log.nextId++ }),
		attachShader() {},
		linkProgram() {},
		getProgramParameter: () => true,
		getProgramInfoLog: () => '',
		deleteProgram() {},
		getUniformLocation: (p, name) => ({ p: p.id, name }),
		useProgram() {},
		createFramebuffer: () => ({ id: log.nextId++ }),
		deleteFramebuffer(f) { log.fboAttachments.delete(f); },
		bindFramebuffer(t, f) { log.boundFbo = f; },
		drawBuffers() {},
		framebufferTexture2D(t, att, tt, tex) {
			if (!log.boundFbo) return;
			let map = log.fboAttachments.get(log.boundFbo);
			if (!map) { map = new Map(); log.fboAttachments.set(log.boundFbo, map); }
			if (tex === null) {
				if (map.get(att) != null) log.detachedAttachments++;
				map.delete(att);
			} else {
				map.set(att, tex);
			}
		},
		checkFramebufferStatus() {
			log.checkFbo++;
			return gl.FRAMEBUFFER_COMPLETE;
		},
		createTexture: () => ({ id: log.nextId++ }),
		deleteTexture() {},
		activeTexture(u) { log.activeUnit = u - gl.TEXTURE0; },
		bindTexture(t, tex) { log.textureUnitsBound[log.activeUnit] = tex; },
		texParameteri() {},
		texImage2D() { log.texImage2D++; },
		texSubImage2D() { log.texSubImage2D++; },
		viewport() {},
		disable() {},
		colorMask() {},
		uniform1i() {},
		uniform1f() {},
		uniform2f() {},
		uniform2i() {},
		uniform4f() {},
		uniform4fv() {},
		uniform3fv() {},
		drawArrays() { log.drawArrays++; },
		readPixels(x, y, w, h, fmt, type, buf) {
			log.readPixels++;
			const needed = w * h * 4;
			if (needed > log.maxReadNeeded) log.maxReadNeeded = needed;
			if (!buf || buf.length < needed) {
				log.readBufferTooSmall = true;
				log.errors.push(gl.INVALID_OPERATION);
				return;
			}
			for (let i = 0; i < needed; i += 4) {
				buf[i] = 1.25;
				buf[i + 1] = -0.5;
				buf[i + 2] = 0.75;
				buf[i + 3] = 1;
			}
			if (log.failNextRead) {
				log.failNextRead = false;
				log.errors.push(gl.INVALID_OPERATION);
			}
		},
		getError() {
			return log.errors.length ? log.errors.shift() : gl.NO_ERROR;
		}
	};
	return { gl, log };
}

function makeMockWebGL1Canvas() {
	const log = {
		requestedTypes: [],
		texImage2D: 0,
		texSubImage2D: 0,
		premulSetTrue: 0,
		premulSetFalse: 0,
		premulCurrent: false,
		lastSource: null,
		drawArrays: 0
	};
	const gl = {
		VERTEX_SHADER: 0x8b31,
		FRAGMENT_SHADER: 0x8b30,
		COMPILE_STATUS: 0x8b81,
		LINK_STATUS: 0x8b82,
		ARRAY_BUFFER: 0x8892,
		STATIC_DRAW: 0x88e4,
		FLOAT: 0x1406,
		TRIANGLES: 0x0004,
		TEXTURE_2D: 0x0de1,
		TEXTURE0: 0x84c0,
		TEXTURE_MIN_FILTER: 0x2801,
		TEXTURE_MAG_FILTER: 0x2800,
		TEXTURE_WRAP_S: 0x2802,
		TEXTURE_WRAP_T: 0x2803,
		LINEAR: 0x2601,
		REPEAT: 0x2901,
		CLAMP_TO_EDGE: 0x812f,
		RGBA: 0x1908,
		UNSIGNED_BYTE: 0x1401,
		UNPACK_ALIGNMENT: 0x0cf5,
		UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
		createShader: () => ({}),
		shaderSource() {},
		compileShader() {},
		getShaderParameter: () => true,
		deleteShader() {},
		createProgram: () => ({}),
		attachShader() {},
		linkProgram() {},
		getProgramParameter: () => true,
		deleteProgram() {},
		createBuffer: () => ({}),
		bindBuffer() {},
		bufferData() {},
		getAttribLocation: () => 0,
		getUniformLocation: (p, n) => ({ n }),
		enableVertexAttribArray() {},
		vertexAttribPointer() {},
		useProgram() {},
		createTexture: () => ({}),
		activeTexture() {},
		bindTexture() {},
		texParameteri() {},
		pixelStorei(p, v) {
			if (p === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) {
				log.premulCurrent = Boolean(v);
				if (v) log.premulSetTrue++;
				else log.premulSetFalse++;
			}
		},
		texImage2D() {
			log.texImage2D++;
			log.lastSource = arguments[arguments.length - 1];
		},
		texSubImage2D() {
			log.texSubImage2D++;
			log.lastSource = arguments[arguments.length - 1];
		},
		viewport() {},
		uniform1i() {},
		uniform1f() {},
		uniform2f() {},
		uniform3fv() {},
		drawArrays() { log.drawArrays++; }
	};
	const canvas = {
		width: 1,
		height: 1,
		addEventListener() {},
		getContext(type) {
			log.requestedTypes.push(type);
			return type === 'webgl' ? gl : null;
		}
	};
	return { canvas, gl, log };
}

const origDoc = globalThis.document;
const mock2 = makeMockWebGL2();
let offscreenCanvas = null;
globalThis.document = {
	createElement(tag) {
		assert.strictEqual(tag, 'canvas');
		const c = {
			width: 0,
			height: 0,
			tagName: 'CANVAS',
			addEventListener() {},
			getContext(type, opts) {
				if (type === 'webgl2') {
					mock2.log.contextOpts = opts;
					offscreenCanvas = c;
					return mock2.gl;
				}
				return null;
			}
		};
		return c;
	}
};

try {
	GravityGPU.reset();
	const caps = GravityGPU.probe();
	assert.strictEqual(caps.available, true);
	assert.strictEqual(mock2.log.contextOpts.alpha, true, 'offscreen WebGL2 uses alpha: true');
	assert.strictEqual(mock2.log.contextOpts.premultipliedAlpha, true, 'offscreen WebGL2 uses premultipliedAlpha: true');

	/* 1. Step-4 fix: alternating large FFT -> small classic -> large FFT must not shrink readBuffer */
	{
		const nBig = 64 * 64;
		const rho = new Float32Array(nBig);
		const ax = new Float32Array(nBig);
		const ay = new Float32Array(nBig);
		const phi = new Float32Array(nBig);
		assert.strictEqual(GravityGPU.fillFFT({ gridX: 64, gridY: 64, worldW: 600, worldH: 600, rho }, ax, ay, phi), true);
		const stCold = GravityGPU.status();
		assert.strictEqual(stCold.lastFFTKernelHit, false, 'first FFT misses kernel cache');
		assert(mock2.log.detachedAttachments >= 2, 'fboKernel attachments detached before cleanup');
		assert.strictEqual(mock2.log.textureUnitsBound[1], null, 'TEXTURE1 unbound after fillFFT');

		const fboChecksAfterCold = mock2.log.checkFbo;
		const texAllocAfterCold = mock2.log.texImage2D;
		assert.strictEqual(GravityGPU.fillFFT({ gridX: 64, gridY: 64, worldW: 600, worldH: 600, rho }, ax, ay, phi), true);
		assert.strictEqual(GravityGPU.status().lastFFTKernelHit, true, 'second FFT hits kernel cache');
		assert.strictEqual(mock2.log.checkFbo, fboChecksAfterCold, 'warm FFT does not call checkFramebufferStatus');
		assert.strictEqual(mock2.log.texImage2D, texAllocAfterCold, 'warm FFT uses texSubImage2D without reallocating');

		const axSmall = new Float32Array(16 * 16);
		const aySmall = new Float32Array(16 * 16);
		assert.strictEqual(GravityGPU.fillClassic({
			gridX: 16, gridY: 16, worldW: 400, worldH: 400, minX: 0, minY: 0,
			sourceX: new Float64Array([100]), sourceY: new Float64Array([100]), sourceG: new Float64Array([1]), count: 1
		}, axSmall, aySmall), true);

		assert.strictEqual(GravityGPU.fillFFT({ gridX: 64, gridY: 64, worldW: 600, worldH: 600, rho }, ax, ay, phi), true);
		assert.strictEqual(mock2.log.readBufferTooSmall, false, 'readBuffer stayed large enough after smaller classic build');
	}

	/* 2. Step-4 fix: drainErrors drains multiple queued errors */
	{
		mock2.log.errors.push(0x500, 0x502);
		const drained = GravityGPU.drainErrors();
		assert.strictEqual(drained.length, 2);
		assert.strictEqual(GravityGPU.drainErrors().length, 0);
	}

	/* 3. Step-5: GravityGPU.renderFieldView upload discipline + GravityField WebGL2 -> WebGL1 crossing */
	{
		const vis = makeMockWebGL1Canvas();
		const field = GravityField.create(vis.canvas);
		assert.strictEqual(field.backend(), 'webgl');
		assert(!vis.log.requestedTypes.includes('webgl2'), 'visible canvas must never request webgl2');

		const sim = new GravitySim(1600, 1000);
		sim.setPeriodic(true);
		sim.setPrecalc(false, null, 'cpu');
		const bx = new Float64Array([200, 800, 1200]);
		const by = new Float64Array([300, 500, 700]);
		const br = new Float64Array([16, 16, 16]);
		const bs = new Float64Array([1, -0.5, 2]);
		sim.setField(3, br, bs, (t, x, y, c) => { for (let i = 0; i < c; i++) { x[i] = bx[i]; y[i] = by[i]; } }, true);

		const view = { scale: 0.2, offX: 0, offY: 0, dpr: 1, cameraMode: 'fft' };

		/* With GPU off, GravityGPU.renderFieldView is never invoked */
		field.setMode('field');
		field.render(sim, view, 320, 200, false);
		assert.strictEqual(GravityGPU.status().viewDraws, 0, 'GPU off does not invoke renderFieldView');
		assert.strictEqual(field.gpuViewActive(), false);

		/* Turn GPU on */
		field.setGpuEngine(true);
		const st0 = GravityGPU.status();
		field.render(sim, view, 320, 200, false);
		const st1 = GravityGPU.status();
		assert.strictEqual(field.gpuViewActive(), true);
		assert.strictEqual(st1.viewDraws, st0.viewDraws + 1);
		assert.strictEqual(st1.viewSnapUploads, st0.viewSnapUploads + 1, 'snapshot uploaded once');
		assert.strictEqual(st1.viewBodyUploads, st0.viewBodyUploads, 'periodic field skips body upload');
		assert.strictEqual(vis.log.lastSource, offscreenCanvas, 'WebGL1 uploaded offscreen WebGL2 canvas');
		assert(vis.log.premulSetTrue >= 1 && vis.log.premulCurrent === false, 'UNPACK_PREMULTIPLY_ALPHA_WEBGL enabled for canvas upload and restored');
		assert.strictEqual(mock2.log.textureUnitsBound[1], null);
		assert.strictEqual(mock2.log.textureUnitsBound[2], null);

		/* Pan, zoom, switch to potential: zero extra snapshot uploads */
		field.render(sim, { scale: 0.25, offX: 40, offY: -20, dpr: 1, cameraMode: 'fft' }, 320, 200, false);
		field.setMode('potential');
		field.render(sim, { scale: 0.3, offX: 80, offY: 10, dpr: 1, cameraMode: 'fft' }, 320, 200, false);
		const st2 = GravityGPU.status();
		assert.strictEqual(st2.viewSnapUploads, st1.viewSnapUploads, 'zero snapshot uploads on pan/zoom/mode switch');
		assert.strictEqual(st2.viewBodyUploads, st1.viewBodyUploads, 'zero body uploads on periodic potential');
		assert.strictEqual(st2.viewDraws, st1.viewDraws + 2);
		assert(vis.log.texSubImage2D >= 2, 'same-size canvas transfers use texSubImage2D');

		/* Switch to magnitude: builds zone texture once, uploads bodies once, then reuses on pan */
		field.setMode('magnitude');
		field.render(sim, view, 320, 200, false);
		const st3 = GravityGPU.status();
		assert.strictEqual(st3.viewZoneBuilds, st2.viewZoneBuilds + 1);
		assert.strictEqual(st3.viewBodyUploads, st2.viewBodyUploads + 1);
		field.render(sim, { scale: 0.2, offX: 12, offY: 0, dpr: 1, cameraMode: 'fft' }, 320, 200, false);
		const st4 = GravityGPU.status();
		assert.strictEqual(st4.viewZoneBuilds, st3.viewZoneBuilds, 'zone texture reused on pan');
		assert.strictEqual(st4.viewBodyUploads, st3.viewBodyUploads, 'body texture reused on pan');
		assert.strictEqual(st4.viewSnapUploads, st1.viewSnapUploads, 'snapshot still uploaded once');

		/* Turn GPU off: returns to WebGL1 path and does not call renderFieldView */
		field.setGpuEngine(false);
		field.setMode('field');
		field.render(sim, view, 320, 200, false);
		assert.strictEqual(field.gpuViewActive(), false);
		assert.strictEqual(GravityGPU.status().viewDraws, st4.viewDraws);
		assert(!vis.log.requestedTypes.includes('webgl2'), 'visible canvas still never requested webgl2');
	}

	/* 4. Step-5: 2D canvas fallback boundary crossing + failure fallback */
	{
		let drawImageCalls = 0;
		let putImageDataCalls = 0;
		const c2d = {
			width: 1,
			height: 1,
			addEventListener() {},
			getContext(type) {
				if (type !== '2d') return null;
				return {
					clearRect() {},
					drawImage() { drawImageCalls++; },
					createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
					putImageData() { putImageDataCalls++; }
				};
			}
		};
		const field2 = GravityField.create(c2d);
		assert.strictEqual(field2.backend(), '2d');
		const csim = new GravitySim(1600, 1000);
		csim.setField(1, new Float64Array([16]), new Float64Array([1]), (t, x, y) => { x[0] = 800; y[0] = 500; }, true);
		field2.setGpuEngine(true);
		field2.render(csim, { scale: 0.2, offX: 0, offY: 0, dpr: 1 }, 320, 200, false);
		assert.strictEqual(field2.gpuViewActive(), true);
		assert.strictEqual(drawImageCalls, 1);
		assert.strictEqual(c2d.width, 320, '2D fallback with GPU view renders at full resolution');

		/* Simulate GravityGPU.renderFieldView failure -> falls back to 1/4 CPU 2D */
		const origRender = GravityGPU.renderFieldView;
		const origGlobal = globalThis.GravityGPU;
		globalThis.GravityGPU = Object.assign({}, GravityGPU, {
			probe: () => ({ available: true, reason: '', lost: false, maxTexture: 4096 }),
			renderFieldView: () => null
		});
		try {
			field2.invalidate();
			field2.render(csim, { scale: 0.2, offX: 0, offY: 0, dpr: 1 }, 320, 200, false);
			assert.strictEqual(field2.gpuViewActive(), false, 'falls back cleanly when renderFieldView returns null');
			assert.strictEqual(putImageDataCalls, 1, 'CPU 2D raster ran after GPU view failure');
			assert.strictEqual(c2d.width, 80, 'CPU fallback stays at 1/4 resolution');
		} finally {
			globalThis.GravityGPU = origGlobal;
			void origRender;
		}
	}

	/* 5. Step-5: weather overlay upload discipline + retainedBytes + reset */
	{
		const vals = new Float32Array(9 * 9);
		const fills = new Float32Array(20);
		const lines = new Float32Array(12);
		const u0 = GravityGPU.status().weatherUploads;
		const res1 = GravityGPU.renderWeather({
			values: vals, cols: 8, rows: 8, width: 128, height: 128,
			contours: [0.16, 0.30, 0.47, 0.66], fills, lines, lineWidth: 1.2, key: 'k:1'
		});
		assert.strictEqual(res1, offscreenCanvas);
		const u1 = GravityGPU.status().weatherUploads;
		assert.strictEqual(u1, u0 + 1);
		GravityGPU.renderWeather({
			values: vals, cols: 8, rows: 8, width: 128, height: 128,
			contours: [0.16, 0.30, 0.47, 0.66], fills, lines, lineWidth: 1.2, key: 'k:1'
		});
		assert.strictEqual(GravityGPU.status().weatherUploads, u1, 'same weather key skips upload');
		GravityGPU.renderWeather({
			values: vals, cols: 8, rows: 8, width: 128, height: 128,
			contours: [0.16, 0.30, 0.47, 0.66], fills, lines, lineWidth: 1.2, key: 'k:2'
		});
		assert.strictEqual(GravityGPU.status().weatherUploads, u1 + 1, 'new weather key uploads once');
		assert(GravityGPU.status().retainedBytes > 0, 'retainedBytes tracks allocated GPU memory');
		GravityGPU.reset();
		assert.strictEqual(GravityGPU.status().retainedBytes, 0, 'reset releases retainedBytes');
	}

	/* 6. Step-4 fix: GravityGrid sliced CPU build accumulates buildMs across slices */
	{
		const job = GravityGrid.createJob({
			gridX: 64, gridY: 64, worldW: 256, worldH: 256, minX: 0, minY: 0,
			xs: new Float64Array([128]), ys: new Float64Array([128]), strengths: new Float64Array([1]),
			count: 1, builder: 'cpu'
		});
		let snap = null;
		let slices = 0;
		const t0 = performance.now();
		while (!snap) {
			snap = job.step(512, 1000);
			slices++;
		}
		const wall = performance.now() - t0;
		assert.strictEqual(slices, 8, 'sliced CPU build ran in 8 steps: ' + slices);
		assert(snap.buildMs > 0 && snap.buildMs <= wall + 50, 'accumulated buildMs is plausible');
	}

	/* Silence unused import lint while confirming GravityFFT loads cleanly */
	assert(typeof GravityFFT.solve === 'function');
	console.log('GPU VIEW TEST OK: step-4 readBuffer/FBO/detach/unbind/drain/buildMs fixes + step-5 upload discipline, WebGL2->WebGL1/2D crossing, fallback, weather, retainedBytes');
} finally {
	GravityGPU.reset();
	globalThis.document = origDoc;
}
