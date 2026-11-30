/* Debris wear prototype — WebGL2 smooth cellular engine.
 * Debris density lives in an R16F grid texture, ping-ponged once per
 * OrbitDebris.DT step: semi-Lagrangian advection (clamped Catmull-Rom)
 * through the shared flow, a 5-tap diffusion, source relaxation toward a
 * noisy target and exponential clearing. The view
 * pass upsamples with a 4-tap B-spline and draws the approved contour bands
 * with derivative-width lines; it blends the current texture with a copy of
 * the previous step's (uPrev/uMix), so slow speeds animate every frame while
 * the simulation stays on its fixed step grid. The GLSL laws mirror
 * orbit_debris.js. Needs WebGL2 + EXT_color_buffer_float; create()
 * reports why it cannot run. */
(function (root) {
	'use strict';

	const isNode = typeof module !== 'undefined' && module.exports;
	const Scene = isNode ? require('../../orbit_debris.js') : root.OrbitDebris;
	const MAX = Scene.MAX_PLANETS;

	const VERTEX = `#version 300 es
void main() {
	vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
	gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

	/* Shared laws: keep in step with noise3 / flowAt / sourceAt / clearAt. */
	const LAWS = `
#define MAX_PLANETS ${MAX}
uniform int uCount;
uniform vec4 uPlanet[MAX_PLANETS];	// x, y, H, spin
uniform vec4 uPort[MAX_PLANETS];	// port x, port y, source flag, level
uniform float uT;
uniform vec2 uWind;
uniform vec2 uGustShift;
uniform uint uSeedGust;
uniform uint uSeedPulse;
uniform vec4 uGustP;	// gust, gustScale, gustLife, hold
uniform vec4 uFlowP;	// holdR, swirl, pulse, produce
uniform vec4 uMassP;	// cap, clear, clearR, portClear
uniform vec2 uDiffP;	// spread, decay

const float RING_U = ${Scene.RING_U.toFixed(4)};
const float RING_W = ${Scene.RING_W.toFixed(4)};
const float HOLD_IN = ${Scene.HOLD_IN.toFixed(4)};
const float SWIRL_IN = ${Scene.SWIRL_IN.toFixed(4)};
const float CORE_CLEAR_U = ${Scene.CORE_CLEAR_U.toFixed(4)};
const float PORT_CLEAR_R = ${Scene.PORT_CLEAR_R.toFixed(4)};

uint hash32(uint h) {
	h = (h ^ (h >> 16u)) * 0x7feb352du;
	h = (h ^ (h >> 15u)) * 0x846ca68bu;
	return h ^ (h >> 16u);
}
uint hashBits(uint seed, int a, int b) {
	return hash32(seed ^ (uint(a + 1) * 0x9e3779b1u) ^ (uint(b + 1) * 0x85ebca77u));
}
float lattice(uint seed, int x, int y, int z) {
	return float(hashBits(hashBits(seed, z, 0x719), x, y)) / 4294967296.0;
}
float fade(float t) { return t * t * (3.0 - 2.0 * t); }
float plane(uint seed, ivec2 i, vec2 f, int z) {
	float a = lattice(seed, i.x, i.y, z), b = lattice(seed, i.x + 1, i.y, z);
	float c = lattice(seed, i.x, i.y + 1, z), d = lattice(seed, i.x + 1, i.y + 1, z);
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float noise3(uint seed, vec3 p) {
	vec3 fl = floor(p);
	ivec3 i = ivec3(fl);
	vec3 f = p - fl;
	vec2 u = vec2(fade(f.x), fade(f.y));
	return mix(plane(seed, i.xy, u, i.z), plane(seed, i.xy, u, i.z + 1), fade(f.z));
}
float ring(float u) {
	float w = (u - RING_U) / RING_W;
	return abs(w) < 1.0 ? (1.0 - w * w) * (1.0 - w * w) : 0.0;
}
float gustAt(vec2 p) {
	vec3 q = vec3((p - uGustShift) / uGustP.y, uT / uGustP.z);
	return max(0.0, 1.0 + uGustP.x * (2.0 * noise3(uSeedGust, q) - 1.0) * 1.8);
}
vec2 flowAt(vec2 p) {
	float resist = 0.0;
	vec2 swirl = vec2(0.0);
	for (int i = 0; i < MAX_PLANETS; i++) {
		if (i >= uCount) break;
		vec2 d = p - uPlanet[i].xy;
		float R = uPlanet[i].z * uFlowP.x;
		float r = length(d) + 1e-6;
		if (r >= R) continue;
		float u = r / R;
		float g = 1.0 - smoothstep(HOLD_IN, 1.0, u);
		resist += g;
		float s = uFlowP.y * g * min(1.0, u / SWIRL_IN) * uPlanet[i].w / r;
		swirl += vec2(-d.y, d.x) * s;
	}
	return uWind * max(0.0, gustAt(p) - uGustP.w * resist) + swirl;
}
float sourceAt(vec2 p) {
	float sum = 0.0;
	for (int i = 0; i < MAX_PLANETS; i++) {
		if (i >= uCount) break;
		if (uPort[i].z < 0.5) continue;
		vec2 d = p - uPlanet[i].xy;
		float r = length(d) + 1e-6;
		float w = ring(r / uPlanet[i].z);
		if (w <= 0.0) continue;
		vec2 c = d / r;
		float n = noise3(uSeedPulse, vec3(c.x * 1.6 + float(i) * 17.0, c.y * 1.6, uT / 40.0));
		sum += uPort[i].w * w * max(0.0, 1.0 + uFlowP.z * (2.0 * n - 1.0) * 1.5);
	}
	return sum;
}
float clearAt(vec2 p) {
	float k = uDiffP.y;
	for (int i = 0; i < MAX_PLANETS; i++) {
		if (i >= uCount) break;
		float C = CORE_CLEAR_U * uPlanet[i].z * uMassP.z;
		vec2 d = p - uPlanet[i].xy;
		float c2 = dot(d, d) / (C * C);
		if (c2 < 1.0) k += uMassP.y * (1.0 - c2) * (1.0 - c2);
		vec2 q = p - uPort[i].xy;
		float p2 = dot(q, q) / (PORT_CLEAR_R * PORT_CLEAR_R);
		if (p2 < 1.0) k += uMassP.y * uMassP.w * (1.0 - p2) * (1.0 - p2);
	}
	return k;
}
`;

	const STEP = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uField;
uniform vec2 uWorld;
uniform vec2 uGrid;
uniform float uDt;
${LAWS}
out vec4 outColor;

/* Inflow from beyond the map is empty space. */
float fieldAt(vec2 uv) {
	if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
	return texture(uField, uv).r;
}
float texel(ivec2 i) {
	if (i.x < 0 || i.y < 0 || i.x >= int(uGrid.x) || i.y >= int(uGrid.y)) return 0.0;
	return texelFetch(uField, i, 0).r;
}
vec4 catmullRom(float t) {
	float t2 = t * t, t3 = t2 * t;
	return vec4(-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1.0, -1.5 * t3 + 2.0 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2);
}
/* Catmull-Rom back-trace read clamped to the 4 nearest texels: bilinear
 * semi-Lagrangian smeared the swirling ring into a leaking sheet; the clamp
 * keeps it monotone (no new extrema, never negative). */
float advected(vec2 uv) {
	vec2 g = uv * uGrid - 0.5;
	vec2 fl = floor(g);
	vec2 f = g - fl;
	ivec2 b = ivec2(fl);
	vec4 wx = catmullRom(f.x), wy = catmullRom(f.y);
	float sum = 0.0, lo = 1e9, hi = -1e9;
	for (int j = 0; j < 4; j++) {
		float row = 0.0;
		for (int i = 0; i < 4; i++) {
			float v = texel(b + ivec2(i - 1, j - 1));
			row += wx[i] * v;
			if ((i == 1 || i == 2) && (j == 1 || j == 2)) { lo = min(lo, v); hi = max(hi, v); }
		}
		sum += wy[j] * row;
	}
	return clamp(sum, lo, hi);
}

void main() {
	vec2 cell = uWorld / uGrid;
	vec2 p = gl_FragCoord.xy * cell;
	vec2 v = flowAt(p);
	vec2 v2 = flowAt(p - v * uDt * 0.5);
	vec2 uv = (p - v2 * uDt) / uWorld;
	vec2 tx = 1.0 / uGrid;
	float c = advected(uv);
	float around = fieldAt(uv + vec2(tx.x, 0.0)) + fieldAt(uv - vec2(tx.x, 0.0)) +
		fieldAt(uv + vec2(0.0, tx.y)) + fieldAt(uv - vec2(0.0, tx.y));
	float rate = min(0.24, uDiffP.x * uDt / (cell.x * cell.y));
	float d = c + rate * (around - 4.0 * c);
	d += uFlowP.w * max(0.0, uMassP.x * sourceAt(p) - d) * uDt;
	d *= exp(-clearAt(p) * uDt);
	outColor = vec4(max(d, 0.0), 0.0, 0.0, 1.0);
}`;

	const VIEW = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform sampler2D uPrev;
uniform float uMix;
uniform vec2 uGrid;
uniform vec2 uView;
uniform float uGain;
uniform vec4 uLevels;
uniform vec3 uFill[5];
uniform vec3 uLine[4];
out vec4 outColor;

vec4 cubic(float v) {
	vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
	vec4 s = n * n * n;
	float x = s.x, y = s.y - 4.0 * s.x, z = s.z - 4.0 * s.y + 6.0 * s.x;
	return vec4(x, y, z, 6.0 - x - y - z) / 6.0;
}

/* B-spline upsampling in 4 bilinear taps: smooth contours, no texel kinks. */
float smoothField(sampler2D tex, vec2 uv) {
	vec2 st = uv * uGrid - 0.5;
	vec2 f = fract(st);
	st -= f;
	vec4 xc = cubic(f.x), yc = cubic(f.y);
	vec4 c = st.xxyy + vec2(-0.5, 1.5).xyxy;
	vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
	vec4 o = (c + vec4(xc.yw, yc.yw) / s) / uGrid.xxyy;
	float s0 = texture(tex, o.xz).r, s1 = texture(tex, o.yz).r;
	float s2 = texture(tex, o.xw).r, s3 = texture(tex, o.yw).r;
	float sx = s.x / (s.x + s.y), sy = s.z / (s.z + s.w);
	return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
}

void main() {
	vec2 uv = vec2(gl_FragCoord.x / uView.x, 1.0 - gl_FragCoord.y / uView.y);
	float v = mix(smoothField(uPrev, uv), smoothField(uField, uv), uMix) * uGain;
	float w = max(fwidth(v), 1e-5);
	vec3 color = uFill[0];
	for (int k = 0; k < 4; k++) color = mix(color, uFill[k + 1], smoothstep(uLevels[k] - w, uLevels[k] + w, v));
	for (int k = 0; k < 4; k++) {
		float line = 1.0 - smoothstep(0.5, 1.4, abs(v - uLevels[k]) / w);
		color = mix(color, uLine[k], line * 0.9);
	}
	outColor = vec4(color, 1.0);
}`;

	/* View blend source: a plain copy of the state one step back. */
	const COPY = `#version 300 es
precision highp float;
uniform highp sampler2D uField;
out vec4 outColor;
void main() {
	outColor = texelFetch(uField, ivec2(gl_FragCoord.xy), 0);
}`;

	function hexColor(hex, out, o) {
		const n = parseInt(hex.slice(1), 16);
		out[o] = (n >> 16 & 255) / 255; out[o + 1] = (n >> 8 & 255) / 255; out[o + 2] = (n & 255) / 255;
	}

	function compile(gl, type, source, name, checks) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
		checks.push({ name: 'compile ' + name, ok: !!ok, info: ok ? '' : gl.getShaderInfoLog(shader) });
		return ok ? shader : null;
	}

	function link(gl, name, fragment, checks) {
		const vs = compile(gl, gl.VERTEX_SHADER, VERTEX, name + '.vert', checks);
		const fs = compile(gl, gl.FRAGMENT_SHADER, fragment, name + '.frag', checks);
		if (!vs || !fs) return null;
		const program = gl.createProgram();
		gl.attachShader(program, vs);
		gl.attachShader(program, fs);
		gl.linkProgram(program);
		const ok = gl.getProgramParameter(program, gl.LINK_STATUS);
		checks.push({ name: 'link ' + name, ok: !!ok, info: ok ? '' : gl.getProgramInfoLog(program) });
		if (!ok) return null;
		const uniforms = {};
		const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
		for (let k = 0; k < count; k++) {
			const key = gl.getActiveUniform(program, k).name.replace(/\[0\]$/, '');
			uniforms[key] = gl.getUniformLocation(program, key);
		}
		return { program: program, u: uniforms };
	}

	function texture(gl, gw, gh) {
		const tex = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, gw, gh, 0, gl.RED, gl.HALF_FLOAT, null);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const fb = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
		const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
		gl.clearColor(0, 0, 0, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
		return { tex: tex, fb: fb, complete: status === gl.FRAMEBUFFER_COMPLETE };
	}

	/* Returns an engine; `engine.ready` is false (with failing checks) when the
	 * context, the float target or a program is missing. */
	function create(scene, canvas, gw, gh) {
		const checks = [];
		const engine = {
			name: 'webgl', scene: scene, canvas: canvas, gw: gw, gh: gh, ready: false, checks: checks,
			info: {}, grid: new Float32Array(gw * gh), pixels: new Float32Array(gw * gh * 4),
			planet: new Float32Array(MAX * 4), port: new Float32Array(MAX * 4),
			fill: new Float32Array(15), line: new Float32Array(12),
			t: 0, steps: 0, current: 0, glErrors: 0
		};
		const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
		checks.push({ name: 'webgl2 context', ok: !!gl, info: gl ? '' : 'no WebGL2' });
		if (!gl) return engine;
		engine.gl = gl;
		const debug = gl.getExtension('WEBGL_debug_renderer_info');
		engine.info = {
			version: gl.getParameter(gl.VERSION),
			glsl: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
			vendor: gl.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
			renderer: gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
			maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE)
		};
		const float = gl.getExtension('EXT_color_buffer_float');
		checks.push({ name: 'EXT_color_buffer_float', ok: !!float, info: float ? '' : 'R16F is not renderable' });
		engine.stepProgram = link(gl, 'step', STEP, checks);
		engine.viewProgram = link(gl, 'view', VIEW, checks);
		engine.copyProgram = link(gl, 'copy', COPY, checks);
		if (!float || !engine.stepProgram || !engine.viewProgram || !engine.copyProgram) return engine;
		engine.targets = [texture(gl, gw, gh), texture(gl, gw, gh)];
		engine.prev = texture(gl, gw, gh);
		const complete = engine.targets[0].complete && engine.targets[1].complete && engine.prev.complete;
		checks.push({ name: 'R16F framebuffer complete', ok: complete, info: '' });
		if (!complete) return engine;
		for (let k = 0; k < 5; k++) for (let c = 0; c < 3; c++) engine.fill[k * 3 + c] = Scene.FILL[k][c] / 255;
		for (let k = 0; k < 4; k++) hexColor(Scene.LINES[k], engine.line, k * 3);
		engine.vao = gl.createVertexArray();
		engine.ready = true;
		return engine;
	}

	/* Laws uniforms of the current scene time into engine.stepProgram
	 * (also used by the page's GPU-vs-JS probe with a stand-in engine). */
	function uploadLaws(engine) {
		const gl = engine.gl, s = engine.scene, p = s.p, u = engine.stepProgram.u;
		for (let i = 0; i < MAX; i++) {
			const o = i * 4;
			engine.planet[o] = s.x[i]; engine.planet[o + 1] = s.y[i];
			engine.planet[o + 2] = s.H[i] || 1; engine.planet[o + 3] = s.spin[i];
			engine.port[o] = s.portX[i]; engine.port[o + 1] = s.portY[i];
			engine.port[o + 2] = s.source[i]; engine.port[o + 3] = s.level[i];
		}
		gl.uniform1i(u.uCount, s.count);
		gl.uniform4fv(u.uPlanet, engine.planet);
		gl.uniform4fv(u.uPort, engine.port);
		gl.uniform1f(u.uT, s.t);
		gl.uniform2f(u.uWind, s.windX, s.windY);
		gl.uniform2f(u.uGustShift, s.gustX, s.gustY);
		gl.uniform1ui(u.uSeedGust, s.seedGust);
		gl.uniform1ui(u.uSeedPulse, s.seedPulse);
		gl.uniform4f(u.uGustP, p.gust, p.gustScale, p.gustLife, p.hold);
		gl.uniform4f(u.uFlowP, p.holdR, p.swirl, p.pulse, p.produce);
		gl.uniform4f(u.uMassP, p.cap, p.clear, p.clearR, p.portClear);
		gl.uniform2f(u.uDiffP, p.spread, p.decay);
	}

	function stepOnce(engine) {
		const gl = engine.gl;
		Scene.prepare(engine.scene, engine.t);
		uploadLaws(engine);
		const from = engine.targets[engine.current], to = engine.targets[1 - engine.current];
		gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
		gl.bindTexture(gl.TEXTURE_2D, from.tex);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		engine.current = 1 - engine.current;
		engine.t += Scene.DT;
		engine.steps++;
	}

	/* Copy the state before the run's last step into engine.prev: after the
	 * run, prev = state t − DT and targets[current] = state t, the pair the
	 * view mixes. Only one copy per run, however many steps it ran. */
	function blit(engine) {
		const gl = engine.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, engine.prev.fb);
		gl.useProgram(engine.copyProgram.program);
		gl.bindTexture(gl.TEXTURE_2D, engine.targets[engine.current].tex);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.useProgram(engine.stepProgram.program);
	}

	function run(engine, steps) {
		if (!engine.ready || steps <= 0) return;
		const gl = engine.gl, u = engine.stepProgram.u;
		gl.useProgram(engine.stepProgram.program);
		gl.bindVertexArray(engine.vao);
		gl.viewport(0, 0, engine.gw, engine.gh);
		gl.uniform2f(u.uWorld, Scene.WORLD_W, Scene.WORLD_H);
		gl.uniform2f(u.uGrid, engine.gw, engine.gh);
		gl.uniform1f(u.uDt, Scene.DT);
		gl.uniform1i(u.uField, 0);
		gl.activeTexture(gl.TEXTURE0);
		for (let k = 1; k < steps; k++) stepOnce(engine);
		blit(engine);
		stepOnce(engine);
	}

	/* mix in [0, 1]: 0 shows the state one step back, 1 the current one.
	 * Without mix the view shows the exact simulation state. */
	function render(engine, width, height, mix) {
		if (!engine.ready) return;
		const gl = engine.gl, u = engine.viewProgram.u;
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, width, height);
		gl.useProgram(engine.viewProgram.program);
		gl.bindVertexArray(engine.vao);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, engine.targets[engine.current].tex);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, engine.prev.tex);
		gl.uniform1i(u.uField, 0);
		gl.uniform1i(u.uPrev, 1);
		gl.uniform1f(u.uMix, mix == null ? 1 : mix);
		gl.uniform2f(u.uGrid, engine.gw, engine.gh);
		gl.uniform2f(u.uView, width, height);
		gl.uniform1f(u.uGain, engine.scene.p.gain);
		gl.uniform4f(u.uLevels, Scene.CONTOURS[0], Scene.CONTOURS[1], Scene.CONTOURS[2], Scene.CONTOURS[3]);
		gl.uniform3fv(u.uFill, engine.fill);
		gl.uniform3fv(u.uLine, engine.line);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	/* Synchronous readback of the density into engine.grid (row 0 = world y 0).
	 * A pipeline stall: call it for metrics and samples, not every frame. */
	function read(engine) {
		if (!engine.ready) return engine.grid;
		const gl = engine.gl, n = engine.gw * engine.gh;
		gl.bindFramebuffer(gl.FRAMEBUFFER, engine.targets[engine.current].fb);
		gl.readPixels(0, 0, engine.gw, engine.gh, gl.RGBA, gl.FLOAT, engine.pixels);
		for (let c = 0; c < n; c++) engine.grid[c] = engine.pixels[c * 4];
		if (gl.getError() !== gl.NO_ERROR) engine.glErrors++;
		return engine.grid;
	}

	function destroy(engine) {
		const lose = engine.gl && engine.gl.getExtension('WEBGL_lose_context');
		if (lose) lose.loseContext();
		engine.ready = false;
	}

	const api = { VERTEX, STEP, VIEW, create, uploadLaws, run, render, read, destroy };
	if (isNode) module.exports = api;
	else root.DebrisGL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
