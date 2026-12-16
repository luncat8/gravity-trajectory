/*
 * Compact endless-run saves (0.8.25 §5): topology, root seed, the absolute
 * ship state, the active chunk center and the mutable per-planet deltas.
 * Immutable chunk content is never serialized; a reload regenerates it from
 * the seed and reapplies the deltas. Classic script / node module.
 */
(function (root) {
	'use strict';

	const EndlessWorld = typeof module !== 'undefined' && module.exports
		? require('./endless_world.js') : root.EndlessWorld;
	const LZ = typeof module !== 'undefined' && module.exports
		? require('./vendor/lz-string.min.js') : root.LZString;

	const FORMAT = 2;
	const PREFIX = 'gravity-endless:';
	const PLANET_ID = /^\d+:-?\d+,-?\d+:\d+,\d+:\d+$/;
	const SHIP_NUMBERS = ['x', 'y', 'vx', 'vy', 'speed', 'flightTime', 'flightLength', 'liveSteps', 'condition'];
	const RECORD_KEYS = ['v', 'kind', 'name', 'endless', 'ff', 'seed', 'rule', 'rate',
		'universe', 'center', 'ship', 'home', 'landed', 'fuel', 'knobs', 'deltas', 'clock'];
	const SHIP_KEYS = SHIP_NUMBERS.concat(['status', 'flying']);
	const CLOCK_KEYS = ['steps', 'tradeT'];
	const KNOB_KEYS = ['far', 'fad', 'fgw', 'faa', 'fim', 'ftc', 'fwear', 'fcap', 'fengine', 'fdrag', 'gs', 'bot'];
	const KNOB_RANGES = {
		fengine: [2, 3], fdrag: [0, 4], gs: [0, 9],
		far: [0, 2], fad: [0, 2], fgw: [0, 6], fim: [0.2, 2], ftc: [0.2, 4]
	};

	function isPlanetId(value) {
		return value === null || (typeof value === 'string' && PLANET_ID.test(value));
	}

	function onlyKeys(value, allowed) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
		return Object.keys(value).every(key => allowed.includes(key) &&
			key !== '__proto__' && key !== 'constructor' && key !== 'prototype');
	}

	function validKnobs(knobs) {
		if (!onlyKeys(knobs, KNOB_KEYS)) return false;
		for (const key of Object.keys(knobs)) {
			const value = knobs[key];
			if (key === 'faa' || key === 'fwear' || key === 'fcap' || key === 'bot') {
				if (typeof value !== 'boolean') return false;
				continue;
			}
			const range = KNOB_RANGES[key];
			if (!range || !Number.isFinite(value) || value < range[0] || value > range[1]) return false;
			if ((key === 'fgw' || key === 'fengine') && !Number.isInteger(value)) return false;
		}
		return true;
	}

	function validShip(ship) {
		if (!onlyKeys(ship, SHIP_KEYS)) return false;
		for (let i = 0; i < SHIP_NUMBERS.length; i++) {
			if (!Number.isFinite(ship[SHIP_NUMBERS[i]])) return false;
		}
		return ship.condition >= 0 && ship.condition <= 1 &&
			Number.isInteger(ship.status) && ship.status >= 0 && ship.status <= 2 &&
			typeof ship.flying === 'boolean' && ship.flying === (ship.status === 1);
	}

	function valid(record) {
		if (!onlyKeys(record, RECORD_KEYS) || record.v !== FORMAT || record.kind !== 'endless-run' ||
			record.endless !== true || record.ff !== true ||
			typeof record.name !== 'string' || record.name.length > 120 ||
			!Number.isInteger(record.seed) || record.seed < 1 || record.seed > 0xffffffff ||
			typeof record.rule !== 'string' || !/^[a-z][a-z0-9-]{0,23}$/.test(record.rule) ||
			!Number.isFinite(record.rate) || record.rate < 0.125 || record.rate > 12 ||
			!Number.isInteger(record.universe) || record.universe < 0 || record.universe > 192 ||
			!Array.isArray(record.center) || record.center.length !== 2 ||
			!record.center.every(Number.isSafeInteger) ||
			!validShip(record.ship) ||
			record.center[0] !== Math.floor(record.ship.x / EndlessWorld.CHUNK_SIZE) ||
			record.center[1] !== Math.floor(record.ship.y / EndlessWorld.CHUNK_SIZE) ||
			!isPlanetId(record.home) || !isPlanetId(record.landed) ||
			!Number.isFinite(record.fuel) || record.fuel < 0 ||
			!validKnobs(record.knobs) ||
			!EndlessWorld.validDeltaRows(record.deltas) ||
			!onlyKeys(record.clock, CLOCK_KEYS) ||
			!Number.isSafeInteger(record.clock.steps) ||
			record.clock.steps < 0 || !Number.isFinite(record.clock.tradeT)) return false;
		/* a flying ship cannot also name a planet it is landed on */
		return record.ship.status !== 1 || record.landed === null;
	}

	function create(info) {
		if (!info || !info.ship || !info.clock || !info.knobs) return null;
		const center = [Math.floor(info.ship.x / EndlessWorld.CHUNK_SIZE),
			Math.floor(info.ship.y / EndlessWorld.CHUNK_SIZE)];
		const record = {
			v: FORMAT,
			kind: 'endless-run',
			name: 'endless · seed ' + info.seed + ' · chunk ' + center[0] + ',' + center[1],
			endless: true,
			ff: true,
			seed: info.seed,
			rule: info.rule,
			rate: info.rate,
			universe: info.universe,
			center: center,
			ship: Object.assign({}, info.ship),
			home: info.home === undefined ? null : info.home,
			landed: info.landed === undefined ? null : info.landed,
			fuel: info.fuel,
			knobs: Object.assign({}, info.knobs),
			deltas: info.deltas,
			clock: { steps: info.clock.steps, tradeT: info.clock.tradeT }
		};
		return valid(record) ? record : null;
	}

	function encode(record) {
		if (!valid(record)) return null;
		return LZ.compressToEncodedURIComponent(JSON.stringify(record));
	}

	function decode(text) {
		try {
			const body = String(text).startsWith(PREFIX) ? String(text).slice(PREFIX.length) : String(text);
			const json = LZ.decompressFromEncodedURIComponent(body);
			if (!json) return null;
			const record = JSON.parse(json);
			return valid(record) ? record : null;
		} catch (error) {
			return null;
		}
	}

	const EndlessSave = { FORMAT, PREFIX, valid, create, encode, decode };
	if (typeof module !== 'undefined' && module.exports) module.exports = EndlessSave;
	else root.EndlessSave = EndlessSave;
})(typeof globalThis !== 'undefined' ? globalThis : this);
