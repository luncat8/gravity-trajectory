/*
 * Photo deck: a postcard tab inside the orbital trade panel — trade and photo
 * share one fixed-size panel with two tabs — when the cargo enters a new planet
 * system or lands on a surface. Art is optional user-made files in photos/<kind>/
 * keyed by planet type; when a file is absent a CSS postcard of the same type
 * stands in, so the deck is complete before any art exists.
 *
 * The `auto-switch to photo` box (on by default) flips the panel to the photo
 * tab for the postcard's moment and back to trade after it; off, a postcard
 * waits in its tab until the player opens it.
 */
(function (root) {
	'use strict';

	/* OrbitWorld.planetType order: rock, terran, super, dwarf, mini, gas, ice */
	const SLUGS = ['rock', 'terran', 'super', 'dwarf', 'mini', 'gas', 'ice'];
	const LABELS = ['rock world', 'terran world', 'super-Earth', 'dwarf world',
		'mini world', 'gas giant', 'ice giant'];
	const SPACE_CAPTIONS = [
		'airless rock, craters sharp as new; the port lights are the only colour',
		'blue seas and white spiral storms — a good place to breathe',
		'a heavy super-Earth under a teal aurora, too much gravity by half',
		'a small grey world beneath a huge, close star',
		'a pebble of a world, barely three kilometres across',
		'banded gas with no ground anywhere below',
		'a pale ice giant and its bright rings, lit from behind'
	];
	const LANDED_CAPTIONS = [
		'a cargo pad on a dust plain, twin moons overhead',
		'grass, river haze, and a pad that has not been used for years',
		'basalt shore under crushing skies; the lander sits low',
		'a crater-rim base squeezed under a swollen sun',
		'standing on a world small enough to see both horizons',
		'air platform riding the cloud deck, engines holding station',
		'a platform on frozen methane, aurora overhead'
	];
	const KINDS = ['space', 'landed'];
	const CAPTIONS = [SPACE_CAPTIONS, LANDED_CAPTIONS];
	const CAREER_SCENES = {
		catapult: {
			kicker: 'career · launch', title: 'EM-catapult launch',
			caption: 'the rail releases a cargo ship into a gravity-led trajectory'
		},
		delivery: {
			kicker: 'career · contract complete', title: 'Cargo delivered',
			caption: 'a colony crew receives the shipment at the landing pad'
		},
		sport: {
			kicker: 'career · competition', title: 'Long trajectory',
			caption: 'a racing arc carried farther by gravity than by fuel'
		}
	};
	const CAREER_SLUGS = ['catapult', 'delivery', 'sport'];
	const VARIANTS = 3;
	const EXTS = ['jpg', 'png'];
	const HIDE_MS = 9000;
	const TOAST_MS = 2500;
	const COMPACT_W = 960;
	const COMPACT_H = 640;

	/* element refs; null until attach() finds the markup */
	const refs = { card: null, img: null, art: null, kicker: null, title: null,
		caption: null, close: null, body: null, empty: null, tradePane: null,
		tradeTab: null, photoTab: null, autoSwitch: null };
	let timer = 0;
	let pending = null;
	let pendingAt = 0;
	let loadingSrc = '';
	let loadedSrc = '';
	/* the deck put the player on the photo tab itself and owes a return */
	let autoFlipped = false;
	let hasContent = false;
	/* the money toast waiting for the open postcard to end */
	let toastPending = false;
	let toastKicker = '';
	let toastTitle = '';
	let toastText = '';

	function $(doc, id) {
		return doc.getElementById(id);
	}

	function clampType(type) {
		return type >= 0 && type < SLUGS.length ? type | 0 : 0;
	}

	function slugOf(type) {
		return SLUGS[clampType(type)];
	}

	function captionFor(kind, type) {
		return CAPTIONS[kind === 'landed' ? 1 : 0][clampType(type)];
	}

	function titleFor(planet, type) {
		return 'P' + (planet | 0) + ' · ' + LABELS[clampType(type)];
	}

	/* stable variant per planet, so the same world shows the same picture */
	function variantOf(planet) {
		const p = planet | 0;
		return 1 + ((p < 0 ? -p : p) % VARIANTS);
	}

	/*
	 * Candidate files, best first: a variant for this planet, then the plain
	 * type file, each as jpg then png. Missing files fall through on error.
	 */
	function candidates(kind, type, planet) {
		const dir = 'photos/' + KINDS[kind === 'landed' ? 1 : 0] + '/';
		const slug = slugOf(type);
		const variant = slug + '-' + variantOf(planet);
		const list = [];
		for (let i = 0; i < EXTS.length; i++) list.push(dir + variant + '.' + EXTS[i]);
		for (let i = 0; i < EXTS.length; i++) list.push(dir + slug + '.' + EXTS[i]);
		return list;
	}

	function careerCandidates(kind) {
		if (!CAREER_SCENES[kind]) return [];
		const list = [];
		for (let i = 0; i < EXTS.length; i++) list.push('photos/career/' + kind + '.' + EXTS[i]);
		return list;
	}

	function needsCompact(width, height) {
		return width < COMPACT_W || height < COMPACT_H;
	}

	function autoSwitchOn() {
		return !refs.autoSwitch || refs.autoSwitch.checked;
	}

	/* one panel, two tabs: the card (photo pane) shows only on its own tab */
	function setTab(which) {
		const photo = which === 'photo';
		if (refs.card) refs.card.hidden = !photo;
		if (refs.tradePane) refs.tradePane.hidden = photo;
		if (refs.tradeTab) {
			refs.tradeTab.classList.toggle('on', !photo);
			refs.tradeTab.setAttribute('aria-selected', photo ? 'false' : 'true');
		}
		if (refs.photoTab) {
			refs.photoTab.classList.toggle('on', photo);
			refs.photoTab.setAttribute('aria-selected', photo ? 'true' : 'false');
		}
		syncEmpty();
	}

	/* without a postcard the photo tab reads as an empty frame, not stale text */
	function syncEmpty() {
		if (!refs.card) return;
		const empty = !hasContent;
		if (refs.empty) refs.empty.hidden = !empty || refs.card.hidden;
		if (refs.body) refs.body.hidden = empty;
		if (empty) {
			if (refs.img) refs.img.hidden = true;
			if (refs.art) refs.art.hidden = true;
		}
	}

	function clearContent() {
		hasContent = false;
		pending = null;
		syncEmpty();
	}

	function startTimer(ms) {
		if (timer) clearTimeout(timer);
		timer = setTimeout(hide, ms);
	}

	function attach(doc) {
		refs.card = $(doc, 'photoCard');
		refs.img = $(doc, 'photoImg');
		refs.art = $(doc, 'photoArt');
		refs.kicker = $(doc, 'photoKicker');
		refs.title = $(doc, 'photoTitle');
		refs.caption = $(doc, 'photoCaption');
		refs.close = $(doc, 'photoClose');
		refs.body = $(doc, 'photoBody');
		refs.empty = $(doc, 'photoEmpty');
		refs.tradePane = $(doc, 'tradeBody');
		refs.tradeTab = $(doc, 'tradeTabBtn');
		refs.photoTab = $(doc, 'photoTabBtn');
		refs.autoSwitch = $(doc, 'photoAutoSwitch');
		if (!refs.card || !refs.img || !refs.art) return false;
		refs.img.addEventListener('load', onLoad);
		refs.img.addEventListener('error', onError);
		if (refs.close) refs.close.addEventListener('click', dismiss);
		if (refs.tradeTab) refs.tradeTab.addEventListener('click', () => setTab('trade'));
		if (refs.photoTab) refs.photoTab.addEventListener('click', () => setTab('photo'));
		if (refs.autoSwitch) refs.autoSwitch.addEventListener('change', () => {
			if (typeof saveSetting === 'function') saveSetting('photoAutoSwitch', refs.autoSwitch.checked);
		});
		syncEmpty();
		return true;
	}

	function onLoad() {
		loadedSrc = loadingSrc;
		if (!hasContent) return;
		refs.img.hidden = false;
		refs.art.hidden = true;
	}

	function onError() {
		if (!refs.img || !hasContent) return;
		refs.img.hidden = true;
		refs.art.hidden = false;
		if (pending) tryAt(pendingAt + 1);
	}

	/* a url that already loaded is shown without a second network/file request */
	function tryAt(index) {
		if (!pending || index >= pending.length) return;
		if (pending[index] === loadedSrc) {
			refs.img.hidden = false;
			refs.art.hidden = true;
			return;
		}
		pendingAt = index;
		loadingSrc = pending[index];
		refs.img.src = loadingSrc;
	}

	/* an open photo follows the viewport when the free space changes */
	function layout() {
		if (!refs.card || refs.card.hidden) return;
		refs.card.classList.toggle('compact',
			needsCompact(window.innerWidth, window.innerHeight));
	}

	/* end the postcard's moment: back to the trade tab, its content cleared */
	function hide() {
		if (timer) {
			clearTimeout(timer);
			timer = 0;
		}
		autoFlipped = false;
		if (refs.card && !refs.card.hidden) setTab('trade');
		clearContent();
		if (toastPending) {
			toastPending = false;
			showToast();
		}
	}

	/* the × button also drops a queued toast: a dismissal dismisses */
	function dismiss() {
		toastPending = false;
		hide();
	}

	/* the money toast: a text-only postcard, shorter stay, no art */
	function showToast() {
		refs.kicker.textContent = toastKicker;
		refs.title.textContent = toastTitle;
		refs.caption.textContent = toastText;
		refs.art.hidden = true;
		refs.img.hidden = true;
		pending = null;
		hasContent = true;
		syncEmpty();
		if (autoSwitchOn()) {
			setTab('photo');
			autoFlipped = true;
			startTimer(TOAST_MS);
		}
	}

	/*
	 * The postcard slot doubles as the money toast. A running postcard keeps its
	 * moment; the toast follows once it ends (a newer postcard then drops it).
	 * With auto-switch off the deck never interrupts: the ledger already settled
	 * the money, so the toast is dropped with the postcards.
	 */
	function toast(kicker, title, text) {
		if (!refs.card || !enabled || !autoSwitchOn()) return;
		toastKicker = kicker;
		toastTitle = title;
		toastText = text;
		if (autoFlipped) {
			toastPending = true;
			return;
		}
		showToast();
	}

	function openCard(artClass, sources) {
		toastPending = false;
		refs.art.className = artClass;
		refs.art.hidden = false;
		refs.img.hidden = true;
		pending = sources;
		pendingAt = 0;
		hasContent = true;
		syncEmpty();
		if (autoSwitchOn()) {
			setTab('photo');
			autoFlipped = true;
			startTimer(HIDE_MS);
		}
		tryAt(0);
	}

	/* off (lite profile): no card, no art request; a money toast only
	 * repeats what the ledger already settled, so nothing is lost */
	let enabled = true;
	function setEnabled(on) {
		enabled = Boolean(on);
		if (!enabled) dismiss();
	}

	function show(kind, type, planet) {
		if (!refs.card || !enabled) return;
		const landed = kind === 'landed';
		const cls = slugOf(type);
		refs.kicker.textContent = landed ? 'landed · surface' : 'from space · new system';
		refs.title.textContent = titleFor(planet, type);
		refs.caption.textContent = captionFor(kind, type);
		refs.img.alt = refs.title.textContent;
		openCard('photoArt ' + cls + (landed ? ' landed' : ''), candidates(kind, type, planet));
	}

	/* career art has scene keys, not planet types; one optional jpg/png per scene */
	function showCareer(kind) {
		const scene = CAREER_SCENES[kind];
		if (!refs.card || !enabled || !scene) return;
		refs.kicker.textContent = scene.kicker;
		refs.title.textContent = scene.title;
		refs.caption.textContent = scene.caption;
		refs.img.alt = scene.title;
		openCard('photoArt career ' + kind, careerCandidates(kind));
	}

	const PhotoDeck = {
		SLUGS, LABELS, CAREER_SLUGS, VARIANTS, TOAST_MS,
		slugOf, captionFor, titleFor, variantOf, candidates, careerCandidates, needsCompact,
		attach, show, showCareer, layout, hide, dismiss, toast, setEnabled, setTab,
		enabled: () => enabled,
		toastQueued: () => toastPending,
		visible: () => Boolean(refs.card) && !refs.card.hidden
	};

	if (typeof module !== 'undefined' && module.exports) module.exports = PhotoDeck;
	else {
		root.PhotoDeck = PhotoDeck;
		PhotoDeck.attach(root.document);
	}
})(typeof globalThis !== 'undefined' ? globalThis : this);
