/* Deterministic Explorer roster traits; does not alter the generated world. */
(function (root) {
	'use strict';

	const OrbitWorld = typeof module !== 'undefined' && module.exports
		? require('./orbit_world.js') : root.OrbitWorld;
	const BODY_COUNT = 32;
	const STAR_SALT = 0x455301;
	const EMPTY_SALT = 0x455302;
	const GAS_SALT = 0x455303;

	function pick(seed, candidates, salt, count, flags) {
		const ranked = candidates.slice();
		ranked.sort((a, b) => OrbitWorld.hashBits(seed, a, salt) -
			OrbitWorld.hashBits(seed, b, salt) || a - b);
		for (let i = 0; i < count; i++) flags[ranked[i]] = 1;
	}

	/* mask indexes the world's stable body IDs; special worlds remain settled. */
	function derive(world, mask) {
		const size = world.planetKind.length;
		const star = new Uint8Array(size);
		const empty = new Uint8Array(size);
		const gas = new Uint8Array(size);
		const normal = [];
		for (let p = 0; p < size; p++) {
			if (mask[p] === 1 && world.planetKind[p] === OrbitWorld.KIND_NORMAL) normal.push(p);
		}
		const seed = world.seed >>> 0;
		pick(seed, normal, STAR_SALT, Math.round(normal.length * 0.1), star);
		const planets = normal.filter(p => !star[p]);
		pick(seed, planets, EMPTY_SALT, Math.round(planets.length * 0.5), empty);
		pick(seed, planets, GAS_SALT, Math.round(planets.length * 0.1), gas);
		return { star, empty, gas };
	}

	const ExplorerRoster = { BODY_COUNT, derive };
	if (typeof module !== 'undefined' && module.exports) module.exports = ExplorerRoster;
	else root.ExplorerRoster = ExplorerRoster;
})(typeof globalThis !== 'undefined' ? globalThis : this);
