/* steel-skin.js — brushed-steel cutwork skin: live canvas texture factory + demo UI
   The metal comes from the same recipe as prototype/skin-metal/draw-steel-cutwork.html
   (anisotropic brushed grain, seam grooves, cutwork heightfield, polish rings on
   chamfers, key-light spec) but rendered once into 2D tiles instead of raymarched
   per frame. Tiles feed CSS variables as dataURLs, so the skin ships with zero
   image assets; "Bake" exports the same tiles as PNGs for a static build.
   file:// friendly, classic script, no modules. */

(function () {
	"use strict";

	/* ── pure texture factory (no DOM — also runs under node) ───────────── */

	function clamp(v, a, b) {
		return v < a ? a : (v > b ? b : v);
	}

	function smoothstep(a, b, x) {
		var t = clamp((x - a) / (b - a), 0, 1);
		return t * t * (3 - 2 * t);
	}

	/* integer hash -> [0,1), same family as the shader's hash12 */
	function hash2(ix, iy, seed) {
		var n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
		n = Math.imul(n ^ (n >>> 13), 1274126177);
		return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
	}

	/* quintic value noise (C2 — streaks never show cell segmentation) */
	function vnoise(x, y, seed) {
		var ix = Math.floor(x), iy = Math.floor(y);
		var fx = x - ix, fy = y - iy;
		var ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
		var uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
		var a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
		var c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
		return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
	}

	function fbm(x, y, seed, oct) {
		var s = 0, amp = 0.5, f = 1, norm = 0;
		for (var i = 0; i < oct; i++) {
			s += amp * vnoise(x * f, y * f, seed + i * 17);
			norm += amp;
			amp *= 0.5;
			f *= 2.03;
		}
		return s / norm;
	}

	function hexRgb(hex) {
		return [
			parseInt(hex.slice(1, 3), 16) / 255,
			parseInt(hex.slice(3, 5), 16) / 255,
			parseInt(hex.slice(5, 7), 16) / 255
		];
	}

	/* tint presets: one material recipe, three liveries (swap = regen) */
	var TINTS = {
		imperial: { dark: "#232f3d", light: "#6b7d90", brass: "#b08d57", cutwork: "#2c3a49", glass: "#9fd8e8" },
		graphite: { dark: "#1c1e20", light: "#5c6166", brass: "#8a8f94", cutwork: "#26282b", glass: "#a8c4cc" },
		patina:   { dark: "#1f2f2c", light: "#5f7a72", brass: "#b08d57", cutwork: "#263b36", glass: "#a8d8c8" }
	};

	/* tile catalogue: name -> height type + material params */
	var TILE_DEFS = [
		{ name: "dark",    label: "dark · structural", type: "plate",   tintKey: "dark",    rough: 0.55, seamCells: 3, seamDepth: 0.16, seed: 11 },
		{ name: "light",   label: "light · buttons",   type: "plate",   tintKey: "light",   rough: 0.38, seamCells: 4, seamDepth: 0.12, seed: 23 },
		{ name: "brass",   label: "brass · trim",      type: "plate",   tintKey: "brass",   rough: 0.30, seamCells: 6, seamDepth: 0.08, seed: 37 },
		{ name: "cutwork", label: "cutwork · frieze",  type: "cutwork", tintKey: "cutwork", rough: 0.45, cutCells: 4, seed: 51 },
		{ name: "glass",   label: "glass · frost",     type: "frost",   tintKey: "glass",   rough: 0.25, seed: 67 }
	];

	var DEFAULT_PARAMS = {
		grainAngle: -8, lightAz: 225, lightEl: 55, heightScale: 2.2,
		exposure: 1.0, size: 256, tint: "imperial",
		seamScale: 1.0, cutDensity: 1.0, roughScale: 1.0
	};

	/* heightfield: 0.5 = flat sheet, lower = groove / hole, higher = raised */
	function buildHeight(size, def, params, out) {
		var x, y, idx;
		if (def.type === "plate") {
			var cell = size / def.seamCells;
			var w = 2.2;
			var depth = def.seamDepth * params.seamScale;
			for (y = 0; y < size; y++) {
				var fy = y / cell; fy -= Math.floor(fy);
				var dy = Math.min(fy, 1 - fy) * cell;
				for (x = 0; x < size; x++) {
					var fx = x / cell; fx -= Math.floor(fx);
					var dx = Math.min(fx, 1 - fx) * cell;
					var d = dx < dy ? dx : dy;
					var groove = d < w ? 0.5 + 0.5 * Math.cos(Math.PI * d / w) : 0;
					out[y * size + x] = 0.5 - groove * depth;
				}
			}
			return;
		}
		if (def.type === "cutwork") {
			var cells = def.cutCells;
			var csize = size / cells;
			var dens = params.cutDensity;
			var r = csize * 0.33 * dens;
			var r2 = csize * 0.15 * dens;
			for (y = 0; y < size; y++) {
				var cy = Math.floor(y / csize);
				var ly = y - (cy + 0.5) * csize;
				var py = y - cy * csize;
				for (x = 0; x < size; x++) {
					var cx = Math.floor(x / csize);
					var lx = x - (cx + 0.5) * csize;
					var px = x - cx * csize;
					var d = Math.sqrt(lx * lx + ly * ly);
					var t = smoothstep(r * 0.55, r, d);
					var h = 0.12 + 0.38 * t;
					var dc = Math.min(
						Math.sqrt(px * px + py * py),
						Math.sqrt((csize - px) * (csize - px) + py * py),
						Math.sqrt(px * px + (csize - py) * (csize - py)),
						Math.sqrt((csize - px) * (csize - px) + (csize - py) * (csize - py))
					);
					var t2 = smoothstep(r2 * 0.5, r2, dc);
					var h2 = 0.18 + 0.32 * t2;
					out[y * size + x] = h < h2 ? h : h2;
				}
			}
			return;
		}
		/* frost: fine-scale bumps only, no large swell (reads as grain, not cloud) */
		for (y = 0; y < size; y++) {
			for (x = 0; x < size; x++) {
				idx = y * size + x;
				out[idx] = 0.5 + 0.36 * (fbm(x * 0.12, y * 0.12, def.seed, 3) - 0.5);
			}
		}
	}

	/* shade a heightfield into RGBA bytes: brushed grain + chamfer polish
	   rings + anisotropic key spec + recess AO, mirroring the WebGL shader */
	function shadeTile(size, def, params, out) {
		var H = new Float32Array(size * size);
		buildHeight(size, def, params, H);
		var tint = hexRgb(TINTS[params.tint][def.tintKey]);
		var lum = (tint[0] + tint[1] + tint[2]) / 3;
		var F0 = 0.25 + 0.37 * lum;
		var a = params.grainAngle * Math.PI / 180;
		var tx = Math.cos(a), ty = Math.sin(a);
		var px = -ty, py = tx;
		var az = params.lightAz * Math.PI / 180;
		var el = params.lightEl * Math.PI / 180;
		var lx = Math.cos(az) * Math.cos(el), ly = Math.sin(az) * Math.cos(el), lz = Math.sin(el);
		var hs = params.heightScale;
		var rough0 = clamp(def.rough * params.roughScale, 0.05, 1);
		var s1 = def.seed + 1, s2 = def.seed + 2, s3 = def.seed + 3;
		var s4 = def.seed + 4, s5 = def.seed + 5, s6 = def.seed + 6;
		var isFrost = def.type === "frost";
		var x, y, idx, o;
		for (y = 0; y < size; y++) {
			var yu = (y - 1 + size) % size, yd = (y + 1) % size;
			for (x = 0; x < size; x++) {
				var xl = (x - 1 + size) % size, xr = (x + 1) % size;
				idx = y * size + x;
				var h = H[idx];
				var dhdx = (H[y * size + xr] - H[y * size + xl]) * 0.5 * hs;
				var dhdy = (H[yd * size + x] - H[yu * size + x]) * 0.5 * hs;
				var inv = 1 / Math.sqrt(dhdx * dhdx + dhdy * dhdy + 1);
				var nx = -dhdx * inv, ny = -dhdy * inv, nz = inv;
				var slope = Math.sqrt(dhdx * dhdx + dhdy * dhdy);
				var wall = smoothstep(0.08, 0.28, slope);
				var flat = 1 - wall;
				var sp = x * px + y * py;
				var al = x * tx + y * ty;
				var grain;
				if (isFrost) {
					/* frost: fine uniform speckle, only a whisper of large swell */
					grain = (fbm(sp * 0.15, al * 0.15, def.seed, 3) - 0.5) * 0.9
						+ (fbm(sp * 0.03, al * 0.03, def.seed + 7, 2) - 0.5) * 0.15;
				} else {
					/* brushed grain: noise stretched ~15:1 along the brush lines */
					var b0 = vnoise(sp * 0.014, al * 0.0010, s1) - 0.5;
					var b1 = vnoise(sp * 0.040, al * 0.0025, s2) - 0.5;
					var b2 = vnoise(sp * 0.10, al * 0.006, s3) - 0.5;
					var b3 = vnoise(sp * 0.22, al * 0.014, s4) - 0.5;
					var gouge = Math.pow(vnoise(sp * 0.035, al * 0.002, s5), 3) - 0.10;
					grain = (b0 * 0.28 + b1 * 0.50 + b2 * 0.38 + b3 * 0.24) * 0.85 + gouge * 0.65;
				}
				var streak = grain * flat;
				var wob = (fbm(x * 0.02, y * 0.02, s6, 2) - 0.5) * 1.5;
				var ring = Math.sin(h * 55 + wob) * wall;
				var cutF = smoothstep(0.02, 0.12, 0.5 - h);
				var f = (1 + grain * 0.28) * (1 - cutF * 0.32) * (1 + wall * 0.10) * (1 + ring * 0.12);
				var rough = clamp(rough0 * (1 + grain * 0.32) * (1 + ring * 0.40), 0.03, 1);
				rough = rough + (rough * 0.15 - rough) * wall;
				rough = rough + (Math.min(rough * 1.7, 1) - rough) * cutF * 0.6;
				var ndl = nx * lx + ny * ly + nz * lz;
				if (ndl < 0) ndl = 0;
				var ao = 0.72 + 0.28 * h;
				var env = 0.25 + 0.45 * ndl;
				var hx = lx, hy = ly, hz = lz + 1;
				var hl = Math.sqrt(hx * hx + hy * hy + hz * hz);
				hx /= hl; hy /= hl; hz /= hl;
				var nh = nx * hx + ny * hy + nz * hz;
				if (nh < 0) nh = 0;
				var ht = hx * tx + hy * ty;
				var hp = hx * px + hy * py;
				var ax = (0.55 + (0.105 - 0.55) * wall) * (0.6 + rough * 0.9);
				var ay = (0.26 + (0.09 - 0.26) * wall) * (0.6 + rough * 0.9);
				var e = -2 * ((ht * ht) / (ax * ax) + (hp * hp) / (ay * ay)) / (1 + nh);
				var spec = Math.exp(e) * (0.35 + 0.65 * nh * nh * nh) * (1 - rough * 0.4);
				var F = F0 + (1 - F0) * Math.pow(1 - nz, 5);
				var dif = (0.12 + 0.55 * ndl) * (1 - cutF * 0.38);
				var base = F * (env * 0.9 + spec * 1.4) * ao;
				var k = (1 - F) * dif * ao;
				var cr = base + k * tint[0] * f;
				var cg = base + k * tint[1] * f;
				var cb = base + k * tint[2] * f;
				if (isFrost) {
					var sheen = 0.05 * smoothstep(0, 1, (x / size) * 0.7 + (y / size) * 0.3);
					cr += sheen; cg += sheen; cb += sheen;
				}
				var dither = (hash2(x, y, def.seed + 99) - 0.5) / 255;
				o = idx * 4;
				out[o] = clamp(cr, 0, 1) * 255 * params.exposure + dither;
				out[o + 1] = clamp(cg, 0, 1) * 255 * params.exposure + dither;
				out[o + 2] = clamp(cb, 0, 1) * 255 * params.exposure + dither;
				out[o + 3] = 255;
			}
		}
	}

	/* mirror-blend the outer strip so the tile wraps seamlessly */
	function featherWrap(size, data, feather) {
		var x, y, i, w, a, b, o1, o2;
		for (y = 0; y < size; y++) {
			for (x = 0; x < feather; x++) {
				w = 0.5 * (1 - x / feather);
				o1 = (y * size + x) * 4;
				o2 = (y * size + (size - 1 - x)) * 4;
				for (i = 0; i < 3; i++) {
					a = data[o1 + i]; b = data[o2 + i];
					data[o1 + i] = a + (b - a) * w;
					data[o2 + i] = b + (a - b) * w;
				}
			}
		}
		for (x = 0; x < size; x++) {
			for (y = 0; y < feather; y++) {
				w = 0.5 * (1 - y / feather);
				o1 = (y * size + x) * 4;
				o2 = ((size - 1 - y) * size + x) * 4;
				for (i = 0; i < 3; i++) {
					a = data[o1 + i]; b = data[o2 + i];
					data[o1 + i] = a + (b - a) * w;
					data[o2 + i] = b + (a - b) * w;
				}
			}
		}
	}

	function shadeTileImage(size, def, params) {
		var data = new Uint8ClampedArray(size * size * 4);
		shadeTile(size, def, params, data);
		featherWrap(size, data, 24);
		return data;
	}

	if (typeof module !== "undefined" && module.exports) {
		module.exports = {
			clamp: clamp, smoothstep: smoothstep, hash2: hash2, vnoise: vnoise, fbm: fbm,
			buildHeight: buildHeight, shadeTile: shadeTile, shadeTileImage: shadeTileImage,
			featherWrap: featherWrap, TILE_DEFS: TILE_DEFS, TINTS: TINTS, DEFAULT_PARAMS: DEFAULT_PARAMS
		};
	}
	if (typeof document === "undefined") return;

	/* ── DOM: tiles -> CSS variables, starfield, lab wiring ────────────── */

	function $(id) { return document.getElementById(id); }

	var params = {};
	for (var key in DEFAULT_PARAMS) params[key] = DEFAULT_PARAMS[key];

	function makeTileCanvas(size, def) {
		var canvas = document.createElement("canvas");
		canvas.width = size;
		canvas.height = size;
		var ctx = canvas.getContext("2d");
		var img = ctx.createImageData(size, size);
		img.data.set(shadeTileImage(size, def, params));
		ctx.putImageData(img, 0, 0);
		return canvas;
	}

	var tileCanvases = {};

	function generateAll() {
		var size = params.size;
		var root = document.documentElement;
		for (var i = 0; i < TILE_DEFS.length; i++) {
			var def = TILE_DEFS[i];
			var canvas = makeTileCanvas(size, def);
			tileCanvases[def.name] = canvas;
			root.style.setProperty("--texel-" + def.name, "url(" + canvas.toDataURL() + ")");
			var preview = document.querySelector("[data-tile='" + def.name + "']");
			if (preview) {
				var pctx = preview.getContext("2d");
				pctx.clearRect(0, 0, preview.width, preview.height);
				pctx.drawImage(canvas, 0, 0, preview.width, preview.height);
			}
		}
		updateCssOut();
	}

	function bakedCss() {
		var lines = [":root {"];
		for (var i = 0; i < TILE_DEFS.length; i++) {
			var n = TILE_DEFS[i].name;
			lines.push("\t--texel-" + n + ": url(\"textures/steel-" + n + ".png\");");
		}
		lines.push("}");
		lines.push("/* save the five PNGs from Bake into textures/ — same names, nothing else changes */");
		return lines.join("\n");
	}

	function updateCssOut() {
		var el = $("cssOut");
		if (el) el.textContent = bakedCss();
	}

	/* starfield + planet + trajectory behind the panels */
	var bg = $("bg");
	var bctx = bg.getContext("2d");
	var stars = [];
	var shipT = -1;

	function initStars() {
		bg.width = window.innerWidth;
		bg.height = window.innerHeight;
		stars = [];
		for (var i = 0; i < 150; i++) {
			stars.push({
				x: Math.random() * bg.width,
				y: Math.random() * bg.height,
				r: Math.random() * 1.2 + 0.3,
				tw: Math.random() * Math.PI * 2
			});
		}
	}

	function drawBg(t) {
		var w = bg.width, h = bg.height;
		bctx.fillStyle = "#04070d";
		bctx.fillRect(0, 0, w, h);
		var i, s, a;
		for (i = 0; i < stars.length; i++) {
			s = stars[i];
			a = 0.30 + 0.45 * (0.5 + 0.5 * Math.sin(t * 0.0014 + s.tw));
			bctx.fillStyle = "rgba(200,224,255," + a.toFixed(3) + ")";
			bctx.beginPath();
			bctx.arc(s.x, s.y, s.r, 0, 6.2832);
			bctx.fill();
		}
		/* planet with terminator */
		var px = w * 0.60, py = h * 0.40, pr = Math.min(w, h) * 0.16;
		var grad = bctx.createRadialGradient(px - pr * 0.4, py - pr * 0.4, pr * 0.1, px, py, pr);
		grad.addColorStop(0, "#8fb8d8");
		grad.addColorStop(0.55, "#3d6a92");
		grad.addColorStop(1, "#0d1c2c");
		bctx.fillStyle = grad;
		bctx.beginPath();
		bctx.arc(px, py, pr, 0, 6.2832);
		bctx.fill();
		bctx.fillStyle = "rgba(4,7,13,0.55)";
		bctx.beginPath();
		bctx.arc(px + pr * 0.45, py + pr * 0.25, pr * 0.92, 0, 6.2832);
		bctx.fill();
		/* orbit ring */
		bctx.strokeStyle = "rgba(103,224,255,0.28)";
		bctx.lineWidth = 1;
		bctx.beginPath();
		bctx.ellipse(px, py, pr * 1.55, pr * 0.42, -0.35, 0, 6.2832);
		bctx.stroke();
		/* trajectory arc + ship */
		var ax = px - pr * 0.4, ay = py + pr * 0.2;
		var bx = w * 0.30, by = h * 0.58;
		var cx = (ax + bx) / 2, cy = Math.min(ay, by) - h * 0.16;
		bctx.strokeStyle = "rgba(255,207,110,0.75)";
		bctx.lineWidth = 1.4;
		bctx.setLineDash([6, 5]);
		bctx.beginPath();
		bctx.moveTo(ax, ay);
		bctx.quadraticCurveTo(cx, cy, bx, by);
		bctx.stroke();
		bctx.setLineDash([]);
		if (shipT >= 0) {
			var u = 1 - shipT;
			var sx = u * u * ax + 2 * u * shipT * cx + shipT * shipT * bx;
			var sy = u * u * ay + 2 * u * shipT * cy + shipT * shipT * by;
			bctx.fillStyle = "#ffcf6e";
			bctx.beginPath();
			bctx.arc(sx, sy, 3.4, 0, 6.2832);
			bctx.fill();
			bctx.strokeStyle = "rgba(255,207,110,0.5)";
			bctx.beginPath();
			bctx.arc(sx, sy, 8, 0, 6.2832);
			bctx.stroke();
			shipT += 0.006;
			if (shipT > 1) shipT = -1;
		}
		requestAnimationFrame(drawBg);
	}

	/* skin switch: solid <-> glass over the same anatomy */
	var skin = "mixed";
	var switchBtn = $("switchBtn");
	function applySwitch() {
		var panels = document.querySelectorAll("[data-skin]");
		var next = skin === "glass" ? "solid" : "glass";
		skin = next;
		for (var i = 0; i < panels.length; i++) {
			panels[i].className = panels[i].className.replace(/\bpanel-(solid|glass)\b/, "panel-" + next);
		}
		switchBtn.textContent = "switch: " + (next === "glass" ? "solid" : "glass");
	}
	switchBtn.addEventListener("click", applySwitch);

	/* ornament toggle */
	var ornBtn = $("ornBtn");
	ornBtn.addEventListener("click", function () {
		var off = document.body.classList.toggle("no-ornament");
		ornBtn.textContent = "ornament: " + (off ? "off" : "on");
	});

	/* launch: ship flies the arc, bridge flashes */
	var bridge = document.querySelector(".bridge");
	$("launchBtn").addEventListener("click", function () {
		shipT = 0;
		if (bridge.classList.contains("burn")) return;
		bridge.classList.add("burn");
		setTimeout(function () { bridge.classList.remove("burn"); }, 900);
	});

	/* fold buttons + career tabs (visual only) */
	var folds = document.querySelectorAll("[data-fold]");
	for (var fi = 0; fi < folds.length; fi++) {
		folds[fi].addEventListener("click", function () {
			var panel = this.closest ? this.closest(".panel") : null;
			if (panel) panel.classList.toggle("folded");
		});
	}
	var tabs = document.querySelectorAll(".careerTab");
	for (var ti = 0; ti < tabs.length; ti++) {
		tabs[ti].addEventListener("click", function () {
			for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove("on");
			this.classList.add("on");
		});
	}

	/* lab: sliders -> params -> regenerate (debounced) */
	var regenTimer = 0;
	function scheduleRegen() {
		clearTimeout(regenTimer);
		regenTimer = setTimeout(regenerate, 350);
	}

	function regenerate() {
		var btn = $("regenBtn");
		btn.disabled = true;
		btn.textContent = "generating…";
		setTimeout(function () {
			generateAll();
			btn.disabled = false;
			btn.textContent = "regenerate";
		}, 30);
	}

	function bindSlider(id, valId, apply, fmt) {
		var el = $(id);
		var val = $(valId);
		function sync() {
			apply(parseFloat(el.value));
			if (val) val.textContent = fmt(parseFloat(el.value));
			scheduleRegen();
		}
		el.addEventListener("input", sync);
		sync();
	}

	bindSlider("sGrain", "vGrain", function (v) { params.grainAngle = v; }, function (v) { return v.toFixed(0) + "°"; });
	bindSlider("sLight", "vLight", function (v) { params.lightAz = v; }, function (v) { return v.toFixed(0) + "°"; });
	bindSlider("sRough", "vRough", function (v) { params.roughScale = v; }, function (v) { return "×" + v.toFixed(2); });
	bindSlider("sSeam", "vSeam", function (v) { params.seamScale = v; }, function (v) { return "×" + v.toFixed(2); });
	bindSlider("sCut", "vCut", function (v) { params.cutDensity = v; }, function (v) { return "×" + v.toFixed(2); });

	var sizeSel = $("sSize");
	sizeSel.addEventListener("change", function () {
		params.size = parseInt(sizeSel.value, 10);
		regenerate();
	});
	var tintSel = $("sTint");
	tintSel.addEventListener("change", function () {
		params.tint = tintSel.value;
		regenerate();
	});

	$("regenBtn").addEventListener("click", regenerate);

	/* bake: download every tile as PNG (same bytes the CSS vars point at) */
	$("bakeBtn").addEventListener("click", function () {
		for (var i = 0; i < TILE_DEFS.length; i++) {
			var def = TILE_DEFS[i];
			var canvas = tileCanvases[def.name];
			if (!canvas) continue;
			(function (cv, name) {
				cv.toBlob(function (blob) {
					if (!blob) return;
					var a = document.createElement("a");
					a.href = URL.createObjectURL(blob);
					a.download = "steel-" + name + "-" + params.size + ".png";
					a.click();
					setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
				}, "image/png");
			})(canvas, def.name);
		}
		updateCssOut();
	});

	/* copy the baked CSS snippet */
	$("copyBtn").addEventListener("click", function () {
		var btn = this;
		var text = bakedCss();
		function done() {
			btn.textContent = "copied ✓";
			setTimeout(function () { btn.textContent = "copy CSS"; }, 1500);
		}
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(text).then(done, function () {
				var pre = $("cssOut");
				if (pre) { pre.focus(); }
				btn.textContent = "select the CSS below";
			});
		} else {
			btn.textContent = "select the CSS below";
		}
	});

	/* lab collapse */
	$("labToggle").addEventListener("click", function () {
		$("lab").classList.toggle("collapsed");
	});

	initStars();
	window.addEventListener("resize", initStars);
	requestAnimationFrame(drawBg);
	generateAll();
})();
