/*
 * Fog of war (`0.8.21` §4): a company's permanent body reveal for the human
 * view; physics never reads it. A body is revealed for good once it is the
 * Capital, carries one of the company's pads, is where its ship is landed,
 * is listed on the planet rights auction (market information), or its centre
 * comes inside a reveal circle: `R_BASE` around the Capital and every owned
 * pad, `R_BASE × obsReach` around every ship and `R_RADAR` around the HQ with
 * the radar facility. No allocation per call; a periodic world measures by the
 * minimum image.
 *
 * `field` is the view of the bodies a call reads:
 * `{ count, planetX, planetY, mask, periodic, width, height }`.
 */
(function (root) {
	'use strict';

	const node = typeof module !== 'undefined' && module.exports;
	const OrbitWorld = node ? require('./orbit_world.js') : root.OrbitWorld;
	const OrbitTech = node ? require('./orbit_tech.js') : root.OrbitTech;
	const GravitySim = node ? require('./gravity_sim.js') : root.GravitySim;

	/* the built-in sensor of a ship or a rail, ~1.5× a mean orbit */
	const R_BASE = 260;
	const R_RADAR = 750;

	function create() {
		return new Uint8Array(OrbitWorld.PLANETS);
	}

	function inPlay(field, p) {
		return p >= 0 && p < field.count && (!field.mask || field.mask[p] === 1);
	}

	function revealBody(revealed, field, p) {
		if (!inPlay(field, p) || revealed[p]) return 0;
		revealed[p] = 1;
		return 1;
	}

	/* every body whose centre lies within `radius` of (x, y); returns how many
	 * were new. `fresh` is an optional output array that receives the ids in
	 * discovery order (the practice fog's reveal notice reads it) */
	function revealCircle(revealed, field, x, y, radius, fresh) {
		const r2 = radius * radius;
		let count = 0;
		for (let p = 0; p < field.count; p++) {
			if (revealed[p] || !inPlay(field, p)) continue;
			let dx = field.planetX[p] - x;
			let dy = field.planetY[p] - y;
			if (field.periodic) {
				dx = GravitySim.minImage(dx, field.width);
				dy = GravitySim.minImage(dy, field.height);
			}
			if (dx * dx + dy * dy > r2) continue;
			revealed[p] = 1;
			if (fresh) fresh[count] = p;
			count += 1;
		}
		return count;
	}

	/* a ship's sensor circle at (x, y): its OBS device widens it */
	function revealShip(revealed, field, x, y, ship) {
		return revealCircle(revealed, field, x, y, R_BASE * OrbitTech.obsReach(ship));
	}

	/* what the company knows without its ships moving: the Capital and the
	 * sensor circle it gives every company, its landed planet, its pads and
	 * their sensor circles, the HQ radar, plus the auction lots it can bid on */
	function revealCompany(revealed, field, career) {
		let fresh = revealBody(revealed, field, career.capitalPlanet);
		if (career.capitalPlanet >= 0 && inPlay(field, career.capitalPlanet)) {
			fresh += revealCircle(revealed, field,
				field.planetX[career.capitalPlanet], field.planetY[career.capitalPlanet], R_BASE);
		}
		fresh += revealBody(revealed, field, career.at);
		for (let p = 0; p < field.count; p++) {
			const pad = career.pads[p];
			if (!pad || pad.catapult === null) continue;
			fresh += revealBody(revealed, field, p) +
				revealCircle(revealed, field, field.planetX[p], field.planetY[p], R_BASE);
		}
		if (career.radar && career.hq >= 0) {
			fresh += revealCircle(revealed, field, field.planetX[career.hq], field.planetY[career.hq], R_RADAR);
		}
		return fresh;
	}

	/* A planet on the auction board is public market information: the board
	 * names it, so it clears under fog for every company, lot planet and its
	 * `R_BASE` circle, the neighbourhood its own `nearest neighbor` readout
	 * talks about. Nothing else on the board clears. */
	function revealLot(revealed, field, planet) {
		if (!inPlay(field, planet)) return 0;
		return revealBody(revealed, field, planet) +
			revealCircle(revealed, field, field.planetX[planet], field.planetY[planet], R_BASE);
	}

	/* bodies in play the company has not seen yet */
	function unknownCount(revealed, field) {
		let count = 0;
		for (let p = 0; p < field.count; p++) {
			if (inPlay(field, p) && !revealed[p]) count += 1;
		}
		return count;
	}

	const ExplorerFog = {
		R_BASE, R_RADAR, create, revealBody, revealCircle, revealShip, revealCompany,
		revealLot, unknownCount
	};

	if (node) module.exports = ExplorerFog;
	else root.ExplorerFog = ExplorerFog;
})(typeof globalThis !== 'undefined' ? globalThis : this);
