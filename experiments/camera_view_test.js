/*
 * Camera follow, zoom, periodic images and large-world page wiring.
 *
 * Run: node experiments/camera_view_test.js
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const GravitySim = require('../gravity_sim.js');
const GravityField = require('../gravity_field.js');
const { loadPage } = require('./dom_stub.js');

function close(actual, expected, message, epsilon = 1e-8) {
	assert.ok(Math.abs(actual - expected) <= epsilon,
		message + ': got ' + actual + ', expected ' + expected);
}

function page(storage = {}) {
	const env = loadPage({ search: '?mode=lab&seed=7', storage });
	env.runFrames(2, 16);
	env.choose('topologyFft');
	env.runFrames(2, 16);
	return env;
}

/* Both the FFT-grid and direct periodic raster must repeat beyond the canonical tile,
 * including at the 0.5× and 4× zoom limits. Offsets are world-space periods scaled by
 * the view scale, so one period always lands on the same sampled world coordinates. */
{
	const sim = new GravitySim(1600, 1000);
	sim.setPeriodic(true);
	const radius = new Float64Array([20]);
	const strength = new Float64Array([2]);
	const positions = (_time, x, y) => { x[0] = 20; y[0] = 100; };
	const render = (fieldStatic, zoom, offX, offY, mode) => {
		sim.setField(1, radius, strength, positions, fieldStatic);
		const view = { scale: zoom, offX, offY, dpr: 1, cameraMode: 'fft' };
		return GravityField.renderBuffer(new Uint8ClampedArray(5 * 3 * 4),
			5, 3, sim, view, 5, 3, mode);
	};
	for (const mode of ['field', 'potential', 'magnitude']) {
		for (const fieldStatic of [true, false]) {
			for (const zoom of [1, 0.5, 4]) {
				const canonical = render(fieldStatic, zoom, 0, 0, mode);
				for (const [ox, oy] of [[1600 * zoom, 1000 * zoom], [-1600 * zoom, -1000 * zoom],
					[4800 * zoom, 3000 * zoom]]) {
					const shifted = render(fieldStatic, zoom, ox, oy, mode);
					assert.deepStrictEqual(Array.from(shifted), Array.from(canonical),
						mode + ' repeats at zoom ' + zoom + ' and offset ' + ox + ',' + oy +
							' (' + fieldStatic + ')');
				}
			}
		}
	}
}

/* The WebGL FFT blit repeats only for the camera view; the fixed torus keeps its edge backdrop. */
{
	const states = [];
	const gl = {
		VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
		ARRAY_BUFFER: 5, STATIC_DRAW: 6, FLOAT: 7, TRIANGLES: 8,
		TEXTURE_2D: 9, TEXTURE0: 10, TEXTURE_MIN_FILTER: 11, TEXTURE_MAG_FILTER: 12,
		TEXTURE_WRAP_S: 13, TEXTURE_WRAP_T: 14, LINEAR: 15, REPEAT: 16,
		CLAMP_TO_EDGE: 17, RGBA: 18, UNSIGNED_BYTE: 19, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 20,
		createShader: type => ({ type }), shaderSource: (shader, source) => { shader.source = source; },
		compileShader() {}, getShaderParameter: () => true, createProgram: () => ({}),
		attachShader() {}, linkProgram() {}, getProgramParameter: () => true, deleteShader() {},
		createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, getAttribLocation: () => 0,
		enableVertexAttribArray() {}, vertexAttribPointer() {}, createTexture: () => ({}),
		getUniformLocation: (_program, name) => ({ name }), activeTexture() {}, bindTexture() {},
		pixelStorei() {}, texParameteri() {}, texImage2D() {}, texSubImage2D() {}, viewport() {},
		useProgram() {},
		uniform1i: (location, value) => {
			if (location && location.name === 'uRepeat') states.push(value);
		},
		uniform1f() {}, uniform2f() {}, uniform3fv() {}, drawArrays() {}
	};
	const canvas = { width: 5, height: 3, getContext: type => type === 'webgl' ? gl : null };
	const sim = new GravitySim(1600, 1000);
	sim.setPeriodic(true);
	const radius = new Float64Array([20]);
	const strength = new Float64Array([2]);
	sim.setField(1, radius, strength, (_time, x, y) => { x[0] = 20; y[0] = 100; }, true);
	const renderer = GravityField.create(canvas);
	assert.strictEqual(renderer.backend(), 'webgl');
	renderer.setMode('field');
	const view = { scale: 1, offX: 0, offY: 0, dpr: 1, cameraMode: 'fft' };
	renderer.render(sim, view, 5, 3, false);
	assert.strictEqual(states[states.length - 1], 1, 'FFT WebGL blit enables repeat sampling');
	view.cameraMode = 'fixed';
	renderer.invalidate();
	renderer.render(sim, view, 5, 3, false);
	assert.strictEqual(states[states.length - 1], 0, 'fixed periodic view retains edge background');
}

/* Deterministic camera math and the periodic nearest-image coordinate path. */
{
	const storage = {};
	const env = page(storage);
	const scene = env.context.OrbitScene;
	const view = scene.view;
	const controls = env.elements.get('cameraControls');
	assert.strictEqual(scene.cameraMode(), 'fft');
	assert.strictEqual(view.follow, true, 'follow defaults on for FFT');
	assert.strictEqual(controls.hidden, false, 'camera controls appear for FFT');
	assert.strictEqual(env.elements.get('viewFull').hidden, true, 'the fixed full-frame toggle is hidden');

	const owner = {};
	scene.updateCamera(1000, 1000, true, 0, owner);
	const startX = view.cameraX;
	const startY = view.cameraY;
	const offX = view.offX;
	const offY = view.offY;
	const deadX = view.usableW * 0.21 / view.scale;
	const deadY = view.usableH * 0.21 / view.scale;
	scene.updateCamera(startX + deadX * 0.5, startY + deadY * 0.5, true, 0.016, owner);
	assert.strictEqual(view.cameraX, startX, 'camera holds inside the horizontal dead zone');
	assert.strictEqual(view.cameraY, startY, 'camera holds inside the vertical dead zone');
	assert.strictEqual(view.offX, offX, 'no horizontal projection drift inside the dead zone');
	assert.strictEqual(view.offY, offY, 'no vertical projection drift inside the dead zone');

	const outsideX = startX + deadX + 120;
	const wantedX = outsideX - deadX;
	scene.updateCamera(outsideX, startY, true, 0.05, owner);
	assert.ok(view.cameraX > startX && view.cameraX < wantedX,
		'crossing the safe edge eases toward only the required correction');
	const easingX = view.cameraX;
	const backInsideX = easingX + deadX * 0.5;
	scene.updateCamera(backInsideX, startY, true, 0.016, owner);
	assert.strictEqual(view.cameraX, easingX, 'easing stops as soon as the ship is back inside');

	const nextOwner = {};
	scene.updateCamera(1200, 700, true, 0.016, nextOwner);
	assert.strictEqual(view.cameraX, 1200, 'a changed controlled ship snaps into view');
	assert.strictEqual(view.cameraY, 700, 'ship change snaps both camera axes');
	const heldX = view.cameraX;
	const heldY = view.cameraY;
	scene.updateCamera(1400, 900, false, 0.016, nextOwner);
	assert.strictEqual(view.cameraX, heldX, 'landing holds the camera');
	assert.strictEqual(view.cameraY, heldY, 'landing holds the camera vertically');
	scene.updateCamera(1400, 900, true, 0.016, nextOwner);
	assert.strictEqual(view.cameraX, 1400, 'a later launch snaps to its controlled ship');
	assert.strictEqual(view.cameraY, 900, 'later launch snaps on both axes');

	function afterCameraSteps(step, count) {
		scene.resetCamera();
		const id = {};
		scene.updateCamera(800, 800, true, step, id);
		const targetX = 800 + view.usableW * 0.21 / view.scale + 200;
		for (let i = 0; i < count; i++) scene.updateCamera(targetX, 800, true, step, id);
		return view.cameraX;
	}
	const at60Hz = afterCameraSteps(1 / 60, 30);
	const at120Hz = afterCameraSteps(1 / 120, 60);
	close(at60Hz, at120Hz, 'equal elapsed time produces frame-rate-independent easing');
	const delayed = afterCameraSteps(1, 1);
	const clamped = afterCameraSteps(0.1, 1);
	close(delayed, clamped, 'a resumed frame is clamped to the camera delta limit');

	const worldW = scene.sim.worldW;
	scene.resetCamera();
	const seamOwner = {};
	scene.updateCamera(worldW - 1, 1000, true, 0.016, seamOwner);
	const seamCenter = view.cameraX;
	scene.updateCamera(0.5, 1000, true, 0.016, seamOwner);
	close(view.cameraTargetX, worldW + 0.5, 'FFT camera accumulates motion across the x seam');
	assert.strictEqual(view.cameraX, seamCenter, 'small seam crossing remains inside the dead zone');

	const screenX = vm.runInContext('cameraScreenX(2)', env.context);
	const screenY = vm.runInContext('cameraScreenY(500)', env.context);
	const wx = vm.runInContext('worldX(' + screenX + ')', env.context);
	const wy = vm.runInContext('worldY(' + screenY + ')', env.context);
	vm.runInContext('planetMask[0] = 1; tradeSim.planetX[0] = 2; tradeSim.planetY[0] = 500; ' +
		'cargoSim.bodyX[0] = 2; cargoSim.bodyY[0] = 500;', env.context);
	assert.strictEqual(vm.runInContext('planetAt(' + wx + ', ' + wy + ')', env.context), 0,
		'planet hit-testing uses the minimum-image distance for a repeated tile');
	assert.strictEqual(vm.runInContext('bodyAt(' + wx + ', ' + wy + ')', env.context), 0,
		'body hit-testing uses the same repeated-tile coordinates');

	const visibleImages = [];
	vm.runInContext('forWorldWraps', env.context)(2, 500, 1, 1,
		(x, y) => visibleImages.push([x, y]));
	assert.ok(visibleImages.some(([x]) => x === 2 + worldW),
		'world rendering includes the periodic image visible beside the camera');
	const pathOps = [];
	const ctx = vm.runInContext('ctx', env.context);
	const moveTo = ctx.moveTo;
	const lineTo = ctx.lineTo;
	ctx.moveTo = (x, y) => pathOps.push(['M', x, y]);
	ctx.lineTo = (x, y) => pathOps.push(['L', x, y]);
	try {
		vm.runInContext('traceWorldSegment(3198, 500, 4, 500)', env.context);
	} finally {
		ctx.moveTo = moveTo;
		ctx.lineTo = lineTo;
	}
	assert.ok(pathOps.some(([kind, x]) => kind === 'L' && Math.abs(x - 3204) < 1e-8),
		'FFT seam paths draw the short continuous image, not a world-width chord');

	scene.setCameraFollow(true);
	scene.setCameraZoom(1);
	scene.updateCamera(200, 500, true, 0.016, {});
	const shipScreenX = view.cameraTargetX * view.scale + view.offX;
	const shipScreenY = view.cameraTargetY * view.scale + view.offY;
	scene.setCameraZoom(2);
	close(view.cameraTargetX * view.scale + view.offX, shipScreenX,
		'follow zoom keeps the ship at the same screen position');
	close(view.cameraTargetY * view.scale + view.offY, shipScreenY,
		'follow zoom keeps the ship vertically anchored');
	assert.strictEqual(scene.setCameraZoom(9), true);
	assert.strictEqual(view.zoom, 4, 'zoom is capped at 4×');
	assert.strictEqual(scene.setCameraZoom(0.1), true);
	assert.strictEqual(view.zoom, 0.5, 'zoom is capped at 0.5×');
	scene.setCameraFollow(false);
	const anchorX = view.centerX + 50;
	const anchorY = view.centerY + 30;
	const beforeX = (anchorX - view.offX) / view.scale;
	const beforeY = (anchorY - view.offY) / view.scale;
	scene.setCameraZoom(1.7, anchorX, anchorY);
	close((anchorX - view.offX) / view.scale, beforeX, 'detached zoom preserves the pointer world x');
	close((anchorY - view.offY) / view.scale, beforeY, 'detached zoom preserves the pointer world y');
	const centerBeforeResize = view.cameraX;
	scene.syncTopology();
	assert.strictEqual(view.zoom, 1.7, 'resize preserves the selected zoom');
	assert.strictEqual(view.cameraX, centerBeforeResize, 'resize preserves the detached camera center');
	close(view.scale, view.baseScale * view.zoom, 'resize recomputes fit scale under zoom');

	vm.runInContext('setCameraFollow(false); setCameraZoom(1.4)', env.context);
	const url = vm.runInContext('buildShareUrl(false, false)', env.context);
	assert.ok(!/cameraFollow|cameraZoom|zoom=/.test(url), 'camera preferences are absent from share URLs');
	assert.ok(!vm.runInContext('GAMEPLAY_KEYS.some(key => key.startsWith("camera"))', env.context),
		'camera preferences are not gameplay settings');
	assert.strictEqual(storage['gravity.cameraFollow'], '0');
	assert.strictEqual(storage['gravity.cameraZoom'], '1.4');
	assert.strictEqual(env.elements.get('cameraFollow').checked, false, 'follow control reflects its local setting');
	const restored = loadPage({ search: '?mode=lab&seed=7&fft=1', storage });
	restored.runFrames(2, 16);
	assert.strictEqual(restored.context.OrbitScene.view.follow, false, 'local follow preference restores');
	assert.strictEqual(restored.context.OrbitScene.view.zoom, 1.4, 'local zoom preference restores');

	env.fireWindow('keydown', { code: 'Equal', key: '=', target: { tagName: 'BODY' }, preventDefault() {} });
	close(view.zoom, 1.68, 'keyboard shortcut zooms while detached');
	/* enable camera controls again, then verify the focused-input guard and wheel zoom */
	env.fireWindow('keydown', { code: 'KeyC', key: 'c', target: { tagName: 'BODY' }, preventDefault() {} });
	assert.strictEqual(view.follow, true, 'c toggles follow');
	const beforeInputZoom = view.zoom;
	env.fireWindow('keydown', { code: 'Equal', key: '=', target: { tagName: 'INPUT' }, preventDefault() {} });
	assert.strictEqual(view.zoom, beforeInputZoom, 'keyboard zoom does not steal input focus');
	env.click('cameraZoomReset');
	assert.strictEqual(view.zoom, 1, 'reset button restores fit zoom');
	env.click('cameraZoomIn');
	assert.ok(view.zoom > 1, 'zoom button changes the camera scale');
	env.fireWindow('keydown', { code: 'KeyC', key: 'c', target: { tagName: 'BODY' }, preventDefault() {} });
	assert.strictEqual(view.follow, false, 'c detaches the camera for pointer-anchored zoom');
	const canvas = env.elements.get('c');
	const pointerX = view.centerX + 70;
	const pointerY = view.centerY - 35;
	const pointerWorldX = (pointerX - view.offX) / view.scale;
	const pointerWorldY = (pointerY - view.offY) / view.scale;
	let prevented = false;
	env.fireElement(canvas, 'wheel', {
		deltaY: -50, clientX: pointerX, clientY: pointerY,
		preventDefault() { prevented = true; }
	});
	assert.strictEqual(prevented, true, 'canvas wheel zoom prevents page scrolling');
	close((pointerX - view.offX) / view.scale, pointerWorldX, 'wheel zoom anchors at the pointer x');
	close((pointerY - view.offY) / view.scale, pointerWorldY, 'wheel zoom anchors at the pointer y');
}

/* The real frame loop supplies the active flying ship in both large topologies. */
for (const topology of ['fft', 'endless']) {
	const env = loadPage({ search: '?mode=freefly&seed=7&' + topology + '=1' });
	env.runFrames(2, 16);
	const scene = env.context.OrbitScene;
	const sim = env.context.GravityScene.sim;
	assert.strictEqual(scene.cameraMode(), topology);
	assert.strictEqual(scene.view.follow, true, topology + ' defaults to follow');
	assert.strictEqual(env.elements.get('cameraControls').hidden, false);
	scene.resetCamera();
	env.runFrames(1, 16);
	assert.strictEqual(scene.view.cameraX, sim.cargo.x, topology + ' frame loop snaps to the active ship x');
	assert.strictEqual(scene.view.cameraY, sim.cargo.y, topology + ' frame loop snaps to the active ship y');
	if (topology !== 'endless') continue;

	const paintContext = vm.runInContext('ctx', env.context);
	const strokeRect = paintContext.strokeRect;
	const borders = [];
	paintContext.strokeRect = (...args) => borders.push(args);
	scene.setBackdrop(false);
	scene.setStill(true);
	env.runFrames(1, 16);
	assert.deepStrictEqual(borders, [], 'endless presentation paints no finite world or play-area border');

	const bodyCount = sim.bodyCount;
	for (const [x, y] of [[12345, -6789], [-5432, 9876]]) {
		scene.setCameraFollow(false);
		scene.setCameraFollow(true);
		scene.updateCamera(x, y, true, 0.016, {});
		assert.strictEqual(scene.view.cameraX, x, 'endless camera keeps absolute x=' + x);
		assert.strictEqual(scene.view.cameraY, y, 'endless camera keeps absolute y=' + y);
		assert.strictEqual(sim.bodyCount, bodyCount, 'camera pans do not load or create gravity bodies');
	}
	const paints = scene.paints();
	env.runFrames(1, 16);
	assert.ok(scene.paints() > paints, 'camera movement invalidates the still-world render');
	paintContext.strokeRect = strokeRect;
}

/* The bounded map remains a fixed frame even though the local follow preference is on. */
{
	const env = loadPage({ search: '?mode=lab&seed=7' });
	env.runFrames(2, 16);
	const scene = env.context.OrbitScene;
	const offX = scene.view.offX;
	const offY = scene.view.offY;
	assert.strictEqual(scene.cameraMode(), 'fixed');
	assert.strictEqual(env.elements.get('cameraControls').hidden, true);
	scene.updateCamera(100000, -100000, true, 0.1, {});
	assert.strictEqual(scene.view.offX, offX, 'bounded camera ignores flight tracking');
	assert.strictEqual(scene.view.offY, offY, 'bounded camera retains its existing projection');
}

console.log('camera follow / zoom / periodic view checks passed');
