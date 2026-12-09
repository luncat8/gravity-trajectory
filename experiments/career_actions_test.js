/* Sparse careers re-fly the opening and inputs, and verify every company's history. */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadPage, mapSearch } = require('./dom_stub.js');

function get(env, expression) {
	return vm.runInContext(expression, env.context);
}

function capture(env) {
	env.click('gameCopy');
	const text = env.clipboardText;
	assert(text.startsWith('GRAVITY_ACTIONS:'), 'primary copy is the sparse recording');
	assert(!/"state"|"careers"|"pads"|"market"|"frames"/.test(text), 'no world snapshots');
	assert.strictEqual(env.elements.get('gameLink').hidden, true, 'successful copy does not show text');
	return { text, data: env.context.CareerActions.decode(text) };
}

function open(text, expectedNote = 'replay opened') {
	const env = loadPage({ search: '?mode=lab&seed=7' });
	env.elements.get('replayInput').value = text;
	env.click('replayLoad');
	assert.strictEqual(env.elements.get('replayLoadNote').textContent, expectedNote);
	return env;
}

function until(env, condition, ms = 16, limit = 1500) {
	for (let i = 0; i < limit && !get(env, condition); i++) env.runFrames(1, ms);
	assert(get(env, condition), condition);
}

function verify(text, live, slot, ms = 35) {
	const env = open(text);
	assert.strictEqual(get(env, 'game.clockSteps'), 0);
	assert.strictEqual(get(env, 'activeSlotIndex()'), slot < get(env, 'slotCount()') ? slot : 0);
	assert.strictEqual(env.elements.get('careerReplayHint').hidden, false);
	until(env, '!careerActionReplay.active', ms);
	assert.strictEqual(get(env, 'activeSlotIndex()'), slot);
	assert.strictEqual(get(env, 'careerActionReplay.skipped'), 0, env.elements.get('careerMsg').textContent);
	assert.match(env.elements.get('careerMsg').textContent, /history matches/);
	assert.strictEqual(get(env, 'game.clockSteps'), get(live, 'game.clockSteps'));
	assert.strictEqual(get(env, 'careerPaused'), true);
	assert.strictEqual(get(env, 'tradeSim.t'), get(live, 'tradeSim.t'), 'same sky, independent of playback cadence');
	for (const field of ['run.shots', 'careers', 'market', 'mask', 'field']) {
		const expression = 'JSON.stringify(careerRecordingSnapshot().state.' + field + ')';
		assert.strictEqual(get(env, expression), get(live, expression), field + ' must match');
	}
	assert.strictEqual(get(env, 'JSON.stringify(cargoSim.cargo)'), get(live, 'JSON.stringify(cargoSim.cargo)'));
	return env;
}

function queue(env, angle, speed) {
	get(env, `aimBody = playerCareer().at; aimAngle = ${angle}; aimSpeed = ${speed}; armed = true; launchShot()`);
}

/* The click and the actual fire are different events, with no trajectory dump. */
const live = loadPage({ search: mapSearch(42) });
queue(live, 1.1, 50);
until(live, 'cargoSim.status === STATUS_FLYING');
const first = capture(live);
/* FORMAT 5 adds the rivals' rows; YOU's own recording keeps its old budget */
const youOnly = live.context.CareerActions.encode({ ...first.data, events: first.data.events.filter(e => e[1] === 0) });
assert(youOnly.length < 1200, 'a quick recording stays pasteable: ' + youOnly.length);
assert(first.text.length < 2000, 'and with every company observed: ' + first.text.length);
assert.strictEqual(first.data.seed, 42);
assert.strictEqual(first.data.actions[0].type, 'launch');
const actualFire = first.data.actions.find(a => a.type === 'fireQueued');
assert(actualFire, 'actual firing is recorded');
assert.strictEqual(first.data.events.find(e => e[1] === 0)[2], 'fire', "YOU's first observation is the fire");
assert(actualFire.step > first.data.actions[0].step, 'barrel delayed the real launch');
verify(first.text, live, 0);

/* A real stranded landing and evacuation keep their exact result at another pace. */
until(live, 'game.career.flights === 1 && cargoSim.status !== STATUS_FLYING');
assert(get(live, 'game.career.stranded'));
assert(get(live, "playIndex = PLAY_SPEEDS.indexOf(1); careerAct({act:'evac'})"));
/* the trip interpolates between evacFull and evacFree by the fare the purse
 * covers; the re-seated seed-42 record strands the ship with a smaller share
 * of the fare, so the window must span the whole free-evac length */
until(live, '!game.career.evacuating', 27, 8000);
assert.strictEqual(get(live, 'game.career.at'), get(live, 'game.career.hq'));
const evacuated = capture(live);
/* The trip's length follows the fare paid (full fare = evacFullSeconds, none =
 * evacFreeSeconds); the replay below pins the exact recorded steps. */
const evacFull = get(live, 'GravitySim.stepsForGameSeconds(GravityGame.CAREER.evacFullSeconds)');
const evacFree = get(live, 'GravitySim.stepsForGameSeconds(GravityGame.CAREER.evacFreeSeconds)');
assert(evacuated.data.actions.some(a => a.act === 'evac' && Number.isInteger(a.steps) &&
	a.steps >= evacFull && a.steps <= evacFree),
	'evacuation steps follow the fare: ' + JSON.stringify(evacuated.data.actions.filter(a => a.act === 'evac')));
verify(evacuated.text, live, 0, 43);

/* The human's purchases, saved aim and first flight remain after the handover.
 * Copied decisions are observations from the real run, not new predictions. */
const handover = loadPage({ search: mapSearch(42) });
get(handover, `careerAct({act:'build',kind:'battery',tier:1});
	careerAct({act:'build',kind:'battery',tier:4}); // refused
	careerAct({act:'build',kind:'panel',tier:1});
	careerAct({act:'careerTab',tab:'shots'});`);
const home = get(handover, 'game.career.hq');
handover.dragAim(home, 0.3, 60);
handover.runFrames(3, 16);
queue(handover, 0.3, 50);
until(handover, 'game.career.flights === 1 && cargoSim.status !== STATUS_FLYING');
get(handover, "careerAct({act:'repair'}); setSlotType(1, PLAYER_USER); setSlotType(2, PLAYER_USER); setSlotType(0, PLAYER_BOT)");
const handoverStep = get(handover, 'game.clockSteps');
assert(handoverStep > 0);
get(handover, 'pauseOnLanding = false; setCareerPaused(false, 1); setCareerPaused(false, 2); playIndex = PLAY_MAX_INDEX');
until(handover, `careerHistory.some(x => x[1] === 0 && x[2] === 'fire' && x[0] > ${handoverStep})`, 28);
const record = capture(handover);
assert.strictEqual(record.data.players[0], 'user', 'original controller, not current');
assert.deepStrictEqual(Array.from(record.data.actions.filter(a => a.act === 'build'), a => a.kind), ['battery', 'panel']);
assert(record.data.events.some(e => e[1] === 0 && e[2] === 'land' && e[0] === handoverStep));
assert(record.data.events.some(e => e[2] === 'plan' && /score.*fee/.test(e[3])));
assert(record.data.events.some(e => e[2] === 'queue' && e[3].includes('barrel in')));
assert.deepStrictEqual([...new Set(record.data.events.map(e => e[1]))].sort(), [0, 1, 2],
	'every company is observed, not only the selected row');
handover.click('botLog');
const log = handover.clipboardText;
assert.match(log, /checked players: YOU/);
assert.match(log, /\[0 .*\] YOU start · HQ P\d+ · human/);
assert.match(log, /YOU build · kind=battery/);
assert.match(log, /YOU launch.*\n.*YOU fire/);
assert.match(log, /YOU land .*[\s\S]*YOU controller · player=bot[\s\S]*YOU plan/);
assert.doesNotMatch(log, /\] R[12] /);
assert.strictEqual(handover.elements.get('gameLink').hidden, true);
verify(record.text, handover, 0, 87);

/* A different player can fly by hand without disappearing from the replay
 * when another row is selected. This also checks moving gravity at a different FPS. */
/* Seed 7 no longer has a fair saved opening under the margin law. */
const crews = loadPage({ search: '?rule=career&seed=7&rate=1' });
get(crews, 'setSource(MODE_PORTS); setSlotType(1, PLAYER_USER); selectSlot(1); setCareerPaused(false, 0)');
queue(crews, 0.4, 58);
until(crews, 'bot.rivals[0].shots.length > 0');
crews.runFrames(60, 16);
get(crews, 'selectSlot(0)');
const shared = capture(crews);
assert(shared.data.actions.some(a => a.slot === 1 && a.type === 'launch'));
assert(shared.data.events.some(e => e[1] === 1 && e[2] === 'fire'),
	'the hand-flown rival is observed while row 0 is selected');
verify(shared.text, crews, 0, 62);
get(crews, 'selectSlot(1)');
const rival = capture(crews);
assert(rival.data.events.some(e => e[1] === 1 && e[2] === 'fire'));
verify(rival.text, crews, 1, 27);

/* A mid-flight burn must be applied at the same world and flight step. */
const impulse = loadPage({ search: mapSearch(42) + '&cheat=communism' });
get(impulse, `careerAct({act:'part',kind:'engine',tier:1});
	careerAct({act:'part',kind:'tank',tier:2}); careerAct({act:'buyFuel'})`);
assert(get(impulse, 'flightRefuel()'));
queue(impulse, 1.1, 50);
until(impulse, 'cargoSim.status === STATUS_FLYING');
impulse.runFrames(6, 16);
assert(get(impulse, 'burnArmed = true; burnAngle = 1.2; burnDv = cargoSim.burnLimit() * 0.3; executeBurn()'));
impulse.runFrames(17, 16);
const burned = capture(impulse);
assert(burned.data.actions.some(a => a.type === 'refuel'));
const burn = burned.data.events.find(e => e[2] === 'burn');
assert(burn && burn[3].includes('manual') && burn[4] > 0);
verify(burned.text, impulse, 0, 72);

/* An aligned queue may wait behind another player's hold. When the hold is
 * released at that exact step, refits before and after the fire keep their order. */
const held = loadPage({ search: mapSearch(42) });
get(held, `setSlotType(1, PLAYER_USER);
	aimBody = playerCareer().at; aimAngle = GravityGame.turretAngle(game.galaxy, aimBody, 0);
	aimSpeed = 50; armed = true; launchShot();
	careerAct({act:'sciAccept'});`);
assert.strictEqual(get(held, 'careerPaused'), true);
assert.strictEqual(get(held, 'slotTurrets[0].fireAt'), 0);
get(held, 'setCareerPaused(false, 1); stepGame(performance.now(), 0)');
assert.strictEqual(get(held, 'game.shots.length'), 1);
assert.strictEqual(get(held, 'game.clockSteps'), 0);
verify(capture(held).text, held, 0);

/* An eased wait advances the same world when the real frame durations change. */
const waiting = loadPage({ search: mapSearch(42) });
get(waiting, "careerAct({act:'wait'})");
until(waiting, '!careerWaitBusy()', 16);
get(waiting, "careerAct({act:'build',kind:'battery',tier:1}); selectSlot(1)");
const waitCopy = capture(waiting);
assert(waitCopy.data.events.some(e => e[2] === 'fire'), 'rivals can launch during the wait');
verify(waitCopy.text, waiting, 1, 68);

/* Shared edits include a non-default skill, settings, the actual changed
 * mask and the new company's chosen home, not a planner to run again. */
const expanded = loadPage({ search: mapSearch(42), randomSeed: 1 });
get(expanded, 'setCareerPaused(false)');
expanded.runFrames(36, 16);
expanded.choose('botHard');
expanded.setValue('expGravity', 1.01);
expanded.toggle('expHarvest');
const planetInput = expanded.elements.get('planetCountInput');
planetInput.value = '12';
expanded.fireElement(planetInput, 'change');
assert(get(expanded, 'setPlayerCount(1)'));
get(expanded, 'selectSlot(3)');
expanded.runFrames(110, 16);
const expansion = capture(expanded);
assert(expansion.data.actions.some(a => a.type === 'universe' && a.step > 0));
assert.strictEqual(expansion.data.actions.find(a => a.type === 'playerCount').planet, get(expanded, 'slotCareer(3).hq'));
assert(expansion.data.events.some(e => e[2] === 'start'));
verify(expansion.text, expanded, 3);

/* Report divergence instead of calling a mismatched history verified, and
 * name the company: a rival's history is checked while YOU is selected. */
for (const row of [0, 1]) {
	const wrong = JSON.parse(JSON.stringify(record.data));
	const changed = wrong.events.find(e => e[1] === row && e[2] === 'fire');
	changed[6] += 1;
	const diverged = open(handover.context.CareerActions.encode(wrong));
	until(diverged, '!careerActionReplay.active', 80);
	assert.match(diverged.elements.get('careerMsg').textContent,
		new RegExp(['YOU', 'R1'][row] + ' history differs at step ' + changed[0] + ' · expected fire'));
}
for (const row of [get(handover, 'MAX_PLAYERS'), -2]) {
	const outside = JSON.parse(JSON.stringify(record.data));
	outside.events[0][1] = row;
	assert.strictEqual(get(open(handover.context.CareerActions.encode(outside), 'not a valid replay'), 'game.on'), false);
}
/* FORMAT 4 observed the selected row only: it still opens and verifies that
 * row, and an event of another row is a tampered recording */
const legacy = JSON.parse(JSON.stringify(record.data));
legacy.v = 4;
legacy.events = legacy.events.filter(e => e[1] === legacy.watch);
const legacyRun = open(handover.context.CareerActions.encode(legacy));
until(legacyRun, '!careerActionReplay.active', 80);
assert.match(legacyRun.elements.get('careerMsg').textContent, /YOU history matches/);
legacy.events[0][1] = 1;
assert.strictEqual(get(open(handover.context.CareerActions.encode(legacy), 'not a valid replay'), 'game.on'), false);

/* Cancelling a barrel queue is a shared mutation even when zero time passed. */
const cancelled = loadPage({ search: mapSearch(42) });
queue(cancelled, 1.1, 50);
get(cancelled, 'cancelTurret()');
const cancelCopy = capture(cancelled);
assert.strictEqual(cancelCopy.data.actions.map(x => x.type).join(','), 'launch,cancelLaunch');
assert(cancelCopy.data.events.length === 0);
const cancelReplay = verify(cancelCopy.text, cancelled, 0);
assert.strictEqual(get(cancelReplay, 'slotTurrets[0].pending'), false);
assert.strictEqual(get(cancelReplay, 'game.clockSteps'), 0);

/* A player-seat bot uses the page's barrel. Cancelling it from a different
 * selected slot must release the original company's destination. */
const auto = loadPage({ search: mapSearch(93293) + '&rate=0.5&you=bot' });
until(auto, 'slotTurrets[0].pending');
const target = get(auto, 'game.career.plannedLanding');
assert.ok(target >= 0 && get(auto, 'bot.careerContested(slotCareer(1), game.career.plannedLanding)'));
get(auto, 'selectSlot(1); cancelTurret(slotTurrets[0])');
assert.strictEqual(get(auto, 'game.career.plannedLanding'), -1);

/* A colonization kit rides a real shot onto an empty world: the purchase,
 * the launch and the founding are recorded acts, and the replay re-applies
 * all three (0.7.44 §1). Communism makes the kit affordable for a fresh purse. */
const colony = loadPage({ search: mapSearch(1) + '&cheat=communism' });
assert(colony.context.careerAct({ act: 'part', kind: 'hold', tier: 2 }), 'fit HOLD-24 for the kit');
assert(colony.context.careerAct({ act: 'buyColonyKit' }), 'the kit is free under communism');
assert.strictEqual(get(colony, 'playerCareer().ship.colonyKit'), true);
/* seek a shot from the HQ onto an empty world inside the loaded pad cap */
const seek = get(colony, `(() => {
	const career = playerCareer();
	const sim = activeSim();
	const empties = [];
	for (let p = 0; p < career.market.empty.length; p++) if (career.market.empty[p] === 1) empties.push(p);
	const cap = GravityGame.padLift(career, career.hq);
	const capSteps = GravityGame.CAP_SECONDS / GravitySim.DT;
	for (let f = 10; f >= 1; f--) {
		const speed = cap * (f / 10);
		if (speed < GravitySim.SPEED_MIN) continue;
		for (let a = 0; a < 96; a++) {
			const angle = (a + 0.5) / 96 * Math.PI * 2;
			sim.predict(career.hq, angle, speed);
			if (sim.predReason !== GravitySim.END_IMPACT || sim.predSteps > capSteps) continue;
			if (empties.indexOf(sim.predBody) >= 0) return { angle, speed, body: sim.predBody };
		}
	}
	return null;
})()`);
assert.ok(seek, 'an empty world sits within the loaded launch cap');
assert.strictEqual(get(colony, `GravityGame.emptyWorld(playerCareer(), ${seek.body})`), true,
	'the target is uninhabited');
get(colony, `aimBody = playerCareer().hq; aimAngle = ${seek.angle}; aimSpeed = ${seek.speed}; armed = true; launchShot()`);
until(colony, 'cargoSim.status === STATUS_FLYING');
until(colony, 'game.career.flights === 1 && cargoSim.status !== STATUS_FLYING', 16, 4000);
assert.strictEqual(get(colony, 'playerCareer().at'), seek.body, 'the shot lands on the empty world');
assert.strictEqual(get(colony, 'playerCareer().stranded'), true,
	'landing without a rail strands the ship');
assert.strictEqual(get(colony, 'GravityGame.foundRefusal(playerCareer())'), '', 'the kit opens the founding');
assert.strictEqual(get(colony, 'careerOverText()'), 'stranded · found the colony',
	'the stranded landing offers the founding');
assert(colony.context.careerAct({ act: 'foundColony' }), 'the landing founds the colony');
assert.strictEqual(get(colony, 'playerCareer().ship.colonyKit'), false, 'founding consumes the kit');
assert.strictEqual(get(colony, `GravityGame.emptyWorld(playerCareer(), ${seek.body})`), false,
	'the world is settled now');
assert.strictEqual(get(colony, 'careerOverText()'), '',
	'the commercial rail on the founded colony lifts the ship');
verify(capture(colony).text, colony, 0);

/* Rival characters (0.8.2): the compact replay owns the cast — the payload
 * carries the override and the opening assigned cast, and replaying it pins
 * the same personas regardless of any URL override on the importing page. */
{
	const castLive = loadPage({ search: '?seed=12&mode=career&chars=builder,emissary' });
	const cast = capture(castLive);
	assert.strictEqual(cast.data.v, 5, 'FORMAT 5 carries the cast');
	assert.strictEqual(cast.data.chars, 'builder,emissary', 'the override rides along');
	assert.deepStrictEqual(Array.from(cast.data.cast), ['uniform', 'builder', 'emissary'],
		'the opening assigned cast rides along');
	const replay = open(cast.text);
	assert.strictEqual(get(replay, 'bot.rivals[0].career.character'), 'builder',
		'the replay re-pins the saved cast');
	assert.strictEqual(get(replay, 'bot.rivals[1].career.character'), 'emissary');
	until(replay, '!careerActionReplay.active', 35);
	assert.match(replay.elements.get('careerMsg').textContent, /history matches/);
}

console.log('CAREER ACTIONS OK · ' + first.text.length + ' chars for a first launch, ' + record.text.length +
	' chars for the handover · exact steps, every company history, shared inputs, waits and a founding');
