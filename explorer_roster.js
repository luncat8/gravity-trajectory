/*
 * Deterministic Explorer roster traits (`0.8.21` §1): lone stars, uninhabited
 * empty worlds, and gas-atmosphere worlds derived from stable body IDs without
 * mutating `OrbitWorld` geometry or consuming the trade RNG stream.
 *
 * Versioned (`VERSION = 1`) so saved runs and replays keep a stable contract.
 */
(function (root) {
	'use strict';

	const OrbitWorld = typeof module !== 'undefined' && module.exports
		? require('./orbit_world.js') : root.OrbitWorld;

	const VERSION = 1;
	const BODY_COUNT = 32;
	const STAR_SHARE = 0.1;
	const EMPTY_SHARE = 0.5;
	const GAS_SHARE = 0.1;
	const STAR_GRAVITY = 5;
	const STAR_SALT = 0x455301;
	const EMPTY_SALT = 0x455302;
	const GAS_SALT = 0x455303;
	/* gas amount (0…1, hashed per world) drives the atmosphere edge as a share
	 * of the world's base port-orbit disc: a thin envelope stays close to the
	 * core, a giant reaches the drawn orbit. `GAS_MIN_R` keeps a low-amount
	 * world collectable only by a close pass (drafts/fuel-collector.md). */
	const GAS_RADIUS_MIN = 0.35;
	const GAS_RADIUS_SPAN = 0.65;
	/* the thin skin of a world that is not a fuel gas world (the practice's
	 * "all atmospheres" box): a rim graze, never the drawn orbit. `VERSION`
	 * does not move — no stored field reads it, the edge is derived live. */
	const EVERY_GAS_RADIUS_MIN = 0.22;
	const EVERY_GAS_RADIUS_SPAN = 0.28;
	const GAS_AMOUNT_SALT = 0x455304;

	function pick(seed, candidates, salt, count, flags) {
		const ranked = candidates.slice();
		ranked.sort((a, b) => OrbitWorld.hashBits(seed, a, salt) -
			OrbitWorld.hashBits(seed, b, salt) || a - b);
		const limit = Math.min(count, ranked.length);
		for (let i = 0; i < limit; i++) flags[ranked[i]] = 1;
	}

	/* Gas atmospheres prefer planets already generated as visual gas giants
	 * (`OrbitWorld.TYPE_GAS`), then ice giants (`TYPE_ICE`), then remaining
	 * ordinary planets, ranked within each visual class by `GAS_SALT`. */
	function pickGas(seed, world, candidates, count, flags) {
		const types = world.planetType;
		const tierOf = p => {
			if (!types) return 2;
			const t = types[p];
			return t === OrbitWorld.TYPE_GAS ? 0 : t === OrbitWorld.TYPE_ICE ? 1 : 2;
		};
		const ranked = candidates.slice();
		ranked.sort((a, b) => tierOf(a) - tierOf(b) ||
			OrbitWorld.hashBits(seed, a, GAS_SALT) - OrbitWorld.hashBits(seed, b, GAS_SALT) ||
			a - b);
		const limit = Math.min(count, ranked.length);
		for (let i = 0; i < limit; i++) flags[ranked[i]] = 1;
	}

	/* the gas amount of a gas world, 0…1 on the seed's own salt: the one draw
	 * the atmosphere edge and any future scoop rate read, so a world's sky is
	 * stable across saves (ExplorerRoster.VERSION pins the derivation) */
	function gasAmount(seed, planet) {
		return OrbitWorld.hash01(seed >>> 0, planet, GAS_AMOUNT_SALT);
	}

	/* `mask` indexes the world's stable body IDs; special worlds remain settled
	 * people worlds with none of the hazard/empty/gas traits. Optional `out`
	 * reuses caller-owned Uint8Arrays (`star`, `empty`, `gas`, `nonTrade`). */
	function derive(world, mask, opts, outArg) {
		const out = outArg || (opts && opts.out) || null;
		const size = world.planetKind.length;
		const star = out && out.star && out.star.length === size ? out.star : new Uint8Array(size);
		const empty = out && out.empty && out.empty.length === size ? out.empty : new Uint8Array(size);
		const gas = out && out.gas && out.gas.length === size ? out.gas : new Uint8Array(size);
		const nonTrade = out && out.nonTrade && out.nonTrade.length === size ? out.nonTrade : new Uint8Array(size);
		star.fill(0);
		empty.fill(0);
		gas.fill(0);
		nonTrade.fill(0);

		const starsOn = !opts || opts.stars !== false;
		const emptyOn = !opts || opts.empty !== false;
		const gasOn = !opts || opts.gas !== false;
		const normal = [];
		for (let p = 0; p < size; p++) {
			const inMask = mask ? mask[p] === 1 : p < (world.planetCount || size);
			if (inMask && world.planetKind[p] === OrbitWorld.KIND_NORMAL) normal.push(p);
		}
		const seed = world.seed >>> 0;
		if (starsOn) {
			pick(seed, normal, STAR_SALT, Math.round(normal.length * STAR_SHARE), star);
		}
		const planets = starsOn ? normal.filter(p => !star[p]) : normal;
		if (emptyOn) {
			pick(seed, planets, EMPTY_SALT, Math.round(planets.length * EMPTY_SHARE), empty);
		}
		if (gasOn) {
			pickGas(seed, world, planets, Math.round(planets.length * GAS_SHARE), gas);
		}
		for (let p = 0; p < size; p++) {
			if (star[p] || empty[p]) nonTrade[p] = 1;
		}
		return { star, empty, gas, nonTrade };
	}

	const ExplorerRoster = {
		VERSION, BODY_COUNT, STAR_SHARE, EMPTY_SHARE, GAS_SHARE, STAR_GRAVITY,
		STAR_SALT, EMPTY_SALT, GAS_SALT, GAS_RADIUS_MIN, GAS_RADIUS_SPAN,
		EVERY_GAS_RADIUS_MIN, EVERY_GAS_RADIUS_SPAN,
		GAS_AMOUNT_SALT, gasAmount, derive
	};
	if (typeof module !== 'undefined' && module.exports) module.exports = ExplorerRoster;
	else root.ExplorerRoster = ExplorerRoster;
})(typeof globalThis !== 'undefined' ? globalThis : this);
