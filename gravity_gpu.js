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

	function compile(type, source) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
		const error = gl.getShaderInfoLog(shader) || 'shader compile failed';
		gl.deleteShader(shader);
		throw new Error(error);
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
			framebuffer = gl.createFramebuffer();
			sourceTexture = gl.createTexture();
			targetTexture = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
			textureParams();
			gl.bindTexture(gl.TEXTURE_2D, targetTexture);
			textureParams();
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

	function fillClassic(options, ax, ay) {
		if (!probe().available) return false;
		const { gridX, gridY, worldW, worldH, minX, minY, sourceX, sourceY, sourceG, count } = options;
		if (count < 1) {
			ax.fill(0);
			ay.fill(0);
			return true;
		}
		try {
			const packed = new Float32Array(count * 4);
			for (let i = 0; i < count; i++) {
				const k = i * 4;
				packed[k] = sourceX[i];
				packed[k + 1] = sourceY[i];
				packed[k + 2] = sourceG[i];
				packed[k + 3] = 0;
			}
			resizeSources(count, packed);
			resizeTarget(gridX, gridY);
			gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
			gl.viewport(0, 0, gridX, gridY);
			gl.useProgram(program);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
			gl.uniform1i(gl.getUniformLocation(program, 'uSources'), 0);
			gl.uniform1i(gl.getUniformLocation(program, 'uCount'), count);
			gl.uniform2f(gl.getUniformLocation(program, 'uOrigin'), minX, minY);
			gl.uniform2f(gl.getUniformLocation(program, 'uCell'), worldW / gridX, worldH / gridY);
			gl.uniform1f(gl.getUniformLocation(program, 'uSoft2'), 3600.0);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.readPixels(0, 0, gridX, gridY, gl.RGBA, gl.FLOAT, readBuffer);
			if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error during field readback');
			for (let i = 0; i < ax.length; i++) {
				ax[i] = readBuffer[i * 4];
				ay[i] = readBuffer[i * 4 + 1];
			}
			return true;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false };
			return false;
		}
	}

	const GravityGPU = Object.freeze({
		probe,
		status: () => status,
		fillClassic,
		reset() {
			if (gl) disposeObjects();
			gl = null;
			status = { available: false, reason: 'reset', lost: false };
		},
		get supported() { return probe().available; }
	});
	if (typeof module !== 'undefined' && module.exports) module.exports = GravityGPU;
	else root.GravityGPU = GravityGPU;
})(typeof globalThis !== 'undefined' ? globalThis : this);
