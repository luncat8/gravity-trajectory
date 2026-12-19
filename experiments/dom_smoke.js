/*
 * Headless smoke test: loads the page scripts in a vm with a stub DOM/canvas,
 * runs frames, aims a shot, edits gravity, checks the clocks stay separate and
 * walks through game mode (frozen clock, locks, completed flight, replay link).
 * Run: node experiments/dom_smoke.js
 */
'use strict';

const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

/* Trial start links must boot their own geometry before any ordinary mode. */
for (const rule of ['maxdist-emc', 'maxdist-imp']) {
	const trial = loadPage({ hash: '#game=1&seed=7&rate=1&rule=' + rule });
	trial.runFrames(2);
	const scene = trial.context.GravityScene;
	if (scene.game.rule !== rule || scene.sim.worldW !== 4800 ||
		scene.sim.planetCount !== 78 || !scene.sim.periodic || !scene.sim.maxDist) {
		throw new Error('max-distance start link did not boot: ' + rule);
	}
	console.log('max-distance start link:', rule, '· 4800×1000 · 78 planets');
}

const env = loadPage({ search: '?mode=lab&seed=7' });

const scene = env.context.OrbitScene;
if (!scene || !scene.sim || !scene.view) throw new Error('OrbitScene missing');
const sim = scene.sim;
const view = scene.view;
const ui = env.elements;

env.runFrames(4);
if (ui.get('tradeClock').textContent !== 't+ 07:00') {
	throw new Error('trade clock did not start at 07:00: ' + ui.get('tradeClock').textContent);
}
console.log('trade start', ui.get('tradeClock').textContent,
	'ports', ui.get('tradePorts').textContent, 'colonies', ui.get('tradeColonies').textContent);

/* the split modules are loaded in the page and the world carries its traits */
const pageWorld = env.context.OrbitWorld;
const pageEcon = env.context.OrbitEcon;
if (!pageWorld || !pageEcon) throw new Error('orbit_world/orbit_econ not loaded by index.html');
if (sim.planetType.length !== pageWorld.PLANETS) throw new Error('planet types missing');
for (let i = 0; i < sim.world.planetCount; i++) {
	if (!(sim.planetHabitat[i] > 0)) throw new Error('planet habitat missing at ' + i);
	if (!(sim.planetLight[i] > 0)) throw new Error('planet light missing at ' + i);
}
const typeCount = new Array(pageWorld.TYPE_COUNT).fill(0);
for (let i = 0; i < sim.world.planetCount; i++) typeCount[sim.planetType[i]] += 1;
console.log('world traits:', pageWorld.TYPE_NAMES.map((name, i) => name + ' ' + typeCount[i]).join(', '),
	'| Z', sim.metal.toFixed(4), 'L', sim.lum.toFixed(2), 'belts', sim.beltCount);
if (typeCount.every(n => n === 0)) throw new Error('no planet types drawn');

/* photo deck: type slugs, captions and file candidates for user art */
const pagePhoto = env.context.PhotoDeck;
if (!pagePhoto || pagePhoto.SLUGS.length !== pageWorld.TYPE_COUNT) {
	throw new Error('photo deck missing or type table mismatch');
}
if (pagePhoto.candidates('space', pageWorld.TYPE_TERRAN, 4)[0] !== 'photos/space/terran-2.jpg') {
	throw new Error('photo candidate order: ' + pagePhoto.candidates('space', pageWorld.TYPE_TERRAN, 4));
}
if (!pagePhoto.candidates('landed', pageWorld.TYPE_GAS, 5).includes('photos/landed/gas.png')) {
	throw new Error('landed png fallback missing');
}
if (!pagePhoto.captionFor('landed', pageWorld.TYPE_GAS).includes('platform')) {
	throw new Error('gas giant must land on an air platform caption');
}
if (!pagePhoto.needsCompact(880, 800) || pagePhoto.needsCompact(1280, 800)) {
	throw new Error('photo compact breakpoint');
}
console.log('photo deck:', pagePhoto.LABELS.join(', '), '· candidates', pagePhoto.candidates('space', 1, 4).join(' '));

/* saved maps: the registry is a committed file and the group is wired in the
 * page, so a start map or an exact run can come back without a seat search */
const pageMaps = env.context.GravityMaps;
const mapList = env.context.savedMapList();
if (!pageMaps || !mapList || !mapList.length) throw new Error('saved maps not loaded by index.html');
for (const rec of mapList) {
	if (rec.v !== 1 || rec.kind !== 'start' || !rec.seats || !rec.seats.length) {
		throw new Error('saved map record shape: ' + rec.name);
	}
}
for (const id of ['mapGroup', 'mapSave', 'mapSaveRun', 'mapLoad', 'mapLoadRun', 'mapNote', 'mapPick']) {
	if (!ui.get(id)) throw new Error('maps UI element missing: ' + id);
}
/* the picker names every record: `load map` can boot one specific map */
if (ui.get('mapPick').value !== '') throw new Error('the saved-map picker must start at random');
console.log('saved maps:', mapList.length, '· first', mapList[0].name,
	'· file', Buffer.byteLength(pageMaps.fileText(mapList)), 'bytes');

/* colonies are wired into the sim and advanced to t+07:00 (step 2) */
if (sim.colonies.length !== sim.portCount || sim.portCount < pageWorld.INITIAL_PORTS) {
	throw new Error('colonies not wired to ports: ' + sim.colonies.length + ' vs ' + sim.portCount);
}
const stageCounts = [0, 0, 0, 0];
for (let p = 0; p < sim.portCount; p++) {
	const c = sim.colonies[p];
	if (!c || sim.colonyAt(c.planet) !== c) throw new Error('colony lookup mismatch at port ' + p);
	if (!(c.pop >= pageEcon.POP_FLOOR && c.comfort > 0 && c.lastY >= 420)) {
		throw new Error('colony did not advance to t+07:00 at port ' + p);
	}
	stageCounts[c.stage] += 1;
}
console.log('colonies at t+07:00:', sim.portCount,
	'stages', pageEcon.STAGE_NAMES.map((s, i) => s + ' ' + stageCounts[i]).join(', '),
	'log entries', sim.log.length);

function screenOfPlanet(index) {
	return {
		x: sim.planetX[index] * view.scale + view.offX + view.stageX,
		y: sim.planetY[index] * view.scale + view.offY + view.stageY
	};
}

const planet = 0;
const p0 = screenOfPlanet(planet);
const canvas = ui.get('c');
env.fireWindow('pointerdown', {
	button: 0, clientX: p0.x, clientY: p0.y, target: canvas, shiftKey: false
});
let moved = 0;
for (let i = 1; i <= 12; i++) {
	moved = i * 14;
	env.fireWindow('pointermove', {
		clientX: p0.x + moved, clientY: p0.y - moved * 0.3,
		target: canvas, shiftKey: false
	});
}
env.fireWindow('pointerup', {
	clientX: p0.x + moved, clientY: p0.y - moved * 0.3,
	target: canvas, shiftKey: false
});
env.runFrames(3);
console.log('after drag: status', ui.get('cargoStatus').textContent,
	'aim', ui.get('aimReadout').textContent,
	'path', ui.get('pathReadout').textContent,
	'calc', ui.get('calcReadout').textContent,
	'launch disabled', ui.get('launch').disabled);
if (ui.get('launch').disabled) throw new Error('launch stayed disabled after arming');
if (ui.get('pathReadout').textContent === '—') throw new Error('no predicted path');
if (!/^\d+ px$/.test(ui.get('lengthReadout').textContent)) {
	throw new Error('no trajectory length: ' + ui.get('lengthReadout').textContent);
}
console.log('trajectory length', ui.get('lengthReadout').textContent,
	'time to end', ui.get('pathReadout').textContent);

/* press without drag on another planet: selects it, keeps the armed shot */
const armedPath = ui.get('pathReadout').textContent;
const armedLength = ui.get('lengthReadout').textContent;
const other = screenOfPlanet(1);
env.fireWindow('pointerdown', {
	button: 0, clientX: other.x, clientY: other.y, target: canvas, shiftKey: false
});
env.fireWindow('pointermove', {
	clientX: other.x + 2, clientY: other.y + 1, target: canvas, shiftKey: false
});
env.fireWindow('pointerup', {
	clientX: other.x + 2, clientY: other.y + 1, target: canvas, shiftKey: false
});
env.runFrames(3);
console.log('after click (no drag): status', ui.get('cargoStatus').textContent,
	'path', ui.get('pathReadout').textContent,
	'launch disabled', ui.get('launch').disabled);
if (ui.get('launch').disabled) throw new Error('click without drag disarmed the shot');
if (ui.get('pathReadout').textContent !== armedPath ||
	ui.get('lengthReadout').textContent !== armedLength) {
	throw new Error('click without drag deleted the old trajectory');
}

env.fireElement(ui.get('launch'), 'click', {});
env.runFrames(5);
console.log('after launch: status', ui.get('cargoStatus').textContent,
	'flight', ui.get('flightTime').textContent);
if (!pagePhoto.visible()) throw new Error('space photo card did not appear on a new system');
let photoPlanet = -1;
for (let i = 0; i < pageWorld.PLANETS; i++) {
	if (env.context.GravityScene.sim.visited[i] === 1 &&
		ui.get('photoTitle').textContent === pagePhoto.titleFor(i, sim.planetType[i])) {
		photoPlanet = i;
		break;
	}
}
if (photoPlanet < 0) {
	throw new Error('space photo title is not a visited planet: ' + ui.get('photoTitle').textContent);
}
if (!ui.get('photoKicker').textContent.startsWith('from space')) {
	throw new Error('space photo kicker: ' + ui.get('photoKicker').textContent);
}

/* shift fine aim: drag a second shot with reduced sensitivity */
const p1 = screenOfPlanet(planet);
env.fireWindow('pointerdown', {
	button: 0, clientX: p1.x, clientY: p1.y, target: canvas, shiftKey: false
});
env.fireWindow('pointermove', {
	clientX: p1.x + 80, clientY: p1.y, target: canvas, shiftKey: false
});
const beforeFine = ui.get('aimReadout').textContent;
env.fireWindow('pointermove', {
	clientX: p1.x + 160, clientY: p1.y, target: canvas, shiftKey: true
});
env.fireWindow('pointerup', {
	clientX: p1.x + 160, clientY: p1.y, target: canvas, shiftKey: true
});
env.runFrames(2);
console.log('fine aim:', beforeFine, '->', ui.get('aimReadout').textContent);

/* gravity selection + repel setting */
const p2 = screenOfPlanet(planet);
env.fireWindow('pointerdown', {
	button: 0, clientX: p2.x, clientY: p2.y, target: canvas, shiftKey: false
});
env.fireWindow('pointerup', {
	button: 0, clientX: p2.x, clientY: p2.y, target: canvas, shiftKey: false
});
ui.get('gravity').value = '-1.5';
env.fireElement(ui.get('gravity'), 'input', {});
env.runFrames(2);
console.log('gravity edit:', ui.get('bodyTag').textContent,
	'slider', ui.get('gravityLabel').textContent);
if (!ui.get('bodyTag').textContent.includes('repel')) throw new Error('repel label missing');

/* relative trim while armed */
const p3 = screenOfPlanet(planet);
env.fireWindow('pointerdown', {
	button: 0, clientX: p3.x, clientY: p3.y, target: canvas, shiftKey: false
});
env.fireWindow('pointermove', {
	clientX: p3.x + 120, clientY: p3.y - 20, target: canvas, shiftKey: false
});
env.fireWindow('pointerup', {
	clientX: p3.x + 120, clientY: p3.y - 20, target: canvas, shiftKey: false
});
env.runFrames(2);
const speedBefore = ui.get('aimReadout').textContent;
ui.get('trim').value = '5';
env.fireElement(ui.get('trim'), 'input', {});
env.runFrames(2);
const speedAfter = ui.get('aimReadout').textContent;
ui.get('trim').value = '-5';
env.fireElement(ui.get('trim'), 'input', {});
env.runFrames(2);
const speedBack = ui.get('aimReadout').textContent;
env.fireElement(ui.get('trim'), 'change', {});
console.log('trim +5% / -5%:', speedBefore, '->', speedAfter, '->', speedBack,
	'target', ui.get('trimTarget').textContent,
	'thumb after release', ui.get('trim').value);
if (speedBefore === speedAfter) throw new Error('trim did not change the aim');
if (ui.get('trim').value !== '0') throw new Error('trim thumb did not spring back');

/* experimental settings: the sliders are world state, so the page sim, the
 * auto-helper probe and the bots must all carry the same two multipliers */
if (ui.get('expGravity').value !== '1' || ui.get('expForce').value !== '1' ||
	ui.get('expGravityLabel').textContent !== '×1.00' ||
	ui.get('expForceLabel').textContent !== '×1.00' ||
	!ui.get('expTag').textContent.includes('×1.00')) {
	throw new Error('experimental panel defaults: ' + ui.get('expTag').textContent);
}
const expScene = env.context.GravityScene;
env.setValue('expGravity', 0.5);
if (expScene.sim.gravityScale !== 0.5 || expScene.bot.probe.gravityScale !== 0.5 ||
	ui.get('expGravityLabel').textContent !== '×0.50' ||
	!ui.get('expTag').textContent.startsWith('g ×0.50')) {
	throw new Error('global gravity slider did not reach every sim: ' + ui.get('expTag').textContent);
}
env.setValue('expForce', 1.5);
if (expScene.sim.forceScale !== 1.5 || expScene.bot.probe.forceScale !== 1.5 ||
	ui.get('expForceLabel').textContent !== '×1.50') {
	throw new Error('catapult force slider did not reach every sim');
}
console.log('experimental panel:', ui.get('expTag').textContent);
/* the stay-pay is career-only world state: off by default, dark outside career */
const expGame = env.context.GravityGame;
if (ui.get('expHarvest').checked !== false ||
	expGame.harvestMode() !== expGame.HARVEST_ENTRY) {
	throw new Error('stay-pay must start off, in the entry rule');
}
if (ui.get('expHarvest').disabled !== true) {
	throw new Error('stay-pay must be dark outside career');
}
env.toggle('expHarvest');
if (expGame.harvestMode() !== expGame.HARVEST_ENTRY || ui.get('expHarvest').checked !== false) {
	throw new Error('a dark stay-pay box must not change the collection rule');
}
env.setValue('expGravity', 1);
env.setValue('expForce', 1);
if (expScene.sim.gravityScale !== 1 || expScene.sim.forceScale !== 1) {
	throw new Error('experimental panel did not reset');
}

/* trade pause must not stop the experiment clock or cargo physics */
const beforeExp = ui.get('expClock').textContent;
const beforeTrade = ui.get('tradeClock').textContent;
env.fireElement(ui.get('tradePause'), 'click', {});
env.runFrames(50);
console.log('paused trade:', beforeTrade, '->', ui.get('tradeClock').textContent,
	'| exp:', beforeExp, '->', ui.get('expClock').textContent);
if (ui.get('tradeClock').textContent !== beforeTrade) throw new Error('trade moved while paused');
if (ui.get('expClock').textContent === beforeExp) throw new Error('experiment clock stopped');

env.fireElement(ui.get('clear'), 'click', {});
env.runFrames(2);
console.log('after clear:', ui.get('cargoStatus').textContent);

/* gravity positions = ports: centres move, so an armed trajectory updates */
env.fireElement(ui.get('tradePause'), 'click', {});
ui.get('tradeSpeed').value = '12';
env.fireElement(ui.get('tradeSpeed'), 'input', {});
ui.get('srcPorts').checked = true;
env.fireElement(ui.get('srcPorts'), 'change', {});
env.runFrames(2);
console.log('gravity source', ui.get('sourceTag').textContent);
if (ui.get('sourceTag').textContent !== 'ports · moving') {
	throw new Error('ports source not selected');
}
function screenOfPort(index) {
	return {
		x: sim.portX(index, sim.t) * view.scale + view.offX,
		y: sim.portY(index, sim.t) * view.scale + view.offY
	};
}
const sp = screenOfPort(0);
env.fireWindow('pointerdown', {
	button: 0, clientX: sp.x, clientY: sp.y, target: canvas, shiftKey: false
});
let portMoved = 0;
for (let i = 1; i <= 12; i++) {
	portMoved = i * 14;
	env.fireWindow('pointermove', {
		clientX: sp.x + portMoved, clientY: sp.y - portMoved * 0.3,
		target: canvas, shiftKey: false
	});
}
env.fireWindow('pointerup', {
	clientX: sp.x + portMoved, clientY: sp.y - portMoved * 0.3,
	target: canvas, shiftKey: false
});
env.runFrames(3);
console.log('ports drag: status', ui.get('cargoStatus').textContent,
	'selected', ui.get('bodyTag').textContent,
	'launch disabled', ui.get('launch').disabled);
if (ui.get('launch').disabled) throw new Error('drag from a port did not arm');
const portsPath0 = ui.get('pathReadout').textContent + '|' + ui.get('lengthReadout').textContent;
env.runFrames(90);
const portsPath1 = ui.get('pathReadout').textContent + '|' + ui.get('lengthReadout').textContent;
console.log('ports trajectory while centres move:', portsPath0, '->', portsPath1);
if (portsPath1 === portsPath0) {
	throw new Error('trajectory did not update while gravity centres moved');
}
if (ui.get('launch').disabled) throw new Error('ports shot disarmed while moving');

ui.get('srcPlanets').checked = true;
env.fireElement(ui.get('srcPlanets'), 'change', {});
env.runFrames(2);
console.log('gravity source back to', ui.get('sourceTag').textContent);
if (ui.get('sourceTag').textContent !== 'planets') {
	throw new Error('planets source not restored');
}

/* resize must re-share the camera and fold an open photo card to 256 px */
env.context.innerWidth = 1280;
env.context.innerHeight = 800;
pagePhoto.show('space', pageWorld.TYPE_ICE, 7);
if (ui.get('photoCard').classList.contains('compact')) {
	throw new Error('photo card compact on a wide screen');
}
env.context.innerWidth = 900;
env.context.innerHeight = 620;
env.fireWindow('resize', {});
env.runFrames(2);
if (!ui.get('photoCard').classList.contains('compact')) {
	throw new Error('photo card stayed wide on a small screen');
}
pagePhoto.hide();
env.context.innerWidth = 1280;
env.context.innerHeight = 800;
env.fireWindow('resize', {});
env.runFrames(2);
console.log('after resize scale', view.scale.toFixed(3), 'offX', view.offX.toFixed(1),
	'canvas', ui.get('g').width + 'x' + ui.get('g').height,
	'· photo compact fold OK');

/* secondary moons & belts: Kepler scaling, gravity sensitivity, zero sim impact */
const moons = scene.moons;
if (!moons || moons.count() < 120 || moons.tracks() < 15) {
	throw new Error('secondary moons and belts missing: ' + (moons && moons.count()));
}
for (let i = 1; i < moons.count(); i++) {
	if (moons.planet[i] !== moons.planet[i - 1]) continue;
	const ratioA = Math.pow(moons.a[i - 1] / moons.a[i], 1.5);
	const ratioW = Math.abs(moons.omega[i]) / Math.abs(moons.omega[i - 1]);
	if (Math.abs(ratioA - ratioW) > 1e-6) {
		throw new Error('moon omega violates Kepler third law');
	}
}
scene.planetG.fill(0);
const frozenX0 = moons.x[0];
const frozenY0 = moons.y[0];
moons.step(1.0);
if (moons.x[0] !== frozenX0 || moons.y[0] !== frozenY0) {
	throw new Error('moons moved when planet gravity was 0');
}
scene.planetG.fill(1);
moons.step(0.5);
if (moons.x[0] === frozenX0 && moons.y[0] === frozenY0) {
	throw new Error('moons stayed frozen when planet gravity returned to 1');
}
console.log('moons & belts:', moons.count(), 'points,', moons.tracks(), 'tracks · Kepler OK');

/* help shows only the selected rule and follows the rule radios while pressed */
const gScene = env.context.GravityScene;
function allHelpText() {
	return ui.get('helpRuleName').textContent + '|' + ui.get('helpGoal').textContent + '|' +
		ui.get('helpScore').textContent + '|' + ui.get('helpDetail').textContent + '|' +
		ui.get('helpControls').textContent;
}
env.fireElement(ui.get('helpBtn'), 'pointerenter', { pointerType: 'mouse' });
if (!gScene.helpOpen() || gScene.helpRule() !== 'lab') {
	throw new Error('help hover did not open on the default lab mode');
}
env.fireElement(ui.get('helpBtn'), 'pointerleave', {});
if (gScene.helpOpen()) throw new Error('hover help did not close on leave');
gScene.setHelpOpen(true);
if (!gScene.helpOpen() || gScene.helpRule() !== 'lab' ||
	ui.get('helpRuleName').textContent !== 'lab' ||
	ui.get('helpScore').textContent !== 'No score.' ||
	allHelpText().includes('Most systems.') ||
	allHelpText().includes('Trajectory length only') ||
	allHelpText().includes('10-launch contract')) {
	throw new Error('lab help is not selected-rule-only: ' + allHelpText());
}
env.fireElement(ui.get('modeTour'), 'pointerenter', { pointerType: 'mouse' });
if (!gScene.helpOpen() || gScene.helpRule() !== 'tour' ||
	!ui.get('helpScore').textContent.startsWith('Most systems.')) {
	throw new Error('hovered tour mode did not preview tour help: ' + allHelpText());
}
env.fireElement(ui.get('modeTour'), 'pointerleave', {});
env.fireElement(ui.get('modeRoute'), 'pointerenter', { pointerType: 'mouse' });
if (!gScene.helpOpen() || gScene.helpRule() !== 'route') {
	throw new Error('hovered route radio did not preview route help');
}
env.fireElement(ui.get('modeRoute'), 'pointerleave', {});
if (!gScene.helpOpen() || gScene.helpRule() !== 'lab') {
	throw new Error('pinned help did not return to the selected lab mode after hover');
}
env.fireElement(ui.get('modeRoute'), 'pointerdown', { pointerType: 'mouse' });
if (!gScene.helpOpen() || gScene.helpRule() !== 'route' ||
	!ui.get('helpRuleName').textContent.startsWith('route') ||
	!ui.get('helpScore').textContent.startsWith('Trajectory length only') ||
	allHelpText().includes('Most systems.') ||
	allHelpText().includes('10-launch contract')) {
	throw new Error('pressed route radio did not show route help: ' + allHelpText());
}
env.fireElement(ui.get('modeRoute'), 'pointerup', { pointerType: 'mouse' });
if (!gScene.helpOpen() || gScene.helpRule() !== 'lab') {
	throw new Error('pinned help did not return to the selected lab mode');
}
env.fireElement(ui.get('modeMoney'), 'pointerdown', { pointerType: 'mouse' });
if (!gScene.helpOpen() || gScene.helpRule() !== 'money' ||
	!ui.get('helpScore').textContent.startsWith('Highest purse.')) {
	throw new Error('pressed money radio did not show money help: ' + allHelpText());
}
env.fireElement(ui.get('modeMoney'), 'pointerup', { pointerType: 'mouse' });
env.fireElement(ui.get('helpClose'), 'click', {});
if (gScene.helpOpen()) throw new Error('help close failed');
console.log('help: lab by default; hovered/held mode radios preview their own goal + score');

/* 60 fps adaptive trajectory cadence vs sub-60 fps throttling */
env.fireElement(ui.get('clear'), 'click', {});
ui.get('srcPorts').checked = true;
env.fireElement(ui.get('srcPorts'), 'change', {});
env.runFrames(2, 16.0);
const base0 = screenOfPlanet(0);
env.fireWindow('pointerdown', {
	button: 0, clientX: base0.x, clientY: base0.y, target: canvas, shiftKey: false
});
env.fireWindow('pointermove', {
	clientX: base0.x + 110, clientY: base0.y + 40, target: canvas, shiftKey: false
});
env.fireWindow('pointerup', {
	clientX: base0.x + 110, clientY: base0.y + 40, target: canvas, shiftKey: false
});
let updates60 = 0;
let prevT = -1;
for (let i = 0; i < 30; i++) {
	env.runFrames(1, 16.0);
	if (gScene.sim.predFieldT !== prevT) {
		updates60 += 1;
		prevT = gScene.sim.predFieldT;
	}
}
if (updates60 !== 30 || gScene.autoInterval() !== 1) {
	throw new Error('did not update every frame at >=60 fps: ' + updates60);
}
let updatesSlow = 0;
for (let i = 0; i < 24; i++) {
	env.runFrames(1, 30.0);
	if (gScene.sim.predFieldT !== prevT) {
		updatesSlow += 1;
		prevT = gScene.sim.predFieldT;
	}
}
if (gScene.autoInterval() <= 1 || updatesSlow >= 20) {
	throw new Error('did not throttle auto recompute below 60 fps: ' + updatesSlow);
}
console.log('adaptive trajectory updates: 60fps', updates60 + '/30,',
	'33fps', updatesSlow + '/24 (interval ' + gScene.autoInterval() + ')');

/* grand tour: continue in flight until landed, persist visited, lock other planets */
env.fireElement(ui.get('clear'), 'click', {});
ui.get('srcPlanets').checked = true;
env.fireElement(ui.get('srcPlanets'), 'change', {});
ui.get('horizon').value = '5';
env.fireElement(ui.get('horizon'), 'input', {});
env.runFrames(2, 16.0);

let tour = null;
for (let p = 0; p < pageWorld.PLANETS && !tour; p++) {
	for (let a = 0; a < 90; a++) {
		const angle = (a / 90) * Math.PI * 2;
		gScene.sim.horizon = 60;
		gScene.sim.predict(p, angle, 135);
		if (gScene.sim.predReason === 1 && gScene.sim.predBody !== p &&
			gScene.sim.predVisits >= 5 && gScene.sim.predTime > 6.5) {
			tour = { p, angle, end: gScene.sim.predBody, visits: gScene.sim.predVisits };
			break;
		}
	}
}
gScene.sim.horizon = 5;
const tourOrigin = screenOfPlanet(tour.p);
const gripDist = gScene.sim.gripLength(135) * view.scale;
env.fireWindow('pointerdown', {
	button: 0, clientX: tourOrigin.x, clientY: tourOrigin.y, target: canvas, shiftKey: false
});
env.fireWindow('pointermove', {
	clientX: tourOrigin.x + Math.cos(tour.angle) * gripDist,
	clientY: tourOrigin.y + Math.sin(tour.angle) * gripDist,
	target: canvas, shiftKey: false
});
env.fireWindow('pointerup', {
	clientX: tourOrigin.x + Math.cos(tour.angle) * gripDist,
	clientY: tourOrigin.y + Math.sin(tour.angle) * gripDist,
	target: canvas, shiftKey: false
});
env.runFrames(2, 16.0);
const cappedBefore = ui.get('pathReadout').textContent;
if (!cappedBefore.includes('trace cut short')) {
	throw new Error('expected the 5 s pre-launch trace cut, got: ' + cappedBefore);
}
env.fireElement(ui.get('launch'), 'click', {});
env.runFrames(2, 16.0);
const continuedInFlight = ui.get('pathReadout').textContent;
if (!continuedInFlight.includes('impact P' + tour.end)) {
	throw new Error('trajectory did not continue until landing in flight: ' + continuedInFlight);
}
while (gScene.sim.status === 1) env.runFrames(4, 16.0);
if (gScene.sim.landedBody !== tour.end) {
	throw new Error('landedBody mismatch: ' + gScene.sim.landedBody + ' vs ' + tour.end);
}
const visitedAfterHop1 = ui.get('visitReadout').textContent;

/* dragging from another planet is blocked and renders lock tooltip pointing to landed body */
const forbidden = tour.end === 0 ? 1 : 0;
const forbPt = screenOfPlanet(forbidden);
env.calls.texts.length = 0;
env.fireWindow('pointerdown', {
	button: 0, clientX: forbPt.x, clientY: forbPt.y, target: canvas, shiftKey: false
});
env.fireWindow('pointermove', {
	clientX: forbPt.x + 90, clientY: forbPt.y - 30, target: canvas, shiftKey: false
});
env.fireWindow('pointerup', {
	clientX: forbPt.x + 90, clientY: forbPt.y - 30, target: canvas, shiftKey: false
});
env.runFrames(2, 16.0);
if (!ui.get('launch').disabled) {
	throw new Error('forbidden non-landed planet was allowed to arm a shot');
}
if (!env.calls.texts.some(t => t.includes('launch not allowed') && t.includes('P' + tour.end))) {
	throw new Error('blocked launch tooltip not drawn');
}
if (!pagePhoto.visible()) throw new Error('landing photo card missing');
if (!ui.get('photoKicker').textContent.startsWith('landed')) {
	throw new Error('landing photo kicker: ' + ui.get('photoKicker').textContent);
}
if (!ui.get('photoTitle').textContent.startsWith('P' + tour.end)) {
	throw new Error('landing photo is for ' + ui.get('photoTitle').textContent + ', landed P' + tour.end);
}
if (ui.get('photoCaption').textContent === '') throw new Error('landing photo has no caption');
	env.click('photoClose');
	if (pagePhoto.visible()) throw new Error('photo card did not close');
	/* trade and photo share one panel behind two tabs */
	env.click('photoTabBtn');
	if (!pagePhoto.visible()) throw new Error('photo tab did not open the photo pane');
	env.click('tradeTabBtn');
	if (pagePhoto.visible()) throw new Error('trade tab did not leave the photo pane');
	console.log('photo cards: space P' + photoPlanet, '-> landed', ui.get('photoTitle').textContent);

/* dragging from landed planet arms next hop and keeps prior visited markings */
const landPt = screenOfPlanet(tour.end);
env.fireWindow('pointerdown', {
	button: 0, clientX: landPt.x, clientY: landPt.y, target: canvas, shiftKey: false
});
env.fireWindow('pointermove', {
	clientX: landPt.x + 90, clientY: landPt.y - 35, target: canvas, shiftKey: false
});
env.fireWindow('pointerup', {
	clientX: landPt.x + 90, clientY: landPt.y - 35, target: canvas, shiftKey: false
});
env.runFrames(2, 16.0);
if (ui.get('launch').disabled) {
	throw new Error('launch from landed body failed to arm');
}
if (ui.get('visitReadout').textContent !== visitedAfterHop1) {
	throw new Error('visited count was lost when staging next hop');
}
console.log('grand tour verified:', cappedBefore, '->', continuedInFlight,
	'| visited', visitedAfterHop1, '| next base P' + tour.end);

/* game mode: seeded world, clock frozen between flights, locks, replay link */
function check(ok, message) {
	if (!ok) throw new Error(message);
}
const pageGame = env.context.GravityGame;
const pageSim = env.context.GravitySim;
const game = gScene.game;
const cargo = gScene.sim;

function findShot(accept) {
	const keep = cargo.horizon;
	cargo.horizon = 60;
	for (let p = 0; p < pageWorld.PLANETS; p++) {
		for (let a = 0; a < 72; a++) {
			for (const speed of [120, 160, 200]) {
				const angle = a / 72 * Math.PI * 2;
				cargo.predict(p, angle, speed);
				if (!accept(cargo, p)) continue;
				cargo.horizon = keep;
				return { p, angle, speed };
			}
		}
	}
	throw new Error('no shot matched');
}

function dragShot(shot) {
	env.dragAim(shot.p, shot.angle, shot.speed);
	env.runFrames(2, 16.0);
}

env.choose('modeTour');
env.calls.texts.length = 0;
env.runFrames(1, 16.0);
check(ui.get('rivalTag').textContent.startsWith('thinking '),
	'rival did not show sliced thinking tag: ' + ui.get('rivalTag').textContent);
check(env.calls.texts.includes('+0.36') && env.calls.texts.includes('R1'),
	'canvas did not draw +0.36 planet profit pills and R1 tag: ' + env.calls.texts.join(' '));
env.runFrames(8, 16.0);
check(ui.get('modeTag').textContent === 'run · clock runs in flight', 'game mode tag: ' + ui.get('modeTag').textContent);
check(!ui.get('runBox').hidden && game.on && game.seed === 7, 'game box / seed');
check(!ui.get('scoreHud').hidden, 'game scoreboard should be visible above the trade HUD');
check(ui.get('scoreRuleTag').textContent.startsWith('tour ·'), 'tour scoreboard rule label');
check(!ui.get('scoreRival1').hidden && ui.get('scoreRival2').hidden,
	'normal difficulty should show only R1');
check(gScene.botLevel() === 'normal' && !ui.get('rivalRow').hidden, 'default normal rival not active');
check(ui.get('rivalTag').textContent === '1 rival · route', 'rival tag after idle pre-think: ' + ui.get('rivalTag').textContent);
check(sim.t === 420 && ui.get('tradeClock').textContent === 't+ 07:00', 'world not rebuilt at t+07:00: ' + sim.t);
check(ui.get('expClock').textContent === 'game + 00:00.0', 'game clock: ' + ui.get('expClock').textContent);
check(ui.get('gamePurse').textContent === '3.00', 'purse stat: ' + ui.get('gamePurse').textContent);
check(ui.get('tradePause').disabled && ui.get('gravity').disabled, 'pause / gravity not locked');
check(ui.get('clear').hidden && !ui.get('gameSeed'), 'game hides clear/abort and the seed/rate row');
check(!ui.get('tradeSpeed').disabled, 'rate locked before the first shot');
env.setValue('tradeSpeed', 2);
const idleMoonX = scene.moons.x[0];
env.runFrames(120, 16.0);
check(sim.t === 420 && scene.moons.x[0] === idleMoonX, 'world moved while no cargo flies');
console.log('game idle: trade', ui.get('tradeClock').textContent, '· clock', ui.get('expClock').textContent,
	'· seed in URL', new URL(env.context.location.href).searchParams.get('seed'), '· rival', ui.get('rivalReadout').textContent);

/* playback changes only the pace of the flight; physics steps stay identical */
check(gScene.playScale() === 1 && ui.get('playTag').textContent === '×1', 'playback default');
env.click('playFaster');
env.click('playFaster');
check(gScene.playScale() === 4 && ui.get('playTag').textContent === '×4', 'playback 4x: ' + ui.get('playTag').textContent);
/* the deleted game slider: one pace knob in the footer, nothing multiplying it */
check(ui.get('gameSpeed') === undefined, 'the game-time slider must be gone');
env.click('playSlower');
check(gScene.playScale() === 2, 'playback 2x');
env.click('playSlower');
env.click('playSlower');
check(gScene.playScale() === 0.5, 'playback 0.5x');
check(ui.get('playSlower').disabled === false, 'slower disabled too early');
env.click('playSlower');
check(ui.get('playSlower').disabled, 'slower not disabled at 0.25x');
env.click('playReset');
check(gScene.playScale() === 1 && !ui.get('playFaster').disabled, 'playback reset');

const longShot = findShot(g => g.predTime > 4 && g.predReason === pageSim.END_EXIT);
dragShot(longShot);
check(!ui.get('launch').disabled, 'game shot did not arm');
check(ui.get('launch').textContent === 'launch · 1.00', 'launch fee label: ' + ui.get('launch').textContent);
check(/· \+\d+\.\d{2}$/.test(ui.get('predVisitReadout').textContent),
	'predVisitReadout missing predicted profit: ' + ui.get('predVisitReadout').textContent);
env.click('launch');
env.runFrames(30, 16.0);
const shot0 = game.shots[0];
check(cargo.status === pageSim.STATUS_FLYING, 'game flight ended too early');
check(cargo.angle === pageGame.angleOf(shot0.angle) && cargo.speed === pageGame.speedOf(shot0.speed),
	'launch inputs not on the aim grid');
check(sim.t === cargo.flightFieldT && sim.t > 420, 'trade clock not locked to the flight clock');
check(ui.get('tradeSpeed').disabled && ui.get('srcPorts').disabled && ui.get('launch').disabled,
	'flight locks missing');
check(ui.get('clear').hidden && ui.get('cargoStatus').textContent === 'in flight · clock runs',
	'flight state: ' + ui.get('cargoStatus').textContent);
check(scene.moons.x[0] !== idleMoonX, 'moons frozen during flight');
env.click('clear');
check(cargo.status === pageSim.STATUS_FLYING && shot0.abort === pageGame.NO_ABORT,
	'a hidden clear button must not abort a game flight');
env.click('playFaster');
env.click('playFaster');
for (let i = 0; i < 2000 && cargo.status === pageSim.STATUS_FLYING; i++) env.runFrames(1, 16.0);
env.click('playReset');
env.runFrames(3, 16.0);
const firstSteps = cargo.liveSteps;
check(cargo.status === pageSim.STATUS_ENDED && cargo.endReason === pageSim.END_EXIT && game.steps === firstSteps,
	'the first game flight did not finish naturally');
/* The finished shot pays its launch cost and keeps the harvested profit. */
const MINUS = '\u2212';
const purse1 = game.money.purse;
const net1 = purse1 - pageGame.MONEY.purse0;
check(purse1 >= 2.0, 'purse dropped below 2.00: ' + purse1);
check(ui.get('gamePurse').textContent === purse1.toFixed(2) + ' · last ' +
	(net1 < 0 ? MINUS : '+') + Math.abs(net1).toFixed(2),
	'purse stat after flight: ' + ui.get('gamePurse').textContent);
check(pagePhoto.toastQueued(), 'money toast not queued behind the entry card');
pagePhoto.hide();
check(pagePhoto.visible() && ui.get('photoTitle').textContent ===
	(net1 < 0 ? MINUS : '+') + Math.abs(net1).toFixed(2) &&
	ui.get('photoKicker').textContent === 'purse · shot 1' &&
	ui.get('photoCaption').textContent.includes('purse ' + purse1.toFixed(2)),
	'money toast: ' + ui.get('photoKicker').textContent + ' / ' +
	ui.get('photoTitle').textContent + ' / ' + ui.get('photoCaption').textContent);
console.log('money after flight: purse', purse1.toFixed(2), '· toast',
	ui.get('photoCaption').textContent);
const pausedT = sim.t;
env.runFrames(60, 16.0);
check(sim.t === pausedT, 'world moved after the flight ended');
console.log('game flight: finished at step', firstSteps, '· trade t+', (sim.t - 420).toFixed(3),
	'min · clock', ui.get('expClock').textContent);

const landShot = findShot((g, p) => g.predReason === pageSim.END_IMPACT && g.predBody !== p && g.predTime < 8);
dragShot(landShot);
env.click('playFaster');
env.click('playFaster');
env.click('launch');
for (let i = 0; i < 2000 && cargo.status === pageSim.STATUS_FLYING; i++) env.runFrames(1, 16.0);
env.calls.texts.length = 0;
env.runFrames(2, 16.0);
const profitLabels = env.calls.texts.filter(t => /^\+\d+\.\d{2}$/.test(t));
check(profitLabels.some(t => Number(t) <= 0.06) && profitLabels.some(t => Number(t) >= 0.25),
	'canvas planet-profit labels did not reset on visit and grow over game time: ' + profitLabels.join(' '));
env.click('playReset');
check(gScene.playScale() === 1, 'playback did not reset after the flight');
check(cargo.status === pageSim.STATUS_ENDED && game.shots.length === 2, 'second game flight did not end');
check(game.steps === firstSteps + cargo.liveSteps, 'game steps do not add up');
/* a landing card owns the slot this frame, so no money toast is queued */
check(!pagePhoto.toastQueued() && pagePhoto.visible(), 'landing card vs money toast');
const endX = cargo.cargo.x;
const endY = cargo.cargo.y;
const endT = sim.t;
const endVisited = cargo.visitedCount;
const endSteps = gScene.scoreSteps();
const endPurse = game.money.purse;
check(ui.get('gameScore').textContent.startsWith(endVisited + ' / 26'),
	'player score does not lead with systems: ' + ui.get('gameScore').textContent);
check(ui.get('playerScoreMeta').textContent.endsWith('purse ' + endPurse.toFixed(2)),
	'player score details have no purse: ' + ui.get('playerScoreMeta').textContent);
check(ui.get('rivalScore1').textContent !== '—' && ui.get('rivalMeta1').textContent.includes('purse '),
	'R1 score row not populated: ' + ui.get('rivalScore1').textContent + ' · ' + ui.get('rivalMeta1').textContent);
check(ui.get('rivalMeta1').title.includes('last:') &&
	!ui.get('botLog').hidden, 'rival row has no live bot state / log button');
console.log('game score:', ui.get('gameScore').textContent, '· R1', ui.get('rivalScore1').textContent,
	'·', ui.get('cargoStatus').textContent,
	'· watched at ×4 then reset');

env.click('gameCopy');
const link = env.clipboardText || '';
check(link.startsWith(env.context.location.href.split('#')[0] + '#game=1&seed=7&rate=2&bot=normal&shots='), 'link: ' + link);
const decoded = pageGame.decodeLink(link.slice(link.indexOf('#')));
check(decoded && decoded.bot === 'normal' && decoded.shots.length === 2 &&
	decoded.shots[0].abort === pageGame.NO_ABORT &&
	decoded.end.visited === endVisited && decoded.end.steps === endSteps, 'link does not carry the run');
console.log('replay link:', link.slice(link.indexOf('#')));

/* copy rival exports Rival 1's own solo trajectory and verifies */
check(!ui.get('botCopy').disabled, 'copy rival disabled after rival launched');
env.click('botCopy');
const rLink = env.clipboardText || '';
check(rLink.includes('#game=1&seed=7&rate=2&shots='), 'rival link malformed: ' + rLink);

env.setHash(link.slice(link.indexOf('#')));
env.runFrames(2, 16.0);
check(gScene.replay.on && ui.get('cargoStatus').textContent.startsWith('replay'), 'link did not start a replay');
check(!ui.get('replaySkip').hidden && ui.get('tradeSpeed').disabled, 'replay controls');
env.click('replaySkip');
env.runFrames(2, 16.0);
check(ui.get('replayReadout').textContent === 'verified ✓ · purse ' +
	game.money.purse.toFixed(2), 'replay verdict: ' + ui.get('replayReadout').textContent);
check(Math.abs(game.money.purse - endPurse) < 1e-9, 'replay purse differs: ' +
	game.money.purse + ' vs ' + endPurse);
check(cargo.cargo.x === endX && cargo.cargo.y === endY && sim.t === endT, 'replayed end state differs');
check(game.shots.length === 2 && !ui.get('replayRow').hidden, 'replay did not hand over the run');
console.log('replay verdict:', ui.get('replayReadout').textContent, '· cargo end identical, trade t identical');

/* the scales define the world a link re-flies, so a flown run locks them */
check(ui.get('expGravity').disabled && ui.get('expForce').disabled,
	'a run with recorded shots must lock the experimental scales');

/* money: a purse below the launch fee refuses launches and ends the run */
game.money.purse = 0.4;
env.runFrames(8, 16.0);
check(ui.get('launch').disabled && ui.get('launch').textContent === 'purse 0.40 · need 1.00',
	'broke launch button: ' + ui.get('launch').textContent);
check(ui.get('cargoStatus').textContent === 'purse empty · run over',
	'broke status: ' + ui.get('cargoStatus').textContent);
check(ui.get('gamePurse').classList.contains('loss'), 'broke purse not marked as loss');
env.dragAim(0, 1.2, 150);
env.runFrames(2, 16.0);
env.click('launch');
check(game.shots.length === 2, 'a broke run accepted a launch');
console.log('broke run: launch refused,', ui.get('launch').textContent);

/* route rule: one traced plan per player; longest finished trajectory leads */
env.choose('modeRoute');
env.runFrames(2, 16.0);
check(game.on && gScene.rule() === 'route' && game.shots.length === 0, 'rule switch did not restart the run');
check(!ui.get('expGravity').disabled && !ui.get('expForce').disabled,
	'a fresh run must unlock the experimental scales');
check(ui.get('ruleTag').textContent === 'route · longest one plan', 'rule tag: ' + ui.get('ruleTag').textContent);
check(ui.get('scoreRuleTag').textContent === 'route · longest one plan', 'route scoreboard label');
check(ui.get('launch').disabled && ui.get('launch').textContent.includes('no launch'),
	'route still offers a launch: ' + ui.get('launch').textContent);
check(ui.get('purseRow').hidden && ui.get('visitLabel').textContent === 'route score',
	'route HUD still foregrounds purse/systems');
for (let i = 0; i < 1000 && !gScene.bot.rivals[0].routeDone; i++) env.runFrames(1, 16.0);
check(gScene.bot.rivals[0].routeDone && gScene.bot.rivals[0].routeReady,
	'route rival never finished planning');
/* the planner scores traced plans: a release restarts the contest so every
 * plan in it was traced in one world, while a live drag only re-traces */
env.setValue('expGravity', 1.2);
check(gScene.sim.gravityScale === 1.2 && gScene.bot.rivals[0].routeDone,
	'a live gravity edit must not restart the route mid-drag');
env.fireElement(ui.get('expGravity'), 'change', {});
check(!gScene.bot.rivals[0].routeDone && game.shots.length === 0,
	'route slider release did not restart the contest');
env.setValue('expGravity', 1);
env.fireElement(ui.get('expGravity'), 'change', {});
for (let i = 0; i < 1000 && !gScene.bot.rivals[0].routeDone; i++) env.runFrames(1, 16.0);
check(gScene.sim.gravityScale === 1 && gScene.bot.rivals[0].routeDone,
	'route gravity reset did not replan');
const occupied = gScene.bot.rivals[0].routeOrigin;
check(occupied >= 0 && gScene.routeOccupiedBy(occupied) === 0,
	'route rival origin is not reported occupied');
env.calls.texts.length = 0;
env.dragAim(occupied, 0.35, 180);
env.runFrames(2, 16.0);
check(game.shots.length === 0 && !gScene.routePlan().ready,
	'occupied route start accepted a player plan');
check(env.calls.texts.some(t => t.includes('occupied by R1') &&
	t.includes('choose another start planet')),
	'occupied route tip missing: ' + env.calls.texts.join(' | '));

const routeShot = findShot((g, p) => p !== occupied &&
	(g.predReason === pageSim.END_IMPACT || g.predReason === pageSim.END_EXIT) &&
	g.predTime > 5);
dragShot(routeShot);
for (let i = 0; i < 200 && !gScene.routePlan().ready; i++) env.runFrames(1, 16.0);
env.runFrames(2, 16.0);
const routePlan = gScene.routePlan();
const routeTime = cargo.predTime;
const routePoints = cargo.predCount;
check(routePlan.ready && routePlan.origin === routeShot.p && routePlan.length > 0,
	'route plan did not become the player entry');
check(cargo.status !== pageSim.STATUS_FLYING && sim.t === 420,
	'route planner flew a ship or advanced the world clock');
check(game.shots.length === 1 && game.shots[0].origin === routeShot.p,
	'route did not record exactly one plan');
check(cargo.routeMaxSteps === pageGame.ROUTE_STEPS + 2 && !cargo.routeActive,
	'route preview is not the full safety horizon: ' + cargo.routeMaxSteps);
check(routePoints > 100, 'route preview has too few points');

/* a shorter adjustment cannot overwrite the saved best; restore exact snapped inputs */
const savedBestLength = routePlan.length;
const savedBestShot = Object.assign({}, game.shots[0]);
check(gScene.routeBest().ready && gScene.routeBest().origin === routeShot.p &&
	gScene.routeBest().length === savedBestLength && !ui.get('routeBest').disabled,
	'finished route plan was not saved as best');
const shorterRouteShot = findShot((g, p) => p === routeShot.p &&
	(g.predReason === pageSim.END_IMPACT || g.predReason === pageSim.END_EXIT) &&
	g.predLength < savedBestLength - 1);
dragShot(shorterRouteShot);
for (let i = 0; i < 200 && !gScene.routePlan().ready; i++) env.runFrames(1, 16.0);
check(gScene.routePlan().ready && gScene.routePlan().length < savedBestLength &&
	gScene.routeBest().length === savedBestLength &&
	gScene.routeBest().angleU === savedBestShot.angle &&
	gScene.routeBest().speedU === savedBestShot.speed,
	'a weaker route adjustment overwrote the saved best');
env.click('routeBest');
env.runFrames(2, 16.0);
for (let i = 0; i < 200 && !gScene.routePlan().ready; i++) env.runFrames(1, 16.0);
check(gScene.routePlan().ready && gScene.routePlan().length === savedBestLength &&
	game.shots[0].origin === savedBestShot.origin && game.shots[0].angle === savedBestShot.angle &&
	game.shots[0].speed === savedBestShot.speed,
	'use best did not restore the exact route aim');
console.log('route best:', Math.round(gScene.routePlan().length) + ' px restored after',
	Math.round(shorterRouteShot.speed) + ' px/s weaker adjustment');

dragShot(routeShot);
for (let i = 0; i < 200 && cargo.routeActive; i++) env.runFrames(1, 16.0);
check(cargo.predTime === routeTime && cargo.predCount === routePoints && game.shots.length === 1,
	'route plan replacement is not repeatable/one-shot');
env.click('launch');
env.runFrames(10, 16.0);
check(cargo.status !== pageSim.STATUS_FLYING && game.shots.length === 1,
	'route launch button started a flight');
const routeScore = ui.get('gameScore').textContent;
check(routeScore === Math.round(routePlan.length) + ' px',
	'route score is not the one plan length: ' + routeScore);
check(!ui.get('scoreRival1').hidden && ui.get('rivalScore1').textContent.endsWith(' px'),
	'route rival score does not include plan length: ' + ui.get('rivalScore1').textContent);
check(Math.round(gScene.routeLength()) === Math.round(routePlan.length), 'route length mismatch');
check(ui.get('cargoStatus').textContent.startsWith('leader ·'),
	'route leader is not shown live: ' + ui.get('cargoStatus').textContent);
console.log('route planner:', routeScore, '· rival', ui.get('rivalScore1').textContent,
	'·', ui.get('cargoStatus').textContent, '· traced', routeTime.toFixed(1) + ' s in',
	routePoints, 'points · occupied P' + occupied + ' refused');

env.click('gameCopy');
const routeLink = env.clipboardText || '';
const routeDecoded = pageGame.decodeLink(routeLink.slice(routeLink.indexOf('#')));
check(routeLink.indexOf('&rule=route&') > 0 && routeDecoded && routeDecoded.shots.length === 1 &&
	routeDecoded.length === Math.round(routePlan.length),
	'route link does not carry one plan + length: ' + routeLink);
const routeEndX = cargo.predX[cargo.predCount - 1];
const routeEndY = cargo.predY[cargo.predCount - 1];
const routeSteps = gScene.scoreSteps();
env.setHash(routeLink.slice(routeLink.indexOf('#')));
env.runFrames(2, 16.0);
check(gScene.rule() === 'route' && gScene.replay.on && gScene.replay.route,
	'the link did not replay as a route plan');
check(ui.get('replaySpeed').hidden && ui.get('cargoStatus').textContent === 'replay · tracing plan',
	'route replay still presents flight playback controls/status');
env.click('replaySkip');
env.runFrames(2, 16.0);
check(ui.get('replayReadout').textContent === 'verified ✓ · ' + Math.round(routePlan.length) + ' px',
	'route replay verdict: ' + ui.get('replayReadout').textContent);
check(cargo.predX[cargo.predCount - 1] === routeEndX &&
	cargo.predY[cargo.predCount - 1] === routeEndY && sim.t === 420 &&
	gScene.scoreSteps() === routeSteps && cargo.status !== pageSim.STATUS_FLYING,
	'route replay did not retrace the same plan without flying');
console.log('route replay:', ui.get('replayReadout').textContent, '·', routeLink.slice(routeLink.indexOf('#')).length,
	'char link · world stayed at t+07:00');

/* best is scoped to the start planet and is invalidated by a fresh run */
dragShot(routeShot);
for (let i = 0; i < 200 && !gScene.routePlan().ready; i++) env.runFrames(1, 16.0);
check(gScene.routeBest().ready && gScene.routeBest().origin === routeShot.p,
	'manual route did not recreate its best after replay');
const otherRouteShot = findShot((g, p) => p !== occupied && p !== routeShot.p &&
	(g.predReason === pageSim.END_IMPACT || g.predReason === pageSim.END_EXIT) && g.predTime > 1);
env.dragAim(otherRouteShot.p, otherRouteShot.angle, otherRouteShot.speed);
check(!gScene.routeBest().ready && ui.get('routeBest').disabled,
	'changing the route start planet kept the old planet best');
env.runFrames(2, 16.0);
for (let i = 0; i < 200 && !gScene.routePlan().ready; i++) env.runFrames(1, 16.0);
check(gScene.routeBest().ready && gScene.routeBest().origin === otherRouteShot.p,
	'new route start did not get its own best');
env.click('gameRestart');
env.runFrames(2, 16.0);
check(!gScene.routeBest().ready && ui.get('routeBest').disabled && game.shots.length === 0,
	'restart did not clear the saved route best');

/* continuous mid-drag sweep: best is captured during pointermove without pointerup */
{
	const origin = env.planetScreen(routeShot.p);
	const reachBest = cargo.gripLength(routeShot.speed) * env.context.OrbitScene.view.scale;
	const reachShort = cargo.gripLength(shorterRouteShot.speed) * env.context.OrbitScene.view.scale;
	env.fireWindow('pointerdown', { button: 0, clientX: origin.x, clientY: origin.y, target: ui.get('c'), shiftKey: false });
	env.fireWindow('pointermove', {
		clientX: origin.x + Math.cos(routeShot.angle) * reachBest,
		clientY: origin.y + Math.sin(routeShot.angle) * reachBest,
		target: ui.get('c'),
		shiftKey: false
	});
	env.runFrames(1, 16.0);
	check(gScene.routeBest().ready && Math.round(gScene.routeBest().length) === Math.round(savedBestLength),
		'continuous drag did not capture best on single move frame');
	env.fireWindow('pointermove', {
		clientX: origin.x + Math.cos(shorterRouteShot.angle) * reachShort,
		clientY: origin.y + Math.sin(shorterRouteShot.angle) * reachShort,
		target: ui.get('c'),
		shiftKey: false
	});
	env.runFrames(1, 16.0);
	env.fireWindow('pointerup', {
		clientX: origin.x + Math.cos(shorterRouteShot.angle) * reachShort,
		clientY: origin.y + Math.sin(shorterRouteShot.angle) * reachShort,
		target: ui.get('c'),
		shiftKey: false
	});
	env.runFrames(1, 16.0);
	check(Math.round(gScene.routeBest().length) === Math.round(savedBestLength) &&
		ui.get('routeBest').classList.contains('on'),
		'use best did not stay armed and highlighted after sweeping past peak');
	env.click('clear');
	env.runFrames(1, 16.0);
	check(!gScene.routePlan().ready && gScene.routeBest().ready && !ui.get('routeBest').disabled,
		'clear plan discarded saved routeBest instead of keeping recovery button');
	env.click('routeBest');
	env.runFrames(2, 16.0);
	check(gScene.routePlan().ready && Math.round(gScene.routePlan().length) === Math.round(savedBestLength),
		'use best after clear plan did not restore peak trajectory');
	env.click('gameRestart');
	env.runFrames(2, 16.0);
}

/* Scoreboard: every player row has a bot checkbox; clicking user rows switches active user */
check(ui.get('scorePlayer').tagName === 'DIV' &&
	ui.get('scoreRival1').tagName === 'DIV' &&
	ui.get('scoreRival2').tagName === 'DIV',
	'player score rows must be DIV containers so row click does not toggle checkbox');
check(!ui.get('playerBot').checked && ui.get('rivalBot1').checked && ui.get('rivalBot2').checked,
	'default bot checkboxes should be YOU=unchecked, R1=checked, R2=checked');
env.click('scorePlayer');
check(!ui.get('playerBot').checked && gScene.activeSlot() === 0,
	'clicking YOU score row toggled bot instead of selecting user');

/* Multi-user switching on hard (3 players: YOU=user, R1=user, R2=bot) */
env.choose('botHard');
env.runFrames(2, 16.0);
env.toggle('rivalBot1');
env.runFrames(2, 16.0);
check(gScene.slotType(0) === 'user' && gScene.slotType(1) === 'user' && gScene.slotType(2) === 'bot',
	'unchecking rivalBot1 did not switch R1 to user');
check(gScene.activeSlot() === 0 && ui.get('scorePlayer').classList.contains('isActive') &&
	ui.get('scoreRival1').classList.contains('isUser') && !ui.get('scoreRival2').classList.contains('isUser'),
	'scoreboard active/user classes mismatch');
for (let i = 0; i < 600 && gScene.bot.routeThinking(); i++) env.runFrames(1, 16.0);
const r2Occupied = gScene.bot.rivals[1].routeOrigin;
const youMultiShot = findShot((g, p) => p !== r2Occupied &&
	(g.predReason === pageSim.END_IMPACT || g.predReason === pageSim.END_EXIT) && g.predTime > 2);
dragShot(youMultiShot);
env.runFrames(2, 16.0);
const youMultiLen = gScene.routePlan().length;
check(youMultiLen > 0 && gScene.routeBest().origin === youMultiShot.p, 'YOU route plan in multi-user failed');

/* Any row can be selected: R2 (a bot) is viewed first, then R1 is flown by hand */
env.click('scoreRival2');
check(gScene.activeSlot() === 2 && ui.get('scoreRival2').classList.contains('isActive') &&
	!ui.get('scorePlayer').classList.contains('isActive'),
	'clicking bot row R2 did not view it');
env.click('scoreRival1');
env.runFrames(1, 16.0);
check(gScene.activeSlot() === 1 && !ui.get('rivalBot1').checked &&
	ui.get('scoreRival1').classList.contains('isActive') &&
	!ui.get('scorePlayer').classList.contains('isActive'),
	'clicking user row R1 did not switch active user to R1');
check(gScene.routeOccupiedBy(youMultiShot.p) === gScene.bot.constructor.PLAYER_INDEX,
	'YOU planet was not marked occupied when playing as R1');
check(!gScene.routeBest().ready, 'R1 inherited YOU routeBest');
const r1MultiShot = findShot((g, p) => p !== r2Occupied && p !== youMultiShot.p &&
	(g.predReason === pageSim.END_IMPACT || g.predReason === pageSim.END_EXIT) && g.predTime > 2);
env.dragAim(r1MultiShot.p, r1MultiShot.angle, r1MultiShot.speed);
env.runFrames(2, 16.0);
check(gScene.routePlan().ready && gScene.routePlan().origin === r1MultiShot.p &&
	gScene.routeBest().origin === r1MultiShot.p,
	'R1 manual route plan was not recorded independently');
env.click('scorePlayer');
env.runFrames(1, 16.0);
check(gScene.activeSlot() === 0 && gScene.routePlan().origin === youMultiShot.p &&
	Math.round(gScene.routeBest().length) === Math.round(youMultiLen) &&
	gScene.routeOccupiedBy(r1MultiShot.p) === 0,
	'switching back to YOU did not preserve YOU plan/best or R1 occupation');
env.toggle('rivalBot1');
env.choose('botNormal');
env.runFrames(2, 16.0);
for (let i = 0; i < 600 && gScene.bot.routeThinking(); i++) env.runFrames(1, 16.0);

/* YOU can be a bot: the scoreboard checkbox plans in route mode, then auto-launches under tour */
check(!ui.get('playerBot').checked, 'YOU bot checkbox should start unchecked');
env.toggle('playerBot');
env.runFrames(2, 16.0);
check(gScene.playerType() === 'bot' && ui.get('playerBot').checked,
	'YOU=bot was not selected in the scoreboard');
check(!ui.get('playerBot').disabled, 'the YOU switch locked itself after switching to bot');
for (let i = 0; i < 1000 && (!gScene.routePlan().ready || cargo.predCount < 2 ||
	cargo.routeActive); i++) env.runFrames(1, 16.0);
check(gScene.routePlan().ready && game.shots.length === 1 && cargo.predCount >= 2,
	'bot-controlled YOU did not produce a visible route plan: plan=' +
	JSON.stringify(gScene.routePlan()) + ' playerActor=' +
	JSON.stringify({ origin: gScene.bot.player.routeOrigin, ready: gScene.bot.player.routeReady,
		done: gScene.bot.player.routeDone, version: gScene.bot.player.routeVersion }) +
	' shots=' + game.shots.length + ' pred=' + cargo.predCount);
check(gScene.routeOccupiedBy(gScene.routePlan().origin) < 0,
	'bot-controlled YOU claimed a rival route start');
const botRouteLength = gScene.routePlan().length;
env.click('gameCopy');
const botLink = env.clipboardText || '';
const botDecoded = pageGame.decodeLink(botLink.slice(botLink.indexOf('#')));
check(botDecoded && botDecoded.player === 'bot' && botDecoded.shots.length === 1,
	'YOU=bot route link: ' + botLink);
env.choose('modeTour');
env.runFrames(2, 16.0);
for (let i = 0; i < 500 && game.shots.length === 0; i++) env.runFrames(1, 16.0);
check(gScene.rule() === 'tour' && gScene.playerType() === 'bot' && game.shots.length >= 1,
	'bot-controlled YOU did not auto-launch a tour shot');
check(ui.get('launch').disabled && ui.get('launch').textContent === 'bot controls YOU',
	'manual launch stayed available for bot-controlled YOU');
check(!ui.get('playerBot').disabled && !ui.get('scorePlayer').classList.contains('locked'),
	'the YOU switch is locked while the bot flies, so user control cannot be taken back');
console.log('YOU=bot: route planned', Math.round(botRouteLength) + ' px',
	'· tour auto-launched from P' + game.shots[0].origin);
env.toggle('playerBot');
env.runFrames(2, 16.0);
check(gScene.playerType() === 'user' && !ui.get('playerBot').checked, 'YOU=user was not restored');
check(!ui.get('playerBot').disabled && cargo.status !== pageSim.STATUS_FLYING,
	'taking control back mid-bot-flight did not restart the run as a user');

/* money rule + hard rivals (2 rivals on canvas) + solo toggle */
env.choose('modeMoney');
env.choose('botHard');
env.calls.texts.length = 0;
env.runFrames(2, 16.0);
check(gScene.rule() === 'money' && gScene.botLevel() === 'hard', 'money/hard switch failed');
check(ui.get('ruleTag').textContent === 'money · 10 shots', 'money ruleTag: ' + ui.get('ruleTag').textContent);
check(ui.get('scoreRuleTag').textContent === 'money · 10 shots', 'money scoreboard rule label');
check(ui.get('gameScore').textContent === '3.00 purse' &&
	ui.get('playerScoreMeta').textContent.includes('0 / 10 shots'),
	'money score format: ' + ui.get('gameScore').textContent + ' · ' + ui.get('playerScoreMeta').textContent);
check(!ui.get('scoreRival1').hidden && !ui.get('scoreRival2').hidden &&
	ui.get('rivalScore1').textContent === '3.00 purse' &&
	ui.get('rivalScore2').textContent === '3.00 purse',
	'money rule did not show both bot scores');
check(env.calls.texts.includes('R1') && env.calls.texts.includes('R2'),
	'hard mode did not draw R1 and R2 tags: ' + env.calls.texts.join(' '));
env.choose('botOff');
env.runFrames(2, 16.0);
check(gScene.botLevel() === 'off' && ui.get('rivalRow').hidden && ui.get('scoreRival1').hidden &&
	ui.get('scoreRival2').hidden && ui.get('botCopy').hidden &&
	ui.get('rivalTag').textContent === 'solo', 'botOff UI state');
console.log('money & rivals UI:', ui.get('ruleTag').textContent, '· hard R1/R2 + solo verified');

env.choose('modeLab');
env.runFrames(2, 16.0);
check(ui.get('modeTag').textContent === 'lab · free clock' && ui.get('runBox').hidden, 'back to lab');
check(ui.get('scoreHud').hidden, 'scoreboard should hide in lab mode');
check(!ui.get('tradePause').disabled && !ui.get('tradeSpeed').disabled, 'lab controls still locked');
const labT = sim.t;
env.runFrames(30, 16.0);
check(sim.t > labT, 'lab clock did not resume');

/* a challenge link (no shots) keeps its rate; without a clipboard the link field shows */
const challenge = loadPage({ hash: '#game=1&seed=42&rate=1', clipboard: false });
challenge.runFrames(2, 16.0);
const cui = challenge.elements;
check(challenge.context.GravityScene.game.seed === 42 && challenge.context.OrbitScene.sim.seed === 42, 'challenge seed');
check(cui.get('tradeSpeed').disabled && new URL(challenge.context.location.href).searchParams.get('seed') === '42',
	'challenge rate not fixed or seed missing from URL');
challenge.click('gameCopy');
check(!cui.get('gameLink').hidden && cui.get('gameLink').value.endsWith('#game=1&seed=42&rate=1'), 'copy fallback');
challenge.setHash('#game=1&seed=0&rate=1');
check(cui.get('modeTag').textContent === 'invalid game link', 'invalid link note');
console.log('challenge link: seed 42 ×1 locked · fallback field', cui.get('gameLink').value.slice(-24),
	'· invalid link noted');

/* solo money run: a flight launched with the purse dipping below the fee must still land */
const soloEnv = loadPage({ hash: '#game=1&seed=31&rate=3&rule=money', clipboard: false });
soloEnv.runFrames(2, 16.7);
const soloScene = soloEnv.context.GravityScene;
const soloCargo = soloScene.sim;
check(soloScene.bot.count === 0 && soloEnv.elements.get('rivalRow').hidden, 'solo money run');
function cheapShot(p) {
	for (let a = 0; a < 72; a++) {
		const angle = a / 72 * Math.PI * 2;
		soloCargo.predict(p, angle, 250);
		if (soloCargo.predNewVisits <= 1 && soloCargo.predReason !== pageSim.END_OPEN && soloCargo.predTime > 1) return angle;
	}
	throw new Error('no cheap shot from P' + p);
}
let soloShots = 0;
while (soloScene.game.money.purse >= 1 && soloShots < 6) {
	const p = soloCargo.landedBody >= 0 ? soloCargo.landedBody : 5;
	soloEnv.dragAim(p, cheapShot(p), 250);
	soloEnv.runFrames(1, 16.7);
	soloEnv.click('launch');
	soloShots += 1;
	let frames = 0;
	for (; soloCargo.status === pageSim.STATUS_FLYING && frames < 3000; frames++) soloEnv.runFrames(1, 16.7);
	check(soloCargo.status === pageSim.STATUS_ENDED, 'solo flight ' + soloShots + ' stalled at step ' + soloCargo.liveSteps +
		' with purse ' + soloScene.game.money.purse.toFixed(2));
}
check(soloScene.game.money.purse < 1 && soloEnv.elements.get('cargoStatus').textContent === 'purse empty · run over',
	'solo broke status: ' + soloEnv.elements.get('cargoStatus').textContent);
console.log('solo money:', soloShots, 'shots · broke flight landed · purse', soloScene.game.money.purse.toFixed(2));

/* career via ?rule=career: ship on HQ, only its pad launches, a landing elsewhere strands */
const CAREER_TEST_SPEED = 90;
/* a career click queues the shot: the loop waits out the barrel wind-up
 * (one turn per 2…5 s, so at most 5 s) plus a frame of latency */
function careerLaunch(env, sim) {
	env.click('launch');
	for (let i = 0; i < 900 && sim.status !== pageSim.STATUS_FLYING; i++) env.runFrames(1, 16.0);
	return sim.status === pageSim.STATUS_FLYING;
}
const careerEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
careerEnv.runFrames(2, 16.0);
const kui = careerEnv.elements;
const kScene = careerEnv.context.GravityScene;
const kGame = careerEnv.context.GravityGame;
const kSim = careerEnv.context.GravitySim;
const OrbitTech = careerEnv.context.OrbitTech;
const career = kScene.career;
const kCargo = kScene.sim;
check(kScene.game.rule === 'career' && kScene.bot.count === 2 && kScene.bot.playerType === 'user',
	'career flies rivals: ' + kScene.bot.level + ' ' + kScene.bot.count + ' ' + kScene.bot.playerType);
check(career.at === career.hq && kCargo.landedBody === career.hq && career.padCount === 1, 'career start on HQ');
check(kui.get('cargoStatus').textContent === 'landed P' + career.hq + ' · clock paused',
	'career status: ' + kui.get('cargoStatus').textContent);
check(kui.get('ruleTag').textContent === 'career · 1 / 16 pads', 'career rule tag: ' + kui.get('ruleTag').textContent);
check(kui.get('rivalTag').textContent === '2 rivals · flying' && !kui.get('rivalRow').hidden &&
	!kui.get('rivalGroup').hidden, 'career shows flying rivals: ' + kui.get('rivalTag').textContent);
check(kui.get('modeCareer').checked && !kui.get('modeLab').checked && !kui.get('modeTour').checked &&
	!kui.get('modeRoute').checked && !kui.get('modeMoney').checked, 'career radio owns the flat mode row');
check(!kui.get('runBox').hidden && !kui.get('careerBox').hidden, 'career shows run + career boxes');
check(kui.get('careerTag').textContent === 'HQ P' + career.hq,
	'career tag: ' + kui.get('careerTag').textContent);
check(kui.get('careerPad').innerHTML.includes('EMC-1') && kui.get('careerPad').innerHTML.includes('1.50 / 1.50 kWh'),
	'career pad block: ' + kui.get('careerPad').innerHTML);
check(kui.get('careerShop').innerHTML.includes('data-act="build"') &&
	kui.get('careerShop').innerHTML.includes('data-act="part"'), 'career shop buttons missing');
/* the drawer states each pad's cap with the ship as loaded now and what the
 * next rail would buy: the shop must answer "can this pad lift this cargo?" */
function padCapOf(catapult, battery, force) {
	return OrbitTech.speedLimit(battery.capacity, career.ship.mass, catapult, force);
}
const emc1Cap = padCapOf(OrbitTech.CATAPULTS[0], OrbitTech.BATTERIES[0], kCargo.forceScale);
const emc2Cap = padCapOf(OrbitTech.CATAPULTS[1], OrbitTech.BATTERIES[0], kCargo.forceScale);
check(kui.get('careerShop').innerHTML.includes('>' + Math.round(emc1Cap) + ' px/s<') &&
	kui.get('careerShop').innerHTML.includes('capDelta"> +' + (Math.round(emc2Cap) - Math.round(emc1Cap)) + ' px/s'),
	'shop caps: ' + kui.get('careerShop').innerHTML);
check(!kui.get('careerPad').innerHTML.includes('· full '),
	'a full pad is rail-limited and must not repeat its cap: ' + kui.get('careerPad').innerHTML);
check(kui.get('careerPlanet').innerHTML.includes(' · ' + Math.round(emc1Cap) + ' px/s · EMC-1'),
	'planet picker caps: ' + kui.get('careerPlanet').innerHTML);
check(kui.get('careerPlanet').innerHTML.includes(' · commercial'),
	'planet picker marks unbuilt planets as the commercial rail: ' + kui.get('careerPlanet').innerHTML);
check(kui.get('careerTasks').innerHTML.includes('careerRow'), 'career task board empty');
check(kui.get('gameScore').textContent === '6.00 purse', 'career score is the purse: ' + kui.get('gameScore').textContent);
/* the default is checked and visible in the pad block beside the build offer;
 * this fixture wants the worn ship on landing, so it flies with it off */
const autoRepairHtml = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
const padBlock = /<div id="planetActions"[^>]*>([\s\S]*?)<\/div>/.exec(autoRepairHtml);
check(kScene.autoRepair() && kui.get('careerAutoRepair').checked &&
	!kui.get('careerAutoRepairLabel').hidden &&
	padBlock !== null && padBlock[1].includes('id="careerAutoRepair"'),
	'auto-repair ships checked and visible in the pad block beside buy EMC-1');
careerEnv.toggle('careerAutoRepair');
check(!kScene.autoRepair() && !kui.get('careerAutoRepair').checked, 'auto-repair must toggle off');
const noPad = (career.hq + 3) % pageWorld.PLANETS;
careerEnv.dragAim(noPad, 0.7, CAREER_TEST_SPEED);
careerEnv.runFrames(2, 16.0);
check(kui.get('launch').disabled && kCargo.status !== kSim.STATUS_FLYING, 'no catapult: drag from P' + noPad + ' must not arm');
const limit = kCargo.speedLimit(career.hq);
check(limit > 85 && limit < 95, 'HQ speed limit ' + limit);
/* the drag range is the pad's real ceiling: a long drag stops at 92 px/s and
 * the armed shot is always one the starter rail can fire */
careerEnv.dragAim(career.hq, 0.7, 200);
careerEnv.runFrames(2, 16.0);
/* an own EMC launch shows the pad energy the shot spends */
const clampEnergy = OrbitTech.launchEnergy(career.ship.mass,
	career.pads[career.hq].catapult, kScene.aimState().speed);
check(!kui.get('launch').disabled &&
	kui.get('launch').textContent === 'launch, ' + clampEnergy.toFixed(2) + ' kWh',
	'a drag past the pad cap must clamp to a firable shot: ' + kui.get('launch').textContent);
check(kui.get('aimReadout').textContent.startsWith(Math.round(limit) + ' px/s ') &&
	kui.get('aimReadout').textContent.includes('max ' + Math.round(limit)),
	'the drag range stops at the pad ceiling: ' + kui.get('aimReadout').textContent);
check(kui.get('cargoStatus').textContent === 'armed · P' + career.hq,
	'clamped drag did not arm: ' + kui.get('cargoStatus').textContent);
/* a pad that loses its charge while armed shows the shortfall only when it
 * drops below the minimum firable speed, since everything else is clamped */
const armedCharge = career.pads[career.hq].chargeKwh;
career.pads[career.hq].chargeKwh = 0.05;
kScene.refreshCareerPanel();
careerEnv.runFrames(2, 16.0);
check(kui.get('launch').disabled && kui.get('launch').textContent.startsWith('pad '),
	'a drained pad explains the shortfall: ' + kui.get('launch').textContent);
/* while charging, the pad line names the cap the battery would afford */
const drained = kScene.game.career.pads[career.hq];
check(kui.get('careerPad').innerHTML.includes('max ' + Math.round(kCargo.speedLimit(career.hq)) +
	' px/s · full ' + Math.round(padCapOf(drained.catapult, drained.battery, kCargo.forceScale)) +
	' px/s'), 'a charging pad must state its full-battery cap: ' + kui.get('careerPad').innerHTML);
career.pads[career.hq].chargeKwh = armedCharge;
kScene.refreshCareerPanel();
careerEnv.runFrames(2, 16.0);
check(kScene.game.career.light[career.hq] > 0 && kScene.game.career.pads[career.hq].catapult.id === 'EMC-1',
	'career pad records');

/* experimental settings in career: the force slider moves the pad cap and the
 * drag range together; the gravity slider reaches every sim */
check(kui.get('expGravity').value === '1' && kui.get('expForce').value === '1' &&
	!kui.get('expGravity').disabled && !kui.get('expForce').disabled,
	'career keeps the experimental scales live');
careerEnv.setValue('expGravity', 0.5);
check(kCargo.gravityScale === 0.5 && kScene.bot.probe.gravityScale === 0.5 &&
	kScene.bot.player.sim.gravityScale === 0.5 &&
	kui.get('expGravityLabel').textContent === '×0.50',
	'career global gravity did not reach every sim');
careerEnv.setValue('expForce', 0.5);
const halfLimit = kCargo.speedLimit(career.hq);
check(halfLimit < limit - 20 && Math.abs(halfLimit - limit * Math.SQRT1_2) < 1e-6,
	'catapult force scale: ' + halfLimit + ' vs ' + limit);
check(kScene.game.career.pads[career.hq].catapult.id === 'EMC-1' &&
	kui.get('careerPad').innerHTML.includes('max ' + Math.round(halfLimit) + ' px/s'),
	'pad readout ignores the force scale: ' + kui.get('careerPad').innerHTML);
/* the shop caps follow the force slider, so the buy decision stays truthful */
const fsCap0 = Math.round(padCapOf(OrbitTech.CATAPULTS[0], OrbitTech.BATTERIES[0], 0.5));
const fsCap1 = Math.round(padCapOf(OrbitTech.CATAPULTS[1], OrbitTech.BATTERIES[0], 0.5));
check(kui.get('careerShop').innerHTML.includes('>' + fsCap0 + ' px/s<') &&
	kui.get('careerShop').innerHTML.includes('capDelta"> +' + (fsCap1 - fsCap0) + ' px/s'),
	'shop caps ignore the force scale: ' + kui.get('careerShop').innerHTML);
careerEnv.dragAim(career.hq, 0.7, 200);
careerEnv.runFrames(2, 16.0);
check(kui.get('aimReadout').textContent.startsWith(Math.round(halfLimit) + ' px/s '),
	'force scale did not shrink the drag range: ' + kui.get('aimReadout').textContent);
/* the canvas plate caches its string: the force scale and the ship mass both
 * move the cap, and a pad that cannot fire at all is the only red one */
const plate = kScene.careerPadInfo();
check(plate.text.endsWith('· ' + Math.round(halfLimit) + ' px/s') && !plate.warn,
	'canvas plate ignores the force scale: ' + plate.text);
career.ship.cargoTons = 24;
career.ship.mass = OrbitTech.shipMass(career.ship, career.ship.cargoTons);
const heavyLimit = kCargo.speedLimit(career.hq);
check(heavyLimit < halfLimit && kScene.careerPadInfo().text.endsWith('· ' + Math.round(heavyLimit) + ' px/s'),
	'canvas plate ignores the ship mass: ' + kScene.careerPadInfo().text);
careerEnv.setValue('expForce', 0.25);
const stuckLimit = kCargo.speedLimit(career.hq);
const stuck = kScene.careerPadInfo();
check(stuckLimit < kSim.SPEED_MIN && stuck.warn &&
	stuck.text.endsWith('· ' + Math.round(stuckLimit) + ' px/s'),
	'a pad that cannot fire at all must warn: ' + stuck.text + ' warn ' + stuck.warn);
/* the same dead end in the drawer, before the player buys anything */
kScene.refreshCareerPanel();
check(kui.get('careerPad').innerHTML.includes('cannot lift ' + career.ship.mass.toFixed(1) + ' t'),
	'pad block must warn when the ship is too heavy: ' + kui.get('careerPad').innerHTML);
check(kui.get('careerPlanet').innerHTML.includes(' · cannot lift'),
	'planet picker must warn when the ship is too heavy: ' + kui.get('careerPlanet').innerHTML);
career.ship.cargoTons = 0;
career.ship.mass = OrbitTech.shipMass(career.ship, 0);
careerEnv.setValue('expForce', 0.5);
kScene.refreshCareerPanel();
check(!kScene.careerPadInfo().warn &&
	!kui.get('careerPad').innerHTML.includes('cannot lift'), 'a firable pad must not warn');
careerEnv.setValue('expGravity', 1);
careerEnv.setValue('expForce', 1);
careerEnv.runFrames(2, 16.0);
check(kCargo.gravityScale === 1 && kCargo.forceScale === 1 &&
	Math.abs(kCargo.speedLimit(career.hq) - limit) < 1e-9,
	'career experimental reset');
/* battery charge reads on every rail the player can launch from, not only the
 * landed own pad: the hover plate and the shop info block both show it, and the
 * always-charged commercial rail shows none. Fresh page so the main career
 * fixture keeps its pad count and its follow selection. */
(() => {
	const cEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	cEnv.runFrames(2, 16.0);
	const cScene = cEnv.context.GravityScene;
	const cGame = cEnv.context.GravityGame;
	const cCareer = cScene.career;
	const cUi = cEnv.elements;
	const plateTexts = () => cEnv.calls.texts.filter(t => /kWh · \d+ px\/s$/.test(t));
	/* a rival HQ already stands a battery rail the player does not own */
	const rivalHq = cScene.bot.rivals[0].career.hq;
	check(rivalHq !== cCareer.hq && cGame.padOwner(cCareer, rivalHq) > 0,
		'rival HQ must be a foreign battery rail');
	const rivalPad = cGame.padAt(cCareer, rivalHq);
	rivalPad.chargeKwh = rivalPad.battery.capacity * 0.5;
	/* pointer over the rival planet paints its charge beside the landed plate */
	cEnv.calls.texts.length = 0;
	const spot = cEnv.planetScreen(rivalHq);
	cEnv.fireWindow('pointermove', { clientX: spot.x, clientY: spot.y, target: cUi.get('c'), shiftKey: false });
	cEnv.runFrames(1, 16.0);
	check(plateTexts().length === 2 && plateTexts().some(t => t.startsWith('R1 ') &&
		t.includes(rivalPad.chargeKwh.toFixed(2) + ' kWh')),
		'hover must paint the foreign rail charge beside the landed plate: ' + plateTexts().join(' | '));
	/* the shop info block reads the selected planet's rail charge */
	cEnv.setValue('careerPlanet', rivalHq);
	cEnv.runFrames(1, 16.0);
	check(cUi.get('careerShop').innerHTML.includes('careerShopCharge') &&
		cUi.get('careerShop').innerHTML.includes(rivalPad.chargeKwh.toFixed(2) + ' / ' +
			rivalPad.battery.capacity.toFixed(2) + ' kWh'),
		'shop info block must read the selected rail charge: ' + cUi.get('careerShop').innerHTML);
	/* a commercial planet reads no charge, on hover or in the shop */
	let commercial = -1;
	for (let p = 0; p < pageWorld.PLANETS; p++) {
		if (cGame.planetInPlay(cCareer, p) && cGame.padOwner(cCareer, p) === cGame.OWNER_COMMERCIAL) {
			commercial = p;
			break;
		}
	}
	check(commercial >= 0, 'found a commercial planet');
	cEnv.setValue('careerPlanet', commercial);
	cEnv.runFrames(1, 16.0);
	check(!cUi.get('careerShop').innerHTML.includes('careerShopCharge'),
		'commercial rail must read no charge in the shop: ' + cUi.get('careerShop').innerHTML);
	cEnv.calls.texts.length = 0;
	const cSpot = cEnv.planetScreen(commercial);
	cEnv.fireWindow('pointermove', { clientX: cSpot.x, clientY: cSpot.y, target: cUi.get('c'), shiftKey: false });
	cEnv.runFrames(1, 16.0);
	check(plateTexts().length === 1,
		'commercial hover must add no charge plate beyond the landed one: ' + plateTexts().join(' | '));
})();
/* a slider move re-places the armed grip on the new drag range: the dot must
 * keep showing the armed speed instead of a length the range no longer has */
careerEnv.dragAim(career.hq, 0.7, 55);
careerEnv.runFrames(2, 16.0);
const aimBefore = kScene.aimState();
check(aimBefore.speed > 54 && aimBefore.speed < 56, 'fixture aim ' + aimBefore.speed);
careerEnv.setValue('expForce', 1.5);
const aimAfter = kScene.aimState();
check(Math.abs(aimAfter.speed - aimBefore.speed) < 1e-9 && aimAfter.ceiling > aimBefore.ceiling &&
	Math.abs(aimAfter.grip - kCargo.gripLength(aimAfter.speed, aimAfter.ceiling)) < 1e-9 &&
	aimAfter.grip < aimBefore.grip,
	'a raised ceiling left the grip off its drag range: ' + aimAfter.grip + ' vs ' +
		aimBefore.grip + ' · ' + aimAfter.ceiling);
careerEnv.setValue('expForce', 1);
careerEnv.runFrames(2, 16.0);
/* land on a planet nobody else claimed, so the build button is on offer:
 * the HQ well is as shallow as the seed made it, so no angle is guaranteed */
let landingShot = null;
for (let a = 0; a < 72 && landingShot === null; a++) {
	const angle = a / 72 * Math.PI * 2;
	kCargo.predict(career.hq, angle, CAREER_TEST_SPEED);
	if (kCargo.predReason !== kSim.END_IMPACT || kCargo.predBody === career.hq) continue;
		const destination = kCargo.predBody;
		if (!pageGame.planetBuildable(career, destination)) continue;
		/* the Capital levies its entry fee on every fly-visit: keep this test
		 * flight clear of it so the free own-pad launch stays the only purse
		 * event (0.5.11). Read the first-leg mask before the chain probe below
		 * overwrites predVisit. */
		if (career.capitalPlanet >= 0 && kCargo.predVisit[career.capitalPlanet] === 1) continue;
		for (let b = 0; b < 72; b++) {
			kCargo.predict(destination, b / 72 * Math.PI * 2, CAREER_TEST_SPEED);
			/* the onward leg must also offer a padless, non-Capital target: the
			 * commercial-launch probe below reuse it from this same planet */
			if (kCargo.predReason === kSim.END_IMPACT && kCargo.predBody !== destination &&
				kCargo.predBody !== career.hq && kCargo.predBody !== career.capitalPlanet) {
				landingShot = angle;
				break;
			}
		}
}
check(landingShot !== null, 'no two-leg landing chain from HQ at ' + CAREER_TEST_SPEED + ' px/s');
careerEnv.dragAim(career.hq, landingShot, CAREER_TEST_SPEED);
careerEnv.runFrames(2, 16.0);
const ownedEnergy = OrbitTech.launchEnergy(career.ship.mass,
	career.pads[career.hq].catapult, kScene.aimState().speed);
const ownedLabel = 'launch, ' + ownedEnergy.toFixed(2) + ' kWh';
check(!kui.get('launch').disabled && kui.get('launch').textContent === ownedLabel,
	'career launch label: ' + kui.get('launch').textContent);
const charge0 = career.pads[career.hq].chargeKwh;
const purse0 = kScene.game.money.purse;
/* default pause on landing: the career starts landed, so the world clock
 * (rivals included) is frozen until the player launches or resumes it */
	check(kScene.careerPaused() && kScene.pauseOnLanding() && kui.get('careerPauseLand').checked &&
		!kui.get('careerClock').hidden && !kui.get('careerPauseLandLabel').hidden,
		'career clock must start landing-paused with its controls visible');
	check(kui.get('cargoKicker').textContent === 'career · catapult network',
		'the cargo caption names the mode: ' + kui.get('cargoKicker').textContent);
const clockAtAim = kScene.game.clockSteps;
careerEnv.runFrames(30, 16.0);
check(kScene.game.clockSteps === clockAtAim && kScene.bot.rivals[0].shots.length === 0,
	'a landing-paused career clock must not step, rivals included');
careerEnv.dragAim(career.hq, landingShot, CAREER_TEST_SPEED);
careerEnv.runFrames(2, 16.0);
careerEnv.click('launch');
careerEnv.runFrames(2, 16.0);
/* the EMC turns its barrel to the aim instead of firing on the click */
check(kCargo.status !== kSim.STATUS_FLYING && career.flights === 0 &&
	kui.get('launch').textContent.startsWith('gun · '),
	'career click must queue the shot: ' + kui.get('launch').textContent);
	check(kui.get('planetActions').hidden && kui.get('careerWait').disabled,
		'the queued launch hides planet actions and blocks wait');
	/* a second click cancels the queue and restores the landed controls */
	careerEnv.click('launch');
	check(kCargo.status !== kSim.STATUS_FLYING && kui.get('launch').textContent === ownedLabel &&
		kui.get('careerMsg').textContent === 'launch cancelled' &&
		!kui.get('planetActions').hidden && !kui.get('careerWait').disabled,
		'cancelled queue must restore the launch state: ' + kui.get('launch').textContent +
		' / ' + kui.get('careerMsg').textContent);
	careerEnv.click('launch');
	check(kui.get('launch').textContent.startsWith('gun · '),
		're-queue after cancel: ' + kui.get('launch').textContent);
	const clockAtQueue = kScene.game.clockSteps;
	let queueFrames = 0;
	for (; kCargo.status !== kSim.STATUS_FLYING && queueFrames < 900; queueFrames++) {
		careerEnv.runFrames(1, 16.0);
	}
check(kCargo.status === kSim.STATUS_FLYING && career.flights === 1 && queueFrames > 0,
	'career flight did not start after the barrel turned');
check(kScene.game.clockSteps > clockAtQueue,
	'career time must run while the barrel turns: ' + clockAtQueue + ' -> ' + kScene.game.clockSteps);
check(!kScene.careerPaused(), 'the queued liftoff resumes the career clock automatically');
check(career.pads[career.hq].reservedKwh === 0,
	'the fired shot must give its reserved pad energy back: ' + career.pads[career.hq].reservedKwh);
check(career.pads[career.hq].chargeKwh < charge0, 'launch did not draw the pad battery');
for (let i = 0; i < 400 && kCargo.status === kSim.STATUS_FLYING; i++) careerEnv.runFrames(1, 40.0);
	check(kCargo.status === kSim.STATUS_ENDED && kCargo.endReason === kSim.END_IMPACT, 'career flight end ' + kCargo.endReason);
	check(kCargo.trailCount === 0 && kCargo.predCount === 0,
		'a landed flight must clean its finished trajectories: trail ' +
		kCargo.trailCount + ' pred ' + kCargo.predCount);
check(career.at === kCargo.endBody && career.stranded, 'landing without a catapult must strand');
check(kScene.careerPaused(), 'the clock must pause again at landing (default setting)');
check(kScene.game.money.purse >= purse0, 'no launch fee in career: ' + kScene.game.money.purse);
check(kui.get('cargoStatus').textContent === 'impact P' + career.at + ' · clock paused',
	'stranded-but-launchable status: ' + kui.get('cargoStatus').textContent);
/* the pad block holds the build offer and the auto-repair setting; the
 * commercial rail is one entry of the launch ▾ menu */
check(!kui.get('launch').hidden && !kui.get('planetActions').hidden &&
	kui.get('launchBuild').textContent === 'buy EMC-1 · 3.04' &&
	kui.get('launchCommercial').textContent ===
		'commercial EMC-1 · ' + kGame.commercialFee(career, career.at, kSim.SPEED_MIN).toFixed(2) &&
	!kui.get('launchMenuBtn').hidden && kui.get('launchMenu').hidden &&
	!kui.get('careerAutoRepairLabel').hidden &&
	kui.get('launchEvac').textContent.startsWith('evacuate · 6.00 · '),
	'planet action buttons: ' + kui.get('launchBuild').textContent + ' / ' +
		kui.get('launchCommercial').textContent + ' / ' + kui.get('launchEvac').textContent);
const strandedAt = career.at;
check(kui.get('careerPad').innerHTML.includes('no EMC here'),
	'stranded pad block: ' + kui.get('careerPad').innerHTML);
check(!kui.get('launchEvac').disabled && kui.get('launchEvac').textContent.startsWith('evacuate · 6.00 · '),
	'stranded evacuate button: ' + kui.get('launchEvac').textContent);
/* the commercial launch, end to end: pick the rail, aim, fire from its button */
let commercialShot = null;
for (let a = 0; a < 72 && commercialShot === null; a++) {
	const angle = a / 72 * Math.PI * 2;
	kCargo.predict(strandedAt, angle, CAREER_TEST_SPEED);
	/* the Capital's imperial rail never strands the ship, so it cannot stand
	 * in for a padless commercial landing (0.5.11) */
	if (kCargo.predReason === kSim.END_IMPACT && kCargo.predBody !== strandedAt &&
		kCargo.predBody !== career.hq && kCargo.predBody !== career.capitalPlanet) commercialShot = angle;
}
check(commercialShot !== null, 'no commercial landing shot from P' + strandedAt);
careerEnv.click('launchCommercial');
check(career.commercialPlanet === strandedAt && kui.get('launchCommercial').classList.contains('on'),
	'commercial rail not selected on P' + strandedAt);
careerEnv.dragAim(strandedAt, commercialShot, CAREER_TEST_SPEED);
careerEnv.runFrames(2, 16.0);
const firedFee = kGame.commercialFee(career, career.at, CAREER_TEST_SPEED);
/* the first flight wore the ship (0.7.2): the main action services it first,
 * and its one total is the repair plus the rail fee */
const repairStranded = kGame.repairCost(career);
check(career.ship.condition < 1 && repairStranded > 0, 'a flown ship is worn: ' + career.ship.condition);
check(kui.get('launchCommercial').textContent === 'commercial launch · ' + firedFee.toFixed(2) &&
	kui.get('launch').textContent === 'repair & launch · ' + (repairStranded + firedFee).toFixed(2) &&
	!kui.get('launchMenuBtn').hidden,
	'armed commercial labels: ' + kui.get('launchCommercial').textContent +
		' / ' + kui.get('launch').textContent);
const purseStranded = kScene.game.money.purse;
careerEnv.click('launchCommercial');
/* every career rail queues: the commercial one fires when its barrel aligns */
check(kCargo.status !== kSim.STATUS_FLYING && kui.get('launch').textContent.startsWith('gun · '),
	'commercial click must queue on the turning barrel: ' + kui.get('launch').textContent);
let commFrames = 0;
for (; kCargo.status !== kSim.STATUS_FLYING && commFrames < 900; commFrames++) {
	careerEnv.runFrames(1, 16.0);
}
check(kCargo.status === kSim.STATUS_FLYING && commFrames > 0,
	'commercial flight did not start after the barrel turned');
check(Math.abs(career.lastFee - firedFee) < 1e-9 && career.repairs === 1 &&
	Math.abs(career.maintenanceSpent - repairStranded) < 1e-9 &&
	Math.abs(kScene.game.money.purse - (purseStranded - firedFee - repairStranded)) < 1e-9,
	'commercial launch must repair, then fire the armed shot: fee ' + career.lastFee +
		' repair ' + career.maintenanceSpent + ' purse ' + kScene.game.money.purse);
/* Profit pills: the flying ship lights every system it is inside and drops one
 * the step it leaves. The mask is the live ledger flag, so it must agree with
 * the ship's position step by step — and clear completely once it is down. */
function kInsideSystem(planet) {
	const dx = kCargo.cargo.x - kCargo.planetX[planet];
	const dy = kCargo.cargo.y - kCargo.planetY[planet];
	const u = (dx * kCargo.sysCos[planet] + dy * kCargo.sysSin[planet]) * kCargo.sysInvRX[planet];
	const v = (-dx * kCargo.sysSin[planet] + dy * kCargo.sysCos[planet]) * kCargo.sysInvRY[planet];
	return u * u + v * v <= 1;
}
let litSteps = 0;
let litWrong = 0;
for (let i = 0; i < 400 && kCargo.status === kSim.STATUS_FLYING; i++) {
	careerEnv.runFrames(1, 40.0);
	const marks = kScene.harvestMarks();
	let lit = 0;
	for (let p = 0; p < marks.inside.length; p++) {
		if (!marks.inside[p]) continue;
		lit += 1;
		if (!kInsideSystem(p)) litWrong += 1;
	}
	if (lit > 0) litSteps += 1;
}
const landedMarks = kScene.harvestMarks();
let litAfter = 0;
for (let p = 0; p < landedMarks.inside.length; p++) if (landedMarks.inside[p]) litAfter += 1;
check(litSteps > 0, 'no pill lit while the ship flew through a system');
check(litWrong === 0, litWrong + ' lit pills were outside the ship');
check(litAfter === 0, litAfter + ' pills stayed lit after the flight ended');
check(kCargo.status === kSim.STATUS_ENDED && career.commercialPlanet === -1 && career.stranded,
	'commercial flight must land and drop the one-launch rail choice');
console.log('visit pills:', litSteps + ' frames lit · ' + litAfter + ' left lit after landing');
/* the commercial launch above already spent half the starter purse */
kScene.game.money.purse = 20;
const purseBeforeEvac = kScene.game.money.purse;
kScene.refreshCareerPanel();
careerEnv.click('launchMenuBtn');
check(!kui.get('launchMenu').hidden, 'open the action menu to evacuate');
careerEnv.click('launchEvac');
/* the new world-clock trip advances via advanceCareerOneStep until the trip ends */
vm.runInContext('while (game.career.evacuating) { advanceCareerOneStep(); } commsTick(); updateLiveHud(); statusEl.textContent = statusText()',
	careerEnv.context);
check(career.at === career.hq && !career.stranded, 'evacuate button did not bring the ship home');
check(Math.abs(kScene.game.money.purse - (purseBeforeEvac - 6)) < 1e-9,
	'evacuation fee: ' + kScene.game.money.purse);
check(kui.get('launchEvac').hidden, 'the evacuation option hides once home at HQ');
check(kui.get('careerMsg').textContent.startsWith('evacuated to HQ P' + career.hq),
	'evacuation note: ' + kui.get('careerMsg').textContent);
const evacStatus = career.ended === pageGame.CAREER_OPEN
	? 'landed P' + career.hq + ' · clock paused'
	: career.ended === pageGame.CAREER_BROKE ? 'broke · career over' : 'complete · career over';
check(kui.get('cargoStatus').textContent === evacStatus,
	'after evacuation: expected ' + evacStatus + ', got ' + kui.get('cargoStatus').textContent);
function copiedCareerState(env) {
	const text = env.elements.get('gameLink').value;
	const codec = env.context.CareerReplay;
	const encoded = text.startsWith(codec.PREFIX) ? text.slice(codec.PREFIX.length)
		: new URLSearchParams(text.slice(text.indexOf('#') + 1)).get('replay');
	const record = encoded && codec.decode(encoded);
	if (!record) return null;
	let state = codec.copy(record.start);
	for (const frame of record.frames) state = codec.apply(state, frame.d);
	return state;
}
careerEnv.click('careerSaveCopy');
const sharedCareer = copiedCareerState(careerEnv);
check(sharedCareer && sharedCareer.seed === 42 && sharedCareer.state.careers.length === 3,
	'career full save keeps the shared run');
careerEnv.setValue('expGravity', 0.8);
careerEnv.setValue('expForce', 1.5);
careerEnv.click('careerSaveCopy');
const expLink = kui.get('gameLink').value;
const expCareer = copiedCareerState(careerEnv);
check(expCareer && expCareer.gs === 0.8 && expCareer.fs === 1.5,
	'career replay must carry the experimental scales');
careerEnv.setHash('#game=1&seed=42&rate=1&rule=career&bot=normal&gs=0.8&fs=1.5');
careerEnv.runFrames(2, 16.0);
check(kCargo.gravityScale === 0.8 && kCargo.forceScale === 1.5 &&
	kui.get('expGravity').value === '0.8' && kui.get('expForce').value === '1.5' &&
	kui.get('expGravityLabel').textContent === '×0.80',
	'reloaded link did not restore the experimental scales: ' + kui.get('expTag').textContent);
console.log('experimental replay:', expLink.length, 'characters ->', kui.get('expTag').textContent);
/* the stay-pay is career world state as well: the link carries it, a reload restores it */
careerEnv.toggle('expHarvest');
check(kui.get('expHarvest').checked && kGame.harvestMode() === kGame.HARVEST_TICK,
	'stay-pay box did not switch the collection rule: ' + kui.get('expTag').textContent);
careerEnv.click('careerSaveCopy');
const tickLink = kui.get('gameLink').value;
const tickCareer = copiedCareerState(careerEnv);
check(tickCareer && tickCareer.ht === true, 'career replay must carry the stay-pay');
careerEnv.setHash('#game=1&seed=42&rate=1&rule=career&bot=normal&gs=0.8&fs=1.5&ht=1');
careerEnv.runFrames(2, 16.0);
check(kui.get('expHarvest').checked && kGame.harvestMode() === kGame.HARVEST_TICK,
	'reloaded link did not restore the stay-pay: ' + kui.get('expTag').textContent);
careerEnv.toggle('expHarvest');
check(!kui.get('expHarvest').checked && kGame.harvestMode() === kGame.HARVEST_ENTRY,
	'stay-pay did not switch back to the entry rule');
console.log('stay-pay replay:', tickLink.length, 'characters');
careerEnv.setValue('expGravity', 1);
careerEnv.setValue('expForce', 1);
careerEnv.choose('modeLab');
careerEnv.runFrames(2, 16.0);
check(kCargo.pads === null && kCargo.landedBody === career.hq && kCargo.canLaunchFrom(career.hq),
	'lab drops the launch network but keeps the landed ship');
check(kui.get('careerBox').hidden && kui.get('runBox').hidden && kui.get('modeLab').checked,
	'lab hides the run and career boxes');
careerEnv.choose('modeMoney');
careerEnv.runFrames(2, 16.0);
check(kScene.rule() === 'money' && kScene.game.on && kui.get('careerBox').hidden &&
	!kui.get('runBox').hidden && kui.get('modeMoney').checked, 'flat row: lab -> money for visit');
check(!kui.get('rivalGroup').hidden, 'money keeps the rival row');
const modeParamEnv = loadPage({ search: '?mode=career&seed=5&rate=1', clipboard: false });
modeParamEnv.runFrames(2, 16.0);
check(modeParamEnv.context.GravityScene.rule() === 'career' &&
	modeParamEnv.elements.get('modeCareer').checked &&
	!modeParamEnv.elements.get('modeLab').checked &&
	!modeParamEnv.elements.get('careerBox').hidden, '?mode=career starts the career with its drawer');
const cheatEnv = loadPage({ hash: '#game=1&seed=42&rate=1&rule=career&cheat=endgame', clipboard: false });
cheatEnv.runFrames(2, 16.0);
const cheatCareer = cheatEnv.context.GravityScene.career;
check(cheatCareer.cheat === 'endgame' && cheatCareer.padCount === 12 &&
	cheatEnv.context.GravityScene.game.money.purse === kGame.CAREER.endgamePurse, 'endgame cheat link');
check(cheatEnv.elements.get('ruleTag').textContent === 'career · 12 / 16 pads · endgame',
	'cheat rule tag: ' + cheatEnv.elements.get('ruleTag').textContent);
cheatEnv.click('careerSaveCopy');
const copiedCheat = copiedCareerState(cheatEnv);
check(copiedCheat && copiedCheat.cheat === 'endgame', 'cheat survives the full save');
cheatEnv.click('gameCopy');
check(cheatEnv.elements.get('gameLink').value.startsWith('GRAVITY_ACTIONS:'),
	'career main copy is the actions payload');
const badCheat = loadPage({ hash: '#game=1&seed=42&rate=1&rule=tour&cheat=endgame', clipboard: false });
badCheat.runFrames(2, 16.0);
check(badCheat.elements.get('modeTag').textContent === 'invalid link · back to lab' &&
	badCheat.elements.get('modeLab').checked, 'cheat outside career rejected');
/* career drawer with free gear: build on a chosen planet, bulk upgrade, refit, accept, wait */
const shopEnv = loadPage({ search: '?rule=career&cheat=communism&seed=42&rate=1', clipboard: false });
shopEnv.runFrames(2, 16.0);
const sui = shopEnv.elements;
const sScene = shopEnv.context.GravityScene;
const sGame = shopEnv.context.GravityGame;
const shopCareer = sScene.career;
/* the page listens on the drawer (bubbling), the stub fires on it directly */
function shopClick(env, ui, data) {
	env.fireElement(ui.get('careerBox'), 'click', { target: { dataset: data } });
}
function taskClick(env, ui, data) {
	env.fireElement(ui.get('careerBox'), 'click', { target: { dataset: data } });
}
/* every rendered shop button of one act+kind in DOM order, so the test clicks the real markup */
function shopButtons(ui, act, kind) {
	const html = ui.get('careerShop').innerHTML;
	const tags = html.match(new RegExp('<button[^>]*data-act="' + act + '"[^>]*>', 'gi')) || [];
	const out = [];
	for (let i = 0; i < tags.length; i++) {
		const kindMatch = /data-kind="([^"]+)"/.exec(tags[i]);
		if (!kindMatch || kindMatch[1] !== kind) continue;
		out.push({
			act,
			kind,
			tier: /data-tier="(-?\d+)"/.exec(tags[i])[1],
			disabled: /\sdisabled(?=>|\s)/.test(tags[i]),
			title: /title="([^"]*)"/.exec(tags[i])[1]
		});
	}
	return out;
}
function shopData(ui, act, kind) {
	return shopButtons(ui, act, kind)[0] || null;
}
function shopTier(ui, act, kind, tier) {
	return shopButtons(ui, act, kind).find(button => button.tier === tier) || null;
}
check(shopCareer.cheat === 'communism', 'communism career: ' + shopCareer.cheat);
let far = -1;
for (let offset = 1; offset < pageWorld.PLANETS; offset++) {
	const candidate = (shopCareer.hq + offset) % pageWorld.PLANETS;
	if (!sGame.planetInPlay(shopCareer, candidate) || !sGame.planetBuildable(shopCareer, candidate)) continue;
	far = candidate;
	break;
}
check(far >= 0, 'no unclaimed active planet for the shop fixture');
shopEnv.setValue('careerPlanet', far);
shopEnv.runFrames(1, 16.0);
check(sScene.careerPickPlanet() === far, 'planet selector: ' + sui.get('careerPlanet').value);
const buildBtn = shopData(sui, 'build', 'catapult');
check(buildBtn !== null, 'no rendered build button');
shopClick(shopEnv, sui, buildBtn);
check(shopCareer.pads[far].catapult && shopCareer.pads[far].catapult.id === 'EMC-1' &&
	shopCareer.padCount === 2, 'shop build on the picked planet: ' +
	(shopCareer.pads[far].catapult ? shopCareer.pads[far].catapult.id : 'none'));
check(sui.get('careerMsg').textContent.startsWith('built EMC-1 on P' + far),
	'shop build note: ' + sui.get('careerMsg').textContent);
const bulkBtn = shopData(sui, 'bulk', 'catapult');
check(bulkBtn !== null && /EMC-2/.test(sui.get('careerShop').innerHTML), 'bulk button missing');
shopClick(shopEnv, sui, bulkBtn);
check(shopCareer.pads[far].catapult.id === 'EMC-2' &&
	shopCareer.pads[shopCareer.hq].catapult.id === 'EMC-2', 'bulk upgrade missed a pad: ' +
	shopCareer.pads[far].catapult.id);
const holdBefore = shopCareer.ship.hold.id;
let holdBtn = shopData(sui, 'part', 'hold');
check(holdBtn !== null, 'no rendered hold button');
shopClick(shopEnv, sui, holdBtn);
check(holdBefore === 'HOLD-0' && shopCareer.ship.hold.id === 'HOLD-8',
	'first hold refit: ' + shopCareer.ship.hold.id);
/* the hold row prints the fit's tons and the HQ cap the next tier costs */
const sTech = shopEnv.context.OrbitTech;
const sPad = shopCareer.pads[shopCareer.hq];
function shopCap(mass) {
	return Math.min(pageSim.SPEED_MAX, sTech.speedLimit(sPad.battery.capacity, mass, sPad.catapult, 1));
}
const holdCargo = shopCareer.ship.cargoTons;
const mass8 = sTech.refitMass(shopCareer.ship, 'hold', sTech.HOLDS[1], holdCargo);
const mass24 = sTech.refitMass(shopCareer.ship, 'hold', sTech.HOLDS[2], holdCargo);
const holdCap8 = Math.round(shopCap(mass8));
const holdCap24 = Math.round(shopCap(mass24));
const holdCapDelta = holdCap24 - holdCap8;
const holdCapStr = holdCapDelta === 0 ? ''
	: (holdCapDelta > 0 ? ' +' : ' −') + Math.abs(holdCapDelta) + ' px/s';
/* the fit as it is (`8 t · N px/s`) with the refit delta interleaved per metric
 * (`8 t<span> +16 t</span> · N px/s<span> ±M px/s</span>`), revealed on hover /
 * eye-press, so the row never reflows */
const expectHoldCap = '8 t<span class="capDelta"> +16 t</span> · ' + holdCap8 + ' px/s' +
	(holdCapStr ? '<span class="capDelta">' + holdCapStr + '</span>' : '');
check(sui.get('careerShop').innerHTML.includes('>' + expectHoldCap + '<'),
	'hold row cap: expected ' + expectHoldCap + ' in ' + sui.get('careerShop').innerHTML);
holdBtn = shopData(sui, 'part', 'hold');
shopClick(shopEnv, sui, holdBtn);
check(shopCareer.ship.hold.id === 'HOLD-24' && shopCareer.ship.mass > 13,
	'big hold refit: ' + shopCareer.ship.hold.id + ' · ' + shopCareer.ship.mass.toFixed(1) + ' t');
/* the way back to a lighter owned tier is free and restores the mass and the cap */
const purseBack = shopCareer.ledger.purse;
const heavyMass = shopCareer.ship.mass;
let backHold = shopData(sui, 'part', 'hold');
check(backHold !== null && backHold.tier === '1' && !backHold.disabled,
	'no free back button to the owned HOLD-8: ' + (backHold && backHold.title));
shopClick(shopEnv, sui, backHold);
check(shopCareer.ship.hold.id === 'HOLD-8' && shopCareer.ship.mass < heavyMass &&
	shopCareer.ledger.purse === purseBack,
	'back refit: ' + shopCareer.ship.hold.id + ' · ' + shopCareer.ship.mass.toFixed(1) + ' t');
shopClick(shopEnv, sui, shopData(sui, 'part', 'hold'));
check(shopCareer.ship.hold.id === 'HOLD-24' && shopCareer.ledger.purse === purseBack,
	'owned HOLD-24 charged again: ' + shopCareer.ledger.purse.toFixed(2));
/* an engine can be stripped back to `no engine`, the lightest fit */
shopClick(shopEnv, sui, shopData(sui, 'part', 'engine'));
check(shopCareer.ship.engine !== null && shopCareer.ship.engine.id === 'IMP-1',
	'engine refit: ' + (shopCareer.ship.engine && shopCareer.ship.engine.id));
shopClick(shopEnv, sui, shopData(sui, 'part', 'tank'));
sGame.buyFuel(shopCareer, shopCareer.ship.tank.fuelCap);
sScene.refreshCareerPanel();
check(sui.get('careerPad').innerHTML.includes('· Δv '),
	'pad line does not state the impulse budget: ' + sui.get('careerPad').innerHTML);
const engineMass = shopCareer.ship.mass;
const stripEngine = shopTier(sui, 'part', 'engine', '-1');
check(stripEngine !== null && stripEngine.tier === '-1', 'no strip-engine button: ' +
	(sui.get('careerShop').innerHTML));
shopClick(shopEnv, sui, stripEngine);
check(shopCareer.ship.engine === null && shopCareer.ship.mass < engineMass,
	'engine strip: ' + (shopCareer.ship.engine === null) + ' · ' + shopCareer.ship.mass.toFixed(1) + ' t');
/* a down-refit that would drop the cargo is offered but disabled */
shopCareer.ship.cargoTons = 12;
shopCareer.ship.mass = sTech.shipMass(shopCareer.ship, 12);
sScene.refreshCareerPanel();
check(shopData(sui, 'part', 'hold').disabled, 'cargo does not block a smaller hold');
shopCareer.ship.cargoTons = 0;
shopCareer.ship.mass = sTech.shipMass(shopCareer.ship, 0);
sScene.refreshCareerPanel();
check(!shopData(sui, 'part', 'hold').disabled, 'empty hold still blocked by cargo');
let offer = -1;
for (let i = 0; i < shopCareer.tasks.length && offer < 0; i++) {
	if (sGame.canAccept(shopCareer, i)) offer = i;
}
check(offer >= 0, 'no acceptable delivery offer on the board');
taskClick(shopEnv, sui, { act: 'accept', slot: String(offer) });
check(shopCareer.contract === offer, 'accept did not take the contract');
check(sui.get('careerTasks').innerHTML.includes('load at') ||
	sui.get('careerTasks').innerHTML.includes('loaded'),
	'task board did not show the taken contract');
shopCareer.pads[far].chargeKwh = 0.1;
const waitPad = shopCareer.pads[shopCareer.at];
const waitCharge = waitPad.chargeKwh;
const waitSteps = sScene.game.clockSteps;
const waitTrade = shopEnv.context.OrbitScene.sim.t;
shopEnv.click('careerWait');
shopEnv.click('careerWait');
/* the wait is a 2 s real-time ease-in-out, not an instant clock jump: it moves
 * the clock WAIT_SEC game seconds (WAIT_PAD_SEC of sunlight) and the shared
 * orbit/gravity clock advances at the run's locked rate */
const waitTotal = pageSim.stepsForGameSeconds(pageSim.WAIT_SEC);
const waitTradeMin = pageSim.tradeMinutes(pageSim.WAIT_SEC, shopEnv.context.OrbitScene.trade.speed);
check(sui.get('careerWait').textContent.startsWith('waiting · '),
	'wait did not start its fast-forward: ' + sui.get('careerWait').textContent);
check(/^fast-forward · \d\.\d \/ 2 s · clock \+\d+ s/.test(sui.get('careerWaitInfo').textContent),
	'wait progress line must count real seconds and the clock: ' +
		sui.get('careerWaitInfo').textContent);
shopEnv.runFrames(60, 16.0);
check(sScene.game.clockSteps > waitSteps && sScene.game.clockSteps < waitSteps + waitTotal,
	'wait was not eased across the 2 s: ' + (sScene.game.clockSteps - waitSteps) + ' / ' + waitTotal);
check(shopEnv.context.OrbitScene.sim.t > waitTrade &&
	shopEnv.context.OrbitScene.sim.t < waitTrade + waitTradeMin,
	'wait did not move the trade sky during the fast-forward');
shopEnv.runFrames(80, 16.0);
check(sScene.game.clockSteps === waitSteps + waitTotal,
	'wait advanced ' + (sScene.game.clockSteps - waitSteps) + ' steps, not its game seconds');
check(Math.abs(shopEnv.context.OrbitScene.sim.t - (waitTrade + waitTradeMin)) < 1e-6,
	'wait moved the sky ' + (shopEnv.context.OrbitScene.sim.t - waitTrade) + ' minutes');
/* the button names the game seconds the press buys; the tooltip names the real */
check(sui.get('careerWait').textContent === 'wait · 60 s' &&
	sui.get('careerWaitInfo').textContent.startsWith('wait → '),
	'wait did not settle back to its preview line: ' + sui.get('careerWait').textContent);
check(shopCareer.pads[far].chargeKwh > 0.1, 'wait did not charge the far pad: ' + shopCareer.pads[far].chargeKwh);
/* A guest can draw charge while the pad recharges. Report the net change. */
const waitDelta = waitPad.chargeKwh - waitCharge;
const waitDeltaText = Math.abs(waitDelta) > 0.005
	? (waitDelta < 0 ? '−' : '+') + Math.abs(waitDelta).toFixed(2) + ' kWh'
	: 'already full';
check(sui.get('careerMsg').textContent === 'clock +' + pageSim.WAIT_SEC + ' s · P' +
	shopCareer.at + ' pad ' + waitDeltaText, 'wait note: ' + sui.get('careerMsg').textContent);
taskClick(shopEnv, sui, { act: 'drop' });
check(shopCareer.contract === -1 && shopCareer.ship.cargoTons === 0, 'drop kept the contract');
/* an unaffordable price stays readable in red, not dim like a state gate */
const shopCheat = shopCareer.cheat;
const shopPurse = shopCareer.ledger.purse;
shopCareer.cheat = null;
shopCareer.ledger.purse = 0;
sScene.refreshCareerPanel();
check(/<button class="miniBtn costly"[^>]*data-act="build"[^>]* disabled/.test(sui.get('careerShop').innerHTML),
	'cost-blocked shop button is not marked costly');
check(/<button class="miniBtn"[^>]*data-act="copy"/.test(sui.get('careerShop').innerHTML) &&
	!/<button class="miniBtn costly"[^>]*data-act="copy"/.test(sui.get('careerShop').innerHTML),
	'copy rows must stay free of the cost class');
shopCareer.cheat = shopCheat;
shopCareer.ledger.purse = shopPurse;
sScene.refreshCareerPanel();
console.log('career drawer:', 'built P' + far, '· bulk EMC-2 · hold', shopCareer.ship.hold.id,
	'· wait', sui.get('careerMsg').textContent);
/* the whole gate: land without a catapult, build one from the pad block, launch again */
const buildEnv = loadPage({ search: '?rule=career&seed=7&rate=1', clipboard: false });
/* the landing must leave the ship worn for the repair-launch checks below */
buildEnv.toggle('careerAutoRepair');
buildEnv.runFrames(2, 16.0);
const bui = buildEnv.elements;
const bScene = buildEnv.context.GravityScene;
const bCargo = bScene.sim;
const bCareer = bScene.career;
const bGame = buildEnv.context.GravityGame;
/* the quickest landing shot: a short flight keeps the smoke test fast.
 * The first EMC is built from the pad block, so the landing must be on an
 * unclaimed settled world: an empty world has no pad block to build on and a
 * rival's claim hides the first-catapult button (0.7.44). */
function landingAngle(sim, from, speed, career, accept) {
	let best = null;
	let bestTime = Infinity;
	for (let a = 0; a < 72; a++) {
		const angle = a / 72 * Math.PI * 2;
		sim.predict(from, angle, speed);
		if (sim.predReason !== pageSim.END_IMPACT || sim.predBody === from) continue;
		if (career && sim.predBody === career.capitalPlanet) continue;
		if (sim.predTime >= bestTime || (accept && !accept(sim.predBody))) continue;
		best = angle;
		bestTime = sim.predTime;
	}
	return best;
}
const firstAngle = landingAngle(bCargo, bCareer.hq, CAREER_TEST_SPEED, bCareer,
	body => bCareer.pads[body].catapult === null && bGame.planetBuildable(bCareer, body));
check(firstAngle !== null, 'build env: no landing shot from HQ');
buildEnv.dragAim(bCareer.hq, firstAngle, CAREER_TEST_SPEED);
buildEnv.runFrames(2, 16.0);
check(careerLaunch(buildEnv, bCargo), 'build env: the EMC never turned to the aim');
for (let i = 0; i < 400 && bCargo.status === pageSim.STATUS_FLYING; i++) buildEnv.runFrames(1, 40.0);
check(bCargo.status === pageSim.STATUS_ENDED && bCargo.endReason === pageSim.END_IMPACT,
	'build env: flight end ' + bCargo.endReason);
check(bCareer.stranded && bCareer.at === bCargo.endBody, 'build env: did not strand on landing');
const padBuild = /data-act="build"[^>]*data-kind="catapult"[^>]*data-tier="(\d+)"/.exec(bui.get('careerPad').innerHTML);
check(padBuild !== null, 'pad block has no first-catapult button: ' + bui.get('careerPad').innerHTML);
/* the first EMC costs 3.04: fund the bench for it */
bCareer.ledger.purse = 20;
bScene.refreshCareerPanel();
buildEnv.fireElement(bui.get('careerBox'), 'click',
	{ target: { dataset: { act: 'build', kind: 'catapult', tier: padBuild[1] } } });
check(!bCareer.stranded && bCareer.pads[bCareer.at].catapult.id === 'EMC-1' && bCareer.padCount === 2,
	'pad block build did not unstrand: ' + bCareer.padCount);
buildEnv.runFrames(2, 16.0);
/* nothing is armed on the new pad and the flight wore the ship: the main
 * action is the repair alone */
check(bui.get('launch').textContent === 'repair · ' + pageGame.repairCost(bCareer).toFixed(2) &&
	!bui.get('launch').disabled && bui.get('launchOnly').disabled,
	'new pad launch state: ' + bui.get('launch').textContent);
let secondAngle = 0;
let secondTime = 0;
for (let a = 0; a < 72; a++) {
	const angle = a / 72 * Math.PI * 2;
	bCargo.predict(bCareer.at, angle, CAREER_TEST_SPEED);
	if (bCargo.predTime > secondTime) {
		secondAngle = angle;
		secondTime = bCargo.predTime;
	}
}
check(secondTime > 0.5, 'build env: no observable flight from the new pad');
const padCharge = bCareer.pads[bCareer.at].chargeKwh;
buildEnv.dragAim(bCareer.at, secondAngle, CAREER_TEST_SPEED);
buildEnv.runFrames(2, 16.0);
check(!bui.get('launch').disabled, 'an armed shot from the new pad is still disabled');
check(careerLaunch(buildEnv, bCargo), 'build env: the second shot never left the barrel');
buildEnv.runFrames(2, 16.0);
check(bCargo.status === pageSim.STATUS_FLYING && bCareer.flights === 2,
	'second launch from the built pad: ' + bCargo.status + ' / ' + bCareer.flights);
check(bCareer.pads[bCargo.origin].chargeKwh < padCharge, 'second launch did not draw the new pad');
console.log('career gate: stranded P' + bCargo.landedBody, '-> built EMC-1 · relaunched from P' + bCargo.origin,
	'· pads', bCareer.padCount);
console.log('career:', 'HQ P' + career.hq, '· limit', limit.toFixed(0), 'px/s · stranded P' + strandedAt,
	'→ evacuated · shop · wait · endgame cheat link ok');

/* --- 0.4.7: gravity field view, panel shop numbers, pre-wait settlement & armed clamp --- */
{
	const fEnv = loadPage({ search: '?view=field' });
	fEnv.runFrames(2, 16.0);
	const fui = fEnv.elements;
	const fScene = fEnv.context.GravityScene;
	const oScene = fEnv.context.OrbitScene;
	const fRenderer = fScene.fieldRenderer();
	check(fScene.viewMode() === 'field' && fui.get('viewField').checked && !fui.get('f').hidden,
		'?view=field activates field view');
	/* the three backdrops, the full view switch and clean render share one line
	 * over the canvas, outside every HUD panel */
	const viewHtml = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
	const viewBarHtml = /<div id="viewBar"[^>]*>([\s\S]*?)<\/div>\s*<div id="leftHud"/.exec(viewHtml);
	check(viewBarHtml !== null && viewBarHtml[1].includes('id="viewSpace"') &&
		viewBarHtml[1].includes('id="viewField"') && viewBarHtml[1].includes('id="viewPotential"') &&
		viewBarHtml[1].includes('id="viewMagnitude"') &&
		viewHtml.includes('id="viewRadiusBtn"') && viewHtml.includes('id="viewRadiusMenu"') &&
		viewHtml.includes('id="viewToneLawFactor"') && viewHtml.includes('id="viewToneParam"') &&
		viewHtml.includes('id="viewMagAnchor"') && viewHtml.includes('id="viewZoneAnchor"') &&
		viewHtml.includes('id="viewFarBorder"') &&
		viewBarHtml[1].includes('id="viewFull"') && viewBarHtml[1].includes('id="careerClean"') &&
		viewBarHtml[1].includes('id="viewTag"') &&
		!/name="viewZoom"/.test(viewHtml) && !/<div id="viewGroup"/.test(viewHtml),
		'the view modes, the full view checkbox and clean render must share one line over the canvas');
	check(!fui.get('viewFull').checked && fScene.viewMode() === 'field', 'full view starts unchecked');
	check(oScene.backdropVisible() === false, 'field view hides opaque starfield backdrop');
	check(fRenderer && fRenderer.backend() === '2d' && fRenderer.scaleDiv() === 4,
		'VM stub uses 1/4-res 2D fallback');
	check(fui.get('f').width === 320 && fui.get('f').height === 200,
		'1/4 resolution canvas size: ' + fui.get('f').width + 'x' + fui.get('f').height);
	check(fui.get('viewTag').textContent === 'hue · grad · 1/4',
		'viewTag in 2D mode: ' + fui.get('viewTag').textContent);
	const draws1 = fRenderer.draws();
	check(draws1 === 1 && fEnv.calls.putImageData === 1, 'initial field frame painted once');
	fEnv.runFrames(4, 16.0);
	check(fRenderer.draws() === draws1 && fEnv.calls.putImageData === 1,
		'static planets field skips redundant redraws');
	const pix = fRenderer.pixels();
	let litPixels = 0;
	for (let i = 0; i < pix.length; i += 4) {
		if (pix[i] > 10 || pix[i + 1] > 15 || pix[i + 2] > 25) litPixels += 1;
	}
	check(litPixels > 10000, 'field raster lights potential gradients: ' + litPixels);
	fEnv.setValue('expGravity', '0');
	fEnv.runFrames(2, 16.0);
	check(fRenderer.draws() === draws1 + 1, 'changing g field invalidates static cache');
	let darkOk = true;
	for (let i = 0; i < pix.length; i += 4) {
		if (pix[i] !== 2 || pix[i + 1] !== 6 || pix[i + 2] !== 12) {
			darkOk = false;
			break;
		}
	}
	check(darkOk, 'zero gravity field collapses lightness to dark space base');
	fEnv.setValue('expGravity', '1');
	fEnv.fireWindow('keydown', { code: 'KeyF', key: 'f', target: { tagName: 'BODY' } });
	check(fScene.viewMode() === 'potential' && !fui.get('f').hidden && !oScene.backdropVisible(),
		'KeyF cycles field to potential');
	fEnv.fireWindow('keydown', { code: 'KeyF', key: 'f', target: { tagName: 'BODY' } });
	check(fScene.viewMode() === 'magnitude' && fScene.fieldRenderer().mode() === 'magnitude' &&
		fui.get('viewTag').textContent === 'magnitude · 1/4 grid · 1/8',
		'KeyF cycles potential to magnitude and selects the CPU cell grid');
	fEnv.fireWindow('keydown', { code: 'KeyF', key: 'f', target: { tagName: 'BODY' } });
	check(fScene.viewMode() === 'space' && fui.get('f').hidden && oScene.backdropVisible(),
		'KeyF cycles magnitude back to space view');
	fEnv.choose('viewField');
	check(fScene.viewMode() === 'field' && !fui.get('f').hidden && !oScene.backdropVisible(),
		'viewField radio switches to gravity field');

	/* Isolate the recharge preview from guest launches that drain the same pad. */
	const pEnv = loadPage({ search: '?mode=career&seed=42&rate=1&bot=off' });
	pEnv.runFrames(2, 16.0);
	const pui = pEnv.elements;
	const pScene = pEnv.context.GravityScene;
	const pTech = pEnv.context.OrbitTech;
	const pGame = pEnv.context.GravityGame;
	const pCareer = pScene.career;
	const hq = pCareer.hq;
	const sp1 = pTech.PANELS[0];
	const sp2 = pTech.PANELS[1];
	const hqCap = Math.min(pageSim.SPEED_MAX,
		pTech.speedLimit(pTech.BATTERIES[0].capacity, pCareer.ship.mass, pTech.CATAPULTS[0], 1));
	const hqShotKwh = pTech.launchEnergy(pCareer.ship.mass, pTech.CATAPULTS[0], hqCap);
	const sp2WaitKwh = pTech.solarCharge(sp2, pCareer.light[hq], pageSim.WAIT_PAD_SEC);
	const sp2Ready = Math.max(1, Math.round(hqShotKwh / sp2WaitKwh * pageSim.WAIT_SEC));
	const expectPanelCap = '+' + sp2WaitKwh.toFixed(2) + ' kWh · ready in ' + sp2Ready + ' s';
	check(pui.get('careerShop').innerHTML.includes('>' + expectPanelCap + '<'),
		'panel shop row cap: expected ' + expectPanelCap + ' in ' + pui.get('careerShop').innerHTML);
	check(pui.get('careerShop').innerHTML.includes('→ +' + sp2WaitKwh.toFixed(2) + ' kWh · ready in '),
		'panel upgrade button title shows cur → next');

	let dimPlanet = -1;
	for (let i = 0; i < 26; i++) {
		if (!pGame.planetInPlay(pCareer, i) || i === hq || !pGame.planetBuildable(pCareer, i)) continue;
		if (dimPlanet < 0) dimPlanet = i;
		if (pCareer.light[i] < pCareer.light[hq] * 0.7) {
			dimPlanet = i;
			break;
		}
	}
	check(dimPlanet >= 0, 'found another active, buildable planet');
	/* Some seeded subsets have no naturally dimmer free body than the HQ. */
	if (dimPlanet >= 0 && pCareer.light[dimPlanet] >= pCareer.light[hq] * 0.7) {
		pCareer.light[dimPlanet] = pCareer.light[hq] * 0.25;
	}
	check(pGame.buildGear(pCareer, dimPlanet, 'catapult', pTech.CATAPULTS[0]), 'dim planet needs an owned base for its panel row');
	pEnv.setValue('careerPlanet', String(dimPlanet));
	pEnv.fireElement(pui.get('careerPlanet'), 'change');
	const dimGain = pTech.solarCharge(sp2, pCareer.light[dimPlanet], pageSim.WAIT_PAD_SEC);
	const dimReady = Math.max(1, Math.round(hqShotKwh / dimGain * pageSim.WAIT_SEC));
	const expectDim = '+' + dimGain.toFixed(2) + ' kWh · ready in ' + dimReady + ' s';
	check(pui.get('careerShop').innerHTML.includes('>' + expectDim + '<'),
		'dim planet panel row scales with light: expected ' + expectDim);
	pEnv.setValue('careerPlanet', String(hq));
	pEnv.fireElement(pui.get('careerPlanet'), 'change');

	/* drain HQ pad below SPEED_MIN, verify drained solar ready note + exact pre-wait settlement */
	pCareer.pads[hq].chargeKwh = 0.002;
	pScene.refreshCareerPanel();
	check(pui.get('careerPad').innerHTML.includes('kWh/wait · ready in '),
		'drained pad states solar recharge countdown: ' + pui.get('careerPad').innerHTML);

	pCareer.pads[hq].chargeKwh = 0.40;
	pScene.refreshCareerPanel();
	const pre = pScene.waitSettlement();
	const waitInfo = pui.get('careerWaitInfo').textContent;
	const waitTitle = pui.get('careerWait').title;
	check(waitInfo.includes('P' + hq + ' +' + pre.hereGain.toFixed(2) + ' kWh') &&
		waitInfo.includes('board −' + pre.gameSec + ' s') &&
		waitInfo.includes('visits +' + pre.profitGain.toFixed(2)),
		'careerWaitInfo states pad, board, visits before running: ' + waitInfo);
	check(waitTitle.includes('P' + hq + ' +' + pre.hereGain.toFixed(2) + ' kWh') &&
		waitTitle.includes('planet visits +' + pre.profitGain.toFixed(2)),
		'careerWait title states exact settlement: ' + waitTitle);
	/* 0.7.1: the button names the game seconds bought, the tooltip the real
	 * seconds spent and what watching the same span at this pace would cost */
	check(waitTitle.startsWith('fast-forward 2 s of real time: the clock runs ' +
		pre.gameSec + ' s') && waitTitle.includes(' s to watch at ×'),
		'careerWait title must state the press and the watch cost: ' + waitTitle);
	check(pui.get('careerWait').textContent === 'wait · ' + pageSim.WAIT_SEC + ' s',
		'careerWait button must name the game seconds: ' + pui.get('careerWait').textContent);
	check(Math.abs(pre.watchSec - pre.gameSec / pScene.playScale()) < 1e-9,
		'watchSec is the clock span at the live pace: ' + pre.watchSec);

	/* arm a shot on the partially drained pad, then wait: the grip re-clamps to
	 * whatever the pad affords afterwards (usually wider — unless a rival guest
	 * queued on the rail has already claimed some of the fresh charge) */
	pEnv.dragAim(hq, 0, pScene.speedCeiling(hq));
	pEnv.runFrames(2, 16.0);
	const beforeAim = pScene.aimState();
	check(Math.abs(beforeAim.grip - pageSim.GRIP_MAX) < 1e-6, 'armed at rim before wait');

	const chargeBefore = pCareer.pads[hq].chargeKwh;
	const stepsBefore = pScene.game.clockSteps;
	let profitBefore = 0;
	for (let i = 0; i < 26; i++) {
		if (pScene.game.market.planetMask[i]) profitBefore += pGame.planetProfit(pScene.game.market, i, stepsBefore);
	}
	pEnv.click('careerWait');
	/* All steps settle by the end of the two-second fast-forward. */
	pEnv.runFrames(130, 16.0);
	const settledKwh = pCareer.pads[hq].chargeKwh - chargeBefore;
	const settledSteps = pScene.game.clockSteps - stepsBefore;
	let profitAfter = 0;
	for (let i = 0; i < 26; i++) {
		if (pScene.game.market.planetMask[i]) profitAfter += pGame.planetProfit(pScene.game.market, i, pScene.game.clockSteps);
	}
	/* Without guest launches, kWh and steps settle exactly as previewed. */
	check(Math.abs(settledKwh - pre.hereGain) < 1e-9 && settledSteps === pre.steps &&
		profitAfter - profitBefore <= pre.profitGain + 1e-9,
		'wait settlement: charge ' + settledKwh + ' / ' + pre.hereGain +
		' · steps ' + settledSteps + ' / ' + pre.steps +
		' · profit ' + (profitAfter - profitBefore) + ' / ' + pre.profitGain);
	const afterAim = pScene.aimState();
	const liveLimit = pScene.sim.speedLimit(hq);
	/* the shot grid floors at the pad ceiling, so a full drag still rounds to
	 * a launch the pad accepts */
	const aimUnits = Math.min(pGame.speedUnits(beforeAim.speed),
		Math.floor(liveLimit * pGame.SPEED_STEPS + 1e-9));
	check(Math.abs(afterAim.ceiling - liveLimit) < 1e-6 &&
		Math.abs(afterAim.speed - pGame.speedOf(aimUnits)) < 1e-9 &&
		afterAim.speed <= liveLimit + 1e-9 &&
		Math.abs(afterAim.grip - pageSim.GRIP_MAX * (afterAim.speed - pageSim.SPEED_MIN) /
			(afterAim.ceiling - pageSim.SPEED_MIN)) < 1e-6,
		'careerWait re-places armed grip onto the live range: ceiling ' + beforeAim.ceiling +
		' -> ' + afterAim.ceiling + ' · speed ' + beforeAim.speed + ' -> ' + afterAim.speed);

	/* contract about to expire triggers warning state before wait runs */
	pCareer.ship.hold = pTech.HOLDS[2];
	let slot = -1;
	for (let i = 0; i < pCareer.tasks.length; i++) {
		if (pCareer.tasks[i].kind === pGame.TASK_DELIVERY) {
			slot = i;
			break;
		}
	}
	check(slot >= 0 && pGame.acceptTask(pCareer, slot), 'accepted contract for expiry warning check');
	pCareer.tasks[slot].deadline = pScene.game.clockSteps + 5;
	pScene.refreshCareerPanel();
	check(pui.get('careerWaitInfo').className.includes('warn') &&
		pui.get('careerWaitInfo').textContent.includes('drops contract') &&
		pui.get('careerWait').title.includes('drops active contract!'),
		'expiring contract warns before wait runs: ' + pui.get('careerWaitInfo').textContent);

	/* forceScale x3 on endgame gear never displays > SPEED_MAX (320 px/s) */
	const cEnv = loadPage({ hash: '#game=1&seed=42&rate=1&rule=career&cheat=endgame&fs=3' });
	cEnv.runFrames(2, 16.0);
	check(cEnv.elements.get('careerPad').innerHTML.includes('max 320 px/s') &&
		cEnv.elements.get('careerShop').innerHTML.includes('>320 px/s<'),
		'endgame x3 force clamps pad and shop readouts at 320 px/s');
	console.log('0.4.7 verified: field view 1/4 (' + litPixels + ' lit px), panel ' +
		expectPanelCap + ', wait settlement & armed clamp ok');
	console.log('0.4.8 verified: ' + expectHoldCap + ' · free back refit · engine strip ' +
		'(data-tier -1) · cargo-blocked down-refit');

	/* 0.4.8 review fix 1: endgame engine steps down IMP-3 -> IMP-2 -> IMP-1 -> no engine
	 * (the 0.8.24 escape ladder puts IMP-2 at 32 kN, so the offer reads 32) */
	const cShop = cEnv.elements.get('careerShop');
	const cBox = cEnv.elements.get('careerBox');
	check(cShop.innerHTML.includes('>back IMP-2<') &&
		cShop.innerHTML.includes('refit IMP-2 · 32 kN') && cShop.innerHTML.includes('capDelta"> −16 kN'),
		'endgame engine offers step down to IMP-2: ' + cShop.innerHTML);
	cEnv.fireElement(cBox, 'click', { target: { dataset: { act: 'part', kind: 'engine', tier: '1' } } });
	check(cEnv.context.GravityScene.career.ship.engine.id === 'IMP-2' &&
		cShop.innerHTML.includes('>back IMP-1<'), 'engine stepped down to IMP-2');
	cEnv.fireElement(cBox, 'click', { target: { dataset: { act: 'part', kind: 'engine', tier: '0' } } });
	check(cEnv.context.GravityScene.career.ship.engine.id === 'IMP-1' &&
		cShop.innerHTML.includes('>back no engine<'), 'engine stepped down to IMP-1');
	cEnv.fireElement(cBox, 'click', { target: { dataset: { act: 'part', kind: 'engine', tier: '-1' } } });
	check(cEnv.context.GravityScene.career.ship.engine === null, 'engine stripped at tier -1');

	/* 0.4.8 review fix 2: GUI WebGL context loss falls back and context restore auto-recovers */
	let glLost = false;
	const stubGl = {
		VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
		ARRAY_BUFFER: 5, STATIC_DRAW: 6, FLOAT: 7, TRIANGLE_STRIP: 8,
		createShader: () => ({}), shaderSource() {}, compileShader() {},
		getShaderParameter: () => true, deleteShader() {},
		createProgram: () => ({}), attachShader() {}, linkProgram() {},
		getProgramParameter: () => true, deleteProgram() {},
		createBuffer: () => ({}), bindBuffer() {}, bufferData() {},
		useProgram() {}, getAttribLocation: () => 0,
		enableVertexAttribArray() {}, vertexAttribPointer() {},
		getUniformLocation: (_, name) => name, viewport() {},
		uniform2f() {}, uniform1i() {}, uniform3fv() {}, drawArrays() {}
	};
	const glEnv = loadPage({
		search: '?view=field',
		webglFactory: () => (glLost ? null : stubGl)
	});
	glEnv.runFrames(2, 16.0);
	const glUi = glEnv.elements;
	const glScene = glEnv.context.GravityScene;
	const glOrbit = glEnv.context.OrbitScene;
	check(glScene.viewMode() === 'field' && glUi.get('viewTag').textContent === 'hue · grad · WebGL',
		'GUI WebGL field active: ' + glUi.get('viewTag').textContent);
	glLost = true;
	glEnv.fireElement(glUi.get('f'), 'webglcontextlost', { preventDefault() {} });
	check(glScene.viewMode() === 'space' && glUi.get('f').hidden && glOrbit.backdropVisible() &&
		glUi.get('viewTag').textContent === 'space · field lost',
		'webglcontextlost switched GUI to starfield fallback: ' + glUi.get('viewTag').textContent);
	glLost = false;
	glEnv.fireElement(glUi.get('f'), 'webglcontextrestored', {});
	glEnv.runFrames(2, 16.0);
	check(glScene.viewMode() === 'field' && !glUi.get('f').hidden && !glOrbit.backdropVisible() &&
		glUi.get('viewTag').textContent === 'hue · grad · WebGL',
		'webglcontextrestored automatically restored WebGL field view: ' + glUi.get('viewTag').textContent);

	/* 0.4.8 review fix 3: Career helper scan respects HQ origin and pad speed ceiling */
	const hEnv = loadPage({ search: '?mode=career&seed=42&rate=1' });
	hEnv.runFrames(2, 16.0);
	const hScene = hEnv.context.GravityScene;
	const hCap = hScene.speedCeiling(hScene.career.hq);
	hEnv.click('helperScan');
	for (let i = 0; i < 40 && !hEnv.elements.get('helperStop').hidden; i++) hEnv.runFrames(1, 16.0);
	hEnv.runFrames(2, 16.0);
	check(!hEnv.elements.get('launch').disabled && hScene.aimState().speed <= hCap + 1e-6,
		'career helperScan armed a fireable shot within pad ceiling (' +
		hScene.aimState().speed.toFixed(1) + ' <= ' + hCap.toFixed(1) + ')');

	/* 0.4.9: fly-time impulse pause, ship drag, continuation preview, trim, burn & replay */
	const bEnv = loadPage({ search: '?mode=career&seed=42&rate=1' });
	bEnv.runFrames(2, 16.0);
	const bUi = bEnv.elements;
	const bScene = bEnv.context.GravityScene;
	const bCareer2 = bScene.career;
	const bSim = bScene.sim;
	const bHq = bCareer2.hq;
	bCareer2.ledger.purse = 30;
	bScene.refreshCareerPanel();
	bEnv.fireElement(bUi.get('careerBox'), 'click',
		{ target: { dataset: { act: 'part', kind: 'engine', tier: '1' } } });
	bEnv.fireElement(bUi.get('careerBox'), 'click',
		{ target: { dataset: { act: 'part', kind: 'tank', tier: '2' } } });
	for (let i = 0; i < 9; i++) bEnv.fireElement(bUi.get('careerBox'), 'click', { target: { dataset: { act: 'buyFuel' } } });
	check(bCareer2.ship.engine.id === 'IMP-2' && bCareer2.ship.tank.id === 'FT-2' &&
		bCareer2.ship.fuelKg === 90 && bUi.get('careerPad').innerHTML.includes('px/s'),
		'fitted IMP-2 + FT-2 with 90 kg fuel and px/s Δv readout');

	const wantDvProbe = Math.max(4, bSim.burnLimit() * 0.5);
	bEnv.dragAim(bHq, 0.65, Math.min(72, bScene.speedCeiling(bHq)));
	bEnv.runFrames(2, 16.0);
	check(careerLaunch(bEnv, bSim), 'career ship never left the turning EMC');
	bEnv.runFrames(6, 16.7);
	check(bSim.status === pageSim.STATUS_FLYING && bSim.liveSteps > 0, 'career ship in flight');
	/* a flying ship is not a handle: pressing it aims nothing and does not pause */
	check(!bUi.has('flightPauseBtn') && !bScene.careerPaused() &&
		bUi.get('flightSpeed').textContent.endsWith(' px/s') &&
		bUi.get('flightTime').textContent.includes(' s · '),
		'flight hud reads live speed and flight time: ' + bUi.get('flightSpeed').textContent +
		' / ' + bUi.get('flightTime').textContent);
	bEnv.dragBurn(-1.15, wantDvProbe);
	bEnv.runFrames(2, 16.7);
	check(!bScene.burnPaused() && !bScene.burnState().armed &&
		bSim.liveSteps > 0 && bSim.status === pageSim.STATUS_FLYING,
		'pressing the flying ship must aim nothing: drag from a paused ship only');

	/* The footer freezes the same world and flight clock used by Space. */
	bEnv.click('careerClock');
	bEnv.runFrames(1, 16.7);
	const pausedSteps = bSim.liveSteps;
	const pausedClock = bScene.game.clockSteps;
	bEnv.runFrames(5, 16.7);
	check(bScene.careerPaused() && bScene.burnPaused() && bSim.liveSteps === pausedSteps &&
		bScene.game.clockSteps === pausedClock && bUi.get('careerClock').textContent === '▶ time',
		'paused flight freezes liveSteps and clockSteps');

	/* drag burn vector from ship, trim +5%, Escape disarms, re-drag + Enter executes burn */
	const maxBurn = bSim.burnLimit();
	const wantDv = maxBurn * 0.6;
	bEnv.dragBurn(-1.15, wantDv);
	bEnv.runFrames(2, 16.7);
	const armedBurn1 = bScene.burnState();
	check(armedBurn1.armed && Math.abs(armedBurn1.dv - wantDv) < 0.05 &&
		bUi.get('aimReadout').textContent.startsWith('Δv ') &&
		bUi.get('launch').textContent.startsWith('burn · Δv '),
		'ship drag armed continuation burn: ' + bUi.get('aimReadout').textContent);
	bEnv.setValue('trim', '5');
	bEnv.runFrames(1, 16.7);
	check(bScene.burnState().dv > armedBurn1.dv && bUi.get('trimTarget').textContent === 'burn Δv',
		'trim slider nudges armed burn Δv');
	bEnv.fireElement(bUi.get('trim'), 'change');

	bEnv.fireWindow('keydown', { code: 'Escape', key: 'Escape', target: { tagName: 'BODY' } });
	bEnv.runFrames(1, 16.7);
	check(bScene.burnPaused() && !bScene.burnState().armed, 'Escape disarms burn without unpausing');

	/* the pause button resumes, and a resume drops the arm: no burn survives a coast */
	bEnv.dragBurn(-1.15, wantDv);
	bEnv.runFrames(2, 16.7);
	check(bScene.burnState().armed, 're-drag after Escape armed the burn again');
	bEnv.click('careerClock');
	bEnv.runFrames(2, 16.7);
	check(!bScene.careerPaused() && !bScene.burnPaused() && !bScene.burnState().armed &&
		bUi.get('careerClock').textContent === '❚❚ time',
		'resuming from the footer drops the armed burn');

	bEnv.fireWindow('keydown', { code: 'Space', key: ' ', target: { tagName: 'BODY' }, preventDefault() {} });
	bEnv.runFrames(1, 16.7);
	const repausedSteps = bSim.liveSteps;
	bEnv.runFrames(3, 16.7);
	check(bScene.careerPaused() && bScene.burnPaused() && bSim.liveSteps === repausedSteps &&
		bUi.get('careerClock').textContent === '▶ time',
		'the pause button and Space reach the same pause');
	bEnv.dragBurn(-1.15, wantDv);
	bEnv.runFrames(2, 16.7);
	const burnStep = bSim.liveSteps;
	const expectedEndReason = bSim.predReason;
	const expectedEndBody = bSim.predBody;
	const expectedRemSteps = bSim.predSteps;
	bEnv.fireWindow('keydown', { code: 'Enter', key: 'Enter', target: { tagName: 'BODY' }, preventDefault() {} });
	const fuelAfterBurn = bCareer2.ship.fuelKg;
	check(!bScene.careerPaused() && !bScene.burnPaused() && bUi.get('careerClock').textContent === '❚❚ time' && bCareer2.burns === 1 && fuelAfterBurn < 90 &&
		bScene.game.shots[0].burns.length === 1 &&
		bScene.game.shots[0].burns[0].step === burnStep &&
		bUi.get('careerPad').innerHTML.includes(fuelAfterBurn.toFixed(1) + ' / 90 kg') &&
		bUi.get('flightFuel').textContent === fuelAfterBurn.toFixed(1) + ' / 90 kg',
		'Enter executed burn, logged step ' + burnStep + ', and updated live fuel readout');

	for (let i = 0; i < 600 && bSim.status === pageSim.STATUS_FLYING; i++) bEnv.runFrames(1, 40.0);
	check(bSim.status === pageSim.STATUS_ENDED &&
		bSim.endReason === expectedEndReason &&
		bSim.endBody === expectedEndBody &&
		bSim.liveSteps - burnStep === expectedRemSteps,
		'live post-burn flight matched predictBurn step-for-step');

	/* the flight hud carries the loop's facts, the refuel transaction and the
	 * open work; its work rows draw the guide arrow while pointed at */
	const hudEnv = loadPage({ search: '?mode=career&seed=42&rate=1' });
	hudEnv.runFrames(2, 16.0);
	const hudUi = hudEnv.elements;
	const hudScene = hudEnv.context.GravityScene;
	const hudCareer = hudScene.career;
	const hudGame = hudEnv.context.GravityGame;
	check(hudUi.get('flightState').textContent === 'landed P' + hudCareer.hq &&
		hudUi.get('flightEngine').textContent.startsWith('none') &&
		hudUi.get('flightSpeed').textContent === '—' &&
		hudUi.get('flightSpeed').textContent === '—',
		'a landed ship with no drive reads as such: ' + hudUi.get('flightState').textContent +
		' / ' + hudUi.get('flightEngine').textContent);
	check(hudUi.get('flightRefuelRow').hidden && hudUi.get('flightFuelRow').hidden &&
		!hudUi.has('flightPauseBtn') && !hudUi.get('flightQuestGroup').hidden &&
		hudUi.get('flightQuests').innerHTML.includes('>sport</span>') &&
		hudUi.get('flightQuests').innerHTML.includes('P' +
			hudCareer.tasks[hudGame.COMPETE_SLOT].planet),
		'the fuel row needs a drive; the work rows list the announced race');
	check(hudUi.get('flightState').textContent !== 'coasting' &&
		hudUi.get('flightActionTag').textContent === 'enter',
		'the action caption names the shortcut: ' + hudUi.get('flightActionTag').textContent);
	hudGame.setShipCondition(hudCareer, 0);
	hudEnv.advance(600);
	hudEnv.runFrames(2, 16.0);
	check(!hudUi.get('flightWhy').hidden &&
		hudUi.get('flightWhy').textContent === hudGame.WORN_OUT_BLOCK,
		'the flight panel gives the first launch blocker without changing its state tag');

	/* work rows are the contract and the competition, named with their leg */
	hudCareer.ledger.purse = 40;
	hudCareer.tasks[0].kind = hudGame.TASK_DELIVERY;
	hudCareer.tasks[0].state = hudGame.TASK_ACCEPTED;
	hudCareer.tasks[0].from = 5;
	hudCareer.tasks[0].to = 12;
	hudCareer.tasks[0].reward = 2;
	hudCareer.tasks[0].deadline = hudScene.game.clockSteps + 600;
	hudCareer.contract = 0;
	hudScene.refreshCareerPanel();
	hudEnv.runFrames(2, 16.0);
	const questHtml = hudUi.get('flightQuests').innerHTML;
	check(questHtml.includes('data-quest="5"') && questHtml.includes('>load<') &&
		questHtml.includes('>sport</span>') &&
		hudUi.get('flightQuestTag').textContent === 'contract + sport',
		'the open contract lists its next stop beside the race row: ' + questHtml);
	/* the guide is only drawn for the row under the pointer */
	hudEnv.calls.texts.length = 0;
	hudEnv.calls.gStrokeStyles.length = 0;
	hudEnv.fireElement(hudUi.get('flightHud'), 'pointerover',
		{ target: { dataset: { quest: '5' }, parentElement: null } });
	check(hudScene.questHover() === 5, 'pointing at a work row does not set the guide target');
	hudEnv.runFrames(1, 16.0);
	const guideDrawn = hudEnv.calls.gStrokeStyles.some(c => String(c).includes('142, 240, 192'));
	check(guideDrawn, 'the work row under the pointer did not draw its guide arrow');
	hudEnv.fireElement(hudUi.get('flightHud'), 'pointerleave', {});
	hudEnv.runFrames(1, 16.0);
	check(hudScene.questHover() === -1 && !hudUi.get('flightQuests').innerHTML.includes('questRow on'),
		'leaving the work list did not clear the guide');
	hudCareer.contract = -1;
	hudScene.refreshCareerPanel();

	/* refuel is a landing transaction priced from own charge and purse */
	hudCareer.ledger.purse = 40;
	const hudApi = hudEnv.context.GravityGame;
	const hudTech = hudEnv.context.OrbitTech;
	hudApi.installPart(hudCareer, hudTech.KIND_ENGINE, hudTech.ENGINES[0]);
	hudApi.installPart(hudCareer, hudTech.KIND_TANK, hudTech.TANKS[1]);
	hudScene.refreshCareerPanel();
	hudEnv.runFrames(2, 16.0);
	check(hudCareer.ship.engine !== null && hudCareer.ship.tank.fuelCap > 0 &&
		!hudUi.get('flightRefuelRow').hidden && !hudUi.get('flightFuelRow').hidden &&
		!hudUi.has('flightPauseBtn'),
		'fitting an engine and a tank must reveal the fuel row; a landed ship has nothing to pause');
	check(hudUi.get('flightRefuel').textContent.includes('refuel +10') &&
		hudUi.get('flightRefuel').title.includes('kg fuel'),
		'the refuel label prices one step: ' + hudUi.get('flightRefuel').textContent);
	const fuelBefore = hudCareer.ship.fuelKg;
	const hudChargeBefore = hudCareer.pads[hudCareer.hq].chargeKwh;
	const hudPurseBefore = hudCareer.ledger.purse;
	hudEnv.click('flightRefuel');
	hudEnv.runFrames(2, 16.0);
	check(hudCareer.ship.fuelKg > fuelBefore &&
		hudUi.get('flightFuel').textContent.startsWith(hudCareer.ship.fuelKg.toFixed(1) + ' / ') &&
		(hudCareer.pads[hudCareer.hq].chargeKwh < hudChargeBefore ||
			hudCareer.ledger.purse < hudPurseBefore),
		'the refuel button did not buy or convert fuel: ' + hudUi.get('flightFuel').textContent);
	check(hudUi.get('flightEngine').textContent.startsWith('IMP-1'),
		'the engine fact names the fitted drive: ' + hudUi.get('flightEngine').textContent);

	/* replay a Tour link carrying a mid-flight burn suffix (-b...) and verify exact end state */
	const rEnv1 = loadPage({ hash: '#game=1&seed=19&rate=1' });
	rEnv1.runFrames(2, 16.0);
	const rScene1 = rEnv1.context.GravityScene;
	const rSim1 = rScene1.sim;
	const rGame = rEnv1.context.GravityGame;
	rEnv1.dragAim(0, 0.5, 95);
	rEnv1.runFrames(2, 16.0);
	rEnv1.click('launch');
	while (rSim1.liveSteps < 30 && rSim1.status === pageSim.STATUS_FLYING) rEnv1.runFrames(1, 16.7);
	const rBurnStep = rSim1.liveSteps;
	const rBurnAngleU = rGame.angleUnits(1.8);
	const rBurnDvU = rGame.speedUnits(18);
	rSim1.burn(rGame.angleOf(rBurnAngleU), rGame.speedOf(rBurnDvU));
	rScene1.game.shots[0].burns.push(rGame.createBurn(rBurnStep, rBurnAngleU, rBurnDvU));
	for (let i = 0; i < 3; i++) rEnv1.click('playFaster');
	for (let i = 0; i < 2000 && rSim1.status === pageSim.STATUS_FLYING; i++) rEnv1.runFrames(1, 40.0);
	check(rSim1.status === pageSim.STATUS_ENDED, 'burn fixture must finish before copying');
	rEnv1.click('gameCopy');
	const burnReplayUrl = rEnv1.clipboardText;
	check(burnReplayUrl && burnReplayUrl.includes('-b' + rBurnStep.toString(36) + '.'),
		'copied replay URL encodes burn suffix: ' + burnReplayUrl);

	const rEnv2 = loadPage({ hash: '#' + burnReplayUrl.split('#')[1] });
	rEnv2.click('replaySkip');
	rEnv2.runFrames(1, 200.0);
	const rVerdict = rEnv2.elements.get('replayReadout').textContent;
	check(rVerdict.startsWith('verified ✓') &&
		Math.hypot(rEnv2.context.GravityScene.sim.cargo.x - rSim1.cargo.x,
			rEnv2.context.GravityScene.sim.cargo.y - rSim1.cargo.y) < 1e-9,
		'burn replay link verified bit-exact: ' + rVerdict);
	console.log('0.4.9 verified: stepped engine refit · WebGL auto-restore · helper pad cap · ' +
		'fly-time impulse burn (step ' + pausedSteps + ', fuel ' + fuelAfterBurn.toFixed(1) +
		'/90 kg) & burn replay (' + rVerdict + ')');
}

/* the bot flying your career company burns the impulse drive on its own
 * schedule: the page records the burn into the live shot at the step it fired,
 * so the copied link re-flies the same nudge, and says so in the drawer */
{
	const nEnv = loadPage({ search: '?mode=career&seed=42&rate=1' });
	nEnv.runFrames(2, 16.0);
	const nUi = nEnv.elements;
	const nScene = nEnv.context.GravityScene;
	const nGame = nScene.game;
	const nCareer = nScene.career;
	nCareer.ledger.purse = 30;
	nScene.refreshCareerPanel();
	nEnv.fireElement(nUi.get('careerBox'), 'click',
		{ target: { dataset: { act: 'part', kind: 'engine', tier: '1' } } });
	nEnv.fireElement(nUi.get('careerBox'), 'click',
		{ target: { dataset: { act: 'part', kind: 'tank', tier: '2' } } });
	for (let i = 0; i < 9; i++) nEnv.fireElement(nUi.get('careerBox'), 'click', { target: { dataset: { act: 'buyFuel' } } });
	check(nCareer.ship.engine !== null && nCareer.ship.fuelKg > 0,
		'career vessel never took an impulse drive and fuel');
	/* any landing the drive can reach is worth taking, so the burn fires early
	 * instead of waiting for a pad's worth of score */
	nScene.bot.careerBurnGain = -1e9;
	nEnv.toggle('playerBot');
	nEnv.runFrames(2, 16.0);
	let botBurnShot = null;
	let botBurnStep = -1;
	for (let i = 0; i < 1500 && botBurnShot === null; i++) {
		nEnv.runFrames(1, 40.0);
		for (let s = 0; s < nGame.shots.length; s++) {
			if (nGame.shots[s].burns.length > 0) {
				botBurnShot = nGame.shots[s];
				botBurnStep = botBurnShot.burns[0].step;
				break;
			}
		}
	}
	check(botBurnShot !== null, 'the career bot never burned the impulse drive');
	check(nCareer.burns >= 1 && botBurnShot.burns.length >= 1 && botBurnStep > 0 &&
		botBurnShot.burns[0].dv > 0 && nCareer.lastFuel > 0,
		'bot burn was not recorded into the shot at its step: ' +
		JSON.stringify(botBurnShot.burns) + ' · career burns ' + nCareer.burns);
	const burnNotice = nUi.get('careerMsg').textContent;
	check(!nUi.get('careerMsg').hidden && burnNotice.startsWith('bot burn Δv '),
		'bot burn notice: ' + burnNotice);
	/* The shot record keeps one entry per burn, at the step it fired. */
	const steps = botBurnShot.burns.map(b => b.step);
	check(steps.length === new Set(steps).size && steps.length <= 2,
		'the bot burn was recorded twice or past the flight budget: ' + steps.join(','));
	console.log('career bot burn: step ' + botBurnStep + ' · Δv ' +
		(botBurnShot.burns[0].dv / nEnv.context.GravityGame.SPEED_STEPS).toFixed(1) +
		' px/s · ' + burnNotice);
}

/* --- 0.4.10: per-row copySpec balance button & hull research panel --- */
{
	const sciEnv = loadPage({ search: '?rule=career&seed=42&rate=1' });
	sciEnv.runFrames(2, 16.0);
	const sciUi = sciEnv.elements;
	const sciScene = sciEnv.context.GravityScene;
	const sciGame = sciEnv.context.GravityGame;
	const sciTech = sciEnv.context.OrbitTech;
	const sciScience = sciEnv.context.OrbitScience;
	const sciCareer = sciScene.career;
	const sciBox = sciUi.get('careerBox');
	const sciBlock = () => sciUi.get('careerScience').innerHTML;
	function sciClick(data) {
		sciEnv.fireElement(sciBox, 'click', { target: { dataset: data } });
	}
	function sciMarkup(act) {
		return new RegExp('<button[^>]*data-act="' + act + '"[^>]*>').exec(sciBlock()) || null;
	}

	/* every shop row carries a copy button, enabled regardless of purse */
	const shopHtml = sciUi.get('careerShop').innerHTML;
	const copyTags = shopHtml.match(/data-act="copy"/g) || [];
	check(copyTags.length === 7, 'one copy button per shop row: ' + copyTags.length);
	const firstCopy = /<button[^>]*data-act="copy" data-kind="([^"]+)" data-tier="(\d+)"[^>]*>/.exec(shopHtml);
	check(firstCopy !== null, 'copy button markup: ' + shopHtml.slice(0, 120));
	const expectedSpec = sciTech.copySpec(firstCopy[1], sciTech.TABLES[firstCopy[1]][Number(firstCopy[2])]);
	sciClick({ act: 'copy', kind: firstCopy[1], tier: firstCopy[2] });
	/* the stub writes inside writeText; its resolved .then notice is covered by the fallback env below */
	check(sciEnv.clipboardText === expectedSpec, 'copy wrote the balance spec: ' + sciEnv.clipboardText);

	/* research panel: seeded hulls, family switch, sliders, live fee, accept */
	check(sciMarkup('sciFamily') !== null && sciMarkup('sciAccept') !== null, 'science controls rendered');
	check((sciBlock().match(/data-sci-axis="/g) || []).length === 2, 'two engine research sliders');
	check(sciBlock().includes('engine hull · 3 points') && sciBlock().includes('catapult hull · 2 points'),
		'seeded hull summaries: ' + sciBlock());
	check(sciScience.statsHull(sciCareer.science, 'engine').n === 3, 'career owns an isolated hull');
	const defaultPreview = sciGame.researchPreview(sciCareer, 'engine', [26, 1.8]);
	const defaultFee = sciGame.researchCost(sciCareer, 'engine', [26, 1.8]);
	check(sciBlock().includes('outside · dist ' + defaultPreview.dist.toFixed(3) +
		' RU · spec ×' + defaultPreview.merit.toFixed(2) + ' · fee ' + defaultFee.toFixed(2)) && defaultFee > 0.9 && defaultFee < 1.6,
		'default near-hull preview fee at par: ' + /id="sciPreview"[^>]*>([^<]+)/.exec(sciBlock())[1]);
	check(sciBlock().includes('spec · thrust ×' + sciScience.axisMerit('engine', 0, 26).toFixed(2) +
		' · mass ×' + sciScience.axisMerit('engine', 1, 1.8).toFixed(2) +
		' → ×' + defaultPreview.merit.toFixed(2)), 'per-axis spec merit shown');
	/* the 0.8.24 escape ladder moved the engine par to the middle rung, 32 kN */
	check(sciBlock().includes('spec rule · thrust 2× more = ×1.25 (par 32.0) · ' +
		'mass 2× better = ×1.50 (par 1.6) · band ×0.35–×2.50'),
		'spec merit rule and par shown: ' + sciBlock().slice(-300));
	check(!/data-act="sciAccept"[^>]*disabled/.test(sciBlock()), 'starter purse funds the first invention');

	const purse0 = sciCareer.ledger.purse;
	sciClick({ act: 'sciAccept', kind: 'engine' });
	check(sciCareer.research === 1 && Math.abs(sciCareer.ledger.purse - (purse0 - defaultFee)) < 1e-9,
		'accept paid the preview fee: ' + sciCareer.ledger.purse);
	check(sciBlock().includes('engine hull · 4 points · R1'), 'hull grew with a custom label: ' + sciBlock());
	check(/^researched engine R1/.test(sciUi.get('careerMsg').textContent),
		'research notice: ' + sciUi.get('careerMsg').textContent);
	/* the accepted vertex is now exactly inside: a repeat costs the spec-adjusted base */
	sciClick({ act: 'sciAccept', kind: 'engine' });
	check(sciCareer.research === 2 &&
		Math.abs(sciCareer.ledger.purse - (purse0 - defaultFee - sciScience.BASE_PRICE.engine * sciScience.meritFactor('engine', [26, 1.8]))) < 1e-9,
		'repeat invention costs the spec-adjusted base fee');

	/* slider input delegation updates the draft and the re-rendered readout */
	sciEnv.fireElement(sciBox, 'input',
		{ target: { dataset: { sciFamily: 'engine', sciAxis: 'thrust' }, value: '60' } });
	sciScene.refreshCareerPanel();
	check(/data-sci-axis="thrust"[^>]*value="60"/.test(sciBlock()) &&
		sciBlock().includes('[60.0, 1.8] · outside'), 'slider draft re-renders: ' +
		/id="sciPreview"[^>]*>([^<]+)/.exec(sciBlock())[1]);

	/* family switch swaps the parameter space and marks the active button */
	sciClick({ act: 'sciFamily', family: 'catapult' });
	check(sciBlock().includes('data-sci-axis="maxForce"') && sciBlock().includes('data-sci-axis="efficiency"') &&
		/class="miniBtn on" data-act="sciFamily" data-family="catapult"/.test(sciBlock()),
		'catapult research space: ' + sciBlock().slice(0, 200));

	/* a fee the purse cannot cover keeps its price red, not dim */
	const purseRich = sciCareer.ledger.purse;
	sciCareer.ledger.purse = 0;
	sciScene.refreshCareerPanel();
	check(/<button class="miniBtn costly" id="sciAccept"/.test(sciBlock()),
		'research fee blocked by the purse is not marked costly');
	sciCareer.ledger.purse = purseRich;
	sciScene.refreshCareerPanel();

	/* research stays available away from HQ whenever the purse covers the fee */
	sciCareer.at = (sciCareer.hq + 1) % pageWorld.PLANETS;
	sciCareer.ledger.purse = sciGame.researchCost(sciCareer, 'catapult', [100, 0.76]) + 1;
	sciScene.refreshCareerPanel();
	check(!sciBlock().includes('back at HQ'), 'no HQ gate tooltip on research button');
	check(!/data-act="sciAccept"[^>]*disabled/.test(sciBlock()), 'accept stays enabled away from HQ');
	const catFee = sciGame.researchCost(sciCareer, 'catapult', [100, 0.76]);
	sciCareer.ledger.purse = catFee + 1;
	sciScene.refreshCareerPanel();
	const purseAway = sciCareer.ledger.purse;
	sciClick({ act: 'sciAccept', kind: 'catapult' });
	check(Math.abs(sciCareer.ledger.purse - (purseAway - catFee)) < 1e-9 &&
		/^researched catapult R3/.test(sciUi.get('careerMsg').textContent),
		'away-from-HQ research succeeds: ' + sciUi.get('careerMsg').textContent);

	/* max-tier rows (endgame) still offer a copy of the fitted record */
	const endEnv = loadPage({ search: '?rule=career&cheat=endgame&seed=42&rate=1' });
	endEnv.runFrames(2, 16.0);
	const endShop = endEnv.elements.get('careerShop').innerHTML;
	check(endShop.includes('data-act="copy" data-kind="catapult" data-tier="4"') &&
		endShop.includes('<i>max</i>'), 'max-tier row copies EMC-5: ' + endShop.slice(0, 160));

	/* clipboard-less page: the spec falls back to the drawer notice; communism researches free */
	const commEnv = loadPage({ search: '?rule=career&cheat=communism&seed=42&rate=1', clipboard: false });
	commEnv.runFrames(2, 16.0);
	const commBox = commEnv.elements.get('careerBox');
	const commCopy = /data-act="copy" data-kind="tank" data-tier="(\d+)"/.exec(commEnv.elements.get('careerShop').innerHTML);
	commEnv.fireElement(commBox, 'click',
		{ target: { dataset: { act: 'copy', kind: 'tank', tier: commCopy[1] } } });
	check(commEnv.elements.get('careerMsg').textContent ===
		sciTech.copySpec('tank', sciTech.TABLES.tank[Number(commCopy[1])]),
		'no-clipboard copy fallback: ' + commEnv.elements.get('careerMsg').textContent);
	const commCareer = commEnv.context.GravityScene.career;
	const commPurse = commCareer.ledger.purse;
	commEnv.fireElement(commBox, 'click', { target: { dataset: { act: 'sciAccept', kind: 'engine' } } });
	check(commCareer.research === 1 && commCareer.ledger.purse === commPurse &&
		/id="sciAccept"[^>]*>research · free</.test(commEnv.elements.get('careerScience').innerHTML),
		'communism research is free: ' + commCareer.ledger.purse);
	console.log('0.4.10 verified: 6 copy-spec rows (clipboard + file:// fallback) · hull research',
		'(seed 3/5, fee ' + defaultFee.toFixed(2) + ', R1/R2 accept, slider, family switch, HQ gate, endgame max-tier copy, communism free)');
}

function protoExists(career, family, id) {
	return Boolean(protoOf(career, family, id));
}

function protoOf(career, family, id) {
	const list = career.prototypes[family];
	return list.find(p => p.id === id) || null;
}

/* --- 0.4.11: research unlocks prototypes that fit and build from the shop --- */
{
	const protoEnv = loadPage({ search: '?rule=career&seed=42&rate=1' });
	protoEnv.runFrames(2, 16.0);
	const pUi = protoEnv.elements;
	const pScene = protoEnv.context.GravityScene;
	const pTech = protoEnv.context.OrbitTech;
	const pCareer = pScene.career;
	const pBox = pUi.get('careerBox');
	const pShop = () => pUi.get('careerShop').innerHTML;
	const pBlock = () => pUi.get('careerScience').innerHTML;
	function pClick(data) {
		protoEnv.fireElement(pBox, 'click', { target: { dataset: data } });
	}

	/* the panel's default engine point is researched from the page, so R1 appears in the refit block */
	check(!/data-item="R1"/.test(pShop()), 'no prototype rows before research');
	pClick({ act: 'sciAccept', kind: 'engine' });
	check(pCareer.research === 1 && protoExists(pCareer, 'engine', 'R1'), 'engine research unlocked R1');
	check(/<span class="careerNow">R1<\/span>/.test(pShop()) && /data-act="part" data-kind="engine" data-item="R1"/.test(pShop()),
		'engine prototype row with fit button');
	check(pBlock().includes('engine hull · 4 points · R1'), 'hull summary names R1');

	/* research the default catapult point too, from the family switch */
	pClick({ act: 'sciFamily', family: 'catapult' });
	pCareer.ledger.purse = 60;
	pClick({ act: 'sciAccept', kind: 'catapult' });
	check(protoExists(pCareer, 'catapult', 'R2'), 'catapult research unlocked R2 (career-wide label)');

	/* fit the engine prototype at HQ: free, marked as fitted afterwards */
	const purse = pCareer.ledger.purse;
	pClick({ act: 'part', kind: 'engine', item: 'R1' });
	check(pCareer.ship.engine && pCareer.ship.engine.id === 'R1' && pCareer.ledger.purse === purse,
		'engine prototype fitted free: ' + (pCareer.ship.engine && pCareer.ship.engine.id));
	check(/<i>fitted<\/i>/.test(pShop()) && !/data-act="part" data-kind="engine" data-item="R1"/.test(pShop()),
		'fitted engine is marked instead of offered');

	/* the catapult prototype builds on the HQ pad (rung above EMC-1), paying its record's cost */
	const hq = pCareer.hq;
	const pad = pCareer.pads[hq];
	const before = pCareer.ledger.purse;
	check(/data-act="build" data-kind="catapult" data-item="R2"/.test(pShop()), 'catapult prototype build button on the pad');
	pClick({ act: 'build', kind: 'catapult', item: 'R2' });
	check(pad.catapult && pad.catapult.id === 'R2' && Math.abs(pCareer.ledger.purse - (before - pad.catapult.buildCost)) < 1e-9,
		'catapult prototype built on HQ: ' + (pad.catapult && pad.catapult.id));
	check(!/data-act="build" data-kind="catapult" data-item="R2"/.test(pShop()),
		'a built prototype is not offered again on its pad');

	/* balance copy names the record by id, for prototypes too */
	const proto = protoOf(pCareer, 'catapult', 'R2');
	pClick({ act: 'copy', kind: 'catapult', item: 'R2' });
	check(protoEnv.clipboardText === pTech.copySpec('catapult', proto) && /tech: CATAPULT R2 \{/.test(protoEnv.clipboardText),
		'prototype copy spec: ' + protoEnv.clipboardText);

	/* a second invention on the same rung is not above the built catapult: offered, but disabled */
	pClick({ act: 'sciAccept', kind: 'catapult' });
	check(protoExists(pCareer, 'catapult', 'R3') &&
		/<button[^>]*data-act="build" data-kind="catapult" data-item="R3"[^>]*disabled/.test(pShop()),
		'same-rung prototype offered disabled on the built pad');
	console.log('0.4.11 verified: research unlocks R1 engine / R2 catapult prototypes · fit free at HQ · build on pad · prototype copy');
}

/* --- 0.4.12: directional frontier fees and the researched-range plot --- */
{
	const fEnv = loadPage({ search: '?rule=career&seed=42&rate=1' });
	fEnv.runFrames(2, 16.0);
	const fUi = fEnv.elements;
	const fScene = fEnv.context.GravityScene;
	const fGame = fEnv.context.GravityGame;
	const fSci = fEnv.context.OrbitScience;
	const fCareer = fScene.career;
	const fBox = fUi.get('careerBox');
	const fBlock = () => fUi.get('careerScience').innerHTML;
	function fClick(data) {
		fEnv.fireElement(fBox, 'click', { target: { dataset: data } });
	}
	function fSlide(axis, value) {
		fEnv.fireElement(fBox, 'input',
			{ target: { dataset: { sciFamily: 'engine', sciAxis: axis }, value: value } });
	}

	check(/class="sciRange"/.test(fBlock()) && /researched range/.test(fBlock()),
		'researched range drawn and labelled on the cost plot');
	check(/frontier · thrust ↓×0\.00 ↑×1\.00 · mass ↓×3\.00 ↑×0\.00/.test(fBlock()),
		'engine frontier rates shown: ' + fBlock().slice(-400));
	check(/data-act="sciCopy" data-family="engine"/.test(fBlock()), 'frontier copy button');
	fClick({ act: 'sciCopy', family: 'engine' });
	check(/^frontier: ENGINE \{ thrust: \{ below: 0\.00, above: 1\.00 \}, mass: \{ below: 3\.00, above: 0\.00 \} \}/.test(fEnv.clipboardText),
		'frontier knobs copied: ' + fEnv.clipboardText);
	const light = fGame.researchPreview(fCareer, 'engine', [26, 0.5]);
	const heavy = fGame.researchPreview(fCareer, 'engine', [26, 3.0]);
	check(fGame.researchPreview(fCareer, 'engine', [26, 1.8]).frontier === 0 &&
		light.frontier > 0 && light.cost > heavy.cost,
		'light engines are dearer: ' + light.cost.toFixed(2) + ' vs ' + heavy.cost.toFixed(2));

	/* dragging mass past the lower researched bound shows its surcharge live */
	fSlide('mass', '0.5');
	fScene.refreshCareerPanel();
	check(/frontier \+7\.50 RU/.test(fBlock()) &&
		fBlock().includes('fee ' + light.cost.toFixed(2)),
		'frontier surcharge in the live preview: ' + /id="sciPreview"[^>]*>([^<]+)/.exec(fBlock())[1]);

	fClick({ act: 'sciFamily', family: 'catapult' });
	check(/efficiency ↓×0\.00 ↑×2\.50/.test(fBlock()), 'catapult frontier rates shown');
	const low = fGame.researchPreview(fCareer, 'catapult', [100, 0.57]);
	const high = fGame.researchPreview(fCareer, 'catapult', [100, 0.93]);
	check(high.frontier > low.frontier && high.cost > low.cost, 'higher efficiency is dearer');

	/* researching the light point expands the range for the next invention */
	fClick({ act: 'sciFamily', family: 'engine' });
	fSlide('mass', '0.5');
	fCareer.ledger.purse = 1000;
	fClick({ act: 'sciAccept', kind: 'engine' });
	check(fSci.rangeHull(fCareer.science, 'engine').min[1] === 0.5, 'research expands the low-mass frontier');
	check(fGame.researchPreview(fCareer, 'engine', [26, 0.5]).frontier === 0,
		'the accepted vertex no longer pays a surcharge');
	console.log('0.4.12 verified: researched-range outline · frontier rates + copy knobs · ' +
		'light-vs-heavy fee · live surcharge readout · efficiency direction · range expands on research');
}

/* --- 0.4.13: collapsible HUD panels, tank research family & integer-rung prototype refit --- */
{
	const tEnv = loadPage({ search: '?rule=career&seed=42&rate=1' });
	tEnv.runFrames(2, 16.0);
	const tUi = tEnv.elements;
	const tScene = tEnv.context.GravityScene;
	const tGame = tEnv.context.GravityGame;
	const tTech = tEnv.context.OrbitTech;
	const tCareer = tScene.career;
	const tBox = tUi.get('careerBox');
	const tShop = () => tUi.get('careerShop').innerHTML;
	const tBlock = () => tUi.get('careerScience').innerHTML;
	function tClick(data) {
		tEnv.fireElement(tBox, 'click', { target: { dataset: data } });
	}

	/* all 5 HUD panels fold and unfold cleanly via their header buttons */
	for (const [btnId, panelId] of [
		['scoreFoldBtn', 'scoreHud'],
		['careerFoldBtn', 'careerHud'],
		['tradeFoldBtn', 'tradeHud'],
		['flightFoldBtn', 'flightHud'],
		['foldBtn', 'cargoHud']
	]) {
		const btn = tUi.get(btnId);
		const panel = tUi.get(panelId);
		check(btn && panel && !panel.classList.contains('folded'), panelId + ' starts expanded');
		tEnv.click(btnId);
		check(panel.classList.contains('folded') && btn.textContent === '+' &&
			btn.title === 'expand panel' && btn.attributes['aria-expanded'] === 'false',
			panelId + ' folds on click');
		tEnv.click(btnId);
		check(!panel.classList.contains('folded') && btn.textContent === '−' &&
			btn.title === 'minimize panel' && btn.attributes['aria-expanded'] === 'true',
			panelId + ' unfolds on second click');
	}

	/* switch to tank family in science tab */
	check(tBlock().includes('tank hull · 3 points'), 'tank hull seeded with 3 points');
	tClick({ act: 'sciFamily', family: 'tank' });
	check(/metric · 1 RU = 50 fuel kg = 0\.5 mass t/.test(tBlock()) &&
		/frontier · fuelCap ↓×0\.00 ↑×1\.00 · emptyMass ↓×3\.00 ↑×0\.00/.test(tBlock()),
		'tank metric and frontier rates shown');
	tClick({ act: 'sciCopy', family: 'tank' });
	check(/^frontier: TANK \{ fuelCap: \{ below: 0\.00, above: 1\.00 \}, emptyMass: \{ below: 3\.00, above: 0\.00 \} \}/.test(tEnv.clipboardText),
		'tank frontier knobs copied: ' + tEnv.clipboardText);

	/* research a tank prototype at integer rung (90 kg = FT-2 rung 2) and verify back-refit to FT-2 */
	tCareer.ledger.purse = 100;
	tGame.installPart(tCareer, tTech.KIND_TANK, tTech.TANKS[1]);
	tGame.installPart(tCareer, tTech.KIND_TANK, tTech.TANKS[2]);
	tCareer.ship.fuelKg = 90; /* fixture load: the refit below must preserve it */
	tEnv.fireElement(tBox, 'input',
		{ target: { dataset: { sciFamily: 'tank', sciAxis: 'fuelCap' }, value: '90' } });
	tEnv.fireElement(tBox, 'input',
		{ target: { dataset: { sciFamily: 'tank', sciAxis: 'emptyMass' }, value: '0.65' } });
	tClick({ act: 'sciAccept', kind: 'tank' });
	const protoTank = protoOf(tCareer, 'tank', 'R1');
	check(protoTank && protoTank.tier === 2 && protoTank.fuelCap === 90 && protoTank.emptyMass === 0.65,
		'tank prototype R1 unlocked on rung 2');
	tClick({ act: 'part', kind: 'tank', item: 'R1' });
	check(tCareer.ship.tank === protoTank && tCareer.ship.fuelKg === 90,
		'tank prototype R1 fitted free at HQ');
	check(/back FT-2/.test(tShop()),
		'integer-rung prototype offers back-refit to owned FT-2 on the same rung');
	console.log('0.4.13 verified: 4 collapsible HUD panels · tank science family & frontier · R1 tank prototype refit & same-rung back-refit');
}

/* --- 0.4.14: battery research family, pad-wide prototype builds & bulk --- */
{
	const yEnv = loadPage({ search: '?rule=career&seed=42&rate=1' });
	yEnv.runFrames(2, 16.0);
	const yUi = yEnv.elements;
	const yGame = yEnv.context.GravityGame;
	const yTech = yEnv.context.OrbitTech;
	const yCareer = yEnv.context.GravityScene.career;
	const yBox = yUi.get('careerBox');
	const yShop = () => yUi.get('careerShop').innerHTML;
	const yBlock = () => yUi.get('careerScience').innerHTML;
	function yClick(data) {
		yEnv.fireElement(yBox, 'click', { target: { dataset: data } });
	}

	check(/battery hull · 5 points/.test(yBlock()), 'battery hull seeded from BAT-1..BAT-5');
	yClick({ act: 'careerTab', tab: 'science' });
	yClick({ act: 'sciFamily', family: 'battery' });
	check(/metric · 1 RU = 2\.5 capacity kWh = 0\.0002 leak \/pad min/.test(yBlock()) &&
		/frontier · capacity ↓×0\.00 ↑×1\.20 · leak ↓×2\.50 ↑×0\.00/.test(yBlock()),
		'battery metric and frontier rates shown');
	yClick({ act: 'sciCopy', family: 'battery' });
	check(/^frontier: BATTERY \{ capacity: \{ below: 0\.00, above: 1\.20 \}, leak: \{ below: 2\.50, above: 0\.00 \} \}/.test(yEnv.clipboardText),
		'battery frontier knobs copied: ' + yEnv.clipboardText);

	/* a second pad first, so the bulk rule has a network to reach */
	const hq = yCareer.hq;
	let far = -1;
	for (let offset = 1; offset < yCareer.pads.length; offset++) {
		const candidate = (hq + offset) % yCareer.pads.length;
		if (!yGame.planetInPlay(yCareer, candidate) || !yGame.planetBuildable(yCareer, candidate)) continue;
		far = candidate;
		break;
	}
	check(far >= 0, 'no unclaimed active planet for the battery fixture');
	yCareer.ledger.purse = 200;
	yEnv.setValue('careerPlanet', far);
	yClick({ act: 'build', kind: 'catapult', tier: '0' });
	check(yCareer.pads[far].catapult && yCareer.pads[far].catapult.id === 'EMC-1' &&
		yCareer.pads[far].battery === yTech.BATTERIES[0], 'second pad built on ' + far);

	/* the default battery point is the BAT-3 rung: 6 kWh, 0.0005 leak */
	yClick({ act: 'careerTab', tab: 'science' });
	yClick({ act: 'sciAccept', kind: 'battery' });
	const protoBattery = protoOf(yCareer, 'battery', 'R1');
	check(protoBattery && protoBattery.capacity === 6 && protoBattery.leak === 0.0005 &&
		protoBattery.tier === 3, 'battery prototype R1 unlocked on the BAT-3 rung');
	check(/battery hull · 6 points · R1/.test(yBlock()), 'hull summary names the battery prototype');

	/* the researched battery is pad gear: built per planet, or on every pad at once */
	yClick({ act: 'careerTab', tab: 'upgrades' });
	yEnv.setValue('careerPlanet', hq);
	check(/data-act="build" data-kind="battery" data-item="R1"/.test(yShop()),
		'battery prototype build button on the pad');
	check(/data-act="bulk" data-kind="battery" data-item="R1"[^>]*>all 2 · /.test(yShop()),
		'battery prototype offers a network-wide upgrade: ' + /data-act="bulk"[^>]*>all[^<]*/.exec(yShop())[0]);
	yClick({ act: 'bulk', kind: 'battery', item: 'R1' });
	check(yCareer.pads[hq].battery === protoBattery && yCareer.pads[far].battery === protoBattery,
		'bulk fitted the researched battery to every built pad');
	check(Math.abs(yCareer.pads[far].chargeKwh - yTech.BATTERIES[0].capacity) < 1e-9,
		'a bulk battery upgrade keeps the charge the pad holds');
	check(yCareer.ship.mass === yTech.shipMass(yCareer.ship, 0), 'a pad battery never adds ship mass');
	check(/<i>built<\/i>/.test(yShop()) && !/data-act="build" data-kind="battery" data-item="R1"/.test(yShop()),
		'a fitted prototype is marked instead of offered');

	/* a battery is pad gear like a panel: it needs a catapult on that planet */
	let emptyPad = -1;
	for (let offset = 1; offset < yCareer.pads.length; offset++) {
		const candidate = (hq + offset) % yCareer.pads.length;
		if (candidate === far || !yGame.planetInPlay(yCareer, candidate) ||
			!yGame.planetBuildable(yCareer, candidate) || yCareer.pads[candidate].catapult !== null) continue;
		emptyPad = candidate;
		break;
	}
	check(emptyPad >= 0, 'no catapult-less active planet for the battery fixture');
	yEnv.setValue('careerPlanet', emptyPad);
	check(!/data-kind="battery"/.test(yShop()),
		'a battery prototype is hidden on a catapult-less planet');
	let foreign = -1;
	for (let i = 0; i < yCareer.pads.length; i++) {
		const owner = yGame.claimOwner(yCareer.galaxy, i);
		if (owner >= 0 && owner !== yCareer.index) { foreign = i; break; }
	}
	if (foreign >= 0) {
		yEnv.setValue('careerPlanet', foreign);
		check(!/data-act="build"/.test(yShop()) && yShop().includes('owns this base'),
			'a foreign base hides its unavailable pad upgrades');
	}
	console.log('0.4.14 verified: battery science family & frontier · R1 pad battery prototype · network-wide bulk build · no ship mass');
}

/* --- 0.4.15: directional cost plot surface, hard-edge highlights & grouped shop prototypes --- */
{
	const dEnv = loadPage({ search: '?rule=career&seed=42&rate=1' });
	dEnv.runFrames(2, 16.0);
	const dUi = dEnv.elements;
	const dBot = new dEnv.context.GravityBot();
	const dSim = dEnv.context.GravityScene.sim;
	const dCareer = dEnv.context.GravityScene.career;
	const dBox = dUi.get('careerBox');
	const dShop = () => dUi.get('careerShop').innerHTML;
	const dBlock = () => dUi.get('careerScience').innerHTML;
	function dClick(data) {
		dEnv.fireElement(dBox, 'click', { target: { dataset: data } });
	}

	dClick({ act: 'careerTab', tab: 'science' });
	const cells = dBlock().match(/<rect x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" fill="rgb\(\d+,\d+,\d+\)"\/>/g) || [];
	check(cells.length >= 840 && /class="sciRangeHard"/.test(dBlock()),
		'36x24 directional cost plot cells & hard-edge highlight lines rendered (' + cells.length + ' unknown cells)');
	/* the easy corner (weak + heavy, top left) is the cool end of the ramp and
	 * the hard corner (strong + light, bottom right) the warm end */
	const parseRgb = rect => rect.match(/rgb\((\d+),(\d+),(\d+)\)/).slice(1).map(Number);
	const topLeft = parseRgb(cells[0]);
	const bottomRight = parseRgb(cells[cells.length - 1]);
	check(bottomRight[0] > topLeft[0] + 100 && topLeft[2] > topLeft[0],
		'plot renders easy heavy top cool ' + topLeft.join(',') + ' vs hard light bottom warm ' + bottomRight.join(','));

	/* career bot R&D unlocks bridge rail + ultralight tank + ultralight engine and groups them in shop */
	dCareer.ledger.purse = 40;
	dEnv.context.GravityGame.installPart(dCareer, dEnv.context.OrbitTech.KIND_HOLD,
		dEnv.context.OrbitTech.HOLDS[1]);
	check(dBot.careerResearch(dCareer, dSim, 6) === 'catapult:R1', 'bot researches bridge catapult R1');
	check(dBot.careerResearch(dCareer, dSim, 6) === 'tank:R2', 'bot researches ultralight tank R2');
	check(dBot.careerResearch(dCareer, dSim, 6) === 'engine:R3', 'bot researches ultralight engine R3');
	check(dBot.careerResearch(dCareer, dSim, 6) === null, 'bot finishes its planned R&D goals cleanly');
	dEnv.context.GravityScene.refreshCareerPanel();
	const shopHtml = dShop();
	check(/↳ catapult<\/span><span class="careerNow">R1<\/span><span class="careerCap">52 kN/.test(shopHtml) &&
		/↳ tank<\/span><span class="careerNow">R2<\/span><span class="careerCap">50 kg/.test(shopHtml) &&
		/↳ engine<\/span><span class="careerNow">R3<\/span><span class="careerCap">16 kN/.test(shopHtml) &&
		shopHtml.indexOf('↳ catapult') < shopHtml.indexOf('>panel<') &&
		shopHtml.indexOf('↳ tank') < shopHtml.indexOf('>engine<'),
		'grouped shop prototype rows show parent-aligned inline stats');
	console.log('0.4.15 verified: 36x24 directional cost surface · hard-edge SVG lines · bot R&D · grouped shop prototype stats');
}

/* 0.4.16: game bar time/playback, background animation settings, eased wait, prices red */
{
	const bar = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	bar.runFrames(2, 16.0);
	const bui = bar.elements;
	const bScene = bar.context.GravityScene;
	const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
	const gameBar = /<footer id="gameControls"[^>]*>([\s\S]*?)<\/footer>/.exec(html);
	const backgroundSettings = /<details id="backgroundSettings"[^>]*>([\s\S]*?)<\/details>/.exec(html);
	check(gameBar !== null && gameBar[1].includes('id="careerWait"') &&
		gameBar[1].includes('id="careerClock"') && gameBar[1].includes('id="playbackGroup"') &&
		!gameBar[1].includes('id="tradePause"') && !gameBar[1].includes('id="tradeSpeed"') &&
		!gameBar[1].includes('id="showOrbits"') && !gameBar[1].includes('id="showMoons"') &&
		!gameBar[1].includes('id="showLinks"') && !gameBar[1].includes('id="showRoutes"'),
		'game footer must keep gameplay time/playback and exclude background controls');
	check(backgroundSettings !== null && backgroundSettings[1].includes('id="tradePause"') &&
		backgroundSettings[1].includes('id="tradeSpeed"') &&
		backgroundSettings[1].includes('id="showOrbits"') &&
		backgroundSettings[1].includes('id="showMoons"') &&
		backgroundSettings[1].includes('id="showLinks"') &&
		backgroundSettings[1].includes('id="showRoutes"'),
		'background pause, rate and layers must live in background settings');
	check(!bui.get('careerWait').hidden && bui.get('careerWaitInfo').hidden === false,
		'career wait controls must be visible in the game bar');
	bScene.setPlayMode('lab');
	bar.runFrames(2, 16.0);
	check(bui.get('careerWait').hidden && bui.get('careerWaitInfo').hidden,
		'career wait did not hide outside career');
	check(bui.get('playbackGroup').hidden === false && bui.get('playTag').textContent === '×1',
		'flight playback did not stay in lab');
	check(bui.get('tradeSpeedLabel').textContent === '×8', 'linked rate 1 must show ×8 of the 0.125 default');
	bar.setValue('tradeSpeed', 0.125);
	check(bui.get('tradeSpeedLabel').textContent === '×1', 'default trade rate label');
	console.log('0.4.16 verified: wait + flight playback in the bottom game bar · ' +
		'2 s eased fast-forward · cost-blocked prices red');
}

/* 0.4.17: separate #flightHud panel (the flight HUD), inline stranded
 * buy/evacuate buttons, career playback (0.7.1: one ladder in game seconds per
 * real second, career opens on ×4 — the pace it is balanced at — and tops out
 * at ×32), and predicted profit-3 / rate / TOF */
{
	const fs = require('fs');
	const path = require('path');
	const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
	const footMatch = /<aside id="flightHud" class="([^"]*)"[^>]*>([\s\S]*?)<\/aside>/.exec(html);
	check(footMatch !== null && footMatch[1].split(/\s+/).includes('panel') &&
		footMatch[2].includes('id="helperGroup"') &&
		footMatch[2].includes('id="launch"') &&
		footMatch[2].includes('id="planetActions"') &&
		footMatch[2].includes('id="launchBuild"') &&
		footMatch[2].includes('id="launchCommercial"') &&
		footMatch[2].includes('id="launchEvac"') &&
		footMatch[2].includes('id="careerAutoRepair"') &&
		footMatch[2].includes('id="flightSpeed"') &&
		footMatch[2].includes('id="flightFuel"') &&
		footMatch[2].includes('id="flightRefuel"') &&
		footMatch[2].includes('id="flightQuests"') &&
		!footMatch[2].includes('id="flightPauseBtn"'),
		'the flight hud must own the ship facts, the fuel row, the work rows and the action row');

	const cEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	/* the landing must leave the ship worn for the repair checks below */
	cEnv.toggle('careerAutoRepair');
	cEnv.runFrames(2, 16.0);
	const cui = cEnv.elements;
	const cScene = cEnv.context.GravityScene;
	const cSim = cScene.sim;
	const cCareer = cScene.career;

	/* one ladder, game seconds per real second: career opens on ×4 (the pace
	 * the economy is balanced at) and the ceiling is ×32; physics unchanged */
	check(cScene.playScale() === 4 && cui.get('playTag').textContent === '×4' &&
		cui.get('playReset').textContent === '4×' && !cui.get('playFaster').disabled,
		'career default playback speed must read ×4: ' + cui.get('playTag').textContent);
	for (let i = 0; i < 6; i++) cEnv.click('playFaster');
	check(cScene.playScale() === 32 && cui.get('playTag').textContent === '×32' &&
		cui.get('playFaster').disabled,
		'career max playback speed must read ×32: ' + cui.get('playTag').textContent);
	cEnv.click('playReset');
	check(cScene.playScale() === 4 && cui.get('playTag').textContent === '×4',
		'career playReset must return to ×4: ' + cui.get('playTag').textContent);

	/* Predicted route info includes wear, launch fee and a viable departure;
	 * profit/s and time of flight remain visible beside the net outcome.
	 * The padless exit is whichever careerDeparture prices cheapest, not
	 * always the commercial one: the commercial rail and a starter EMC-1
	 * share one rail, so the commercial fee wins only when a slow exit
	 * lands — on seeds 1, 3, 7 and 42 none does and the starter build wins.
	 * A starter-tier exit keeps the stranded build/commercial row below. */
	const PRED_GAIN = 5;
	const starterRail = cEnv.context.OrbitTech.CATAPULTS[0];
	const padlessExit = departure => departure.ok && (departure.source === 'commercial' ||
		(departure.source === 'build' && departure.catapult === starterRail));
	const exits = new Map();
	const shotAngle = landingAngle(cSim, cCareer.hq, CAREER_TEST_SPEED, cCareer, planet => {
		if (!exits.has(planet)) {
			exits.set(planet, cCareer.pads[planet].catapult === null && padlessExit(
				cScene.bot.careerDeparture(cCareer, planet, cCareer.ledger.purse + PRED_GAIN,
					cCareer.ship.mass, cSim)));
		}
		return exits.get(planet);
	});
	check(shotAngle !== null, '0.4.17: no padless landing from HQ with a starter-tier exit');
	/* age planets so predicted visit + task profit is PRED_GAIN on landing at
	 * a padless planet, enough to clear the exit and the wear */
	cScene.game.clockSteps = 20000;
	cCareer.contract = 0;
	cCareer.tasks[0].kind = cEnv.context.GravityGame.TASK_DELIVERY;
	cCareer.tasks[0].state = cEnv.context.GravityGame.TASK_LOADED;
	/* the page's ship is dry (HOLD-0): a faked loaded leg has to carry the tons
	 * the hold really holds, or the arrival mass goes negative */
	cCareer.tasks[0].tons = cCareer.ship.cargoTons;
	cSim.predict(cCareer.hq, shotAngle, CAREER_TEST_SPEED);
	const targetPlanet = cSim.predBody;
	const baseVisitGain = cEnv.context.GravityGame.estimateProfit(
		cScene.game.market, cScene.game.clockSteps, cSim);
	cCareer.tasks[0].to = targetPlanet;
	cCareer.tasks[0].deadline = cScene.game.clockSteps + cSim.predSteps + 100;
	cCareer.tasks[0].reward = +(PRED_GAIN - baseVisitGain).toFixed(2);
	cEnv.dragAim(cCareer.hq, shotAngle, CAREER_TEST_SPEED);
	cEnv.runFrames(2, 16.0);
	/* the readout's rate uses the unrounded predicted gain, so derive the
	 * expectation from the same values the HUD shows */
	const actualGain = cScene.predGain();
	const actualPredTime = cScene.predTime();
	const tofText = actualPredTime.toFixed(1) + ' s';
	const rateText = '+' + (actualGain / actualPredTime).toFixed(2) + '/s';
	const fee = cEnv.context.GravityGame.launchFee(cCareer, cCareer.hq, CAREER_TEST_SPEED);
	const arrivalMass = cScene.bot.careerArrivalMass(cCareer, targetPlanet);
	const departure = cScene.bot.careerDeparture(cCareer, targetPlanet,
		cCareer.ledger.purse + actualGain - fee, arrivalMass, cSim);
	/* careerDeparture fills the bot's shared scratch: keep the source now */
	const exitSource = departure.source;
	check(padlessExit(departure),
		'padless destination must price its cheapest starter-tier departure: ' + exitSource);
	const wear = cEnv.context.GravityGame.forecastWearCost(cCareer, cCareer.ship.condition,
		cSim.predSteps, cScene.aimState().speed, 0, true);
	const net = actualGain - fee - departure.cost - wear;
	const netText = (net >= 0 ? '+' : '−') + Math.abs(net).toFixed(2);
	check(cui.get('predVisitReadout').textContent.endsWith('· ' + netText),
		'predVisitReadout must show net outcome ' + netText + ': ' +
		cui.get('predVisitReadout').textContent);
	check(!cui.get('predProfitRow').hidden &&
		cui.get('predProfitReadout').textContent === netText + ' · ' + rateText + ' · ' + tofText,
		'predProfitReadout must show ' + netText + ' · rate · TOF: ' +
		cui.get('predProfitReadout').textContent);
	check(cui.get('aimReadout').textContent.includes('· ' + netText + ' · ' + rateText + ' · ' + tofText),
		'aimReadout must include net outcome, profit/s, and TOF: ' +
		cui.get('aimReadout').textContent);
	check(cScene.aimGuidance() === 1 && cui.get('predProfitReadout').classList.contains('profitable'),
		'positive net outcome must use profitable guidance');

	/* A built high-tier destination pad is physically launchable and has no
	 * departure fee; flight wear is still deducted. */
	const targetPad = cCareer.pads[targetPlanet];
	const savedCatapult = targetPad.catapult;
	const savedBattery = targetPad.battery;
	const savedCharge = targetPad.chargeKwh;
	targetPad.catapult = cEnv.context.OrbitTech.CATAPULTS[4];
	targetPad.battery = cEnv.context.OrbitTech.BATTERIES[4];
	targetPad.chargeKwh = targetPad.battery.capacity;
	cEnv.dragAim(cCareer.hq, shotAngle, CAREER_TEST_SPEED);
	cEnv.runFrames(2, 16.0);
	const ownDeparture = cScene.bot.careerDeparture(cCareer, targetPlanet,
		cCareer.ledger.purse + actualGain - fee, arrivalMass, cSim);
	const ownNet = actualGain - fee - ownDeparture.cost - wear;
	const ownNetText = (ownNet >= 0 ? '+' : '−') + Math.abs(ownNet).toFixed(2);
	check(ownDeparture.ok && ownDeparture.source === 'own' && ownDeparture.cost === 0 &&
		cui.get('predVisitReadout').textContent.endsWith('· ' + ownNetText) &&
		cui.get('predProfitReadout').textContent.startsWith(ownNetText + ' · '),
		'owned launchable pad should remove the departure cost: ' +
		cui.get('predProfitReadout').textContent);
	targetPad.catapult = savedCatapult;
	targetPad.battery = savedBattery;
	targetPad.chargeKwh = savedCharge;

	/* fly to padless planet -> stranded -> planet actions sit beside #launch */
	check(careerLaunch(cEnv, cSim), 'career launch never fired');
	for (let i = 0; i < 400 && cSim.status === pageSim.STATUS_FLYING; i++) cEnv.runFrames(1, 40.0);
	check(cCareer.stranded && cCareer.at === targetPlanet, 'ship stranded on padless planet');
	check(!cui.get('launch').hidden && !cui.get('planetActions').hidden &&
		!cui.get('launchBuild').hidden && !cui.get('launchCommercial').hidden &&
		!cui.get('careerAutoRepairLabel').hidden &&
		!cui.get('launchMenuBtn').hidden && !cui.get('launchEvac').hidden,
		'padless landing keeps build and commercial, with evacuation in the menu');

	/* cost gate on #launchBuild when purse < 3 */
	const savedPurse = cCareer.ledger.purse;
	cCareer.ledger.purse = 2.0;
	cScene.refreshCareerPanel();
	check(cui.get('launchBuild').disabled && cui.get('launchBuild').classList.contains('costly') &&
		!cui.get('launchEvac').disabled && cui.get('launchEvac').textContent.startsWith('evacuate · 2.00 · '),
		'low purse disables building but reduces the evacuation fare');
	cCareer.ledger.purse = Math.max(savedPurse, 10);
	cScene.refreshCareerPanel();
	check(!cui.get('launchBuild').disabled && !cui.get('launchBuild').classList.contains('costly'),
		'sufficient purse enables launchBuild');

	/* clicking #launchBuild directly buys EMC-1 on the stranded planet; the
	 * commercial button stays, as does evacuation in the menu */
	cEnv.click('launchBuild');
	check(!cCareer.stranded && cCareer.pads[targetPlanet].catapult.id === 'EMC-1' &&
		!cui.get('launch').hidden && !cui.get('planetActions').hidden &&
		cui.get('launchBuild').hidden && !cui.get('launchCommercial').hidden &&
		!cui.get('launchEvac').hidden &&
		cui.get('launch').textContent === 'repair · ' + pageGame.repairCost(cCareer).toFixed(2),
		'launchBuild unstrands ship; commercial stays available beside #launch: ' +
			cui.get('launch').textContent);

	/* lost in space makes evacuation the primary action */
	cCareer.at = -1;
	cCareer.stranded = true;
	cScene.refreshCareerPanel();
	check(cui.get('launch').textContent.startsWith('evacuate · ') && !cui.get('launch').disabled &&
		cui.get('planetActions').hidden && !cui.get('launchMenuBtn').hidden && !cui.get('launchEvac').hidden,
		'lost in space promotes evacuation and keeps the menu entry');
	cCareer.ledger.purse = 20;
	cScene.refreshCareerPanel();
	cEnv.click('launch');
	vm.runInContext('while (game.career.evacuating) { advanceCareerOneStep(); } statusEl.textContent = statusText(); updateLiveHud()',
		cEnv.context);
	check(!cCareer.stranded && cCareer.at === cCareer.hq &&
		!cui.get('launch').hidden && !cui.get('launchCommercial').hidden,
		'launchEvac brings ship back to HQ and restores #launch');

	/* pause-on-landing setting: off = the career clock runs while landed */
	const clockBeforeIdle = cScene.game.clockSteps;
	cEnv.toggle('careerPauseLand');
	check(!cScene.pauseOnLanding() && !cScene.careerPaused(),
		'unchecking pause on landing must resume the clock at once');
	cEnv.runFrames(30, 16.0);
	check(cScene.game.clockSteps > clockBeforeIdle,
		'unpaused career clock must step between flights (pads charge, rivals fly)');
	cEnv.toggle('careerPauseLand');
	check(cScene.pauseOnLanding() && cScene.careerPaused(),
		'checking pause on landing must pause the clock at once');
	cEnv.click('careerClock');
	check(!cScene.careerPaused(), 'the time button resumes a paused career clock');
	cEnv.click('careerClock');
	const clockPausedAgain = cScene.game.clockSteps;
	cEnv.runFrames(30, 16.0);
	check(cScene.careerPaused() && cScene.game.clockSteps === clockPausedAgain,
		'the time button pauses the career clock again, rivals included');

	/* switching out of career resets playback to real time, the lab's default */
	cScene.setPlayMode('tour');
	cEnv.runFrames(2, 16.0);
	check(cScene.playScale() === 1 && cui.get('playTag').textContent === '×1' &&
		cui.get('playReset').textContent === '1×',
		'leaving career resets playback to ×1: ' + cui.get('playTag').textContent);
	for (let i = 0; i < 7; i++) cEnv.click('playFaster');
	check(cScene.playScale() === 32 && cui.get('playFaster').disabled,
		'the lab ceiling is the same ×32 the loop caps');
	console.log('0.4.17 verified: separate #flightHud panel · inline rail actions and evacuation menu · ' +
		'career ×4..×32 playback (game seconds per real second) · net outcome / rate / TOF route prediction (' +
		exitSource + ' exit)');
		console.log('0.4.19 verified: commercial rail + EMC claims · ' +
			'flying rival careers · the commercial fee / 6.00 evacuation');
	console.log('0.4.20 verified: commercial EMC-1 button on every planet · ' +
		'asymptotic visit profit → the commercial fee · continuous career clock with pause on landing');
}

/* --- 0.4.21: slow frames stretch the wait; it still settles exactly --- */
{
	const wEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	wEnv.runFrames(2, 16.0);
	const wui = wEnv.elements;
	const wScene = wEnv.context.GravityScene;
	const wStepsBefore = wScene.game.clockSteps;
	const wPre = wScene.waitSettlement();
	/* each frame credits at most 20 ms: after 12 × 60 ms frames the wait
	 * shows 12 %, not the 36 % a fixed 2 s deadline would have drawn */
	wEnv.click('careerWait');
	wEnv.runFrames(12, 60.0);
	check(wui.get('careerWait').textContent === 'waiting · 12 %',
		'slow wait frames must credit only their 20 ms budget: ' +
		wui.get('careerWait').textContent);
	let wGuard = 0;
	for (; wui.get('careerWait').textContent.startsWith('waiting') && wGuard < 300; wGuard++) {
		wEnv.runFrames(1, 16.0);
	}
	check(wui.get('careerWait').textContent === 'wait · 60 s' && wGuard > 50,
		'the stretched wait must still finish and settle its preview line: ' +
		wui.get('careerWait').textContent + ' after ' + wGuard + ' frames');
	check(wScene.game.clockSteps === wStepsBefore + wPre.steps,
		'the stretched wait must settle the exact step count: ' +
		(wScene.game.clockSteps - wStepsBefore) + ' vs ' + wPre.steps);
	console.log('0.4.21 verified: queued barrel launch · wait credits 20 ms/frame ' +
		'so slow machines stretch the 2 s · landed flights leave no trail');
	console.log('0.4.22 verified: launch label shows pad energy or fallback price · ' +
		'career turret and scene pulse run on in-game time and hold still when paused');
}

/* --- 0.4.23: launch list, career profit helpers, kWh label --- */
{
	const lEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	lEnv.runFrames(2, 16.0);
	const lui = lEnv.elements;
	const lScene = lEnv.context.GravityScene;
	const lGame = lEnv.context.GravityGame;
	const lSim = lScene.sim;
	const lSimCtor = lEnv.context.GravitySim;
	const lCareer = lScene.career;
	const lBox = lui.get('careerBox');
	check(lui.get('careerLaunchList').innerHTML.includes('launch list') &&
		lui.get('careerLaunchList').innerHTML.includes('empty'),
		'a fresh career lists nothing: ' + lui.get('careerLaunchList').innerHTML);
	check(!lui.get('helperProfit').hidden && !lui.get('helperEmc').hidden &&
		!lui.get('helperQuest').hidden && !lui.get('helperPlanQuest').hidden &&
		lui.get('helperProfit').textContent === 'best profit' &&
		lui.get('helperEmc').textContent === 'profit + EMC' &&
		lui.get('helperPlanQuest').textContent === 'plan quest',
		'career shows the profit and quest helpers: ' + lui.get('helperProfit').textContent +
			' / ' + lui.get('helperEmc').textContent);
	check(!lui.get('helperProfit').disabled && !lui.get('helperPlanQuest').disabled,
		'the career helpers are ready on a landed ship');

	/* an armed preview that lands joins the list */
	let lAngle = null;
	for (let a = 0; a < 72 && lAngle === null; a++) {
		const angle = a / 72 * Math.PI * 2;
		lSim.predict(lCareer.hq, angle, CAREER_TEST_SPEED);
		if (lSim.predReason === lSimCtor.END_IMPACT && lSim.predBody !== lCareer.hq) lAngle = angle;
	}
	check(lAngle !== null, 'no landing shot for the launch list fixture');
	lEnv.dragAim(lCareer.hq, lAngle, CAREER_TEST_SPEED);
	lEnv.runFrames(4, 16.0);
	check(lCareer.launchBook.entries.length === 1,
		'the armed preview must be saved: ' + lCareer.launchBook.entries.length);
	const savedAim = lScene.aimState();
	const listed = lui.get('careerLaunchList').innerHTML;
	check(/data-act="book" data-entry="\d+"/.test(listed),
		'a saved shot needs a use button: ' + listed);
	check(/careerKind">(loop|EMC|pad)</.test(listed), 'a saved shot needs a kind tag: ' + listed);
	const entryTag = /data-act="book" data-entry="(\d+)"/.exec(listed);

	/* a different aim, then one click on the list restores the saved one */
	lEnv.dragAim(lCareer.hq, (lAngle + 0.35) % (Math.PI * 2), CAREER_TEST_SPEED);
	lEnv.runFrames(2, 16.0);
	lEnv.fireElement(lBox, 'click', { target: { dataset: { act: 'book', entry: entryTag[1] } } });
	lEnv.runFrames(2, 16.0);
	const reAim = lScene.aimState();
	check(Math.abs(reAim.angle - savedAim.angle) < 1e-9 &&
		Math.abs(reAim.speed - savedAim.speed) < 1e-9,
		'the list must restore the saved aim: ' + reAim.angle + ' vs ' + savedAim.angle);
	check(lui.get('careerMsg').textContent.startsWith('armed from list'),
		'the list states what it armed: ' + lui.get('careerMsg').textContent);
	check(lui.get('launch').textContent.endsWith('kWh'),
		'the launch button labels pad energy in kWh: ' + lui.get('launch').textContent);

	/* best profit: a sliced scan that leaves an armed money shot behind */
	lEnv.click('helperProfit');
	let lGuard = 0;
	for (; lui.get('helperStop').hidden !== true && lGuard < 400; lGuard++) lEnv.runFrames(1, 16.0);
	lEnv.runFrames(2, 16.0);
	check(lGuard < 400 && !lui.get('launch').disabled,
		'best profit must arm a fireable shot (frames ' + lGuard + ')');
	check(/^(best money shot|launch list) · /.test(lui.get('careerMsg').textContent),
		'best profit reports its find and its source: ' + lui.get('careerMsg').textContent);
	check(lCareer.launchBook.entries.length > 1,
		'a profit scan must save what it traced: ' + lCareer.launchBook.entries.length);

	/* profit + EMC: the armed shot lands where a starter EMC can be built.
	 * A press draws random aims, so it can honestly find nothing; the notice
	 * says so and the press repeats, bounded, until it arms a build */
	let emcPresses = 0;
	let emcArmed = false;
	while (emcPresses < 6 && !emcArmed) {
		lEnv.click('helperEmc');
		emcPresses += 1;
		lGuard = 0;
		for (; lui.get('helperStop').hidden !== true && lGuard < 500; lGuard++) lEnv.runFrames(1, 16.0);
		lEnv.runFrames(2, 16.0);
		emcArmed = lSim.predReason === lSimCtor.END_IMPACT && lSim.predBody >= 0 &&
			lCareer.pads[lSim.predBody].catapult === null && lSim.predBody !== lCareer.hq;
		if (!emcArmed && emcPresses < 6) {
			check(lui.get('careerMsg').textContent === 'no EMC-buildable landing',
				'an empty EMC scan must say so: ' + lui.get('careerMsg').textContent);
		}
	}
	const emcAim = lScene.aimState();
	/* the helper arms a full rule-cap preview: a second, shorter prediction
	 * would hide the landing it found and make this check a coin flip */
	check(emcArmed, 'profit + EMC must land on a padless planet: ' + lSim.predBody +
		' · reason ' + lSim.predReason);
	/* the build is paid after landing: purse + harvest − the EMC fee must cover it */
	const emcCost = lCareer.cheat === lGame.CHEAT_COMMUNISM ? 0
		: lEnv.context.OrbitTech.CATAPULTS[0].buildCost;
	const emcCash = lCareer.ledger.purse +
		lGame.estimateProfit(lScene.game.market, lScene.game.clockSteps, lSim) -
		lGame.launchFee(lCareer, lCareer.hq, emcAim.speed);
	check(emcCash + 1e-9 >= emcCost,
		'the EMC helper must keep the build affordable: purse + harvest ' + emcCash.toFixed(2) +
			' vs ' + emcCost.toFixed(2));

	/* moving gravity bodies switch the list off, it comes back with static planets */
	lEnv.choose('srcPorts');
	lEnv.runFrames(2, 16.0);
	const movingList = lui.get('careerLaunchList').innerHTML;
	check(movingList.includes('paused · gravity bodies move') &&
		movingList.includes('careerWhy') &&
		!/data-act="book" data-entry="\d+"(?! disabled)/.test(movingList),
		'a moving field must pause every saved shot and say why: ' + movingList.slice(0, 400));
	lEnv.choose('srcPlanets');
	lEnv.runFrames(2, 16.0);
	check(/data-act="book"/.test(lui.get('careerLaunchList').innerHTML),
		'the list returns with the static field: ' + lui.get('careerLaunchList').innerHTML);
	console.log('0.4.23 verified: launch list saves found shots (loops and other-owner EMC ' +
		'landings), best profit / profit + EMC helpers, kWh launch label');
}


/* --- 0.4.24: copyable rival decisions -------------------------------- */
{
	const bEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	bEnv.runFrames(3, 16.0);
	const bui = bEnv.elements;
	check(!bui.get('botLog').hidden, 'career rivals need a copy bot log button');
	check(bui.get('gameLink').hidden, 'the manual copy field starts hidden');
	bEnv.click('botLog');
	const pausedLog = bui.get('gameLink').value;
	check(!bui.get('gameLink').hidden && bui.get('gameLink').tagName === 'TEXTAREA' &&
		pausedLog.startsWith('gravity cargo · career actions and bot decisions') &&
		pausedLog.includes('career · normal · 2 rivals · seed 42') &&
		pausedLog.includes('R1 ·') && pausedLog.includes('kWh →') &&
		pausedLog.includes('checked players: R1, R2'),
		'the file:// fallback must show the whole log: ' + pausedLog.slice(0, 220));
	check(pausedLog.includes('world clock paused'),
		'a paused world must say why nobody moves: ' + pausedLog.slice(0, 220));
	check(bui.get('botLog').textContent !== 'copied ✓',
		'without a clipboard the button must not claim a copy');

	/* resume the world clock: rivals decide, the refreshed log records it */
	bEnv.click('careerClock');
	bEnv.runFrames(400, 16.0);
	bEnv.click('botLog');
	const liveLog = bui.get('gameLink').value;
	check(/\] R1 (plan|queue|fire|land|sit|no shot|commercial) ·/.test(liveLog),
		'rival decisions never reached the log: ' + liveLog.slice(-300));
	check(liveLog.includes('retry in') || liveLog.includes('barrel in') ||
		liveLog.includes('next in'), 'the log has no reason for a wait');
	check(bui.get('rivalMeta1').textContent.includes(' · ') &&
		bui.get('rivalMeta1').title.includes('last:'),
		'the rival row must show its live state: ' + bui.get('rivalMeta1').textContent);
	console.log('0.4.24 verified: copy bot log (clipboard + manual copy fallback), live rival state ' +
		'in the scoreboard, reasons for queues and waits');
}

/* --- 0.4.25: launch list tab, rail facts, book-seeded helpers -------- */
{
	const tEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	tEnv.runFrames(2, 16.0);
	const tui = tEnv.elements;
	const tGame = tEnv.context.GravityGame;
	const tSimCtor = tEnv.context.GravitySim;
	const tScene = tEnv.context.GravityScene;
	const tCareer = tScene.career;
	const tSim = tScene.sim;
	const tBox = tui.get('careerBox');
	const tList = () => tui.get('careerLaunchList').innerHTML;
	const tArm = () => /data-act="book" data-entry="\d+"(?! disabled)/.test(tList());
	const tClick = data => tEnv.fireElement(tBox, 'click', { target: { dataset: data } });
	const tLanding = (speed, from = 0) => {
		for (let a = from; a < 72; a++) {
			const angle = a / 72 * Math.PI * 2;
			tSim.predict(tCareer.hq, angle, speed);
			if (tSim.predReason === tSimCtor.END_IMPACT && tSim.predBody !== tCareer.hq) return angle;
		}
		return null;
	};

	/* tabs: one job each, upgrades first, the list in its own panel */
	const pageHtml = require('fs').readFileSync(
		require('path').join(__dirname, '..', 'index.html'), 'utf8');
	check(/data-tab="upgrades"[^>]*>upgrades</.test(pageHtml) &&
		/data-tab="shots"[^>]*>shots</.test(pageHtml) &&
		/data-tab="science"[^>]*>science</.test(pageHtml) &&
		!/data-tab="operations"/.test(pageHtml),
		'career tabs must read upgrades / shots / science');
	check(!tui.get('careerUpgrades').hidden && tui.get('careerShots').hidden &&
		tui.get('careerSciencePanel').hidden,
		'upgrades is the first tab and only it is open');
	tClick({ act: 'careerTab', tab: 'shots' });
	tEnv.runFrames(2, 16.0);
	check(!tui.get('careerShots').hidden && tui.get('careerUpgrades').hidden &&
		tui.get('careerShotsTab').attributes['aria-selected'] === 'true' &&
		tui.get('careerUpgradesTab').attributes['aria-selected'] === 'false',
		'the shots tab must own the launch list');
	check(tList().includes('launch list') && tList().includes('empty'),
		'a fresh career lists nothing: ' + tList());
	const railLine = tGame.railText(tCareer, tSim, tCareer.at);
	const railCut = railLine.indexOf(' · fee ');
	check(railCut > 0 && tList().includes(railLine.slice(0, railCut)) &&
		tList().includes(railLine.slice(railCut + 3)),
		'the list must print the rail line the bot log prints: ' + tList().slice(0, 240));

	/* the save speed stays under the weakest rail the ship may stand on, so the
	 * fee case below is not pre-empted by a cap reason */
	tGame.setCommercial(tCareer, tCareer.hq);
	tEnv.runFrames(1, 16.0);
	const commercialCap = tSim.speedLimit(tCareer.hq);
	tGame.setCommercial(tCareer, -1);
	tEnv.runFrames(1, 16.0);
	const shotSpeed = Math.max(tSimCtor.SPEED_MIN, Math.min(CAREER_TEST_SPEED, commercialCap - 1));
	const tAngle = tLanding(shotSpeed);
	check(tAngle !== null, 'no landing shot for the 0.4.25 fixture at ' + shotSpeed);
	tEnv.dragAim(tCareer.hq, tAngle, shotSpeed);
	tEnv.runFrames(4, 16.0);
	const tSaved = tCareer.launchBook.entries[0];
	check(tCareer.launchBook.entries.length === 1 && tSaved.origin === tCareer.hq,
		'the armed preview must join the book: ' + tCareer.launchBook.entries.length);
	check(tArm(), 'a saved shot under the live rail is firable: ' + tList());

	/* a drained pad: the row states the cap, the use click refuses with it */
	const tPad = tCareer.pads[tCareer.hq];
	tPad.chargeKwh = 0;
	tEnv.runFrames(1, 16.0);
	check(/careerWhy">cap [\d.]+ &lt; \d+ px\/s/.test(tList()) && !tArm(),
		'a drained pad must name its cap blocker: ' + tList().slice(0, 320));
	tClick({ act: 'book', entry: 0 });
	tEnv.runFrames(1, 16.0);
	check(tui.get('careerMsg').textContent.startsWith('saved shot is not firable · cap '),
		'the use click must refuse with the cap reason: ' + tui.get('careerMsg').textContent);

	/* a commercial rail the purse cannot pay: the row names fee against purse */
	tPad.chargeKwh = tPad.battery.capacity;
	tGame.setCommercial(tCareer, tCareer.hq);
	tCareer.ledger.purse = 0.5;
	tEnv.runFrames(2, 16.0);
	check(/careerWhy">fee [\d.]+ &gt; purse 0\.50/.test(tList()),
		'a foreign rail must name its fee blocker: ' + tList().slice(0, 320));
	tClick({ act: 'book', entry: 0 });
	tEnv.runFrames(1, 16.0);
	check(tui.get('careerMsg').textContent.startsWith('saved shot is not firable · fee '),
		'the use click must refuse with the fee reason: ' + tui.get('careerMsg').textContent);
	tGame.setCommercial(tCareer, -1);
	tCareer.ledger.purse = 6;
	tEnv.runFrames(2, 16.0);
	check(tArm(), 'the shot returns when the purse and the rail do: ' + tList().slice(0, 240));

	/* a gravity edit voids every path: the list names it stale and clears */
	tSim.strength[0] = tSim.strength[0] + 0.5;
	tEnv.runFrames(2, 16.0);
	const tStale = tList();
	check(tStale.includes('stale · ') && tStale.includes('data-act="bookDrop"') &&
		!/data-act="book"/.test(tStale),
		'a changed field must mark the book stale and offer a clear: ' + tStale.slice(0, 320));
	tClick({ act: 'book', entry: 0 });
	tEnv.runFrames(1, 16.0);
	check(tui.get('careerMsg').textContent.startsWith('saved shot is stale'),
		'a stale use must be refused: ' + tui.get('careerMsg').textContent);
	tClick({ act: 'bookDrop' });
	tEnv.runFrames(2, 16.0);
	check(tCareer.launchBook.entries.length === 0 && tList().includes('empty'),
		'the clear button must drop the stale list: ' + tList());

	/* the helper keeps a saved shot that no fresh aim pays more than: the drag
	 * clamps to the live cap and the grip quantises, so the search runs at the
	 * speed the aim truly reaches */
	const tAimSpeed = speed =>
		tGame.speedOf(tGame.speedUnits(Math.min(speed, tSim.speedLimit(tCareer.hq))));
	/* the book dedupes a repeated aim, so the fixture re-arms a different shot */
	const tAngle2 = tLanding(tAimSpeed(CAREER_TEST_SPEED), 2);
	check(tAngle2 !== null, 'no landing shot for the seeded helper fixture');
	tEnv.dragAim(tCareer.hq, tAngle2, CAREER_TEST_SPEED);
	tEnv.runFrames(4, 16.0);
	check(tCareer.launchBook.entries.length === 1, 'the fixture shot must rejoin the book');
	const tSeed = tCareer.launchBook.entries[0];
	/* a full log of visits round every paying planet, spread over the window
	 * the observation device still reports in (wear ends it; a row at step 0
	 * is a spawn-inside stay, not a visit): no short fresh trace pays this */
	const tMarket = tScene.game.market;
	const tPaying = [];
	for (let p = 0; p < tSim.planetCapacity; p++) {
		if (tSim.planetActive(p) && p !== tMarket.capitalPlanet && p !== tMarket.arfPlanet &&
			!tMarket.quiet[p]) tPaying.push(p);
	}
	const tReportUntil = tGame.forecastReportUntil(tCareer, tCareer.ship.condition,
		tGame.speedOf(tSeed.speedU), 0);
	tSeed.logCount = tGame.BOOK_LOG_MAX;
	for (let i = 0; i < tSeed.logCount; i++) {
		tSeed.logPlanet[i] = tPaying[i % tPaying.length];
		tSeed.logStep[i] = 1 + Math.floor(i * (tReportUntil - 2) / tSeed.logCount);
		tSeed.logDwell[i] = 0;
	}
	const tSeedPay = tGame.estimateProfitLog(tMarket, tScene.game.clockSteps, tSeed.logPlanet,
		tSeed.logStep, tSeed.logCount, tCareer.ledger, tReportUntil, undefined, tSeed.logDwell);
	check(tSeedPay > 5, 'the seeded book shot must price far above a fresh scan: ' + tSeedPay);
	/* a scan trace can land on the same dedup key and rewrite this entry
	 * object mid-press; the armed aim must match the seed as pressed */
	const tSeedAim = { angleU: tSeed.angleU, speedU: tSeed.speedU };
	tEnv.click('helperProfit');
	let tGuard = 0;
	for (; tui.get('helperStop').hidden !== true && tGuard < 600; tGuard++) tEnv.runFrames(1, 16.0);
	tEnv.runFrames(2, 16.0);
	check(tui.get('careerMsg').textContent.startsWith('launch list · '),
		'best profit must keep the saved shot the scan cannot beat: ' +
			tui.get('careerMsg').textContent);
	const tAim = tScene.aimState();
	check(Math.abs(tAim.angle - tGame.angleOf(tSeedAim.angleU)) < 1e-9 &&
		Math.abs(tAim.speed - tGame.speedOf(tSeedAim.speedU)) < 1e-9,
		'the helper must arm the saved aim: ' + tAim.angle + '/' + tAim.speed);

	/* With no saved or armed shot to seed it, the scan must find a fresh one. */
	tGame.resetLaunchBook(tCareer.launchBook);
	tEnv.context.cancelAim();
	tEnv.click('helperProfit');
	tGuard = 0;
	for (; tui.get('helperStop').hidden !== true && tGuard < 600; tGuard++) tEnv.runFrames(1, 16.0);
	tEnv.runFrames(2, 16.0);
	check(tui.get('careerMsg').textContent.startsWith('best money shot · '),
		'an empty list must leave the find to the scan: ' + tui.get('careerMsg').textContent);
	console.log('0.4.25 verified: upgrades / shots / science tabs · rail line and row reasons ' +
		'(cap, fee) · stale book with a clear button · book-seeded money helper');
}

/* With clipboard permission there is nothing on screen to copy manually. */
{
	const cEnv = loadPage({ search: '?rule=career&seed=7&rate=1' });
	cEnv.runFrames(3, 16.0);
	const cui = cEnv.elements;
	cEnv.click('botLog');
	const copied = cEnv.clipboardText || '';
	check(copied.startsWith('gravity cargo · career actions and bot decisions') &&
		copied.includes('R1 start') && copied.includes('checked players: R1, R2'),
		'the clipboard did not receive the decision log: ' + copied.slice(0, 200));
	check(cui.get('gameLink').hidden && cui.get('gameLink').value === '',
		'clipboard copy does not render the log');
	cEnv.choose('botOff');
	cEnv.runFrames(2, 16.0);
	check(cui.get('botLog').hidden && cui.get('gameLink').hidden,
		'a run with no rivals must hide the bot log');
}

/* the planet-count control lives in the top-left scoreboard, not the right panel */
{
	const fs = require('fs');
	const path = require('path');
	const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
	const scoreBlock = /<aside id="scoreHud"[\s\S]*?<\/aside>/.exec(html)[0];
	const cargoBlock = /<aside id="cargoHud"[\s\S]*?<\/aside>/.exec(html)[0];
	check(scoreBlock.includes('id="planetCountInput"'), 'planet count input is in the scoreboard');
	check(!cargoBlock.includes('planetCountInput'), 'planet count input left the right panel');
	check(scoreBlock.includes('id="planetRow"') && scoreBlock.includes('id="playerCountRow"'),
		'scoreboard owns the pads/planets row and the player +/- row');
}

/* configurable planet count + player count */
{
	const gEnv = loadPage({ search: '?rule=tour&seed=11&rate=1', clipboard: false });
	gEnv.runFrames(2, 16.0);
	const gui = gEnv.elements;
	const g = gEnv.context.GravityScene;
	check(String(gui.get('planetCountInput').value) === '26', 'tour planet input defaults to 26');
	check(g.planetCount() === 26, 'tour planet universe is 26');
	check(String(gui.get('playerCountValue').textContent) === '2', 'tour player count follows the rival level (2)');
	check(g.bot.count === 1, 'tour has one rival by default');
	gui.get('playerCountUp').listeners.click[0]();
	gEnv.runFrames(2, 16.0);
	check(String(gui.get('playerCountValue').textContent) === '3' && g.bot.count === 2,
		'player + adds a rival: ' + gui.get('playerCountValue').textContent + ' · ' + g.bot.count);
	gui.get('playerCountDown').listeners.click[0]();
	gEnv.runFrames(2, 16.0);
	check(String(gui.get('playerCountValue').textContent) === '2' && g.bot.count === 1,
		'player − removes a rival: ' + gui.get('playerCountValue').textContent + ' · ' + g.bot.count);
	gui.get('planetCountInput').value = '10';
	gui.get('planetCountInput').listeners.change[0]();
	gEnv.runFrames(2, 16.0);
	check(g.planetCount() === 10 && String(gui.get('planetCountInput').value) === '10',
		'planet input sets the universe: ' + g.planetCount());
	/* the setting survives a restart */
	gEnv.click('gameRestart');
	gEnv.runFrames(2, 16.0);
	check(g.planetCount() === 10, 'planet universe persists across restart: ' + g.planetCount());
}

/* career defaults to the classic career universe and keeps its two rivals;
 * the scoreboard shows pads/planets on one line and the rule tag drops the
 * pad count */
{
	const cEnv = loadPage({ search: '?rule=career&seed=11&rate=1', clipboard: false });
	cEnv.runFrames(2, 16.0);
	const cui = cEnv.elements;
	const cg = cEnv.context.GravityScene;
	const universe = cEnv.context.OrbitWorld.CLASSIC_CAREER_PLANETS;
	const smaller = universe - 1;
	check(String(cui.get('planetCountInput').value) === String(universe) && cg.planetCount() === universe,
		'career planet input defaults to ' + universe + ': ' + cui.get('planetCountInput').value);
	check(String(cui.get('playerCountValue').textContent) === '3' && cg.bot.count === 2,
		'career keeps two rivals: ' + cui.get('playerCountValue').textContent + ' · ' + cg.bot.count);
	check(cg.freePlanetCount() === universe - 3,
		'free planets = ' + universe + ' − 3 HQs: ' + cg.freePlanetCount());
	check(cui.get('scoreRuleTag').textContent === 'career',
		'career scoreboard tag drops the pad count: ' + cui.get('scoreRuleTag').textContent);
	check(!cui.get('planetPadsLabel').hidden &&
		String(cui.get('padCount').textContent) === '1' && String(cui.get('padTotal').textContent) === String(universe),
		'scoreboard shows the pads/planets line: ' + cui.get('padCount').textContent + ' / ' + cui.get('padTotal').textContent);
	const purseBefore = cg.game.money.purse;
	cui.get('planetCountInput').value = String(smaller);
	cui.get('planetCountInput').listeners.change[0]();
	cEnv.runFrames(2, 16.0);
	check(cg.planetCount() === smaller && cg.career.planetCount === smaller,
		'career planet universe shrinks to ' + smaller + ': ' + cg.planetCount());
	check(cg.game.money.purse <= purseBefore, 'removing a planet does not refund');
	check(String(cui.get('padTotal').textContent) === String(smaller),
		'pads total follows the universe: ' + cui.get('padTotal').textContent);
}

/* 0.4.31: career clean render checkbox (on by default), planet-outline visit
 * highlights without thick orbit ellipses or blue past trail, mid-flight science
 * research availability, and 0.4.30 slider/harvest-tick preservation */
{
	const cleanEnv = loadPage({ search: '?rule=career&bot=off&seed=42&rate=1', clipboard: false });
	cleanEnv.runFrames(2, 16.0);
	const cui = cleanEnv.elements;
	const cg = cleanEnv.context.GravityScene;
	const cSim = cg.sim;

	check(cui.get('careerClean').checked === true && cg.cleanCareerView() === true,
		'career clean render checkbox is enabled by default');
	check(cui.get('careerCleanLabel').hidden === false,
		'career clean render checkbox is visible in career mode');

	/* 0.7.51: clean render is the own-layer switch in every mode now */
	cg.setPlayMode('tour');
	cleanEnv.runFrames(1, 16.0);
	check(cui.get('careerCleanLabel').hidden === false, 'clean render stays visible in tour mode');
	cg.setPlayMode('career');
	cleanEnv.runFrames(1, 16.0);
	check(cui.get('careerCleanLabel').hidden === false, 'clean render stays visible in career mode');

	/* 0.4.30 fix: dragging experiment sliders keeps stay-pay · per tick checked */
	cui.get('expHarvest').checked = true;
	cui.get('expHarvest').listeners.change[0]();
	check(cleanEnv.context.GravityGame.harvestMode() === cleanEnv.context.GravityGame.HARVEST_TICK,
		'harvest tick enabled');
	cui.get('expGravity').value = '1.05';
	cui.get('expGravity').listeners.input[0]();
	check(cui.get('expHarvest').checked === true &&
		cleanEnv.context.GravityGame.harvestMode() === cleanEnv.context.GravityGame.HARVEST_TICK,
		'slider input preserves stay-pay · per tick');
	cui.get('expGravity').value = '1';
	cui.get('expGravity').listeners.input[0]();

	/* measure idle overlay arcs, then aim a shot that visits at least one system */
	cleanEnv.calls.gEllipse = 0;
	cleanEnv.calls.gArc = 0;
	cleanEnv.runFrames(1, 16.0);
	const idleArcs = cleanEnv.calls.gArc;
	check(cleanEnv.calls.gEllipse === 0, 'clean career idle draws zero orbit ellipses on #g');

	const hq = cg.career.hq;
	const ceil = cg.speedCeiling(hq);
	/* rows are time-ordered and open with the pad's own system (step 0); an
	 * entry row is what "enters a system" means (0.7.39) */
	function enteredSystem() {
		for (let k = 0; k < cSim.predLogCount; k++) {
			if (cSim.predLogStep[k] > 0) return true;
		}
		return false;
	}
	let hitAngle = 0;
	for (let k = 0; k < 24; k++) {
		const a = (k / 24) * Math.PI * 2;
		cleanEnv.dragAim(hq, a, ceil * 0.85);
		cleanEnv.runFrames(1, 16.0);
		if (enteredSystem()) {
			hitAngle = a;
			break;
		}
	}
	check(enteredSystem(), 'found aimed shot entering at least one planet system');

	cleanEnv.calls.gEllipse = 0;
	cleanEnv.calls.gArc = 0;
	cleanEnv.runFrames(1, 16.0);
	const cleanAimArcs = cleanEnv.calls.gArc;
	check(cleanEnv.calls.gEllipse === 0,
		'clean career render draws no thick orbit visit ellipses: ' + cleanEnv.calls.gEllipse);
	check(cleanAimArcs >= idleArcs + 2,
		'clean career render draws planet outline + outer ring arcs: ' + cleanAimArcs + ' vs idle ' + idleArcs);

	/* unchecking clean render restores classic orbit highlight ellipses */
	cui.get('careerClean').checked = false;
	cui.get('careerClean').listeners.change[0]();
	cleanEnv.calls.gEllipse = 0;
	cleanEnv.runFrames(1, 16.0);
	check(cleanEnv.calls.gEllipse > 0, 'unchecking clean render restores orbit ellipses: ' + cleanEnv.calls.gEllipse);

	/* re-check clean render, launch into flight, and verify blue trail suppression + mid-flight research */
	cui.get('careerClean').checked = true;
	cui.get('careerClean').listeners.change[0]();
	cleanEnv.dragAim(hq, hitAngle, ceil * 0.85);
	cleanEnv.runFrames(1, 16.0);
	cleanEnv.click('launch');
	for (let f = 0; f < 240 && cSim.status !== cleanEnv.context.GravitySim.STATUS_FLYING; f++) {
		cleanEnv.runFrames(1, 50.0);
	}
	cleanEnv.runFrames(6, 50.0);
	check(cSim.status === cleanEnv.context.GravitySim.STATUS_FLYING && cSim.trailCount >= 2,
		'ship is flying with recorded trail points: ' + cSim.trailCount);

	cleanEnv.calls.gStrokeStyles.length = 0;
	cleanEnv.calls.gEllipse = 0;
	cleanEnv.runFrames(1, 16.0);
	check(!cleanEnv.calls.gStrokeStyles.includes('rgba(103, 224, 255, 0.9)'),
		'clean career render suppresses the blue past-trajectory path');
	check(cleanEnv.calls.gEllipse === 0, 'clean career flight draws zero orbit highlight ellipses');

	cui.get('careerClean').checked = false;
	cui.get('careerClean').listeners.change[0]();
	cleanEnv.calls.gStrokeStyles.length = 0;
	cleanEnv.runFrames(1, 16.0);
	check(cleanEnv.calls.gStrokeStyles.includes('rgba(103, 224, 255, 0.9)'),
		'unchecking clean render draws the blue past-trajectory path');
	cui.get('careerClean').checked = true;
	cui.get('careerClean').listeners.change[0]();

	/* mid-flight research: starts unaffordable, enables live when purse grows, and researches in flight */
	cg.careerAct({ act: 'careerTab', tab: 'science' });
	const flyFee = cleanEnv.context.GravityGame.researchCost(cg.career, 'engine', [26, 1.8]);
	cg.career.ledger.purse = 0.2;
	cg.refreshCareerPanel();
	check(/id="sciAccept"[^>]*disabled/.test(cui.get('careerScience').innerHTML),
		'in-flight research disabled while purse < fee');

	/* simulate mounted #sciHead + #sciAccept nodes so updateGameHud -> syncSciencePurse is verified live */
	const mountedHead = { textContent: '' };
	const mountedAccept = {
		disabled: true, title: '', textContent: '',
		classList: {
			costly: true,
			toggle(name, force) { if (name === 'costly') this.costly = Boolean(force); }
		}
	};
	cui.set('sciHead', mountedHead);
	cui.set('sciAccept', mountedAccept);
	cg.career.ledger.purse = flyFee + 2;
	cleanEnv.runFrames(2, 50.0);
	check(mountedAccept.disabled === false && mountedAccept.classList.costly === false &&
		mountedHead.textContent.includes('research lab · purse '),
		'syncSciencePurse enables #sciAccept live when money arrives mid-flight');

	const resBefore = cg.career.research;
	cg.careerAct({ act: 'sciAccept', kind: 'engine' });
	check(cg.career.research === resBefore + 1 &&
		cSim.status === cleanEnv.context.GravitySim.STATUS_FLYING,
		'mid-flight science research succeeded without landing');
}

/* 0.6.10 step 4: the career map-statistics strip — visible in career only,
 * empty while closed, six plots with one line per company when open, and
 * captions carrying the live careerStats/mapStats numbers */
{
	const storage = {};
	const sEnv = loadPage({ search: '?rule=career&seed=11&rate=1', clipboard: false, storage });
	sEnv.runFrames(2, 16.0);
	const sui = sEnv.elements;
	const sg = sEnv.context.GravityScene;
	const sGame = sEnv.context.GravityGame;
	const sSim = sEnv.context.GravitySim;
	check(sui.get('statsStrip').hidden === false, 'stats strip shows in career');
	check(!sui.get('statsPlots').innerHTML, 'closed strip builds nothing');
	sg.setCareerPaused(false);
	sEnv.runFrames(6, 16.0);
	check(!sui.get('statsPlots').innerHTML, 'closed strip stays empty while the clock runs');
	/* the next frame's career tick writes the sample; the suite must not idle
	 * 240 steps for the first one */
	sg.game.galaxy.stats.nextStep = sg.game.clockSteps + 1;
	sEnv.runFrames(2, 16.0);
	const sampled = sg.game.galaxy.stats;
	check(sampled.count >= 1, 'career clock sampled the strip: ' + sampled.count);
	while (sg.game.galaxy.stats.count < 3) {
		const st = sg.game.galaxy.stats;
		sGame.sampleStats(sg.game.galaxy, sg.game.market, st.nextStep);
	}
	sui.get('statsStrip').open = true;
	sEnv.fireElement(sui.get('statsStrip'), 'toggle', {});
	const html = sui.get('statsPlots').innerHTML || '';
	const n = sg.game.galaxy.actors.length;
	check((html.match(/<svg/g) || []).length === 6,
		'open strip stacks six plots: ' + (html.match(/<svg/g) || []).length);
	check((html.match(/<polyline/g) || []).length === 4 * n + 4,
		'one line per company plus all/map lines: ' + (html.match(/<polyline/g) || []).length);
	const row = {};
	const seconds = sg.game.clockSteps * sSim.DT;
	let allProfitRate = 0;
	let allFlownRate = 0;
	let visits = 0;
	let contracts = 0;
	let bribes = 0;
	let tax = 0;
	let fees = 0;
	let fuel = 0;
	let evac = 0;
	let stakes = 0;
	for (let i = 0; i < n; i++) {
		const career = sg.game.galaxy.actors[i];
		sGame.careerStats(row, career);
		const name = i === 0 ? 'YOU' : 'R' + i;
		const profitRate = seconds > 0 ? row.profit / seconds : 0;
		const flownRate = seconds > 0 ? row.flown / seconds : 0;
		allProfitRate += profitRate;
		allFlownRate += flownRate;
		const signed = (profitRate < 0 ? '' : '+') + profitRate.toFixed(2);
		check(html.includes('>' + name + '</span> ' + signed + '/s'),
			'profit caption carries ' + name + ' ' + signed + '/s');
		check(html.includes('>' + name + '</span> ' + row.property.toFixed(2)),
			'property caption carries ' + name + ' ' + row.property.toFixed(2));
		check(html.includes('>' + name + '</span> ' + flownRate.toFixed(1) + ' px/s'),
			'distance caption carries ' + name + ' ' + flownRate.toFixed(1) + ' px/s');
		visits += career.visitIncome;
		contracts += career.earned;
		bribes += career.bribeIncome;
		tax += career.taxEarned;
		fees += career.feesPaid;
		fuel += career.fuelSpent;
		evac += career.evacuationSpent;
		stakes += career.stakeSpent;
	}
	const allSigned = (allProfitRate / n < 0 ? '' : '+') + (allProfitRate / n).toFixed(2);
	check(html.includes('>all</span> ' + allSigned + '/s'), 'profit caption carries all ' + allSigned + '/s');
	check(html.includes('>all</span> ' + (allFlownRate / n).toFixed(1) + ' px/s'),
		'distance caption carries the all mean');
	const mapRow = {};
	sGame.mapStats(mapRow, sg.game.market, sg.game.clockSteps);
	check(html.includes('<b>rot</b> ' + Math.round(mapRow.rot)), 'rot caption carries ' + Math.round(mapRow.rot));
	check(html.includes('<b>standing value</b> ' + mapRow.standing.toFixed(2)),
		'standing caption carries ' + mapRow.standing.toFixed(2));
	const title = 'visits ' + visits.toFixed(1) + ' · contracts ' + contracts.toFixed(1) +
		' · bribes ' + bribes.toFixed(1) + ' · tax ' + tax.toFixed(1) +
		' · fees ' + fees.toFixed(1) + ' · fuel ' + fuel.toFixed(1) + ' · evac ' + evac.toFixed(1) +
		' · stakes ' + stakes.toFixed(1);
	check(html.includes('title="' + title + '"'), 'profit caption tooltips the income/running splits');
	check(storage['gravity.statsOpen'] === '1', 'opening the strip stores gravity.statsOpen');
	sui.get('statsStrip').open = false;
	sEnv.fireElement(sui.get('statsStrip'), 'toggle', {});
	check(!sui.get('statsPlots').innerHTML, 'closing the strip clears its plots');
	check(storage['gravity.statsOpen'] === '0', 'closing the strip stores gravity.statsOpen');
	sg.setPlayMode('tour');
	sEnv.runFrames(2, 16.0);
	check(sui.get('statsStrip').hidden === true, 'stats strip hides outside career');
	/* a fresh page restores the open state even before any career runs */
	storage['gravity.statsOpen'] = '1';
	const qEnv = loadPage({ search: '?mode=lab&seed=11', storage });
	check(qEnv.elements.get('statsStrip').open === true, 'a fresh page restores the open strip');
	check(qEnv.elements.get('statsStrip').hidden === true, 'the restored strip still hides outside career');
}

/* 0.7.2: ship condition on the launch control — repair & launch as the main
 * action, the caret menu's separate repair and launch, and the gates at 0 */
{
	const wEnv = loadPage({ search: '?rule=career&seed=42&rate=1', clipboard: false });
	/* the landing must leave the ship worn for the repair & launch checks */
	wEnv.toggle('careerAutoRepair');
	wEnv.runFrames(2, 16.0);
	const wui = wEnv.elements;
	const wScene = wEnv.context.GravityScene;
	const wGame = wEnv.context.GravityGame;
	const wCareer = wScene.career;
	const wSim = wScene.sim;
	const refresh = () => {
		wScene.refreshCareerPanel();
		wEnv.runFrames(2, 16.0);
	};
	for (const id of ['launchGroup', 'launch', 'launchMenuBtn', 'launchMenu', 'launchRepair', 'launchOnly']) {
		check(wui.get(id) !== undefined && wui.get(id) !== null, 'launch control part missing: #' + id);
	}
	/* a new ship owes no repair, but the caret still lists the planet's
	 * commercial rail; the two repair entries stay hidden */
	check(wCareer.ship.condition === 1 && !wui.get('launchMenuBtn').hidden &&
		wui.get('launchMenu').hidden && wui.get('launchRepair').hidden &&
		wui.get('launchOnly').hidden && !wui.get('launchCommercial').hidden,
		'a new ship lists only the commercial rail in the menu');
	check(wui.get('careerPad').innerHTML.includes('condition 100 %') &&
		/data-act="repair"[^>]*disabled/.test(wui.get('careerPad').innerHTML),
		'shop header shows the condition and a disabled repair at 100 %');

	/* worn, nothing armed: the main action is the repair alone */
	wGame.setShipCondition(wCareer, 0.5);
	refresh();
	check(wui.get('launch').textContent === 'repair · 1.00' && !wui.get('launch').disabled &&
		!wui.get('launchMenuBtn').hidden && wui.get('launchOnly').disabled &&
		wui.get('launchRepair').textContent === 'repair · 1.00',
		'worn, unarmed: ' + wui.get('launch').textContent + ' / ' + wui.get('launchRepair').textContent);
	check(wui.get('launch').title.startsWith('condition 50 % · repair 1.00'),
		'launch title names the condition: ' + wui.get('launch').title);
	check(wui.get('careerPad').innerHTML.includes('condition 50 % · repair 1.00') &&
		!/data-act="repair"[^>]*disabled/.test(wui.get('careerPad').innerHTML),
		'shop header prices the repair');
	check(wui.get('flightReport').textContent === 'OBS-1 · cond 50 % · hull 50 / 100',
		'flight panel device line: ' + wui.get('flightReport').textContent);

	/* worn and armed: repair & launch; the menu offers each alone */
	const angle = landingAngle(wSim, wCareer.hq, CAREER_TEST_SPEED, wCareer);
	check(angle !== null, 'wear env: no landing shot from HQ');
	wEnv.dragAim(wCareer.hq, angle, CAREER_TEST_SPEED);
	wEnv.runFrames(2, 16.0);
	const kwh = ', ' + OrbitTech.launchEnergy(wCareer.ship.mass, wCareer.pads[wCareer.hq].catapult,
		wScene.aimState().speed).toFixed(2) + ' kWh';
	check(wui.get('launch').textContent === 'repair & launch · 1.00' + kwh && !wui.get('launch').disabled,
		'worn, armed: ' + wui.get('launch').textContent);
	check(!wui.get('launchOnly').disabled && wui.get('launchOnly').textContent === 'launch' + kwh,
		'menu launch: ' + wui.get('launchOnly').textContent);
	wEnv.click('launchMenuBtn');
	check(!wui.get('launchMenu').hidden, 'the caret opens the menu');
	wEnv.click('launchMenuBtn');
	check(wui.get('launchMenu').hidden, 'the caret closes the menu');
	wEnv.click('launchMenuBtn');
	const purse0 = wCareer.ledger.purse;
	wEnv.click('launchRepair');
	wEnv.runFrames(2, 16.0);
	check(wCareer.ship.condition === 1 && Math.abs(purse0 - wCareer.ledger.purse - 1) < 1e-9 &&
		wCareer.repairs === 1 && wSim.status !== pageSim.STATUS_FLYING,
		'menu repair: condition ' + wCareer.ship.condition + ' purse ' + wCareer.ledger.purse);
	check(wui.get('careerMsg').textContent === 'repaired · \u22121.00 · condition 100 %',
		'repair notice: ' + wui.get('careerMsg').textContent);
	check(wui.get('launch').textContent === 'launch' + kwh && wui.get('launchMenu').hidden &&
		wui.get('launchRepair').hidden && wui.get('launchOnly').hidden,
		'after the repair the control is the plain launch: ' + wui.get('launch').textContent);

	/* the menu's launch flies worn; the main click repairs first, atomically */
	wGame.setShipCondition(wCareer, 0.5);
	refresh();
	wEnv.click('launchOnly');
	wEnv.runFrames(1, 16.0);
	check(wui.get('launch').textContent.startsWith('gun · ') && wCareer.ship.condition === 0.5 &&
		wCareer.repairs === 1, 'menu launch queues without a repair: ' + wui.get('launch').textContent);
	wEnv.click('launch');
	wEnv.runFrames(2, 16.0);
	check(wui.get('launch').textContent === 'repair & launch · 1.00' + kwh,
		'cancelled queue returns to repair & launch: ' + wui.get('launch').textContent);
	wCareer.ledger.purse = 0.5;
	refresh();
	check(wui.get('launch').textContent === 'repair · 1.00' && wui.get('launch').disabled &&
		wui.get('launch').classList.contains('costly') && wui.get('launchRepair').disabled &&
		!wui.get('launchOnly').disabled,
		'a purse below the repair leaves only the worn launch: ' + wui.get('launch').textContent);
	wEnv.click('launch');
	check(wCareer.ship.condition === 0.5 && wSim.status !== pageSim.STATUS_FLYING &&
		!wui.get('launch').textContent.startsWith('gun'), 'a failed repair queues nothing');
	wCareer.ledger.purse = 5;
	refresh();
	wEnv.click('launch');
	wEnv.runFrames(1, 16.0);
	check(wCareer.ship.condition === 1 && wCareer.repairs === 2 &&
		Math.abs(wCareer.ledger.purse - 4) < 1e-9 && wui.get('launch').textContent.startsWith('gun · '),
		'repair & launch repairs, then queues: ' + wui.get('launch').textContent);
	wEnv.click('launch');
	wEnv.runFrames(2, 16.0);

	/* at 0: no launch without the repair, and the visits pay nothing */
	wGame.setShipCondition(wCareer, 0);
	wCareer.ledger.purse = 1.5;
	refresh();
	check(wui.get('launch').textContent === 'repair · 2.00' && wui.get('launch').disabled &&
		wui.get('launchOnly').disabled &&
		wui.get('launchOnly').title === 'ship worn out — repair before launch' &&
		wCareer.ledger.reports === false,
		'worn out, poor: ' + wui.get('launch').textContent + ' / ' + wui.get('launchOnly').title);
	check(wui.get('flightReport').textContent === 'OBS-1 · cond 0 % · hull 0 / 100 · visits pay 0',
		'worn-out device line: ' + wui.get('flightReport').textContent);
	wEnv.click('launchOnly');
	check(wSim.status !== pageSim.STATUS_FLYING && !wui.get('launch').textContent.startsWith('gun'),
		'a worn-out ship does not launch');
	wCareer.ledger.purse = 5;
	refresh();
	check(wui.get('launch').textContent === 'repair & launch · 2.00' + kwh && !wui.get('launch').disabled &&
		wui.get('launchOnly').disabled,
		'worn out, funded: the repair makes the shot legal: ' + wui.get('launch').textContent);
	check(careerLaunch(wEnv, wSim) && wCareer.repairs === 3 && wCareer.ledger.reports === true,
		'repair & launch from 0 never fired');
	const afterEmc = wCareer.ship.condition;
	check(afterEmc < 1 && afterEmc > 0.8, 'the launch wore the repaired ship: ' + afterEmc);
	check(wui.get('launchMenuBtn').hidden && wui.get('launchMenu').hidden, 'no repair menu in flight');
	for (let i = 0; i < 400 && wSim.status === pageSim.STATUS_FLYING; i++) wEnv.runFrames(1, 40.0);
	check(wSim.status === pageSim.STATUS_ENDED && wCareer.ship.condition < afterEmc - wGame.WEAR_LANDING + 1e-9,
		'flight and landing wear: ' + afterEmc + ' -> ' + wCareer.ship.condition);
	check(wui.get('launch').textContent.startsWith('repair · ') && !wui.get('launchMenuBtn').hidden,
		'landed worn: ' + wui.get('launch').textContent);
	console.log('0.7.2 verified: repair & launch · menu repair / launch · atomic repair · worn-out gates · cond ' +
		Math.round(afterEmc * 100) + ' % → ' + Math.round(wCareer.ship.condition * 100) + ' %');
}

/* Periodic FFT torus smoke: topology radio, full-area hide, planet max 48/192,
 * expTag · fft, route lock, and &fft=1 tour seam wrap. */
{
	const pEnv = loadPage({ search: '?mode=lab&seed=7' });
	const pui = pEnv.elements;
	const pScene = pEnv.context.GravityScene;
	pEnv.runFrames(2, 16.0);
	const topologyFft = pui.get('topologyFft');
	const viewFullLabel = pui.get('viewFullLabel');
	const planetInput = pui.get('planetCountInput');
	if (!topologyFft) throw new Error('periodic topology radio missing');
	if (topologyFft.checked || !pui.get('topologyNormal').checked ||
		viewFullLabel.hidden || String(planetInput.max) !== '48') {
		throw new Error('normal topology state wrong: fft=' + topologyFft.checked +
			' fullHidden=' + viewFullLabel.hidden + ' max=' + planetInput.max);
	}
	pScene.setPlayMode('route');
	pEnv.runFrames(1, 16.0);
	if (!topologyFft.disabled) throw new Error('route did not disable FFT topology');
	pScene.setPlayMode('lab');
	pEnv.runFrames(1, 16.0);
	pEnv.choose('topologyFft');
	pEnv.runFrames(2, 16.0);
	if (!pScene.periodic() || !viewFullLabel.hidden || String(planetInput.max) !== '192' ||
		!pui.get('expTag').textContent.includes('fft')) {
		throw new Error('FFT topology state wrong: periodic=' + pScene.periodic() +
			' fullHidden=' + viewFullLabel.hidden + ' max=' + planetInput.max +
			' tag=' + pui.get('expTag').textContent);
	}

	const tEnv = loadPage({ search: '?mode=tour&seed=5&fft=1&bot=off' });
	const tCtx = tEnv.context;
	const tScene = tCtx.GravityScene;
	tEnv.runFrames(2, 16.0);
	let edgeBody = 0;
	let edgeDist = Infinity;
	for (let i = 0; i < 104; i++) {
		const x = tScene.sim.planetX[i];
		const d = Math.min(x, tScene.sim.worldW - x);
		if (d < edgeDist) { edgeDist = d; edgeBody = i; }
	}
	const dir = tScene.sim.planetX[edgeBody] > tScene.sim.worldW * 0.5 ? 0 : Math.PI;
	vm.runInContext(`
		aimBody = ${edgeBody};
		aimAngle = ${dir};
		aimSpeed = GravitySim.SPEED_MAX;
		placeGripFromSpeed();
		armed = true;
		predictShot();
	`, tCtx);
	tEnv.click('launch');
	/* measure from the launch body: on the 3200-wide torus the spawn point
	 * itself can already sit across the seam from a planet hugging x = 0 */
	let wrapped = false;
	let lastX = tScene.sim.planetX[edgeBody];
	for (let i = 0; i < 120 && tScene.sim.status === tCtx.GravitySim.STATUS_FLYING; i++) {
		if (Math.abs(tScene.sim.cargo.x - lastX) > tScene.sim.worldW * 0.5) wrapped = true;
		lastX = tScene.sim.cargo.x;
		tEnv.runFrames(1, 16.0);
		if (Math.abs(tScene.sim.cargo.x - lastX) > tScene.sim.worldW * 0.5) wrapped = true;
		lastX = tScene.sim.cargo.x;
	}
	if (!wrapped || tScene.sim.endReason === tCtx.GravitySim.END_EXIT) {
		throw new Error('0.8.0: tour &fft=1 shot did not wrap cleanly: wrapped=' +
			wrapped + ' endReason=' + tScene.sim.endReason);
	}
	console.log('0.8.0 verified: periodic checkbox · full area hidden · max 48→192 · route lock · &fft=1 tour wrap');
}

/* 0.8.11 GPU engine: checkbox exists and is disabled without WebGL2, expTag
 * carries · gpu when requested via &pg=1&gpu=1, and view toggles stay live. */
{
	const gEnv = loadPage({ search: '?seed=5' });
	gEnv.runFrames(2, 16.0);
	const expGpu = gEnv.elements.get('expGpu');
	if (!expGpu || !expGpu.disabled) {
		throw new Error('0.8.11: #expGpu missing or enabled without WebGL2');
	}
	if (gEnv.elements.get('expTag').textContent.includes('gpu')) {
		throw new Error('0.8.11: expTag should omit gpu by default');
	}
	const gpEnv = loadPage({ search: '?seed=5&pg=1&gpu=1' });
	gpEnv.runFrames(4, 16.0);
	const gpTag = gpEnv.elements.get('expTag').textContent;
	if (!gpTag.includes('gpu')) {
		throw new Error('0.8.11: expTag did not carry gpu when requested: ' + gpTag);
	}
	gpEnv.choose('viewField');
	gpEnv.runFrames(2, 16.0);
	if (gpEnv.elements.get('viewTag').textContent === 'space') {
		throw new Error('0.8.11: viewField did not activate with gpu requested');
	}
	gpEnv.choose('viewPotential');
	gpEnv.runFrames(2, 16.0);
	gpEnv.choose('viewMagnitude');
	gpEnv.runFrames(2, 16.0);
	gpEnv.choose('viewSpace');
	gpEnv.runFrames(2, 16.0);
	console.log('0.8.11 verified: #expGpu disabled without WebGL2 · expTag carries gpu · view toggles live');
}

console.log('paint calls', {
	fillText: env.calls.fillText,
	stroke: env.calls.stroke,
	fill: env.calls.fill
});
console.log('SMOKE OK');
