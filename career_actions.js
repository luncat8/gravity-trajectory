/* Career opening + timed inputs + every company's observed events. */
'use strict';

(function (global) {
	const PREFIX = 'GRAVITY_ACTIONS:';
	/* FORMAT 5 observes every company (and the world row: auction listings),
	 * so a replay verifies the whole table and names the first divergence;
	 * `watch` is only the row the replay ends on. Auction inputs are the human
	 * acts alone, stamped with the auction tick (`at`) while the opening holds
	 * the career clock at 0. FORMAT 4 added the cast override (`chars`) and the
	 * opening assigned cast (`cast`) but observed only `watch`; FORMAT 3 owns
	 * no cast, so its seats draw the seeded personas on load (documented compat
	 * break). Both still open and verify the one row they observed. */
	const FORMAT = 5;
	const DECODE_FORMATS = [FORMAT, 4, 3];

	/* every row is observed, not only `watch` */
	function observesAll(data) {
		return data.v >= FORMAT;
	}

	function encode(payload) {
		return PREFIX + JSON.stringify(payload);
	}

	function decode(text) {
		if (typeof text !== 'string') return null;
		const trimmed = text.trim();
		if (!trimmed.startsWith(PREFIX)) return null;
		try {
			const data = JSON.parse(trimmed.slice(PREFIX.length));
			if (!data || typeof data !== 'object' || !DECODE_FORMATS.includes(data.v) ||
				!Array.isArray(data.actions)) return null;
			return data;
		} catch (e) {
			return null;
		}
	}

	global.CareerActions = {
		PREFIX: PREFIX,
		FORMAT: FORMAT,
		DECODE_FORMATS: DECODE_FORMATS,
		observesAll: observesAll,
		encode: encode,
		decode: decode
	};
})(typeof window !== 'undefined' ? window : globalThis);
