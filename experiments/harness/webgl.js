/* Minimal WebGL helpers for real-browser GPU smoke tests.
 * Adapted from luncat8/gpu-browser-tests.html.
 *
 * Raw WEBGL_debug_renderer_info strings are classified immediately into a
 * compact label (e.g. "hardware nvidia", "software swiftshader") and never
 * returned or logged.
 */
(function (root) {
	'use strict';

	const EnvRef = typeof module !== 'undefined' && module.exports
		? require('./env.js')
		: root.Env;

	function gpuClass(vendor, renderer) {
		if (EnvRef && typeof EnvRef.gpu === 'function') {
			return EnvRef.gpu({ vendor, renderer });
		}
		return vendor || renderer ? 'hardware unknown' : 'none';
	}

	function detectGpu(gl) {
		if (!gl) return 'none';
		let vendor = '';
		let renderer = '';
		try {
			const dbg = gl.getExtension && gl.getExtension('WEBGL_debug_renderer_info');
			if (dbg) {
				vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
				renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
			}
			if (!vendor) vendor = String(gl.getParameter(gl.VENDOR) || '');
			if (!renderer) renderer = String(gl.getParameter(gl.RENDERER) || '');
		} catch (err) {
			return 'hardware unknown';
		}
		return gpuClass(vendor, renderer);
	}

	function initContext(canvas, opts) {
		const o = opts || {};
		const attrs = Object.assign({
			alpha: true,
			antialias: false,
			depth: false,
			stencil: false,
			preserveDrawingBuffer: true
		}, o.attributes || {});
		let gl = null;
		let version = 0;
		if (!o.webgl1Only) {
			gl = canvas.getContext('webgl2', attrs);
			if (gl) version = 2;
		}
		if (!gl && !o.webgl2Only) {
			gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
			if (gl) version = 1;
		}
		if (!gl) {
			return { gl: null, version: 0, gpu: 'none', maxTexture: 0, colorBufferFloat: false, timerQuery: false };
		}
		const colorBufferFloat = version === 2 && Boolean(gl.getExtension('EXT_color_buffer_float'));
		const timerQuery = Boolean(version === 2
			? gl.getExtension('EXT_disjoint_timer_query_webgl2')
			: gl.getExtension('EXT_disjoint_timer_query'));
		return {
			gl,
			version,
			gpu: detectGpu(gl),
			maxTexture: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0),
			colorBufferFloat,
			timerQuery
		};
	}

	function readPixels(gl, width, height, opts) {
		const o = opts || {};
		const w = width | 0;
		const h = height | 0;
		const raw = new Uint8Array(w * h * 4);
		gl.readPixels(o.x || 0, o.y || 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
		if (o.flipY === false) return new Uint8ClampedArray(raw.buffer);
		const out = new Uint8ClampedArray(w * h * 4);
		const stride = w * 4;
		for (let y = 0; y < h; y++) {
			const src = (h - 1 - y) * stride;
			out.set(raw.subarray(src, src + stride), y * stride);
		}
		return out;
	}

	function drainErrors(gl, limit) {
		if (!gl || typeof gl.getError !== 'function') return [];
		const max = limit || 32;
		const names = {};
		names[gl.INVALID_ENUM] = 'INVALID_ENUM';
		names[gl.INVALID_VALUE] = 'INVALID_VALUE';
		names[gl.INVALID_OPERATION] = 'INVALID_OPERATION';
		names[gl.INVALID_FRAMEBUFFER_OPERATION] = 'INVALID_FRAMEBUFFER_OPERATION';
		names[gl.OUT_OF_MEMORY] = 'OUT_OF_MEMORY';
		if (gl.CONTEXT_LOST_WEBGL !== undefined) names[gl.CONTEXT_LOST_WEBGL] = 'CONTEXT_LOST_WEBGL';
		const errors = [];
		for (let i = 0; i < max; i++) {
			const code = gl.getError();
			if (code === gl.NO_ERROR) return errors;
			errors.push((names[code] || 'GL_ERROR') + ' 0x' + Number(code).toString(16));
		}
		errors.push('error queue did not drain within ' + max + ' reads');
		return errors;
	}

	function createGpuTimer(gl) {
		if (!gl) return { available: false, measure: async fn => { await fn(); return { available: false, disjoint: false, ms: NaN }; } };
		const isGl2 = typeof gl.createQuery === 'function';
		const ext2 = isGl2 ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
		const ext1 = !ext2 ? gl.getExtension('EXT_disjoint_timer_query') : null;
		if (!ext2 && !ext1) {
			return { available: false, measure: async fn => { await fn(); return { available: false, disjoint: false, ms: NaN }; } };
		}
		return {
			available: true,
			async measure(fn, timeoutMs) {
				const limit = timeoutMs === undefined ? 2000 : timeoutMs;
				const query = ext2 ? gl.createQuery() : ext1.createQueryEXT();
				if (!query) {
					await fn();
					return { available: false, disjoint: false, ms: NaN };
				}
				if (ext2) gl.beginQuery(ext2.TIME_ELAPSED_EXT, query);
				else ext1.beginQueryEXT(ext1.TIME_ELAPSED_EXT, query);
				try {
					await fn();
				} finally {
					if (ext2) gl.endQuery(ext2.TIME_ELAPSED_EXT);
					else ext1.endQueryEXT(ext1.TIME_ELAPSED_EXT);
				}
				const started = performance.now();
				return new Promise(resolve => {
					function poll() {
						const ready = ext2
							? gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)
							: ext1.getQueryObjectEXT(query, ext1.QUERY_RESULT_AVAILABLE_EXT);
						if (ready) {
							const disjoint = Boolean(gl.getParameter((ext2 || ext1).GPU_DISJOINT_EXT));
							const ns = disjoint ? NaN : Number(ext2
								? gl.getQueryParameter(query, gl.QUERY_RESULT)
								: ext1.getQueryObjectEXT(query, ext1.QUERY_RESULT_EXT));
							if (ext2) gl.deleteQuery(query);
							else ext1.deleteQueryEXT(query);
							resolve({ available: !disjoint, disjoint, ms: ns / 1000000 });
							return;
						}
						if (performance.now() - started >= limit) {
							if (ext2) gl.deleteQuery(query);
							else ext1.deleteQueryEXT(query);
							resolve({ available: false, disjoint: false, timeout: true, ms: NaN });
							return;
						}
						setTimeout(poll, 8);
					}
					poll();
				});
			}
		};
	}

	const WebGLHelper = Object.freeze({ gpuClass, detectGpu, initContext, readPixels, drainErrors, createGpuTimer });
	if (typeof module !== 'undefined' && module.exports) module.exports = WebGLHelper;
	else root.WebGLHelper = WebGLHelper;
})(typeof globalThis !== 'undefined' ? globalThis : this);
