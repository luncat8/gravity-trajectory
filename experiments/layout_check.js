/*
 * Real-browser HUD layout check: the DOM smoke suite cannot measure CSS, so
 * this drives headless Chromium over index.html and asserts the action rows
 * stay reachable and the launch label never reflows its neighbours.
 *
 * Needs a Chromium/Chrome binary: CHROME_PATH=/path/to/chrome node experiments/layout_check.js
 * Optional: PUPPETEER_DIR=/path/to/module (when puppeteer-core is not resolvable).
 */
'use strict';

const path = require('path');

const CHROME_PATH = process.env.CHROME_PATH || '';
const PUPPETEER_DIR = process.env.PUPPETEER_DIR || '';

if (!CHROME_PATH) {
	console.log('LAYOUT CHECK SKIPPED — set CHROME_PATH to a Chromium binary');
	process.exit(0);
}

function loadPuppeteer() {
	try {
		return require('puppeteer-core');
	} catch (error) {
		if (!PUPPETEER_DIR) throw error;
		return require(path.join(PUPPETEER_DIR, 'puppeteer-core'));
	}
}

const puppeteer = loadPuppeteer();
const PAGE_URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const SIZES = [[1440, 900], [1280, 800], [1280, 600], [1024, 700], [900, 640], [800, 560], [520, 760], [390, 700], [320, 568]];
const failures = [];

function check(ok, message) {
	if (ok) return;
	failures.push(message);
}

/* Side rails may extend beside the footer, never through it. */
async function measure(page) {
	return page.evaluate(() => {
		const rect = id => document.getElementById(id).getBoundingClientRect();
		const hud = document.getElementById('cargoHud');
		const body = document.getElementById('cargoBody');
		const foot = rect('flightHud');
		const gameBar = rect('gameControls');
		const launch = rect('launch');
		const best = rect('routeBest');
		const clear = rect('clear');
		const sound = rect('soundToggle');
		const role = rect('goalRole');
		const hudRect = hud.getBoundingClientRect();
		const soundHit = document.elementFromPoint(sound.left + sound.width * 0.5, sound.top + sound.height * 0.5);
		const bestHit = best.width > 0 && best.height > 0
			? document.elementFromPoint(best.left + best.width * 0.5, best.top + best.height * 0.5)
			: null;
		return {
			footBottom: foot.bottom, footTop: foot.top,
			gameBarTop: gameBar.top, viewport: innerHeight,
			rightLimit: gameBar.right > foot.left ? gameBar.top : innerHeight,
			leftLimit: gameBar.left < rect('leftHud').right ? gameBar.top : innerHeight,
			cargoOverflow: body.scrollWidth - body.clientWidth,
			launch: [launch.top, launch.height],
			best: [best.top, best.width, document.getElementById('routeBest').hidden,
				best.bottom, best.height, bestHit ? bestHit.id : ''],
			sound: [sound.left, sound.right, sound.top, sound.bottom, role.right,
				soundHit ? soundHit.id : '', hudRect.left, hudRect.right, role.top, role.bottom],
			clearTop: clear.top,
			scrollable: body.scrollHeight > body.clientHeight + 1,
			hudBottom: hudRect.bottom
		};
	});
}

async function setRoute(page) {
	await page.evaluate(() => {
		const set = id => {
			const el = document.getElementById(id);
			el.checked = true;
			el.dispatchEvent(new Event('change', { bubbles: true }));
		};
		set('modeRoute');
	});
}

/* a free planet whose disc sits well inside the viewport at this window size */
async function pickPlanet(page) {
	return page.evaluate(() => {
		const sim = OrbitScene.sim;
		const view = OrbitScene.view;
		/* keep the disc clear of the three HUD panels, not just the window edges */
		const left = 260;
		const right = innerWidth - 340;
		const top = 250;
		const bottom = innerHeight - 100;
		for (let planet = 0; planet < sim.planetX.length; planet++) {
			const x = sim.planetX[planet] * view.scale + view.offX;
			const y = sim.planetY[planet] * view.scale + view.offY;
			if (x < left || y < top || x > right || y > bottom) continue;
			if (GravityScene.routeOccupiedBy(planet) >= 0) continue;
			return { planet, x, y, reach: GravityScene.sim.gripLength(120) * view.scale };
		}
		return null;
	});
}

/* one real drag from a planet, so a finished plan and its best slot exist */
async function dragPlan(page) {
	const start = await pickPlanet(page);
	if (!start) return false;
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(start.x + Math.cos(-0.6) * start.reach,
		start.y + Math.sin(-0.6) * start.reach, { steps: 6 });
	await page.mouse.up();
	await page.waitForFunction(() => GravityScene.routeBest().ready, { timeout: 8000 });
	return true;
}

/* the aim label must stay on one line while the launch label changes */
async function dragAimAndWatchRow(page) {
	const start = await pickPlanet(page);
	if (!start) return;
	const rowBefore = await page.evaluate(() => {
		const clear = document.getElementById('clear').getBoundingClientRect();
		return [clear.top, clear.width, clear.height];
	});
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	for (const speed of [40, 90, 160]) {
		const reach = await page.evaluate(v => GravityScene.sim.gripLength(v) * OrbitScene.view.scale, speed);
		await page.mouse.move(start.x + Math.cos(1.4) * reach, start.y + Math.sin(1.4) * reach, { steps: 3 });
		await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
	}
	await page.mouse.up();
	await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
	const rowAfter = await page.evaluate(() => {
		const clear = document.getElementById('clear').getBoundingClientRect();
		const aim = document.getElementById('aimReadout');
		const style = getComputedStyle(aim);
		return { clear: [clear.top, clear.width, clear.height], aim: [aim.clientHeight, style.whiteSpace] };
	});
	check(rowBefore[0] === rowAfter.clear[0] && rowBefore[1] === rowAfter.clear[1] &&
		rowBefore[2] === rowAfter.clear[2], 'clear button moved while aiming on ' + start.planet);
	check(rowAfter.aim[1] === 'nowrap', 'aim readout wraps');
	check(rowAfter.aim[0] <= 20, 'aim readout grew to ' + rowAfter.aim[0] + 'px');
}

/* live score text must not resize the scoreboard and shove the trade HUD below it */
async function scoreboardStable(page) {
	const heights = new Set();
	for (let i = 0; i < 16; i++) {
		heights.add(await page.evaluate(() => Math.round(
			document.getElementById('scoreHud').getBoundingClientRect().height)));
		await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
	}
	check(heights.size === 1, 'scoreboard changes height while scores update: ' + [...heights].join('/'));
}

(async () => {
	const browser = await puppeteer.launch({
		executablePath: CHROME_PATH,
		args: ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files'],
		headless: 'shell'
	});
	try {
		for (const [width, height] of SIZES) {
			const page = await browser.newPage();
			await page.setViewport({ width, height });
			const errors = [];
			page.on('pageerror', error => errors.push(error.message));
			await page.goto(PAGE_URL);
			await page.waitForSelector('#launch');
			await setRoute(page);
			const planned = await dragPlan(page);

			const layout = await measure(page);
			const label = width + 'x' + height;
			check(layout.footBottom <= layout.rightLimit,
				label + ': action row overlaps the game footer (' + Math.round(layout.footBottom) + ' > ' + Math.round(layout.rightLimit) + ')');
			if (width >= 1100) check(layout.cargoOverflow <= 1, label + ': horizontal cargo scroll');
			check(Math.abs(layout.hudBottom - layout.footTop) <= 1,
				label + ': cargo and flight seam misaligned (' + Math.round(layout.hudBottom) + ' > ' + Math.round(layout.footTop) + ')');
			check(layout.best[3] <= layout.viewport && layout.best[0] >= 0 && !layout.best[2],
				label + ': use best is out of view (' + Math.round(layout.best[0]) + '..' + Math.round(layout.best[3]) + ' vs ' + layout.viewport + ')');
			check(layout.best[3] <= layout.footBottom + 1,
				label + ': use best clipped below flightHud');
			check(layout.best[5] === 'routeBest',
				label + ': use best occluded by #' + layout.best[5]);
			if (planned) check(layout.best[1] > 80, label + ': use best collapsed to ' + Math.round(layout.best[1]) + 'px');
			check(layout.launch[1] > 20, label + ': launch row collapsed');
			check(layout.sound[0] >= layout.sound[6] && layout.sound[1] <= layout.sound[7] &&
				(layout.sound[0] >= layout.sound[4] - 1 || layout.sound[2] >= layout.sound[9] - 1 ||
					layout.sound[3] <= layout.sound[8] + 1) && layout.sound[2] >= 0 &&
				layout.sound[3] <= height && layout.sound[5] === 'soundToggle',
				label + ': sound control clipped or overlaps the title ' + JSON.stringify(layout.sound));
			check(errors.length === 0, label + ': page error ' + errors.join(' / '));
			await dragAimAndWatchRow(page);
			await scoreboardStable(page);
			if (width === 1280 && height === 800) {
				await page.evaluate(() => {
					const hard = document.getElementById('botHard');
					hard.checked = true;
					hard.dispatchEvent(new Event('change', { bubbles: true }));
				});
				await page.click('#rivalBot1');
				await page.click('#scoreRival1');
				const multiCheck = await page.evaluate(() => {
					const r = id => document.getElementById(id).getBoundingClientRect();
					return {
						active: GravityScene.activeSlot(),
						types: [GravityScene.slotType(0), GravityScene.slotType(1), GravityScene.slotType(2)],
						botWidths: [r('playerBot').width, r('rivalBot1').width, r('rivalBot2').width],
						rowHeights: [r('scorePlayer').height, r('scoreRival1').height, r('scoreRival2').height]
					};
				});
				check(multiCheck.active === 1 && multiCheck.types[0] === 'user' &&
					multiCheck.types[1] === 'user' && multiCheck.types[2] === 'bot',
					label + ': scoreboard click/bot toggle failed ' + JSON.stringify(multiCheck));
				check(multiCheck.botWidths.every(w => w >= 10) &&
					multiCheck.rowHeights.every(h => h >= 28 && h <= 46),
					label + ': scoreboard checkbox geometry invalid ' + JSON.stringify(multiCheck));
			}
			console.log(label, 'foot', Math.round(layout.footTop) + '..' + Math.round(layout.footBottom),
				'| game bar', Math.round(layout.gameBarTop),
				'| use best', Math.round(layout.best[1]) + 'px',
				'| body scrolls', layout.scrollable ? 'yes' : 'no');
			await page.close();
		}
		/* the career drawer must keep the same invariants with the shop open */
		for (const [width, height] of SIZES) {
			const page = await browser.newPage();
			await page.setViewport({ width, height });
			const errors = [];
			page.on('pageerror', error => errors.push(error.message));
			await page.goto(PAGE_URL + '?mode=career&seed=42&rate=1');
			await page.waitForSelector('#careerBox');
			const label = width + 'x' + height + ' career';
			const layout = await measure(page);
			const wearControl = await page.evaluate(() => {
				const slider = document.getElementById('expWear');
				slider.scrollIntoView({ block: 'center', inline: 'nearest' });
				const row = slider.closest('label').getBoundingClientRect();
				const caption = slider.closest('label').querySelector('span').getBoundingClientRect();
				const range = slider.getBoundingClientRect();
				const output = document.getElementById('expWearLabel').getBoundingClientRect();
				const body = document.getElementById('cargoBody').getBoundingClientRect();
				const hit = document.elementFromPoint(range.left + range.width / 2, range.top + range.height / 2);
				return {
					enabled: !slider.disabled,
					value: slider.value,
					label: document.getElementById('expWearLabel').textContent,
					rangeWidth: range.width,
					ordered: (caption.right <= range.left || caption.bottom <= range.top) && range.right <= output.left,
					within: row.left >= 0 && row.right <= innerWidth && row.top >= body.top - 1 &&
						row.bottom <= body.bottom + 1 && row.top >= 0 && row.bottom <= innerHeight,
					height: row.height,
					hit: hit && hit.id
				};
			});
			check(wearControl.enabled && wearControl.value === '1' && wearControl.label === '×1.00' &&
				wearControl.rangeWidth >= 50 && wearControl.ordered && wearControl.within &&
				wearControl.height <= (width <= 360 ? 45 : 24) && wearControl.hit === 'expWear',
				label + ': space-wear control clipped or blocked ' + JSON.stringify(wearControl));
			await page.click('#expWear', { offset: { x: 1, y: 8 } });
			const wearClicked = await page.evaluate(() => [GravityGame.spaceWearScaleOf(),
				Number(document.getElementById('expWear').value), document.getElementById('expWearLabel').textContent]);
			check(wearClicked[0] < 1 && wearClicked[0] === wearClicked[1] &&
				wearClicked[2] === '×' + wearClicked[0].toFixed(2),
				label + ': space-wear pointer input did not apply ' + JSON.stringify(wearClicked));
			await page.focus('#expWear');
			await page.keyboard.press('End');
			const wearChanged = await page.evaluate(() => [GravityGame.spaceWearScaleOf(),
				document.getElementById('expWearLabel').textContent]);
			check(wearChanged[0] === 3 && wearChanged[1] === '×3.00',
				label + ': space-wear control did not apply ' + JSON.stringify(wearChanged));
			await page.evaluate(() => {
				const slider = document.getElementById('expWear');
				slider.value = '1';
				slider.dispatchEvent(new Event('input', { bubbles: true }));
			});
			const drawer = await page.evaluate(() => {
				const box = document.getElementById('careerBox');
				const panel = document.getElementById('careerHud');
				const left = document.getElementById('leftHud');
				const score = document.getElementById('scoreHud');
				const trade = document.getElementById('tradeHud');
				const hud = panel.getBoundingClientRect();
				const rect = box.getBoundingClientRect();
				const leftRect = left.getBoundingClientRect();
				const scoreRect = score.getBoundingClientRect();
				const tradeRect = trade.getBoundingClientRect();
				return {
					visible: !box.hidden,
					run: !document.getElementById('runBox').hidden,
					rivals: !document.getElementById('rivalGroup').hidden,
					scrollWidth: box.scrollWidth,
					width: rect.width,
					inside: rect.left >= hud.left - 1 && rect.right <= hud.right + 1 &&
						hud.right <= leftRect.right + 1,
					buttons: box.querySelectorAll('button').length,
					pad: document.getElementById('careerPad').textContent.indexOf('kWh') >= 0,
					fuel: /data-act="produceFuel"/.test(document.getElementById('careerPad').innerHTML) &&
						/data-act="buyFuel"/.test(document.getElementById('careerPad').innerHTML),
					leftWidth: leftRect.width,
					pushedDown: scoreRect.bottom <= hud.top + 1 && hud.bottom <= tradeRect.top + 1 && hud.height >= 400,
					leftBottom: leftRect.bottom,
					leftScrolls: left.scrollHeight > left.clientHeight
				};
			});
			await page.evaluate(() => GravityScene.setHelpOpen(true));
			await new Promise(resolve => setTimeout(resolve, 200));
			const helpLayout = await page.evaluate(() => {
				const drawer = document.getElementById('helpDrawer');
				const bounds = drawer.getBoundingClientRect();
				return {
					open: drawer.classList.contains('open'),
					common: document.getElementById('helpControls').textContent,
					mode: document.getElementById('helpModeControls').textContent,
					left: bounds.left, right: bounds.right, bottom: bounds.bottom,
					overflow: drawer.scrollWidth - drawer.clientWidth,
					clearHidden: document.getElementById('clear').hidden &&
						getComputedStyle(document.getElementById('clear')).display === 'none' &&
						document.getElementById('clear').getBoundingClientRect().width === 0,
					seedRow: !!document.getElementById('gameSeed'),
					hint: !!document.getElementById('cargoHint'),
					seed: new URL(location.href).searchParams.get('seed')
				};
			});
			await page.evaluate(() => GravityScene.setHelpOpen(false));
			check(helpLayout.open && helpLayout.common.includes('Drag from a planet or pad') &&
				helpLayout.mode.includes('Space / P') && helpLayout.clearHidden &&
				!helpLayout.seedRow && !helpLayout.hint && helpLayout.seed === '42',
				label + ': help/seed/abort UI ' + JSON.stringify(helpLayout));
			check(helpLayout.left >= 0 && helpLayout.right <= width &&
				helpLayout.bottom <= height && helpLayout.overflow <= 1,
				label + ': help drawer overflows ' + JSON.stringify(helpLayout));
			await page.click('#careerBox [data-act="careerTab"][data-tab="science"]');
			const sciLayout = [];
			for (const family of ['engine', 'catapult', 'tank', 'battery']) {
				await page.click('#careerBox [data-act="sciFamily"][data-family="' + family + '"]');
				sciLayout.push(await page.evaluate(fam => {
					const box = document.getElementById('careerBox');
					const hud = document.getElementById('careerHud').getBoundingClientRect();
					const left = document.getElementById('leftHud').getBoundingClientRect();
					const plot = document.getElementById('sciCostPlot').getBoundingClientRect();
					return {
						family: fam,
						overflow: box.scrollWidth - box.clientWidth,
						hudOverflow: hud.right - left.right,
						plotW: plot.width,
						plotH: plot.height
					};
				}, family));
			}
			await page.click('#careerBox [data-act="careerTab"][data-tab="upgrades"]');
			await page.evaluate(() => {
				const left = document.getElementById('leftHud');
				left.scrollTop = left.scrollHeight;
			});
			const afterScroll = await page.evaluate(() => {
				const leftRect = document.getElementById('leftHud').getBoundingClientRect();
				const tradeRect = document.getElementById('tradeHud').getBoundingClientRect();
				return {
					tradeVisible: tradeRect.top >= leftRect.top - 1 && tradeRect.bottom <= leftRect.bottom + 2
				};
			});
			await page.evaluate(() => { document.getElementById('leftHud').scrollTop = 0; });
			await page.click('#careerFoldBtn');
			const afterFold = await page.evaluate(() => {
				const panel = document.getElementById('careerHud');
				const scoreRect = document.getElementById('scoreHud').getBoundingClientRect();
				const careerRect = panel.getBoundingClientRect();
				const gameRect = document.getElementById('gameHud').getBoundingClientRect();
				const tradeRect = document.getElementById('tradeHud').getBoundingClientRect();
				return {
					folded: panel.classList.contains('folded'),
					careerH: careerRect.height,
					tradePulledUp: tradeRect.top <= scoreRect.bottom + careerRect.height + gameRect.height + 40
				};
			});
			await page.click('#careerFoldBtn');
			const strandedLayout = await page.evaluate(() => {
				const career = GravityScene.career;
				const other = Array.from(career.planetMask).findIndex((active, p) => active &&
					p !== career.hq && p !== career.capitalPlanet &&
					career.pads[p].catapult === null && GravityGame.planetBuildable(career, p));
				if (other < 0) throw new Error('no buildable planet for stranded layout');
				career.at = other;
				career.stranded = true;
				GravityScene.refreshCareerPanel();
				const foot = document.getElementById('flightHud').getBoundingClientRect();
				const helperEl = document.getElementById('helperGroup');
				helperEl.scrollIntoView({ block: 'end' });
				const helper = helperEl.getBoundingClientRect();
				const launch = document.getElementById('launch');
				const actions = document.getElementById('planetActions');
				const launchShown = !launch.hidden;
				const actionsShown = !actions.hidden;
				const reachable = id => {
					const el = document.getElementById(id);
					el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
					const rect = el.getBoundingClientRect();
					const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
					return { width: rect.width, height: rect.height,
						inside: rect.left >= foot.left && rect.right <= foot.right &&
							rect.top >= foot.top && rect.bottom <= foot.bottom && hit === el };
				};
				const helperButton = reachable('helperProfit');
				const build = reachable('launchBuild');
				const commercial = reachable('launchCommercial');
				document.getElementById('launchMenuBtn').click();
				const evac = reachable('launchEvac');
				setLaunchMenu(false);
				career.at = -1;
				GravityScene.refreshCareerPanel();
				const lostBuildHidden = document.getElementById('launchBuild').hidden &&
					document.getElementById('launchCommercial').hidden;
				const lostEvac = reachable('launch');
				const caret = reachable('launchMenuBtn');
				const launchWidth = launch.parentElement.getBoundingClientRect().width;
				const lostEvacPrimary = launch.textContent.startsWith('evacuate · ');
				career.at = career.hq;
				career.stranded = false;
				GravityScene.refreshCareerPanel();
				return {
					helperInFoot: helper.top >= foot.top && helper.bottom <= foot.bottom && helperButton.inside,
					launchShown,
					actionsShown,
					buildW: build.width,
					buildH: build.height,
					commercialW: commercial.width,
					commercialH: commercial.height,
					evacW: evac.width,
					evacH: evac.height,
					insideFoot: build.inside && commercial.inside && evac.inside,
					lostBuildHidden,
					lostEvacReachable: lostEvacPrimary && lostEvac.inside && caret.inside &&
						lostEvac.width >= 60 && lostEvac.height >= 24 && lostEvac.width + caret.width >= launchWidth - 3,
					restoredLaunch: !launch.hidden &&
						!document.getElementById('launchCommercial').hidden
				};
			});
			/* A scrolled panel must reveal both repair-menu choices when opened. */
			await page.evaluate(() => {
				GravityGame.setShipCondition(GravityScene.career, 0.5);
				GravityScene.refreshCareerPanel();
				document.getElementById('launchMenuBtn').scrollIntoView({ block: 'end' });
			});
			await page.click('#launchMenuBtn');
			const menuLayout = await page.evaluate(() => {
				const foot = document.getElementById('flightHud').getBoundingClientRect();
				const visible = id => {
					const el = document.getElementById(id);
					const r = el.getBoundingClientRect();
					return r.width >= 60 && r.height >= 24 && r.top >= foot.top && r.bottom <= foot.bottom &&
						document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el;
				};
				return { open: !document.getElementById('launchMenu').hidden,
					repair: visible('launchRepair'), launch: visible('launchOnly') };
			});
			await page.evaluate(() => {
				setLaunchMenu(false);
				GravityGame.setShipCondition(GravityScene.career, 1);
				GravityScene.refreshCareerPanel();
			});
			check(menuLayout.open && menuLayout.repair && menuLayout.launch,
				label + ': repair menu clipped or blocked ' + JSON.stringify(menuLayout));
			check(errors.length === 0, label + ': page error ' + errors.join(' / '));
			check(layout.footBottom <= layout.rightLimit, label + ': foot row overlaps the game footer');
			if (width >= 1100) check(layout.cargoOverflow <= 1, label + ': horizontal cargo scroll');
			check(Math.abs(layout.hudBottom - layout.footTop) <= 1,
				label + ': cargo and flight seam misaligned (' + Math.round(layout.hudBottom) + ' > ' + Math.round(layout.footTop) + ')');
			check(strandedLayout.helperInFoot, label + ': helper controls do not fit in the flight panel');
			check(strandedLayout.launchShown &&
				strandedLayout.actionsShown && strandedLayout.buildW >= 60 &&
				strandedLayout.commercialW >= 60 && strandedLayout.evacW >= 60 &&
				strandedLayout.buildH >= 24 && strandedLayout.commercialH >= 24 &&
				strandedLayout.insideFoot && strandedLayout.lostBuildHidden &&
				strandedLayout.lostEvacReachable && strandedLayout.restoredLaunch,
				label + ': stranded flightHud layout invalid ' + JSON.stringify(strandedLayout));
			check(drawer.leftBottom <= layout.leftLimit + 1, label + ': leftHud overlaps the game footer');
			check(drawer.visible && drawer.run && drawer.rivals, label + ': boxes ' + JSON.stringify(drawer));
			check(drawer.buttons >= 7 && drawer.pad && drawer.fuel, label + ': shop ' + drawer.buttons + ' buttons / fuel controls');
			if (width >= 1280) check(drawer.leftWidth >= (width >= 1440 ? 330 : 300),
				label + ': left drawer did not widen into desktop space (' + drawer.leftWidth + ')');
			check(drawer.scrollWidth <= drawer.width + 1 && drawer.inside,
				label + ': drawer overflows ' + drawer.scrollWidth + ' > ' + Math.round(drawer.width));
			for (const s of sciLayout) {
				check(s.overflow <= 1 && s.hudOverflow <= 1 && s.plotW >= 100 && s.plotH >= 60,
					label + ' science/' + s.family + ': ' + JSON.stringify(s));
			}
			check(drawer.pushedDown, label + ': panels do not push each other top-to-down');
			check(afterScroll.tradeVisible, label + ': scrolling leftHud column does not reveal tradeHud');
			check(afterFold.folded && afterFold.careerH <= 64 && afterFold.tradePulledUp,
				label + ': folding careerHud failed ' + JSON.stringify(afterFold));
			if (width === 1280 && height === 800) {
				const seed = await page.evaluate(() => {
					Math.random = () => 0.123456;
					document.getElementById('gameNewSeed').click();
					return new URL(location.href).searchParams.get('seed');
				});
				check(seed && seed !== '42', label + ': new seed did not update the address');
				const beforeReload = await page.evaluate(() => ({
					hq: GravityScene.career.hq,
					hqGravity: GravityScene.sim.strength[GravityScene.career.hq]
				}));
				await page.reload({ waitUntil: 'networkidle0' });
				const restored = await page.evaluate(() => ({
					seed: String(GravityScene.game.seed), mode: GravityScene.playMode(),
					hq: GravityScene.career.hq,
					hqGravity: GravityScene.sim.strength[GravityScene.career.hq]
				}));
				check(restored.seed === seed && restored.mode === 'career' &&
					restored.hq === beforeReload.hq && restored.hqGravity === beforeReload.hqGravity,
					label + ': seeded URL reload ' + JSON.stringify(restored));
			}
			console.log(label, 'foot', Math.round(layout.footTop) + '..' + Math.round(layout.footBottom),
				'| game bar', Math.round(layout.gameBarTop), '| shop', drawer.buttons, 'buttons');
			await page.close();
		}
	} finally {
		await browser.close();
	}

	if (failures.length > 0) {
		console.error('LAYOUT CHECK FAILED\n  ' + failures.join('\n  '));
		process.exit(1);
	}
	console.log('LAYOUT CHECK OK');
})();
