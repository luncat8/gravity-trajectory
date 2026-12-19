/* Optional WebGL2 backend for static gravity-grid snapshots and view rasters (0.8.11).
 *
 * The engine owns one private offscreen WebGL2 canvas and never touches or
 * upgrades the visible field canvas (which may own a WebGL1 context). Missing,
 * lost, or unsupported contexts fall back cleanly to the CPU/WebGL1 paths.
 *
 * Four pass families share the single context:
 *  - fillClassic: direct-sum classic force grid into RGBA32F, one readback.
 *  - fillFFT: fragment-pass radix-2 periodic FFT matching gravity_fft.js
 *    (unnormalized forward, single normalization split across inverse axes,
 *    kernel DC removed, minimum-image kernel at dx/dy), one packed readback.
 *  - renderFieldView: full-resolution field, potential and magnitude backdrops
 *    sampled via manual bilinear texelFetch (no OES_texture_float_linear
 *    required), uploading each snapshot once per revision and each body roster
 *    once per change. Returns the offscreen canvas for synchronous same-task
 *    transfer (texImage2D / drawImage) with zero frame-loop readPixels.
 *  - renderWeather: smooth bilinear band fill and fwidth-antialiased contours
 *    over the sampled 0.8.8 weather/debris grid (R32F, uploaded once per build).
 *  - renderFogNoise: animated white static for the practice fog's hidden area
 *    (0.8.22 §8), hash per device pixel re-rolled at the preset's cadence.
 */
(function (root) {
	'use strict';

	const DEFAULT_PALETTE = Object.freeze({
		mu: 400000,
		soft: 60,
		soft2: 3600,
		periodicStrength: 0.5,
		sat: 0.88,
		lMax: 0.56,
		gKnee: 252.98221281347034,
		zoneInvR2: 1 / (90 * 90),
		zoneGreenEnd: 1,
		heavyG: 2,
		zoneHotEnd: 5,
		base: [2, 6, 12],
		negative: [42, 116, 255],
		positive: [72, 235, 139],
		amber: [255, 206, 72],
		heavy: [255, 72, 56],
		hot: [255, 128, 108]
	});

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
	 * independent complex lanes, so packed grids transform together. */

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

	/* Twiddles come from a tiny CPU-built RGBA32F 1-D table (exact Math.cos/sin
	 * rounded to float32) rather than GLSL cos/sin: WebGL2/Vulkan allows up to
	 * ~5e-4 trig error, which compounds across 32 butterfly stages past 1e-3. */
	const FS_BUTTERFLY = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSrc;
uniform sampler2D uTwiddle;
uniform int uStage;
uniform int uTwShift;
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
	vec2 cs = texelFetch(uTwiddle, ivec2(tw << uTwShift, 0), 0).xy;
	vec2 w = uInverse == 1 ? cs : vec2(cs.x, -cs.y);
	vec2 r0 = sgn > 0 ? fa.xy + cmul(fb.xy, w) : fa.xy - cmul(fb.xy, w);
	vec2 r1 = sgn > 0 ? fa.zw + cmul(fb.zw, w) : fa.zw - cmul(fb.zw, w);
	outColor = uScale * vec4(r0, r1);
}`;

	/* real-space minimum-image kernel matching GravityFFT.buildKernels() */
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

	/* per-bin spectrum multiply with (0,0) DC forced to zero */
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
	/* uField1 packs complex ax in .xy and complex ay in .zw; drop imaginary lanes */
	outColor = vec4(f.x, f.z, texelFetch(uField2, p, 0).x, 1.0);
}`;

	/* ── View & weather pass shaders (0.8.11 step 5) ── */

	/* Cached unscaled periodic Plummer zone sum for magnitude view alpha/sign. */
	const FS_ZONE = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uBodies;
uniform int uCount;
uniform vec2 uWorld;
uniform vec2 uCell;
uniform float uZoneInvR2;
layout(location = 0) out vec4 outZone;
void main() {
	vec2 wp = floor(gl_FragCoord.xy) * uCell;
	float z = 0.0;
	for (int i = 0; i < uCount; ++i) {
		vec4 b = texelFetch(uBodies, ivec2(i, 0), 0);
		vec2 d = b.xy - wp;
		d -= uWorld * floor(d / uWorld + 0.5);
		float t = 1.0 / (1.0 + dot(d, d) * uZoneInvR2);
		z += b.z * t * t;
	}
	outZone = vec4(z, 0.0, 0.0, 1.0);
}`;

	function glslFloat(v) {
		return Number.isInteger(v) ? v.toFixed(1) : String(v);
	}

	function glslVec3(rgb) {
		return 'vec3(' + glslFloat(rgb[0] / 255) + ', ' + glslFloat(rgb[1] / 255) + ', ' +
			glslFloat(rgb[2] / 255) + ')';
	}

	/* Outputs premultiplied RGBA so transfer into the premultiplied field canvas
	 * preserves exact translucent colours without un-premultiplying. */
	function buildViewFragment(pal) {
		const p = pal || DEFAULT_PALETTE;
		return `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSnapTex;
uniform sampler2D uZoneTex;
uniform sampler2D uBodyTex;
uniform vec2 uOrigin;
uniform vec2 uStep;
uniform vec2 uWorld;
uniform vec2 uSnapMin;
uniform vec2 uSnapMax;
uniform vec2 uSnapCell;
uniform ivec2 uSnapGrid;
uniform int uSnapMode;
uniform int uMode;
uniform int uPeriodic;
uniform int uRepeat;
uniform int uBodyCount;
uniform float uGravityScale;
uniform float uAccScale;
uniform float uPhiScale;
uniform float uPhiOffset;
uniform float uDirectMu;
uniform float uMagAnchor;
uniform float uZoneAnchor;
uniform int uToneLaw;
uniform float uToneParam;
layout(location = 0) out vec4 outColor;
const float SOFT = ${glslFloat(p.soft)};
const float SOFT2 = ${glslFloat(p.soft2)};
const float INV_TAU = 0.15915494309189535;
const float L_MAX = ${glslFloat(p.lMax)};
const float G_KNEE = ${glslFloat(p.gKnee)};
const float SAT = ${glslFloat(p.sat)};
const float ZONE_INV_R2 = ${glslFloat(p.zoneInvR2)};
const float ZONE_GREEN_END = ${glslFloat(p.zoneGreenEnd)};
const float HEAVY_G = ${glslFloat(p.heavyG)};
const float ZONE_HOT_END = ${glslFloat(p.zoneHotEnd)};
const vec3 BASE = ${glslVec3(p.base)};
const vec3 NEGATIVE = ${glslVec3(p.negative)};
const vec3 POSITIVE = ${glslVec3(p.positive)};
const vec3 AMBER = ${glslVec3(p.amber)};
const vec3 HEAVY = ${glslVec3(p.heavy)};
const vec3 HOT = ${glslVec3(p.hot)};
vec3 hsl2rgb(float h, float s, float l) {
	vec3 u = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
	float c = (1.0 - abs(2.0 * l - 1.0)) * s;
	return (u - 0.5) * c + l;
}
vec3 zoneColour(float zone) {
	if (zone < 0.0) return NEGATIVE;
	float heat = smoothstep(ZONE_GREEN_END, HEAVY_G, zone);
	vec3 warm = mix(mix(POSITIVE, AMBER, min(2.0 * heat, 1.0)), HEAVY, max(2.0 * heat - 1.0, 0.0));
	return mix(warm, HOT, smoothstep(HEAVY_G, ZONE_HOT_END, zone));
}
float toneScale(float m) {
	if (m <= 0.0) return 0.0;
	if (uToneLaw == 1) return 2.0 * log(1.0 + uToneParam * m) / log(1.0 + uToneParam);
	float p = max(uToneParam, 1.0);
	if (uToneLaw == 2) return 2.0 * ((2.0 - p) * m + (p - 1.0) * log2(1.0 + m));
	if (p <= 1.0) return 2.0 * m;
	return 2.0 * log(1.0 + (p - 1.0) * m) / log(p);
}
float toneZone(float zone) {
	float t = toneScale(abs(zone) / uZoneAnchor);
	return zone < 0.0 ? -t : t;
}
vec4 fieldColour(vec2 acc) {
	float g2 = dot(acc, acc);
	if (g2 <= 1e-12) return vec4(BASE, 1.0);
	float g = sqrt(g2);
	float g15 = g * sqrt(g);
	float l = L_MAX * g15 / (g15 + G_KNEE);
	float h = fract(atan(acc.y, acc.x) * INV_TAU);
	float fade = max(0.0, 1.0 - 2.0 * l);
	return vec4(clamp(hsl2rgb(h, SAT, l) + BASE * fade, 0.0, 1.0), 1.0);
}
vec4 magnitudeColour(float zone, vec2 acc) {
	float zt = zone < 0.0 ? toneZone(zone) : toneScale(length(acc) / uMagAnchor);
	float alpha = zone < 0.0 ? min(-zt, 1.0) : min(abs(zone), 1.0);
	return vec4(zoneColour(zt) * alpha, alpha);
}
vec4 samplePeriodic(sampler2D tex, vec2 w) {
	vec2 wp = w - uWorld * floor(w / uWorld);
	vec2 t = wp / uSnapCell;
	ivec2 i0 = ivec2(floor(t));
	vec2 f = t - vec2(i0);
	ivec2 mask = uSnapGrid - ivec2(1);
	ivec2 p00 = i0 & mask;
	ivec2 p11 = (i0 + ivec2(1)) & mask;
	vec4 c00 = texelFetch(tex, p00, 0);
	vec4 c10 = texelFetch(tex, ivec2(p11.x, p00.y), 0);
	vec4 c01 = texelFetch(tex, ivec2(p00.x, p11.y), 0);
	vec4 c11 = texelFetch(tex, p11, 0);
	return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}
vec4 sampleClassic(vec2 w) {
	vec2 t = clamp((w - uSnapMin) / uSnapCell - vec2(0.5), vec2(0.0), vec2(uSnapGrid - ivec2(1)));
	ivec2 i0 = min(uSnapGrid - ivec2(2), ivec2(floor(t)));
	vec2 f = t - vec2(i0);
	vec4 c00 = texelFetch(uSnapTex, i0, 0);
	vec4 c10 = texelFetch(uSnapTex, i0 + ivec2(1, 0), 0);
	vec4 c01 = texelFetch(uSnapTex, i0 + ivec2(0, 1), 0);
	vec4 c11 = texelFetch(uSnapTex, i0 + ivec2(1, 1), 0);
	return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}
void main() {
	vec2 w = uOrigin + gl_FragCoord.xy * uStep;
	if (uPeriodic == 1 && uRepeat == 0 && (w.x < 0.0 || w.x >= uWorld.x || w.y < 0.0 || w.y >= uWorld.y)) {
		outColor = uMode != 0 ? vec4(0.0) : vec4(BASE, 1.0);
		return;
	}
	if (uSnapMode == 1) {
		vec4 s = samplePeriodic(uSnapTex, w);
		if (uMode == 1) {
			float zt = toneZone(s.z * uPhiScale);
			float alpha = min(abs(zt), 1.0);
			outColor = vec4(zoneColour(zt) * alpha, alpha);
			return;
		}
		vec2 acc = s.xy * uAccScale;
		if (uMode == 2) {
			float zone = samplePeriodic(uZoneTex, w).x * uGravityScale;
			outColor = magnitudeColour(zone, acc);
			return;
		}
		outColor = fieldColour(acc);
		return;
	}
	bool useClassicSnap = uSnapMode == 2 &&
		w.x >= uSnapMin.x - uSnapCell.x && w.x <= uSnapMax.x + uSnapCell.x &&
		w.y >= uSnapMin.y - uSnapCell.y && w.y <= uSnapMax.y + uSnapCell.y;
	bool needZone = uMode == 1 || uMode == 2;
	bool needDirectAcc = (uMode == 0 || uMode == 2) && !useClassicSnap;
	float zone = 0.0;
	vec2 acc = vec2(0.0);
	vec2 halfW = 0.5 * uWorld;
	if (needZone || needDirectAcc) {
		for (int i = 0; i < uBodyCount; ++i) {
			vec4 b = texelFetch(uBodyTex, ivec2(i, 0), 0);
			vec2 d = b.xy - w;
			if (uPeriodic == 1) d -= uWorld * floor(d / uWorld + 0.5);
			float r2 = dot(d, d);
			if (needZone) {
				if (uPeriodic == 1 && uMode == 1) {
					zone += b.z * inversesqrt(r2 + SOFT2);
				} else {
					float t = 1.0 / (1.0 + r2 * ZONE_INV_R2);
					zone += b.z * t * t;
				}
			}
			if (needDirectAcc) {
				vec2 fd = d;
				if (uPeriodic == 1) {
					if (abs(abs(d.x) - halfW.x) < 1e-4) fd.x = 0.0;
					if (abs(abs(d.y) - halfW.y) < 1e-4) fd.y = 0.0;
				}
				float inv = inversesqrt(r2 + SOFT2);
				acc += fd * (b.z * inv * inv * inv);
			}
		}
		if (uPeriodic == 1 && uMode == 1) zone = uGravityScale * SOFT * (zone - uPhiOffset);
		else zone *= uGravityScale;
		if (needDirectAcc) acc *= uDirectMu;
	}
	if (uMode == 1) {
		float zt = toneZone(zone);
		float alpha = min(abs(zt), 1.0);
		outColor = vec4(zoneColour(zt) * alpha, alpha);
		return;
	}
	if (useClassicSnap) acc = sampleClassic(w).xy * uAccScale;
	if (uMode == 2) {
		outColor = magnitudeColour(zone, acc);
		return;
	}
	outColor = fieldColour(acc);
}`;
	}

	const FS_WEATHER = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uValues;
uniform vec2 uSize;
uniform ivec2 uGrid;
uniform vec4 uContours;
uniform vec4 uFills[5];
uniform vec3 uLines[4];
uniform float uLineWidth;
layout(location = 0) out vec4 outColor;
vec4 blendContour(vec4 dst, float v, float fw, float halfW, float level, vec3 col) {
	float dist = abs(v - level) / fw;
	float cov = 1.0 - smoothstep(max(0.0, halfW - 0.5), halfW + 0.5, dist);
	return cov > 0.0 ? vec4(col * cov, cov) + dst * (1.0 - cov) : dst;
}
void main() {
	vec2 uv = vec2(gl_FragCoord.x / uSize.x, 1.0 - gl_FragCoord.y / uSize.y);
	vec2 g = uv * vec2(uGrid);
	ivec2 i0 = clamp(ivec2(floor(g)), ivec2(0), uGrid - ivec2(1));
	vec2 f = clamp(g - vec2(i0), 0.0, 1.0);
	float v00 = texelFetch(uValues, i0, 0).r;
	float v10 = texelFetch(uValues, i0 + ivec2(1, 0), 0).r;
	float v01 = texelFetch(uValues, i0 + ivec2(0, 1), 0).r;
	float v11 = texelFetch(uValues, i0 + ivec2(1, 1), 0).r;
	float v = mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
	vec4 fill = uFills[0];
	if (v >= uContours.x) fill = uFills[1];
	if (v >= uContours.y) fill = uFills[2];
	if (v >= uContours.z) fill = uFills[3];
	if (v >= uContours.w) fill = uFills[4];
	vec4 premul = vec4(fill.rgb * fill.a, fill.a);
	float fw = fwidth(v);
	if (fw > 1e-6) {
		float halfW = max(0.5, uLineWidth * 0.5);
		premul = blendContour(premul, v, fw, halfW, uContours.x, uLines[0]);
		premul = blendContour(premul, v, fw, halfW, uContours.y, uLines[1]);
		premul = blendContour(premul, v, fw, halfW, uContours.z, uLines[2]);
		premul = blendContour(premul, v, fw, halfW, uContours.w, uLines[3]);
	}
	outColor = premul;
}`;

	/* Fog-noise pass (0.8.22 §8): white static over the hidden area. Each
	 * pixel keeps its value until its own churn step — phase picks a slot in
	 * the period, so ~1/period of the pixels re-roll per step, matching the
	 * CPU texture's partial update instead of a full-frame blizzard. */
	const FS_FOG_NOISE = `#version 300 es
precision highp float;
precision highp int;
uniform float uStep;
uniform float uPeriod;
uniform float uLit;
uniform float uFloor;
uniform float uSpan;
layout(location = 0) out vec4 outColor;
uint hashu(uint x) {
	x ^= x >> 16; x *= 0x7feb352du;
	x ^= x >> 15; x *= 0x846ca68bu;
	x ^= x >> 16; return x;
}
void main() {
	uint seed = hashu(uint(gl_FragCoord.x) * 73856093u ^ uint(gl_FragCoord.y) * 19349663u);
	float phase = floor(float(hashu(seed ^ 0x9e3779b9u) >> 8) * (1.0 / 16777216.0) * uPeriod);
	float t = max(uStep - mod(uStep - phase, uPeriod), 0.0);
	uint churn = hashu(seed ^ hashu(uint(t) + 0x85ebca6bu));
	float lit = float(churn >> 8) * (1.0 / 16777216.0);
	float value = lit < uLit
		? uFloor + uSpan * float(hashu(churn) >> 8) * (1.0 / 16777216.0)
		: 0.0;
	outColor = vec4(vec3(value / 255.0), 1.0);
}`;

	let gl = null;
	let canvas = null;
	let canvasW = 0;
	let canvasH = 0;
	let listenersBound = false;
	let status = { available: false, reason: 'not probed', lost: false, maxTexture: 0 };

	/* Classic build resources */
	let program = null;
	let framebuffer = null;
	let sourceTexture = null;
	let targetTexture = null;
	let dummyTex = null;
	let sourceCapacity = 0;
	let sourceBuffer = new Float32Array(0);
	let targetW = 0;
	let targetH = 0;
	let readBuffer = new Float32Array(0);
	let locSources = null;
	let locCount = null;
	let locOrigin = null;
	let locCell = null;
	let locSoft2 = null;

	/* FFT resources */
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
	let fftTwiddleTex = null;
	let fftTwiddleLen = 0;
	let fftTwiddleLog = 0;
	let fftRho = new Float32Array(0);
	const kernelCache = new Map();

	/* View & weather resources */
	let progView = null;
	let locView = null;
	let progZone = null;
	let locZone = null;
	let progWeather = null;
	let locWeather = null;
	let progFogNoise = null;
	let locFogNoise = null;
	let viewSnapTex = null;
	let viewSnapW = 0;
	let viewSnapH = 0;
	let viewSnapKey = '';
	let viewSnapBuf = new Float32Array(0);
	let viewBodyTex = null;
	let viewBodyCap = 0;
	let viewBodyCount = -1;
	let viewBodyRevision = 0;
	let viewBodyCache = new Float32Array(0);
	let viewBodyUploadBuf = new Float32Array(0);
	let viewZoneTex = null;
	let viewZoneW = 0;
	let viewZoneH = 0;
	let viewZoneKey = '';
	let weatherTex = null;
	let weatherW = 0;
	let weatherH = 0;
	let weatherKey = '';

	/* Optional EXT_disjoint_timer_query_webgl2 (off by default, harness-only) */
	let gpuTimerExt = null;
	let gpuTimerEnabled = false;
	let gpuTimerPending = null;

	/* Diagnostics */
	let buildCount = 0;
	let lastBuildMs = 0;
	let lastBuildUploadMs = 0;
	let lastBuildSubmitMs = 0;
	let lastBuildReadbackMs = 0;
	let fftBuildCount = 0;
	let lastFFTBuildMs = 0;
	let lastFFTUploadMs = 0;
	let lastFFTSubmitMs = 0;
	let lastFFTReadbackMs = 0;
	let lastFFTKernelHit = false;
	let viewDraws = 0;
	let viewSnapUploads = 0;
	let viewBodyUploads = 0;
	let viewZoneBuilds = 0;
	let lastViewMs = 0;
	let lastViewUploadMs = 0;
	let lastViewSubmitMs = 0;
	let weatherDraws = 0;
	let weatherUploads = 0;
	let lastWeatherMs = 0;
	let lastWeatherUploadMs = 0;
	let lastWeatherSubmitMs = 0;
	let noiseDraws = 0;
	let transientErrors = 0;
	const TRANSIENT_ERROR_LIMIT = 3;

	function nowMs() {
		return typeof performance !== 'undefined' && typeof performance.now === 'function'
			? performance.now() : 0;
	}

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

	function clearHandles() {
		gl = null;
		canvasW = 0;
		canvasH = 0;
		program = null;
		framebuffer = null;
		sourceTexture = null;
		targetTexture = null;
		dummyTex = null;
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
		fftTwiddleTex = null;
		fftTwiddleLen = 0;
		fftTwiddleLog = 0;
		kernelCache.clear();
		progView = null;
		locView = null;
		progZone = null;
		locZone = null;
		progWeather = null;
		locWeather = null;
		progFogNoise = null;
		locFogNoise = null;
		viewSnapTex = null;
		viewSnapW = 0;
		viewSnapH = 0;
		viewSnapKey = '';
		viewBodyTex = null;
		viewBodyCap = 0;
		viewBodyCount = -1;
		viewBodyRevision = 0;
		viewZoneTex = null;
		viewZoneW = 0;
		viewZoneH = 0;
		viewZoneKey = '';
		weatherTex = null;
		weatherW = 0;
		weatherH = 0;
		weatherKey = '';
		gpuTimerExt = null;
		gpuTimerPending = null;
	}

	function disposeObjects() {
		if (!gl) return;
		const progs = [program, progBitrev, progButterfly, progKernel, progMultiply, progPack,
			progView, progZone, progWeather, progFogNoise];
		for (let i = 0; i < progs.length; i++) if (progs[i]) gl.deleteProgram(progs[i]);
		if (framebuffer) gl.deleteFramebuffer(framebuffer);
		if (fboDraw) gl.deleteFramebuffer(fboDraw);
		if (fboKernel) gl.deleteFramebuffer(fboKernel);
		const texs = [sourceTexture, targetTexture, dummyTex, fftTwiddleTex, viewSnapTex, viewBodyTex, viewZoneTex, weatherTex];
		for (let i = 0; i < texs.length; i++) if (texs[i]) gl.deleteTexture(texs[i]);
		for (let i = 0; i < fftPing.length; i++) gl.deleteTexture(fftPing[i]);
		kernelCache.forEach(entry => {
			gl.deleteTexture(entry.t1);
			gl.deleteTexture(entry.t2);
		});
		if (gpuTimerPending && typeof gl.deleteQuery === 'function') gl.deleteQuery(gpuTimerPending.query);
		fftRho = new Float32Array(0);
		viewSnapBuf = new Float32Array(0);
		viewBodyCache = new Float32Array(0);
		viewBodyUploadBuf = new Float32Array(0);
		sourceBuffer = new Float32Array(0);
		clearHandles();
	}

	function lost(event) {
		if (event && event.preventDefault) event.preventDefault();
		clearHandles();
		status = { available: false, reason: 'WebGL2 context lost', lost: true, maxTexture: 0 };
	}

	function restored() {
		clearHandles();
		status = { available: false, reason: 'context restored; probe again', lost: false, maxTexture: 0 };
		probe();
	}

	function textureParams() {
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	}

	function probe() {
		if (status.available && gl && (!gl.isContextLost || !gl.isContextLost())) return status;
		if (typeof document === 'undefined' || !document.createElement) {
			status = { available: false, reason: 'WebGL2 requires a browser canvas', lost: false, maxTexture: 0 };
			return status;
		}
		try {
			if (gl) disposeObjects();
			canvas = canvas || document.createElement('canvas');
			canvas.width = 1;
			canvas.height = 1;
			canvasW = 1;
			canvasH = 1;
			if (!listenersBound && typeof canvas.addEventListener === 'function') {
				canvas.addEventListener('webglcontextlost', lost, false);
				canvas.addEventListener('webglcontextrestored', restored, false);
				listenersBound = true;
			}
			/* alpha + premultipliedAlpha keep translucent potential/magnitude and
			 * weather views intact when copied out; FBO build passes ignore it. */
			gl = canvas.getContext('webgl2', {
				alpha: true,
				premultipliedAlpha: true,
				antialias: false,
				depth: false,
				stencil: false,
				preserveDrawingBuffer: false
			});
			if (!gl) throw new Error('WebGL2 unavailable');
			if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float unavailable');
			gpuTimerExt = typeof gl.createQuery === 'function'
				? (gl.getExtension('EXT_disjoint_timer_query_webgl2') || null) : null;
			const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
			program = linkProgram(FRAGMENT);
			cacheUniformLocations();
			framebuffer = gl.createFramebuffer();
			sourceTexture = gl.createTexture();
			targetTexture = gl.createTexture();
			dummyTex = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
			textureParams();
			gl.bindTexture(gl.TEXTURE_2D, targetTexture);
			textureParams();
			gl.bindTexture(gl.TEXTURE_2D, dummyTex);
			textureParams();
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(4));
			transientErrors = 0;
			status = { available: true, reason: '', lost: false, maxTexture: maxTexture };
			return status;
		} catch (error) {
			if (gl) disposeObjects();
			else clearHandles();
			status = { available: false, reason: String(error && error.message || error), lost: false, maxTexture: 0 };
			return status;
		}
	}

	function ensureReadBuffer(needed) {
		if (readBuffer.length < needed) readBuffer = new Float32Array(needed);
	}

	function ensureFboDraw() {
		if (fboDraw) return;
		fboDraw = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboDraw);
		if (typeof gl.drawBuffers === 'function') gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}

	function resizeCanvas(w, h) {
		if (w > status.maxTexture || h > status.maxTexture) return false;
		if (canvasW !== w || canvasH !== h) {
			canvas.width = w;
			canvas.height = h;
			canvasW = w;
			canvasH = h;
		}
		return true;
	}

	function resizeTarget(w, h) {
		if (w > status.maxTexture || h > status.maxTexture) throw new RangeError('grid exceeds GPU texture limit');
		ensureReadBuffer(w * h * 4);
		if (targetW === w && targetH === h) return;
		gl.bindTexture(gl.TEXTURE_2D, targetTexture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, targetTexture, 0);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			throw new Error('float render target is incomplete');
		}
		targetW = w;
		targetH = h;
	}

	function resizeSources(count) {
		if (count > status.maxTexture) throw new RangeError('source roster exceeds GPU texture limit');
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
		if (sourceCapacity === count) {
			gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, count, 1, gl.RGBA, gl.FLOAT, sourceBuffer, 0);
			return;
		}
		sourceCapacity = count;
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, count, 1, 0, gl.RGBA, gl.FLOAT, sourceBuffer, 0);
	}

	function bindState() {
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.BLEND);
		gl.disable(gl.CULL_FACE);
		gl.disable(gl.STENCIL_TEST);
		gl.colorMask(true, true, true, true);
	}

	function drainError() {
		if (!gl || typeof gl.getError !== 'function') return 0;
		let first = gl.NO_ERROR;
		for (let i = 0; i < 16; i++) {
			const code = gl.getError();
			if (code === gl.NO_ERROR) break;
			if (first === gl.NO_ERROR) first = code;
		}
		return first;
	}

	function drainErrors() {
		if (!gl || typeof gl.getError !== 'function') return [];
		const labels = {};
		labels[gl.INVALID_ENUM] = 'INVALID_ENUM';
		labels[gl.INVALID_VALUE] = 'INVALID_VALUE';
		labels[gl.INVALID_OPERATION] = 'INVALID_OPERATION';
		labels[gl.INVALID_FRAMEBUFFER_OPERATION] = 'INVALID_FRAMEBUFFER_OPERATION';
		labels[gl.OUT_OF_MEMORY] = 'OUT_OF_MEMORY';
		if (gl.CONTEXT_LOST_WEBGL !== undefined) labels[gl.CONTEXT_LOST_WEBGL] = 'CONTEXT_LOST_WEBGL';
		const out = [];
		for (let i = 0; i < 32; i++) {
			const code = gl.getError();
			if (code === gl.NO_ERROR) return out;
			out.push((labels[code] || 'GL_ERROR') + ' 0x' + Number(code).toString(16));
		}
		out.push('error queue did not drain within 32 reads');
		return out;
	}

	function recordTransientError(contextLabel, code) {
		transientErrors++;
		if (transientErrors >= TRANSIENT_ERROR_LIMIT) {
			status = { available: false, reason: 'WebGL error during ' + contextLabel + ' (code ' + code + ')', lost: false, maxTexture: 0 };
		}
	}

	function beginGpuTimer(label) {
		if (!gpuTimerEnabled || !gpuTimerExt || !gl) return null;
		if (gpuTimerPending) {
			gl.deleteQuery(gpuTimerPending.query);
			gpuTimerPending = null;
		}
		try {
			const query = gl.createQuery();
			if (!query) return null;
			gl.beginQuery(gpuTimerExt.TIME_ELAPSED_EXT, query);
			return { query, label };
		} catch (err) {
			gpuTimerExt = null;
			return null;
		}
	}

	function endGpuTimer(token) {
		if (!token || !gpuTimerExt || !gl) return;
		try {
			gl.endQuery(gpuTimerExt.TIME_ELAPSED_EXT);
			gpuTimerPending = token;
		} catch (err) {
			gl.deleteQuery(token.query);
			gpuTimerExt = null;
		}
	}

	function collectGpuTimer() {
		if (!gpuTimerPending || !gpuTimerExt || !gl) return { status: 'none', label: '', ms: NaN };
		const available = gl.getQueryParameter(gpuTimerPending.query, gl.QUERY_RESULT_AVAILABLE);
		if (!available) return { status: 'pending', label: gpuTimerPending.label, ms: NaN };
		const disjoint = Boolean(gl.getParameter(gpuTimerExt.GPU_DISJOINT_EXT));
		const ns = disjoint ? NaN : Number(gl.getQueryParameter(gpuTimerPending.query, gl.QUERY_RESULT));
		const label = gpuTimerPending.label;
		gl.deleteQuery(gpuTimerPending.query);
		gpuTimerPending = null;
		return disjoint
			? { status: 'disjoint', label, ms: NaN }
			: { status: 'ready', label, ms: ns / 1000000 };
	}

	function waitGpuTimer(timeoutMs) {
		const limit = timeoutMs === undefined ? 2000 : timeoutMs;
		if (!gpuTimerPending || !gpuTimerExt || !gl) {
			return Promise.resolve({ available: false, disjoint: false, timeout: false, label: '', ms: NaN });
		}
		const started = nowMs();
		return new Promise(resolve => {
			function poll() {
				const res = collectGpuTimer();
				if (res.status === 'ready') {
					resolve({ available: true, disjoint: false, timeout: false, label: res.label, ms: res.ms });
					return;
				}
				if (res.status === 'disjoint') {
					resolve({ available: false, disjoint: true, timeout: false, label: res.label, ms: NaN });
					return;
				}
				if (res.status === 'none' || nowMs() - started >= limit) {
					if (gpuTimerPending && gl) {
						gl.deleteQuery(gpuTimerPending.query);
						gpuTimerPending = null;
					}
					resolve({ available: false, disjoint: false, timeout: res.status === 'pending', label: res.label, ms: NaN });
					return;
				}
				setTimeout(poll, 8);
			}
			poll();
		});
	}

	function setGpuTimerEnabled(enabled) {
		gpuTimerEnabled = Boolean(enabled);
		if (!gpuTimerEnabled && gpuTimerPending && gl) {
			gl.deleteQuery(gpuTimerPending.query);
			gpuTimerPending = null;
		}
		return Boolean(gpuTimerEnabled && gpuTimerExt);
	}

	function retainedBytes() {
		if (!gl) return 0;
		let bytes = canvasW * canvasH * 4;
		bytes += sourceCapacity * 16;
		bytes += targetW * targetH * 16;
		bytes += fftPing.length * fftPingW * fftPingH * 16;
		bytes += (fftTwiddleLen >> 1) * 16;
		kernelCache.forEach(entry => { bytes += 2 * entry.w * entry.h * 16; });
		bytes += viewSnapW * viewSnapH * 16;
		bytes += viewBodyCap * 16;
		bytes += viewZoneW * viewZoneH * 16;
		bytes += weatherW * weatherH * 4;
		return bytes;
	}

	/* ── Classic direct-sum build pass ── */

	function fillClassic(options, ax, ay) {
		if (!probe().available) return false;
		const { gridX, gridY, worldW, worldH, minX, minY, sourceX, sourceY, sourceG, count } = options;
		if (count < 1) {
			ax.fill(0);
			ay.fill(0);
			return true;
		}
		const t0 = nowMs();
		try {
			const needSrc = count * 4;
			if (sourceBuffer.length < needSrc) sourceBuffer = new Float32Array(needSrc);
			for (let i = 0; i < count; i++) {
				const k = i * 4;
				sourceBuffer[k] = sourceX[i];
				sourceBuffer[k + 1] = sourceY[i];
				sourceBuffer[k + 2] = sourceG[i];
				sourceBuffer[k + 3] = 0;
			}
			resizeSources(count);
			resizeTarget(gridX, gridY);
			const tUpload = nowMs();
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
			const timer = beginGpuTimer('classic');
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			endGpuTimer(timer);
			const tSubmit = nowMs();
			gl.readPixels(0, 0, gridX, gridY, gl.RGBA, gl.FLOAT, readBuffer);
			const err = drainError();
			if (err !== gl.NO_ERROR) {
				recordTransientError('field readback', err);
				return false;
			}
			transientErrors = 0;
			for (let i = 0, p = 0; i < ax.length; i++, p += 4) {
				ax[i] = readBuffer[p];
				ay[i] = readBuffer[p + 1];
			}
			const tEnd = nowMs();
			buildCount++;
			lastBuildUploadMs = tUpload - t0;
			lastBuildSubmitMs = tSubmit - tUpload;
			lastBuildReadbackMs = tEnd - tSubmit;
			lastBuildMs = tEnd - t0;
			return true;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false, maxTexture: 0 };
			return false;
		}
	}

	/* ── FFT build pass ── */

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
			twiddle: gl.getUniformLocation(progButterfly, 'uTwiddle'),
			stage: gl.getUniformLocation(progButterfly, 'uStage'),
			twShift: gl.getUniformLocation(progButterfly, 'uTwShift'),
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
		ensureFboDraw();
		fboKernel = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboKernel);
		if (typeof gl.drawBuffers === 'function') {
			gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}

	function makeFloatTexture(w, h) {
		const tex = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, tex);
		textureParams();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
		return tex;
	}

	function verifyFloatAttachment(tex) {
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboDraw);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			throw new Error('float render target is incomplete');
		}
	}

	function ensureFftTwiddles(maxLen) {
		if (fftTwiddleTex && fftTwiddleLen >= maxLen) return;
		const half = maxLen >> 1;
		const data = new Float32Array(half * 4);
		const step = (Math.PI * 2) / maxLen;
		for (let k = 0; k < half; k++) {
			const theta = step * k;
			data[k * 4] = Math.cos(theta);
			data[k * 4 + 1] = Math.sin(theta);
		}
		if (!fftTwiddleTex) fftTwiddleTex = gl.createTexture();
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, fftTwiddleTex);
		textureParams();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, half, 1, 0, gl.RGBA, gl.FLOAT, data);
		gl.activeTexture(gl.TEXTURE0);
		fftTwiddleLen = maxLen;
		fftTwiddleLog = Math.round(Math.log2(maxLen));
	}

	function ensureFftPing(w, h) {
		ensureReadBuffer(w * h * 4);
		ensureFftTwiddles(w > h ? w : h);
		if (fftPingW === w && fftPingH === h && fftPing.length === 4) return;
		for (let i = 0; i < fftPing.length; i++) gl.deleteTexture(fftPing[i]);
		fftPing = [];
		for (let i = 0; i < 4; i++) fftPing.push(makeFloatTexture(w, h));
		/* Check completeness once on allocation rather than per butterfly pass. */
		verifyFloatAttachment(fftPing[0]);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		fftPingW = w;
		fftPingH = h;
	}

	function bindDrawTarget(tex, w, h) {
		gl.bindFramebuffer(gl.FRAMEBUFFER, fboDraw);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
		gl.viewport(0, 0, w, h);
	}

	function runBitrev(src, dst, w, h, logLen, axis) {
		bindDrawTarget(dst, w, h);
		gl.useProgram(progBitrev);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, src);
		gl.uniform1i(locBitrev.src, 0);
		gl.uniform1i(locBitrev.logLen, logLen);
		gl.uniform1i(locBitrev.axis, axis);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	function runButterfly(src, dst, w, h, stage, axis, inverse, scale) {
		bindDrawTarget(dst, w, h);
		gl.useProgram(progButterfly);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, src);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, fftTwiddleTex);
		gl.uniform1i(locButterfly.src, 0);
		gl.uniform1i(locButterfly.twiddle, 1);
		gl.uniform1i(locButterfly.stage, stage);
		gl.uniform1i(locButterfly.twShift, fftTwiddleLog - stage);
		gl.uniform1i(locButterfly.axis, axis);
		gl.uniform1i(locButterfly.inverse, inverse ? 1 : 0);
		gl.uniform1f(locButterfly.scale, scale);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	function runAxis(textures, src, partner, w, h, len, axis, inverse) {
		const logLen = Math.round(Math.log2(len));
		let a = src;
		let b = partner;
		runBitrev(textures[a], textures[b], w, h, logLen, axis);
		let t = a;
		a = b;
		b = t;
		for (let stage = 1; stage <= logLen; stage++) {
			const scale = inverse && stage === logLen ? 1 / len : 1;
			runButterfly(textures[a], textures[b], w, h, stage, axis, inverse, scale);
			t = a;
			a = b;
			b = t;
		}
		return a;
	}

	function run2D(textures, src, partner, w, h, inverse) {
		const cur = runAxis(textures, src, partner, w, h, w, 0, inverse);
		const mate = cur === src ? partner : src;
		return runAxis(textures, cur, mate, w, h, h, 1, inverse);
	}

	function ensureKernelSpectra(gridX, gridY, worldW, worldH) {
		const key = gridX + 'x' + gridY + '@' + worldW + 'x' + worldH + '/' + FFT_SOFT;
		const cached = kernelCache.get(key);
		if (cached) {
			lastFFTKernelHit = true;
			return cached;
		}
		lastFFTKernelHit = false;
		const t = [
			makeFloatTexture(gridX, gridY),
			makeFloatTexture(gridX, gridY),
			makeFloatTexture(gridX, gridY),
			makeFloatTexture(gridX, gridY)
		];
		try {
			gl.bindFramebuffer(gl.FRAMEBUFFER, fboKernel);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t[0], 0);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t[2], 0);
			if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
				throw new Error('kernel render target is incomplete');
			}
			gl.viewport(0, 0, gridX, gridY);
			gl.useProgram(progKernel);
			gl.uniform2f(locKernel.world, worldW, worldH);
			gl.uniform2f(locKernel.cell, worldW / gridX, worldH / gridY);
			gl.uniform2i(locKernel.grid, gridX, gridY);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			/* Detach intermediates so deleted textures are freed immediately. */
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0);
			const p1 = run2D(t, 0, 1, gridX, gridY, false);
			const p2 = run2D(t, 2, 3, gridX, gridY, false);
			const entry = { w: gridX, h: gridY, t1: t[p1], t2: t[p2] };
			gl.deleteTexture(t[p1 ^ 1]);
			gl.deleteTexture(t[p2 ^ 1]);
			kernelCache.set(key, entry);
			return entry;
		} catch (error) {
			for (let i = 0; i < t.length; i++) gl.deleteTexture(t[i]);
			throw error;
		}
	}

	function runMultiply(dst, rho, spec, w, h, lanes) {
		bindDrawTarget(dst, w, h);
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

	function runPack(dst, field1, field2, w, h) {
		bindDrawTarget(dst, w, h);
		gl.useProgram(progPack);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, field1);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, field2);
		gl.uniform1i(locPack.field1, 0);
		gl.uniform1i(locPack.field2, 1);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	function unbindExtraUnits() {
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, null);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, null);
		gl.activeTexture(gl.TEXTURE0);
	}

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
		const t0 = nowMs();
		try {
			ensureFftPrograms();
			ensureFftPing(gridX, gridY);
			bindState();
			const need = n << 2;
			if (fftRho.length < need) fftRho = new Float32Array(need);
			for (let i = 0; i < n; i++) fftRho[i << 2] = rho[i];
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, fftPing[0]);
			gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gridX, gridY, gl.RGBA, gl.FLOAT, fftRho, 0);
			const tUpload = nowMs();
			const timer = beginGpuTimer('fft');
			const r = run2D(fftPing, 0, 1, gridX, gridY, false);
			const spec = ensureKernelSpectra(gridX, gridY, worldW, worldH);
			const d1 = (r + 1) & 3;
			const d2 = (r + 2) & 3;
			const d3 = (r + 3) & 3;
			runMultiply(fftPing[d1], fftPing[r], spec.t1, gridX, gridY, 2);
			runMultiply(fftPing[d2], fftPing[r], spec.t2, gridX, gridY, 1);
			const m1 = run2D(fftPing, d1, r, gridX, gridY, true);
			const m2 = run2D(fftPing, d2, d3, gridX, gridY, true);
			let pack = 0;
			while (pack === m1 || pack === m2) pack++;
			runPack(fftPing[pack], fftPing[m1], fftPing[m2], gridX, gridY);
			endGpuTimer(timer);
			const tSubmit = nowMs();
			gl.readPixels(0, 0, gridX, gridY, gl.RGBA, gl.FLOAT, readBuffer);
			unbindExtraUnits();
			const err = drainError();
			if (err !== gl.NO_ERROR) {
				recordTransientError('FFT readback', err);
				return false;
			}
			transientErrors = 0;
			for (let i = 0, p = 0; i < n; i++, p += 4) {
				ax[i] = readBuffer[p];
				ay[i] = readBuffer[p + 1];
				phi[i] = readBuffer[p + 2];
			}
			const tEnd = nowMs();
			fftBuildCount++;
			lastFFTUploadMs = tUpload - t0;
			lastFFTSubmitMs = tSubmit - tUpload;
			lastFFTReadbackMs = tEnd - tSubmit;
			lastFFTBuildMs = tEnd - t0;
			return true;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false, maxTexture: 0 };
			return false;
		}
	}

	/* ── Field / potential / magnitude view pass (0.8.11 step 5) ── */

	function ensureViewPrograms(palette) {
		if (progView) return false;
		progView = linkProgram(buildViewFragment(palette));
		locView = {
			snapTex: gl.getUniformLocation(progView, 'uSnapTex'),
			zoneTex: gl.getUniformLocation(progView, 'uZoneTex'),
			bodyTex: gl.getUniformLocation(progView, 'uBodyTex'),
			origin: gl.getUniformLocation(progView, 'uOrigin'),
			step: gl.getUniformLocation(progView, 'uStep'),
			world: gl.getUniformLocation(progView, 'uWorld'),
			snapMin: gl.getUniformLocation(progView, 'uSnapMin'),
			snapMax: gl.getUniformLocation(progView, 'uSnapMax'),
			snapCell: gl.getUniformLocation(progView, 'uSnapCell'),
			snapGrid: gl.getUniformLocation(progView, 'uSnapGrid'),
			snapMode: gl.getUniformLocation(progView, 'uSnapMode'),
			mode: gl.getUniformLocation(progView, 'uMode'),
			periodic: gl.getUniformLocation(progView, 'uPeriodic'),
			repeat: gl.getUniformLocation(progView, 'uRepeat'),
			bodyCount: gl.getUniformLocation(progView, 'uBodyCount'),
			gravityScale: gl.getUniformLocation(progView, 'uGravityScale'),
			accScale: gl.getUniformLocation(progView, 'uAccScale'),
			phiScale: gl.getUniformLocation(progView, 'uPhiScale'),
			phiOffset: gl.getUniformLocation(progView, 'uPhiOffset'),
			directMu: gl.getUniformLocation(progView, 'uDirectMu'),
			magAnchor: gl.getUniformLocation(progView, 'uMagAnchor'),
			zoneAnchor: gl.getUniformLocation(progView, 'uZoneAnchor'),
			toneLaw: gl.getUniformLocation(progView, 'uToneLaw'),
			toneParam: gl.getUniformLocation(progView, 'uToneParam')
		};
		progZone = linkProgram(FS_ZONE);
		locZone = {
			bodies: gl.getUniformLocation(progZone, 'uBodies'),
			count: gl.getUniformLocation(progZone, 'uCount'),
			world: gl.getUniformLocation(progZone, 'uWorld'),
			cell: gl.getUniformLocation(progZone, 'uCell'),
			zoneInvR2: gl.getUniformLocation(progZone, 'uZoneInvR2')
		};
		return true;
	}

	function ensureViewSnapshot(snap, periodic) {
		const key = (periodic ? 'P:' : 'C:') + snap.revision + ':' + snap.gridX + 'x' + snap.gridY;
		if (viewSnapTex && viewSnapKey === key) return false;
		const w = snap.gridX;
		const h = snap.gridY;
		const n = w * h;
		if (w > status.maxTexture || h > status.maxTexture) return null;
		const need = n * 4;
		if (viewSnapBuf.length < need) viewSnapBuf = new Float32Array(need);
		const ax = snap.ax;
		const ay = snap.ay;
		const phi = snap.phi;
		if (phi) {
			for (let i = 0, p = 0; i < n; i++, p += 4) {
				viewSnapBuf[p] = ax[i];
				viewSnapBuf[p + 1] = ay[i];
				viewSnapBuf[p + 2] = phi[i];
				viewSnapBuf[p + 3] = 0;
			}
		} else {
			for (let i = 0, p = 0; i < n; i++, p += 4) {
				viewSnapBuf[p] = ax[i];
				viewSnapBuf[p + 1] = ay[i];
				viewSnapBuf[p + 2] = 0;
				viewSnapBuf[p + 3] = 0;
			}
		}
		if (!viewSnapTex) {
			viewSnapTex = gl.createTexture();
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, viewSnapTex);
			textureParams();
		} else {
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, viewSnapTex);
		}
		if (viewSnapW !== w || viewSnapH !== h) {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, viewSnapBuf, 0);
			viewSnapW = w;
			viewSnapH = h;
		} else {
			gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, viewSnapBuf, 0);
		}
		viewSnapKey = key;
		viewSnapUploads++;
		return true;
	}

	function ensureViewBodies(bodyX, bodyY, strength, count) {
		if (count <= 0) {
			if (viewBodyCount !== 0) {
				viewBodyCount = 0;
				viewBodyRevision++;
			}
			return false;
		}
		if (count > status.maxTexture) return null;
		let same = viewBodyTex !== null && viewBodyCount === count;
		if (same) {
			for (let i = 0, k = 0; i < count; i++, k += 3) {
				if (Math.fround(bodyX[i]) !== viewBodyCache[k] ||
					Math.fround(bodyY[i]) !== viewBodyCache[k + 1] ||
					Math.fround(strength[i]) !== viewBodyCache[k + 2]) {
					same = false;
					break;
				}
			}
		}
		if (same) return false;
		const needCache = count * 3;
		if (viewBodyCache.length < needCache) viewBodyCache = new Float32Array(needCache);
		const needBuf = count * 4;
		if (viewBodyUploadBuf.length < needBuf) viewBodyUploadBuf = new Float32Array(needBuf);
		for (let i = 0, c = 0, u = 0; i < count; i++, c += 3, u += 4) {
			const x = Math.fround(bodyX[i]);
			const y = Math.fround(bodyY[i]);
			const s = Math.fround(strength[i]);
			viewBodyCache[c] = x;
			viewBodyCache[c + 1] = y;
			viewBodyCache[c + 2] = s;
			viewBodyUploadBuf[u] = x;
			viewBodyUploadBuf[u + 1] = y;
			viewBodyUploadBuf[u + 2] = s;
			viewBodyUploadBuf[u + 3] = 0;
		}
		if (!viewBodyTex) {
			viewBodyTex = gl.createTexture();
			gl.activeTexture(gl.TEXTURE2);
			gl.bindTexture(gl.TEXTURE_2D, viewBodyTex);
			textureParams();
		} else {
			gl.activeTexture(gl.TEXTURE2);
			gl.bindTexture(gl.TEXTURE_2D, viewBodyTex);
		}
		if (viewBodyCap !== count) {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, count, 1, 0, gl.RGBA, gl.FLOAT, viewBodyUploadBuf, 0);
			viewBodyCap = count;
		} else {
			gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, count, 1, gl.RGBA, gl.FLOAT, viewBodyUploadBuf, 0);
		}
		viewBodyCount = count;
		viewBodyRevision++;
		viewBodyUploads++;
		return true;
	}

	function ensurePeriodicZone(snap, bodyCount, zoneInvR2) {
		const key = viewSnapKey + ':' + viewBodyRevision + ':' + bodyCount;
		if (viewZoneTex && viewZoneKey === key) return false;
		const w = snap.gridX;
		const h = snap.gridY;
		ensureFboDraw();
		if (!viewZoneTex || viewZoneW !== w || viewZoneH !== h) {
			if (viewZoneTex) gl.deleteTexture(viewZoneTex);
			viewZoneTex = makeFloatTexture(w, h);
			verifyFloatAttachment(viewZoneTex);
			viewZoneW = w;
			viewZoneH = h;
		}
		bindDrawTarget(viewZoneTex, w, h);
		gl.useProgram(progZone);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, bodyCount > 0 && viewBodyTex ? viewBodyTex : dummyTex);
		gl.uniform1i(locZone.bodies, 2);
		gl.uniform1i(locZone.count, bodyCount);
		gl.uniform2f(locZone.world, snap.worldW, snap.worldH);
		gl.uniform2f(locZone.cell, snap.worldW / w, snap.worldH / h);
		gl.uniform1f(locZone.zoneInvR2, zoneInvR2);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
		viewZoneKey = key;
		viewZoneBuilds++;
		return true;
	}

	function renderFieldView(options, palette) {
		if (!probe().available) return null;
		const w = options.width | 0;
		const h = options.height | 0;
		if (w < 1 || h < 1 || !resizeCanvas(w, h)) return null;
		const t0 = nowMs();
		const pal = palette || DEFAULT_PALETTE;
		try {
			const compiled = ensureViewPrograms(pal);
			bindState();
			const periodic = Boolean(options.periodic);
			const mode = options.mode | 0;
			const snap = options.snap || null;
			const snapMode = snap ? (periodic ? 1 : 2) : 0;
			const bodyCount = Math.max(0, options.bodyCount | 0);
			let touchedResources = compiled;
			if (snapMode !== 0) {
				const up = ensureViewSnapshot(snap, periodic);
				if (up === null) return null;
				if (up) touchedResources = true;
			}
			const needBodies = snapMode === 0 || snapMode === 2 || (snapMode === 1 && mode === 2);
			if (needBodies) {
				const up = ensureViewBodies(options.bodyX, options.bodyY, options.strength, bodyCount);
				if (up === null) return null;
				if (up) touchedResources = true;
			}
			const tUpload = nowMs();
			if (snapMode === 1 && mode === 2) {
				if (ensurePeriodicZone(snap, bodyCount, pal.zoneInvR2)) touchedResources = true;
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, w, h);
			gl.useProgram(progView);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, snapMode !== 0 && viewSnapTex ? viewSnapTex : dummyTex);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, snapMode === 1 && mode === 2 && viewZoneTex ? viewZoneTex : dummyTex);
			gl.activeTexture(gl.TEXTURE2);
			gl.bindTexture(gl.TEXTURE_2D, needBodies && bodyCount > 0 && viewBodyTex ? viewBodyTex : dummyTex);
			gl.uniform1i(locView.snapTex, 0);
			gl.uniform1i(locView.zoneTex, 1);
			gl.uniform1i(locView.bodyTex, 2);
			gl.uniform2f(locView.origin, options.originX, options.originY);
			gl.uniform2f(locView.step, options.stepX, options.stepY);
			gl.uniform2f(locView.world, options.worldW || 1600, options.worldH || 1000);
			if (snap) {
				const minX = snap.minX || 0;
				const minY = snap.minY || 0;
				gl.uniform2f(locView.snapMin, minX, minY);
				gl.uniform2f(locView.snapMax, minX + snap.worldW, minY + snap.worldH);
				gl.uniform2f(locView.snapCell, snap.worldW / snap.gridX, snap.worldH / snap.gridY);
				gl.uniform2i(locView.snapGrid, snap.gridX, snap.gridY);
			} else {
				gl.uniform2f(locView.snapMin, 0, 0);
				gl.uniform2f(locView.snapMax, 0, 0);
				gl.uniform2f(locView.snapCell, 1, 1);
				gl.uniform2i(locView.snapGrid, 2, 2);
			}
			gl.uniform1i(locView.snapMode, snapMode);
			gl.uniform1i(locView.mode, mode);
			gl.uniform1i(locView.periodic, periodic ? 1 : 0);
			gl.uniform1i(locView.repeat, options.repeat ? 1 : 0);
			gl.uniform1i(locView.bodyCount, needBodies ? bodyCount : 0);
			const gScale = options.gravityScale;
			gl.uniform1f(locView.gravityScale, gScale);
			gl.uniform1f(locView.accScale, snapMode === 1 ? pal.mu * gScale : gScale);
			gl.uniform1f(locView.phiScale, -(pal.soft / pal.periodicStrength) * gScale);
			gl.uniform1f(locView.phiOffset, options.phiOffset || 0);
			gl.uniform1f(locView.directMu, pal.mu * gScale * (periodic ? pal.periodicStrength : 1));
			gl.uniform1f(locView.magAnchor, Math.max(1e-12, options.magAnchor || (pal.mu / pal.soft2)));
			gl.uniform1f(locView.zoneAnchor, Math.max(1e-12, options.zoneAnchor || 2));
			gl.uniform1i(locView.toneLaw, options.toneLaw === 'base' ? 0 : options.toneLaw === 'blend' ? 2 : 1);
			gl.uniform1f(locView.toneParam, Math.max(1, options.toneParam || 2));
			const timer = beginGpuTimer('view');
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			endGpuTimer(timer);
			unbindExtraUnits();
			if (touchedResources) {
				const err = drainError();
				if (err !== gl.NO_ERROR) {
					recordTransientError('view pass', err);
					return null;
				}
			}
			transientErrors = 0;
			const tEnd = nowMs();
			viewDraws++;
			lastViewUploadMs = tUpload - t0;
			lastViewSubmitMs = tEnd - tUpload;
			lastViewMs = tEnd - t0;
			return canvas;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false, maxTexture: 0 };
			return null;
		}
	}

	/* ── Space weather overlay pass (0.8.8 / 0.8.11 step 5) ── */

	function ensureWeatherProgram() {
		if (progWeather) return false;
		progWeather = linkProgram(FS_WEATHER);
		locWeather = {
			values: gl.getUniformLocation(progWeather, 'uValues'),
			size: gl.getUniformLocation(progWeather, 'uSize'),
			grid: gl.getUniformLocation(progWeather, 'uGrid'),
			contours: gl.getUniformLocation(progWeather, 'uContours'),
			fills: gl.getUniformLocation(progWeather, 'uFills[0]'),
			lines: gl.getUniformLocation(progWeather, 'uLines[0]'),
			lineWidth: gl.getUniformLocation(progWeather, 'uLineWidth')
		};
		return true;
	}

	function renderWeather(options) {
		if (!probe().available) return null;
		const cols = options.cols | 0;
		const rows = options.rows | 0;
		const w = options.width | 0;
		const h = options.height | 0;
		const texW = cols + 1;
		const texH = rows + 1;
		const values = options.values;
		if (cols < 1 || rows < 1 || w < 1 || h < 1 || !values || values.length < texW * texH) return null;
		if (texW > status.maxTexture || texH > status.maxTexture || !resizeCanvas(w, h)) return null;
		const t0 = nowMs();
		try {
			const compiled = ensureWeatherProgram();
			let uploaded = false;
			const key = String(options.key);
			if (!weatherTex || weatherW !== texW || weatherH !== texH || weatherKey !== key) {
				if (!weatherTex) {
					weatherTex = gl.createTexture();
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, weatherTex);
					textureParams();
				} else {
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, weatherTex);
				}
				if (weatherW !== texW || weatherH !== texH) {
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, texW, texH, 0, gl.RED, gl.FLOAT, values, 0);
					weatherW = texW;
					weatherH = texH;
				} else {
					gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, texW, texH, gl.RED, gl.FLOAT, values, 0);
				}
				weatherKey = key;
				weatherUploads++;
				uploaded = true;
			} else {
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, weatherTex);
			}
			const tUpload = nowMs();
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, w, h);
			bindState();
			gl.useProgram(progWeather);
			gl.uniform1i(locWeather.values, 0);
			gl.uniform2f(locWeather.size, w, h);
			gl.uniform2i(locWeather.grid, cols, rows);
			const c = options.contours;
			gl.uniform4f(locWeather.contours, c[0], c[1], c[2], c[3]);
			gl.uniform4fv(locWeather.fills, options.fills);
			gl.uniform3fv(locWeather.lines, options.lines);
			gl.uniform1f(locWeather.lineWidth, options.lineWidth || 1.2);
			const timer = beginGpuTimer('weather');
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			endGpuTimer(timer);
			if (compiled || uploaded) {
				const err = drainError();
				if (err !== gl.NO_ERROR) {
					recordTransientError('weather pass', err);
					return null;
				}
			}
			transientErrors = 0;
			const tEnd = nowMs();
			weatherDraws++;
			lastWeatherUploadMs = tUpload - t0;
			lastWeatherSubmitMs = tEnd - tUpload;
			lastWeatherMs = tEnd - t0;
			return canvas;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false, maxTexture: 0 };
			return null;
		}
	}

	function ensureFogNoiseProgram() {
		if (progFogNoise) return false;
		progFogNoise = linkProgram(FS_FOG_NOISE);
		locFogNoise = {
			step: gl.getUniformLocation(progFogNoise, 'uStep'),
			period: gl.getUniformLocation(progFogNoise, 'uPeriod'),
			lit: gl.getUniformLocation(progFogNoise, 'uLit'),
			floor: gl.getUniformLocation(progFogNoise, 'uFloor'),
			span: gl.getUniformLocation(progFogNoise, 'uSpan')
		};
		return true;
	}

	/* One full-viewport fog-noise frame (0.8.22 §8): `step` is the caller's
	 * quantized animation clock, `period` the churn cadence in steps, `lit`
	 * the probability a fresh value is a gray pixel and `floor`/`span` its
	 * 0…255 range. Returns the offscreen canvas for the same-task drawImage
	 * transfer the view and weather passes use. */
	function renderFogNoise(options) {
		if (!probe().available) return null;
		const w = options.width | 0;
		const h = options.height | 0;
		if (w < 1 || h < 1 || w > status.maxTexture || h > status.maxTexture || !resizeCanvas(w, h)) return null;
		try {
			const compiled = ensureFogNoiseProgram();
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, w, h);
			bindState();
			gl.useProgram(progFogNoise);
			gl.uniform1f(locFogNoise.step, options.step);
			gl.uniform1f(locFogNoise.period, options.period);
			gl.uniform1f(locFogNoise.lit, options.lit);
			gl.uniform1f(locFogNoise.floor, options.floor);
			gl.uniform1f(locFogNoise.span, options.span);
			const timer = beginGpuTimer('fogNoise');
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			endGpuTimer(timer);
			if (compiled) {
				const err = drainError();
				if (err !== gl.NO_ERROR) {
					recordTransientError('fog noise pass', err);
					return null;
				}
			}
			transientErrors = 0;
			noiseDraws++;
			return canvas;
		} catch (error) {
			status = { available: false, reason: String(error && error.message || error), lost: false, maxTexture: 0 };
			return null;
		}
	}

	function resetStats() {
		buildCount = 0;
		lastBuildMs = 0;
		lastBuildUploadMs = 0;
		lastBuildSubmitMs = 0;
		lastBuildReadbackMs = 0;
		fftBuildCount = 0;
		lastFFTBuildMs = 0;
		lastFFTUploadMs = 0;
		lastFFTSubmitMs = 0;
		lastFFTReadbackMs = 0;
		lastFFTKernelHit = false;
		viewDraws = 0;
		viewSnapUploads = 0;
		viewBodyUploads = 0;
		viewZoneBuilds = 0;
		lastViewMs = 0;
		lastViewUploadMs = 0;
		lastViewSubmitMs = 0;
		weatherDraws = 0;
		weatherUploads = 0;
		lastWeatherMs = 0;
		lastWeatherUploadMs = 0;
		lastWeatherSubmitMs = 0;
		noiseDraws = 0;
	}

	const GravityGPU = Object.freeze({
		DEFAULT_PALETTE,
		probe,
		status: () => ({
			available: status.available,
			reason: status.reason,
			lost: status.lost,
			maxTexture: status.maxTexture || 0,
			gpuTimerAvailable: Boolean(gpuTimerExt),
			gpuTimerEnabled,
			retainedBytes: retainedBytes(),
			buildCount,
			lastBuildMs,
			lastBuildUploadMs,
			lastBuildSubmitMs,
			lastBuildReadbackMs,
			fftBuildCount,
			lastFFTBuildMs,
			lastFFTUploadMs,
			lastFFTSubmitMs,
			lastFFTReadbackMs,
			lastFFTKernelHit,
			viewDraws,
			viewSnapUploads,
			viewBodyUploads,
			viewZoneBuilds,
			lastViewMs,
			lastViewUploadMs,
			lastViewSubmitMs,
			weatherDraws,
			weatherUploads,
			lastWeatherMs,
			lastWeatherUploadMs,
			lastWeatherSubmitMs,
			noiseDraws
		}),
		fillClassic,
		fillFFT,
		renderFieldView,
		renderWeather,
		renderFogNoise,
		setGpuTimerEnabled,
		collectGpuTimer,
		waitGpuTimer,
		drainErrors,
		reset() {
			if (gl) disposeObjects();
			else clearHandles();
			resetStats();
			transientErrors = 0;
			gpuTimerEnabled = false;
			canvas = null;
			listenersBound = false;
			status = { available: false, reason: 'reset', lost: false, maxTexture: 0 };
		},
		get supported() { return probe().available; }
	});
	if (typeof module !== 'undefined' && module.exports) module.exports = GravityGPU;
	else root.GravityGPU = GravityGPU;
})(typeof globalThis !== 'undefined' ? globalThis : this);
