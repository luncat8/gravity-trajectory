/* Gravity backdrops: three smooth per-pixel maps of the same bodies.
 *
 * field: pull direction -> hue, pull magnitude -> lightness.
 *
 * potential (gravity zones): no direction, only how much gravity sits where.
 * Every body spreads its signed gravity g (strength x world multiplier, the
 * number on its card) over a Plummer surface-density bump, so
 *   Z(x) = sum g_i / (1 + |x - b_i|^2 / ZONE_R^2)^2
 * and a lone body reads its own g at its centre. The colour follows Z:
 * negative blue (repels), near zero transparent with alpha = |Z| up to 1,
 * positive green (pulls), amber, then red from HEAVY_G 2 (a heavy planet),
 * lightening toward the heaviest. The sign is the sign of gravity, not of the
 * potential energy, so an attracting planet is green and a repelling one blue.
 *
 * magnitude: colour from the scaled true pull |a|, alpha (and the blue
 * branch) from the same signed zone law as `potential` at its fixed ZONE_R.
 *
 * tone scale (both views): an amplitude a maps to the palette tone z by
 *   m = |a| / anchor,  z = sign(a) * T(m)
 * T is the log base · span law over the log base b in 1..2:
 *   k = (b - 1) * span,   T = 2*ln(1 + k*m) / ln(1 + k)
 * with a per-view span (how many factors of the anchor stay visible: the scale
 * reads amplitudes down to anchor/span; |a| 100, zone g 20). T(0) = 0 and
 * T(1) = 2 for every base and span, so red (z 2) always sits at the anchor:
 * |a| = magAnchor px/s² for magnitude (default A_REF, the centre pull of a
 * g = 1 body) and Z = zoneAnchor g for potential (default HEAVY_G). Base 1 is
 * the linear scale 2*m; base 2 compresses about log10(span) decades below the
 * anchor. The magnitude view fades positive pixels with the same tone (alpha =
 * min(T(|a|/magAnchor), 1)), like potential always has, so the log controls
 * light up sparse rosters too. Negative gravity uses the same scale mirrored
 * from 0 (blue saturation grows with T). The far border draws four stacked log
 * bands (L2..L5) of outward samples; each band re-samples only after the view
 * centre crosses its own chunk, so distant mass holds still while you fly. */
(function (root) {
	'use strict';

	const GravityFFT = typeof module !== 'undefined' && module.exports
		? require('./gravity_fft.js')
		: root.GravityFFT;
	const EndlessWorld = typeof module !== 'undefined' && module.exports
		? require('./endless_world.js')
		: root.EndlessWorld;
	const GravitySimRef = typeof module !== 'undefined' && module.exports
		? require('./gravity_sim.js')
		: root.GravitySim;

	function getGpuBackend() {
		if (root.GravityGPU) return root.GravityGPU;
		if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
			try { return require('./gravity_gpu.js'); } catch (err) { return null; }
		}
		return null;
	}

	const MU = 400000;
	const SOFT = 60;
	const SOFT2 = 3600;
	/* the classic field path sums bodies directly, so the cap must cover the
	 * largest classic roster: the 78-planet max-distance strip (0.8.1 §2) */
	const MAX_BODIES = 96;
	const PERIODIC_BODIES = 192;
	const LOW_DIV = 4;
	const SLOW_LIMIT = 6;
	const TAU = Math.PI * 2;
	const INV_TAU = 1 / TAU;
	const SAT = 0.88;
	const L_MAX = 0.56;
	const G_REF = 40;
	const G_KNEE = Math.pow(G_REF, 1.5);
	/* the card's heavy line: the zone palette is solid red from here */
	const HEAVY_G = 2;
	/* spread radius, 1.5x the sim's softening: neighbouring planets (>= 165 px
	 * apart) blend into one zone while a light planet stays its own */
	const ZONE_R = 90;
	const ZONE_INV_R2 = 1 / (ZONE_R * ZONE_R);
	/* pure green up to here, amber halfway to HEAVY_G, red from HEAVY_G, then
	 * red lightens toward HOT so the heaviest ground still has a gradient */
	const ZONE_GREEN_END = 1;
	const ZONE_HOT_END = 5;
	/* legend stops per unit of Z: the corners at 0, +-1 and HEAVY_G land on a stop */
	const LEGEND_PER_UNIT = 8;
	const ZONE_NEGATIVE = [42, 116, 255];
	const ZONE_POSITIVE = [72, 235, 139];
	const ZONE_AMBER = [255, 206, 72];
	const ZONE_HEAVY = [255, 72, 56];
	const ZONE_HOT = [255, 128, 108];
	const MODE_POTENTIAL = 'potential';
	const MODE_MAGNITUDE = 'magnitude';
	const A_REF = MU / SOFT2;
	/* the tone scale: log base b (1..2) + per-view span + the two red anchors */
	const TONE_BASE_DEF = 2;
	const TONE_BASE_MIN = 1;
	const TONE_BASE_MAX = 2;
	const TONE_SPAN_MIN = 2;
	const TONE_SPAN_MAX = 1000;
	const TONE_SPAN_MAG_DEF = 100;
	const TONE_SPAN_ZONE_DEF = 20;
	const MAG_ANCHOR_MIN = 1;
	const MAG_ANCHOR_MAX = 10000;
	const ZONE_ANCHOR_MIN = 0.25;
	const ZONE_ANCHOR_MAX = 8;
	const ZONE_ANCHOR_DEF = 2;
	const MAG_DIV = 8;
	const ENDLESS_MAG_DIV = 16;
	const MAG_TICKS = [0.1, 0.5, 1, 2, 5];
	const MAG_LEGEND_TICKS = [1, 2, 5];
	const BORDER_CSS = 0.05;
	const STATION_CSS = 128;
	/* four stacked far-border bands L2..L5 (L1 is the map itself): band k
	 * samples BORDER_D0 * BORDER_DG^k world px outward from the screen edge,
	 * so one outer band represents BORDER_DG times more space than the band
	 * inside it — a log-scaled distance scale. Endless queries load coarser
	 * with the band (BORDER_TOL), so the outer bands read the hierarchy's
	 * aggregated single objects (its real load levels), and a band only
	 * re-samples after the view centre crosses BORDER_CHUNK of its distance:
	 * outer bands essentially never update while flying. */
	const BORDER_LEVELS = 4;
	const BORDER_D0 = 2048;
	const BORDER_DG = 4;
	const BORDER_TOL = [16, 64, 256, 1024];
	const BORDER_CHUNK = 0.1;
	const BORDER_MIN_TONE = 0.1;

	/* the tone setup shared by both views: the log base compresses amplitude
	 * into the palette, the anchors set which real value reads red (z 2) */
	let toneBase = TONE_BASE_DEF;
	let toneSpanMag = TONE_SPAN_MAG_DEF;
	let toneSpanZone = TONE_SPAN_ZONE_DEF;
	let magAnchor = A_REF;
	let zoneAnchor = ZONE_ANCHOR_DEF;
	let toneRev = 0;
	const BASE_R = 2;
	const BASE_G = 6;
	const BASE_B = 12;

	/* Shared palette table passed to GravityGPU so the WebGL2 view pass matches
	 * the WebGL1 shader, CPU raster and CSS legend from one source of truth. */
	const PALETTE = Object.freeze({
		mu: MU,
		soft: SOFT,
		soft2: SOFT2,
		periodicStrength: GravityFFT ? GravityFFT.PERIODIC_STRENGTH : 0.5,
		sat: SAT,
		lMax: L_MAX,
		gKnee: G_KNEE,
		zoneInvR2: ZONE_INV_R2,
		zoneGreenEnd: ZONE_GREEN_END,
		heavyG: HEAVY_G,
		zoneHotEnd: ZONE_HOT_END,
		base: Object.freeze([BASE_R, BASE_G, BASE_B]),
		negative: Object.freeze(ZONE_NEGATIVE.slice()),
		positive: Object.freeze(ZONE_POSITIVE.slice()),
		amber: Object.freeze(ZONE_AMBER.slice()),
		heavy: Object.freeze(ZONE_HEAVY.slice()),
		hot: Object.freeze(ZONE_HOT.slice())
	});

	const KERN_SHIFT = 6;
	const KERN_STEP = 1 << KERN_SHIFT;
	const KERN_N = 131072;
	const HUE_MASK = 1023;
	const HUE_N = HUE_MASK + 1;
	const L_N = 8192;
	const L_G2_STEP = 2;

	const VERT_SRC = [
		'attribute vec2 aPos;',
		'void main() {',
		'	gl_Position = vec4(aPos, 0.0, 1.0);',
		'}'
	].join('\n');

	/* GLSL literals come from the JS palette, so shader, raster and legend share one table */
	function glslFloat(v) {
		return Number.isInteger(v) ? v.toFixed(1) : String(v);
	}

	function glslVec3(rgb) {
		return 'vec3(' + glslFloat(rgb[0] / 255) + ', ' + glslFloat(rgb[1] / 255) + ', ' +
			glslFloat(rgb[2] / 255) + ')';
	}

	const FRAG_SRC = [
		'#ifdef GL_FRAGMENT_PRECISION_HIGH',
		'precision highp float;',
		'#else',
		'precision mediump float;',
		'#endif',
		'uniform vec2 uOrigin;',
		'uniform vec2 uStep;',
		'uniform int uCount;',
		'uniform int uMode;',
		'uniform float uMagAnchor;',
		'uniform float uZoneAnchor;',
		'uniform float uToneBase;',
		'uniform float uToneSpan;',
		'uniform vec3 uBodies[' + MAX_BODIES + '];',
		'const float SOFT2 = 3600.0;',
		'const float INV_TAU = 0.15915494309189535;',
		'const float L_MAX = 0.56;',
		'const float G_KNEE = 252.98221281347034;',
		'const float SAT = 0.88;',
		'const vec3 BASE = vec3(2.0 / 255.0, 6.0 / 255.0, 12.0 / 255.0);',
		/* the weights are MU * g, the zone map wants g */
		'const float INV_MU = ' + glslFloat(1 / MU) + ';',
		'const float ZONE_INV_R2 = ' + glslFloat(ZONE_INV_R2) + ';',
		'const float ZONE_GREEN_END = ' + glslFloat(ZONE_GREEN_END) + ';',
		'const float ZONE_HOT_END = ' + glslFloat(ZONE_HOT_END) + ';',
		'const float HEAVY_G = ' + glslFloat(HEAVY_G) + ';',
		'const vec3 NEGATIVE = ' + glslVec3(ZONE_NEGATIVE) + ';',
		'const vec3 POSITIVE = ' + glslVec3(ZONE_POSITIVE) + ';',
		'const vec3 AMBER = ' + glslVec3(ZONE_AMBER) + ';',
		'const vec3 HEAVY = ' + glslVec3(ZONE_HEAVY) + ';',
		'const vec3 HOT = ' + glslVec3(ZONE_HOT) + ';',
		'vec3 hsl2rgb(float h, float s, float l) {',
		'\tvec3 u = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);',
		'\tfloat c = (1.0 - abs(2.0 * l - 1.0)) * s;',
		'\treturn (u - 0.5) * c + l;',
		'}',
		/* sampleZone() written in GLSL */
		'vec3 zoneColour(float zone) {',
		'\tif (zone < 0.0) return NEGATIVE;',
		'\tfloat heat = smoothstep(ZONE_GREEN_END, HEAVY_G, zone);',
		'\tvec3 warm = mix(mix(POSITIVE, AMBER, min(2.0 * heat, 1.0)), HEAVY, max(2.0 * heat - 1.0, 0.0));',
		'\treturn mix(warm, HOT, smoothstep(HEAVY_G, ZONE_HOT_END, zone));',
		'}',
		/* the shared tone scale: the law compresses amplitude into the palette,
		 * T(0) = 0 and T(1) = 2 for every base and span */
		'float toneScale(float m) {',
		'\tif (m <= 0.0) return 0.0;',
		'\tfloat p = max(uToneBase, 1.0);',
		'\tfloat k = (p - 1.0) * uToneSpan;',
		'\tif (k <= 0.0) return 2.0 * m;',
		'\treturn 2.0 * log(1.0 + k * m) / log(1.0 + k);',
		'}',
		'float toneZone(float zone) {',
		'\tfloat t = toneScale(abs(zone) / uZoneAnchor);',
		'\treturn zone < 0.0 ? -t : t;',
		'}',
		'void main() {',
		'\tvec2 w = uOrigin + gl_FragCoord.xy * uStep;',
		'\tfloat zone = 0.0;',
		'\tif (uMode == 1 || uMode == 2) {',
		'\t\tfor (int i = 0; i < ' + MAX_BODIES + '; i++) {',
		'\t\t\tif (i >= uCount) break;',
		'\t\t\tvec3 b = uBodies[i];',
		'\t\t\tvec2 d = b.xy - w;',
		'\t\t\tfloat t = 1.0 / (1.0 + dot(d, d) * ZONE_INV_R2);',
		'\t\t\tzone += b.z * t * t;',
		'\t\t}',
		'\t\tzone *= INV_MU;',
		/* the canvas is premultiplied: colour scaled by its own alpha */
		'\t\tif (uMode == 1) {',
		'\t\t\tfloat zt = toneZone(zone);',
		'\t\t\tfloat alpha = min(abs(zt), 1.0);',
		'\t\t\tgl_FragColor = vec4(zoneColour(zt) * alpha, alpha);',
		'\t\t\treturn;',
		'\t\t}',
		'\t}',
		'\tvec2 acc = vec2(0.0);',
		'\tfor (int i = 0; i < ' + MAX_BODIES + '; i++) {',
		'\t\tif (i >= uCount) break;',
		'\t\tvec3 b = uBodies[i];',
		'\t\tvec2 d = b.xy - w;',
		'\t\tfloat r2 = dot(d, d) + SOFT2;',
		'\t\tfloat inv = inversesqrt(r2);',
		'\t\tacc += d * (b.z * inv * inv * inv);',
		'\t}',
		'\tfloat g2 = dot(acc, acc);',
		'\tif (uMode == 2) {',
		'\t\tfloat magnitude = sqrt(g2);',
		'\t\tfloat zt = zone < 0.0 ? toneZone(zone) : toneScale(magnitude / uMagAnchor);',
		'\t\tfloat alpha = zone < 0.0 ? min(-zt, 1.0) : min(zt, 1.0);',
		'\t\tgl_FragColor = vec4(zoneColour(zt) * alpha, alpha);',
		'\t\treturn;',
		'\t}',
		'\tif (g2 <= 1e-12) {',
		'\t\tgl_FragColor = vec4(BASE, 1.0);',
		'\t\treturn;',
		'\t}',
		'\tfloat g = sqrt(g2);',
		'\tfloat g15 = g * sqrt(g);',
		'\tfloat l = L_MAX * g15 / (g15 + G_KNEE);',
		'\tfloat h = fract(atan(acc.y, acc.x) * INV_TAU);',
		'\tfloat fade = max(0.0, 1.0 - 2.0 * l);',
		'\tgl_FragColor = vec4(clamp(hsl2rgb(h, SAT, l) + BASE * fade, 0.0, 1.0), 1.0);',
		'}'
	].join('\n');

	let tables = null;

	function hueUnit(h6) {
		const t = ((h6 % 6) + 6) % 6;
		const v = Math.abs(t - 3) - 1;
		return v < 0 ? 0 : v > 1 ? 1 : v;
	}

	function clampByte(v) {
		const n = Math.round(v);
		return n < 0 ? 0 : n > 255 ? 255 : n;
	}

	/* reference mapping for tests and probes: direction -> hue [0,1), |g| -> light */
	function sampleColor(ax, ay, out) {
		const g2 = ax * ax + ay * ay;
		if (g2 <= 1e-12) {
			out.hue = 0;
			out.light = 0;
			out.r = BASE_R;
			out.g = BASE_G;
			out.b = BASE_B;
			return out;
		}
		const mag = Math.sqrt(g2);
		const g15 = mag * Math.sqrt(mag);
		const light = L_MAX * g15 / (g15 + G_KNEE);
		const raw = Math.atan2(ay, ax) * INV_TAU;
		const hue = raw - Math.floor(raw);
		const c = (1 - Math.abs(2 * light - 1)) * SAT;
		const m = light - 0.5 * c;
		const fade = light < 0.5 ? 1 - 2 * light : 0;
		out.hue = hue;
		out.light = light;
		out.r = clampByte((hueUnit(hue * 6) * c + m) * 255 + BASE_R * fade);
		out.g = clampByte((hueUnit(hue * 6 + 4) * c + m) * 255 + BASE_G * fade);
		out.b = clampByte((hueUnit(hue * 6 + 2) * c + m) * 255 + BASE_B * fade);
		return out;
	}

	function smooth01(t) {
		if (!(t > 0)) return 0;
		return t >= 1 ? 1 : t * t * (3 - 2 * t);
	}

	function lerp(a, b, t) {
		return a + (b - a) * t;
	}

	function zoneChannel(c, toAmber, toHeavy, hot) {
		const warm = lerp(lerp(ZONE_POSITIVE[c], ZONE_AMBER[c], toAmber), ZONE_HEAVY[c], toHeavy);
		return clampByte(lerp(warm, ZONE_HOT[c], hot));
	}

	/* reference zone palette for the 2D fallback, the legend and the tests: the
	 * shader's zoneColour() and alpha written out. Straight alpha, `a` in bytes. */
	function sampleZone(zone, out) {
		const m = zone < 0 ? -zone : zone;
		out.zone = zone;
		out.alpha = m < 1 ? m : 1;
		out.a = clampByte(out.alpha * 255);
		if (zone < 0) {
			out.r = ZONE_NEGATIVE[0];
			out.g = ZONE_NEGATIVE[1];
			out.b = ZONE_NEGATIVE[2];
			return out;
		}
		const heat = smooth01((zone - ZONE_GREEN_END) / (HEAVY_G - ZONE_GREEN_END));
		const toAmber = heat < 0.5 ? 2 * heat : 1;
		const toHeavy = heat > 0.5 ? 2 * heat - 1 : 0;
		const hot = smooth01((zone - HEAVY_G) / (ZONE_HOT_END - HEAVY_G));
		out.r = zoneChannel(0, toAmber, toHeavy, hot);
		out.g = zoneChannel(1, toAmber, toHeavy, hot);
		out.b = zoneChannel(2, toAmber, toHeavy, hot);
		return out;
	}

	/* exact Z at a world point: what the raster and the shader are tested against;
	 * on a periodic torus, returns mean-zero periodic Plummer potential scaled so
	 * attraction is positive (green -> red) and repulsion negative (blue) */
	function zoneAt(sim, x, y) {
		if (sim && sim.periodic && GravityFFT) {
			const worldW = sim.worldW || 1600;
			const worldH = sim.worldH || 1000;
			if (sim.fieldStatic && typeof sim.ensurePeriodicGrid === 'function') {
				const snap = sim.ensurePeriodicGrid();
				return -snap.samplePhi(x, y, sim.gravityScale) *
					(SOFT / (MU * GravityFFT.PERIODIC_STRENGTH));
			}
			const cap = sim.bodyCount < PERIODIC_BODIES ? sim.bodyCount : PERIODIC_BODIES;
			const mean = GravityFFT.unitPhiMean(worldW, worldH);
			let raw = 0;
			let totalS = 0;
			for (let i = 0; i < cap; i++) {
				const s = sim.strength[i];
				if (s === 0) continue;
				totalS += s;
				const dx = GravityFFT.minImage(sim.bodyX[i] - x, worldW);
				const dy = GravityFFT.minImage(sim.bodyY[i] - y, worldH);
				raw += s / Math.sqrt(dx * dx + dy * dy + SOFT2);
			}
			return sim.gravityScale * SOFT * (raw - mean * totalS);
		}
		const count = sim.bodyCount < MAX_BODIES ? sim.bodyCount : MAX_BODIES;
		let zone = 0;
		for (let i = 0; i < count; i++) {
			const dx = sim.bodyX[i] - x;
			const dy = sim.bodyY[i] - y;
			const t = 1 / (1 + (dx * dx + dy * dy) * ZONE_INV_R2);
			zone += sim.gravityScale * sim.strength[i] * t * t;
		}
		return zone;
	}

	/* CSS gradient of the palette over [zMin, zMax] for the legend key; CSS blends
	 * rgba stops premultiplied, as the canvas does */
	function legendGradient(zMin, zMax) {
		const steps = Math.ceil((zMax - zMin) * LEGEND_PER_UNIT);
		const c = { zone: 0, alpha: 0, a: 0, r: 0, g: 0, b: 0 };
		let css = 'linear-gradient(90deg';
		for (let i = 0; i <= steps; i++) {
			const f = i / steps;
			sampleZone(zMin + (zMax - zMin) * f, c);
			css += ', rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + c.alpha.toFixed(3) + ') ' +
				(f * 100).toFixed(2) + '%';
		}
		return css + ')';
	}

	function ensureTables() {
		if (tables !== null) return tables;
		const kern = new Float32Array(KERN_N);
		for (let i = 0; i < KERN_N; i++) {
			const r2 = (i + 0.5) * KERN_STEP + SOFT2;
			const inv = 1 / Math.sqrt(r2);
			kern[i] = inv / r2;
		}
		const hueR = new Float32Array(HUE_N);
		const hueG = new Float32Array(HUE_N);
		const hueB = new Float32Array(HUE_N);
		for (let i = 0; i < HUE_N; i++) {
			const h6 = (i / HUE_N) * 6;
			hueR[i] = hueUnit(h6);
			hueG[i] = hueUnit(h6 + 4);
			hueB[i] = hueUnit(h6 + 2);
		}
		const lC = new Float32Array(L_N);
		const lMR = new Float32Array(L_N);
		const lMG = new Float32Array(L_N);
		const lMB = new Float32Array(L_N);
		for (let i = 0; i < L_N; i++) {
			const g = Math.sqrt(i * L_G2_STEP);
			const g15 = g * Math.sqrt(g);
			const l = L_MAX * g15 / (g15 + G_KNEE);
			const c = (1 - Math.abs(2 * l - 1)) * SAT;
			const m = (l - 0.5 * c) * 255;
			const fade = l < 0.5 ? 1 - 2 * l : 0;
			lC[i] = c * 255;
			lMR[i] = m + BASE_R * fade;
			lMG[i] = m + BASE_G * fade;
			lMB[i] = m + BASE_B * fade;
		}
		tables = { kern, hueR, hueG, hueB, lC, lMR, lMG, lMB };
		return tables;
	}

	/* octant minimax atan2 index in [0, HUE_N) with <0.15 deg max error, zero trig */
	function hueIndex(ax, ay) {
		const x = ax < 0 ? -ax : ax;
		const y = ay < 0 ? -ay : ay;
		let a;
		if (x >= y) {
			const q = y / x;
			a = q * (0.125 + 0.04345 * (1 - q));
		} else {
			const q = x / y;
			a = 0.25 - q * (0.125 + 0.04345 * (1 - q));
		}
		if (ax < 0) a = 0.5 - a;
		if (ay < 0) a = 1 - a;
		return (a * HUE_N) & HUE_MASK;
	}

	/* the zone map row by row: Z summed over the bodies on the per-column dx^2 table */
	function rasterizeZones(pixels, w, h, sim, count, scratch, oy, sy) {
		const row = scratch.zoneRow;
		const colour = scratch.zoneColour;
		const dx2Tab = scratch.dx2Tab;
		const by = sim.bodyY;
		const str = sim.strength;
		let p = 0;
		for (let y = 0; y < h; y++) {
			const wy = oy + y * sy;
			row.fill(0, 0, w);
			for (let i = 0; i < count; i++) {
				const weight = sim.gravityScale * str[i];
				if (weight === 0) continue;
				const dy = by[i] - wy;
				const dy2 = dy * dy;
				const base = i * w;
				for (let x = 0; x < w; x++) {
					const t = 1 / (1 + (dx2Tab[base + x] + dy2) * ZONE_INV_R2);
					row[x] += weight * t * t;
				}
			}
			for (let x = 0; x < w; x++) {
				sampleZone(toneZone(row[x]), colour);
				pixels[p] = colour.r;
				pixels[p + 1] = colour.g;
				pixels[p + 2] = colour.b;
				pixels[p + 3] = colour.a;
				p += 4;
			}
		}
	}


	/* amplitude -> palette tone z, the log base · span law: k = (base − 1)·span,
	 * T(0) = 0, T(1) = 2 for every base and span, so the red anchor holds at m = 1;
	 * base 1 is the linear limit 2*m */
	function toneScale(m, base, span) {
		if (!(m > 0)) return 0;
		const k = (Math.max(base, 1) - 1) * span;
		if (k <= 0) return 2 * m;
		return 2 * Math.log1p(k * m) / Math.log1p(k);
	}

	/* palette tone z -> amplitude ratio m, for the legend's real-value ticks */
	function toneScaleInv(z, base, span) {
		if (!(z > 0)) return 0;
		const k = (Math.max(base, 1) - 1) * span;
		if (k <= 0) return z / 2;
		return (Math.pow(1 + k, z / 2) - 1) / k;
	}

	/* signed zone sum -> signed palette tone (potential view and the blue
	 * branch): negative gravity rides the same scale mirrored from 0 */
	function toneZone(zone) {
		const t = toneScale(Math.abs(zone) / zoneAnchor, toneBase, toneSpanZone);
		return zone < 0 ? -t : t;
	}

	/* pull magnitude |a| -> palette tone (magnitude view colour and alpha) */
	function tonePull(mag) {
		return toneScale(mag / magAnchor, toneBase, toneSpanMag);
	}

	function toneSetup() {
		return { base: toneBase, spanMag: toneSpanMag, spanZone: toneSpanZone, magAnchor: magAnchor, zoneAnchor: zoneAnchor };
	}

	function setToneSetup(base, spanMag, spanZone, nextMag, nextZone) {
		let changed = false;
		const b = Number(base);
		if (b >= TONE_BASE_MIN && b <= TONE_BASE_MAX && b !== toneBase) { toneBase = b; changed = true; }
		const sm = Number(spanMag);
		if (sm >= TONE_SPAN_MIN && sm <= TONE_SPAN_MAX && sm !== toneSpanMag) { toneSpanMag = sm; changed = true; }
		const sz = Number(spanZone);
		if (sz >= TONE_SPAN_MIN && sz <= TONE_SPAN_MAX && sz !== toneSpanZone) { toneSpanZone = sz; changed = true; }
		const am = Number(nextMag);
		if (am >= MAG_ANCHOR_MIN && am <= MAG_ANCHOR_MAX && am !== magAnchor) { magAnchor = am; changed = true; }
		const az = Number(nextZone);
		if (az >= ZONE_ANCHOR_MIN && az <= ZONE_ANCHOR_MAX && az !== zoneAnchor) { zoneAnchor = az; changed = true; }
		if (changed) toneRev++;
		return changed;
	}

	function sliderAt(position, min, max) {
		const t = Math.max(0, Math.min(1, position / 1000));
		return min + t * (max - min);
	}

	function sliderPosition(value, min, max) {
		return 1000 * Math.max(0, Math.min(1, (value - min) / (max - min)));
	}

	function toneBaseAt(position) {
		return sliderAt(position, TONE_BASE_MIN, TONE_BASE_MAX);
	}

	function toneBasePosition(base) {
		return sliderPosition(base, TONE_BASE_MIN, TONE_BASE_MAX);
	}

	/* the span slider is log-mapped 2..1000 so equal travel multiplies */
	function toneSpanAt(position) {
		const t = Math.max(0, Math.min(1, position / 1000));
		return Math.exp(Math.log(TONE_SPAN_MIN) + t * (Math.log(TONE_SPAN_MAX) - Math.log(TONE_SPAN_MIN)));
	}

	function toneSpanPosition(span) {
		return 1000 * Math.max(0, Math.min(1,
			Math.log(Math.max(TONE_SPAN_MIN, Math.min(TONE_SPAN_MAX, span)) / TONE_SPAN_MIN) /
			(Math.log(TONE_SPAN_MAX) - Math.log(TONE_SPAN_MIN))));
	}

	/* the |a| anchor slider is log-mapped: equal slider travel multiplies */
	function magAnchorAt(position) {
		const t = Math.max(0, Math.min(1, position / 1000));
		return Math.exp(Math.log(MAG_ANCHOR_MIN) + t * (Math.log(MAG_ANCHOR_MAX) - Math.log(MAG_ANCHOR_MIN)));
	}

	function magAnchorPosition(anchor) {
		return 1000 * Math.max(0, Math.min(1,
			Math.log(Math.max(MAG_ANCHOR_MIN, Math.min(MAG_ANCHOR_MAX, anchor)) / MAG_ANCHOR_MIN) /
			(Math.log(MAG_ANCHOR_MAX) - Math.log(MAG_ANCHOR_MIN))));
	}

	function zoneAnchorAt(position) {
		return sliderAt(position, ZONE_ANCHOR_MIN, ZONE_ANCHOR_MAX);
	}

	function zoneAnchorPosition(anchor) {
		return sliderPosition(anchor, ZONE_ANCHOR_MIN, ZONE_ANCHOR_MAX);
	}


	function ensureMagnitudeScratch(scratch, gw, gh, bodyCap) {
		if (gw > scratch.cap || bodyCap > scratch.bodies) {
			scratch = makeScratch(Math.max(gw, scratch.cap), Math.max(bodyCap, scratch.bodies));
		}
		if (scratch.magW !== gw || scratch.magH !== gh) {
			scratch.magW = gw;
			scratch.magH = gh;
			scratch.magZ = new Float64Array(gw * gh);
			scratch.magAx = new Float64Array(gw * gh);
			scratch.magAy = new Float64Array(gw * gh);
			scratch.magDxTab = new Float64Array(scratch.bodies * gw);
			scratch.magDx2Tab = new Float64Array(scratch.bodies * gw);
		}
		return scratch;
	}

	function rasterizeMagnitude(pixels, w, h, sim, view, cssW, cssH, scratch, premultiply) {
		const div = sim.endless ? ENDLESS_MAG_DIV : MAG_DIV;
		const gw = Math.ceil(cssW / div) + 1;
		const gh = Math.ceil(cssH / div) + 1;
		const cap = sim.periodic ? PERIODIC_BODIES : MAX_BODIES;
		const count = sim.bodyCount < cap ? sim.bodyCount : cap;
		scratch = ensureMagnitudeScratch(scratch, gw, gh, cap);
		const nodes = gw * gh;
		const z = scratch.magZ;
		const ax = scratch.magAx;
		const ay = scratch.magAy;
		const dxTab = scratch.magDxTab;
		const dx2Tab = scratch.magDx2Tab;
		const worldW = sim.worldW || 1600;
		const worldH = sim.worldH || 1000;
		const periodic = Boolean(sim.periodic && GravityFFT);
		/* the signed zone keeps the shared fixed spread (ZONE_R): the adaptive
		 * radius was the in-flight flicker source and is gone by design */
		const invZoneR2 = ZONE_INV_R2;
		const magMu = MU * sim.gravityScale * (periodic ? GravityFFT.PERIODIC_STRENGTH : 1);
		const bx = sim.bodyX;
		const by = sim.bodyY;
		const strengths = sim.strength;
		const kernel = ensureTables().kern;
		let precalc = null;
		let fft = null;
		if (!periodic && !sim.endless && typeof sim.precalcGrid === 'function') precalc = sim.precalcGrid();
		if (periodic && sim.fieldStatic && typeof sim.ensurePeriodicGrid === 'function') fft = sim.ensurePeriodicGrid();
		const accSample = scratch.accSample || (scratch.accSample = { ax: 0, ay: 0 });

		for (let i = 0; i < count; i++) {
			const body = i * gw;
			for (let gx = 0; gx < gw; gx++) {
				const sx = gx * div;
				let dx = (bx[i] - (sx - view.offX) / view.scale);
				if (periodic) dx = GravityFFT.minImage(dx, worldW);
				if (periodic && Math.abs(dx) === worldW * 0.5) dx = 0;
				dxTab[body + gx] = dx;
				dx2Tab[body + gx] = dx * dx;
			}
		}
		z.fill(0, 0, nodes);
		ax.fill(0, 0, nodes);
		ay.fill(0, 0, nodes);
		const useSnapshot = Boolean(precalc || fft);
		for (let i = 0; i < count; i++) {
			const strength = strengths[i];
			if (strength === 0) continue;
			const zoneWeight = sim.gravityScale * strength;
			const forceWeight = magMu * strength;
			const body = i * gw;
			for (let gy = 0; gy < gh; gy++) {
				const sy = gy * div;
				let dy = by[i] - (sy - view.offY) / view.scale;
				if (periodic) dy = GravityFFT.minImage(dy, worldH);
				if (periodic && Math.abs(dy) === worldH * 0.5) dy = 0;
				const dy2 = dy * dy;
				const row = gy * gw;
				for (let gx = 0; gx < gw; gx++) {
					const n = row + gx;
					const dx = dxTab[body + gx];
					const r2 = dx2Tab[body + gx] + dy2;
					const bump = 1 / (1 + r2 * invZoneR2);
					z[n] += zoneWeight * bump * bump;
					if (useSnapshot) continue;
					const inv3 = r2 < KERN_N * KERN_STEP
						? kernel[r2 >> KERN_SHIFT] : 1 / ((r2 + SOFT2) * Math.sqrt(r2 + SOFT2));
					ax[n] += dx * forceWeight * inv3;
					ay[n] += dy * forceWeight * inv3;
				}
			}
		}
		const sx = cssW / w;
		const sy = cssH / h;
		const col = scratch.zoneColour;
		let p = 0;
		for (let py = 0; py < h; py++) {
			const screenY = (py + 0.5) * sy;
			const fy0 = screenY / div;
			const iy = Math.max(0, Math.min(gh - 2, Math.floor(fy0)));
			const fy = Math.max(0, Math.min(1, fy0 - iy));
			for (let px = 0; px < w; px++) {
				const screenX = (px + 0.5) * sx;
				const wx = (screenX - view.offX) / view.scale;
				const wy = (screenY - view.offY) / view.scale;
				if (periodic && view.cameraMode !== 'fft' &&
					(wx < 0 || wx >= worldW || wy < 0 || wy >= worldH)) {
					pixels[p] = 0; pixels[p + 1] = 0; pixels[p + 2] = 0; pixels[p + 3] = 0;
					p += 4;
					continue;
				}
				const fx0 = screenX / div;
				const ix = Math.max(0, Math.min(gw - 2, Math.floor(fx0)));
				const fx = Math.max(0, Math.min(1, fx0 - ix));
				const a = iy * gw + ix;
				const b = a + 1;
				const c = a + gw;
				const d = c + 1;
				const topZ = z[a] + (z[b] - z[a]) * fx;
				const zone = topZ + ((z[c] + (z[d] - z[c]) * fx) - topZ) * fy;
				if (zone < 0) {
					sampleZone(toneZone(zone), col);
				} else {
					if (fft) fft.sample(wx, wy, sim.gravityScale, accSample);
					else if (precalc) precalc.sample(wx, wy, sim.gravityScale, accSample);
					else {
						const fxCell = fx0;
						const topX = ax[a] + (ax[b] - ax[a]) * (fxCell - ix);
						const botX = ax[c] + (ax[d] - ax[c]) * (fxCell - ix);
						const topY = ay[a] + (ay[b] - ay[a]) * (fxCell - ix);
						const botY = ay[c] + (ay[d] - ay[c]) * (fxCell - ix);
						accSample.ax = topX + (botX - topX) * fy;
						accSample.ay = topY + (botY - topY) * fy;
					}
					const magnitude = Math.sqrt(accSample.ax * accSample.ax + accSample.ay * accSample.ay);
					const zt = tonePull(magnitude);
					sampleZone(zt, col);
					/* alpha rides the tone like the potential view, so the log
					 * controls light up sparse rosters instead of only recolouring
					 * zones that are already opaque */
					col.alpha = Math.min(zt, 1);
					col.a = clampByte(col.alpha * 255);
				}
				if (premultiply) {
					pixels[p] = clampByte(col.r * col.alpha);
					pixels[p + 1] = clampByte(col.g * col.alpha);
					pixels[p + 2] = clampByte(col.b * col.alpha);
				} else {
					pixels[p] = col.r; pixels[p + 1] = col.g; pixels[p + 2] = col.b;
				}
				pixels[p + 3] = col.a;
				p += 4;
			}
		}
		return scratch;
	}

	/* fills a straight-alpha RGBA Uint8ClampedArray (w x h) for tests and the 1/4-res 2D
	 * fallback; the field is opaque, the zone map transparent where Z is near 0 */
	function rasterize2D(pixels, w, h, sim, view, cssW, cssH, scratch, mode) {
		if (mode === MODE_MAGNITUDE) {
			rasterizeMagnitude(pixels, w, h, sim, view, cssW, cssH, scratch, false);
			return;
		}
		const lut = ensureTables();
		const kern = lut.kern;
		const hueR = lut.hueR;
		const hueG = lut.hueG;
		const hueB = lut.hueB;
		const lC = lut.lC;
		const lMR = lut.lMR;
		const lMG = lut.lMG;
		const lMB = lut.lMB;
		const axRow = scratch.axRow;
		const ayRow = scratch.ayRow;
		const dxTab = scratch.dxTab;
		const dx2Tab = scratch.dx2Tab;
		const count = sim.bodyCount < MAX_BODIES ? sim.bodyCount : MAX_BODIES;
		const mu = MU * sim.gravityScale;
		const bx = sim.bodyX;
		const by = sim.bodyY;
		const str = sim.strength;
		const sx = (cssW / w) / view.scale;
		const sy = (cssH / h) / view.scale;
		const ox = (0.5 * (cssW / w) - view.offX) / view.scale;
		const oy = (0.5 * (cssH / h) - view.offY) / view.scale;

		for (let i = 0; i < count; i++) {
			const base = i * w;
			const px = bx[i];
			for (let x = 0; x < w; x++) {
				const dx = px - (ox + x * sx);
				dxTab[base + x] = dx;
				dx2Tab[base + x] = dx * dx;
			}
		}

		if (mode === MODE_POTENTIAL) {
			rasterizeZones(pixels, w, h, sim, count, scratch, oy, sy);
			return;
		}

		let p = 0;
		for (let y = 0; y < h; y++) {
			const wy = oy + y * sy;
			axRow.fill(0, 0, w);
			ayRow.fill(0, 0, w);
			for (let i = 0; i < count; i++) {
				const ms = mu * str[i];
				if (ms === 0) continue;
				const dy = by[i] - wy;
				const dy2 = dy * dy;
				const dym = dy * ms;
				const base = i * w;
				/* The in-frame row fits the LUT; keep the rare zoomed-out fallback
				 * out of its per-pixel loop. Squared distance peaks at an endpoint. */
				if (Math.max(dx2Tab[base], dx2Tab[base + w - 1]) + dy2 < KERN_N * KERN_STEP) {
					for (let x = 0; x < w; x++) {
						const inv3 = kern[(dx2Tab[base + x] + dy2) >> KERN_SHIFT];
						axRow[x] += dxTab[base + x] * (ms * inv3);
						ayRow[x] += dym * inv3;
					}
					continue;
				}
				for (let x = 0; x < w; x++) {
					const r2 = dx2Tab[base + x] + dy2;
					const inv3 = r2 < KERN_N * KERN_STEP
						? kern[r2 >> KERN_SHIFT] : 1 / ((r2 + SOFT2) * Math.sqrt(r2 + SOFT2));
					axRow[x] += dxTab[base + x] * (ms * inv3);
					ayRow[x] += dym * inv3;
				}
			}
			for (let x = 0; x < w; x++) {
				const ax = axRow[x];
				const ay = ayRow[x];
				const g2 = ax * ax + ay * ay;
				if (g2 <= 1e-12) {
					pixels[p] = BASE_R;
					pixels[p + 1] = BASE_G;
					pixels[p + 2] = BASE_B;
					pixels[p + 3] = 255;
					p += 4;
					continue;
				}
				const hi = hueIndex(ax, ay);
				let li = (g2 * 0.5) | 0;
				if (li >= L_N) li = L_N - 1;
				const c = lC[li];
				let r = (hueR[hi] * c + lMR[li] + 0.5) | 0;
				let g = (hueG[hi] * c + lMG[li] + 0.5) | 0;
				let b = (hueB[hi] * c + lMB[li] + 0.5) | 0;
				if (r > 255) r = 255;
				if (g > 255) g = 255;
				if (b > 255) b = 255;
				pixels[p] = r < 0 ? 0 : r;
				pixels[p + 1] = g < 0 ? 0 : g;
				pixels[p + 2] = b < 0 ? 0 : b;
				pixels[p + 3] = 255;
				p += 4;
			}
		}
	}

	function writeFieldPixel(pixels, p, ax, ay, lut) {
		const g2 = ax * ax + ay * ay;
		if (g2 <= 1e-12) {
			pixels[p] = BASE_R;
			pixels[p + 1] = BASE_G;
			pixels[p + 2] = BASE_B;
			pixels[p + 3] = 255;
			return;
		}
		const hi = hueIndex(ax, ay);
		let li = (g2 * 0.5) | 0;
		if (li >= L_N) li = L_N - 1;
		const c = lut.lC[li];
		let r = (lut.hueR[hi] * c + lut.lMR[li] + 0.5) | 0;
		let g = (lut.hueG[hi] * c + lut.lMG[li] + 0.5) | 0;
		let b = (lut.hueB[hi] * c + lut.lMB[li] + 0.5) | 0;
		if (r > 255) r = 255;
		if (g > 255) g = 255;
		if (b > 255) b = 255;
		pixels[p] = r < 0 ? 0 : r;
		pixels[p + 1] = g < 0 ? 0 : g;
		pixels[p + 2] = b < 0 ? 0 : b;
		pixels[p + 3] = 255;
	}

	function writeZonePixel(pixels, p, zone, colour, premultiply) {
		sampleZone(toneZone(zone), colour);
		if (premultiply) {
			pixels[p] = clampByte(colour.r * colour.alpha);
			pixels[p + 1] = clampByte(colour.g * colour.alpha);
			pixels[p + 2] = clampByte(colour.b * colour.alpha);
			pixels[p + 3] = colour.a;
			return;
		}
		pixels[p] = colour.r;
		pixels[p + 1] = colour.g;
		pixels[p + 2] = colour.b;
		pixels[p + 3] = colour.a;
	}

	/* recolours a solved FFT snapshot in place without running another FFT */
	function recolourPeriodicGrid(snap, gravityScale, mode, pixels, premultiply, sim) {
		const n = snap.gridX * snap.gridY;
		if (mode === MODE_MAGNITUDE) {
			const count = sim.bodyCount < PERIODIC_BODIES ? sim.bodyCount : PERIODIC_BODIES;
			const colour = { zone: 0, alpha: 0, a: 0, r: 0, g: 0, b: 0 };
			const acc = { ax: 0, ay: 0 };
			const invR2 = ZONE_INV_R2;
			const cellW = snap.worldW / snap.gridX;
			const cellH = snap.worldH / snap.gridY;
			const minImage = GravityFFT.minImage;
			const bodyX = sim.bodyX;
			const bodyY = sim.bodyY;
			const strength = sim.strength;
			for (let y = 0; y < snap.gridY; y++) {
				const wy = y * cellH;
				for (let x = 0; x < snap.gridX; x++) {
					const wx = x * cellW;
					let zone = 0;
					for (let b = 0; b < count; b++) {
						const dx = minImage(bodyX[b] - wx, snap.worldW);
						const dy = minImage(bodyY[b] - wy, snap.worldH);
						const bump = 1 / (1 + (dx * dx + dy * dy) * invR2);
						zone += strength[b] * bump * bump;
					}
					zone *= gravityScale;
					snap.sample(wx, wy, gravityScale, acc);
					const zt = zone < 0 ? toneZone(zone)
						: tonePull(Math.sqrt(acc.ax * acc.ax + acc.ay * acc.ay));
					sampleZone(zt, colour);
					if (zone >= 0) {
						/* alpha rides the tone like the potential view */
						colour.alpha = Math.min(zt, 1);
						colour.a = clampByte(colour.alpha * 255);
					}
					const p = (y * snap.gridX + x) << 2;
					pixels[p] = premultiply ? clampByte(colour.r * colour.alpha) : colour.r;
					pixels[p + 1] = premultiply ? clampByte(colour.g * colour.alpha) : colour.g;
					pixels[p + 2] = premultiply ? clampByte(colour.b * colour.alpha) : colour.b;
					pixels[p + 3] = colour.a;
				}
			}
			return;
		}
		if (mode === MODE_POTENTIAL) {
			const colour = { zone: 0, alpha: 0, a: 0, r: 0, g: 0, b: 0 };
			const scale = -(SOFT / GravityFFT.PERIODIC_STRENGTH) * gravityScale;
			const phi = snap.phi;
			for (let i = 0; i < n; i++) {
				writeZonePixel(pixels, i << 2, phi[i] * scale, colour, premultiply);
			}
			return;
		}
		const lut = ensureTables();
		const mu = MU * gravityScale;
		const axGrid = snap.ax;
		const ayGrid = snap.ay;
		for (let i = 0; i < n; i++) {
			writeFieldPixel(pixels, i << 2, mu * axGrid[i], mu * ayGrid[i], lut);
		}
	}

	/* periodic CPU rasterizer: samples the shared FFT snapshot for static sources
	 * or evaluates minimum-image acceleration / mean-referenced potential for moving ports */
	function rasterizePeriodic(pixels, w, h, sim, view, cssW, cssH, scratch, mode, premultiply) {
		if (mode === MODE_MAGNITUDE) {
			rasterizeMagnitude(pixels, w, h, sim, view, cssW, cssH, scratch, premultiply);
			return;
		}
		const worldW = sim.worldW || 1600;
		const worldH = sim.worldH || 1000;
		const sx = (cssW / w) / view.scale;
		const sy = (cssH / h) / view.scale;
		const ox = (0.5 * (cssW / w) - view.offX) / view.scale;
		const oy = (0.5 * (cssH / h) - view.offY) / view.scale;
		const isPot = mode === MODE_POTENTIAL;
		const tiled = view.cameraMode === 'fft';
		const lut = isPot ? null : ensureTables();
		const colour = scratch.zoneColour;

		if (sim.fieldStatic && mode !== MODE_MAGNITUDE && typeof sim.ensurePeriodicGrid === 'function') {
			const snap = sim.ensurePeriodicGrid();
			const acc = { ax: 0, ay: 0 };
			const zScale = -(SOFT / (MU * GravityFFT.PERIODIC_STRENGTH));
			let p = 0;
			for (let y = 0; y < h; y++) {
				const rawY = oy + y * sy;
				const wy = tiled ? rawY - worldH * Math.floor(rawY / worldH) : rawY;
				const inY = wy >= 0 && wy < worldH;
				for (let x = 0; x < w; x++) {
					const rawX = ox + x * sx;
					const wx = tiled ? rawX - worldW * Math.floor(rawX / worldW) : rawX;
					if (!tiled && (!inY || wx < 0 || wx >= worldW)) {
						pixels[p] = isPot ? 0 : BASE_R;
						pixels[p + 1] = isPot ? 0 : BASE_G;
						pixels[p + 2] = isPot ? 0 : BASE_B;
						pixels[p + 3] = isPot ? 0 : 255;
						p += 4;
						continue;
					}
					if (isPot) {
						const z = snap.samplePhi(wx, wy, sim.gravityScale) * zScale;
						writeZonePixel(pixels, p, z, colour, premultiply);
					} else {
						snap.sample(wx, wy, sim.gravityScale, acc);
						writeFieldPixel(pixels, p, acc.ax, acc.ay, lut);
					}
					p += 4;
				}
			}
			return;
		}

		const count = sim.bodyCount < PERIODIC_BODIES ? sim.bodyCount : PERIODIC_BODIES;
		const bx = sim.bodyX;
		const by = sim.bodyY;
		const str = sim.strength;
		const dxTab = scratch.dxTab;
		const dx2Tab = scratch.dx2Tab;
		const halfW = worldW * 0.5;
		const halfH = worldH * 0.5;
		for (let i = 0; i < count; i++) {
			const base = i * w;
			const px = bx[i];
			for (let x = 0; x < w; x++) {
				const dx = GravityFFT.minImage(px - (ox + x * sx), worldW);
				dx2Tab[base + x] = dx * dx;
				dxTab[base + x] = Math.abs(dx) === halfW ? 0 : dx;
			}
		}

		if (isPot) {
			const row = scratch.zoneRow;
			const mean = GravityFFT.unitPhiMean(worldW, worldH);
			let totalS = 0;
			for (let i = 0; i < count; i++) totalS += str[i];
			const offset = mean * totalS;
			const zScale = sim.gravityScale * SOFT;
			let p = 0;
			for (let y = 0; y < h; y++) {
				const wy = oy + y * sy;
				const inY = wy >= 0 && wy < worldH;
				if (!tiled && !inY) {
					for (let x = 0; x < w; x++) {
						pixels[p] = 0; pixels[p + 1] = 0; pixels[p + 2] = 0; pixels[p + 3] = 0;
						p += 4;
					}
					continue;
				}
				row.fill(-offset, 0, w);
				for (let i = 0; i < count; i++) {
					const s = str[i];
					if (s === 0) continue;
					const dy = GravityFFT.minImage(by[i] - wy, worldH);
					const dy2 = dy * dy + SOFT2;
					const base = i * w;
					for (let x = 0; x < w; x++) {
						row[x] += s / Math.sqrt(dx2Tab[base + x] + dy2);
					}
				}
				for (let x = 0; x < w; x++) {
					const wx = ox + x * sx;
					if (!tiled && (wx < 0 || wx >= worldW)) {
						pixels[p] = 0; pixels[p + 1] = 0; pixels[p + 2] = 0; pixels[p + 3] = 0;
					} else {
						writeZonePixel(pixels, p, row[x] * zScale, colour, premultiply);
					}
					p += 4;
				}
			}
			return;
		}

		const axRow = scratch.axRow;
		const ayRow = scratch.ayRow;
		const kern = lut.kern;
		const mu = MU * sim.gravityScale * GravityFFT.PERIODIC_STRENGTH;
		let p = 0;
		for (let y = 0; y < h; y++) {
			const wy = oy + y * sy;
			const inY = wy >= 0 && wy < worldH;
			if (!tiled && !inY) {
				for (let x = 0; x < w; x++) {
					pixels[p] = BASE_R; pixels[p + 1] = BASE_G; pixels[p + 2] = BASE_B; pixels[p + 3] = 255;
					p += 4;
				}
				continue;
			}
			axRow.fill(0, 0, w);
			ayRow.fill(0, 0, w);
			for (let i = 0; i < count; i++) {
				const ms = mu * str[i];
				if (ms === 0) continue;
				const dy = GravityFFT.minImage(by[i] - wy, worldH);
				const dy2 = dy * dy;
				const dym = (Math.abs(dy) === halfH ? 0 : dy) * ms;
				const base = i * w;
				for (let x = 0; x < w; x++) {
					const r2 = dx2Tab[base + x] + dy2;
					const inv3 = r2 < KERN_N * KERN_STEP
						? kern[r2 >> KERN_SHIFT] : 1 / ((r2 + SOFT2) * Math.sqrt(r2 + SOFT2));
					axRow[x] += dxTab[base + x] * (ms * inv3);
					ayRow[x] += dym * inv3;
				}
			}
			for (let x = 0; x < w; x++) {
				const wx = ox + x * sx;
				if (!tiled && (wx < 0 || wx >= worldW)) {
					pixels[p] = BASE_R; pixels[p + 1] = BASE_G; pixels[p + 2] = BASE_B; pixels[p + 3] = 255;
				} else {
					writeFieldPixel(pixels, p, axRow[x], ayRow[x], lut);
				}
				p += 4;
			}
		}
	}

	const PERIODIC_FRAG_SRC = [
		'#ifdef GL_FRAGMENT_PRECISION_HIGH',
		'precision highp float;',
		'#else',
		'precision mediump float;',
		'#endif',
		'uniform sampler2D uTex;',
		'uniform vec2 uOrigin;',
		'uniform vec2 uStep;',
		'uniform vec2 uWorld;',
		'uniform vec2 uHalfTexel;',
		'uniform int uRepeat;',
		'uniform int uScreenTex;',
		'uniform int uMode;',
		'const vec3 BASE = vec3(2.0 / 255.0, 6.0 / 255.0, 12.0 / 255.0);',
		'void main() {',
		'	if (uScreenTex == 1) {',
		'		gl_FragColor = texture2D(uTex, uOrigin + gl_FragCoord.xy * uStep);',
		'		return;',
		'	}',
		'	vec2 w = uOrigin + gl_FragCoord.xy * uStep;',
		'	if (uRepeat == 0 && (w.x < 0.0 || w.x >= uWorld.x || w.y < 0.0 || w.y >= uWorld.y)) {',
		'		gl_FragColor = uMode != 0 ? vec4(0.0) : vec4(BASE, 1.0);',
		'		return;',
		'	}',
		'	gl_FragColor = texture2D(uTex, w / uWorld + uHalfTexel);',
		'}'
	].join('\n');

	function compileShader(gl, type, src) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, src);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			gl.deleteShader(shader);
			return null;
		}
		return shader;
	}

	function initWebGL(canvas) {
		/* alpha: the zone map is see-through where gravity is near zero */
		const opts = {
			alpha: true,
			antialias: false,
			depth: false,
			stencil: false,
			preserveDrawingBuffer: true
		};
		let gl = null;
		try {
			gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
		} catch (err) {
			return null;
		}
		if (!gl || typeof gl.createShader !== 'function') return null;
		const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
		const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
		if (!vs || !fs) return null;
		const prog = gl.createProgram();
		gl.attachShader(prog, vs);
		gl.attachShader(prog, fs);
		gl.linkProgram(prog);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			gl.deleteProgram(prog);
			return null;
		}
		const buf = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buf);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
		const aPos = gl.getAttribLocation(prog, 'aPos');
		gl.useProgram(prog);
		gl.enableVertexAttribArray(aPos);
		gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
		return {
			gl,
			prog,
			aPos,
			uOrigin: gl.getUniformLocation(prog, 'uOrigin'),
			uStep: gl.getUniformLocation(prog, 'uStep'),
			uCount: gl.getUniformLocation(prog, 'uCount'),
			uMode: gl.getUniformLocation(prog, 'uMode'),
			uMagAnchor: gl.getUniformLocation(prog, 'uMagAnchor'),
			uZoneAnchor: gl.getUniformLocation(prog, 'uZoneAnchor'),
			uToneBase: gl.getUniformLocation(prog, 'uToneBase'),
			uToneSpan: gl.getUniformLocation(prog, 'uToneSpan'),
			uBodies: gl.getUniformLocation(prog, 'uBodies[0]'),
			uniforms: new Float32Array(MAX_BODIES * 3)
		};
	}

	function initPeriodicBlit(glState) {
		const gl = glState.gl;
		if (!gl || typeof gl.createTexture !== 'function') return null;
		const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
		const fs = compileShader(gl, gl.FRAGMENT_SHADER, PERIODIC_FRAG_SRC);
		if (!vs || !fs) return null;
		const prog = gl.createProgram();
		gl.attachShader(prog, vs);
		gl.attachShader(prog, fs);
		gl.linkProgram(prog);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			gl.deleteProgram(prog);
			return null;
		}
		return {
			prog,
			tex: gl.createTexture(),
			aPos: gl.getAttribLocation(prog, 'aPos'),
			uTex: gl.getUniformLocation(prog, 'uTex'),
			uOrigin: gl.getUniformLocation(prog, 'uOrigin'),
			uStep: gl.getUniformLocation(prog, 'uStep'),
			uWorld: gl.getUniformLocation(prog, 'uWorld'),
			uHalfTexel: gl.getUniformLocation(prog, 'uHalfTexel'),
			uRepeat: gl.getUniformLocation(prog, 'uRepeat'),
			uScreenTex: gl.getUniformLocation(prog, 'uScreenTex'),
			uMode: gl.getUniformLocation(prog, 'uMode'),
			texW: 0,
			texH: 0,
			repeat: false
		};
	}

	function makeScratch(w, bodies) {
		const maxB = bodies || MAX_BODIES;
		return {
			cap: w,
			bodies: maxB,
			axRow: new Float64Array(w),
			ayRow: new Float64Array(w),
			zoneRow: new Float64Array(w),
			zoneColour: { zone: 0, alpha: 0, a: 0, r: 0, g: 0, b: 0 },
			dxTab: new Float64Array(maxB * w),
			dx2Tab: new Float64Array(maxB * w)
		};
	}

	function create(canvas, onStateChange) {
		let glState = initWebGL(canvas);
		let glPeriodic = null;
		let ctx2d = glState === null ? canvas.getContext('2d') : null;
		let mode = 'field';
		let farBorder = true;
		let borderQuery = null;
		let borderCount = 0;
		let borderCssW = 0;
		let borderCssH = 0;
		let borderScreenX = null;
		let borderScreenY = null;
		let borderNormalX = null;
		let borderNormalY = null;
		/* per band L2..L5 (BORDER_LEVELS): flat tone/colour slots for every
		 * station, borderDone = no pending sampling, borderHas = colours exist
		 * to draw (kept across re-samples so the border never blanks), and the
		 * view anchor the band's samples were taken at */
		let borderDone = null;
		let borderHas = null;
		let borderToneLv = null;
		let borderColorLv = null;
		let borderAnchorX = null;
		let borderAnchorY = null;
		let borderAnchorScale = null;
		let borderLevelCursor = 0;
		let borderStationCursor = 0;
		let borderSampleCount = 0;
		let borderSide = null;
		let borderOffset = null;
		const borderPoint = { x: 0, y: 0 };
		const borderColour = { zone: 0, alpha: 0, a: 0, r: 0, g: 0, b: 0 };
		let glDiv = 1;
		let slowStreak = 0;
		let fbW = 0;
		let fbH = 0;
		let scratch = makeScratch(512, MAX_BODIES);
		let imgData = null;
		let dirty = true;
		let lastScale = 0;
		let lastOffX = 0;
		let lastOffY = 0;
		let lastG = -1;
		let lastCount = -1;
		let lastPeriodic = false;
		let lastFieldStatic = true;
		let lastRevision = -1;
		let lastMode = '';
		let lastToneRev = -1;
		let gpuEnabled = false;
		let gpuActive = false;
		let gpuTransfers = 0;
		let gpuLastTransferMs = 0;
		let lastGpuEnabled = false;
		let lastPrecalcRev = -1;
		let lastCameraMode = '';
		const gpuViewOpts = {
			width: 0,
			height: 0,
			mode: 0,
			originX: 0,
			originY: 0,
			stepX: 0,
			stepY: 0,
			worldW: 0,
			worldH: 0,
			periodic: false,
			repeat: false,
			gravityScale: 1,
			toneBase: TONE_BASE_DEF,
			spanMag: TONE_SPAN_MAG_DEF,
			spanZone: TONE_SPAN_ZONE_DEF,
			magAnchor: A_REF,
			zoneAnchor: ZONE_ANCHOR_DEF,
			phiOffset: 0,
			snap: null,
			bodyX: null,
			bodyY: null,
			strength: null,
			bodyCount: 0
		};
		let draws = 0;
		const lastBodies = new Float64Array(PERIODIC_BODIES * 3);
		const gridCache = {
			revision: -1,
			mode: '',
			g: -1,
			premul: false,
			w: 0,
			h: 0,
			pixels: null,
			offCanvas: null,
			offCtx: null,
			offImg: null,
			glUploadedRev: -1,
			glUploadedMode: '',
			glUploadedG: -1,
			toneRev: -1
		};
		let glMovingBuf = null;
		let currentSim = null;

		if (canvas && typeof canvas.addEventListener === 'function') {
			/* a canvas keeps the first context type it was given, so a lost WebGL
			 * context can never fall back to 2D on the same element: draw nothing
			 * until `webglcontextrestored` rebuilds the program and buffer */
			canvas.addEventListener('webglcontextlost', event => {
				if (event && typeof event.preventDefault === 'function') event.preventDefault();
				glState = null;
				glPeriodic = null;
				ctx2d = null;
				gpuActive = false;
				fbW = 0;
				dirty = true;
				if (onStateChange) onStateChange();
			});
			canvas.addEventListener('webglcontextrestored', () => {
				glDiv = 1;
				slowStreak = 0;
				glState = initWebGL(canvas);
				glPeriodic = null;
				gridCache.glUploadedRev = -1;
				fbW = 0;
				dirty = true;
				if (onStateChange) onStateChange();
			});
		}

		function scaleDiv() {
			return glState !== null || gpuActive ? glDiv : LOW_DIV;
		}

		function clearBorder() {
			borderQuery = null;
			borderLevelCursor = 0;
			borderStationCursor = 0;
			if (borderDone) borderDone.fill(0);
			if (borderHas) borderHas.fill(0);
		}

		/* pending work only — the drawn colours stay while a band re-samples,
		 * so a camera move, a roster slide or a settings change can never make
		 * the border blink (the old per-frame clear did, on endless) */
		function markBorderDirty() {
			borderQuery = null;
			borderLevelCursor = 0;
			borderStationCursor = 0;
			if (borderDone) borderDone.fill(0);
		}

		function prepareBorder(cssW, cssH) {
			const nx = Math.max(1, Math.ceil(cssW / STATION_CSS));
			const ny = Math.max(1, Math.ceil(cssH / STATION_CSS));
			const count = nx * 2 + ny * 2;
			if (cssW !== borderCssW || cssH !== borderCssH || count !== borderCount) {
				borderCssW = cssW;
				borderCssH = cssH;
				borderCount = count;
				borderScreenX = new Float64Array(count);
				borderScreenY = new Float64Array(count);
				borderNormalX = new Float64Array(count);
				borderNormalY = new Float64Array(count);
				borderDone = new Uint8Array(BORDER_LEVELS);
				borderHas = new Uint8Array(BORDER_LEVELS);
				borderToneLv = new Float64Array(BORDER_LEVELS * count);
				borderColorLv = new Array(BORDER_LEVELS * count);
				borderAnchorX = new Float64Array(BORDER_LEVELS);
				borderAnchorY = new Float64Array(BORDER_LEVELS);
				borderAnchorScale = new Float64Array(BORDER_LEVELS);
				borderSide = new Uint8Array(count);
				borderOffset = new Float64Array(count);
			}
			let at = 0;
			for (let i = 0; i < nx; i++, at++) {
				const x = (i + 0.5) * cssW / nx;
				borderScreenX[at] = x; borderScreenY[at] = 0;
				borderNormalX[at] = 0; borderNormalY[at] = -1;
				borderSide[at] = 0; borderOffset[at] = x;
			}
			for (let i = 0; i < ny; i++, at++) {
				const y = (i + 0.5) * cssH / ny;
				borderScreenX[at] = cssW; borderScreenY[at] = y;
				borderNormalX[at] = 1; borderNormalY[at] = 0;
				borderSide[at] = 1; borderOffset[at] = y;
			}
			for (let i = 0; i < nx; i++, at++) {
				const x = cssW - (i + 0.5) * cssW / nx;
				borderScreenX[at] = x; borderScreenY[at] = cssH;
				borderNormalX[at] = 0; borderNormalY[at] = 1;
				borderSide[at] = 2; borderOffset[at] = x;
			}
			for (let i = 0; i < ny; i++, at++) {
				const y = cssH - (i + 0.5) * cssH / ny;
				borderScreenX[at] = 0; borderScreenY[at] = y;
				borderNormalX[at] = -1; borderNormalY[at] = 0;
				borderSide[at] = 3; borderOffset[at] = y;
			}
			clearBorder();
		}

		function borderDirect(sim, x, y) {
			const periodic = Boolean(sim.periodic && GravityFFT);
			const count = sim.bodyCount < (periodic ? PERIODIC_BODIES : MAX_BODIES)
				? sim.bodyCount : (periodic ? PERIODIC_BODIES : MAX_BODIES);
			const mu = MU * sim.gravityScale * (periodic ? GravityFFT.PERIODIC_STRENGTH : 1);
			let ax = 0;
			let ay = 0;
			for (let i = 0; i < count; i++) {
				let dx = sim.bodyX[i] - x;
				let dy = sim.bodyY[i] - y;
				if (periodic) {
					dx = GravityFFT.minImage(dx, sim.worldW || 1600);
					dy = GravityFFT.minImage(dy, sim.worldH || 1000);
					if (Math.abs(dx) === (sim.worldW || 1600) * 0.5) dx = 0;
					if (Math.abs(dy) === (sim.worldH || 1000) * 0.5) dy = 0;
				}
				const r2 = dx * dx + dy * dy + SOFT2;
				const inv3 = 1 / (r2 * Math.sqrt(r2));
				const strength = mu * sim.strength[i] * inv3;
				ax += dx * strength;
				ay += dy * strength;
			}
			return Math.sqrt(ax * ax + ay * ay);
		}

		function borderWorldPoint(sim, view, station, distance, out) {
			let x = (borderScreenX[station] - view.offX) / view.scale + borderNormalX[station] * distance;
			let y = (borderScreenY[station] - view.offY) / view.scale + borderNormalY[station] * distance;
			if (sim.periodic && GravityFFT) {
				x -= (sim.worldW || 1600) * Math.floor(x / (sim.worldW || 1600));
				y -= (sim.worldH || 1000) * Math.floor(y / (sim.worldH || 1000));
			}
			out.x = x;
			out.y = y;
			return out;
		}

		/* A band re-samples only after the view centre crosses BORDER_CHUNK of
		 * its distance (or a quarter zoom): near bands refresh as you fly,
		 * outer ones essentially never — distant mass stays put until you
		 * travel very far, the per-level load cadence. */
		function chunkBorder(view, cssW, cssH) {
			if (!borderDone) return;
			const cx = (cssW * 0.5 - view.offX) / view.scale;
			const cy = (cssH * 0.5 - view.offY) / view.scale;
			for (let k = 0; k < BORDER_LEVELS; k++) {
				if (!borderDone[k] || !borderHas[k]) continue;
				const span = BORDER_D0 * Math.pow(BORDER_DG, k) * BORDER_CHUNK;
				if (Math.abs(cx - borderAnchorX[k]) >= span ||
					Math.abs(cy - borderAnchorY[k]) >= span ||
					view.scale < borderAnchorScale[k] * 0.8 ||
					view.scale > borderAnchorScale[k] * 1.25) {
					borderDone[k] = 0;
				}
			}
		}

		function stepFarBorder(sim, view, cssW, cssH, budgetMs, hidden) {
			if (!farBorder || (mode !== MODE_POTENTIAL && mode !== MODE_MAGNITUDE) || hidden || !sim) {
				clearBorder();
				return false;
			}
			if (borderCssW !== cssW || borderCssH !== cssH || borderCount === 0) prepareBorder(cssW, cssH);
			chunkBorder(view, cssW, cssH);
			const start = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
			const budget = Math.max(1, budgetMs || 6);
			for (;;) {
				let level = 0;
				while (level < BORDER_LEVELS && borderDone[level]) level++;
				if (level >= BORDER_LEVELS) return true;
				if (borderLevelCursor !== level) {
					borderLevelCursor = level;
					borderStationCursor = 0;
					borderQuery = null;
				}
				const distance = BORDER_D0 * Math.pow(BORDER_DG, level);
				const slots = level * borderCount;
				while (borderStationCursor < borderCount) {
					const point = borderWorldPoint(sim, view, borderStationCursor, distance, borderPoint);
					let magnitude;
					if (sim.endless && EndlessWorld && typeof EndlessWorld.createFieldQuery === 'function') {
						if (!borderQuery) {
							const rootSize = EndlessWorld.ROOT_SIZE;
							const rootX = Math.floor(point.x / rootSize);
							const rootY = Math.floor(point.y / rootSize);
							const worldScale = sim.gravityScale * GravitySimRef.ENDLESS_GRAVITY_SCALE;
							/* coarser tolerance per band: the outer bands load
							 * the hierarchy's aggregated objects (its real
							 * load levels), which is what makes them cheap */
							borderQuery = EndlessWorld.createFieldQuery(sim.endlessSeed, rootX, rootY,
								point.x - rootX * rootSize, point.y - rootY * rootSize, {
									gravityScale: worldScale,
									softening: sim.endlessFieldOptions.softening,
									tolerance: EndlessWorld.DEFAULT_TAIL_TOLERANCE * worldScale * BORDER_TOL[level]
								});
						}
						borderQuery.step(256);
						if (!borderQuery.done) {
							const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
							if (now - start >= budget) break;
							continue;
						}
						magnitude = Math.sqrt(borderQuery.fieldX * borderQuery.fieldX + borderQuery.fieldY * borderQuery.fieldY);
					} else {
						magnitude = borderDirect(sim, point.x, point.y);
					}
				borderQuery = null;
				borderToneLv[slots + borderStationCursor] = tonePull(magnitude);
				borderSampleCount++;
				borderStationCursor++;
					const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
					if (now - start >= budget) break;
				}
				if (borderStationCursor < borderCount) break;
				/* band complete: build its colours once, anchor it, move on —
				 * a partial run keeps drawing the previous band colours */
				const colour = borderColour;
				for (let i = 0; i < borderCount; i++) {
					const tone = borderToneLv[slots + i];
					if (tone < BORDER_MIN_TONE) {
						borderColorLv[slots + i] = null;
						continue;
					}
					sampleZone(tone, colour);
					borderColorLv[slots + i] = 'rgba(' + colour.r + ',' + colour.g + ',' + colour.b + ',' + colour.alpha + ')';
				}
				borderDone[level] = 1;
				borderHas[level] = 1;
				borderAnchorX[level] = (cssW * 0.5 - view.offX) / view.scale;
				borderAnchorY[level] = (cssH * 0.5 - view.offY) / view.scale;
				borderAnchorScale[level] = view.scale;
				borderLevelCursor = level + 1;
				borderStationCursor = 0;
				const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
				if (now - start >= budget) break;
			}
			let k = 0;
			while (k < BORDER_LEVELS && borderDone[k]) k++;
			return k >= BORDER_LEVELS;
		}

		function drawFarBorder(ctx, cssW, cssH) {
			if (!borderHas || !ctx || typeof ctx.fillRect !== 'function') return false;
			const strip = Math.min(cssW, cssH) * BORDER_CSS;
			const band = strip / BORDER_LEVELS;
			const nx = Math.max(1, Math.ceil(cssW / STATION_CSS));
			const ny = Math.max(1, Math.ceil(cssH / STATION_CSS));
			const stepX = cssW / nx;
			const stepY = cssH / ny;
			if (ctx.save) ctx.save();
			ctx.globalAlpha = 1;
			let drew = false;
			/* outer band first: each band's +1 depth overlap leans toward the
			 * map, so the nearer band drawn later always covers it. Band k
			 * measures from the map side — the strip's inner edge holds the
			 * nearest level (L2), the canvas edge the farthest (L5). */
			for (let k = BORDER_LEVELS - 1; k >= 0; k--) {
				if (!borderHas[k]) continue;
				const slots = k * borderCount;
				const inset = (BORDER_LEVELS - 1 - k) * band;
				for (let i = 0; i < borderCount; i++) {
					const style = borderColorLv[slots + i];
					if (style == null) continue;
					ctx.fillStyle = style;
					const side = borderSide[i];
					const offset = borderOffset[i];
					if (side === 0) ctx.fillRect(offset - stepX * 0.5, inset, stepX + 1, band + 1);
					else if (side === 1) ctx.fillRect(cssW - inset - band - 1, offset - stepY * 0.5, band + 1, stepY + 1);
					else if (side === 2) ctx.fillRect(offset - stepX * 0.5, cssH - inset - band - 1, stepX + 1, band + 1);
					else ctx.fillRect(inset, offset - stepY * 0.5, band + 1, stepY + 1);
					drew = true;
				}
			}
			if (ctx.restore) ctx.restore();
			return drew;
		}

		function invalidate() {
			dirty = true;
			/* re-sample the bands, but keep their colours on screen while the
			 * sliced job runs — camera pans, roster slides and fog syncs must
			 * not blank or blink the border */
			markBorderDirty();
		}

		function setMode(next) {
			const normalized = next === MODE_POTENTIAL || next === MODE_MAGNITUDE ? next : 'field';
			if (normalized === mode) return;
			mode = normalized;
			dirty = true;
		}

		function setToneOptions(base, spanMag, spanZone, nextMag, nextZone, nextFarBorder) {
			const nextBorder = nextFarBorder !== false;
			const changed = setToneSetup(base, spanMag, spanZone, nextMag, nextZone) || nextBorder !== farBorder;
			farBorder = nextBorder;
			dirty = true;
			/* a settings change re-samples the border bands */
			if (changed) markBorderDirty();
		}

		function setGpuEngine(next) {
			const want = Boolean(next);
			if (want === gpuEnabled) return;
			gpuEnabled = want;
			if (!want) gpuActive = false;
			dirty = true;
		}

		function gpuReady() {
			if (!gpuEnabled) return false;
			const gpu = getGpuBackend();
			if (!gpu || typeof gpu.renderFieldView !== 'function') return false;
			return Boolean(gpu.probe && gpu.probe().available);
		}

		function targetSize(sim, view, cssW, cssH, out, useGpu) {
			const periodic = Boolean(sim && sim.periodic);
			if (useGpu || (glState !== null && glDiv === 1 && (!periodic || sim.fieldStatic))) {
				const dpr = view.dpr || 1;
				out.w = Math.max(1, Math.round(cssW * dpr));
				out.h = Math.max(1, Math.round(cssH * dpr));
				return out;
			}
			out.w = Math.max(1, Math.ceil(cssW / LOW_DIV));
			out.h = Math.max(1, Math.ceil(cssH / LOW_DIV));
			return out;
		}

		function precalcRevisionOf(sim) {
			if (!sim || sim.periodic || sim.endless || typeof sim.precalcGrid !== 'function') return -1;
			const snap = sim.precalcGrid();
			return snap && snap.revision !== undefined ? snap.revision : -1;
		}

		const sizeOut = { w: 1, h: 1 };

		function stateChanged(sim, view, w, h) {
			if (dirty || w !== fbW || h !== fbH || mode !== lastMode ||
				toneRev !== lastToneRev || gpuEnabled !== lastGpuEnabled) return true;
			const camMode = view.cameraMode || '';
			if (camMode !== lastCameraMode) return true;
			if (view.scale !== lastScale || view.offX !== lastOffX || view.offY !== lastOffY) return true;
			const periodic = Boolean(sim && sim.periodic);
			const fieldStatic = sim.fieldStatic !== false;
			if (periodic !== lastPeriodic || fieldStatic !== lastFieldStatic) return true;
			if (sim.gravityScale !== lastG) return true;
			if (periodic && fieldStatic && typeof sim.ensurePeriodicGrid === 'function') {
				const snap = sim.ensurePeriodicGrid();
				return snap.revision !== lastRevision;
			}
			if (gpuEnabled && precalcRevisionOf(sim) !== lastPrecalcRev) return true;
			const maxB = periodic ? PERIODIC_BODIES : MAX_BODIES;
			const count = sim.bodyCount < maxB ? sim.bodyCount : maxB;
			if (count !== lastCount) return true;
			for (let i = 0; i < count; i++) {
				const k = i * 3;
				if (sim.bodyX[i] !== lastBodies[k] ||
					sim.bodyY[i] !== lastBodies[k + 1] ||
					sim.strength[i] !== lastBodies[k + 2]) return true;
			}
			return false;
		}

		function rememberState(sim, view, w, h) {
			dirty = false;
			lastMode = mode;
			lastToneRev = toneRev;
			lastGpuEnabled = gpuEnabled;
			lastCameraMode = view.cameraMode || '';
			fbW = w;
			fbH = h;
			lastScale = view.scale;
			lastOffX = view.offX;
			lastOffY = view.offY;
			lastG = sim.gravityScale;
			lastPeriodic = Boolean(sim && sim.periodic);
			lastFieldStatic = sim.fieldStatic !== false;
			lastPrecalcRev = gpuEnabled ? precalcRevisionOf(sim) : -1;
			if (lastPeriodic && lastFieldStatic && typeof sim.ensurePeriodicGrid === 'function') {
				lastRevision = sim.ensurePeriodicGrid().revision;
				return;
			}
			lastRevision = -1;
			const maxB = lastPeriodic ? PERIODIC_BODIES : MAX_BODIES;
			lastCount = sim.bodyCount < maxB ? sim.bodyCount : maxB;
			for (let i = 0; i < lastCount; i++) {
				const k = i * 3;
				lastBodies[k] = sim.bodyX[i];
				lastBodies[k + 1] = sim.bodyY[i];
				lastBodies[k + 2] = sim.strength[i];
			}
		}

		function ensurePeriodicCache(snap, gravityScale, premul, sim, view, cssW, cssH) {
			const w = snap.gridX;
			const h = snap.gridY;
			if (!gridCache.pixels || gridCache.w !== w || gridCache.h !== h) {
				gridCache.w = w;
				gridCache.h = h;
				gridCache.pixels = new Uint8Array(w * h * 4);
				gridCache.revision = -1;
				gridCache.glUploadedRev = -1;
			}
			if (gridCache.revision !== snap.revision ||
				gridCache.mode !== mode ||
				gridCache.g !== gravityScale ||
				gridCache.premul !== premul ||
				gridCache.toneRev !== toneRev) {
				recolourPeriodicGrid(snap, gravityScale, mode, gridCache.pixels, premul, sim);
				gridCache.revision = snap.revision;
				gridCache.mode = mode;
				gridCache.g = gravityScale;
				gridCache.premul = premul;
				gridCache.toneRev = toneRev;
				return true;
			}
			return false;
		}

		function uploadGlTex(gl, pb, texW, texH, data, repeat) {
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, pb.tex);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			if (pb.texW !== texW || pb.texH !== texH || pb.repeat !== repeat) {
				pb.texW = texW;
				pb.texH = texH;
				pb.repeat = repeat;
				const wrapMode = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, texW, texH, 0,
					gl.RGBA, gl.UNSIGNED_BYTE, data);
			} else {
				gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, texW, texH,
					gl.RGBA, gl.UNSIGNED_BYTE, data);
			}
		}

		function nowMs() {
			return typeof performance !== 'undefined' && typeof performance.now === 'function'
				? performance.now() : 0;
		}

		function fillGpuViewOpts(sim, view, cssW, cssH, w, h) {
			const periodic = Boolean(sim && sim.periodic && GravityFFT);
			const worldW = sim.worldW || 1600;
			const worldH = sim.worldH || 1000;
			const maxB = periodic ? PERIODIC_BODIES : MAX_BODIES;
			const count = sim.bodyCount < maxB ? sim.bodyCount : maxB;
			let snap = null;
			if (periodic && sim.fieldStatic !== false && typeof sim.ensurePeriodicGrid === 'function') {
				snap = sim.ensurePeriodicGrid();
			} else if (!periodic && !sim.endless && sim.fieldStatic !== false && typeof sim.precalcGrid === 'function') {
				snap = sim.precalcGrid();
			}
			let phiOffset = 0;
			if (periodic && !snap && mode === MODE_POTENTIAL && GravityFFT) {
				let totalS = 0;
				for (let i = 0; i < count; i++) totalS += sim.strength[i];
				phiOffset = GravityFFT.unitPhiMean(worldW, worldH) * totalS;
			}
			gpuViewOpts.width = w;
			gpuViewOpts.height = h;
			gpuViewOpts.mode = mode === MODE_POTENTIAL ? 1 : (mode === MODE_MAGNITUDE ? 2 : 0);
			gpuViewOpts.originX = -view.offX / view.scale;
			gpuViewOpts.originY = (cssH - view.offY) / view.scale;
			gpuViewOpts.stepX = (cssW / w) / view.scale;
			gpuViewOpts.stepY = -(cssH / h) / view.scale;
			gpuViewOpts.worldW = worldW;
			gpuViewOpts.worldH = worldH;
			gpuViewOpts.periodic = periodic;
			gpuViewOpts.repeat = view.cameraMode === 'fft';
			gpuViewOpts.gravityScale = sim.gravityScale;
			gpuViewOpts.toneBase = toneBase;
			gpuViewOpts.spanMag = toneSpanMag;
			gpuViewOpts.spanZone = toneSpanZone;
			gpuViewOpts.magAnchor = magAnchor;
			gpuViewOpts.zoneAnchor = zoneAnchor;
			gpuViewOpts.phiOffset = phiOffset;
			gpuViewOpts.snap = snap;
			gpuViewOpts.bodyX = sim.bodyX;
			gpuViewOpts.bodyY = sim.bodyY;
			gpuViewOpts.strength = sim.strength;
			gpuViewOpts.bodyCount = count;
			return gpuViewOpts;
		}

		/* Explicit WebGL2 -> WebGL1 context crossing: upload the premultiplied
		 * offscreen canvas in the same task with UNPACK_PREMULTIPLY_ALPHA_WEBGL
		 * enabled so translucent zones are not un-premultiplied and restored
		 * immediately so Uint8Array uploads stay untouched. */
		function uploadGlCanvas(gl, pb, w, h, srcCanvas) {
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, pb.tex);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
			try {
				if (pb.texW !== w || pb.texH !== h || pb.repeat !== false) {
					pb.texW = w;
					pb.texH = h;
					pb.repeat = false;
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
				} else {
					gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
				}
			} finally {
				gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
			}
		}

		function tryDrawGpuWebGL(sim, view, cssW, cssH, w, h) {
			const gpu = getGpuBackend();
			if (!gpu || typeof gpu.renderFieldView !== 'function') return false;
			if (glPeriodic === null) glPeriodic = initPeriodicBlit(glState);
			if (glPeriodic === null) return false;
			const src = gpu.renderFieldView(fillGpuViewOpts(sim, view, cssW, cssH, w, h), PALETTE);
			if (!src) return false;
			const t0 = nowMs();
			const gl = glState.gl;
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			gl.viewport(0, 0, w, h);
			gl.useProgram(glPeriodic.prog);
			gl.enableVertexAttribArray(glPeriodic.aPos);
			gl.vertexAttribPointer(glPeriodic.aPos, 2, gl.FLOAT, false, 0, 0);
			uploadGlCanvas(gl, glPeriodic, w, h, src);
			/* pb.tex now holds the screen-space transfer rather than the FFT tile */
			gridCache.glUploadedRev = -1;
			gl.uniform1i(glPeriodic.uTex, 0);
			gl.uniform1i(glPeriodic.uScreenTex, 1);
			gl.uniform1i(glPeriodic.uMode, gpuViewOpts.mode);
			gl.uniform2f(glPeriodic.uOrigin, 0, 1);
			gl.uniform2f(glPeriodic.uStep, 1 / w, -1 / h);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gpuTransfers += 1;
			gpuLastTransferMs = nowMs() - t0;
			gpuActive = true;
			return true;
		}

		function tryDrawGpu2D(sim, view, cssW, cssH, w, h) {
			if (!ctx2d || typeof ctx2d.drawImage !== 'function' || typeof ctx2d.clearRect !== 'function') return false;
			const gpu = getGpuBackend();
			if (!gpu || typeof gpu.renderFieldView !== 'function') return false;
			const src = gpu.renderFieldView(fillGpuViewOpts(sim, view, cssW, cssH, w, h), PALETTE);
			if (!src) return false;
			const t0 = nowMs();
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
				imgData = null;
			}
			ctx2d.clearRect(0, 0, w, h);
			ctx2d.drawImage(src, 0, 0, w, h);
			gpuTransfers += 1;
			gpuLastTransferMs = nowMs() - t0;
			gpuActive = true;
			return true;
		}

		function drawPeriodicWebGL(sim, view, cssW, cssH, w, h) {
			if (glPeriodic === null) glPeriodic = initPeriodicBlit(glState);
			if (glPeriodic === null) return;
			const gl = glState.gl;
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			gl.viewport(0, 0, w, h);
			gl.useProgram(glPeriodic.prog);
			gl.enableVertexAttribArray(glPeriodic.aPos);
			gl.vertexAttribPointer(glPeriodic.aPos, 2, gl.FLOAT, false, 0, 0);
			gl.uniform1i(glPeriodic.uTex, 0);
			gl.uniform1i(glPeriodic.uMode, mode === MODE_POTENTIAL ? 1 : mode === MODE_MAGNITUDE ? 2 : 0);

			if (sim.fieldStatic && typeof sim.ensurePeriodicGrid === 'function') {
				const snap = sim.ensurePeriodicGrid();
				const recoloured = ensurePeriodicCache(snap, sim.gravityScale, true,
					sim, view, cssW, cssH);
				const repeat = GravityFFT.isPow2(snap.gridX) && GravityFFT.isPow2(snap.gridY);
				if (recoloured ||
					gridCache.glUploadedRev !== snap.revision ||
					gridCache.glUploadedMode !== mode ||
					gridCache.glUploadedG !== sim.gravityScale ||
					glPeriodic.texW !== snap.gridX ||
					glPeriodic.texH !== snap.gridY) {
					uploadGlTex(gl, glPeriodic, snap.gridX, snap.gridY, gridCache.pixels, repeat);
					gridCache.glUploadedRev = snap.revision;
					gridCache.glUploadedMode = mode;
					gridCache.glUploadedG = sim.gravityScale;
				} else {
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, glPeriodic.tex);
				}
				gl.uniform1i(glPeriodic.uScreenTex, 0);
				gl.uniform2f(glPeriodic.uOrigin, -view.offX / view.scale, (cssH - view.offY) / view.scale);
				gl.uniform2f(glPeriodic.uStep, (cssW / w) / view.scale, -(cssH / h) / view.scale);
				gl.uniform2f(glPeriodic.uWorld, snap.worldW, snap.worldH);
				gl.uniform2f(glPeriodic.uHalfTexel, 0.5 / snap.gridX, 0.5 / snap.gridY);
				gl.uniform1i(glPeriodic.uRepeat, view.cameraMode === 'fft' ? 1 : 0);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				return;
			}

			const needB = PERIODIC_BODIES;
			if (w > scratch.cap || scratch.bodies < needB) scratch = makeScratch(Math.max(w, scratch.cap), needB);
			if (!glMovingBuf || glMovingBuf.length !== w * h * 4) {
				glMovingBuf = new Uint8Array(w * h * 4);
			}
			rasterizePeriodic(glMovingBuf, w, h, sim, view, cssW, cssH, scratch, mode, true);
			gridCache.glUploadedRev = -1;
			uploadGlTex(gl, glPeriodic, w, h, glMovingBuf, false);
			gl.uniform1i(glPeriodic.uScreenTex, 1);
			gl.uniform2f(glPeriodic.uOrigin, 0, 1);
			gl.uniform2f(glPeriodic.uStep, 1 / w, -1 / h);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		}

		function drawWebGL(sim, view, cssW, cssH, w, h) {
			if (sim && sim.periodic && GravityFFT) {
				drawPeriodicWebGL(sim, view, cssW, cssH, w, h);
				return;
			}
			const gl = glState.gl;
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			gl.viewport(0, 0, w, h);
			gl.useProgram(glState.prog);
			if (glPeriodic !== null) {
				gl.enableVertexAttribArray(glState.aPos);
				gl.vertexAttribPointer(glState.aPos, 2, gl.FLOAT, false, 0, 0);
			}
			const count = sim.bodyCount < MAX_BODIES ? sim.bodyCount : MAX_BODIES;
			const mu = MU * sim.gravityScale;
			const u = glState.uniforms;
			for (let i = 0; i < count; i++) {
				const k = i * 3;
				u[k] = sim.bodyX[i];
				u[k + 1] = sim.bodyY[i];
				u[k + 2] = mu * sim.strength[i];
			}
			/* gl_FragCoord.y runs bottom->top while screen/world y runs top->bottom */
			gl.uniform2f(glState.uOrigin, -view.offX / view.scale, (cssH - view.offY) / view.scale);
			gl.uniform2f(glState.uStep, (cssW / w) / view.scale, -(cssH / h) / view.scale);
			gl.uniform1i(glState.uCount, count);
			gl.uniform1i(glState.uMode, mode === MODE_POTENTIAL ? 1 : mode === MODE_MAGNITUDE ? 2 : 0);
			gl.uniform1f(glState.uMagAnchor, magAnchor);
			gl.uniform1f(glState.uZoneAnchor, zoneAnchor);
			gl.uniform1f(glState.uToneBase, toneBase);
			gl.uniform1f(glState.uToneSpan, mode === MODE_POTENTIAL ? toneSpanZone : toneSpanMag);
			if (count > 0) gl.uniform3fv(glState.uBodies, u);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		}

		function drawPeriodicOffscreen2D(sim, view, cssW, cssH, w, h) {
			const snap = sim.ensurePeriodicGrid();
			const recoloured = ensurePeriodicCache(snap, sim.gravityScale, false,
				sim, view, cssW, cssH);
			if (!gridCache.offCanvas && typeof document !== 'undefined' &&
				typeof document.createElement === 'function') {
				const oc = document.createElement('canvas');
				const octx = oc && typeof oc.getContext === 'function' ? oc.getContext('2d') : null;
				if (octx && typeof octx.createImageData === 'function' &&
					typeof octx.putImageData === 'function') {
					gridCache.offCanvas = oc;
					gridCache.offCtx = octx;
				}
			}
			if (!gridCache.offCtx || typeof ctx2d.drawImage !== 'function' ||
				typeof ctx2d.clearRect !== 'function') {
				return false;
			}
			const oc = gridCache.offCanvas;
			const octx = gridCache.offCtx;
			if (oc.width !== snap.gridX || oc.height !== snap.gridY || !gridCache.offImg) {
				oc.width = snap.gridX;
				oc.height = snap.gridY;
				gridCache.offImg = octx.createImageData(snap.gridX, snap.gridY);
				gridCache.offImg.data.set(gridCache.pixels);
				octx.putImageData(gridCache.offImg, 0, 0);
			} else if (recoloured) {
				gridCache.offImg.data.set(gridCache.pixels);
				octx.putImageData(gridCache.offImg, 0, 0);
			}
			if (canvas.width !== w || canvas.height !== h || imgData === null) {
				canvas.width = w;
				canvas.height = h;
				imgData = ctx2d.createImageData(w, h);
			}
			/* populate imgData when getImageData is absent so pixels() remains readable in tests */
			const scaleX = w / cssW;
			const scaleY = h / cssH;
			if (mode === MODE_POTENTIAL) {
				ctx2d.clearRect(0, 0, w, h);
			} else {
				ctx2d.fillStyle = 'rgb(' + BASE_R + ',' + BASE_G + ',' + BASE_B + ')';
				ctx2d.fillRect(0, 0, w, h);
			}
			ctx2d.imageSmoothingEnabled = true;
			const tileW = snap.worldW * view.scale * scaleX;
			const tileH = snap.worldH * view.scale * scaleY;
			if (view.cameraMode !== 'fft') {
				ctx2d.drawImage(oc, view.offX * scaleX, view.offY * scaleY, tileW, tileH);
			} else {
				const originX = view.offX * scaleX;
				const originY = view.offY * scaleY;
				const firstX = originX + Math.floor(-originX / tileW) * tileW;
				const firstY = originY + Math.floor(-originY / tileH) * tileH;
				for (let y = firstY; y < h; y += tileH) {
					for (let x = firstX; x < w; x += tileW) {
						ctx2d.drawImage(oc, x, y, tileW, tileH);
					}
				}
			}
			if (typeof ctx2d.getImageData === 'function') {
				imgData = ctx2d.getImageData(0, 0, w, h);
			} else {
				rasterizePeriodic(imgData.data, w, h, sim, view, cssW, cssH, scratch, mode, false);
			}
			return true;
		}

		function draw2D(sim, view, cssW, cssH, w, h) {
			if (!ctx2d || typeof ctx2d.createImageData !== 'function') return;
			const periodic = Boolean(sim && sim.periodic && GravityFFT);
			const needB = periodic ? PERIODIC_BODIES : MAX_BODIES;
			if (w > scratch.cap || scratch.bodies < needB) {
				scratch = makeScratch(Math.max(w, scratch.cap), needB);
			}
			if (periodic && mode !== MODE_MAGNITUDE && sim.fieldStatic && typeof sim.ensurePeriodicGrid === 'function' &&
				drawPeriodicOffscreen2D(sim, view, cssW, cssH, w, h)) {
				return;
			}
			if (canvas.width !== w || canvas.height !== h || imgData === null) {
				canvas.width = w;
				canvas.height = h;
				imgData = ctx2d.createImageData(w, h);
			}
			if (periodic) {
				rasterizePeriodic(imgData.data, w, h, sim, view, cssW, cssH, scratch, mode, false);
			} else {
				rasterize2D(imgData.data, w, h, sim, view, cssW, cssH, scratch, mode);
			}
			ctx2d.putImageData(imgData, 0, 0);
		}

		function render(sim, view, cssW, cssH, slow) {
			currentSim = sim;
			if (cssW <= 0 || cssH <= 0 || view.scale <= 0) return false;
			if (glState === null && ctx2d === null) return false;
			if (glState !== null && glDiv === 1 && !(sim && sim.periodic && !sim.fieldStatic)) {
				slowStreak = slow ? slowStreak + 1 : 0;
				if (slowStreak >= SLOW_LIMIT) {
					glDiv = LOW_DIV;
					dirty = true;
				}
			}
			const wantGpu = gpuEnabled && Boolean(sim && !sim.endless) && gpuReady();
			targetSize(sim, view, cssW, cssH, sizeOut, wantGpu && glDiv === 1);
			let w = sizeOut.w;
			let h = sizeOut.h;
			if (!stateChanged(sim, view, w, h)) return false;
			const drewGpu = wantGpu && (glState !== null
				? tryDrawGpuWebGL(sim, view, cssW, cssH, w, h)
				: tryDrawGpu2D(sim, view, cssW, cssH, w, h));
			if (!drewGpu) {
				gpuActive = false;
				if (wantGpu) {
					targetSize(sim, view, cssW, cssH, sizeOut, false);
					w = sizeOut.w;
					h = sizeOut.h;
				}
				if (glState !== null) drawWebGL(sim, view, cssW, cssH, w, h);
				else draw2D(sim, view, cssW, cssH, w, h);
			}
			rememberState(sim, view, w, h);
			draws += 1;
			return true;
		}

		return {
			backend: () => (glState !== null ? 'webgl' : ctx2d !== null ? '2d' : 'lost'),
			mode: () => mode,
			setMode,
			setGpuEngine,
			gpuViewActive: () => gpuActive,
			gpuStats: () => ({
				enabled: gpuEnabled,
				active: gpuActive,
				transfers: gpuTransfers,
				lastTransferMs: gpuLastTransferMs
			}),
			setToneOptions,
			cellDiv: () => currentSim && currentSim.endless ? ENDLESS_MAG_DIV : MAG_DIV,
			stepFarBorder,
			drawFarBorder,
			farBorderReady: () => {
				let k = 0;
				while (k < BORDER_LEVELS && borderHas && borderHas[k]) k++;
				return k >= BORDER_LEVELS;
			},
			toneSetup,
			/* monotonic station-sample counter: the lazy cadence is observable
			 * (a small pan must not move it once a band is done) */
			borderSamples: () => borderSampleCount,
			scaleDiv,
			draws: () => draws,
			pixels: () => (imgData ? imgData.data : null),
			invalidate,
			render
		};
	}

	function renderBuffer(pixels, w, h, sim, view, cssW, cssH, mode, opts) {
		const periodic = Boolean(sim && sim.periodic && GravityFFT);
		const scratch = makeScratch(w, periodic ? PERIODIC_BODIES : MAX_BODIES);
		/* a pinned tone setup keeps tests and benches deterministic */
		if (opts) setToneSetup(opts.toneBase, opts.spanMag, opts.spanZone, opts.magAnchor, opts.zoneAnchor);
		if (periodic) rasterizePeriodic(pixels, w, h, sim, view, cssW, cssH, scratch, mode, false);
		else rasterize2D(pixels, w, h, sim, view, cssW, cssH, scratch, mode);
		return pixels;
	}

	const GravityField = {
		PALETTE,
		LOW_DIV,
		A_REF,
		TONE_BASE_DEF,
		TONE_BASE_MIN,
		TONE_BASE_MAX,
		TONE_SPAN_MIN,
		TONE_SPAN_MAX,
		TONE_SPAN_MAG_DEF,
		TONE_SPAN_ZONE_DEF,
		MAG_ANCHOR_MIN,
		MAG_ANCHOR_MAX,
		ZONE_ANCHOR_MIN,
		ZONE_ANCHOR_MAX,
		ZONE_ANCHOR_DEF,
		MAG_DIV,
		MAG_TICKS,
		MAG_LEGEND_TICKS,
		toneScale,
		toneScaleInv,
		toneZone,
		tonePull,
		toneSetup,
		setToneSetup,
		toneBaseAt,
		toneBasePosition,
		toneSpanAt,
		toneSpanPosition,
		magAnchorAt,
		magAnchorPosition,
		zoneAnchorAt,
		zoneAnchorPosition,
		BORDER_LEVELS,
		BORDER_D0,
		BORDER_DG,
		L_MAX,
		G_REF,
		HEAVY_G,
		SAT,
		ZONE_R,
		zoneAt,
		sampleZone,
		legendGradient,
		sampleColor,
		renderBuffer,
		create
	};

	if (typeof module !== 'undefined' && module.exports) module.exports = GravityField;
	else root.GravityField = GravityField;
})(typeof globalThis !== 'undefined' ? globalThis : this);
