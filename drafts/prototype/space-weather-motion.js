/* Approved visual comparison; planet sources here are examples, not game rules. */
(function (root) {
	'use strict';

	const Weather = typeof module !== 'undefined' && module.exports
		? require('../../orbit_weather.js') : root.OrbitWeather;

	function delta(d, size, periodic) {
		return periodic ? d - size * Math.round(d / size) : d;
	}

	function blob(x, y, cx, cy, radius, world) {
		const dx = delta(x - cx, world.width, world.periodic);
		const dy = delta(y - cy, world.height, world.periodic);
		const d = Math.sqrt(dx * dx + dy * dy) / radius;
		return d < 1 ? (1 - d) * (1 - d) : 0;
	}


	function createShape(world, effect) {
		return { world: world, effect: effect, field: Weather.createField(world, effect) };
	}

	function prepareShape(scene, t, mode) {
		Weather.prepareField(scene.field, t, mode);
		return scene;
	}

	function shapeAt(scene, x, y, t) {
		const world = scene.world;
		const natural = Weather.sampleField(scene.field, x, y);
		const size = Math.min(world.width, world.height);
		const source = scene.effect === Weather.WEAR
			? blob(x, y, world.planetX[1] + t * size / 1800,
				world.planetY[1] + t * size / 3000, size * 0.12, world) * 0.7
			: blob(x, y, world.planetX[0], world.planetY[0], size * 0.16, world) * 0.8;
		return Math.min(1, natural + source);
	}

	const { DRIFT, EVOLVE, COMBINED } = Weather;
	const api = { DRIFT, EVOLVE, COMBINED, createShape, prepareShape, shapeAt };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.WeatherMotion = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
