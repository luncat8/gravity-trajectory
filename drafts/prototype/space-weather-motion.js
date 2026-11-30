/* Approved visual comparison. The wear row adds two rebel planets' debris —
 * the lightest and the heaviest planet away from the edges, both at the full
 * rebellion level — run by the career's own debris profile
 * (OrbitDebris.gameParams / setGamePlanet), so the light planet loses its
 * debris to the shared wind more easily than the heavy one. The jammer is an
 * example, not a game rule. */
(function (root) {
	'use strict';

	const isNode = typeof module !== 'undefined' && module.exports;
	const World = isNode ? require('../../orbit_world.js') : root.OrbitWorld;
	const Weather = isNode ? require('../../orbit_weather.js') : root.OrbitWeather;
	const Gravity = isNode ? require('../../planet_gravity.js') : root.PlanetGravity;
	const Debris = isNode ? require('../../orbit_debris.js') : root.OrbitDebris;
	const Shapes = isNode ? require('../../orbit_debris_shapes.js') : root.OrbitDebrisShapes;

	/* rebels sit this share of the map away from a bounded edge, and the
	 * heavy one at least APART · size from the light one, so their debris
	 * reads apart */
	const EDGE = 0.15;
	const APART = 0.35;

	function delta(d, size, periodic) {
		return periodic ? d - size * Math.round(d / size) : d;
	}

	function blob(x, y, cx, cy, radius, world) {
		const dx = delta(x - cx, world.width, world.periodic);
		const dy = delta(y - cy, world.height, world.periodic);
		const d = Math.sqrt(dx * dx + dy * dy) / radius;
		return d < 1 ? (1 - d) * (1 - d) : 0;
	}

	function inner(world, p) {
		if (world.periodic) return true;
		const x = world.planetX[p] / world.width, y = world.planetY[p] / world.height;
		return x >= EDGE && x <= 1 - EDGE && y >= EDGE && y <= 1 - EDGE;
	}

	/* Every planet is a halo (it holds and clears passing debris); the two
	 * rebels produce. The field is stateful: advanceRebels steps it on whole
	 * seconds and rebuilds it for an earlier time. */
	function createRebels(world) {
		const n = world.planetCount;
		const map = Debris.createGameMap(n, world.width, world.height, world.periodic);
		const g = new Float64Array(n);
		const size = Math.min(world.width, world.height);
		let light = -1, heavy = -1;
		for (let p = 0; p < n; p++) {
			g[p] = Gravity.gravity(world.seed, p);
			Debris.setGamePlanet(map, p, world.planetX[p], world.planetY[p], g[p], p % 2 ? 1 : -1);
			if (inner(world, p) && (light < 0 || g[p] < g[light])) light = p;
		}
		for (let p = 0; p < n; p++) {
			const dx = delta(world.planetX[p] - world.planetX[light], world.width, world.periodic);
			const dy = delta(world.planetY[p] - world.planetY[light], world.height, world.periodic);
			if (!inner(world, p) || Math.hypot(dx, dy) < APART * size) continue;
			if (heavy < 0 || g[p] > g[heavy]) heavy = p;
		}
		const scene = Debris.create(Debris.gameParams(world.seed), map);
		for (const p of [light, heavy]) {
			scene.level[p] = 1;
			scene.source[p] = 1;
		}
		return {
			world: world, scene: scene, light: light, heavy: heavy, g: g,
			engine: Shapes.create(scene, Math.ceil(world.width / Debris.GAME_GRID_CELL),
				Math.ceil(world.height / Debris.GAME_GRID_CELL)),
			gridT: -1
		};
	}

	function advanceRebels(rebels, t) {
		const second = Math.floor(t);
		if (second < rebels.engine.t) {
			const fresh = createRebels(rebels.world);
			rebels.scene = fresh.scene;
			rebels.engine = fresh.engine;
			rebels.gridT = -1;
		}
		Shapes.run(rebels.engine, second - rebels.engine.t);
		if (rebels.gridT !== rebels.engine.t) {
			Shapes.splat(rebels.engine);
			rebels.gridT = rebels.engine.t;
		}
		return rebels;
	}

	function rebelsAt(rebels, x, y) {
		const e = rebels.engine;
		return Debris.gridAt(rebels.scene, e.grid, e.gw, e.gh, x, y);
	}

	/* wear shapes read the shared rebels (null for interference) */
	function createShape(world, effect, rebels) {
		return { world: world, effect: effect, rebels: rebels, field: Weather.createField(world, effect) };
	}

	function prepareShape(scene, t, mode) {
		Weather.prepareField(scene.field, t, mode);
		return scene;
	}

	function shapeAt(scene, x, y) {
		const world = scene.world;
		const natural = Weather.sampleField(scene.field, x, y);
		const size = Math.min(world.width, world.height);
		const source = scene.effect === Weather.WEAR
			? rebelsAt(scene.rebels, x, y)
			: blob(x, y, world.planetX[0], world.planetY[0], size * 0.16, world) * 0.8;
		return Math.min(1, natural + source);
	}

	const { DRIFT, EVOLVE, COMBINED } = Weather;
	const api = { DRIFT, EVOLVE, COMBINED, createRebels, advanceRebels, rebelsAt,
		createShape, prepareShape, shapeAt };
	if (isNode) module.exports = api;
	else root.WeatherMotion = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
