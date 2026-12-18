/*
 * Headless page for node: runs index.html's classic scripts in a vm with a stub
 * DOM/canvas that records text paints, and drives frames, events, the URL hash
 * and the clipboard. Script order, element tags and initial attributes are read
 * from index.html, so the stub follows the page without a hand-kept list.
 * Used by dom_smoke.js, game_bench.js and every page test.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const SCRIPTS = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(match => match[1]);
const SOURCES = SCRIPTS.map(file => fs.readFileSync(path.join(root, file), 'utf8'));
const PAGE_URL = 'file:///gravity-trajectory/index.html';
const SAVED_MAPS = require(path.join(root, 'saved_maps.js'));
/* what `?rule=career&seed=<seed>&rate=1` starts: the record fields of that run */
const CAREER_DEFAULT = { kind: 'start', rule: 'career', bot: 'normal', player: 'user', cheat: null,
	universe: 16, rate: 1, gs: 1, fs: 1, ws: 1, ht: false };
const CAREER_SEATS = 3;

/*
 * The `?map=` address of the saved opening for a default career on `seed`: the
 * run `?rule=career&seed=<seed>&rate=1` starts, seated from the registry instead
 * of the opening search. For a test that is not about that search. Append
 * `&rate=0.5` for the orbit clock of a seed link that carries no `rate=`.
 */
function mapSearch(seed) {
	const index = SAVED_MAPS.findIndex(record => record.seed === seed &&
		record.seats.length === CAREER_SEATS &&
		Object.keys(CAREER_DEFAULT).every(key => record[key] === CAREER_DEFAULT[key]));
	if (index < 0) {
		throw new Error('saved_maps.js has no default career map for seed ' + seed +
			': add the seed to CONFIGS in experiments/make_saved_maps.js');
	}
	return '?map=' + index;
}

function parseElements() {
	const list = [];
	for (const match of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
		const attrs = match[2];
		const id = /\bid="([^"]+)"/.exec(attrs);
		if (!id) continue;
		const value = /\bvalue="([^"]*)"/.exec(attrs);
		const type = /\btype="([^"]*)"/.exec(attrs);
		list.push({
			id: id[1],
			tagName: match[1].toUpperCase(),
			value: value ? value[1] : '',
			type: type ? type[1] : '',
			checked: /\bchecked\b/.test(attrs),
			disabled: /\bdisabled\b/.test(attrs),
			hidden: /\shidden\b/.test(attrs)
		});
	}
	return list;
}
const ELEMENTS = parseElements();

function makeClassList() {
	const names = new Set();
	return {
		toggle(name, force) {
			const on = force === undefined ? !names.has(name) : Boolean(force);
			if (on) names.add(name);
			else names.delete(name);
			return on;
		},
		add(name) { names.add(name); },
		remove(name) { names.delete(name); },
		contains(name) { return names.has(name); }
	};
}

function makePaint(calls, overlay) {
	/* the fog-noise punch flips this to destination-out and restores it with
	 * save/restore; the overlay context records the sequence so a test can
	 * see the holes and the restore */
	let composite = 'source-over';
	const stack = [];
	return {
		fillStyle: '', strokeStyle: '', globalAlpha: 1, lineWidth: 1, lineCap: 'butt',
		font: '', textAlign: '', textBaseline: '',
		get globalCompositeOperation() { return composite; },
		set globalCompositeOperation(value) {
			composite = String(value);
			if (overlay && calls.gComposite.length < 64) calls.gComposite.push(composite);
		},
		beginPath() {}, moveTo() {}, lineTo() {},
		arc() {
			calls.arc += 1;
			if (overlay) calls.gArc += 1;
		},
		arcTo() {},
		ellipse() {
			calls.ellipse += 1;
			if (overlay) calls.gEllipse += 1;
		},
		closePath() {}, strokeRect() {}, fillRect() {},
		clearRect() {},
		drawImage() {
			calls.drawImage += 1;
			if (overlay) calls.gDrawImage += 1;
		},
		setTransform() {},
		save() { stack.push({ composite, alpha: this.globalAlpha }); },
		restore() {
			const state = stack.pop();
			if (!state) return;
			this.globalCompositeOperation = state.composite;
			this.globalAlpha = state.alpha;
		},
		translate() {}, scale() {}, setLineDash() {},
		fillText(text, x, y) {
			calls.fillText += 1;
			const idx = calls.texts.length;
			if (idx < 256) {
				calls.texts.push(String(text));
				calls.textColors[idx] = this.fillStyle;
				calls.textXY[idx] = [x, y];
			}
		},
		stroke() {
			calls.stroke += 1;
			if (overlay) {
				calls.gStroke += 1;
				if (calls.gStrokeStyles.length < 128) calls.gStrokeStyles.push(this.strokeStyle);
			}
		},
		fill() { calls.fill += 1; },
		measureText(text) { return { width: String(text).length * 6.5 }; },
		createLinearGradient() { return { addColorStop() {} }; },
		createRadialGradient() { return { addColorStop() {} }; },
		createImageData(w, h) {
			return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
		},
		putImageData(img) {
			calls.putImageData += 1;
			calls.lastImageData = img;
		}
	};
}

function makeElement(spec, paint, webglFactory) {
	return {
		id: spec.id,
		tagName: spec.tagName,
		style: { setProperty() {} },
		textContent: '',
		/* the page fills blocks with innerHTML: mirror a tag-stripped copy
		 * into textContent so tests can assert rendered words */
		_html: '',
		get innerHTML() { return this._html; },
		set innerHTML(html) {
			this._html = String(html);
			this.textContent = this._html.replace(/<[^>]*>/g, ' ')
				.replace(/\s+/g, ' ').trim();
		},
		title: '',
		value: spec.value,
		type: spec.type || '',
		checked: spec.checked,
		disabled: spec.disabled,
		hidden: spec.hidden,
		className: '',
		width: 0,
		height: 0,
		listeners: {},
		attributes: {},
		classList: makeClassList(),
		setAttribute(name, value) { this.attributes[name] = String(value); },
		addEventListener(type, fn) {
			(this.listeners[type] || (this.listeners[type] = [])).push(fn);
		},
		getContext(type) {
			if (webglFactory && spec.id === 'f' &&
				(type === 'webgl' || type === 'experimental-webgl')) {
				return webglFactory();
			}
			return paint;
		},
		getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 800 }; },
		appendChild() {},
		setPointerCapture() {},
		focus() {},
		/* records the release the page's focus handoff performs, so a test can
		 * assert that a pointer-ticked control gave Space back to pause */
		blur() { this.blurred = true; },
		select() {}
	};
}

/*
 * options.hash: initial location hash ('' for none)
 * options.clipboard: false removes navigator.clipboard (insecure-context fallback)
 * options.random: replaces Math.random before boot (seed/startup tests)
 * options.storage: plain object behind localStorage (absent = no localStorage)
 * options.globals: extra window globals, e.g. a counting AudioContext
 */
function loadPage(options = {}) {
	const calls = {
		fillText: 0, stroke: 0, fill: 0, arc: 0, ellipse: 0,
		drawImage: 0, gDrawImage: 0,
		gStroke: 0, gArc: 0, gEllipse: 0, gStrokeStyles: [], gComposite: [],
		putImageData: 0, lastImageData: null,
		texts: [], textColors: [], textXY: []
	};
	const paint = makePaint(calls, false);
	const gPaint = makePaint(calls, true);
	const elements = new Map();
	for (const spec of ELEMENTS) {
		elements.set(spec.id, makeElement(spec, spec.id === 'g' ? gPaint : paint, options.webglFactory));
	}

	/* Clone the actual score template and register its generated IDs on append. */
	const templateHtml = /<template id="scoreRivalTemplate">([\s\S]*?)<\/template>/.exec(html)[1];
	elements.get('scoreRivalTemplate').content = {
		cloneNode() {
			const nodes = {};
			for (const match of templateHtml.matchAll(/<(\w+)\b([^>]*)\bdata-score="([^"]+)"([^>]*)>/g)) {
				const attrs = match[2] + match[4];
				const node = makeElement({ id: '', tagName: match[1].toUpperCase(),
					checked: /\bchecked\b/.test(attrs), hidden: /\shidden\b/.test(attrs) }, paint);
				const properties = {};
				node.style = { setProperty(name, value) { properties[name] = value; },
					getPropertyValue(name) { return properties[name] || ''; } };
				nodes[match[3]] = node;
			}
			nodes.bot.parentElement = nodes.label;
			nodes.label.parentElement = nodes.row;
			return {
				nodes,
				querySelector(selector) {
					const name = /^\[data-score="([^"]+)"\]$/.exec(selector);
					return name ? nodes[name[1]] : null;
				}
			};
		}
	};
	elements.get('scoreRows').appendChild = fragment => {
		for (const node of Object.values(fragment.nodes)) {
			if (node.id) elements.set(node.id, node);
		}
	};

	/* the fleet template (0.7.45): cloned rows keep their data-fleet nodes,
	 * and the container records them so tests can read the rendered rows */
	const fleetHtml = /<template id="scoreFleetTemplate">([\s\S]*?)<\/template>/.exec(html)[1];
	const fleetRows = [];
	elements.get('scoreFleetRows').children = fleetRows;
	elements.get('scoreFleetTemplate').content = {
		cloneNode() {
			const nodes = {};
			for (const match of fleetHtml.matchAll(/<(\w+)\b([^>]*)\bdata-fleet="([^"]+)"([^>]*)>/g)) {
				const attrs = match[2] + match[4];
				nodes[match[3]] = makeElement({ id: '', tagName: match[1].toUpperCase(),
					checked: /\bchecked\b/.test(attrs), hidden: /\shidden\b/.test(attrs) }, paint);
			}
			/* Mirror the template's control group, including checkbox nesting. */
			for (const key of ['controls', 'value', 'meta']) {
				if (nodes[key]) nodes[key].parentElement = nodes.row;
			}
			for (const key of ['name', 'label', 'log']) nodes[key].parentElement = nodes.controls;
			nodes.bot.parentElement = nodes.label;
			return {
				nodes,
				querySelector(selector) {
					const name = /^\[data-fleet="([^"]+)"\]$/.exec(selector);
					return name ? nodes[name[1]] : null;
				}
			};
		}
	};
	elements.get('scoreFleetRows').appendChild = fragment => {
		const row = fragment.nodes.row;
		row.textContent = fragment.nodes.name.textContent + ' ' +
			fragment.nodes.value.textContent + ' ' + fragment.nodes.meta.textContent;
		row._fleetNodes = fragment.nodes;
		fleetRows.push(row);
	};

	const windowListeners = {};
	const location = { hash: options.hash || '', search: options.search || '', href: PAGE_URL + (options.search || '') + (options.hash || '') };
	const env = { clipboardText: null };
	let now = 1000;
	let rafQueue = [];
	const clipboard = {
		writeText(text) {
			env.clipboardText = String(text);
			return Promise.resolve();
		}
	};
	const globals = {
		console: console,
		performance: { now: () => now },
		requestAnimationFrame(fn) { rafQueue.push(fn); },
		setTimeout() { return 0; },
		addEventListener(type, fn) {
			(windowListeners[type] || (windowListeners[type] = [])).push(fn);
		},
		document: {
			body: { classList: makeClassList(), appendChild() {}, removeChild() {} },
			getElementById(id) { return elements.get(id) || null; },
			createElement(tag) {
				return {
					tagName: String(tag).toUpperCase(),
					width: 0,
					height: 0,
					style: { setProperty() {} },
					getContext() { return paint; }
				};
			}
		},
		location: location,
		history: {
			replaceState(state, title, href) {
				const url = new URL(href, location.href);
				location.href = url.href;
				location.search = url.search;
				location.hash = url.hash;
			}
		},
		navigator: options.clipboard === false ? {} : { clipboard: clipboard },
		URLSearchParams: URLSearchParams,
		innerWidth: 1280,
		innerHeight: 800,
		devicePixelRatio: 1
	};
	if (options.storage) {
		const data = options.storage;
		globals.localStorage = {
			getItem(key) { return Object.hasOwn(data, key) ? data[key] : null; },
			setItem(key, value) { data[key] = String(value); },
			removeItem(key) { delete data[key]; }
		};
	}
	/* an ordinary global object, as in a browser: a contextified sandbox answers
	 * every global read (Math, the page's own top-level functions) through an
	 * interceptor, which ran a career boot in 27 s instead of 3 s */
	const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
	Object.assign(context, globals, options.globals);
	context.window = context;
	if (typeof options.random === 'function') {
		context.__testRandom = options.random;
		vm.runInContext('Math.random = __testRandom; delete __testRandom;', context);
	}
	/* the page draws helper aims, roster spawns and new seeds from Math.random;
	 * pin it so every run of the same page plays the same random presses */
	if (typeof options.random !== 'function') {
		vm.runInContext('let rngState = 2026;' +
			'Math.random = function () {' +
			'rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;' +
			'return rngState / 4294967296;' +
			'};', context, { filename: 'dom-stub-rng.js' });
	}
	SCRIPTS.forEach((file, i) => vm.runInContext(SOURCES[i], context, { filename: file }));

	/* 0.7.47 WS4: a career whose opening seat search is still planning has no
	 * career record yet, so panels crash and shots refuse. Drain it with the
	 * planning-only driver (no game step) so the clock is not advanced ahead
	 * of a fresh replay, then a loaded career page always presents a started run. */
	vm.runInContext('GravityScene.drainCareerPlanning()', context);

	function fire(listeners, type, event) {
		for (const fn of listeners[type] || []) fn(event);
	}

	return Object.assign(env, {
		context,
		elements,
		calls,
		fireWindow(type, event) { fire(windowListeners, type, event); },
		fireElement(element, type, event) { fire(element.listeners, type, event || {}); },
		click(id) {
			fire(elements.get(id).listeners, 'click', {});
			/* 0.7.47 WS4: a restart/roster click can enter the planning state;
			 * the real page resolves it on the next animation frame, so drain
			 * it here (planning-only, no game step) before the caller reads state */
			vm.runInContext('GravityScene.drainCareerPlanning()', context);
		},
		/* change event for radios/checkboxes and input event for ranges, like a user edit */
		choose(id) {
			const element = elements.get(id);
			element.checked = true;
			fire(element.listeners, 'change', {});
		},
		toggle(id) {
			const element = elements.get(id);
			element.checked = !element.checked;
			fire(element.listeners, 'change', {});
		},
		setValue(id, value) {
			const element = elements.get(id);
			element.value = String(value);
			fire(element.listeners, 'input', {});
		},
		setHash(hash) {
			location.hash = hash;
			location.href = PAGE_URL + (location.search || '') + hash;
			fire(windowListeners, 'hashchange', {});
		},
		setSearch(search) {
			location.search = search;
			location.href = PAGE_URL + search + (location.hash || '');
		},
		planetScreen(index) {
			const view = context.OrbitScene.view;
			const sim = context.OrbitScene.sim;
			return { x: sim.planetX[index] * view.scale + view.offX, y: sim.planetY[index] * view.scale + view.offY };
		},
		/* YOU's ship, or a hand-flown rival's when its sim is passed */
		shipScreen(sim = context.GravityScene.sim) {
			const view = context.OrbitScene.view;
			return { x: sim.cargo.x * view.scale + view.offX, y: sim.cargo.y * view.scale + view.offY };
		},
		/* a real pointer drag from a planet to the grip of (angle, speed); the
		 * grip uses the same pad ceiling the page maps the drag range onto */
		dragAim(planet, angle, speed) {
			const origin = env.planetScreen(planet);
			const canvas = elements.get('c');
			const scene = context.GravityScene;
			const reach = scene.sim.gripLength(speed, scene.speedCeiling(planet)) *
				context.OrbitScene.view.scale;
			const gripX = origin.x + Math.cos(angle) * reach;
			const gripY = origin.y + Math.sin(angle) * reach;
			fire(windowListeners, 'pointerdown', { button: 0, clientX: origin.x, clientY: origin.y, target: canvas, shiftKey: false });
			fire(windowListeners, 'pointermove', { clientX: gripX, clientY: gripY, target: canvas, shiftKey: false });
			fire(windowListeners, 'pointerup', { clientX: gripX, clientY: gripY, target: canvas, shiftKey: false });
		},
		dragBurn(angle, dv, sim = context.GravityScene.sim) {
			const origin = env.shipScreen(sim);
			const canvas = elements.get('c');
			const reach = sim.gripLength(dv, sim.burnLimit(), 0) * context.OrbitScene.view.scale;
			const gripX = origin.x + Math.cos(angle) * reach;
			const gripY = origin.y + Math.sin(angle) * reach;
			fire(windowListeners, 'pointerdown', { button: 0, clientX: origin.x, clientY: origin.y, target: canvas, shiftKey: false });
			fire(windowListeners, 'pointermove', { clientX: gripX, clientY: gripY, target: canvas, shiftKey: false });
			fire(windowListeners, 'pointerup', { clientX: gripX, clientY: gripY, target: canvas, shiftKey: false });
		},
		/* stepMs: number, or function(frameIndex) for variable cadence */
		runFrames(count, stepMs) {
			for (let i = 0; i < count; i++) {
				now += typeof stepMs === 'function' ? stepMs(i) : stepMs || 16.7;
				const queue = rafQueue;
				rafQueue = [];
				for (const fn of queue) fn(now);
			}
			/* 0.7.47 WS4: a career whose opening seat search is still planning
			 * holds the run. Drain it with the planning-only driver so the
			 * clock is not advanced ahead of a fresh replay. */
			vm.runInContext('GravityScene.drainCareerPlanning()', context);
		},
		now() { return now; },
		advance(ms) { now += ms; }
	});
}

module.exports = { loadPage, mapSearch, SCRIPTS, PAGE_URL };
