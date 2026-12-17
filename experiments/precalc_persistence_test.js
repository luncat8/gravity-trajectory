/* Grid-law data contracts and browser import integration (0.8.10).
 * Run: node experiments/precalc_persistence_test.js */
'use strict';

const assert = require('assert');
const vm = require('vm');
const Game = require('../gravity_game.js');
const Sim = require('../gravity_sim.js');
const Bot = require('../gravity_bot.js');
const Maps = require('../saved_map.js');
const Replay = require('../career_replay.js');
const { loadPage, mapSearch } = require('./dom_stub.js');
const plain = value => JSON.parse(JSON.stringify(value));
let checks = 0;
function check(name, fn) {
	fn();
	checks++;
	console.log('PASS ' + name);
}

check('links pin the classic grid law without changing ordinary encodings', () => {
	const original = { seed: 7, rate: 1, shots: [] };
	assert.strictEqual(Game.encodeLink(original), 'game=1&seed=7&rate=1');
	for (const rule of Object.keys(Game.RULES)) {
		const spec = { ...original, rule, periodic: false, precalc: true };
		const text = Game.encodeLink(spec);
		assert(text.includes('&pg=1'));
		const decoded = Game.decodeLink(text);
		assert(decoded && decoded.precalc && !decoded.periodic, rule);
		assert.strictEqual(Game.encodeLink(decoded), text, rule + ' round trip');
	}
	const gpu = Game.encodeLink({ ...original, precalc: true, gpu: true });
	assert(gpu.includes('&pg=1&gpu=1'));
	const gpuDecoded = Game.decodeLink(gpu);
	assert(gpuDecoded && gpuDecoded.precalc && gpuDecoded.gpu);
	assert.strictEqual(Game.encodeLink(gpuDecoded), gpu);
	assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&gpu=1'), null);
	assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&pg=1&gpu=2'), null);
	assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&fft=1&pg=1&gpu=1'), null);
	const direct = Game.decodeLink('game=1&seed=7&rate=1&pg=0');
	assert.strictEqual(direct.precalc, false);
	assert.strictEqual(Game.decodeLink(Game.encodeLink(original)).precalc, false);
	for (const pg of ['', '2', 'true', 'false', '-1']) {
		assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&pg=' + pg), null);
	}
	assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&fft=1&pg=1'), null);
	assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&rule=' + Game.RULE_MAXDIST_EMC + '&pg=1'), null);
	const torus = Game.encodeLink({ ...original, periodic: true, precalc: true });
	assert(!torus.includes('pg='), 'an inactive classic grid flag is not a second torus law');
});

check('bot replay links carry the probe law', () => {
	const bot = new Bot(1600, 1000);
	bot.setPrecalc(true);
	const link = Game.decodeLink(bot.rivalLink(7, 1, 0));
	assert(link && link.precalc);
	bot.setPrecalc(true, null, 'gpu');
	assert.strictEqual(bot.probe.precalcBuilder, 'gpu');
	assert.strictEqual(bot.exitProbe.precalcBuilder, 'gpu');
	assert.strictEqual(bot.player.sim.precalcBuilder, 'gpu');
	const gpuLink = Game.decodeLink(bot.rivalLink(7, 1, 0));
	assert(gpuLink.precalc && gpuLink.gpu);
	bot.setPrecalc(false);
	assert.strictEqual(Game.decodeLink(bot.rivalLink(7, 1, 0)).precalc, false);
});

const page = loadPage({ search: mapSearch(42) });
const baseInfo = page.context.mapRunInfo();
const directStart = Maps.startRecord(baseInfo);

/* Use real Node sims so these tests do not load/enable the unintegrated grid
 * in the page. The saved page supplies the career/market fixture only. */
function nodeInfo(precalc, builder = 'cpu') {
	const sims = [];
	for (const src of baseInfo.sims) {
		const sim = new Sim(src.worldW, src.worldH);
		sim.setPeriodic(src.periodic);
		sim.setPrecalc(precalc, sims[0], builder);
		sim.setPlanets(src.planetCapacity, src.planetX, src.planetY, src.planetR,
			src.orbitRX, src.orbitRY, src.tiltCos, src.tiltSin, src.sysScale2);
		sim.setPlanetMask(src.planetMask);
		sim.setScales(src.gravityScale, src.forceScale);
		sim.setField(src.bodyCount, src.bodyR, src.strength, src.fillField, src.fieldStatic);
		Sim.readyPrecalc(sim);
		sims.push(sim);
	}
	return { ...baseInfo, cargo: sims[0], sims, gpu: precalc && builder === 'gpu' };
}
const gridInfo = nodeInfo(true);
const gpuInfo = nodeInfo(true, 'gpu');
const gpuStart = Maps.startRecord(gpuInfo);
const gridStart = Maps.startRecord(gridInfo);

check('start and file records carry pg, never grid buffers', () => {
	assert.strictEqual(directStart.pg, undefined, 'existing direct records keep their shape');
	assert.strictEqual(gridStart.pg, true, 'capture derives the law from the live cargo sim');
	assert(gridStart.name.endsWith(' · pg'));
	const context = vm.createContext({});
	vm.runInContext(Maps.fileText([gridStart]), context);
	assert.deepStrictEqual(plain(context.SAVED_MAPS[0]), plain(gridStart));
	const encoded = JSON.stringify(gridStart);
	assert(!encoded.includes('precalcGrid') && !encoded.includes('Float32Array'));
	assert.strictEqual(Maps.startRecord({ ...gridInfo, fft: true }).pg, undefined);
	assert.strictEqual(gpuStart.gpu, true, 'builder request is part of a saved start identity');
	assert(gpuStart.name.endsWith(' · gpu grid'));
});

check('saved seats cannot cross numerical laws; mismatch does not consume the record', () => {
	const args = [Game.createGalaxy(), baseInfo.trade.world, baseInfo.trade,
		baseInfo.mask, baseInfo.universe, directStart.seats.length];
	Maps.arm(directStart);
	assert.strictEqual(Maps.applySeats(...args, gridInfo.cargo), null);
	assert.strictEqual(Maps.armed(), directStart);
	Maps.arm(gridStart);
	assert.strictEqual(Maps.applySeats(...args, baseInfo.cargo), null);
	assert.strictEqual(Maps.armed(), gridStart);
	assert.deepStrictEqual(plain(Maps.applySeats(...args, gridInfo.cargo)), plain(gridStart.seats));
	assert.strictEqual(Maps.armed(), null);
});

check('full saves reject mismatches before mutation and resume grid flight exactly', () => {
	const sim = gridInfo.cargo;
	sim.stepLimit = Game.CAP_STEPS;
	sim.launch(baseInfo.game.career.at, 0.7, 180);
	for (let i = 0; i < 5; i++) sim.stepOne();
	assert(sim.liveSteps > 0);
	const record = Maps.runRecord(gridInfo);
	assert.strictEqual(record.pg, true);
	assert.strictEqual(Maps.runRecord(gpuInfo).gpu, true);
	const direct = nodeInfo(false);
	const before = JSON.stringify(Maps.captureState(direct));
	assert.strictEqual(Maps.applyState(direct, record), false);
	assert.strictEqual(JSON.stringify(Maps.captureState(direct)), before);
	const target = nodeInfo(true);
	const beforeTarget = JSON.stringify(Maps.captureState(target));
	assert.strictEqual(Maps.applyState(target, { ...record, pg: false }), false);
	assert.strictEqual(Maps.applyState(target, { ...record, pg: '1' }), false);
	assert.strictEqual(JSON.stringify(Maps.captureState(target)), beforeTarget);
	target.sims[1].setPrecalc(false);
	assert.strictEqual(Maps.applyState(target, record), false, 'all actor sims must use the recorded law');
	target.sims[1].setPrecalc(true, target.cargo);
	Sim.readyPrecalc(target.sims[1]);
	assert.strictEqual(Maps.applyState(target, record), true);
	for (let i = 0; i < 120; i++) {
		sim.stepOne();
		target.cargo.stepOne();
		assert.deepStrictEqual(target.cargo.cargo, sim.cargo);
		assert.strictEqual(target.cargo.status, sim.status);
		assert.strictEqual(target.cargo.liveSteps, sim.liveSteps);
	}
});

const snapshot = plain(page.context.careerRecordingSnapshot());
check('recording codec preserves pg and refuses changes of law between frames', () => {
	const start = { ...snapshot, pg: true };
	const gpuStart = { ...snapshot, pg: true, gpu: true };
	assert(Replay.valid(Replay.create(gpuStart)));
	assert.strictEqual(Replay.decode(Replay.encode(Replay.create(gpuStart))).start.gpu, true);
	const switchedBuilder = Replay.create(gpuStart);
	switchedBuilder.frames.push({ t: 1, d: Replay.difference(gpuStart, { ...gpuStart, gpu: false }) });
	assert(!Replay.valid(switchedBuilder), 'builder identity cannot change mid-recording');
	const movie = Replay.create(start);
	assert(Replay.valid(movie));
	assert.strictEqual(Replay.decode(Replay.encode(movie)).start.pg, true);
	for (const pg of ['1', 1, null]) assert(!Replay.valid(Replay.create({ ...snapshot, pg })));
	assert(!Replay.valid(Replay.create({ ...start, fft: true })));
	for (const [before, after] of [[snapshot, start], [start, snapshot]]) {
		const switched = Replay.create(before);
		switched.frames.push({ t: 1, d: Replay.difference(before, after) });
		assert(!Replay.valid(switched));
		assert.strictEqual(Replay.decode(Replay.encode(switched)), null);
	}
	const unchanged = Replay.create(start);
	const next = plain(start);
	next.state.careers[0].ledger.purse += 1;
	unchanged.frames.push({ t: 1, d: Replay.difference(start, next) });
	assert(Replay.valid(unchanged), 'ordinary same-law state deltas remain valid');
});

check('compact opening data carries pg; browser imports adopt pg and isolate laws', () => {
	const opening = page.context.careerOpening({ ...snapshot, pg: true, gpu: true });
	assert.strictEqual(opening.pg, true);
	assert.strictEqual(opening.gpu, true);
	const actions = { v: page.context.CareerActions.FORMAT, ...opening,
		steps: 0, watch: 0, actions: [], events: [] };
	assert(page.context.validCareerActions(actions));
	/* direct page isolates saved maps and lite openings from grid records */
	assert.strictEqual(page.context.mapSameStart(directStart, gridStart), false);
	assert.strictEqual(page.context.recordMatchesTopology(gridStart), false);
	page.context.SAVED_MAPS.push(gridStart);
	assert(!page.context.liteRecords(gridStart.universe, gridStart.seats.length)
		.some(record => record.pg));
	/* malformed or conflicting law combinations are refused without mutation */
	const before = JSON.stringify(page.context.careerRecordingSnapshot());
	assert.strictEqual(page.context.loadLink('game=1&seed=7&rate=1&pg=2'), false);
	assert.strictEqual(page.context.loadLink('game=1&seed=7&rate=1&gpu=1'), false);
	assert.strictEqual(page.context.loadLink('game=1&seed=7&rate=1&fft=1&pg=1'), false);
	const directMovie = Replay.encode(Replay.create(snapshot));
	assert.strictEqual(page.context.loadLink('game=1&seed=7&rate=1&pg=1&replay=' + directMovie), false,
		'a recording payload cannot disagree with an explicit URL law');
	page.context.location.search = '?rule=career&seed=7&fft=1&pg=1';
	assert.strictEqual(page.context.loadSearchParams(), false);
	page.context.location.search = '?rule=careerAdv&seed=7&pg=1';
	assert.strictEqual(page.context.loadSearchParams(), false, 'careerAdv defaults to periodic FFT');
	assert.strictEqual(JSON.stringify(page.context.careerRecordingSnapshot()), before);
	/* valid grid-law imports succeed and restore precalcMode + live grid sims */
	const fresh = loadPage({ search: '?rule=career&seed=7&pg=1' });
	fresh.runFrames(2, 16);
	assert.strictEqual(vm.runInContext('precalcMode', fresh.context), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalc', fresh.context), true);
	assert.strictEqual(fresh.context.recordMatchesTopology(gridStart), true);
	assert.strictEqual(fresh.context.recordMatchesTopology(directStart), false);
	const actionsPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(actionsPage.context.startCareerActionsReplay(actions), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalc', actionsPage.context), true);
	const moviePage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(moviePage.context.startCareerReplay(Replay.create({ ...snapshot, pg: true })), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalc', moviePage.context), true);
	const mapPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(mapPage.context.startMapRecord(gridStart), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalc', mapPage.context), true);
	const linkPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(linkPage.context.loadLink('game=1&seed=7&rate=1&pg=1'), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalc', linkPage.context), true);
	const gpuPage = loadPage({ search: '?rule=career&seed=7&pg=1&gpu=1' });
	assert.strictEqual(vm.runInContext('gpuEngineMode', gpuPage.context), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', gpuPage.context), 'gpu');
	assert(gpuPage.context.document.getElementById('modeTag').textContent.includes('CPU'),
		'unsupported requested GPU mode is visible as a CPU fallback');
	const gpuLinkPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(gpuLinkPage.context.loadLink('game=1&seed=7&rate=1&pg=1&gpu=1'), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', gpuLinkPage.context), 'gpu');
	const gpuMapPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(gpuMapPage.context.startMapRecord(gpuStart), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', gpuMapPage.context), 'gpu');
	const gpuMoviePage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(gpuMoviePage.context.startCareerReplay(Replay.create({ ...snapshot, pg: true, gpu: true })), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', gpuMoviePage.context), 'gpu');
	const gpuActionsPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(gpuActionsPage.context.startCareerActionsReplay(actions), true);
});

check('periodic FFT links, records and replays carry the GPU builder identity', () => {
	/* codec: &fft=1&gpu=1 round-trips; gpu without either law stays refused */
	const fftGpu = Game.encodeLink({ seed: 7, rate: 1, shots: [], periodic: true, gpu: true });
	assert(fftGpu.includes('&fft=1&gpu=1'));
	const decoded = Game.decodeLink(fftGpu);
	assert(decoded && decoded.periodic && decoded.gpu && !decoded.precalc);
	assert.strictEqual(Game.encodeLink(decoded), fftGpu);
	assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&gpu=1'), null);
	assert.strictEqual(Game.decodeLink('game=1&seed=7&rate=1&fft=1&pg=1&gpu=1'), null);
	/* a periodic bot link carries the same identity */
	const fbot = new Bot(1600, 1000);
	fbot.setPeriodic(true);
	fbot.setPrecalc(false, null, 'gpu');
	const botFft = Game.decodeLink(fbot.rivalLink(7, 1, 0));
	assert(botFft && botFft.periodic && botFft.gpu && !botFft.precalc);
	/* hash link: periodic builder adopted, CPU fallback note visible */
	const fftLinkPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(fftLinkPage.context.loadLink(fftGpu), true);
	assert.strictEqual(vm.runInContext('periodicMode', fftLinkPage.context), true);
	assert.strictEqual(vm.runInContext('gpuEngineMode', fftLinkPage.context), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', fftLinkPage.context), 'gpu');
	assert(fftLinkPage.context.document.getElementById('modeTag').textContent.includes('CPU'),
		'unsupported requested GPU FFT mode is visible as a CPU fallback');
	/* search link: same identity through ?fft=1&gpu=1 */
	const fftSearchPage = loadPage({ search: '?rule=career&seed=7&fft=1&gpu=1' });
	assert.strictEqual(vm.runInContext('periodicMode', fftSearchPage.context), true);
	assert.strictEqual(vm.runInContext('gpuEngineMode', fftSearchPage.context), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', fftSearchPage.context), 'gpu');
	/* refused: gpu with neither law, and gpu on a max-distance trial */
	const refusePage = loadPage({ search: '?mode=lab&seed=5' });
	refusePage.context.location.search = '?rule=career&seed=7&gpu=1';
	assert.strictEqual(refusePage.context.loadSearchParams(), false,
		'gpu without precalc or periodic FFT is refused');
	refusePage.context.location.search = '?rule=' + Game.RULE_MAXDIST_EMC + '&seed=7&gpu=1';
	assert.strictEqual(refusePage.context.loadSearchParams(), false,
		'gpu in max-distance trials is refused');
	/* career replay: fft+gpu valid and restored; fft+pg still refused */
	const fftStart = { ...snapshot, fft: true, gpu: true };
	assert(Replay.valid(Replay.create(fftStart)));
	assert(!Replay.valid(Replay.create({ ...snapshot, fft: true, pg: true, gpu: true })));
	const fftMoviePage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(fftMoviePage.context.startCareerReplay(Replay.create(fftStart)), true);
	assert.strictEqual(vm.runInContext('periodicMode', fftMoviePage.context), true);
	assert.strictEqual(vm.runInContext('gpuEngineMode', fftMoviePage.context), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', fftMoviePage.context), 'gpu');
	/* saved map: a periodic record with builder identity restores it, and the
	 * picker only matches it against the same request */
	const fftStartMap = { ...gpuStart, fft: true, pg: false, gpu: true };
	const fftMapPage = loadPage({ search: '?mode=lab&seed=5' });
	assert.strictEqual(fftMapPage.context.startMapRecord(fftStartMap), true);
	assert.strictEqual(vm.runInContext('periodicMode', fftMapPage.context), true);
	assert.strictEqual(vm.runInContext('gpuEngineMode', fftMapPage.context), true);
	assert.strictEqual(vm.runInContext('cargoSim.precalcBuilder', fftMapPage.context), 'gpu');
	assert.strictEqual(fftMapPage.context.recordMatchesTopology(fftStartMap), true);
	const plainFftPage = loadPage({ search: '?rule=career&seed=7&fft=1' });
	assert.strictEqual(vm.runInContext('gpuEngineMode', plainFftPage.context), false);
	assert.strictEqual(plainFftPage.context.recordMatchesTopology(fftStartMap), false,
		'a builder identity does not match a CPU-only periodic session');
	/* capture: a periodic session with the engine on records the identity */
	const fftCapture = Maps.startRecord({ ...baseInfo, fft: true, gpu: true });
	assert.strictEqual(fftCapture.fft, true);
	assert.strictEqual(fftCapture.gpu, true);
	assert(fftCapture.name.endsWith(' · gpu grid'));
});

console.log('PRECALC PERSISTENCE OK (' + checks + ' checks)');
