/* Optional WebGL2 backend for static gravity-grid snapshots.
 * The GPU is only used for a one-shot field build; gameplay still samples the
 * immutable Float32 grid on the CPU. Missing/lost/unsupported contexts fall
 * back to the reference builder without changing the game requirement.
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
	let transientErrors = 0;
	const TRANSIENT_ERROR_LIMIT = 3;

	function compile(type, source) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
		const error = gl.getShaderInfoLog(shader) || 'shader compile failed';
		gl.deleteShader(shader);
		throw new Error(error);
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
			const vs = compile(gl.VERTEX_SHADER, VERTEX);
			const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
			program = gl.createProgram();
			gl.attachShader(program, vs);
			gl.attachShader(program, fs);
			gl.linkProgram(program);
			gl.deleteShader(vs);
			gl.deleteShader(fs);
			if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
				throw new Error(gl.getProgramInfoLog(program) || 'program link failed');
			}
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

	/* FFT GPU build stub — to be filled in by step 4 of the GPU plan.
	 * Returns false so the caller falls through to the CPU FFT path.
	 * The signature mirrors fillClassic: options carries { gridX, gridY,
	 * worldW, worldH, density, ... } and (kAx, kAy, kPhi) are the output
	 * Float32Arrays; the pass must produce the same contract as
	 * GravityFFT's solve (unnormalized forward, single normalization on
	 * inverse, DC bins zeroed). */
	function fillFFT(_options, _kAx, _kAy, _kPhi) {
		return false;
	}

	const GravityGPU = Object.freeze({
		probe,
		status: () => ({
			available: status.available,
			reason: status.reason,
			lost: status.lost,
			maxTexture: status.maxTexture || 0,
			buildCount,
			lastBuildMs
		}),
		fillClassic,
		fillFFT,
		reset() {
			if (gl) disposeObjects();
			gl = null;
			buildCount = 0;
			lastBuildMs = 0;
			transientErrors = 0;
			status = { available: false, reason: 'reset', lost: false };
		},
		get supported() { return probe().available; }
	});
	if (typeof module !== 'undefined' && module.exports) module.exports = GravityGPU;
	else root.GravityGPU = GravityGPU;
})(typeof globalThis !== 'undefined' ? globalThis : this);
