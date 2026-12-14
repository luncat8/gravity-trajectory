/* node experiments/endless_explorer_test.js [--balance]
 * Fly the page's actual planner, burn law, 120 Hz ship and sliding world.
 * Skip the unrelated company/economy ticks during the endurance sweep. */
'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadPage } = require('./dom_stub.js');
const page = loadPage({ search: '?mode=lab&seed=42' });
const run = code => vm.runInContext(code, page.context);

assert.ok(run(`applyPreset('endless-explorer')`));
assert.equal(run('activePresetId()'), 'endless-explorer');
assert.equal(run('cargoSim.ship.engine.id'), 'IMP-e3');
assert.equal(run('cargoSim.ship.tank.id'), 'FT-e3');
assert.equal(run('cargoSim.ship.repairDrone.id'), 'RD-3');
assert.equal(run('practiceSpeedWear'), true);
assert.equal(run('playerBotEl.checked && slotIsBot(0) && bot.count === 0'), true);
const url = new URL(run('buildShareUrl(false, false)'));
const linked = loadPage({ search: url.search });
assert.equal(linked.context.GravityScene.activePreset(), 'endless-explorer');
const defaults = loadPage({ search: '?mode=freefly&endless=1&seed=7' });
assert.equal(defaults.context.GravityScene.activePreset(), 'endless-explorer');
assert.equal(vm.runInContext('practiceSpeedWear', defaults.context), true);
defaults.toggle('ffSpeedWear');
const noWearUrl = new URL('https://example.test/' + vm.runInContext('location.search', defaults.context));
assert.equal(noWearUrl.searchParams.get('fwear'), '0');
const noWear = loadPage({ search: noWearUrl.search });
assert.equal(vm.runInContext('practiceSpeedWear', noWear.context), false);
defaults.toggle('ffSpeedWear');
defaults.toggle('ffEndless');
assert.equal(defaults.context.GravityScene.game.player, 'user');
defaults.toggle('ffEndless');
assert.equal(defaults.context.GravityScene.activePreset(), 'endless-explorer');
page.toggle('playerBot');
assert.equal(run('slotIsBot(0)'), false);
assert.equal(new URL(run('buildShareUrl(false, false)')).searchParams.get('you'), 'user');
run('for (let i = 0; i < 400; i++) advanceCareerOneStep()');
assert.equal(run('game.career.burns'), 0);
page.toggle('playerBot');
run('for (let i = 0; i < 2400; i++) advanceCareerOneStep()');
assert.ok(run('game.career.burns > 0 && cargoSim.liveSteps === 2800'));
const record = run('endlessRunRecord()');
assert.ok(record && record.knobs.bot);
const radii = run('new Map(endlessPlanetIds.map((id, i) => [id, cargoSim.atmosR[i]]))');
run('cargoSim.cargo.x += EndlessWorld.CHUNK_SIZE; slideEndlessWorldIfMoved()');
let overlap = 0;
for (const [id, radius] of run('endlessPlanetIds.map((id, i) => [id, cargoSim.atmosR[i]])')) {
	if (!radii.has(id)) continue;
	assert.equal(radius, radii.get(id));
	if (radius > 0) overlap++;
}
assert.ok(overlap > 0);
page.setValue('ffGasWorlds', 0);
assert.equal(run('cargoSim.atmosR'), null);
run(`applyPreset('career-freefly')`);
assert.equal(run('cargoSim.ship.engine.id'), 'IMP-2');
assert.equal(run('slotIsBot(0)'), false);
assert.ok(run(`startEndlessRunRecord(${JSON.stringify(record)})`));
assert.equal(run('cargoSim.ship.engine.id'), 'IMP-e3');
assert.equal(run('slotIsBot(0)'), true);
assert.equal(run('cargoSim.atmosDrag'), record.knobs.fdrag);
assert.equal(run('cargoSim.gravityScale'), record.knobs.gs);

const balance = process.argv.includes('--balance');
const seeds = balance ? [1, 2, 3, 4, 5, 6, 7, 8, 42, 193847] : [7];
const seconds = balance ? 900 : 180;
const finished = [0, 0, 0, 0];
for (const seed of seeds) {
	let start;
	for (const tier of [3, 2]) {
		const result = run(`(() => {
			const preset = PRESETS.find(p => p.id === '${tier === 3 ? 'endless-explorer' : 'endless-hard'}');
			applyGameplaySettings(preset.values, { seed: ${seed} });
			const sim = cargoSim, ship = sim.ship, career = game.career;
			const x = sim.cargo.x, initial = JSON.stringify(sim.cargo);
			let gas = 0;
			while (sim.liveSteps < ${seconds} / DT && sim.status === STATUS_FLYING) {
				careerBotBurn();
				const speed = Math.hypot(sim.cargo.vx, sim.cargo.vy);
				GravityGame.careerAdvanceShip(career, 1, true, speed);
				const before = ship.fuelKg;
				sim.stepOne();
				gas += ship.fuelKg - before;
				slideEndlessWorldIfMoved();
			}
			return { initial, engine: ship.engine.id, tank: ship.tank.id,
				drone: ship.repairDrone && ship.repairDrone.id,
				east: sim.cargo.x - x, gas, condition: ship.condition,
				seconds: sim.liveSteps * DT, flying: sim.status === STATUS_FLYING };
		})()`);
		if (tier === 3) start = result.initial;
		assert.equal(result.initial, start);
		assert.equal(result.engine, 'IMP-e' + tier, 'the tier the preset asked for');
		if (result.flying && result.east > 10 * seconds && result.gas > 0) finished[tier]++;
		console.log(`seed ${seed} ${result.engine}: ${result.seconds.toFixed(1)} s, ` +
			`${Math.round(result.east)} east, ${Math.round(result.gas)} kg collected`);
	}
}
console.log(`Endurance: IMP-e3 ${finished[3]}/${seeds.length}, IMP-e2 ${finished[2]}/${seeds.length} (need e3 >= 80%, 0 < e2 < e3)`);
assert.ok(finished[3] >= seeds.length * 0.8);
if (balance) assert.ok(finished[2] > 0 && finished[2] < finished[3]);
