/*
 * Canvas view state and projection: space/field/potential view mode, overlay resize, HUD rects and hit tests, world<->screen coords, slot accessors, playback and the photo deck tick.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

/* the trajectory checkboxes (0.7.51): trails and predicted work in every
 * mode; career alone locks predicted until the selected company's HQ holds
 * the radar — the facility is the asset, the checkbox is the view */
function syncTrajectoryUi(career) {
	if (trailViewEl) trailViewEl.checked = trailRivalsOn;
	if (!predViewEl) return;
	predViewEl.disabled = Boolean(career) && !career.radar;
	predViewEl.checked = predRivalsOn;
}

function refreshViewUi() {
	if (document.body && document.body.classList) {
		document.body.classList.toggle('periodicWorld', periodicMode);
	}
	/* the full-area frame is classic-only: hidden on a periodic torus and on
	 * the max-distance strip, whose camera fits the live world size (0.8.1 §2) */
	const fullHidden = periodicMode || endlessMode || maxDistRule() ||
		(scene.cameraMode && scene.cameraMode() !== 'fixed');
	if (viewFullLabelEl) viewFullLabelEl.hidden = fullHidden;
	if (viewFullEl) {
		viewFullEl.hidden = fullHidden;
		viewFullEl.checked = !fullHidden && scene.view.frame === FRAME_FULL;
		viewFullEl.disabled = fullHidden;
	}
	syncCameraUi();
	if (viewSpaceEl) viewSpaceEl.checked = viewMode === VIEW_SPACE;
	if (viewFieldEl) viewFieldEl.checked = viewMode === VIEW_FIELD;
	if (viewPotentialEl) viewPotentialEl.checked = viewMode === VIEW_POTENTIAL;
	if (viewMagnitudeEl) viewMagnitudeEl.checked = viewMode === VIEW_MAGNITUDE;
	if (potentialLegendEl) potentialLegendEl.hidden = viewMode !== VIEW_POTENTIAL && viewMode !== VIEW_MAGNITUDE;
	const radiusVisible = viewMode === VIEW_POTENTIAL || viewMode === VIEW_MAGNITUDE;
	if (viewRadiusBtnEl) viewRadiusBtnEl.hidden = !radiusVisible;
	if (!radiusVisible && viewRadiusMenuOpen) setViewRadiusMenu(false);
	if (viewToneBaseEl) viewToneBaseEl.disabled = viewMode !== VIEW_MAGNITUDE;
	if (careerCleanEl) careerCleanEl.checked = cleanCareerView;
	syncTrajectoryUi(careerRule() ? activeCareer() : null);
	if (!viewTagEl) return;
	if (viewMode === VIEW_SPACE || !fieldRenderer) {
		const lost = fieldRenderer !== null && fieldRenderer.backend() === 'lost';
		viewTagEl.textContent = lost ? 'space · field lost' : 'space';
		viewTagEl.title = lost
			? 'gravity field paused: the WebGL context was lost · f retries once it restores'
			: 'starfield backdrop and gravity well rings';
		return;
	}
	if (periodicMode) {
		const moving = mode === MODE_PORTS;
		const backend = moving ? '1/' + GravityField.LOW_DIV : 'FFT';
		const how = moving
			? '1/' + GravityField.LOW_DIV + ' periodic min-image raster'
			: 'shared CIC-FFT grid';
		if (viewMode === VIEW_POTENTIAL) {
			viewTagEl.textContent = 'periodic φ · ' + backend;
			viewTagEl.title = 'mean-zero periodic Plummer potential: blue repels (φ > 0), clear near mean, green pulls (φ < 0), red deep well · ' + how;
			return;
		}
		if (viewMode === VIEW_MAGNITUDE) {
			viewTagEl.textContent = 'magnitude · ' + backend;
			viewTagEl.title = 'log-compressed periodic pull magnitude |a|, blue repels · b ' + viewToneBase.toFixed(1) + ' · ' + how;
			return;
		}
		viewTagEl.textContent = 'hue · grad · ' + backend;
		viewTagEl.title = 'hue = periodic pull direction · lightness = potential gradient · ' + how;
		return;
	}
	const gl = fieldRenderer.backend() === 'webgl';
	const div = fieldRenderer.scaleDiv();
	const backend = gl ? 'WebGL' + (div > 1 ? ' 1/' + div : '') : '1/' + div;
	const how = gl ? 'WebGL shader' : '1/' + div + ' 2D raster';
	if (viewMode === VIEW_MAGNITUDE) {
		const cellDiv = fieldRenderer.cellDiv ? fieldRenderer.cellDiv() : GravityField.MAG_DIV;
		viewTagEl.textContent = 'magnitude · ' + (gl ? 'WebGL' + (div > 1 ? ' 1/' + div : '') : '1/' + div + ' grid · 1/' + cellDiv);
		viewTagEl.title = 'log-compressed pull magnitude |a|: green light, amber strong, red from ' +
			magnitudeTickLabel(GravityField.toneRefValue()) + ' px/s², blue repels · b ' +
			viewToneBase.toFixed(1) + ' · ' + how;
		return;
	}
	if (viewMode === VIEW_POTENTIAL) {
		viewTagEl.textContent = 'potential · ' + backend;
		viewTagEl.title = 'gravity zones, no direction: blue repels (g < 0), clear near 0, green pulls, red heavy (g ≥ +2) · ' + how;
		return;
	}
	viewTagEl.textContent = 'hue · grad · ' + backend;
	viewTagEl.title = 'hue = pull direction · lightness = potential gradient · ' + how;
}

/* real |a| value for a magnitude legend tick: the fitted tone law read back
 * at tone z — these labels are the point of the auto-fit (the ramp's anchors
 * are real px/s² values of this run, not an abstract scale) */
function magnitudeTickLabel(v) {
	if (!(v > 0)) return '0';
	if (v >= 10) return String(Math.round(v));
	if (v >= 1) return String(Math.round(v * 10) / 10);
	if (v >= 0.01) return String(Math.round(v * 100) / 100);
	return v.toExponential(0);
}

function magnitudeToneAt(z, base, ref) {
	return ref * (Math.pow(base, z / 2) - 1) / (base - 1);
}

/* Both legends share the palette; only the scale and tick labels differ. */
function paintZoneLegend() {
	if (!zoneBarEl || !potentialLegendEl || !root.GravityField) return;
	const magnitude = viewMode === VIEW_MAGNITUDE;
	const lo = magnitude ? 0 : GravityGame.PLANET_GRAVITY_MIN;
	const hi = 5;
	zoneBarEl.style.backgroundImage = GravityField.legendGradient(lo, hi);
	potentialLegendEl.style.setProperty('--lo', lo);
	potentialLegendEl.style.setProperty('--hi', hi);
	const potentialTicks = $('zonePotentialTicks');
	const magnitudeTicks = $('zoneMagnitudeTicks');
	const potentialWords = $('zonePotentialWords');
	const magnitudeWords = $('zoneMagnitudeWords');
	if (potentialTicks) potentialTicks.hidden = magnitude;
	if (magnitudeTicks) magnitudeTicks.hidden = !magnitude;
	if (potentialWords) potentialWords.hidden = magnitude;
	if (magnitudeWords) magnitudeWords.hidden = !magnitude;
	if (magnitude) {
		const ref = GravityField.toneRefValue();
		const ticks = GravityField.MAG_LEGEND_TICKS;
		for (let i = 0; i < ticks.length; i++) {
			const el = $('zoneMagTick' + i);
			if (el) el.textContent = magnitudeTickLabel(magnitudeToneAt(ticks[i], viewToneBase, ref));
		}
		const heavy = $('zoneMagHeavy');
		if (heavy) heavy.textContent = 'red at ' + magnitudeTickLabel(ref);
	}
	potentialLegendEl.title = magnitude
		? 'log-compressed pull magnitude |a|, red from ' + magnitudeTickLabel(GravityField.toneRefValue()) +
			' px/s² · b ' + viewToneBase.toFixed(1) + ' · blue is repulsion'
		: 'each planet spreads its g around it and nearby planets add up · clear is about 0, solid from 1 up';
}

function setViewMagnitudePrefs(base, farBorder, persist) {
	viewToneBase = Math.max(1.5, Math.min(200, Number(base) || 3));
	viewFarBorder = Boolean(farBorder);
	if (viewToneBaseEl) viewToneBaseEl.value = String(Math.round(GravityField.tonePosition(viewToneBase)));
	if (viewToneBaseLabelEl) viewToneBaseLabelEl.textContent = 'b ' + viewToneBase.toFixed(viewToneBase < 10 ? 1 : 0);
	if (viewFarBorderEl) viewFarBorderEl.checked = viewFarBorder;
	if (fieldRenderer && fieldRenderer.setMagnitudeOptions) {
		fieldRenderer.setMagnitudeOptions(viewToneBase, viewFarBorder);
		fieldRenderer.invalidate();
	}
	if (persist) {
		saveSetting('viewToneBase', viewToneBase);
		saveSetting('farBorder', viewFarBorder);
	}
	paintZoneLegend();
	refreshViewUi();
}

function setViewRadiusMenu(open) {
	viewRadiusMenuOpen = Boolean(open);
	if (viewRadiusMenuEl) viewRadiusMenuEl.hidden = !viewRadiusMenuOpen;
	if (viewRadiusBtnEl) viewRadiusBtnEl.setAttribute('aria-expanded', viewRadiusMenuOpen ? 'true' : 'false');
}

/* a lost WebGL context falls back to the starfield until `webglcontextrestored`
 * rebuilds the shader and automatically restores the requested view */
function activeFieldView() {
	return viewDesired !== VIEW_SPACE &&
		(!fieldRenderer || fieldRenderer.backend() !== 'lost');
}

function syncViewState() {
	viewMode = activeFieldView() ? viewDesired : VIEW_SPACE;
	if (fieldRenderer) {
		fieldRenderer.setMode(viewMode);
		if (fieldRenderer.setMagnitudeOptions) {
			fieldRenderer.setMagnitudeOptions(viewToneBase, viewFarBorder);
		}
	}
	if (fieldCanvas) fieldCanvas.hidden = viewMode === VIEW_SPACE;
	if (scene.setBackdrop) scene.setBackdrop(viewMode === VIEW_SPACE);
	if (viewMode !== VIEW_SPACE && fieldRenderer) fieldRenderer.invalidate();
	refreshViewUi();
	paintZoneLegend();
	hudAt = -Infinity;
}

function fieldLost() {
	syncViewState();
}

function setViewMode(next) {
	viewDesired = VIEW_MODES.includes(next) ? next : VIEW_SPACE;
	saveSetting('view', viewDesired);
	syncViewState();
}

function nextViewMode() {
	return VIEW_MODES[(VIEW_MODES.indexOf(viewMode) + 1) % VIEW_MODES.length];
}

/* the zoom switch: `main` frames the planet field, `full` zooms out to the
 * whole flight area, where a ship that left the canvas is still visible */
function setViewFrame(next) {
	if (!scene.setFrame(next)) return false;
	saveSetting('viewFull', scene.view.frame === FRAME_FULL);
	if (fieldRenderer) fieldRenderer.invalidate();
	refreshViewUi();
	hudAt = -Infinity;
	return true;
}

function toggleViewFrame() {
	return setViewFrame(scene.view.frame === FRAME_FULL ? FRAME_MAIN : FRAME_FULL);
}

function cameraViewActive() {
	return scene.cameraMode && scene.cameraMode() !== 'fixed';
}

function syncCameraUi() {
	if (cameraControlsEl) cameraControlsEl.hidden = !cameraViewActive();
	if (cameraFollowEl) cameraFollowEl.checked = cameraFollowOn;
	if (cameraZoomReadoutEl) {
		const zoom = cameraZoom.toFixed(1);
		cameraZoomReadoutEl.textContent = (zoom.endsWith('.0') ? zoom.slice(0, -2) : zoom) + '×';
	}
}

function setCameraFollow(next) {
	cameraFollowOn = Boolean(next);
	if (scene.setCameraFollow) scene.setCameraFollow(cameraFollowOn);
	saveSetting('cameraFollow', cameraFollowOn);
	syncCameraUi();
	return cameraFollowOn;
}

function setCameraZoom(next, anchorX, anchorY) {
	if (!scene.setCameraZoom || !scene.setCameraZoom(next, anchorX, anchorY)) return false;
	cameraZoom = scene.view.zoom;
	saveSetting('cameraZoom', cameraZoom);
	if (fieldRenderer) fieldRenderer.invalidate();
	syncCameraUi();
	hudAt = -Infinity;
	return true;
}

function changeCameraZoom(factor, anchorX, anchorY) {
	return setCameraZoom(scene.view.zoom * factor, anchorX, anchorY);
}

function resizeOverlay() {
	const width = window.innerWidth;
	const height = window.innerHeight;
	const dpr = view.dpr;
	canvas.width = Math.round(width * dpr);
	canvas.height = Math.round(height * dpr);
	canvas.style.width = width + 'px';
	canvas.style.height = height + 'px';
	if (fieldCanvas) {
		fieldCanvas.style.width = width + 'px';
		fieldCanvas.style.height = height + 'px';
	}
	if (fieldRenderer) fieldRenderer.invalidate();
	reserveGameFooter();
	measureHudRects();
}

/* panel rects for the world plates (3 panels × 4 numbers): refreshed on resize and
 * whenever the HUD content changes, never per frame */
const hudRects = new Float64Array(12);
const hudRectEls = [$('cargoHud'), $('leftHud'), $('flightHud')];

function measureHudRects() {
	for (let i = 0; i < hudRectEls.length; i++) {
		const el = hudRectEls[i];
		const r = el && !el.hidden ? el.getBoundingClientRect() : null;
		const o = i * 4;
		hudRects[o] = r ? r.left : 0;
		hudRects[o + 1] = r ? r.top : 0;
		hudRects[o + 2] = r ? r.right : 0;
		hudRects[o + 3] = r ? r.bottom : 0;
	}
}

/* does a screen rect cross one of the panels? */
function rectUnderHud(x, y, width, height) {
	for (let i = 0; i < hudRectEls.length; i++) {
		const o = i * 4;
		const right = hudRects[o + 2];
		const bottom = hudRects[o + 3];
		if (right <= hudRects[o] || bottom <= hudRects[o + 1]) continue;
		if (x >= right || x + width <= hudRects[o]) continue;
		if (y >= bottom || y + height <= hudRects[o + 1]) continue;
		return true;
	}
	return false;
}

/* the wrapped game footer grows; both HUD columns stop above it, and the
 * right cargo HUD also stops above the separate bottom launch/helpers panel */
function reserveGameFooter() {
	if (!cargoHudEl) return;
	const vv = root.visualViewport;
	const vh = vv && vv.height > 0 ? vv.height : window.innerHeight;
	if (!(vh > 0)) return;
	const hudRect = cargoHudEl.getBoundingClientRect();
	const hudTop = hudRect.top > 0 && hudRect.top < vh * 0.5 ? hudRect.top : 14;
	const footerEl = $('gameControls');
	const rect = footerEl ? footerEl.getBoundingClientRect() : null;
	let bottomY = vh - 10;
	if (rect && rect.height > 0 && rect.height < vh * 0.5) {
		bottomY = Math.min(bottomY, rect.top - 10);
	}
	const leftMaxH = Math.max(180, Math.floor(bottomY - hudTop)) + 'px';
	const reserve = Math.ceil(vh - bottomY) + 'px';
	cargoHudEl.style.setProperty('--footReserve', reserve);
	if (flightHudEl && flightHudEl.style) {
		flightHudEl.style.setProperty('--footReserve', reserve);
		/* the cheat strip docks under the flight hud: the hud stops above it */
		const cheatH = cheatPanelEl.getBoundingClientRect().height;
		flightHudEl.style.setProperty('--cheatReserve',
			cheatH > 0 ? Math.ceil(cheatH) + 6 + 'px' : '0px');
	}
	if (leftHudEl && leftHudEl.style) {
		leftHudEl.style.setProperty('--footReserve', reserve);
		leftHudEl.style.setProperty('--hudMaxH', leftMaxH);
	}
	/* the postcard and #flightHud sit just above the bar, taller in career (wait line) */
	const rootEl = root.document && root.document.documentElement;
	if (rootEl && rootEl.style) rootEl.style.setProperty('--footReserve', reserve);
	let cargoBottomY = bottomY;
	const footRect = flightHudEl ? flightHudEl.getBoundingClientRect() : null;
	if (footRect && footRect.height > 0) {
		cargoBottomY = Math.min(cargoBottomY, footRect.top - 8);
	}
	const cargoMaxH = Math.max(140, Math.floor(cargoBottomY - hudTop)) + 'px';
	cargoHudEl.style.setProperty('--hudMaxH', cargoMaxH);
}

function worldX(clientX) {
	return (clientX - view.offX) / view.scale;
}

function worldY(clientY) {
	return (clientY - view.offY) / view.scale;
}

function cameraPeriodic() {
	return scene.cameraMode && scene.cameraMode() === 'fft';
}

function cameraImageX(x) {
	if (!cameraPeriodic()) return x;
	const wrapped = wrapWorldX(x);
	return wrapped + tradeSim.worldW * Math.round((view.cameraX - wrapped) / tradeSim.worldW);
}

function cameraImageY(y) {
	if (!cameraPeriodic()) return y;
	const wrapped = wrapWorldY(y);
	return wrapped + tradeSim.worldH * Math.round((view.cameraY - wrapped) / tradeSim.worldH);
}

function cameraScreenX(x) {
	return cameraImageX(x) * view.scale + view.offX;
}

function cameraScreenY(y) {
	return cameraImageY(y) * view.scale + view.offY;
}

function wrapWorldX(x) {
	return periodicMode ? GravitySim.wrap(x, tradeSim.worldW) : x;
}

function wrapWorldY(y) {
	return periodicMode ? GravitySim.wrap(y, tradeSim.worldH) : y;
}

function worldDeltaX(dx) {
	return periodicMode ? GravitySim.minImage(dx, tradeSim.worldW) : dx;
}

function worldDeltaY(dy) {
	return periodicMode ? GravitySim.minImage(dy, tradeSim.worldH) : dy;
}

/* invokes fn(x, y) plus up to three torus wrap ghosts when an element's AABB
 * crosses the torus; zero allocations, 1 call in the interior */
function forWorldWraps(x, y, rx, ry, fn) {
	if (!periodicMode) {
		fn(x, y);
		return;
	}
	const W = tradeSim.worldW;
	const H = tradeSim.worldH;
	if (cameraPeriodic()) {
		x = wrapWorldX(x);
		y = wrapWorldY(y);
		const firstX = Math.ceil((view.worldLeft - rx - x) / W);
		const lastX = Math.floor((view.worldRight + rx - x) / W);
		const firstY = Math.ceil((view.worldTop - ry - y) / H);
		const lastY = Math.floor((view.worldBottom + ry - y) / H);
		for (let iy = firstY; iy <= lastY; iy++) {
			for (let ix = firstX; ix <= lastX; ix++) fn(x + ix * W, y + iy * H);
		}
		return;
	}
	fn(x, y);
	const sx = x - rx < 0 ? W : x + rx > W ? -W : 0;
	const sy = y - ry < 0 ? H : y + ry > H ? -H : 0;
	if (sx !== 0) fn(x + sx, y);
	if (sy !== 0) fn(x, y + sy);
	if (sx !== 0 && sy !== 0) fn(x + sx, y + sy);
}

/* splits a single line segment cleanly at the torus seam when |dx| > W/2 or |dy| > H/2 */
function traceWorldSegment(x0, y0, x1, y1) {
	if (!periodicMode) {
		ctx.moveTo(x0, y0);
		ctx.lineTo(x1, y1);
		return;
	}
	if (cameraPeriodic()) {
		const W = tradeSim.worldW;
		const H = tradeSim.worldH;
		const wx0 = wrapWorldX(x0);
		const wy0 = wrapWorldY(y0);
		const dx = worldDeltaX(wrapWorldX(x1) - wx0);
		const dy = worldDeltaY(wrapWorldY(y1) - wy0);
		const sx = wx0 + W * Math.round((view.cameraX - wx0) / W);
		const sy = wy0 + H * Math.round((view.cameraY - wy0) / H);
		const ex = sx + dx;
		const ey = sy + dy;
		const left = Math.min(sx, ex);
		const right = Math.max(sx, ex);
		const top = Math.min(sy, ey);
		const bottom = Math.max(sy, ey);
		const firstX = Math.ceil((view.worldLeft - right) / W);
		const lastX = Math.floor((view.worldRight - left) / W);
		const firstY = Math.ceil((view.worldTop - bottom) / H);
		const lastY = Math.floor((view.worldBottom - top) / H);
		for (let iy = firstY; iy <= lastY; iy++) {
			for (let ix = firstX; ix <= lastX; ix++) {
				const ox = ix * W;
				const oy = iy * H;
				ctx.moveTo(sx + ox, sy + oy);
				ctx.lineTo(ex + ox, ey + oy);
			}
		}
		return;
	}
	const wx0 = wrapWorldX(x0);
	const wy0 = wrapWorldY(y0);
	const wx1 = wrapWorldX(x1);
	const wy1 = wrapWorldY(y1);
	const dx = worldDeltaX(wx1 - wx0);
	const dy = worldDeltaY(wy1 - wy0);
	ctx.moveTo(wx0, wy0);
	ctx.lineTo(wx0 + dx, wy0 + dy);
	if (wx0 + dx !== wx1 || wy0 + dy !== wy1) {
		ctx.moveTo(wx1 - dx, wy1 - dy);
		ctx.lineTo(wx1, wy1);
	}
}

/* the tow rides the cached pair route (§3): TradeVisuals' bent path for the
 * pair, sampled through the shared evaluator — the same call the flight
 * advance makes, so the drawn line and the flown line cannot disagree.
 * Headless fallback (no TradeVisuals) is the straight chord. */
function evacRouteEntry(trip) {
	const visuals = globalThis.TradeVisuals;
	if (!visuals || !visuals.pairRoute || !(trip.evacFrom >= 0)) return null;
	const target = GravityGame.evacTarget(trip);
	if (!(target >= 0) || target === trip.evacFrom) return null;
	return visuals.pairRoute(cargoSim, trip.evacFrom, target);
}

const evacSample = { x: 0, y: 0, angle: 0 };

/* samples the tow's real path, seam-split segment by segment; `uptoT` in
 * [0,1] draws only the part already flown */
function traceEvacBend(trip, uptoT) {
	const steps = 12;
	const visuals = globalThis.TradeVisuals;
	const entry = evacRouteEntry(trip);
	const span = trip.evacDurationSteps * GravitySim.DT;
	let lastX = trip.evacFromX, lastY = trip.evacFromY;
	for (let i = 1; i <= steps; i++) {
		const t = i / steps * uptoT;
		let bx, by;
		if (entry && visuals) {
			visuals.evalTrip(cargoSim, entry, trip.evacFromX, trip.evacFromY,
				trip.evacToX, trip.evacToY, span, t, evacSample);
			bx = evacSample.x;
			by = evacSample.y;
		} else {
			bx = trip.evacFromX + (trip.evacToX - trip.evacFromX) * t;
			by = trip.evacFromY + (trip.evacToY - trip.evacFromY) * t;
		}
		traceWorldSegment(lastX, lastY, bx, by);
		lastX = bx;
		lastY = by;
	}
}

/* the tow's instantaneous heading along that same path at t */
function evacBendAngle(trip, t) {
	const visuals = globalThis.TradeVisuals;
	const entry = evacRouteEntry(trip);
	if (entry && visuals) {
		const span = trip.evacDurationSteps * GravitySim.DT;
		const t0 = Math.max(0, Math.min(1, t));
		const t1 = Math.min(1, t0 + 0.01);
		visuals.evalTrip(cargoSim, entry, trip.evacFromX, trip.evacFromY,
			trip.evacToX, trip.evacToY, span, t0, evacSample);
		const ax = evacSample.x, ay = evacSample.y;
		visuals.evalTrip(cargoSim, entry, trip.evacFromX, trip.evacFromY,
			trip.evacToX, trip.evacToY, span, t1, evacSample);
		if (Math.hypot(evacSample.x - ax, evacSample.y - ay) > 1e-9) {
			return Math.atan2(evacSample.y - ay, evacSample.x - ax);
		}
	}
	return Math.atan2(trip.evacToY - trip.evacFromY,
		trip.evacToX - trip.evacFromX);
}

/* traces a path segment, breaking wrapped steps at the seam instead of drawing chords */
function traceWorldPolylineRange(pathX, pathY, start, count, stride) {
	if (start < 0) start = 0;
	if (count - start < 2) return;
	if (cameraPeriodic()) {
		let px = pathX[start];
		let py = pathY[start];
		for (let i = start + stride; i < count; i += stride) {
			traceWorldSegment(px, py, pathX[i], pathY[i]);
			px = pathX[i];
			py = pathY[i];
		}
		const last = count - 1;
		if ((last - start) % stride !== 0) traceWorldSegment(px, py, pathX[last], pathY[last]);
		return;
	}
	ctx.moveTo(pathX[start], pathY[start]);
	if (!periodicMode) {
		for (let i = start + stride; i < count; i += stride) ctx.lineTo(pathX[i], pathY[i]);
		const last = count - 1;
		if ((last - start) % stride !== 0) ctx.lineTo(pathX[last], pathY[last]);
		return;
	}
	const halfW = tradeSim.worldW * 0.5;
	const halfH = tradeSim.worldH * 0.5;
	let px = pathX[start];
	let py = pathY[start];
	for (let i = start + stride; i < count; i += stride) {
		const nx = pathX[i];
		const ny = pathY[i];
		if (Math.abs(nx - px) > halfW || Math.abs(ny - py) > halfH) {
			const dx = worldDeltaX(nx - px);
			const dy = worldDeltaY(ny - py);
			ctx.lineTo(px + dx, py + dy);
			ctx.moveTo(nx - dx, ny - dy);
		}
		ctx.lineTo(nx, ny);
		px = nx;
		py = ny;
	}
	const last = count - 1;
	if ((last - start) % stride !== 0) {
		const nx = pathX[last];
		const ny = pathY[last];
		if (Math.abs(nx - px) > halfW || Math.abs(ny - py) > halfH) {
			const dx = worldDeltaX(nx - px);
			const dy = worldDeltaY(ny - py);
			ctx.lineTo(px + dx, py + dy);
			ctx.moveTo(nx - dx, ny - dy);
		}
		ctx.lineTo(nx, ny);
	}
}

function traceWorldPolyline(pathX, pathY, count, stride) {
	traceWorldPolylineRange(pathX, pathY, 0, count, stride);
}

function planetAt(wx, wy) {
	const reach = HIT_PX / view.scale;
	const reach2 = reach * reach;
	let best = -1;
	let bestD2 = Infinity;
	for (let i = 0; i < PLANETS; i++) {
		if (!planetMask[i] || fogHidden(i)) continue;
		const dx = worldDeltaX(tradeSim.planetX[i] - wx);
		const dy = worldDeltaY(tradeSim.planetY[i] - wy);
		const d2 = dx * dx + dy * dy;
		if (d2 <= reach2 && d2 < bestD2) {
			bestD2 = d2;
			best = i;
		}
	}
	return best;
}

function bodyAt(wx, wy) {
	const reach = HIT_PX / view.scale;
	const reach2 = reach * reach;
	let best = -1;
	let bestD2 = Infinity;
	for (let i = 0; i < cargoSim.bodyCount; i++) {
		/* 0.8.21 §4: an unrevealed body is not hoverable or selectable, in
		 * either source mode (a port hides with its planet) */
		if (mode === MODE_PORTS) {
			const planet = fieldPortPlanet[i];
			if (planet >= 0 && fogHidden(planet)) continue;
		} else if (fogHidden(i)) continue;
		const dx = worldDeltaX(cargoSim.bodyX[i] - wx);
		const dy = worldDeltaY(cargoSim.bodyY[i] - wy);
		const d2 = dx * dx + dy * dy;
		if (d2 <= reach2 && d2 < bestD2) {
			bestD2 = d2;
			best = i;
		}
	}
	return best;
}

/* the selected player's flying ship: the only one a burn drag can start from */
function shipAt(wx, wy) {
	const sim = activeSim();
	if (sim.status !== STATUS_FLYING) return false;
	const reach = HIT_PX / view.scale;
	const dx = worldDeltaX(sim.cargo.x - wx);
	const dy = worldDeltaY(sim.cargo.y - wy);
	return dx * dx + dy * dy <= reach * reach;
}

function planetName(index) {
	return 'P' + index;
}

function bodyName(index) {
	return mode === MODE_PORTS ? 'port ' + index : 'P' + index;
}

function tradeRate() {
	return scene.trade.paused ? 0 : scene.trade.speed;
}

/* the rung this mode opens on: real time in the lab, the pace the career
 * economy was priced at in career */
function defaultPlayIndex() {
	return careerRule() ? PLAY_INDEX_CAREER : PLAY_INDEX_LAB;
}

/* game seconds per real second; a replay multiplies this on top */
function playScale() {
	return PLAY_SPEEDS[playIndex];
}

/* the pace the step loop actually runs, capped exactly as the loop caps it */
function playPace() {
	const scale = playScale();
	return scale < PLAY_MAX ? scale : PLAY_MAX;
}

/* the pace as the player reads it: ×1 is real time in every mode */
function paceTag() {
	return '×' + playPace();
}

function refreshPlaybackUi() {
	if (!playTagEl) return;
	playTagEl.textContent = paceTag();
	if (playSlowerBtn) playSlowerBtn.disabled = playIndex === 0;
	if (playFasterBtn) playFasterBtn.disabled = playIndex >= PLAY_MAX_INDEX;
	if (playResetBtn) {
		const def = PLAY_SPEEDS[defaultPlayIndex()];
		playResetBtn.textContent = def + '×';
		playResetBtn.title = careerRule()
			? 'the pace career is balanced at, ×' + def +
				': ' + def + ' game seconds per real second'
			: 'real time: 1 game second per real second';
	}
	/* the career wait tells what its span costs at this pace, so it follows */
	refreshCareerWaitPreview();
}

function stepPlayback(step) {
	const next = playIndex + step;
	if (next < 0 || next > PLAY_MAX_INDEX) return;
	playIndex = next;
	refreshPlaybackUi();
}

function resetPlayback() {
	playIndex = defaultPlayIndex();
	refreshPlaybackUi();
}

function careerPhoto(kind) {
	if (!root.PhotoDeck || !root.PhotoDeck.showCareer) return;
	const index = PHOTO_CAREER.indexOf(kind);
	if (index < 0 || photoCareer[index] === 1) return;
	photoCareer[index] = 1;
	root.PhotoDeck.showCareer(kind);
}

/* one postcard per new system, then the surface card when the cargo lands */
function photoTick() {
	if (!root.PhotoDeck || !tradeSim.planetType) return;
	for (let i = 0; i < PLANETS; i++) {
		if (!planetMask[i]) continue;
		if (cargoSim.visited[i] !== 1 || photoSpace[i] === 1) continue;
		photoSpace[i] = 1;
		root.PhotoDeck.show('space', tradeSim.planetType[i], i);
	}
	if (cargoSim.status !== STATUS_ENDED || cargoSim.endReason !== END_IMPACT ||
		cargoSim.endBody < 0 || photoLanded[cargoSim.endBody] === 1) return;
	photoLanded[cargoSim.endBody] = 1;
	root.PhotoDeck.show('landed', tradeSim.planetType[cargoSim.endBody], cargoSim.endBody);
}

function syncUserRivalFields() {
	if (!game.on) return;
	for (let i = 0; i < bot.count; i++) {
		if (bot.isRivalBot(i)) continue;
		const rSim = bot.rivals[i].sim;
		rSim.setField(cargoSim.bodyCount, cargoSim.bodyR, cargoSim.strength,
			cargoSim.fillField, cargoSim.fieldStatic);
		rSim.fieldT = cargoSim.fieldT;
		rSim.fieldRate = cargoSim.fieldRate;
		if (!rSim.fieldStatic) rSim.refreshField();
	}
}

function applyMode() {
	if (mode === MODE_PORTS) {
		fieldPortPlanet.fill(-1);
		for (let p = 0; p < tradeSim.portCount; p++) {
			const planet = tradeSim.portPlanet[p];
			fieldPortPlanet[p] = planet;
			portStrength[p] = planetMask[planet] ? portPlanetStrength[planet] : 0;
		}
		cargoSim.setField(tradeSim.portCount, portRadius, portStrength, fillPorts, false);
		sourceTagEl.textContent = 'ports · moving';
		sourceTagEl.title = tradeSim.portCount + ' ports · launch from planets';
	} else {
		cargoSim.setField(activePlanetExtent(), tradeSim.planetR, planetStrength, fillPlanets, true);
		sourceTagEl.textContent = 'planets';
		sourceTagEl.title = planetCount + ' planets';
	}
		syncUserRivalFields();
		syncPlanetGravity();
		syncStillBackdrop();
		/* the roster itself switched (planets <-> ports): re-fit the range
		 * and re-sample the far border for the new sources */
		if (typeof GravityField !== 'undefined' && GravityField.markToneFit) GravityField.markToneFit();
		if (fieldRenderer && fieldRenderer.invalidate) fieldRenderer.invalidate();
	}

function setBodyStrength(body, value) {
	if (careerInputLocked()) return false;
	if (!cargoSim.setStrength(body, value)) return false;
	if (careerRule() && game.on) recordCareerAction('gravity', { body: body, value: cargoSim.strength[body] });
	cancelHelperForChange('gravity');
	/* while the fog prediction field is swapped in, cargoSim.strength is the
	 * masked copy: keep the true vector in step so the swap restores it */
	if (fogPreviewActive() && mode === MODE_PLANETS && body >= 0 && body < PLANETS) {
		planetStrength[body] = value;
		if (fogStrength) fogStrength[body] = fogHidden(body) ? 0 : value;
	}
	if (mode === MODE_PORTS && body >= 0 && body < cargoSim.bodyCount) {
		portPlanetStrength[fieldPortPlanet[body]] = cargoSim.strength[body];
	} else if (mode === MODE_PLANETS) {
		planetBaseStrength[body] = cargoSim.strength[body];
		bot.strength[body] = cargoSim.strength[body];
		bot.invalidateField();
	}
	helperProbe.invalidateField();
	syncPlanetGravity();
	/* a discrete strength edit re-samples the far border for the new pull —
	 * the per-level swap keeps the old colours up until each band lands */
	if (fieldRenderer && fieldRenderer.invalidate) fieldRenderer.invalidate();
	return true;
}

function strengthText(index) {
	const value = cargoSim.strength[index];
	return (value > 0 ? '+' : '') + value.toFixed(2);
}

function refreshSelected() {
	if (selected < 0 || selected >= cargoSim.bodyCount) {
		selected = -1;
		selectedLabel = '';
		bodyTagEl.textContent = 'none selected';
		gravitySlider.disabled = true;
		gravityLabel.textContent = '—';
		return;
	}
	selectedLabel = bodyName(selected) + ' · g ' + strengthText(selected) +
		(cargoSim.strength[selected] < 0 ? ' repel' : '');
	bodyTagEl.textContent = selectedLabel;
	gravitySlider.disabled = game.on;
	gravitySlider.value = cargoSim.strength[selected].toFixed(2);
	gravityLabel.textContent = cargoSim.strength[selected].toFixed(2);
}

function setSelected(index) {
	selected = index;
	refreshSelected();
	helperUpdateUi();
	hudAt = -Infinity;
}

function slotCount() {
	return game.on ? 1 + bot.count : 1;
}

function slotIsBot(slot) {
	return game.on && slotTypes[slot] === PLAYER_BOT;
}

function activeSlotIndex() {
	return game.on && (!replay.on || replay.career) ? activeSlot : 0;
}

function slotSim(slot) {
	return slot === 0 ? cargoSim : bot.rivals[slot - 1].sim;
}

function activeSim() {
	return slotSim(activeSlotIndex());
}

function slotLedger(slot) {
	return slot === 0 ? game.money : bot.rivals[slot - 1].ledger;
}

/* the career record of a slot: YOU own game.career, a rival company lives in
 * the bot's actor, so one page can show and fly any player */
function slotCareer(slot) {
	return slot === 0 ? game.career : bot.rivals[slot - 1].career;
}

/* the career every panel, pad and shop reads: the selected player's */
function activeCareer() {
	return slotCareer(activeSlotIndex());
}

/*
 * The selected player's company and ship. Every skill, pad and launch gate on
 * the page reads this pair, never YOU's record: a hand-flown rival company
 * aims and fires with its own purse, battery and landing, so selecting R1
 * cannot borrow YOU's pads or strand R1 on YOU's planet.
 */
function playerCareer() {
	const career = careerRule() ? activeCareer() : null;
	return career || game.career;
}

/*
 * The sim takes the network of the company the page is pointed at, so the drag
 * ceiling, the launch gate and the launch book all answer for that ship. A
 * rival's own controller re-binds its company when it plans a shot.
 */
function activeCareerSim() {
	const sim = activeSim();
	if (careerRule()) sim.attachCareer(playerCareer());
	/* the FC-1 flag and the experimental friction scale act on every sim
	 * without a career ship: the aim probe, a rival's trace, the free-fly lab.
	 * Cheap on equal values, so the pump may call it per frame. */
	sim.setCollector(activeShip() ? Boolean(activeShip().fuelCollector) : sim.collector,
		atmosDragScale(), undefined, practiceDensityScale());
	return sim;
}

/* the experimental friction scale (0.8.22 §atmosphere: "try increase"): the
 * atmosphere `ATMOS_DRAG` multiplied by this slider, 0 = no friction at all.
 * The slider is the one value both the experimental panel and the free-fly
 * mode write; `atmosDrag` is the resolved number the sims read. */
let atmosDrag = 1;

function atmosDragScale() {
	return atmosDrag;
}

function atmosDragLabel(value) {
	return 'friction ×' + (Math.round(value * 10) / 10);
}

/* a live change: every sim that brakes on gas reads `atmosDrag` already, so
 * the prediction re-traces itself next frame and nothing restarts */
function setAtmosDrag(next, persist) {
	const value = Number.isFinite(next) && next >= 0 ? Math.round(next * 100) / 100 : 1;
	if (value === atmosDrag) return false;
	atmosDrag = value;
	if (persist !== false) saveSetting('atmosDrag', value);
	if (expAtmosDragEl) expAtmosDragEl.value = String(value);
	if (expAtmosDragLabelEl) expAtmosDragLabelEl.textContent = atmosDragLabel(value);
	for (const sim of [cargoSim, helperProbe]) {
		if (sim) sim.setCollector(sim.collector, value, sim.atmosProfile, sim.atmosDensity);
	}
	if (bot && bot.setCollector) bot.setCollector(value, practiceDensityScale());
	cancelHelperForChange('friction');
	fieldChanged();
	hudAt = -Infinity;
	return true;
}

function onAtmosDragInput() {
	if (careerInputLocked() || replay.on) {
		if (expAtmosDragEl) expAtmosDragEl.value = String(atmosDrag);
		return;
	}
	if (setAtmosDrag(Number(expAtmosDragEl.value)) && endlessMode && practiceRun()) syncSeedUrl();
}

/* the ship the burn and the fuel HUD read: the selected career's ship in
 * career, the slot's mode ship in a max-distance trial, null elsewhere */
function activeShip() {
	if (careerRule()) return playerCareer().ship;
	if (maxDistRule()) return slotModeShip[activeSlotIndex()];
	return null;
}

/* any company still in business keeps the shared world clock turning */
function careerWorldOpen() {
	for (let s = 0; s < slotCount(); s++) {
		const career = slotCareer(s);
		if (career && career.ended === GravityGame.CAREER_OPEN) return true;
	}
	return false;
}

function slotShots(slot) {
	return slot === 0 ? game.shots : bot.rivals[slot - 1].shots;
}

function activeRoutePlan() {
	return slotPlans[activeSlotIndex()];
}

function activeRouteBest() {
	return slotBest[activeSlotIndex()];
}

function slotName(slot) {
	return SLOT_NAMES[slot] || 'YOU';
}

/* the selection may sit on a bot row: the page then only watches that player,
 * and unchecking its bot box hands it back to the keyboard */
function ensureValidActiveSlot(preferred) {
	if (!game.on) {
		activeSlot = 0;
		return;
	}
	const count = slotCount();
	if (preferred >= 0 && preferred < count && slotTypes[preferred] === PLAYER_USER) {
		activeSlot = preferred;
		return;
	}
	if (activeSlot >= count) activeSlot = 0;
}
