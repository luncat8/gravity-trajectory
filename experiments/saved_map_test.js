/*
 * Saved maps (0.7.8): the registry, the seat plan it replaces, and the exact
 * run state.
 *
 * 1. `saved_maps.js` is well-formed and its records are unique.
 * 2. A record seats a career headlessly, and its plan still passes the
 *    fairness rule. (That it is still the plan the search returns is
 *    `make_saved_maps.js --check`, slow tier.)
 * 3. `fileText` writes a file that loads back to the same records in a fresh
 *    JS context — the save action's only format — and the committed registry
 *    is exactly that text.
 * 4. A page booted on `?map=` is the page its seed link boots, minus the
 *    search: seated from the record, and the same run step for step, at the
 *    record's orbit rate or the one the address asks for.
 * 5. An exact state captured at rest and restored into a second page continues
 *    identically: both pages are driven with the same frames and their captured
 *    states must still be equal.
 *
 * Run: node experiments/saved_map_test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const OrbitWorld = require(path.join(root, 'orbit_world.js'));
const Sim = require(path.join(root, 'orbit_sim.js'));
const GravitySim = require(path.join(root, 'gravity_sim.js'));
const GravityGame = require(path.join(root, 'gravity_game.js'));
const GravityMaps = require(path.join(root, 'saved_map.js'));
const MAPS = require(path.join(root, 'saved_maps.js'));
const { loadPage } = require('./dom_stub.js');

const PLANETS = OrbitWorld.PLANETS;

/* --- 1. the registry ---------------------------------------------------- */

assert.ok(Array.isArray(MAPS), 'saved_maps.js exports a list');
assert.ok(MAPS.length > 0, 'saved_maps.js has at least one map');
const seen = new Set();
for (const record of MAPS) {
	assert.strictEqual(record.v, 1, 'record format version');
	assert.ok(record.kind === 'start' || record.kind === 'run', 'record kind');
	assert.ok(Number.isInteger(record.seed) && record.seed >= 1, record.name + ': seed');
	assert.ok(Number.isInteger(record.universe) && record.universe >= 4 &&
		record.universe <= PLANETS, record.name + ': universe');
	assert.ok(Array.isArray(record.seats) && record.seats.length >= 2,
		record.name + ': seats');
	for (const seat of record.seats) {
		assert.ok(Number.isInteger(seat) && seat >= 0 && seat < record.universe,
			record.name + ': seat ' + seat + ' inside the universe');
	}
	assert.ok(record.seats.length <= record.universe, record.name + ': seats fit');
	const key = record.kind + ':' + record.seed + ':' + record.universe + ':' +
		record.seats.join(',');
	assert.ok(!seen.has(key), 'duplicate record ' + key);
	seen.add(key);
	assert.ok(GravityGame.RULES[record.rule], record.name + ': rule');
	assert.ok(record.bot in GravityGame.BOTS, record.name + ': bot level');
	assert.ok(record.player in GravityGame.PLAYER_TYPES, record.name + ': player type');
	assert.ok(record.gs > 0 && record.fs > 0 && record.ws > 0, record.name + ': scales');
}
console.log('registry: ' + MAPS.length + ' maps');

/* --- 2. a record seats a career, and its plan is fair -------------------- */

function maskedTrade(seed, universe) {
	const mask = new Uint8Array(PLANETS);
	mask.fill(1, 0, universe);
	const trade = new Sim(seed);
	const market = GravityGame.createMarket();
	GravityGame.deriveEmptyWorlds(market, mask, universe, trade.world);
	trade.setPlanetMask(mask);
	trade.setEmptyMask(market.empty, market.heavy);
	trade.step(420);
	trade.setPlanetLimit(universe);
	return { trade: trade, mask: mask, market: market };
}

function planCheck(world, trade, mask, universe, homes) {
	const forced = new Uint8Array(PLANETS);
	for (let i = 0; i < homes.length; i++) forced[homes[i]] = 1;
	return GravityGame.openingGroupStats(world, trade, mask, universe, forced, homes);
}

for (const record of MAPS) {
	if (record.kind !== 'start') continue;
	const world = maskedTrade(record.seed, record.universe);
	const galaxy = GravityGame.createGalaxy();
	GravityGame.resetGalaxy(galaxy, record.seed);
	const market = GravityGame.createMarket();
	GravityGame.resetMarket(market);
	GravityGame.applyMarketUniverse(market, world.mask, record.universe);
	GravityGame.applyMarketSpecials(market, world.trade.world);
	const sourceSim = new GravitySim(OrbitWorld.WORLD_W, OrbitWorld.WORLD_H);
	GravityMaps.arm(record);
	const seats = GravityMaps.applySeats(galaxy, world.trade.world, world.trade,
		world.mask, record.universe, record.seats.length, sourceSim);
	assert.ok(seats, record.name + ': the record was accepted');
	assert.deepStrictEqual(seats, record.seats, record.name + ': saved seats are used');
	assert.deepStrictEqual(galaxy.mapSeats, record.seats, record.name + ': galaxy seats');
	const stats = planCheck(world.trade.world, world.trade, world.mask, record.universe,
		galaxy.mapSeats);
	assert.strictEqual(stats.missing, 0, record.name + ': every company has a site');
	assert.ok(stats.distinct, record.name + ': distinct sites');
	assert.ok(stats.exitOk, record.name + ': every site can launch again');
	const ratio = stats.minPay / stats.maxPay;
	assert.ok(ratio >= 0.55, record.name + ': weakest/best ' + ratio.toFixed(2));
}
console.log('seat plans: ' + MAPS.filter(r => r.kind === 'start').length +
	' records seat a career, each fair');

/* --- 3. the file round-trips -------------------------------------------- */

const text = GravityMaps.fileText(MAPS);
const sandbox = vm.createContext({});
vm.runInContext(text, sandbox, { filename: 'saved_maps.js' });
assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.SAVED_MAPS)),
	JSON.parse(JSON.stringify(MAPS)), 'fileText reloads to the same records');
assert.strictEqual(fs.readFileSync(path.join(root, 'saved_maps.js'), 'utf8'), text,
	'saved_maps.js is the text a save writes: regenerate it, never edit it by hand');
console.log('file text: ' + Buffer.byteLength(text) + ' bytes');

/* --- 4. a page booted on a saved map ------------------------------------ */

/* The fixture needs a landed snapshot, not a particular itinerary. Advance
 * real page steps without painting until all three companies stop together. */
function stepPage(env) {
	return vm.runInContext(`() => {
		playAcc = 0;
		stepGame(performance.now(), 1.25 * DT / playScale());
		return game.clockSteps;
	}`, env.context);
}

function stepToRest(env) {
	const advance = stepPage(env);
	const { game, bot } = env.context.GravityScene;
	for (let i = 0; i < 5 * GravityGame.CAP_STEPS; i++) {
		const step = advance();
		if (game.career.flights === 0 || env.context.careerAtRest() !== '') continue;
		if (!bot.rivals.slice(0, bot.count).some(rival => rival.turret)) return step;
	}
	return -1;
}

const start = MAPS[0];
const bootStart = Date.now();
const page = loadPage({ search: '?map=0', random: () => 0.5 });
const bootMs = Date.now() - bootStart;
const scene = page.context.GravityScene;
/* the page runs in a vm realm, so compare plain JSON, not prototypes */
const plain = value => JSON.parse(JSON.stringify(value));
assert.deepStrictEqual(plain(scene.game.galaxy.mapSeats), start.seats,
	'?map=0 seats the run from the record');
assert.strictEqual(plain(scene.game.galaxy.openingTargetPay), start.targetPay,
	'?map=0 keeps the record pay target');
for (let i = 0; i < start.seats.length; i++) {
	const career = scene.game.galaxy.actors[i];
	assert.strictEqual(career.hq, start.seats[i], 'company ' + i + ' on its saved seat');
	assert.strictEqual(scene.sim.strength[career.hq], 1, 'company ' + i + ' HQ well g 1');
}

/* the seats come from the record, not from a search that agrees with it: a
 * record with its seat order reversed seats the run reversed. On a page that
 * has not planned this world yet, because the planner keeps its first answer. */
const reversed = Object.assign({}, start, { seats: start.seats.slice().reverse() });
const lab = loadPage({ search: '?mode=lab&seed=' + start.seed });
assert.ok(lab.context.startMapRecord(reversed), 'a record starts a career from the lab');
assert.deepStrictEqual(plain(lab.context.GravityScene.game.galaxy.mapSeats), reversed.seats,
	'the run is seated from the record, not searched');

/* the picker (0.7.35): `load map` boots the record the player picked instead of
 * a random one, and `random` is still the empty value it starts on */
const picker = loadPage({ search: '?mode=lab&seed=1', random: () => 0.5 });
const pickerEl = picker.elements.get('mapPick');
assert.ok(pickerEl, 'index.html carries the saved-map picker');
assert.strictEqual(pickerEl.value, '', 'the picker starts at random');
assert.strictEqual(picker.context.mapPickedRecord('start'), null, 'random picks nothing');
pickerEl.value = String(MAPS.length - 1);
assert.strictEqual(picker.context.mapPickedRecord('start').name, MAPS[MAPS.length - 1].name,
	'a picked record is the one the button loads');
assert.ok(picker.context.loadSavedMap('start'), 'the picked map starts a career');
assert.deepStrictEqual(plain(picker.context.GravityScene.game.galaxy.mapSeats),
	MAPS[MAPS.length - 1].seats, 'the picked map seats the run');
assert.ok(picker.elements.get('mapNote').textContent.includes(MAPS[MAPS.length - 1].name),
	'the notice names the picked map: ' + picker.elements.get('mapNote').textContent);
assert.strictEqual(pickerEl.value, String(MAPS.length - 1), 'the picker keeps the loaded record');

/* the seed link plans the same run: the captured state at boot, the same after
 * a bot has flown both through a flight, and the page's random stream the
 * helpers draw from */
const runState = env => JSON.stringify(
	env.context.GravityMaps.captureState(env.context.mapRunInfo()));
const mapRun = loadPage({ search: '?map=0&you=bot' });
const seedStart = Date.now();
const seedRun = loadPage({
	search: '?rule=career&seed=' + start.seed + '&rate=' + start.rate + '&you=bot'
});
const seedMs = Date.now() - seedStart;
const bootState = runState(mapRun);
assert.strictEqual(bootState, runState(seedRun), '?map=0 boots the run its seed link plans');
const flown = stepToRest(seedRun);
assert.ok(flown > 0, 'the seed-link run flew a flight and came to rest');
const advanceMap = stepPage(mapRun);
for (let step = 1; step <= flown; step++) assert.strictEqual(advanceMap(), step);
assert.strictEqual(runState(mapRun), runState(seedRun),
	'both boots fly the same run for ' + flown + ' steps');
assert.strictEqual(mapRun.context.Math.random(), seedRun.context.Math.random(),
	'both boots leave the page the same random stream');

/* the address still sets the orbit rate, as on a seed link: `&rate=0.5` is the
 * clock a seed link without `rate=` runs, and the form most page tests boot.
 * At boot the rate is the only thing in the run state that it changes. */
const slow = loadPage({ search: '?map=0&rate=0.5&you=bot' });
assert.strictEqual(slow.context.OrbitScene.trade.speed, 0.5, 'rate= sets the orbit rate of a map boot');
const slowState = JSON.parse(runState(slow));
assert.strictEqual(slowState.ships[0].fieldRate, 0.5, 'rate= reaches the ship');
slowState.ships[0].fieldRate = start.rate;
assert.strictEqual(JSON.stringify(slowState), bootState, 'rate= changes the rate and nothing else');
console.log('page boot: ?map=0 in ' + bootMs + ' ms · its seed link in ' + seedMs +
	' ms · same run after ' + flown + ' steps · rate= honoured');

/* the address after any boot says what the page is: `?map=` is a way in, not a
 * state, so it is gone by the time the page has started and every param it
 * leaves behind is one that boots the same run. `?map=0` sat on a page whose
 * universe and roster the record had changed and the address never said so. */
const runOf = page => {
	const scene = page.context.GravityScene;
	const seats = scene.game.galaxy.mapSeats;
	return [scene.game.seed, scene.game.rule, scene.game.bot, scene.game.player,
		scene.game.cheat, scene.planetCount(), scene.bot.count + 1,
		seats ? seats.join(',') : '-', scene.career.hq,
		page.context.OrbitScene.trade.speed].join('|');
};
function theAddressIsTheRun(search, label) {
	const page = loadPage({ search: search });
	const url = new URL(page.context.location.href);
	assert.strictEqual(url.searchParams.get('map'), null, label + ': the address keeps no map');
	assert.strictEqual(url.searchParams.get('universe'), String(page.context.GravityScene.planetCount()),
		label + ': the address names the universe the run has');
	assert.strictEqual(url.searchParams.get('players'), String(page.context.GravityScene.bot.count + 1),
		label + ': the address names the roster the run has');
	/* a reload runs the same world, seats and clock: no second search, so the
	 * same plan, and no `map=` to carry a local file into the next address */
	assert.strictEqual(runOf(loadPage({ search: url.search })), runOf(page),
		label + ': the address it wrote boots the same run');
	return page;
}
theAddressIsTheRun('?map=0', 'default map');
theAddressIsTheRun('?map=0&rate=0.5&you=bot', 'map at another clock');
/* a 26-world record and a 2-seat one: both are worlds no level default reaches */
theAddressIsTheRun('?map=' + MAPS.findIndex(r => r.kind === 'start' && r.universe === 26 &&
	r.seats.length === 3), '26-world map');
theAddressIsTheRun('?map=' + MAPS.findIndex(r => r.kind === 'start' &&
	r.seats.length === 2), '2-seat map');
console.log('address: map, universe and roster of the run, reloaded the same');

/* --- 5. exact run state ------------------------------------------------- */

const search = '?map=0&you=bot';
const pageA = loadPage({ search: search, random: () => 0.5 });
assert.ok(stepToRest(pageA) > 0, 'page A reached a rest point to save from');
const revealed = pageA.context.GravityScene.game.career.revealed;
revealed[0] = 1;
revealed[31] = 1;
const save = pageA.context.GravityMaps.runRecord(pageA.context.mapRunInfo());
assert.strictEqual(save.kind, 'run');
assert.strictEqual(save.state.careers[0].revealed.a, 'Uint8Array', 'run save keeps a typed discovery mask');
assert.strictEqual(save.state.careers[0].revealed.d[0], 1, 'run save keeps discovered bodies');
assert.strictEqual(save.state.careers[0].revealed.d[31], 1, 'run save keeps the full mask');
assert.ok(save.state.careers[0].flights > 0, 'the saved run has flown a flight');
assert.ok(save.state.careers[0].ledger.purse !== 6, 'the saved run has traded');
const savedPurse = pageA.context.GravityScene.game.career.ledger.purse;
const savedStep = pageA.context.GravityScene.game.clockSteps;

const pageB = loadPage({ search: search, random: () => 0.5 });
pageB.context.GravityMaps.arm(save);
assert.ok(pageB.context.applyRunRecord(save), 'the run state is restored');
assert.strictEqual(pageB.context.GravityScene.game.career.ledger.purse, savedPurse,
	'restored purse');
assert.strictEqual(pageB.context.GravityScene.game.clockSteps, savedStep, 'restored clock');
const sameAtRestore = JSON.stringify(pageB.context.GravityMaps.captureState(
	pageB.context.mapRunInfo())) === JSON.stringify(save.state);
assert.ok(sameAtRestore, 'the restored page is the saved state');

/* the page clock feeds the frame pace: page B has run fewer frames than A at
 * the save point, so move its clock to A's and re-anchor the frame timer (the
 * page's own `lastFrame`); otherwise B's first frame would be a 0.1 s catch-up */
const ahead = pageA.now() - pageB.now();
if (ahead > 0) pageB.advance(ahead);
vm.runInContext('lastFrame = performance.now();', pageB.context);

const runFrames = 240;
pageA.runFrames(runFrames, 16.0);
pageB.runFrames(runFrames, 16.0);
const a = JSON.stringify(pageA.context.GravityMaps.captureState(pageA.context.mapRunInfo()));
const b = JSON.stringify(pageB.context.GravityMaps.captureState(pageB.context.mapRunInfo()));
if (a !== b) {
	let at = 0;
	while (at < a.length && a[at] === b[at]) at += 1;
	assert.fail('restored run diverged after ' + runFrames + ' frames near: ' +
		a.slice(Math.max(0, at - 120), at + 120) + ' | ' +
		b.slice(Math.max(0, at - 120), at + 120));
}
console.log('exact state: saved at step ' + savedStep + ', restored, ' + runFrames +
	' frames identical · purse ' + savedPurse.toFixed(2));

/* --- 6. playable designed fields (0.7.35) ------------------------------- */
{
	const os = require('os');
	const { spawnSync } = require('child_process');
	const PlanetGravity = require(path.join(root, 'planet_gravity.js'));
	const MapGen = require(path.join(root, 'map_gen.js'));

	const customGrav = [-0.4, 0.35, 1.4, -0.2, 0.65, 1.85, 0.2, 0.55];
	const seededGrav = MapGen.originalDraw(2, 8);
	assert.notDeepStrictEqual(customGrav, seededGrav, 'designed field differs from seed 2 draw');
	const unseated = MapGen.fieldRecord({
		name: 'designed 8',
		seed: 2,
		mass: 10,
		gap: 220,
		rows: [{ g: 0.55, m: 1.3, count: 8 }],
		values: customGrav,
		note: 'playable field test'
	});

	/* `FIELDS=<file> make_saved_maps.js` proves seats on a fair field and refuses a trapped one */
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravity-fields-'));
	try {
		const tmpGood = path.join(tmpDir, 'good_fields.js');
		fs.writeFileSync(tmpGood, MapGen.fieldsText([unseated]));
		const genRes = spawnSync(process.execPath,
			[path.join(root, 'experiments', 'make_saved_maps.js')],
			{ env: Object.assign({}, process.env, { FIELDS: tmpGood, SEATS: '2' }), encoding: 'utf8' });
		assert.strictEqual(genRes.status, 0, 'FIELDS generator succeeds: ' + genRes.stderr);
		const checkRes = spawnSync(process.execPath,
			[path.join(root, 'experiments', 'make_saved_maps.js'), '--check'],
			{ env: Object.assign({}, process.env, { FIELDS: tmpGood }), encoding: 'utf8' });
		assert.strictEqual(checkRes.status, 0, 'FIELDS --check succeeds: ' + checkRes.stderr);
		const seatedList = require(tmpGood);
		assert.strictEqual(seatedList.length, 1);
		const seated = seatedList[0];
		assert.strictEqual(seated.kind, 'field');
		assert.ok(Array.isArray(seated.seats) && seated.seats.length === 2, 'field received 2 proven seats');
		assert.ok(seated.targetPay > 0, 'field received proven targetPay');

		const trapped = MapGen.fieldRecord({
			name: 'all heavy', seed: 2, mass: 10, gap: 220,
			rows: [{ g: 3.5, m: 0, count: 8 }],
			values: [3.5, 3.5, 3.5, 3.5, 3.5, 3.5, 3.5, 3.5]
		});
		const tmpBad = path.join(tmpDir, 'bad_fields.js');
		fs.writeFileSync(tmpBad, MapGen.fieldsText([trapped]));
		const badRes = spawnSync(process.execPath,
			[path.join(root, 'experiments', 'make_saved_maps.js')],
			{ env: Object.assign({}, process.env, { FIELDS: tmpBad, SEATS: '2' }), encoding: 'utf8' });
		assert.notStrictEqual(badRes.status, 0, 'trapped heavy field is refused by make_saved_maps');

		/* Seated field in MAP_FIELDS: picker lists `· field`, `load map` boots without searching,
		 * HQs/specials pin to 1, other planets hold the designed gravities, and `map=` stays in URL. */
		const fieldPage = loadPage({ search: '?mode=lab&seed=1' });
		vm.runInContext('MAP_FIELDS.push(' + JSON.stringify(seated) + '); refreshMapsUi();',
			fieldPage.context);
		const pick = fieldPage.elements.get('mapPick');
		const fieldOpt = fieldPage.context.mapPickOption(seated, 'field:0', 'f0');
		assert.strictEqual(fieldOpt.value, 'field:0');
		assert.match(fieldOpt.textContent, /designed 8 · field/);
		pick.value = 'field:0';
		assert.strictEqual(fieldPage.context.mapPickedRecord('start').name, 'designed 8');
		assert.ok(fieldPage.context.loadSavedMap('start'), 'load map boots picked field');
		const fScene = fieldPage.context.GravityScene;
		assert.deepStrictEqual(plain(fScene.game.galaxy.mapSeats), seated.seats,
			'seated field uses its saved seats');
		const pinned = new Set(seated.seats);
		pinned.add(fScene.career.capitalPlanet);
		pinned.add(fScene.career.arfPlanet);
		for (let p = 0; p < seated.universe; p++) {
			assert.strictEqual(fieldPage.context.GravityGame.planetGravity(seated.seed, p),
				PlanetGravity.snap(customGrav[p]),
				'GravityGame.planetGravity reads designed value at planet ' + p);
			const expected = pinned.has(p) ? 1 : PlanetGravity.snap(customGrav[p]);
			assert.strictEqual(fScene.sim.strength[p], expected,
				'live field strength at planet ' + p + ' matches designed field / HQ-special pin');
		}
		assert.strictEqual(new URL(fieldPage.context.location.href).searchParams.get('map'),
			'designed 8', 'location.search preserves map= while a designed field is armed');

		/* Unseated fair field plans its opening on the armed field; trapped field refuses cleanly. */
		assert.strictEqual(fieldPage.context.startMapRecord(trapped), false,
			'trapped unseated field refuses cleanly');
		assert.match(fieldPage.elements.get('mapNote').textContent, /no fair opening in this field/);
		assert.strictEqual(fieldPage.context.GravityScene.game.seed, seated.seed,
			'refused field leaves the active session untouched');

		const livePlanned = Object.assign({}, unseated, { bot: 'easy' });
		assert.ok(fieldPage.context.startMapRecord(livePlanned), 'unseated fair field plans its opening');
		assert.match(fieldPage.elements.get('mapNote').textContent, /saved map planned its opening/);

		/* Disarming: booting a normal `?seed=` run on the same page after a field run matches a fresh page. */
		const seedQuery = '?seed=2&rule=career&bot=normal&universe=8&players=2&rate=1&you=bot';
		vm.runInContext('location.search = ' + JSON.stringify(seedQuery) + ';', fieldPage.context);
		assert.ok(fieldPage.context.loadSearchParams(), '?seed= boots after a field run');
		assert.strictEqual(fieldPage.context.PlanetGravity.armed(), null,
			'PlanetGravity is disarmed on a seed boot');
		assert.strictEqual(new URL(fieldPage.context.location.href).searchParams.get('map'), null,
			'seed boot clears map= from location.search');
		const freshSeedPage = loadPage({ search: '?mode=lab&seed=1' });
		assert.ok(freshSeedPage.context.startMapRecord(MAPS[0]));
		assert.ok(freshSeedPage.context.startMapRecord(MAPS[1]));
		vm.runInContext('location.search = ' + JSON.stringify(seedQuery) + ';', freshSeedPage.context);
		assert.ok(freshSeedPage.context.loadSearchParams());
		assert.strictEqual(runState(fieldPage), runState(freshSeedPage),
			'seed run after a field run is byte-identical to a seed-only page');
		console.log('playable fields: seated, live-planned, trapped refusal, and seed disarm ok');
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}

console.log('SAVED MAPS OK');
