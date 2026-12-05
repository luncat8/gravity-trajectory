/*
 * Launch book: field tags, visit masks, record and prune of saved trajectories.
 * not here: the bot's book lookups → bot_career_plan.js
 *
 * Part of GravityGame (load order: PARTS in gravity_game.js).
 */
(typeof module !== 'undefined' && module.exports
	? attach => { module.exports = attach; }
	: attach => globalThis.GravityGame.part('game_book.js', attach)
)(function (GravityGame, inner) {
	'use strict';
	const { OrbitWorld, BOOK_LOG_MAX } = inner;

	/* launch book: saved career trajectories and the visit log each one keeps */
	const BOOK_MAX = 10;
	const maskWords = new Uint32Array(6);

	/* --- launch book --------------------------------------------------- */

	/*
	 * A launch book keeps career trajectories that were already traced, so a
	 * planner can re-fly one instead of searching for it again. Each entry
	 * stores the aim in engine units plus the visit log of its trace: pricing
	 * that log at the live market gives the harvest exactly, so a stored shot
	 * scores like a fresh trace without running one. The list is per career, so
	 * the player and every rival company remember their own finds. The log
	 * holds only at the OBS reach it was traced with (`entry.reach`): the
	 * flagship and its fleet ships share one book, so readers skip the rows of
	 * another reach instead of wiping them.
	 */

	/* the world a trace was made in: a different tag makes stored paths stale */
	function launchBookTag(fieldStatic, gravityScale, forceScale, strength, count, periodic, worldW, worldH, precalc, gridX, gridY) {
		let tag = fieldStatic ? 0x9e3779b9 : 0x85ebca6b;
		for (let i = 0; i < count; i++) {
			tag = Math.imul(tag ^ (Math.round(strength[i] * 100) + i * 31), 0x01000193) >>> 0;
		}
		tag = Math.imul(tag ^ Math.round(gravityScale * 100), 0x01000193) >>> 0;
		tag = Math.imul(tag ^ Math.round(forceScale * 100), 0x01000193) >>> 0;
		if (periodic) {
			tag = Math.imul(tag ^ 0x50455249, 0x01000193) >>> 0;
			tag = Math.imul(tag ^ Math.round(worldW || 0), 0x01000193) >>> 0;
			tag = Math.imul(tag ^ Math.round(worldH || 0), 0x01000193) >>> 0;
		} else if (worldW && worldH &&
			(worldW !== OrbitWorld.WORLD_W || worldH !== OrbitWorld.WORLD_H)) {
			tag = Math.imul(tag ^ Math.round(worldW), 0x01000193) >>> 0;
			tag = Math.imul(tag ^ Math.round(worldH), 0x01000193) >>> 0;
		}
		/* the classic precalc law (0.8.10): a saved trajectory flown on the
		 * grid is a different field from the same one flown direct */
		if (precalc) {
			tag = Math.imul(tag ^ 0x50475249, 0x01000193) >>> 0;
			tag = Math.imul(tag ^ (gridX || 0), 0x01000193) >>> 0;
			tag = Math.imul(tag ^ (gridY || 0), 0x01000193) >>> 0;
		}
		return tag;
	}

	function createLaunchBook() {
		return { entries: [], tag: 0, version: 0 };
	}

	function resetLaunchBook(book) {
		book.entries.length = 0;
		book.tag = 0;
		book.version += 1;
	}

	function bookReady(book, tag) {
		return book.tag === tag;
	}

	/* planets a trace entered as a bit mask: exact integer below 53, 192-bit hex above */
	function launchMask(planets, count) {
		let high = false;
		for (let i = 0; i < count; i++) {
			if (planets[i] >= 53) { high = true; break; }
		}
		if (!high) {
			let mask = 0;
			for (let i = 0; i < count; i++) {
				const bit = 2 ** planets[i];
				if (Math.floor(mask / bit) % 2 === 0) mask += bit;
			}
			return mask;
		}
		maskWords.fill(0);
		for (let i = 0; i < count; i++) {
			const p = planets[i];
			if (p >= 0 && p < 192) maskWords[p >>> 5] |= (1 << (p & 31)) >>> 0;
		}
		let out = '';
		for (let w = 0; w < 6; w++) out += (maskWords[w] >>> 0).toString(16).padStart(8, '0');
		return out;
	}

	function findLaunchEntry(book, origin, body, mask, reach) {
		for (let i = 0; i < book.entries.length; i++) {
			const entry = book.entries[i];
			if (entry.origin === origin && entry.body === body && entry.mask === mask &&
				entry.reach === reach) return i;
		}
		return -1;
	}

	/*
	 * The weakest score leaves first; rows from other planets go before the
	 * current one, so a company that moved on does not starve the pad it stands
	 * on. `origin` is the trace being saved.
	 */
	function pruneLaunchBook(book, origin) {
		while (book.entries.length > BOOK_MAX) {
			let worst = -1;
			let fallback = 0;
			for (let i = 0; i < book.entries.length; i++) {
				const entry = book.entries[i];
				if (entry.score < book.entries[fallback].score) fallback = i;
				if (entry.origin === origin) continue;
				if (worst < 0 || entry.score < book.entries[worst].score) worst = i;
			}
			book.entries.splice(worst < 0 ? fallback : worst, 1);
		}
	}

	/*
	 * Save one finished trace; `trace` carries origin, angleU, speedU, body,
	 * steps, time, length, score, the OBS reach and the visit log arrays. Same
	 * start planet, landing, visited set and reach: retain the higher-scoring
	 * trace, breaking ties by time.
	 */
	function recordLaunch(book, tag, trace) {
		if (book.tag !== tag) {
			resetLaunchBook(book);
			book.tag = tag;
		}
		const count = trace.logCount < BOOK_LOG_MAX ? trace.logCount : BOOK_LOG_MAX;
		const mask = launchMask(trace.logPlanet, count);
		const at = findLaunchEntry(book, trace.origin, trace.body, mask, trace.reach);
		if (at >= 0 && (book.entries[at].score > trace.score ||
			(book.entries[at].score === trace.score && book.entries[at].steps <= trace.steps))) return book.entries[at];
		const entry = at >= 0 ? book.entries[at] : null;
		const out = entry || { logPlanet: new Int32Array(BOOK_LOG_MAX), logStep: new Int32Array(BOOK_LOG_MAX),
			logDwell: new Int32Array(BOOK_LOG_MAX) };
		if (!out.logDwell) out.logDwell = new Int32Array(BOOK_LOG_MAX);
		out.origin = trace.origin;
		out.angleU = trace.angleU;
		out.speedU = trace.speedU;
		out.body = trace.body;
		out.steps = trace.steps;
		out.time = trace.time;
		out.length = trace.length;
		out.farthest = trace.farthest === undefined ? 0 : trace.farthest;
		out.mask = mask;
		out.reach = trace.reach;
		out.score = trace.score;
		/* the cash the flight itself collected: launch time is priced against it */
		out.money = trace.money === undefined ? trace.score : trace.money;
		out.logCount = count;
		const dwells = trace.logDwell;
		for (let i = 0; i < count; i++) {
			out.logPlanet[i] = trace.logPlanet[i];
			out.logStep[i] = trace.logStep[i];
			out.logDwell[i] = dwells === undefined ? 0 : dwells[i];
		}
		if (entry === null) {
			book.entries.push(out);
			pruneLaunchBook(book, trace.origin);
		}
		book.version += 1;
		return out;
	}

	Object.assign(GravityGame, {
		BOOK_MAX, createLaunchBook, resetLaunchBook, launchBookTag, bookReady, launchMask,
		recordLaunch, pruneLaunchBook
	});
	Object.assign(inner, {
		launchBookTag, createLaunchBook, resetLaunchBook, bookReady
	});
});
