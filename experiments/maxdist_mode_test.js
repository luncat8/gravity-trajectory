/*
 * Max-distance mode wiring (0.8.1): boots the page in the stub DOM on the
 * EMC rule, checks the long-world geometry, the locked start planet, the
 * farthest scoreboard, and a real launch that banks a farthest record. Also
 * previews the IMP rule's help. Run: node experiments/maxdist_mode_test.js
 */
'use strict';

const { loadPage } = require('./dom_stub.js');

const env = loadPage({ search: '?mode=maxdist-emc&seed=7' });
const ui = env.elements;
const scene = env.context.GravityScene;
const orbit = env.context.OrbitScene;
const cargo = scene.sim;
const view = orbit.view;
const sim = orbit.sim;

env.runFrames(4);

/* the long strip: 4800 × 1000, 78 planets, wrapped FFT (0.8.1 §2) */
if (cargo.worldW !== 4800 || cargo.worldH !== 1000) {
	throw new Error('world size not the max-distance strip: ' + cargo.worldW + '×' + cargo.worldH);
}
if (cargo.planetCount !== 78) {
	throw new Error('planet count not 78: ' + cargo.planetCount);
}
if (!cargo.periodic) throw new Error('max-distance rule did not default to periodic FFT');
console.log('world:', cargo.worldW + '×' + cargo.worldH, '·', cargo.planetCount, 'planets ·',
	cargo.periodic ? 'periodic' : 'open', '· trade', sim.world.planetCount);

/* the EMC radio is the selected mode; the IMP radio is not */
if (!ui.get('modeMaxdistEmc').checked) throw new Error('EMC radio not checked');
if (ui.get('modeMaxdistImp').checked) throw new Error('IMP radio checked on EMC run');

/* the trajectory-length readout is relabelled farthest */
if (ui.get('lengthLabel').textContent !== 'farthest') {
	throw new Error('farthest label missing: ' + ui.get('lengthLabel').textContent);
}

/* the shared start planet is armed as the launch pad */
const start = cargo.landedBody;
if (start < 0) throw new Error('no start planet armed');
if (!(cargo.cargo.x >= 0 && cargo.cargo.x <= cargo.worldW)) {
	throw new Error('cargo outside the strip: ' + cargo.cargo.x);
}
console.log('start planet', start, '· cargo', cargo.cargo.x.toFixed(0), cargo.cargo.y.toFixed(0));

/* the aim lock: a drag from another planet must not arm a shot */
const other = (start + 1) % sim.planetCount;
env.dragAim(other, 0.3, 170);
env.runFrames(1);
if (ui.get('aimReadout').textContent !== '—') {
	throw new Error('aim locked to the start planet but armed from P' + other + ': ' +
		ui.get('aimReadout').textContent);
}
env.dragAim(start, 0.25, 170);
env.runFrames(1);
if (ui.get('aimReadout').textContent === '—') {
	throw new Error('aim did not arm from the start planet');
}

/* launch and fly the arc to the end; the farthest is recorded */
env.fireElement(ui.get('launch'), 'click', {});
env.runFrames(2);
if (cargo.status !== 1) throw new Error('launch did not start a flight');
let guard = 0;
while (cargo.status === 1 && guard < 4000) {
	env.runFrames(4, 16.0);
	guard += 1;
}
if (cargo.status === 1) throw new Error('flight did not end within the guard');
const lenText = ui.get('lengthReadout').textContent;
if (!/px/.test(lenText)) throw new Error('farthest readout missing: ' + lenText);
const farthest = parseFloat(lenText);
if (!(farthest > 0)) throw new Error('farthest not positive: ' + lenText);
const scoreText = ui.get('gameScore').textContent;
if (!(scoreText === 'DNF' || /px/.test(scoreText))) {
	throw new Error('scoreboard score unexpected: ' + scoreText);
}
console.log('flight:', lenText, '· farthest step', cargo.farthestStep,
	'· scoreboard', scoreText, '· meta', ui.get('playerScoreMeta').textContent);

/* the IMP rule previews its own help on hover */
env.fireElement(ui.get('modeMaxdistImp'), 'pointerenter', { pointerType: 'mouse' });
if (!scene.helpOpen() || scene.helpRule() !== 'maxdist-imp') {
	throw new Error('IMP hover did not preview maxdist-imp help');
}
if (!ui.get('helpScore').textContent.includes('Farthest point')) {
	throw new Error('IMP help score text: ' + ui.get('helpScore').textContent);
}
env.fireElement(ui.get('modeMaxdistImp'), 'pointerleave', {});

/* the IMP rule: launch, then spend the single impulse mid-flight */
const imp = loadPage({ search: '?mode=maxdist-imp&seed=7' });
const iui = imp.elements;
const isc = imp.context.GravityScene;
const icaro = isc.sim;
imp.runFrames(4);
if (icaro.worldW !== 4800 || icaro.planetCount !== 78 || !icaro.periodic) {
	throw new Error('IMP world not the long strip: ' + icaro.worldW + '×' + icaro.worldH);
}
const istart = icaro.landedBody;
if (istart < 0) throw new Error('IMP start planet not armed');
imp.dragAim(istart, 0.25, 170);
imp.runFrames(1);
imp.fireElement(iui.get('launch'), 'click', {});
imp.runFrames(2);
if (icaro.status !== 1) throw new Error('IMP launch did not start a flight');
/* the impulse aims while the flight clock runs: drag from the ship, Enter fires */
imp.runFrames(2);
const vBefore = { x: icaro.cargo.vx, y: icaro.cargo.vy };
imp.dragBurn(0.0, 40);
imp.runFrames(2);
if (!imp.context.GravityScene.burnState().armed) throw new Error('IMP burn did not arm');
imp.fireWindow('keydown', { code: 'Enter', key: 'Enter', target: { tagName: 'BODY' }, preventDefault() {} });
const vAfter = { x: icaro.cargo.vx, y: icaro.cargo.vy };
if (Math.abs(vAfter.x - vBefore.x) < 1 && Math.abs(vAfter.y - vBefore.y) < 1) {
	throw new Error('IMP impulse did not change the flight velocity');
}
imp.runFrames(2);
let iguard = 0;
while (icaro.status === 1 && iguard < 4000) {
	imp.runFrames(4, 16.0);
	iguard += 1;
}
if (icaro.status === 1) throw new Error('IMP flight did not end within the guard');
const ilen = iui.get('lengthReadout').textContent;
if (!/px/.test(ilen)) throw new Error('IMP farthest readout missing: ' + ilen);
console.log('IMP: Δv', (vAfter.x - vBefore.x).toFixed(1), 'px/s · farthest', ilen,
	'· scoreboard', iui.get('gameScore').textContent);

/* a bot rival in the same trial reads its farthest off its own sim, so the
 * rival score row is not stuck at zero when the bot finishes through its own
 * step rather than the manual flight-end hook. The player flies as a bot too,
 * so the shared clock advances and the rival launches alongside */
const race = loadPage({ search: '?mode=maxdist-emc&seed=7&bot=normal&you=bot' });
const rui = race.elements;
race.runFrames(4);
let rivalScore = '';
let rguard = 0;
while (rguard < 8000) {
	race.runFrames(4, 16.0);
	rguard += 1;
	rivalScore = rui.get('rivalScore1').textContent;
	if (/[1-9]\d* px|DNF/.test(rivalScore)) break;
}
if (!/[1-9]\d* px|DNF/.test(rivalScore)) {
	throw new Error('rival score never populated: ' + rivalScore);
}
const raceScene = race.context.GravityScene;
const rival = raceScene.bot.rivals[0];
const rivalLink = raceScene.bot.rivalLink(7, 1, 0, 1, 1, 1, false);
const rivalBack = race.context.GravityGame.decodeLink(rivalLink);
if (!rivalBack || rivalBack.length !== Math.round(rival.sim.dnf ? 0 : rival.sim.farthest)) {
	throw new Error('rival link did not preserve max-distance score: ' + rivalLink);
}

console.log('rival: score', rivalScore);

/* Shared starts must preserve topology through the actual hash-loading path,
 * independent of the mode row's default and the query's selected topology. */
for (const rule of ['maxdist-emc', 'maxdist-imp']) {
	for (const fft of ['0', '1', null]) {
		const hash = '#game=1&seed=7&rate=1&rule=' + rule +
			(fft === null ? '' : '&fft=' + fft);
		const linked = loadPage({ search: '?mode=lab&fft=0', hash });
		const linkedSim = linked.context.GravityScene.sim;
		if (linkedSim.periodic !== (fft !== '0')) {
			throw new Error('shared trial lost topology: ' + hash);
		}
		if (linkedSim.worldW !== 4800 || linkedSim.planetCount !== 78) {
			throw new Error('shared trial lost long-world geometry: ' + hash);
		}
	}
}

console.log('MAXDIST MODE OK · long strip, locked start, farthest launch, impulse & shared topology');
