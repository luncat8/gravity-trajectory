/*
 * careerAdv auction start regression (`0.8.21` §3): every entry path that
 * starts a `careerAdv` run must start the planet rights auction, unless the
 * auction toggle is explicitly off. Covers the two reported "auction does not
 * start" families:
 *   - stale `game.auction` from a previous session (classic career, `au=0`)
 *     leaking into a later careerAdv start (hash links, `loadLink`)
 *   - plain-open restore of remembered gameplay (`applyGameplaySettings`):
 *     a careerAdv run reads `auctionAdv`/`fogAdv`, never the classic-career
 *     `auction`/`fog` toggle a stored gameplay object also carries
 * Also pins the mode radio, preset, saved-record, restart and replay paths,
 * and the classic-career mirror (its own toggle, capital starts only).
 *
 * Run: node experiments/career_adv_auction_start_test.js
 */
'use strict';

const assert = require('assert');
const { loadPage } = require('./dom_stub.js');

function expectAuction(ctx, name, want) {
	const state = ctx.eval('game.galaxy && game.galaxy.auction ? ' +
		'[game.galaxy.auction.active, game.galaxy.auction.opening] : [null, null]');
	const got = Boolean(state[0] && state[1]);
	assert.strictEqual(got, want, name + ': auction ' +
		(want ? 'expected active+opening' : 'expected off') +
		', got active=' + state[0] + ' opening=' + state[1] +
		' game.auction=' + ctx.eval('game.auction') + ' rule=' + ctx.eval('game.rule'));
}

/* 1. hash links (`loadLink`), including the stale-session regression */
{
	const page = loadPage({ hash: '#game=1&seed=42&rate=1&rule=careerAdv' });
	expectAuction(page.context, 'hash boot', true);

	const au0 = loadPage({ hash: '#game=1&seed=42&rate=1&rule=careerAdv&au=0' });
	expectAuction(au0.context, 'hash au=0', false);

	const staleClassic = loadPage({ search: '?mode=career&seed=11&rate=1' });
	assert.strictEqual(staleClassic.context.eval('game.auction'), false);
	staleClassic.setHash('#game=1&seed=42&rate=1&rule=careerAdv');
	expectAuction(staleClassic.context, 'hashchange after classic career', true);

	const staleAdv = loadPage({ search: '?mode=careerAdv&seed=11&au=0' });
	expectAuction(staleAdv.context, 'au=0 session', false);
	staleAdv.setHash('#game=1&seed=42&rate=1&rule=careerAdv');
	expectAuction(staleAdv.context, 'hashchange after au=0', true);

	const direct = loadPage({ search: '?mode=careerAdv&seed=11&au=0' });
	assert.strictEqual(direct.context.eval("loadLink('#game=1&seed=42&rate=1&rule=careerAdv')"), true);
	expectAuction(direct.context, 'direct loadLink', true);
}

/* 2. search-params boot */
{
	const page = loadPage({ search: '?mode=careerAdv&seed=42' });
	expectAuction(page.context, 'search boot', true);
}

/* 3. mode radio and preset */
{
	const radio = loadPage({ search: '?mode=lab&seed=7', storage: {} });
	radio.context.eval("setPlayMode('careerAdv')");
	expectAuction(radio.context, 'mode radio from lab', true);

	const afterAu0 = loadPage({ search: '?mode=careerAdv&seed=42&au=0', storage: {} });
	expectAuction(afterAu0.context, 'au=0 session', false);
	afterAu0.context.eval("setPlayMode('career'); setPlayMode('careerAdv')");
	expectAuction(afterAu0.context, 'mode radio after au=0 url', true);

	const preset = loadPage({ search: '?mode=lab&seed=7', storage: {} });
	preset.context.eval("applyPreset('careerAdv')");
	expectAuction(preset.context, 'careerAdv preset', true);
}

/* 4. plain-open restore of remembered gameplay: a stored object carries both
 * `auction` (classic) and `auctionAdv`; only the rule's own toggle decides */
{
	const page = loadPage({ storage: { 'gravity.lastMode': 'careerAdv', 'gravity.periodic': '1' } });
	expectAuction(page.context, 'stored restore', true);
	assert.strictEqual(page.context.eval('game.fog'), true, 'stored restore fog defaults on');
	assert.strictEqual(page.context.eval('activePresetId()'), 'careerAdv',
		'stored restore matches the careerAdv preset');

	const advWins = loadPage({ storage: {
		'gravity.lastMode': 'careerAdv', 'gravity.periodic': '1',
		'gravity.auctionAdv': '1', 'gravity.auction': '0',
		'gravity.fogAdv': '1', 'gravity.fog': '0' } });
	expectAuction(advWins.context, 'auctionAdv on overrides auction off', true);
	assert.strictEqual(advWins.context.eval('game.fog'), true, 'fogAdv on overrides fog off');

	const advOff = loadPage({ storage: {
		'gravity.lastMode': 'careerAdv', 'gravity.periodic': '1',
		'gravity.auctionAdv': '0', 'gravity.auction': '1',
		'gravity.fogAdv': '0', 'gravity.fog': '1' } });
	expectAuction(advOff.context, 'auctionAdv off overrides auction on', false);
	assert.strictEqual(advOff.context.eval('game.fog'), false, 'fogAdv off overrides fog on');

	const classicOn = loadPage({ storage: {
		'gravity.lastMode': 'career', 'gravity.startMode': 'capital', 'gravity.auction': '1' } });
	assert.strictEqual(classicOn.context.eval('game.auction'), true, 'classic restore keeps its toggle');
	expectAuction(classicOn.context, 'classic capital auction', true);

	const classicOff = loadPage({ storage: {
		'gravity.lastMode': 'career', 'gravity.startMode': 'capital' } });
	expectAuction(classicOff.context, 'classic default off', false);
}

/* 5. saved records */
{
	const field = loadPage({ search: '?mode=lab&seed=7' });
	const record = {
		v: 1, kind: 'field', name: 'adv field',
		seed: 42, universe: 32, seats: [], rule: 'careerAdv', bot: 'normal',
		player: 'user', cheat: null, startMode: 'auction', rate: 1,
		gs: 1, fs: 1, ws: 1, ps: 1, rs: 1, ys: 1, ht: false, fft: true,
		gravity: Array.from({ length: 32 }, () => 1)
	};
	assert.strictEqual(field.context.eval('startMapRecord')(record), true, 'field record loads');
	expectAuction(field.context, 'careerAdv field record (no seats)', true);

	const source = loadPage({ search: '?mode=careerAdv&seed=42' });
	const save = source.context.eval('saveRunState()');
	const fresh = loadPage({ search: '?mode=lab&seed=7' });
	assert.strictEqual(fresh.context.eval('startMapRecord')(save), true, 'run record loads');
	expectAuction(fresh.context, 'careerAdv run record', true);
}

/* 6. in-run restarts keep the auction */
{
	const restart = loadPage({ search: '?mode=careerAdv&seed=42' });
	restart.click('gameRestart');
	expectAuction(restart.context, 'gameRestart', true);

	const newSeed = loadPage({ search: '?mode=careerAdv&seed=42' });
	newSeed.click('gameNewSeed');
	expectAuction(newSeed.context, 'gameNewSeed', true);

	const botOff = loadPage({ search: '?mode=careerAdv&seed=42' });
	botOff.context.eval("setBot('off')");
	expectAuction(botOff.context, 'setBot(off)', true);

	const toggle = loadPage({ search: '?mode=careerAdv&seed=42', storage: {} });
	expectAuction(toggle.context, 'before toggle', true);
	toggle.toggle('expAuction');
	expectAuction(toggle.context, 'toggled off', false);
	toggle.toggle('expAuction');
	expectAuction(toggle.context, 'toggled on', true);
}

/* 7. replay entry paths */
{
	const movie = loadPage({ search: '?mode=careerAdv&seed=42' });
	movie.context.eval('copyCareerReplay()');
	const text = movie.clipboardText;
	assert.ok(text && text.includes('replay='), 'copyCareerReplay produced a link');
	const fresh = loadPage({ hash: text.slice(text.indexOf('#')) });
	expectAuction(fresh.context, 'CareerReplay movie via hash', true);

	const actions = loadPage({ search: '?mode=careerAdv&seed=42' });
	const payload = actions.context.eval('careerActionsPayload()');
	payload.gravity = Array.from(actions.context.eval('planetBaseStrength.slice(0, 32)'));
	delete payload.au;
	const replay = loadPage({ search: '?mode=lab&seed=7' });
	assert.strictEqual(replay.context.eval('startCareerActionsReplay')(payload), true);
	expectAuction(replay.context, 'CareerActions without au', true);

	const off = loadPage({ search: '?mode=careerAdv&seed=42&au=0' });
	const offPayload = off.context.eval('careerActionsPayload()');
	offPayload.gravity = Array.from(off.context.eval('planetBaseStrength.slice(0, 32)'));
	const offReplay = loadPage({ search: '?mode=lab&seed=7' });
	assert.strictEqual(offReplay.context.eval('startCareerActionsReplay')(offPayload), true);
	expectAuction(offReplay.context, 'CareerActions with au=false', false);
}

console.log('CAREER ADV AUCTION START TEST OK');
