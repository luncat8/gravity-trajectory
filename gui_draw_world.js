/*
 * The world layer of the canvas: visit outline, gravity wells, mass signs, port velocities, the prediction path, the trail, cargo, the aim overlay, markers and labels.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

/* ── visits & bases ── visit outlines, rival landing rings, system visits, landed base */

/* highlights the planet's own outline plus a tight outer ring, leaving thin orbits untouched */
function drawPlanetVisitOutline(x, y, r, px, pulse, inside) {
	ctx.setLineDash(NO_DASH);
	const reach = r + 6 * px;
	forWorldWraps(x, y, reach, reach, (wx, wy) => {
		ctx.beginPath();
		ctx.arc(wx, wy, r + 0.5 * px, 0, TAU);
		ctx.strokeStyle = inside ? 'rgba(205, 255, 224, 0.98)' : 'rgba(92, 255, 139, 0.96)';
		ctx.lineWidth = (inside ? 2.2 : 1.9) * px;
		ctx.stroke();

		ctx.beginPath();
		ctx.arc(wx, wy, r + (inside ? 3.8 : 3.4 + pulse * 1.6) * px, 0, TAU);
		ctx.strokeStyle = inside ? 'rgba(158, 255, 190, 0.92)' : 'rgba(92, 255, 139, 0.78)';
		ctx.lineWidth = (inside ? 1.5 : 1.3) * px;
		ctx.stroke();
	});
}

/* a rival under the pointer is heading here: ring the planet in its colour so
 * the destination reads instantly without tracing the dashed line */
function drawRivalLandingRing(planet, colour) {
	const px = 1 / view.scale;
	const r = tradeSim.planetR[planet];
	const reach = r + 12 * px;
	ctx.setLineDash(NO_DASH);
	forWorldWraps(tradeSim.planetX[planet], tradeSim.planetY[planet], reach, reach, (x, y) => {
		ctx.beginPath();
		ctx.arc(x, y, r + 6 * px, 0, TAU);
		ctx.strokeStyle = colour;
		ctx.lineWidth = 2 * px;
		ctx.stroke();
		ctx.globalAlpha = 0.5;
		ctx.beginPath();
		ctx.arc(x, y, r + 11 * px, 0, TAU);
		ctx.strokeStyle = colour;
		ctx.lineWidth = 1 * px;
		ctx.stroke();
		ctx.globalAlpha = 1;
	});
}

/* A system's area as the OBS reports it: the port ellipse at the flown
 * ship's OBS reach, cut by the career's interference (`reportScale2`,
 * game_market.js) — dashed bright when the trace will visit, pale blue in
 * the interference view, else dim. */
const AREA_DIM = 0;
const AREA_REPORT = 1;
const AREA_LIT = 2;
function drawSystemArea(i, px, style, obsReach) {
	const k = Math.sqrt(tradeSim.reportScale2[i]) * obsReach;
	const rx = tradeSim.orbitRX[i] * k;
	const ry = tradeSim.orbitRY[i] * k;
	const reach = rx >= ry ? rx : ry;
	ctx.setLineDash(style === AREA_LIT ? SYS_DASH : NO_DASH);
	ctx.strokeStyle = style === AREA_LIT ? 'rgba(92, 255, 139, 0.85)'
		: style === AREA_REPORT ? 'rgba(162, 189, 242, 0.55)' : 'rgba(142, 240, 192, 0.14)';
	ctx.lineWidth = (style === AREA_DIM ? 1.1 : 1.35) * px;
	forWorldWraps(tradeSim.planetX[i], tradeSim.planetY[i], reach, reach, (x, y) => {
		ctx.beginPath();
		ctx.ellipse(x, y, rx, ry, tradeSim.orbitTilt[i], 0, TAU);
		ctx.stroke();
	});
}

/* Past visits stay dim outside clean career view; active/upcoming planet visits
 * highlight the planet outline + outer ring (and omit thick orbit rings when clean).
 * The interference view shows every report area, so the cut ranges read at once. */
function drawSystemVisits(now) {
	if (routeRule()) return;
	const sim = activeSim();
	sim.syncObsReach();
	const obsReach = sim.obsReach;
	const px = 1 / view.scale;
	const activePred = aiming || armed || sim.status === STATUS_FLYING;
	const clean = cleanCareerView;
	const reportView = weatherView === WEATHER_INTERFERENCE && careerRule();
	const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
	SYS_DASH[0] = 5 * px;
	SYS_DASH[1] = 5 * px;
	for (let i = 0; i < PLANETS; i++) {
		/* 0.8.21 §4: no visit outline on an unrevealed body */
		if (!planetMask[i] || fogHidden(i)) continue;
		const inside = liveHarvestMask[i] === 1;
		/* The path and its visit mask are produced by the same trace. The
		 * economic log is capped and is not a complete visual visit set. */
		const willVisit = inside || (activePred && sim.predCount >= 2 && sim.predVisit[i] === 1);
		const wasVisited = !clean && sim.visited[i] === 1;
		if (willVisit) {
			if (!clean || reportView) drawSystemArea(i, px, AREA_LIT, obsReach);
		} else if (reportView) drawSystemArea(i, px, AREA_REPORT, obsReach);
		else if (wasVisited) drawSystemArea(i, px, AREA_DIM, obsReach);
		if (willVisit) {
			drawPlanetVisitOutline(tradeSim.planetX[i], tradeSim.planetY[i],
				tradeSim.planetR[i], px, pulse, inside);
			continue;
		}
		if (!wasVisited) continue;
		const r = tradeSim.planetR[i];
		ctx.setLineDash(NO_DASH);
		forWorldWraps(tradeSim.planetX[i], tradeSim.planetY[i], r + 4 * px, r + 4 * px, (x, y) => {
			ctx.beginPath();
			ctx.arc(x, y, r + 3.2 * px, 0, TAU);
			ctx.strokeStyle = 'rgba(142, 240, 192, 0.38)';
			ctx.lineWidth = 1.25 * px;
			ctx.stroke();
		});
	}
	ctx.setLineDash(NO_DASH);
}

/* A planet's jammer (game_politics.js): a ring on the jamming planet and a
 * warm dashed circle where its field reaches zero. The interference view
 * paints the field itself (natural + jammers), so it keeps only the ring. */
function drawJammers() {
	if (!careerRule()) return;
	const jammer = game.market.jammer;
	const px = 1 / view.scale;
	const field = weatherView === WEATHER_INTERFERENCE;
	JAM_DASH[0] = 2.5 * px;
	JAM_DASH[1] = 4 * px;
	ctx.lineWidth = 1.3 * px;
	for (let i = 0; i < PLANETS; i++) {
		if (!planetMask[i] || !jammer[i] || fogHidden(i)) continue;
		const reach = field ? 0 : GravityGame.jammerReach(tradeSim, i);
		const r = tradeSim.planetR[i] + 7 * px;
		const span = reach > r ? reach : r;
		forWorldWraps(tradeSim.planetX[i], tradeSim.planetY[i], span, span, (x, y) => {
			ctx.setLineDash(NO_DASH);
			ctx.strokeStyle = 'rgba(255, 148, 120, 0.9)';
			ctx.beginPath();
			ctx.arc(x, y, r, 0, TAU);
			ctx.stroke();
			if (field) return;
			ctx.setLineDash(JAM_DASH);
			ctx.strokeStyle = 'rgba(255, 148, 120, 0.42)';
			ctx.beginPath();
			ctx.arc(x, y, reach, 0, TAU);
			ctx.stroke();
		});
	}
	ctx.setLineDash(NO_DASH);
}

/* The wear view's source glyphs: a warm ring around every planet that feeds
 * the debris field, outside the jammer ring — faint and dashed for a natural
 * level, solid, bright and thickening with the level while a rebellion's
 * spike or decay lifts it above the natural one. Shared state (game_debris
 * levels). */
function drawDebrisSources() {
	if (weatherView !== WEATHER_WEAR || !careerRule()) return;
	const field = game.market.debris;
	if (!field) return;
	const px = 1 / view.scale;
	DEBRIS_DASH[0] = 3 * px;
	DEBRIS_DASH[1] = 3 * px;
	for (let i = 0; i < field.planet.length; i++) {
		const level = field.level[i];
		if (level <= 0) continue;
		const p = field.planet[i];
		if (fogHidden(p)) continue;
		const raised = level > field.natural[i];
		const r = tradeSim.planetR[p] + 11 * px;
		ctx.setLineDash(raised ? NO_DASH : DEBRIS_DASH);
		ctx.lineWidth = (raised ? 1.2 + 1.8 * level : 1.1) * px;
		ctx.strokeStyle = raised ? 'rgba(255, 170, 120, 0.95)' : 'rgba(255, 192, 153, 0.6)';
		forWorldWraps(tradeSim.planetX[p], tradeSim.planetY[p], r, r, (x, y) => {
			ctx.beginPath();
			ctx.arc(x, y, r, 0, TAU);
			ctx.stroke();
		});
	}
	ctx.setLineDash(NO_DASH);
}

/* highlights the landed body where the next launch must originate */
function drawLandedBase(now) {
	const base = activeSim().landedBody;
	if (base < 0) return;
	const px = 1 / view.scale;
	const r = tradeSim.planetR[base];
	const pulse = 0.5 + 0.5 * Math.sin(now * 0.0055);
	const inner = r + 5.5 * px;
	const outer = inner + (4 + pulse * 3) * px;
	const tick0 = inner + 1.5 * px;
	const tick1 = tick0 + 4.5 * px;

	ctx.setLineDash(NO_DASH);
	forWorldWraps(tradeSim.planetX[base], tradeSim.planetY[base], tick1 + 2 * px, tick1 + 2 * px, (x, y) => {
		ctx.beginPath();
		ctx.arc(x, y, inner, 0, TAU);
		ctx.strokeStyle = MINT;
		ctx.lineWidth = 1.6 * px;
		ctx.stroke();

		ctx.beginPath();
		ctx.arc(x, y, outer, 0, TAU);
		ctx.strokeStyle = 'rgba(255, 207, 110, 0.45)';
		ctx.lineWidth = 1.0 * px;
		ctx.stroke();

		/* four launch-pad ticks around the landed planet */
		ctx.beginPath();
		ctx.moveTo(x - tick1, y);
		ctx.lineTo(x - tick0, y);
		ctx.moveTo(x + tick0, y);
		ctx.lineTo(x + tick1, y);
		ctx.moveTo(x, y - tick1);
		ctx.lineTo(x, y - tick0);
		ctx.moveTo(x, y + tick0);
		ctx.lineTo(x, y + tick1);
		ctx.strokeStyle = GOLD;
		ctx.lineWidth = 1.4 * px;
		ctx.stroke();
	});
}

/* ── blocked & guide arrows ── blocked planet, guide arrow, occupied planet, tooltips */

function activeBlockedPlanet(now) {
	if (aiming) return -1;
	if (routeRule()) {
		const hoverBy = routeOccupiedBy(hoverPlanet);
		if (hoverBy >= 0) {
			blockedKind = 1;
			blockedBy = hoverBy;
			return hoverPlanet;
		}
		if (blockedKind === 1 && blockedPlanet >= 0 && now < blockedUntil) {
			return blockedPlanet;
		}
		return -1;
	}
	const landed = activeSim().landedBody;
	if (landed < 0) return -1;
	blockedKind = 0;
	blockedBy = -1;
	if (hoverPlanet >= 0 && hoverPlanet !== landed) return hoverPlanet;
	if (blockedPlanet >= 0 && blockedPlanet !== landed && now < blockedUntil) {
		return blockedPlanet;
	}
	return -1;
}

/* the guide vector the blocked-launch hint and the work rows share: a dashed
 * line from a source point to a target point, chevrons streaming along it and
 * one arrowhead at the target */
function drawGuideArrow(x0, y0, startGap, x1, y1, endGap, now, line, head) {
	const px = 1 / view.scale;
	const dx = worldDeltaX(x1 - x0);
	const dy = worldDeltaY(y1 - y0);
	const dist = Math.sqrt(dx * dx + dy * dy);
	if (dist <= startGap + endGap) return;
	const angle = Math.atan2(dy, dx);
	const ux = dx / dist;
	const uy = dy / dist;
	LOCK_DASH[0] = 6 * px;
	LOCK_DASH[1] = 6 * px;
	const sx = wrapWorldX(x0 + ux * startGap);
	const sy = wrapWorldY(y0 + uy * startGap);
	const ex = wrapWorldX(x1 - ux * endGap);
	const ey = wrapWorldY(y1 - uy * endGap);
	ctx.beginPath();
	traceWorldSegment(sx, sy, ex, ey);
	ctx.strokeStyle = line;
	ctx.lineWidth = 1.35 * px;
	ctx.setLineDash(LOCK_DASH);
	ctx.stroke();
	ctx.setLineDash(NO_DASH);

	/* chevrons streaming toward the target */
	const span = dist - startGap - endGap;
	const phase = (now * 0.09 * px) % (90 * px);
	ctx.fillStyle = head;
	for (let d = phase; d < span - 14 * px; d += 90 * px) {
		const cx = wrapWorldX(sx + ux * d);
		const cy = wrapWorldY(sy + uy * d);
		ctx.beginPath();
		ctx.moveTo(cx + ux * 5 * px, cy + uy * 5 * px);
		ctx.lineTo(cx + Math.cos(angle + 2.5) * 4.2 * px,
			cy + Math.sin(angle + 2.5) * 4.2 * px);
		ctx.lineTo(cx + Math.cos(angle - 2.5) * 4.2 * px,
			cy + Math.sin(angle - 2.5) * 4.2 * px);
		ctx.closePath();
		ctx.fill();
	}

	ctx.beginPath();
	ctx.moveTo(ex + ux * 4 * px, ey + uy * 4 * px);
	ctx.lineTo(ex + Math.cos(angle + 2.55) * 7 * px,
		ey + Math.sin(angle + 2.55) * 7 * px);
	ctx.lineTo(ex + Math.cos(angle - 2.55) * 7 * px,
		ey + Math.sin(angle - 2.55) * 7 * px);
	ctx.closePath();
	ctx.fillStyle = head;
	ctx.fill();
}

/* guide vector + arrowheads from a non-landed planet to the landed base */
function drawBlockedArrowWorld(src, now) {
	const dst = activeSim().landedBody;
	if (dst < 0) return;
	const px = 1 / view.scale;
	const r = tradeSim.planetR[src] + 5 * px;
	forWorldWraps(tradeSim.planetX[src], tradeSim.planetY[src], r, r, (x, y) => {
		ctx.beginPath();
		ctx.arc(x, y, r, 0, TAU);
		ctx.strokeStyle = WARN;
		ctx.lineWidth = 1.4 * px;
		ctx.setLineDash(NO_DASH);
		ctx.stroke();
	});
	drawGuideArrow(tradeSim.planetX[src], tradeSim.planetY[src], tradeSim.planetR[src] + 7 * px,
		tradeSim.planetX[dst], tradeSim.planetY[dst], tradeSim.planetR[dst] + 10 * px,
		now, 'rgba(255, 148, 120, 0.72)', WARN);
}

function drawOccupiedPlanetWorld(src) {
	const px = 1 / view.scale;
	const r = tradeSim.planetR[src] + 5 * px;
	const arm = r * 0.62;
	ctx.setLineDash(NO_DASH);
	forWorldWraps(tradeSim.planetX[src], tradeSim.planetY[src], r, r, (x, y) => {
		ctx.beginPath();
		ctx.arc(x, y, r, 0, TAU);
		ctx.strokeStyle = WARN;
		ctx.lineWidth = 1.5 * px;
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo(x - arm, y - arm);
		ctx.lineTo(x + arm, y + arm);
		ctx.moveTo(x + arm, y - arm);
		ctx.lineTo(x - arm, y + arm);
		ctx.strokeStyle = WARN;
		ctx.lineWidth = 1.3 * px;
		ctx.stroke();
	});
}

function drawBlockedTooltipScreen(src) {
	if (blockedKind === 1) {
		const sx = cameraScreenX(tradeSim.planetX[src]);
		const sy = cameraScreenY(tradeSim.planetY[src]);
		const who = blockedBy >= 0 && blockedBy < RIVAL_TAGS.length
			? RIVAL_TAGS[blockedBy]
			: slotIsBot(0) ? 'BOT' : 'YOU';
		const text = planetName(src) + ' occupied by ' + who +
			' · choose another start planet';
		const width = 18 + text.length * 6.45;
		const height = 22;
		let x = sx + 14;
		let y = sy + 14;
		if (x + width > view.stageW - 8) x = view.stageW - width - 8;
		if (y + height > view.stageH - 10) y = sy - height - 16;
		plate(x, y, width, height, 'rgba(255, 148, 120, 0.55)');
		ctx.fillStyle = WARN;
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
		ctx.fillText(text, x + 9, y + height * 0.5 + 0.5);
		return;
	}
	const dst = activeSim().landedBody;
	if (dst < 0) return;
	const sx = cameraScreenX(tradeSim.planetX[src]);
	const sy = cameraScreenY(tradeSim.planetY[src]);
	const dx = worldDeltaX(tradeSim.planetX[dst] - tradeSim.planetX[src]);
	const dy = worldDeltaY(tradeSim.planetY[dst] - tradeSim.planetY[src]);
	const angle = Math.atan2(dy, dx);
	const text = 'launch not allowed · ship landed at ' + planetName(dst);
	const width = 36 + text.length * 6.45;
	const height = 22;
	let x = sx + 14;
	let y = sy + 14;
	if (x + width > view.stageW - 8) x = view.stageW - width - 8;
	if (y + height > view.stageH - 10) y = sy - height - 16;
	plate(x, y, width, height, 'rgba(255, 148, 120, 0.55)');

	/* inline directional arrow pointing directly toward the landed planet */
	const ax = x + 14;
	const ay = y + height * 0.5;
	const ux = Math.cos(angle);
	const uy = Math.sin(angle);
	ctx.strokeStyle = WARN;
	ctx.lineWidth = 1.6;
	ctx.beginPath();
	ctx.moveTo(ax - ux * 5.5, ay - uy * 5.5);
	ctx.lineTo(ax + ux * 5.5, ay + uy * 5.5);
	ctx.stroke();
	ctx.fillStyle = GOLD;
	ctx.beginPath();
	ctx.moveTo(ax + ux * 7, ay + uy * 7);
	ctx.lineTo(ax + Math.cos(angle + 2.45) * 3.5, ay + Math.sin(angle + 2.45) * 3.5);
	ctx.lineTo(ax + Math.cos(angle - 2.45) * 3.5, ay + Math.sin(angle - 2.45) * 3.5);
	ctx.closePath();
	ctx.fill();

	ctx.fillStyle = WARN;
	ctx.textAlign = 'left';
	ctx.textBaseline = 'middle';
	ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
	ctx.fillText(text, x + 26, y + height * 0.5 + 0.5);
}

/* ── field & prediction ── wells, signs, port velocities, prediction */

function drawWells() {
	const px = 1 / view.scale;
	REPEL_DASH[0] = 4 * px;
	REPEL_DASH[1] = 7 * px;
	for (let i = 0; i < cargoSim.bodyCount; i++) {
		/* 0.8.21 §4: a well ring is drawn at the body's position, so an
		 * unrevealed body's gravity never shows — not even while flying */
		if (mode === MODE_PORTS) {
			const planet = fieldPortPlanet[i];
			if (planet >= 0 && fogHidden(planet)) continue;
		} else if (fogHidden(i)) continue;
		const g = cargoSim.strength[i] * cargoSim.gravityScale;
		const mag = g < 0 ? -g : g;
		if (mag < 0.02) continue;
		const level = i === selected ? 2 : i === hoverBody ? 1 : 0;
		if (viewMode !== VIEW_SPACE && level === 0) continue;
		const colours = WELL_COLOURS[g < 0 ? 1 : 0];
		const radius = WELL_BASE + mag * WELL_SCALE;
		forWorldWraps(cargoSim.bodyX[i], cargoSim.bodyY[i], radius, radius, (x, y) => {
			ctx.beginPath();
			ctx.arc(x, y, radius, 0, TAU);
			ctx.strokeStyle = colours[level];
			ctx.lineWidth = (level === 2 ? 1.3 : 0.9) * px;
			if (g < 0) {
				ctx.setLineDash(REPEL_DASH);
			} else {
				ctx.setLineDash(NO_DASH);
			}
			ctx.stroke();
		});
	}
	ctx.setLineDash(NO_DASH);
}

function drawSigns() {
	const px = 1 / view.scale;
	ctx.lineCap = 'round';
	ctx.setLineDash(NO_DASH);
	for (let i = 0; i < cargoSim.bodyCount; i++) {
		if (mode === MODE_PORTS) {
			const planet = fieldPortPlanet[i];
			if (planet >= 0 && fogHidden(planet)) continue;
		} else if (fogHidden(i)) continue;
		const g = cargoSim.strength[i];
		if (g > -0.02 && g < 0.02) continue;
		let arm = cargoSim.bodyR[i] * 0.6;
		if (arm < 3.2 * px) arm = 3.2 * px;
		if (arm > 9 * px) arm = 9 * px;
		const colour = g > 0 ? SIGN_POS : SIGN_NEG;
		const signGlow = g > 0 ? 'rgba(255, 95, 87, 0.22)' : 'rgba(87, 168, 255, 0.22)';
		const reach = Math.max(arm + 4 * px, cargoSim.bodyR[i] + 2 * px);
		forWorldWraps(cargoSim.bodyX[i], cargoSim.bodyY[i], reach, reach, (x, y) => {
			ctx.strokeStyle = signGlow;
			ctx.lineWidth = 6 * px;
			ctx.beginPath();
			ctx.moveTo(x - arm, y);
			ctx.lineTo(x + arm, y);
			if (g > 0) {
				ctx.moveTo(x, y - arm);
				ctx.lineTo(x, y + arm);
			}
			ctx.stroke();
			ctx.strokeStyle = colour;
			ctx.lineWidth = 1.7 * px;
			ctx.beginPath();
			ctx.moveTo(x - arm, y);
			ctx.lineTo(x + arm, y);
			if (g > 0) {
				ctx.moveTo(x, y - arm);
				ctx.lineTo(x, y + arm);
			}
			ctx.stroke();
			if (i === selected) {
				ctx.beginPath();
				ctx.arc(x, y, cargoSim.bodyR[i] + 1.5 * px, 0, TAU);
				ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
				ctx.lineWidth = px;
				ctx.stroke();
			}
		});
	}
	ctx.lineCap = 'butt';
}

function drawPortVelocities() {
	if (mode !== MODE_PORTS || cargoSim.fieldRate === 0) return;
	const px = 1 / view.scale;
	if (Math.abs(cargoSim.fieldRate) < 0.05) return;
	ctx.lineCap = 'round';
	ctx.setLineDash(NO_DASH);
	const t = tradeSim.t;
	const eps = 0.12;
	for (let i = 0; i < cargoSim.bodyCount; i++) {
		const planet = fieldPortPlanet[i];
		const a0 = tradeSim.orbitPhase[planet] + tradeSim.orbitOmega[planet] * t;
		const a1 = tradeSim.orbitPhase[planet] + tradeSim.orbitOmega[planet] * (t + eps);
		const rx0 = tradeSim.orbitRX[planet] * Math.cos(a0);
		const ry0 = tradeSim.orbitRY[planet] * Math.sin(a0);
		const rx1 = tradeSim.orbitRX[planet] * Math.cos(a1);
		const ry1 = tradeSim.orbitRY[planet] * Math.sin(a1);
		const x0 = tradeSim.planetX[planet] + rx0 * tradeSim.orbitTiltCos[planet] - ry0 * tradeSim.orbitTiltSin[planet];
		const y0 = tradeSim.planetY[planet] + rx0 * tradeSim.orbitTiltSin[planet] + ry0 * tradeSim.orbitTiltCos[planet];
		const x1 = tradeSim.planetX[planet] + rx1 * tradeSim.orbitTiltCos[planet] - ry1 * tradeSim.orbitTiltSin[planet];
		const y1 = tradeSim.planetY[planet] + rx1 * tradeSim.orbitTiltSin[planet] + ry1 * tradeSim.orbitTiltCos[planet];
		const vx = (x1 - x0) / eps * cargoSim.fieldRate;
		const vy = (y1 - y0) / eps * cargoSim.fieldRate;
		const speed = Math.sqrt(vx * vx + vy * vy);
		if (speed < 0.15 / px) continue;
		const len = Math.min(18 * px, Math.max(6 * px, speed * 0.18 * px));
		const angle = Math.atan2(vy, vx);
		const pad = len + 4 * px;
		forWorldWraps(cargoSim.bodyX[i], cargoSim.bodyY[i], pad, pad, (x, y) => {
			ctx.strokeStyle = 'rgba(180, 200, 220, 0.24)';
			ctx.lineWidth = 1.0 * px;
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
			ctx.stroke();
			ctx.beginPath();
			ctx.moveTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
			ctx.lineTo(x + Math.cos(angle + 2.6) * 3.2 * px, y + Math.sin(angle + 2.6) * 3.2 * px);
			ctx.lineTo(x + Math.cos(angle - 2.6) * 3.2 * px, y + Math.sin(angle - 2.6) * 3.2 * px);
			ctx.closePath();
			ctx.fillStyle = 'rgba(180, 200, 220, 0.32)';
			ctx.fill();
		});
	}
	ctx.lineCap = 'butt';
}

/*
 * The flight preview (0.8.22): while fog is on, the trace past the last body
 * the player has revealed is a guess. Two halves tell that apart without a
 * legend — the known stretch stays gold, the guess is drawn half as long and
 * in red, so the eye reads `this part I can fly, that part I cannot see`.
 * Under a fogged map the whole line is also cut by `aimAheadSeconds()` (the
 * sim side): the red tail is what is left after that cut, not a second trace.
 */
const RED_PREVIEW = 'rgba(255, 106, 92, 0.85)';
const RED_PREVIEW_DIM = 'rgba(255, 106, 92, 0.55)';
/* the trace index where the fog ends and the guess starts, and whether the
 * guess ends on a body the aim mask refused (a real end, not a horizon) */
let previewKnownCount = 0;
let previewGuessCount = 0;

/* the first trace sample inside an unrevealed body's reach, or -1 while the
 * whole trace stays on known ground. Shared by the paint split and the HUD's
 * low-accuracy ring, so both agree on where the guess starts */
function previewGuessStart(sim) {
	if (fogViewCareer() === null || sim.aimMask === null || sim.aimLostBody < 0) return -1;
	const mask = sim.aimMask;
	const field = syncExplorerFogField();
	const p = sim.aimLostBody;
	if (p < 0 || p >= field.count || mask[p]) return -1;
	const X = sim.predX;
	const Y = sim.predY;
	const reach = tradeSim.planetR[p] + GravitySim.AIM_LOST_BODY;
	for (let i = sim.predCount - 1; i >= 0; i--) {
		const dx = worldDeltaX(X[i] - field.planetX[p]);
		const dy = worldDeltaY(Y[i] - field.planetY[p]);
		if (dx * dx + dy * dy <= reach * reach) return i;
	}
	return -1;
}

function previewFogSplit(sim, count) {
	if (fogViewCareer() === null || sim.aimMask === null) {
		previewKnownCount = count;
		previewGuessCount = 0;
		return;
	}
	/* the fog rule (0.8.22): the preview is half as long as the map allows
	 * and its outer half is the guess, so the far part never reads as fact.
	 * A body the aim mask withheld cuts it earlier than that half. */
	let known = count >> 1;
	const start = previewGuessStart(sim);
	if (start >= 0 && start < known) known = start;
	previewKnownCount = known;
	previewGuessCount = count - known;
}

/* the red half is a guess: a haze along it, and a ring where the known line
 * ends, so the cut reads even before the eye follows the dashes */
function drawLowAccuracyTail(sim, known, count) {
	if (known <= 0 || known >= count) return;
	const px = 1 / view.scale;
	const X = sim.predX;
	const Y = sim.predY;
	const x = cameraImageX(X[known]);
	const y = cameraImageY(Y[known]);
	/* the ring at the fog boundary */
	ctx.beginPath();
	ctx.arc(x, y, 6 * px, 0, TAU);
	ctx.strokeStyle = RED_PREVIEW;
	ctx.lineWidth = 1.2 * px;
	ctx.setLineDash(NO_DASH);
	ctx.stroke();
	ctx.beginPath();
	ctx.moveTo(x - 9 * px, y);
	ctx.lineTo(x + 9 * px, y);
	ctx.moveTo(x, y - 9 * px);
	ctx.lineTo(x, y + 9 * px);
	ctx.strokeStyle = 'rgba(255, 106, 92, 0.45)';
	ctx.lineWidth = 0.9 * px;
	ctx.stroke();
}

/* the last live path under the aim prediction (0.8.22 §5 item 1): one thin
 * dimmed polyline — the divergence readable without numbers */
function drawPracticeGhost() {
	if (!practiceRun() || cleanCareerView || !(aiming || armed)) return;
	if (ghostCount < 2) return;
	const px = 1 / view.scale;
	const stride = ghostCount > 6000 ? 4 : ghostCount > 1400 ? 2 : 1;
	ctx.beginPath();
	traceWorldPolyline(ghostX, ghostY, ghostCount, stride);
	ctx.strokeStyle = 'rgba(190, 210, 230, 0.18)';
	ctx.lineWidth = 1.0 * px;
	ctx.setLineDash(NO_DASH);
	ctx.stroke();
}

/* the A/B alternate (0.8.22 §5 item 5): the other field's trace of the same
 * aim — gold when the preview switch names it active, dimmed otherwise */
function drawPreviewAlternate() {
	if (!practiceRun() || !previewAltValid || !(aiming || armed)) return;
	const pathX = previewAltSim.predX;
	const pathY = previewAltSim.predY;
	const count = previewAltSim.predCount;
	if (count < 2) return;
	const px = 1 / view.scale;
	const stride = count > 6000 ? 4 : count > 1400 ? 2 : 1;
	const active = practicePreviewMode === 'true';
	PRED_DASH[0] = 6 * px;
	PRED_DASH[1] = 6 * px;
	ctx.beginPath();
	traceWorldPolyline(pathX, pathY, count, stride);
	ctx.strokeStyle = active ? GOLD : 'rgba(200, 215, 235, 0.28)';
	ctx.lineWidth = (active ? 1.3 : 1.0) * px;
	ctx.setLineDash(PRED_DASH);
	ctx.stroke();
	ctx.setLineDash(NO_DASH);
	if (active) {
		const ex = cameraImageX(pathX[count - 1]);
		const ey = cameraImageY(pathY[count - 1]);
		ctx.beginPath();
		ctx.arc(ex, ey, 3 * px, 0, TAU);
		ctx.fillStyle = GOLD;
		ctx.fill();
	}
}

/*
 * ── the hidden area's white-noise texture (0.8.22 §8) ── opaque static over
 * every cell the fog has not cleared, so unknown space reads as unknown at a
 * glance (the `tools/noise-white-settings.html` default preset). The CPU path
 * tiles the preset once and only blits; the GPU engine (0.8.11) re-rolls the
 * noise through `renderFogNoise` at the preset's speed, so the texture
 * shimmers while the engine is on. The cleared discs — revealed bodies, the
 * ship's brush, the satellite — are punched out live every frame, so they
 * follow the ship without rebuilding the texture. Every view mode: the field
 * views fog the same boundary (the practice row's reveal set or the career's,
 * 0.8.21), so the texture follows it there too — wherever a planet is hidden,
 * the static is what says so.
 */
const FOG_NOISE = Object.freeze({
	tile: 256,                 /* preset resolution 256×256 */
	lit: 0.31,                 /* non-black probability */
	floor: 40,                 /* gray floor … */
	span: 215,                 /* … to floor + span */
	upd: 0.12,                 /* the preset's 12 % of pixels re-rolled per step */
	period: 8,                 /* GPU: a pixel re-rolls every 8 steps ≈ 12 % */
	stepMs: 1000 / (60 * 0.36) /* preset animation speed 36 % */
});
let fogNoiseTile = null;      /* { canvas, ctx, image } — the churned tile */
let fogNoiseLayer = null;
let fogNoiseLayerW = 0;
let fogNoiseLayerH = 0;
let fogNoiseStepAt = -Infinity; /* last CPU churn step */
let fogNoiseDirty = true;       /* the layer needs a re-tile */
let fogNoiseGpuSeen = null;
let fogNoiseGpuOk = false;
let fogNoiseDraws = 0;
/* reused across frames: the hot path never allocates */
const fogNoiseGpuOpts = {
	width: 0, height: 0, step: 0,
	period: FOG_NOISE.period, lit: FOG_NOISE.lit,
	floor: FOG_NOISE.floor, span: FOG_NOISE.span
};

/* the example's `randomPixel` (tools/noise-white-settings.html) */
function fogNoisePixel(data, i) {
	const value = Math.random() < FOG_NOISE.lit
		? FOG_NOISE.floor + Math.random() * FOG_NOISE.span : 0;
	data[i] = value;
	data[i + 1] = value;
	data[i + 2] = value;
	data[i + 3] = 255;
}

/* the 256² tile — opaque black with lit gray pixels — kept as its ImageData
 * so a step can re-roll pixels in place */
function fogNoiseTileCanvas() {
	if (fogNoiseTile) return fogNoiseTile;
	const canvas = document.createElement('canvas');
	canvas.width = FOG_NOISE.tile;
	canvas.height = FOG_NOISE.tile;
	const ctx = canvas.getContext('2d');
	const image = ctx.createImageData(FOG_NOISE.tile, FOG_NOISE.tile);
	for (let i = 0; i < image.data.length; i += 4) fogNoisePixel(image.data, i);
	ctx.putImageData(image, 0, 0);
	fogNoiseTile = { canvas, ctx, image };
	return fogNoiseTile;
}

/* one animation step: re-roll upd (12 %) of the tile's pixels at random
 * positions — the shimmer the example's Default preset is built on */
function fogNoiseChurn() {
	const tile = fogNoiseTileCanvas();
	const pixels = FOG_NOISE.tile * FOG_NOISE.tile;
	const updates = Math.max(1, Math.floor(pixels * FOG_NOISE.upd));
	for (let k = 0; k < updates; k++) {
		fogNoisePixel(tile.image.data, ((Math.random() * pixels) | 0) * 4);
	}
	tile.ctx.putImageData(tile.image, 0, 0);
	fogNoiseDirty = true;
}

function fogNoiseLayerFor(w, h) {
	if (!fogNoiseLayer) fogNoiseLayer = document.createElement('canvas');
	if (fogNoiseLayerW !== w || fogNoiseLayerH !== h) {
		fogNoiseLayer.width = w;
		fogNoiseLayer.height = h;
		fogNoiseLayerW = w;
		fogNoiseLayerH = h;
		fogNoiseDirty = true;
	}
	if (fogNoiseDirty) {
		fogNoiseDirty = false;
		const lctx = fogNoiseLayer.getContext('2d');
		lctx.clearRect(0, 0, w, h);
		const tile = fogNoiseTileCanvas();
		for (let y = 0; y < h; y += FOG_NOISE.tile) {
			for (let x = 0; x < w; x += FOG_NOISE.tile) lctx.drawImage(tile.canvas, x, y);
		}
	}
	return fogNoiseLayer;
}

/* the engine is probed once per toggle: a refused probe must not re-run every
 * frame; a context that later fails reaches us through renderFogNoise's own
 * null return, and that frame falls back to the static texture */
function fogNoiseGpuOn() {
	if (fogNoiseGpuSeen !== gpuEngineMode) {
		fogNoiseGpuSeen = gpuEngineMode;
		fogNoiseGpuOk = Boolean(gpuEngineMode && typeof GravityGPU !== 'undefined' &&
			GravityGPU && typeof GravityGPU.renderFogNoise === 'function' &&
			GravityGPU.probe && GravityGPU.probe().available);
	}
	return fogNoiseGpuOk;
}

function fogNoiseFrame(now) {
	const w = canvas.width;
	const h = canvas.height;
	if (fogNoiseGpuOn()) {
		fogNoiseGpuOpts.width = w;
		fogNoiseGpuOpts.height = h;
		fogNoiseGpuOpts.step = Math.floor(now / FOG_NOISE.stepMs) % 1048576;
		const src = GravityGPU.renderFogNoise(fogNoiseGpuOpts);
		if (src) return src;
	}
	/* CPU: the example's animated static — a churn step every stepMs */
	if (now - fogNoiseStepAt >= FOG_NOISE.stepMs) {
		fogNoiseStepAt = now;
		fogNoiseChurn();
	}
	return fogNoiseLayerFor(w, h);
}

/* ── the persistent cleared-mask (0.8.22 follow-up: measured, re-architected) ──
 * The old punch erased only the CURRENT discs, so the trail re-fogged behind
 * the ship. These lazy 200-world-unit chunks remember the brush instead. Each
 * chunk is a 50×50 canvas (4 world units per mask pixel), not a 200×200 one:
 * 4096 chunks use the same raw RGBA budget as the old 256 and retain 16× the
 * history. Canvas stamps/composites avoid a full-screen JS mask solve;
 * fog_mask_bench.js records CPU-raster microbenchmarks, not a browser speedup
 * guarantee. Moving discs are swept from their previous position so a fast or
 * slow frame cannot leave gaps in the trajectory.
 * Optional re-fog (`ffFogRefog`, off by default) shrinks old alpha each second;
 * current discs are stamped after it. */
/* 200 divides every periodic world size (3200×2000 and 4800×1000), so a
 * wrapped chunk grid keeps one consistent phase at the torus seam. */
const FOG_MASK_CHUNK = 200;
const FOG_MASK_PIXEL = 4;
const FOG_MASK_SIDE = FOG_MASK_CHUNK / FOG_MASK_PIXEL;
const FOG_MASK_CHUNK_CAP = 4096;      /* ordinary pages; active discs may exceed */
const FOG_MASK_REFOG_STEP_MS = 1000;
const FOG_MASK_REFOG_ALPHA = 0.985;   /* ~46 s half-life: gradual, prototype */
const fogMaskChunks = new Map();      /* "cx,cy" → { key, cx, cy, canvas, ctx, frame, discFrame } */
let fogMaskOwner = null;              /* the fog object the mask was cut for */
let fogMaskRevealOwner = null;        /* the reveal array, not just its owner */
let fogMaskStamps = 0;                /* chunk discs stamped — tests and tuning */
let fogMaskFades = 0;                 /* re-fog steps applied — tests */
let fogMaskNextFadeAt = 0;
let fogMaskFrame = 0;                 /* protects current discs and visible trail */
const FOG_MASK_MOVING_STRIDE = 5;       /* id, x, y, radius, liveSteps */
let fogMaskPreviousMoving = new Float64Array((PLANETS + 12) * FOG_MASK_MOVING_STRIDE);
let fogMaskNextMoving = new Float64Array((PLANETS + 12) * FOG_MASK_MOVING_STRIDE);
const fogMaskMovingUsed = new Uint8Array(PLANETS + 12);
let fogMaskPreviousMovingCount = 0;

function fogMaskReset() {
	fogMaskChunks.clear();
	fogMaskStamps = 0;
	fogMaskFades = 0;
	fogMaskNextFadeAt = 0;
	fogMaskFrame = 0;
	fogMaskPreviousMovingCount = 0;
}

/* Turning fog off must not join the positions from before and after the gap. */
function fogMaskSuspend() {
	fogMaskPreviousMovingCount = 0;
}

function fogMaskChunk(cx, cy, protect) {
	/* Canonical periodic pages prevent the two images at a seam from becoming
	 * independent histories and being composited over one another twice. The
	 * stamp still uses its original, unwrapped cx/cy for chunk-local geometry. */
	if (periodicMode) {
		const columns = Math.round(tradeSim.worldW / FOG_MASK_CHUNK);
		const rows = Math.round(tradeSim.worldH / FOG_MASK_CHUNK);
		cx = (cx % columns + columns) % columns;
		cy = (cy % rows + rows) % rows;
	}
	const key = cx + ',' + cy;
	let chunk = fogMaskChunks.get(key);
	if (!chunk) {
		const canvas = document.createElement('canvas');
		canvas.width = FOG_MASK_SIDE;
		canvas.height = FOG_MASK_SIDE;
		chunk = { key, cx, cy, canvas, ctx: canvas.getContext('2d'), frame: -1, discFrame: -1 };
		fogMaskChunks.set(key, chunk);
	}
	if (protect) {
		chunk.discFrame = fogMaskFrame;
		/* Map order is the LRU order; a current stamp makes this chunk recent. */
		fogMaskChunks.delete(key);
		fogMaskChunks.set(key, chunk);
	}
	return chunk;
}

/* Trim after compositing. First drop chunks absent from this frame, then
 * visible-only trail if the viewport itself exceeds the cap. Current reveal
 * discs are the last to go: they are stamped again on the next frame, and a
 * returning planet never depends on an old canvas having survived offscreen.
 * The cap therefore bounds history, while the active roster bounds the few
 * discs that must remain authoritative. */
function fogMaskTrim() {
	while (fogMaskChunks.size > FOG_MASK_CHUNK_CAP) {
		let oldest = null;
		for (const entry of fogMaskChunks) {
			const chunk = entry[1];
			if (chunk.frame !== fogMaskFrame && chunk.discFrame !== fogMaskFrame) {
				oldest = entry[0];
				break;
			}
		}
		if (oldest === null) {
			for (const entry of fogMaskChunks) {
				if (entry[1].discFrame !== fogMaskFrame) {
					oldest = entry[0];
					break;
				}
			}
		}
		if (oldest === null) break;
		fogMaskChunks.delete(oldest);
	}
}

/* One brush disc into every chunk whose AREA it overlaps. The old bounding-
 * box loop also allocated empty corner chunks, which consumed the history LRU.
 * Local coordinates stay unwrapped; fogMaskChunk canonicalizes only the key. */
function fogMaskStamp(x, y, r, protect) {
	const x0 = Math.floor((x - r) / FOG_MASK_CHUNK);
	const x1 = Math.floor((x + r) / FOG_MASK_CHUNK);
	const y0 = Math.floor((y - r) / FOG_MASK_CHUNK);
	const y1 = Math.floor((y + r) / FOG_MASK_CHUNK);
	const r2 = r * r;
	for (let cy = y0; cy <= y1; cy++) {
		const top = cy * FOG_MASK_CHUNK;
		const ny = Math.max(top, Math.min(y, top + FOG_MASK_CHUNK));
		const dy = y - ny;
		for (let cx = x0; cx <= x1; cx++) {
			const left = cx * FOG_MASK_CHUNK;
			const nx = Math.max(left, Math.min(x, left + FOG_MASK_CHUNK));
			const dx = x - nx;
			if (dx * dx + dy * dy >= r2) continue;
			const m = fogMaskChunk(cx, cy, protect).ctx;
			const lx = (x - left) / FOG_MASK_PIXEL;
			const ly = (y - top) / FOG_MASK_PIXEL;
			const lr = r / FOG_MASK_PIXEL;
			m.fillStyle = '#ffffff';
			m.beginPath();
			m.moveTo(lx + lr, ly);
			m.arc(lx, ly, lr, 0, TAU);
			m.fill();
			fogMaskStamps++;
		}
	}
}

/* A frame can advance much farther than one brush diameter. Stamp overlapping
 * discs along the whole segment instead of leaving a dotted trajectory. */
function fogMaskSweep(x0, y0, x1, y1, r, protect) {
	/* Endless positions are absolute; only a periodic torus uses the short
	 * wrapped delta. Otherwise a seam crossing paints across the whole map. */
	const dx = periodicMode ? worldDeltaX(x1 - x0) : x1 - x0;
	const dy = periodicMode ? worldDeltaY(y1 - y0) : y1 - y0;
	const distance = Math.hypot(dx, dy);
	if (distance === 0) {
		fogMaskStamp(x1, y1, r, protect);
		return;
	}
	const spacing = Math.max(FOG_MASK_PIXEL * 2, r * 0.5);
	const steps = Math.max(1, Math.ceil(distance / spacing));
	for (let i = 0; i <= steps; i++) {
		const t = i / steps;
		fogMaskStamp(x0 + dx * t, y0 + dy * t, r, protect);
	}
}

/* Fixed discs retain the old re-stamp/re-fog behavior. Moving discs are
 * matched by source id, never by roster slot or by their order in the list. */
function fogMaskStampCurrent() {
	fogMaskMovingUsed.fill(0, 0, fogMaskPreviousMovingCount);
	let moving = 0;
	for (let i = 0; i < fogClearedCount; i++) {
		const j = i * 3;
		const x = fogDiscCleared[j];
		const y = fogDiscCleared[j + 1];
		const r = fogDiscCleared[j + 2];
		const id = fogDiscMoving[i];
		if (id < 0) {
			fogMaskStamp(x, y, r, true);
			continue;
		}
		let previous = -1;
		for (let k = 0; k < fogMaskPreviousMovingCount; k++) {
			if (!fogMaskMovingUsed[k] &&
					fogMaskPreviousMoving[k * FOG_MASK_MOVING_STRIDE] === id) {
				previous = k;
				break;
			}
		}
		if (previous < 0) {
			fogMaskStamp(x, y, r, true);
		} else {
			const p = previous * FOG_MASK_MOVING_STRIDE;
			fogMaskMovingUsed[previous] = 1;
			/* A placement/seek can move the cargo without advancing the flight.
			 * Stamp its new disc, but never invent a corridor to the old one. */
			if (fogMaskPreviousMoving[p + 3] === r &&
					fogDiscSteps[i] > fogMaskPreviousMoving[p + 4]) {
				fogMaskSweep(fogMaskPreviousMoving[p + 1], fogMaskPreviousMoving[p + 2], x, y, r, true);
			} else {
				fogMaskStamp(x, y, r, true);
			}
		}
		const n = moving * FOG_MASK_MOVING_STRIDE;
		fogMaskNextMoving[n] = id;
		fogMaskNextMoving[n + 1] = x;
		fogMaskNextMoving[n + 2] = y;
		fogMaskNextMoving[n + 3] = r;
		fogMaskNextMoving[n + 4] = fogDiscSteps[i];
		moving++;
	}
	const swap = fogMaskPreviousMoving;
	fogMaskPreviousMoving = fogMaskNextMoving;
	fogMaskNextMoving = swap;
	fogMaskPreviousMovingCount = moving;
}

/* prototype re-fog: shrink every chunk's alpha a notch — stamps from the
 * frame right after restore full alpha where the brush currently is, so
 * only the abandoned trail fades back into the noise */
function fogMaskRefog(now) {
	if (!fogRefogOn || now < fogMaskNextFadeAt) return;
	fogMaskNextFadeAt = now + FOG_MASK_REFOG_STEP_MS;
	fogMaskFades++;
	for (const chunk of fogMaskChunks.values()) {
		const m = chunk.ctx;
		m.save();
		m.globalCompositeOperation = 'destination-in';
		m.globalAlpha = FOG_MASK_REFOG_ALPHA;
		m.fillStyle = '#ffffff';
		m.fillRect(0, 0, FOG_MASK_SIDE, FOG_MASK_SIDE);
		m.restore();
	}
}

/* noise layer ∩ mask = the holes: every chunk image that touches the
 * viewport, placed by the same camera mapping the punch used (CSS px, dpr
 * transform). The 50×50 source is smoothly scaled to its 200-unit world rect.
 * A periodic world can show several images of one chunk at minimum zoom. */
function fogMaskComposite() {
	const scale = view.scale;
	const size = FOG_MASK_CHUNK;
	const w = canvas.width / view.dpr;
	const h = canvas.height / view.dpr;
	const dw = size * scale;
	ctx.save();
	ctx.globalCompositeOperation = 'destination-out';
	ctx.globalAlpha = 1;
	ctx.imageSmoothingEnabled = true;
	if (!periodicMode) {
		for (const chunk of fogMaskChunks.values()) {
			const dx = cameraImageX(chunk.cx * size) * scale + view.offX;
			const dy = cameraImageY(chunk.cy * size) * scale + view.offY;
			if (dx + dw < 0 || dy + dw < 0 || dx > w || dy > h) continue;
			chunk.frame = fogMaskFrame;
			ctx.drawImage(chunk.canvas, dx, dy, dw, dw);
		}
	} else {
		const periodX = tradeSim.worldW * scale;
		const periodY = tradeSim.worldH * scale;
		for (const chunk of fogMaskChunks.values()) {
			/* Start with the wrapped world image, then enumerate every repeat
			 * intersecting the canvas. This works for both FFT and a fixed
			 * periodic camera, and for stamps just outside either world edge. */
			const dx = wrapWorldX(chunk.cx * size) * scale + view.offX;
			const dy = wrapWorldY(chunk.cy * size) * scale + view.offY;
			const firstX = Math.ceil((-dx - dw) / periodX);
			const lastX = Math.floor((w - dx) / periodX);
			const firstY = Math.ceil((-dy - dw) / periodY);
			const lastY = Math.floor((h - dy) / periodY);
			let visible = false;
			for (let iy = firstY; iy <= lastY; iy++) {
				for (let ix = firstX; ix <= lastX; ix++) {
					const x = dx + ix * periodX;
					const y = dy + iy * periodY;
					if (x + dw < 0 || y + dw < 0 || x > w || y > h) continue;
					visible = true;
					ctx.drawImage(chunk.canvas, x, y, dw, dw);
				}
			}
			if (visible) chunk.frame = fogMaskFrame;
		}
	}
	ctx.restore();
}

/* called first on the cargo canvas, before every world layer: the texture
 * covers the unknown, the cleared discs are punched out of it, and the debug
 * circles of `show hidden` land on top of it */
function drawFogNoise(now) {
	/* wherever the fog boundary hides planets — the practice row's reveal or
	 * the career's — the texture says so, in every view mode */
	const fogCareer = fogViewCareer();
	if (!fogCareer || !fogPredMask) {
		fogMaskSuspend();
		return;
	}
	const src = fogNoiseFrame(now);
	if (!src) {
		fogMaskSuspend();
		return;
	}
	fogNoiseDraws++;
	/* blit at natural device pixels, then back to the css-pixel transform
	 * the disc coordinates below are expressed in */
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.drawImage(src, 0, 0);
	ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
	if (fogCareer === practiceFogViewObj) collectPracticeFogDiscs(fogPredMask);
	else collectCareerFogDiscs(fogCareer);
	/* The mask follows both the fog object and its reveal array: replacing a
	 * career's reveals, or resetting practice fog in place, starts from full
	 * fog instead of inheriting the previous run's painted history. */
	if (fogMaskOwner !== fogCareer || fogMaskRevealOwner !== fogCareer.revealed) {
		fogMaskReset();
		fogMaskOwner = fogCareer;
		fogMaskRevealOwner = fogCareer.revealed;
	}
	/* re-fog first (it shrinks the old stamps; the stamps right after
	 * restore full alpha where the brush is right now), then stamp the
	 * current brush discs — the accumulation is the retained trail until
	 * cache pressure evicts old pages — then composite the noise through the
	 * chunks in view. The frame mark protects those discs and the visible trail
	 * from the post-paint trim. */
	fogMaskRefog(now);
	fogMaskFrame++;
	fogMaskStampCurrent();
	fogMaskComposite();
	fogMaskTrim();
	const scale = view.scale;
	/* §1 debug paint is the practice row's instrument (the career has no
	 * checkbox): every brush disc and every hidden system's reach, so the
	 * mask geometry can be checked by eye against the noise boundary */
	if (!practiceFogOn() || !practiceFogShow) return;
	ctx.lineWidth = 1;
	ctx.strokeStyle = 'rgba(103, 224, 255, 0.35)';
	ctx.beginPath();
	for (let i = 0; i < fogClearedCount; i++) {
		const x = cameraScreenX(fogDiscCleared[i * 3]);
		const y = cameraScreenY(fogDiscCleared[i * 3 + 1]);
		const r = fogDiscCleared[i * 3 + 2] * scale;
		ctx.moveTo(x + r, y);
		ctx.arc(x, y, r, 0, TAU);
	}
	ctx.stroke();
	ctx.strokeStyle = 'rgba(255, 106, 92, 0.45)';
	ctx.beginPath();
	for (let i = 0; i < fogHiddenCount; i++) {
		const x = cameraScreenX(fogDiscHidden[i * 3]);
		const y = cameraScreenY(fogDiscHidden[i * 3 + 1]);
		const r = fogDiscHidden[i * 3 + 2] * scale;
		ctx.moveTo(x + r, y);
		ctx.arc(x, y, r, 0, TAU);
	}
	ctx.stroke();
}

function drawPrediction() {
	const slot = activeSlotIndex();
	const sim = slotSim(slot);
	const count = sim.predCount;
	if (count < 2) return;
	const px = 1 / view.scale;
	PRED_DASH[0] = 6 * px;
	PRED_DASH[1] = 6 * px;
	LOW_ACCURACY_DASH[0] = 2 * px;
	LOW_ACCURACY_DASH[1] = 10 * px;
	/* the A/B switch put the other field's trace in gold (0.8.22 §5 item 5):
	 * the mode's own preview plays the dimmed alternate, chrome suppressed,
	 * so the two lines read as one pair */
	if (practicePreviewShownDimmed()) {
		const stride = count > 6000 ? 4 : count > 1400 ? 2 : 1;
		ctx.beginPath();
		traceWorldPolyline(sim.predX, sim.predY, count, stride);
		ctx.strokeStyle = 'rgba(200, 215, 235, 0.28)';
		ctx.lineWidth = 1.0 * px;
		ctx.setLineDash(PRED_DASH);
		ctx.stroke();
		ctx.setLineDash(NO_DASH);
		return;
	}
	const pathX = sim.predX;
	const pathY = sim.predY;
	const stride = count > 6000 ? 4 : count > 1400 ? 2 : 1;
	const isLeader = routeRule() &&
		((slot === 0 && routeLeader === -1) || (slot > 0 && routeLeader === slot - 1));
	previewFogSplit(sim, count);
	const known = previewKnownCount;
	/* the known half, then the fogged half: half the length and red */
	ctx.beginPath();
	traceWorldPolyline(pathX, pathY, known, stride);
	const last = count - 1;
	ctx.strokeStyle = isLeader ? GOLD : 'rgba(255, 207, 110, 0.78)';
	ctx.lineWidth = (isLeader ? 2.1 : 1.3) * px;
	ctx.setLineDash(PRED_DASH);
	ctx.stroke();
	ctx.setLineDash(NO_DASH);
	if (known < count) {
		const tailStart = known > 0 ? known - 1 : 0;
		ctx.beginPath();
		traceWorldPolylineRange(pathX, pathY, tailStart, count, stride);
		ctx.strokeStyle = RED_PREVIEW_DIM;
		ctx.lineWidth = (isLeader ? 1.5 : 1.0) * px;
		ctx.setLineDash(PRED_DASH);
		ctx.stroke();
		ctx.setLineDash(NO_DASH);
		/* the red half is a guess: a faint haze over it says so at a glance */
		ctx.beginPath();
		traceWorldPolylineRange(pathX, pathY, tailStart, count, stride);
		ctx.strokeStyle = RED_PREVIEW;
		ctx.lineWidth = (isLeader ? 1.1 : 0.8) * px;
		ctx.setLineDash(LOW_ACCURACY_DASH);
		ctx.stroke();
		ctx.setLineDash(NO_DASH);
		drawLowAccuracyTail(sim, known, count);
	}

	/* one dot per simulated second, red past the split */
	for (let i = 119; i < count; i += 120) {
		ctx.fillStyle = i < known ? 'rgba(255, 207, 110, 0.6)' : 'rgba(255, 106, 92, 0.6)';
		ctx.beginPath();
		ctx.arc(cameraImageX(pathX[i]), cameraImageY(pathY[i]), 1.7 * px, 0, TAU);
		ctx.fill();
	}

	const ex = cameraImageX(pathX[last]);
	const ey = cameraImageY(pathY[last]);
	const guessed = last >= known;
	/* a landing inside the guess is not a promise either: it only reads gold
	 * on known ground (0.8.22 fog) */
	const landed = sim.predReason === END_IMPACT && !guessed;
	ctx.beginPath();
	ctx.arc(ex, ey, 5 * px, 0, TAU);
	ctx.strokeStyle = landed ? GOLD
		: sim.predReason === END_LOST ? RED_PREVIEW
		: guessed ? RED_PREVIEW : 'rgba(190, 210, 230, 0.65)';
	ctx.lineWidth = 1.2 * px;
	ctx.stroke();
	if (landed) {
		ctx.beginPath();
		ctx.arc(ex, ey, 2 * px, 0, TAU);
		ctx.fillStyle = GOLD;
		ctx.fill();
	}
	if (isLeader) {
		ctx.beginPath();
		ctx.arc(ex, ey, 9 * px, 0, TAU);
		ctx.strokeStyle = GOLD;
		ctx.lineWidth = 1.1 * px;
		ctx.stroke();
	}
}

/*
 * Radar ghosts (0.7.49, reworked 0.7.51): every ship's predicted path as a
 * thin dashed line in the owner's colour at lowered alpha, a translucent
 * chevron at the landing point, a landing ring while the pointer holds the
 * ship, and a `+N s` / `landed` plate on the landing point. Career reads the
 * HQ facility's pooled reveal (GravityGame.radarShips); every other mode
 * predicts each flying rival straight off its sim buffers. The predicted
 * checkbox is the view in every mode, the facility is the career asset;
 * hovering or pressing a rival ship reveals that one ship with the box off.
 */
const radarOut = [];
let radarOutCount = 0;
/* the rival ship under the pointer: hover follows it, press holds it while
 * down. Display only — bots and blind humans read radarShips directly, so
 * gameplay is untouched; the pointer handlers in gui_aim.js write these. */
let radarHoverSim = null;
let radarPressSim = null;

/* ── radar ── ghost colours, ship positions, lab radar, plates and labels */

function radarGhostColour(record) {
	const index = record.career ? record.career.index : record.slot;
	return index === 0 || index > RIVAL_COLOURS.length ? MINT : RIVAL_COLOURS[index - 1];
}

/* the other ship under the pointer — nearest record within the same reach
 * the ship hover uses; the selected ship skipped (it never hides anyway) */
function radarShipAt(wx, wy) {
	const reach = HIT_PX / view.scale;
	let best = reach * reach;
	let found = null;
	const own = activeSim();
	for (let i = 0; i < radarOutCount; i++) {
		const record = radarOut[i];
		if (record.sim === own) continue;
		const dx = worldDeltaX(record.x - wx);
		const dy = worldDeltaY(record.y - wy);
		const d2 = dx * dx + dy * dy;
		if (d2 <= best) {
			best = d2;
			found = record.sim;
		}
	}
	const fleet = careerRule() && game.on && game.career ? game.career.fleet : null;
	for (let i = 0; fleet && i < fleet.length; i++) {
		const f = fleet[i];
		if (f.sim.status !== STATUS_FLYING || f.evacuating) continue;
		const dx = worldDeltaX(f.sim.cargo.x - wx);
		const dy = worldDeltaY(f.sim.cargo.y - wy);
		const d2 = dx * dx + dy * dy;
		if (d2 > best) continue;
		best = d2;
		found = f.sim;
	}
	return found;
}

/* the lab pool (0.7.51): outside career one record per flying rival,
 * predicted off the sim's own buffers under the same memo rule as the
 * career's radarPredict — a static sky predicts once, a step or a burn
 * re-predicts. The selected slot is skipped: its trace is the aim/flight
 * one already on the canvas, and its buffers belong to that frame. */
const labRadarPool = [];
const labRadarStamps = [];

function labRadarShips(out, active) {
	const slots = slotCount();
	let count = 0;
	for (let slot = 0; slot < slots; slot++) {
		const sim = slotSim(slot);
		if (sim === active || sim.status !== STATUS_FLYING) continue;
		if (labRadarPool.length <= count) {
			labRadarPool.push({ career: null, sim: null, slot: 0, x: 0, y: 0,
				predX: null, predY: null, predCount: 0, landStep: -1, tLand: 0, body: -1 });
		}
		const record = labRadarPool[count];
		out[count] = record;
		const stamp = labRadarStamps[slot] ||
			(labRadarStamps[slot] = { sim: null, steps: -1, t0: -1, vx: 0, vy: 0 });
		if (stamp.sim !== sim) {
			stamp.sim = sim;
			stamp.steps = -1;
			stamp.t0 = -1;
		}
		if (stamp.steps !== sim.liveSteps || stamp.t0 !== sim.flightFieldT ||
			stamp.vx !== sim.cargo.vx || stamp.vy !== sim.cargo.vy) {
			sim.predictFlight(GravityGame.RADAR_BUDGET_MS);
			stamp.steps = sim.liveSteps;
			stamp.t0 = sim.flightFieldT;
			stamp.vx = sim.cargo.vx;
			stamp.vy = sim.cargo.vy;
		}
		const landed = sim.predReason === GravitySim.END_IMPACT && sim.predBody >= 0;
		record.career = null;
		record.sim = sim;
		record.slot = slot;
		record.x = sim.cargo.x;
		record.y = sim.cargo.y;
		record.predX = sim.predX;
		record.predY = sim.predY;
		record.predCount = sim.predCount;
		record.landStep = landed ? sim.liveSteps + sim.predSteps : -1;
		record.tLand = landed ? sim.predSteps * GravitySim.DT : 0;
		record.body = landed ? sim.predBody : -1;
		count++;
	}
	return count;
}

/* one gate for both the path and the plate: parked records carry only the
 * `landed` plate and never hide (career); a flying record is the selected
 * ship's own (always draws), every player's while the predicted box is on,
 * or the one hovered/pressed ship */
function radarRecordShown(record) {
	if (record.predCount < 2) return true;
	if (record.sim === activeSim()) return true;
	return predRivalsOn ||
		record.sim === radarHoverSim || record.sim === radarPressSim;
}

function drawRadar() {
	/* radar paths are predictions: none while a precalc grid is building */
	if (!precalcFieldReady) {
		radarOutCount = 0;
		return;
	}
	const career = careerRule() ? activeCareer() : null;
	if (career) {
		radarOutCount = career.radar
			? GravityGame.radarShips(radarOut, career, tradeSim, activeSim()) : 0;
	} else {
		radarOutCount = labRadarShips(radarOut, activeSim());
	}
	const px = 1 / view.scale;
	for (let i = 0; i < radarOutCount; i++) {
		const record = radarOut[i];
		if (record.predCount < 2) continue;
		/* the gate hides the dashed path and its ghost chevron together */
		if (!radarRecordShown(record)) continue;
		/* 0.8.21 §4: a radar ghost is a true-world trace — it is not drawn
		 * onto an unrevealed landing body while fog is on */
		if (record.body >= 0 && fogHidden(record.body)) continue;
		const colour = radarGhostColour(record);
		drawRadarPath(record, colour, px);
	}
}

function drawRadarPath(record, colour, px) {
	/* while this rival is the one under the pointer, ring the planet its
	 * ghost points at, so the landing reads at a glance */
	if ((record.sim === radarHoverSim || record.sim === radarPressSim) &&
			record.body >= 0) {
		drawRivalLandingRing(record.body, colour);
	}
	RADAR_DASH[0] = 3 * px;
	RADAR_DASH[1] = 5 * px;
	const stride = record.predCount > 6000 ? 4 : record.predCount > 1400 ? 2 : 1;
	const last = record.predCount - 1;
	ctx.beginPath();
	traceWorldPolyline(record.predX, record.predY, record.predCount, stride);
	ctx.globalAlpha = 0.4;
	ctx.strokeStyle = colour;
	ctx.lineWidth = 1.1 * px;
	ctx.setLineDash(RADAR_DASH);
	ctx.stroke();
	ctx.setLineDash(NO_DASH);
	/* a partial or non-impact trace draws its dashed path with no landing ghost */
	if (record.body < 0) {
		ctx.globalAlpha = 1;
		return;
	}
	const lx = cameraImageX(record.predX[last]);
	const ly = cameraImageY(record.predY[last]);
	const dx = worldDeltaX(lx - record.predX[last - 1]);
	const dy = worldDeltaY(ly - record.predY[last - 1]);
	const angle = dx !== 0 || dy !== 0
		? Math.atan2(dy, dx) : Math.atan2(record.sim.cargo.vy, record.sim.cargo.vx);
	const size = 4.3 * px;
	ctx.beginPath();
	ctx.moveTo(lx + Math.cos(angle) * size, ly + Math.sin(angle) * size);
	ctx.lineTo(lx + Math.cos(angle + 2.4) * size, ly + Math.sin(angle + 2.4) * size);
	ctx.lineTo(lx + Math.cos(angle - 2.4) * size, ly + Math.sin(angle - 2.4) * size);
	ctx.closePath();
	ctx.fillStyle = colour;
	ctx.fill();
	ctx.globalAlpha = 1;
}

const RADAR_PLATE_W = 44;
const RADAR_PLATE_H = 14;
const RADAR_PLATE_GAP = 2;
const RADAR_PLATE_STEP = RADAR_PLATE_H + RADAR_PLATE_GAP;
const RADAR_OVERLAP_X = RADAR_PLATE_W + RADAR_PLATE_GAP;
const radarFlyOrder = [];
const radarFlyX = [];
const radarFlyY = [];

function radarTimeText(tLand) {
	const sec = Math.max(0, Math.round(tLand));
	let text = RADAR_TIME_STRINGS[sec];
	if (text === undefined) {
		text = '+' + sec + ' s';
		RADAR_TIME_STRINGS[sec] = text;
	}
	return text;
}

function radarFlyBefore(idxA, idxB) {
	const a = radarOut[idxA];
	const b = radarOut[idxB];
	if (a.body !== b.body) return a.body < b.body;
	if (a.tLand !== b.tLand) return a.tLand < b.tLand;
	return idxA < idxB;
}

function radarPlateOverlaps(x, y, start, end) {
	for (let m = start; m < end; m++) {
		if (Math.abs(x - radarFlyX[m]) < RADAR_OVERLAP_X &&
				Math.abs(y - radarFlyY[m]) < RADAR_PLATE_STEP) {
			return m;
		}
	}
	return -1;
}

/* stack overlapping +N s plates on one landing planet: earliest arrival stays
 * on its landing point, later arrivals step above (or below at the top edge) */
function stackRadarPlanetGroup(start, end, maxY) {
	for (let k = start + 1; k < end; k++) {
		const x = radarFlyX[k];
		const baseY = radarFlyY[k];
		let y = baseY;
		let hit = radarPlateOverlaps(x, y, start, k);
		if (hit < 0) continue;
		while (hit >= 0) {
			y = radarFlyY[hit] - RADAR_PLATE_STEP;
			hit = radarPlateOverlaps(x, y, start, k);
		}
		if (y < 7) {
			y = baseY < 7 ? 7 : baseY;
			hit = radarPlateOverlaps(x, y, start, k);
			while (hit >= 0) {
				y = radarFlyY[hit] + RADAR_PLATE_STEP;
				hit = radarPlateOverlaps(x, y, start, k);
			}
		}
		if (y < 4) y = 4;
		else if (y > maxY) y = maxY;
		radarFlyY[k] = y;
	}
}

/* the time plates stay legible at any zoom: drawn screen-space after the
 * world transform, like the rival tags. A flying ship's mark sits on the
 * landing point its time belongs to (0.7.51), and ships landing on the same
 * planet stack when their plates overlap (0.7.52); a parked ship's `landed`
 * plate keeps floating above its planet. */
function drawRadarLabels() {
	if (!radarOutCount) return;
	ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	const maxX = view.stageW - 30;
	const maxY = view.stageH - 14;
	let flyCount = 0;
	for (let i = 0; i < radarOutCount; i++) {
		const record = radarOut[i];
		const flying = record.predCount >= 2;
		if (!flying) {
			const parkedAt = record.career && record.career.at >= 0 ? record.career.at : -1;
			if (parkedAt < 0 || fogHidden(parkedAt) || !radarRecordShown(record)) continue;
			let x = cameraScreenX(record.x);
			let y = cameraScreenY(record.y) -
				(tradeSim.planetR[parkedAt] * view.scale + 18);
			if (x < 22) x = 22;
			else if (x > maxX) x = maxX;
			if (y < 4) y = 4;
			else if (y > maxY) y = maxY;
			const colour = radarGhostColour(record);
			plate(x - 22, y - 7, RADAR_PLATE_W, RADAR_PLATE_H, colour);
			ctx.fillStyle = colour;
			ctx.fillText('landed', x, y);
			continue;
		}
		if (record.body < 0 || !(record.tLand > 0) || !radarRecordShown(record)) continue;
		let pos = flyCount;
		while (pos > 0 && radarFlyBefore(i, radarFlyOrder[pos - 1])) {
			radarFlyOrder[pos] = radarFlyOrder[pos - 1];
			pos -= 1;
		}
		radarFlyOrder[pos] = i;
		flyCount += 1;
	}
	for (let k = 0; k < flyCount; k++) {
		const record = radarOut[radarFlyOrder[k]];
		const last = record.predCount - 1;
		let x = cameraScreenX(record.predX[last]);
		let y = cameraScreenY(record.predY[last]) - 18;
		if (x < 22) x = 22;
		else if (x > maxX) x = maxX;
		if (y < 4) y = 4;
		else if (y > maxY) y = maxY;
		radarFlyX[k] = x;
		radarFlyY[k] = y;
	}
	let start = 0;
	while (start < flyCount) {
		const body = radarOut[radarFlyOrder[start]].body;
		let end = start + 1;
		while (end < flyCount && radarOut[radarFlyOrder[end]].body === body) end += 1;
		if (end - start > 1) stackRadarPlanetGroup(start, end, maxY);
		start = end;
	}
	for (let k = 0; k < flyCount; k++) {
		const record = radarOut[radarFlyOrder[k]];
		const x = radarFlyX[k];
		const y = radarFlyY[k];
		const colour = radarGhostColour(record);
		plate(x - 22, y - 7, RADAR_PLATE_W, RADAR_PLATE_H, colour);
		ctx.fillStyle = colour;
		ctx.fillText(radarTimeText(record.tLand), x, y);
	}
}

/* ── ship & aim ── trail, cargo, aim, markers, labels, grip label */

function drawTrail(sim = activeSim(), other = false) {
	if (other) {
		if (!trailRivalsOn) return;   // other players' trails: their own checkbox
	} else if (cleanCareerView) {
		return;                        // own trail: clean render hides it
	}
	const count = sim.trailCount;
	if (count < 2) return;
	const px = 1 / view.scale;
	const stride = count > 2400 ? 2 : 1;
	ctx.beginPath();
	traceWorldPolyline(sim.trailX, sim.trailY, count, stride);
	ctx.strokeStyle = other ? 'rgba(142, 240, 192, 0.65)' : 'rgba(103, 224, 255, 0.9)';
	ctx.lineWidth = (other ? 1.4 : 1.8) * px;
	ctx.setLineDash(NO_DASH);
	ctx.stroke();
}

function drawCargo(now, sim = activeSim(), other = false) {
	const px = 1 / view.scale;
	const x = wrapWorldX(sim.cargo.x);
	const y = wrapWorldY(sim.cargo.y);
	if (sim.evacuationTrip) {
		const trip = sim.evacuationTrip;
		const t = Math.max(0, Math.min(1, trip.evacProgress || 0));
		const angle = evacBendAngle(trip, t);
		ctx.beginPath();
		traceEvacBend(trip, t);
		ctx.strokeStyle = 'rgba(255, 207, 110, 0.55)';
		ctx.lineWidth = 1.15 * px;
		ctx.stroke();
		const size = 5.2 * px;
		forWorldWraps(x, y, 18 * px, 18 * px, (sx, sy) => {
			ctx.globalAlpha = 0.75;
			ctx.drawImage(glow, sx - 18 * px, sy - 18 * px, 36 * px, 36 * px);
			ctx.globalAlpha = 1;
			ctx.beginPath();
			ctx.moveTo(sx + Math.cos(angle) * size, sy + Math.sin(angle) * size);
			ctx.lineTo(sx + Math.cos(angle + 2.45) * size, sy + Math.sin(angle + 2.45) * size);
			ctx.lineTo(sx + Math.cos(angle - 2.45) * size, sy + Math.sin(angle - 2.45) * size);
			ctx.closePath();
			ctx.fillStyle = other ? MINT : GOLD;
			ctx.fill();
			ctx.strokeStyle = 'rgba(3, 8, 16, 0.9)';
			ctx.lineWidth = 0.9 * px;
			ctx.stroke();
		});
		return;
	}
	if (sim.status === GravitySim.STATUS_IDLE) return;
	if (sim.status === STATUS_FLYING) {
		const angle = Math.atan2(sim.cargo.vy, sim.cargo.vx);
		const size = 4.6 * px;
		const paused = !other && isBurnPaused();
		const holdR = paused ? (8 + (0.5 + 0.5 * Math.sin(now * 0.006)) * 3) * px : 0;
		forWorldWraps(x, y, 18 * px, 18 * px, (sx, sy) => {
			if (paused) {
				ctx.beginPath();
				ctx.arc(sx, sy, holdR, 0, TAU);
				ctx.strokeStyle = ICE;
				ctx.lineWidth = 1.25 * px;
				ctx.stroke();
			}
			ctx.globalAlpha = 0.7;
			ctx.drawImage(glow, sx - 18 * px, sy - 18 * px, 36 * px, 36 * px);
			ctx.globalAlpha = 1;
			ctx.beginPath();
			ctx.moveTo(sx + Math.cos(angle) * size, sy + Math.sin(angle) * size);
			ctx.lineTo(sx + Math.cos(angle + 2.4) * size, sy + Math.sin(angle + 2.4) * size);
			ctx.lineTo(sx + Math.cos(angle - 2.4) * size, sy + Math.sin(angle - 2.4) * size);
			ctx.closePath();
			ctx.fillStyle = other ? MINT : GOLD;
			ctx.fill();
			ctx.strokeStyle = 'rgba(3, 8, 16, 0.8)';
			ctx.lineWidth = 0.8 * px;
			ctx.stroke();
		});
		return;
	}
	const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
	forWorldWraps(x, y, 16 * px, 16 * px, (sx, sy) => {
		ctx.globalAlpha = 0.55;
		ctx.drawImage(impactGlow, sx - 16 * px, sy - 16 * px, 32 * px, 32 * px);
		ctx.globalAlpha = 1;
		ctx.beginPath();
		ctx.arc(sx, sy, (5 + pulse * 4) * px, 0, TAU);
		ctx.strokeStyle = sim.endReason === END_IMPACT ? (other ? MINT : GOLD) : 'rgba(190, 210, 230, 0.6)';
		ctx.lineWidth = 1.2 * px;
		ctx.stroke();
	});
}

function drawAim() {
	const sim = activeSim();
	const isBurn = (burnArmed || burnAiming) && sim.status === STATUS_FLYING;
	if (!isBurn && !armed && !aiming) return;
	const px = 1 / view.scale;
	const cx = isBurn ? sim.cargo.x : tradeSim.planetX[aimBody];
	const cy = isBurn ? sim.cargo.y : tradeSim.planetY[aimBody];
	const angle = isBurn ? burnAngle : aimAngle;
	const mainStroke = isBurn ? ICE : GOLD;
	GRIP_DASH[0] = 3 * px;
	GRIP_DASH[1] = 7 * px;
	forWorldWraps(cx, cy, GRIP_MAX, GRIP_MAX, (wx, wy) => {
		ctx.beginPath();
		ctx.arc(wx, wy, GRIP_MAX, 0, TAU);
		ctx.strokeStyle = isBurn ? 'rgba(103, 224, 255, 0.14)' : 'rgba(255, 207, 110, 0.10)';
		ctx.lineWidth = px;
		ctx.setLineDash(GRIP_DASH);
		ctx.stroke();
	});
	ctx.setLineDash(NO_DASH);

	const sx = !isBurn && sim.predCount > 0 ? sim.predX[0] : cx;
	const sy = !isBurn && sim.predCount > 0 ? sim.predY[0] : cy;
	ctx.beginPath();
	traceWorldSegment(sx, sy, gripX, gripY);
	ctx.strokeStyle = isBurn ? 'rgba(103, 224, 255, 0.85)' : 'rgba(255, 207, 110, 0.82)';
	ctx.lineWidth = 1.2 * px;
	ctx.stroke();

	const size = (4 + (gripLen > 0 ? gripLen / GRIP_MAX : 0) * 4) * px;
	forWorldWraps(gripX, gripY, 12 * px, 12 * px, (gx, gy) => {
		ctx.beginPath();
		ctx.arc(gx, gy, size, 0, TAU);
		ctx.fillStyle = isBurn ? 'rgba(103, 224, 255, 0.18)' : 'rgba(255, 207, 110, 0.16)';
		ctx.fill();
		ctx.strokeStyle = mainStroke;
		ctx.lineWidth = 1.4 * px;
		ctx.stroke();
		const tip = 11 * px;
		const side = 4.5 * px;
		ctx.beginPath();
		ctx.moveTo(gx + Math.cos(angle) * tip, gy + Math.sin(angle) * tip);
		ctx.lineTo(gx + Math.cos(angle + 2.5) * side,
			gy + Math.sin(angle + 2.5) * side);
		ctx.lineTo(gx + Math.cos(angle - 2.5) * side,
			gy + Math.sin(angle - 2.5) * side);
		ctx.closePath();
		ctx.fillStyle = mainStroke;
		ctx.fill();
	});
}

function drawMarkers() {
	const px = 1 / view.scale;
	for (let i = 0; i < cargoSim.bodyCount; i++) {
		if (i !== selected && i !== hoverBody) continue;
		const r = cargoSim.bodyR[i] + 5 * px;
		forWorldWraps(cargoSim.bodyX[i], cargoSim.bodyY[i], r, r, (x, y) => {
			ctx.beginPath();
			ctx.arc(x, y, r, 0, TAU);
			ctx.strokeStyle = i === selected ? GOLD : ICE;
			ctx.globalAlpha = 0.7;
			ctx.lineWidth = 1.2 * px;
			ctx.stroke();
			ctx.globalAlpha = 1;
		});
	}
}

function drawLabel(text, wx, wy, colour, below) {
	if (!text) return;
	const sx = cameraScreenX(wx) + 14;
	const sy = cameraScreenY(wy) - 14 +
		(below ? cargoSim.bodyR[selected] * view.scale + 34 : 0);
	const width = 18 + text.length * 6.4;
	let x = sx;
	let y = sy - 16;
	if (x + width > view.stageW - 8) x = view.stageW - width - 8;
	if (y < 8) y = 8;
	plate(x, y, width, 18);
	ctx.fillStyle = colour;
	ctx.textAlign = 'left';
	ctx.textBaseline = 'middle';
	ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
	ctx.fillText(text, x + 9, y + 9.5);
}

function drawGripLabel() {
	if (!aimLabel || (!armed && !aiming && !burnArmed && !burnAiming)) return;
	ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
	const sx = cameraScreenX(gripX) + 16;
	const sy = cameraScreenY(gripY) - 12;
	const width = 20 + aimLabel.length * 6.7;
	let x = sx;
	let y = sy - 18;
	if (y < 8) y = sy + 22;
	if (x + width > view.stageW - 8 || rectUnderHud(x, y, width, 20)) {
		x = sx - width - 32;
		for (let i = 0; i < hudRectEls.length; i++) {
			const o = i * 4;
			const left = hudRects[o];
			const right = hudRects[o + 2];
			const bottom = hudRects[o + 3];
			if (right <= left || bottom <= hudRects[o + 1]) continue;
			if (y >= bottom || y + 20 <= hudRects[o + 1]) continue;
			if (x < right && x + width > left && left > width + 12) {
				x = left - width - 6;
			}
		}
		if (x < 8) x = 8;
	}
	plate(x, y, width, 20);
	ctx.fillStyle = !careerRule() || aimGuidance === 0
		? fine ? ICE : GOLD : aimGuidance === 1 ? MINT : WARN;
	ctx.textAlign = 'left';
	ctx.textBaseline = 'middle';
	ctx.fillText(aimLabel, x + 10, y + 10.5);
}
