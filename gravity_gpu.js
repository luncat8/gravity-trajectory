/* Optional WebGL2 backend for static gravity-grid snapshots.
 * The GPU is only used for a one-shot field build; gameplay still samples the
 * immutable Float32 grid on the CPU. Missing/lost/unsupported contexts fall
 * back to the reference builder without changing the game requirement.
 *
 * Two build passes live here: the classic direct-sum fill (fillClassic) and
 * the periodic FFT solve (fillFFT) — a fragment-pass radix-2 transform that
 * reproduces gravity_fft.js's contract (unnormalized forward, single
 * normalization split across the two inverse axes, kernel DC bins removed,
 * minimum-image kernel at the same dx/dy) and reads back Ax/Ay/φ once.
 */
(function (root) {
	'use strict';

	const VERTEX = `#version 300 es
void main() {
	vec2 p = gl_VertexID == 0 ? vec2(-1.0, -1.0) :
		(gl_VertexID == 1 ? vec2(3.0, -1.0) : vec2(-1.0, 3.0));
	gl_Position = vec4(p, 0.0, 1.0);
}`;
	const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSources;
uniform int uCount;
uniform vec2 uOrigin;
uniform vec2 uCell;
uniform float uSoft2;
layout(location = 0) out vec4 outField;
void main() {
	vec2 point = uOrigin + gl_FragCoord.xy * uCell;
	vec2 a = vec2(0.0);
	for (int i = 0; i < uCount; ++i) {
		vec4 body = texelFetch(uSources, ivec2(i, 0), 0);
		vec2 d = body.xy - point;
		float inv = inversesqrt(dot(d, d) + uSoft2);
		float f = 400000.0 * body.z * inv * inv * inv;
		a += d * f;
	}
	outField = vec4(a, 0.0, 1.0);
}`;

	/* ── FFT pass shaders ── one 1-D axis per pass; .xy and .zw are two
	 * independent complex lanes, so packed grids transform together. All
	 * passes render the shared fullscreen triangle into a float target. */

	const FS_BITREV = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSrc;
uniform int uLogLen;
uniform int uAxis;
layout(location = 0) out vec4 outColor;
int revBits(int v, int bits) {
	int r = 0;
	for (int b = 0; b < 16; ++b) {
		if (b >= bits) break;
		if (((v >> b) & 1) == 1) r |= 1 << (bits - 1 - b);
	}
	return r;
}
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy);
	int i = uAxis == 0 ? p.x : p.y;
	ivec2 s = p;
	if (uAxis == 0) s.x = revBits(i, uLogLen);
	else s.y = revBits(i, uLogLen);
	outColor = texelFetch(uSrc, s, 0);
}`;

	const FS_BUTTERFLY = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSrc;
uniform int uStage;
uniform int uAxis;
uniform int uInverse;
uniform float uScale;
layout(location = 0) out vec4 outColor;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy);
	int m = 1 << uStage;
	int mh = m >> 1;
	int i = uAxis == 0 ? p.x : p.y;
	int base = (i / m) * m;
	int j = i - base;
	int a = j < mh ? i : i - mh;
	int tw = j < mh ? j : j - mh;
	int sgn = j < mh ? 1 : -1;
	ivec2 pa = p;
	ivec2 pb = p;
	if (uAxis == 0) { pa.x = a; pb.x = a + mh; }
	else { pa.y = a; pb.y = a + mh; }
	vec4 fa = texelFetch(uSrc, pa, 0);
	vec4 fb = texelFetch(uSrc, pb, 0);
	float theta = 6.28318530717958647692 * float(tw) / float(m);
	float c = cos(theta);
	float s = sin(theta);
	vec2 w = uInverse == 1 ? vec2(c, s) : vec2(c, -s);
	vec2 r0 = sgn > 0 ? fa.xy + cmul(fb.xy, w) : fa.xy - cmul(fb.xy, w);
	vec2 r1 = sgn > 0 ? fa.zw + cmul(fb.zw, w) : fa.zw - cmul(fb.zw, w);
	outColor = uScale * vec4(r0, r1);
}`;

	/* real-space minimum-image kernel, the buildKernels() layout: cells index
	 * y * gridX + x, a half-world tie zeroes that axis component while its
	 * squared distance stays in the denominator. MRT: (ax, ay) and φ. */
	const FS_KERNEL = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uWorld;
uniform vec2 uCell;
uniform ivec2 uGrid;
layout(location = 0) out vec4 outAx;
layout(location = 1) out vec4 outPhi;
void main() {
	ivec2 idx = ivec2(gl_FragCoord.xy);
	int halfX = uGrid.x >> 1;
	int halfY = uGrid.y >> 1;
	float cx = float(idx.x) * uCell.x;
	float cy = float(idx.y) * uCell.y;
	bool tieX = idx.x == halfX;
	bool tieY = idx.y == halfY;
	if (idx.x > halfX) cx -= uWorld.x;
	if (idx.y > halfY) cy -= uWorld.y;
	float inv = 1.0 / (cx * cx + cy * cy + 3600.0);
	float fall = inv * sqrt(inv);
	outAx = vec4(tieX ? 0.0 : -cx * fall, 0.0, tieY ? 0.0 : -cy * fall, 0.0);
	outPhi = vec4(-sqrt(inv), 0.0, 0.0, 0.0);
}`;

	/* spectrum × spectrum per bin; the (0,0) bin is forced to zero, which is
	 * exactly the CPU contract of removing each kernel's DC after its
	 * transform (uniform field must not accelerate, φ reads grid-mean-free). */
	const FS_MULTIPLY = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uRho;
uniform sampler2D uSpec;
uniform int uLanes;
layout(location = 0) out vec4 outColor;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy);
	if (p.x == 0 && p.y == 0) { outColor = vec4(0.0); return; }
	vec2 r = texelFetch(uRho, p, 0).xy;
	vec4 k = texelFetch(uSpec, p, 0);
	vec2 hi = uLanes == 2 ? cmul(r, k.zw) : vec2(0.0);
	outColor = vec4(cmul(r, k.xy), hi);
}`;

	const FS_PACK = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uField1;
uniform sampler2D uField2;
layout(location = 0) out vec4 outColor;
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy);
	vec4 f = texelFetch(uField1, p, 0);
	/* uField1 carries complex ax in .xy and complex ay in .zw; the real
	 * parts are the field, the (≈ zero) imaginary parts are dropped here */
	outColor = vec4(f.x, f.z, texelFetch(uField2, p, 0).x, 1.0);
}`;

	let gl = null;
	let canvas = null;
	let program = null;
	let framebuffer = null;
	let sourceTexture = null;
	let targetTexture = null;
	let sourceCapacity = 0;
	let listenersBound = false;
	let targetW = 0;
	let targetH = 0;
	let readBuffer = new Float32Array(0);
	let status = { available: false, reason: 'not probed', lost: false };

	/* Cached uniform locations — avoids string hash lookups per build. */
	let locSources = null;
	let locCount = null;
	let locOrigin = null;
	let locCell = null;
	let locSoft2 = null;

	/* Diagnostics: cumulative build count and last measured build time. */
	let buildCount = 0;
	let lastBuildMs = 0;
	let fftBuildCount = 0;
	let lastFFTBuildMs = 0;
	let transientErrors = 0;
	const TRANSIENT_ERROR_LIMIT = 3;

	/* ── FFT resources ── five programs, one draw FBO + one MRT FBO, a pool of
	 * four RGBA32F ping textures for the solve, and per-geometry kernel
	 * spectrum textures (the GPU twin of gravity_fft.js's kernelCache). */
	const FFT_SOFT = 60;
	let progBitrev = null;
	let progButterfly = null;
	let progKernel = null;
	let progMultiply = null;
	let progPack = null;
	let locBitrev = null;
	let locButterfly = null;
	let locKernel = null;
	let locMultiply = null;
	let locPack = null;
	let fboDraw = null;
	let fboKernel = null;
	let fftPing = [];
	let fftPingW = 0;
	let fftPingH = 0;
	let fftRho = new Float32Array(0);
	const kernelCache = new Map();

	function compile(type, source) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
		const error = gl.getShaderInfoLog(shader) || 'shader compile failed';
		gl.deleteShader(shader);
		throw new Error(error);
	}

	function linkProgram(fragmentSource) {
		const vs = compile(gl.VERTEX_SHADER, VERTEX);
		const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
		const linked = gl.createProgram();
		gl.attachShader(linked, vs);
		gl.attachShader(linked, fs);
		gl.linkProgram(linked);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) {
			const error = gl.getProgramInfoLog(linked) || 'program link failed';
			gl.deleteProgram(linked);
			throw new Error(error);
		}
		return linked;
	}

	function cacheUniformLocations() {
		locSources = gl.getUniformLocation(program, 'uSources');
		locCount = gl.getUniformLocation(program, 'uCount');
		locOrigin = gl.getUniformLocation(program, 'uOrigin');
		locCell = gl.getUniformLocation(program, 'uCell');
		locSoft2 = gl.getUniformLocation(program, 'uSoft2');
	}

	function disposeObjects() {
		if (!gl) return;
		if (program) gl.deleteProgram(program);
		if (framebuffer) gl.deleteFramebuffer(framebuffer);
		if (sourceTexture) gl.deleteTexture(sourceTexture);
		if (targetTexture) gl.deleteTexture(targetTexture);
		program = null;
		framebuffer = null;
		sourceTexture = null;
		targetTexture = null;
		sourceCapacity = 0;
		targetW = 0;
		targetH = 0;
		locSources = null;
		locCount = null;
		locOrigin = null;
		locCell = null;
		locSoft2 = null;
		disposeFftObjects();
	}

	function disposeFftObjects() {
		const progs = [progBitrev, progButterfly, progKernel, progMultiply, progPack];
		for (let i = 0; i < progs.length; i++) if (progs[i]) gl.deleteProgram(progs[i]);
		progBitrev = null;
		progButterfly = null;
		progKernel = null;
		progMultiply = null;
		progPack = null;
		locBitrev = null;
		locButterfly = null;
		locKernel = null;
		locMultiply = null;
		locPack = null;
		if (fboDraw) gl.deleteFramebuffer(fboDraw);
		if (fboKernel) gl.deleteFramebuffer(fboKernel);
		fboDraw = null;
		fboKernel = null;
		for (let i = 0; i < fftPing.length; i++) gl.deleteTexture(fftPing[i]);
		fftPing = [];
		fftPingW = 0;
		fftPingH = 0;
		fftRho = new Float32Array(0);
		kernelCache.forEach(entry => {
			gl.deleteTexture(entry.t1);
			gl.deleteTexture(entry.t2);
		});
		kernelCache.clear();
	}

	function lost(event) {
		if (event && event.preventDefault) event.preventDefault();
		gl = null;
		program = null;
		framebuffer = null;
		sourceTexture = null;
		targetTexture = null;
		sourceCapacity = 0;
		targetW = 0;
		targetH = 0;
		locSources = null;
		locCount = null;
		locOrigin = null;
		locCell = null;
		locSoft2 = null;
		progBitrev = null;
		progButterfly = null;
		progKernel = null;
		progMultiply = null;
		progPack = null;
		locBitrev = null;
		locButterfly = null;
		locKernel = null;
		locMultiply = null;
		locPack = null;
		fboDraw = null;
		fboKernel = null;
		fftPing = [];
		fftPingW = 0;
		fftPingH = 0;
		kernelCache.clear();
		status = { available: false, reason: 'WebGL2 context lost', lost: true };
	}

	function restored() {
		gl = null;
		program = null;
		framebuffer = null;
		sourceTexture = null;
		targetTexture = null;
		sourceCapacity = 0;
		targetW = 0;
		targetH = 0;
		locSources = null;
		locCount = null;
		locOrigin = null;
		locCell = null;
		locSoft2 = null;
		progBitrev = null;
		progButterfly = null;
		progKernel = null;
		progMultiply = null;
		progPack = null;
		locBitrev = null;
		locButterfly = null;
		locKernel = null;
		locMultiply = null;
		locPack = null;
		fboDraw = null;
		fboKernel = null;
		fftPing = [];
		fftPingW = 0;
		fftPingH = 0;
		kernelCache.clear();
		status = { available: false, reason: 'context restored; probe again', lost: false };
		probe();
	}

	function probe() {
		if (status.available && gl && gl.isContextLost && !gl.isContextLost()) return status;
		if (typeof document === 'undefined' || !document.createElement) {
			status = { available: false, reason: 'WebGL2 requires a browser canvas', lost: false };
			return status;
		}
		try {
			/* a previous attempt may have left objects behind after a
			 * permanent fill error — rebuild on a clean slate */
			if (gl) disposeObjects();
			canvas = canvas || document.createElement('canvas');
			canvas.width = 1;
			canvas.height = 1;
			if (!listenersBound) {
				canvas.addEventListener('webglcontextlost', lost, false);
				canvas.addEventListener('webglcontextrestored', restored, false);
				listenersBound = true;
			}
			gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
			if (!gl) throw new Error('WebGL2 unavailable');
			if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float unavailable');
			const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
			program = linkProgram(FRAGMENT);
			cacheUniformLocations();
			framebuffer = gl.createFramebuffer();
			sourceTexture = gl.createTexture();
			targetTexture = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
			textureParams();
			gl.bindTexture(gl.TEXTURE_2D, targetTexture);
			textureParams();
			transientErrors = 0;
			status = { available: true, reason: '', lost: false, maxTexture: maxTexture };
			return status;
		} catch (error) {
			if (gl) disposeObjects();
			gl = null;
			status = { available: false, reason: String(error && error.message || error), lost: false };
			return status;
		}
	}

	function textureParams() {
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	}

	function resizeTarget(w, h) {
		if (w > status.maxTexture || h > status.maxTexture) throw new RangeError('grid exceeds GPU texture limit');
		if (targetW === w && targetH === h) return;
		gl.bindTexture(gl.TEXTURE_2D, targetTexture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, targetTexture, 0);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			throw new Error('float render target is incomplete');
		}
		gl.viewport(0, 0, w, h);
		targetW = w;
		targetH = h;
		const needed = w * h * 4;
		if (readBuffer.length !== needed) readBuffer = new Float32Array(needed);
	}

	function resizeSources(count, packed) {
		if (count > status.maxTexture) throw new RangeError('source roster exceeds GPU texture limit');
		if (sourceCapacity === count) {
			gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
			gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, count, 1, gl.RGBA, gl.FLOAT, packed);
			return;
		}
		sourceCapacity = count;
		gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, count, 1, 0, gl.RGBA, gl.FLOAT, packed);
	}

	/* Bind the offscreen GL state we depend on: no depth test, no blending,
	 * no face culling. Keeps the engine independent of whatever the host
	 * canvas context may have set on the same driver. */
	function bindState() {
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.BLEND);
		gl.disable(gl.CULL_FACE);
		gl.disable(gl.STENCIL_TEST);
		gl.colorMask(true, true, true, true);
	}

	function fillClassic(options, ax, ay) {
		if (!probe().available) return false;
		const { gridX, gridY, worldW, worldH, minX, minY, sourceX, sourceY, sourceG, count } = options;
		if (count < 1) {
			ax.fill(0);
			ay.fill(0);
			return true;
		}
		const started = typeof performance !== 'undefined' ? performance.now() : 0;
		try {
			const packed = new Float32Array(count * 4);
			for (let i = 0; i < count; i++) {
				const k = i * 4;
				packed[k] = sourceX[i];
				packed[k + 1] = sourceY[i];
				packed[k + 2] = sourceG[i];
			}
			resizeSources(count, packed);
			resizeTarget(gridX, gridY);
			gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
			gl.viewport(0, 0, gridX, gridY);
			bindState();
			gl.useProgram(program);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
			gl.uniform1i(locSources, 0);
			gl.uniform1i(locCount, count);
			gl.uniform2f(locOrigin, minX, minY);
			gl.uniform2f(locCell, worldW / gridX, worldH / gridY);
			gl.uniform1f(locSoft2, 3600.0);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.readPixels(0, 0, gridX, gridY, gl.RGBA, gl.FLOAT, readBuffer);
			const err = gl.getError();
			if (err !== gl.NO_ERROR) {
				transientErrors++;
				if (transientErrors >= TRANSIENT_ERROR_LIMIT) {
					status = { available: false, reason: 'WebGL error during field readback (code ' + err + ')', lost: false };
				}
				return false;
			}
			transientErrors = 0;
			/* Strided copy: RGBA float pixels → separate ax/ay arrays. */
			for (let i = 0, p = 0; i < ax.length; i++, p += 4) {
				ax[i] = readBuffer[p];
				ay[i] = readBuffer[p + 1];
			}
			buildCount++;
			lastBuildMs = started ? performance.now() - started : 0;
			return true;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false };
			return false;
		}
	}

	/* ── FFT build pass ── see the file header for the contract. */

	function ensureFftPrograms() {
		if (progBitrev) return;
		progBitrev = linkProgram(FS_BITREV);
		locBitrev = {
			src: gl.getUniformLocation(progBitrev, 'uSrc'),
			logLen: gl.getUniformLocation(progBitrev, 'uLogLen'),
			axis: gl.getUniformLocation(progBitrev, 'uAxis')
		};
		progButterfly = linkProgram(FS_BUTTERFLY);
		locButterfly = {
			src: gl.getUniformLocation(progButterfly, 'uSrc'),
			stage: gl.getUniformLocation(progButterfly, 'uStage'),
			axis: gl.getUniformLocation(progButterfly, 'uAxis'),
			inverse: gl.getUniformLocation(progButterfly, 'uInverse'),
			scale: gl.getUniformLocation(progButterfly, 'uScale')
		};
		progKernel = linkProgram(FS_KERNEL);
		locKernel = {
			world: gl.getUniformLocation(progKernel, 'uWorld'),
			cell: gl.getUniformLocation(progKernel, 'uCell'),
			grid: gl.getUniformLocation(progKernel, 'uGrid')
		};
		progMultiply = linkProgram(FS_MULTIPLY);
		locMultiply = {
			rho: gl.getUniformLocation(progMultiply, 'uRho'),
			spec: gl.getUniformLocation(progMultiply, 'uSpec'),
			lanes: gl.getUniformLocation(progMultiply, 'uLanes')
		};
		progPack = linkProgram(FS_PACK);
		locPack = {
			field1: gl.getUniformLocation(progPack, 'uField1'),
			field2: gl.getUniformLocation(progPack, 'uField2')
		};
		fboDraw = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboDraw);
		gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
		fboKernel = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboKernel);
		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}

	function makeFftTexture(w, h) {
		const tex = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, tex);
		textureParams();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
		return tex;
	}

	function ensureFftPing(w, h) {
		if (fftPingW === w && fftPingH === h && fftPing.length === 4) return;
		for (let i = 0; i < fftPing.length; i++) gl.deleteTexture(fftPing[i]);
		fftPing = [];
		for (let i = 0; i < 4; i++) fftPing.push(makeFftTexture(w, h));
		fftPingW = w;
		fftPingH = h;
		const needed = w * h * 4;
		if (readBuffer.length !== needed) readBuffer = new Float32Array(needed);
	}

	function bindDrawTarget(tex) {
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboDraw);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			throw new Error('float render target is incomplete');
		}
		gl.viewport(0, 0, fftPingW, fftPingH);
	}

	function runBitrev(src, dst, logLen, axis) {
		bindDrawTarget(dst);
		gl.useProgram(progBitrev);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, src);
		gl.uniform1i(locBitrev.src, 0);
		gl.uniform1i(locBitrev.logLen, logLen);
		gl.uniform1i(locBitrev.axis, axis);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	function runButterfly(src, dst, stage, axis, inverse, scale) {
		bindDrawTarget(dst);
		gl.useProgram(progButterfly);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, src);
		gl.uniform1i(locButterfly.src, 0);
		gl.uniform1i(locButterfly.stage, stage);
		gl.uniform1i(locButterfly.axis, axis);
		gl.uniform1i(locButterfly.inverse, inverse ? 1 : 0);
		gl.uniform1f(locButterfly.scale, scale);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	/* one 1-D transform along `axis` (0 = x/rows, 1 = y/columns) of length
	 * `len`, ping-ponging only between textures[src] and textures[partner];
	 * returns the index holding the result. Inverse applies 1/len folded into
	 * the last stage, so the 2-D pass divides gridX * gridY exactly once. */
	function runAxis(textures, src, partner, len, axis, inverse) {
		const logLen = Math.round(Math.log2(len));
		let a = src;
		let b = partner;
		runBitrev(textures[a], textures[b], logLen, axis);
		let t = a;
		a = b;
		b = t;
		for (let stage = 1; stage <= logLen; stage++) {
			const scale = inverse && stage === logLen ? 1 / len : 1;
			runButterfly(textures[a], textures[b], stage, axis, inverse, scale);
			t = a;
			a = b;
			b = t;
		}
		return a;
	}

	/* both axes of one 2-D transform within the fixed pair {src, partner}. */
	function run2D(textures, src, partner, w, h, gridX, gridY, inverse) {
		const savedW = fftPingW;
		const savedH = fftPingH;
		fftPingW = w;
		fftPingH = h;
		try {
			let cur = runAxis(textures, src, partner, gridX, 0, inverse);
			const mate = cur === src ? partner : src;
			return runAxis(textures, cur, mate, gridY, 1, inverse);
		} finally {
			fftPingW = savedW;
			fftPingH = savedH;
		}
	}

	/* kernel spectra for one geometry: render the real-space kernel through
	 * MRT into two textures, forward-transform each in its own pair, cache the
	 * finals, drop the intermediate partners. */
	function ensureKernelSpectra(gridX, gridY, worldW, worldH) {
		const key = gridX + 'x' + gridY + '@' + worldW + 'x' + worldH + '/' + FFT_SOFT;
		const cached = kernelCache.get(key);
		if (cached) return cached;
		const w = gridX;
		const h = gridY;
		const t = [makeFftTexture(w, h), makeFftTexture(w, h), makeFftTexture(w, h), makeFftTexture(w, h)];
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboKernel);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t[0], 0);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t[2], 0);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			for (let i = 0; i < t.length; i++) gl.deleteTexture(t[i]);
			throw new Error('kernel render target is incomplete');
		}
		gl.viewport(0, 0, w, h);
		gl.useProgram(progKernel);
		gl.uniform2f(locKernel.world, worldW, worldH);
		gl.uniform2f(locKernel.cell, worldW / gridX, worldH / gridY);
		gl.uniform2i(locKernel.grid, gridX, gridY);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		const p1 = run2D(t, 0, 1, w, h, gridX, gridY, false);
		const p2 = run2D(t, 2, 3, w, h, gridX, gridY, false);
		const entry = { w: w, h: h, t1: t[p1], t2: t[p2] };
		gl.deleteTexture(t[p1 ^ 1]);
		gl.deleteTexture(t[p2 ^ 1]);
		kernelCache.set(key, entry);
		return entry;
	}

	function runMultiply(dst, rho, spec, lanes) {
		bindDrawTarget(dst);
		gl.useProgram(progMultiply);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, rho);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, spec);
		gl.uniform1i(locMultiply.rho, 0);
		gl.uniform1i(locMultiply.spec, 1);
		gl.uniform1i(locMultiply.lanes, lanes);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	function runPack(dst, field1, field2) {
		bindDrawTarget(dst);
		gl.useProgram(progPack);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, field1);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, field2);
		gl.uniform1i(locPack.field1, 0);
		gl.uniform1i(locPack.field2, 1);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	/* Solve the periodic field of a deposited density `rho` (length
	 * gridX * gridY, CIC mass as gravity_fft.js deposits it) on the GPU and
	 * write Ax, Ay, φ into the caller's arrays. Returns false when any step
	 * fails so the caller falls through to the CPU reference solve. */
	function fillFFT(options, ax, ay, phi) {
		if (!probe().available) return false;
		const gridX = options.gridX;
		const gridY = options.gridY;
		const worldW = options.worldW;
		const worldH = options.worldH;
		const rho = options.rho;
		const n = gridX * gridY;
		if (!(gridX >= 2 && gridY >= 2 && (gridX & (gridX - 1)) === 0 && (gridY & (gridY - 1)) === 0)) return false;
		if (gridX > status.maxTexture || gridY > status.maxTexture) return false;
		if (!rho || rho.length < n || !ax || !ay || !phi ||
			ax.length < n || ay.length < n || phi.length < n) return false;
		const started = typeof performance !== 'undefined' ? performance.now() : 0;
		try {
			ensureFftPrograms();
			ensureFftPing(gridX, gridY);
			bindState();
			gl.activeTexture(gl.TEXTURE0);
			/* upload the real density: value in .x, zero imaginary lanes. */
			const need = n << 2;
			if (fftRho.length < need) fftRho = new Float32Array(need);
			for (let i = 0; i < n; i++) fftRho[i << 2] = rho[i];
			gl.bindTexture(gl.TEXTURE_2D, fftPing[0]);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, gridX, gridY, 0, gl.RGBA, gl.FLOAT, fftRho);
			/* forward transform of ρ within pair {0, 1} */
			const r = run2D(fftPing, 0, 1, gridX, gridY, gridX, gridY, false);
			/* kernel spectra (cached per geometry), then the three products:
			 * M1 = ρ·(Kax, Kay) in pair {d1, r}, M2 = ρ·Kφ in pair {d2, d3} */
			const spec = ensureKernelSpectra(gridX, gridY, worldW, worldH);
			const d1 = (r + 1) & 3;
			const d2 = (r + 2) & 3;
			const d3 = (r + 3) & 3;
			runMultiply(fftPing[d1], fftPing[r], spec.t1, 2);
			runMultiply(fftPing[d2], fftPing[r], spec.t2, 1);
			/* inverse transforms, each pair self-contained; ρ in r is spent */
			const m1 = run2D(fftPing, d1, r, gridX, gridY, gridX, gridY, true);
			const m2 = run2D(fftPing, d2, d3, gridX, gridY, gridX, gridY, true);
			let pack = 0;
			while (pack === m1 || pack === m2) pack++;
			runPack(fftPing[pack], fftPing[m1], fftPing[m2]);
			gl.readPixels(0, 0, gridX, gridY, gl.RGBA, gl.FLOAT, readBuffer);
			const err = gl.getError();
			if (err !== gl.NO_ERROR) {
				transientErrors++;
				if (transientErrors >= TRANSIENT_ERROR_LIMIT) {
					status = { available: false, reason: 'WebGL error during FFT readback (code ' + err + ')', lost: false };
				}
				return false;
			}
			transientErrors = 0;
			/* strided deinterleave: packed (Ax, Ay, φ) → three grids */
			for (let i = 0, p = 0; i < n; i++, p += 4) {
				ax[i] = readBuffer[p];
				ay[i] = readBuffer[p + 1];
				phi[i] = readBuffer[p + 2];
			}
			fftBuildCount++;
			lastFFTBuildMs = started ? performance.now() - started : 0;
			return true;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false };
			return false;
		}
	}

	const GravityGPU = Object.freeze({
		probe,
		status: () => ({
			available: status.available,
			reason: status.reason,
			lost: status.lost,
			maxTexture: status.maxTexture || 0,
			buildCount,
			lastBuildMs,
			fftBuildCount,
			lastFFTBuildMs
		}),
		fillClassic,
		fillFFT,
		reset() {
			if (gl) disposeObjects();
			gl = null;
			buildCount = 0;
			lastBuildMs = 0;
			fftBuildCount = 0;
			lastFFTBuildMs = 0;
			transientErrors = 0;
			status = { available: false, reason: 'reset', lost: false };
		},
		get supported() { return probe().available; }
	});
	if (typeof module !== 'undefined' && module.exports) module.exports = GravityGPU;
	else root.GravityGPU = GravityGPU;
})(typeof globalThis !== 'undefined' ? globalThis : this);
