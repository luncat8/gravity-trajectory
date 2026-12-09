/*
 * Play a pasted compact career replay (`GRAVITY_ACTIONS:`) headlessly and
 * print what an investigation needs: the verdict (a FORMAT 5 recording
 * checks every company and names the first divergence), each company's
 * state, and the page's own bot log for chosen rows. For "why does this bot
 * play badly on this seed": replay to the reported step, read the decisions,
 * then change one constant and run it again.
 *
 * Run: node experiments/replay_inspect.js <file> [--at=STEP] [--rows=all|0,2] [--log]
 *   <file>     a text file holding the copied replay
 *   --at=STEP  stop at STEP instead of the recording's end (no verdict yet)
 *   --rows=…   companies whose bot log `--log` prints (default: all)
 *   --log      print the bot log (actions, observed events, current state)
 * Exits 1 when the replay does not open or its history differs.
 */
'use strict';

const fs = require('fs');
const vm = require('vm');
const { loadPage } = require('./dom_stub.js');

const args = process.argv.slice(2);
const file = args.find(arg => !arg.startsWith('--'));
const option = name => {
	const hit = args.find(arg => arg.startsWith('--' + name + '='));
	return hit ? hit.slice(name.length + 3) : undefined;
};
if (!file) {
	console.error('usage: node experiments/replay_inspect.js <file> [--at=STEP] [--rows=all|0,2] [--log]');
	process.exit(2);
}
const text = fs.readFileSync(file, 'utf8').split('\n').find(line => line.trim().startsWith('GRAVITY_ACTIONS:'));
if (!text) {
	console.error(file + ' holds no GRAVITY_ACTIONS: line');
	process.exit(2);
}

const page = loadPage({ search: '?mode=lab&seed=7' });
const get = code => vm.runInContext(code, page.context);
const data = page.context.CareerActions.decode(text);
page.elements.get('replayInput').value = text.trim();
page.click('replayLoad');
const note = page.elements.get('replayLoadNote').textContent;
if (note !== 'replay opened') {
	console.error('replay did not open: ' + note);
	process.exit(1);
}
const end = Math.min(data.steps, option('at') === undefined ? data.steps : Number(option('at')));
const advance = get(`limit => {
	playAcc = 0;
	stepGame(performance.now(), (limit + 0.25) * DT / playScale());
	return game.clockSteps;
}`);
for (let step = get('game.clockSteps'), stalls = 0; get('careerActionReplay.active') && step < end;) {
	const after = advance(Math.min(240, end - step));
	stalls = after === step ? stalls + 1 : 0;
	if (stalls > 2000) throw new Error('clock stalled at step ' + step);
	step = after;
}
/* a recording that ends at step 0 finishes on its first frame */
if (end === data.steps && get('careerActionReplay.active')) advance(0);

const players = data.players.length;
console.log('seed ' + data.seed + ' · ' + (data.rule || 'career') + ' · FORMAT ' + data.v + ' · ' +
	data.players.join('/') + ' · ' + data.actions.length + ' inputs · ' + data.events.length +
	' observed events · recording ends at step ' + data.steps + (data.at !== undefined ? ' (auction tick ' + data.at + ')' : ''));
const finished = !get('careerActionReplay.active');
const verdict = finished ? page.elements.get('careerMsg').textContent
	: 'stopped at step ' + get('game.clockSteps') + ' of ' + data.steps + ' · no verdict yet';
console.log('verdict · ' + verdict);
for (let slot = 0; slot < players; slot++) {
	console.log(get(`(() => {
		const c = slotCareer(${slot});
		const contract = c.contract >= 0 ? ' · contract ' + c.contract : '';
		return slotName(${slot}) + ' · ' + slotTypes[${slot}] + ' ' + c.character + ' · HQ P' + c.hq +
			' · ' + (c.flying ? 'flying' : c.evacuating ? 'evacuating' : c.at >= 0 ? 'at P' + c.at : 'lost in space') +
			' · purse ' + c.ledger.purse.toFixed(2) + ' · pads ' + c.padCount + ' · flights ' + c.flights +
			' · ship ' + Math.round(c.ship.condition * 100) + ' %' + contract +
			(c.stranded ? ' · stranded' : '') + (c.ended ? ' · ended ' + c.ended : '');
	})()`));
}
if (args.includes('--log')) {
	const rows = option('rows');
	const slots = !rows || rows === 'all' ? [...Array(players).keys()] : rows.split(',').map(Number);
	const actors = slots.map(slot => slot === 0 ? 'GravityBot.PLAYER_INDEX' : String(slot - 1));
	console.log('\n' + get('careerLogText([' + actors.join(',') + '])'));
}
if (!finished) process.exit(0);
process.exit(/history matches/.test(verdict) ? 0 : 1);
