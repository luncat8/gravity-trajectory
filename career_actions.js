/* Career opening + timed inputs + the selected player’s observed events. */
'use strict';

(function (global) {
	const PREFIX = 'GRAVITY_ACTIONS:';
	/* 0.8.2: FORMAT 4 carries the cast override (`chars`) and the opening
	 * assigned cast (`cast`). FORMAT 3 is the pre-persona shape: still
	 * decoded (legacy replays open), but it owns no cast, so its seats draw
	 * the seeded personas on load — the recording's rivals fly characters
	 * the original run never had (documented compat break). */
	const FORMAT = 4;
	const LEGACY_FORMAT = 3;
	const DECODE_FORMATS = [FORMAT, LEGACY_FORMAT];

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
		LEGACY_FORMAT: LEGACY_FORMAT,
		encode: encode,
		decode: decode
	};
})(typeof window !== 'undefined' ? window : globalThis);
