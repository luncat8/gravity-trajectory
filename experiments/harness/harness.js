/* Interactive real-browser GPU test harness (PASS/FAIL, log, screenshots, /__evidence).
 * Adapted from luncat8/gpu-browser-tests.html.
 */
(function (root) {
	'use strict';

	const EnvRef = typeof module !== 'undefined' && module.exports
		? require('./env.js')
		: root.Env;
	const ClipRef = typeof module !== 'undefined' && module.exports
		? null
		: root.ClipboardHelper;

	function slug(text, fallback) {
		const s = String(text || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
		return (s || fallback || 'item').slice(0, 48).replace(/-+$/, '') || (fallback || 'item');
	}

	function timerQuantumMs(samples) {
		if (typeof performance === 'undefined' || typeof performance.now !== 'function') return NaN;
		const limit = samples || 10000;
		let minDelta = Infinity;
		let prev = performance.now();
		for (let i = 0; i < limit; i++) {
			const cur = performance.now();
			const d = cur - prev;
			if (d > 0 && d < minDelta) minDelta = d;
			prev = cur;
		}
		return Number.isFinite(minDelta) ? minDelta : NaN;
	}

	function formatQuantum(ms) {
		if (!Number.isFinite(ms)) return 'n/a';
		if (ms < 0.01) return (ms * 1000).toFixed(1) + 'us';
		return ms.toFixed(ms < 0.1 ? 3 : 2) + 'ms';
	}

	function isolationLine() {
		const coi = typeof crossOriginIsolated === 'boolean' ? crossOriginIsolated : false;
		const q = timerQuantumMs();
		return 'isolation: crossOriginIsolated=' + coi + ' | timerQuantum=' + formatQuantum(q) +
			(coi ? '' : ' (run via experiments/run_webgl-smoke.py for COOP/COEP)');
	}

	function analyzePixels(rgba, width, height) {
		const count = Math.max(0, (width | 0) * (height | 0));
		if (!rgba || count === 0 || rgba.length < count * 4) {
			return { count: 0, nonZero: 0, opaque: 0, transparent: 0, meanRgb: [0, 0, 0], maxRgb: [0, 0, 0], meanAlpha: 0, minAlpha: 0, maxAlpha: 0 };
		}
		let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
		let maxR = 0, maxG = 0, maxB = 0, maxA = 0, minA = 255;
		let nonZero = 0, opaque = 0, transparent = 0;
		for (let i = 0, p = 0; i < count; i++, p += 4) {
			const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2], a = rgba[p + 3];
			sumR += r; sumG += g; sumB += b; sumA += a;
			if (r > maxR) maxR = r;
			if (g > maxG) maxG = g;
			if (b > maxB) maxB = b;
			if (a > maxA) maxA = a;
			if (a < minA) minA = a;
			if (r || g || b || a) nonZero++;
			if (a === 255) opaque++;
			if (a === 0) transparent++;
		}
		return {
			count,
			nonZero,
			opaque,
			transparent,
			meanRgb: [sumR / count, sumG / count, sumB / count],
			maxRgb: [maxR, maxG, maxB],
			meanAlpha: sumA / count,
			minAlpha: minA,
			maxAlpha: maxA
		};
	}

	function diffPixels(a, b, opts) {
		const o = opts || {};
		const tol = o.tolerance === undefined ? 0 : o.tolerance;
		const len = Math.min(a ? a.length : 0, b ? b.length : 0);
		const pixels = Math.floor(len / 4);
		if (pixels === 0) return { pixels: 0, maxDiff: 0, meanDiff: 0, overTol: 0, overFrac: 0 };
		let maxDiff = 0;
		let sumDiff = 0;
		let overTol = 0;
		for (let i = 0; i < pixels; i++) {
			const p = i * 4;
			const dr = Math.abs(a[p] - b[p]);
			const dg = Math.abs(a[p + 1] - b[p + 1]);
			const db = Math.abs(a[p + 2] - b[p + 2]);
			const da = o.ignoreAlpha ? 0 : Math.abs(a[p + 3] - b[p + 3]);
			const d = Math.max(dr, dg, db, da);
			if (d > maxDiff) maxDiff = d;
			sumDiff += (dr + dg + db + (o.ignoreAlpha ? 0 : da)) / (o.ignoreAlpha ? 3 : 4);
			if (d > tol) overTol++;
		}
		return { pixels, maxDiff, meanDiff: sumDiff / pixels, overTol, overFrac: overTol / pixels };
	}

	function frameToCanvas(frame) {
		if (frame.canvas) return frame.canvas;
		const c = document.createElement('canvas');
		c.width = frame.width;
		c.height = frame.height;
		const ctx = c.getContext('2d');
		const data = frame.rgba instanceof Uint8ClampedArray
			? new Uint8ClampedArray(frame.rgba)
			: new Uint8ClampedArray(frame.rgba.buffer, frame.rgba.byteOffset, frame.width * frame.height * 4);
		ctx.putImageData(new ImageData(data, frame.width, frame.height), 0, 0);
		return c;
	}

	function cloneCanvas(src, bg) {
		const c = document.createElement('canvas');
		c.width = src.width;
		c.height = src.height;
		const ctx = c.getContext('2d');
		if (bg) {
			ctx.fillStyle = bg;
			ctx.fillRect(0, 0, c.width, c.height);
		}
		ctx.drawImage(src, 0, 0);
		return c;
	}

	function encodeCanvas(canvas) {
		let mime = 'image/webp';
		let url = '';
		try {
			url = canvas.toDataURL('image/webp', 0.92);
			if (!url.startsWith('data:image/webp;base64,')) throw new Error('webp unsupported');
		} catch (err) {
			mime = 'image/png';
			url = canvas.toDataURL('image/png');
		}
		const comma = url.indexOf(',');
		return { mime, data: comma >= 0 ? url.slice(comma + 1) : '' };
	}

	function collectEvidenceFrames(frames) {
		const out = [];
		for (let i = 0; i < frames.length; i++) {
			const f = frames[i];
			const c = frameToCanvas(f);
			const encoded = encodeCanvas(c);
			if (encoded.data) out.push({ label: slug(f.label, 'frame-' + (i + 1)), mime: encoded.mime, data: encoded.data });
		}
		return out;
	}

	function triggerDownload(blob, filename) {
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	function captureErrors(onError) {
		const list = [];
		function push(source, message) {
			const text = source + ': ' + String(message || 'unknown error');
			list.push(text);
			if (onError) onError(text);
		}
		const origConsoleError = typeof console !== 'undefined' && console.error ? console.error : null;
		if (origConsoleError) {
			console.error = function () {
				const msg = Array.prototype.map.call(arguments, a => (a && a.message) ? a.message : String(a)).join(' ');
				push('console.error', msg);
				return origConsoleError.apply(console, arguments);
			};
		}
		const onWinError = typeof window !== 'undefined' ? ev => {
			push('window.error', ev && (ev.message || (ev.error && ev.error.message)) || 'script error');
		} : null;
		const onRejection = typeof window !== 'undefined' ? ev => {
			const reason = ev && ev.reason;
			push('unhandledrejection', reason && reason.message ? reason.message : String(reason));
		} : null;
		if (typeof window !== 'undefined' && window.addEventListener) {
			window.addEventListener('error', onWinError);
			window.addEventListener('unhandledrejection', onRejection);
		}
		return {
			errors: list,
			drain() {
				const copy = list.slice();
				list.length = 0;
				return copy;
			},
			stop() {
				if (origConsoleError) console.error = origConsoleError;
				if (typeof window !== 'undefined' && window.removeEventListener) {
					window.removeEventListener('error', onWinError);
					window.removeEventListener('unhandledrejection', onRejection);
				}
			}
		};
	}

	async function runSuite(suite, hooks) {
		const h = hooks || {};
		const lines = [];
		const frames = [];
		const checks = [];
		let failures = 0;
		const started = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
		function log(msg) {
			const stamp = EnvRef ? EnvRef.stamp() : '';
			const line = (stamp ? stamp + ' ' : '') + msg;
			lines.push(line);
			if (h.onLog) h.onLog(line);
		}
		const ctx = {
			log,
			assert(cond, label, detail) {
				const ok = Boolean(cond);
				checks.push({ ok, label, detail: detail || '' });
				if (!ok) {
					failures++;
					log('  FAIL ' + label + (detail ? ' — ' + detail : ''));
				} else {
					log('  OK   ' + label + (detail ? ' (' + detail + ')' : ''));
				}
				return ok;
			},
			addFrame(frame) {
				frames.push(frame);
				if (h.onFrame) h.onFrame(frame);
			},
			captureCanvas(label, canvas, caption, bg) {
				const frame = { label, canvas: cloneCanvas(canvas, bg), width: canvas.width, height: canvas.height, caption: caption || '' };
				frames.push(frame);
				if (h.onFrame) h.onFrame(frame);
				return frame;
			},
			analyzePixels,
			diffPixels
		};
		let threw = null;
		log('=== suite: ' + suite.id + (suite.label && suite.label !== suite.id ? ' (' + suite.label + ')' : '') + ' ===');
		try {
			await suite.run(ctx);
		} catch (err) {
			threw = err;
			failures++;
			log('  FAIL uncaught exception — ' + (err && err.stack ? err.stack : String(err)));
		}
		const elapsedMs = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - started;
		const passed = failures === 0;
		log('--- ' + suite.id + ': ' + (passed ? 'PASS' : 'FAIL') + ' (' + checks.filter(c => c.ok).length + '/' + checks.length + ' checks, ' + elapsedMs.toFixed(1) + ' ms) ---');
		return { id: suite.id, passed, failures, checks, elapsedMs, lines, frames, threw };
	}

	function renderThumbnails(container, frames, prefix) {
		container.innerHTML = '';
		for (let i = 0; i < frames.length; i++) {
			const f = frames[i];
			const card = document.createElement('figure');
			card.className = 'thumbCard';
			const src = frameToCanvas(f);
			const disp = cloneCanvas(src);
			disp.className = 'thumbCanvas';
			disp.title = 'Click to download PNG';
			const idx = i + 1;
			disp.addEventListener('click', () => {
				const stamp = EnvRef ? EnvRef.fileStamp() : 'frame';
				const name = slug(prefix, 'shot') + '-' + stamp + '-' + String(idx).padStart(2, '0') + '-' + slug(f.label, 'frame') + '.png';
				src.toBlob(blob => { if (blob) triggerDownload(blob, name); }, 'image/png');
			});
			const cap = document.createElement('figcaption');
			cap.className = 'thumbCap';
			cap.textContent = String(idx).padStart(2, '0') + ' ' + f.label + ' (' + src.width + 'x' + src.height + ')' +
				(f.caption ? ' — ' + f.caption : '');
			card.appendChild(disp);
			card.appendChild(cap);
			container.appendChild(card);
		}
	}

	function mount(config) {
		const prefix = slug(config.name || 'webgl-smoke', 'webgl-smoke');
		const suites = config.suites || [];
		const bannerEl = config.bannerEl;
		const statusEl = config.statusEl;
		const logEl = config.logEl;
		const thumbsEl = config.thumbsEl;
		const buttonsEl = config.buttonsEl;
		const actionsEl = config.actionsEl;

		const state = { running: false, lines: [], frames: [], report: null };
		const isHttp = typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:');
		const suiteButtons = [];

		function appendLine(line) {
			state.lines.push(line);
			logEl.textContent = state.lines.join('\n');
			logEl.scrollTop = logEl.scrollHeight;
		}

		function setBanner(kind, text) {
			bannerEl.className = 'banner banner-' + kind;
			bannerEl.textContent = text;
		}

		function setLocked(locked) {
			for (let i = 0; i < suiteButtons.length; i++) suiteButtons[i].disabled = locked;
		}

		function logText() {
			return state.lines.join('\n') + (state.lines.length ? '\n' : '');
		}

		async function runSelected(ids) {
			if (state.running) return state.report;
			state.running = true;
			root.__done = false;
			root.__report = null;
			state.lines = [];
			state.frames = [];
			logEl.textContent = '';
			thumbsEl.innerHTML = '';
			setLocked(true);
			setBanner('running', 'RUNNING…');

			const started = performance.now();
			const ticker = setInterval(() => {
				statusEl.textContent = 'Running… ' + ((performance.now() - started) / 1000).toFixed(1) + 's';
			}, 100);

			const errCap = captureErrors(msg => appendLine((EnvRef ? EnvRef.stamp() + ' ' : '') + '  ERR  ' + msg));
			const headerLines = typeof config.header === 'function' ? await config.header() : [];
			for (let i = 0; i < headerLines.length; i++) {
				appendLine((EnvRef ? EnvRef.stamp() + ' ' : '') + headerLines[i]);
			}

			const results = [];
			for (let i = 0; i < ids.length; i++) {
				const suite = suites.find(s => s.id === ids[i]);
				if (!suite) continue;
				const res = await runSuite(suite, {
					onLog: appendLine,
					onFrame: f => {
						state.frames.push(f);
						renderThumbnails(thumbsEl, state.frames, prefix);
					}
				});
				const extraErrs = errCap.drain();
				if (extraErrs.length) {
					res.passed = false;
					res.failures += extraErrs.length;
					res.browserErrors = extraErrs;
					appendLine((EnvRef ? EnvRef.stamp() + ' ' : '') + '  FAIL captured ' + extraErrs.length + ' browser error(s) in ' + suite.id);
				}
				results.push(res);
			}
			errCap.stop();
			clearInterval(ticker);

			const totalMs = performance.now() - started;
			const passedCount = results.filter(r => r.passed).length;
			const allPassed = results.length > 0 && passedCount === results.length;
			const summary = 'SUMMARY: ' + (allPassed ? 'PASS' : 'FAIL') + ' | suites ' +
				passedCount + '/' + results.length + ' | frames ' + state.frames.length +
				' | elapsed ' + totalMs.toFixed(1) + ' ms';
			appendLine((EnvRef ? EnvRef.stamp() + ' ' : '') + summary);
			setBanner(allPassed ? 'pass' : 'fail', allPassed ? 'PASS' : 'FAIL');
			statusEl.textContent = passedCount + '/' + results.length + ' suites passed · ' +
				state.frames.length + ' frame(s) · ' + totalMs.toFixed(1) + ' ms';

			const report = {
				name: prefix,
				passed: allPassed,
				elapsedMs: totalMs,
				suites: results.map(r => ({
					id: r.id,
					passed: r.passed,
					failures: r.failures,
					checks: r.checks,
					elapsedMs: r.elapsedMs,
					browserErrors: r.browserErrors || []
				})),
				frameCount: state.frames.length,
				log: logText(),
				sendEvidence
			};
			state.report = report;
			state.running = false;
			setLocked(false);
			root.__report = report;
			root.__done = true;
			return report;
		}

		async function sendEvidence() {
			if (!isHttp) return { ok: false, error: 'requires HTTP server (experiments/run_webgl-smoke.py)' };
			const frames = collectEvidenceFrames(state.frames);
			const res = await fetch('/__evidence', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ prefix, log: logText(), frames })
			});
			const body = await res.json().catch(() => ({ ok: false, error: 'HTTP ' + res.status }));
			return body;
		}

		function makeBtn(label, cls, onClick) {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.className = 'btn' + (cls ? ' ' + cls : '');
			btn.textContent = label;
			btn.addEventListener('click', onClick);
			return btn;
		}

		const allIds = suites.map(s => s.id);
		const runAllBtn = makeBtn('Run all', 'btn-primary', () => runSelected(allIds));
		buttonsEl.appendChild(runAllBtn);
		suiteButtons.push(runAllBtn);
		for (let i = 0; i < suites.length; i++) {
			const s = suites[i];
			const btn = makeBtn(s.label || s.id, '', () => runSelected([s.id]));
			buttonsEl.appendChild(btn);
			suiteButtons.push(btn);
		}

		const copyBtn = makeBtn('Copy log', '', async () => {
			const ok = ClipRef ? await ClipRef.copyText(logText()) : false;
			statusEl.textContent = ok ? 'Log copied to clipboard.' : 'Clipboard copy unavailable.';
		});
		const saveLogBtn = makeBtn('Save log', '', () => {
			const name = prefix + '-' + (EnvRef ? EnvRef.fileStamp() : 'run') + '.log';
			triggerDownload(new Blob([logText()], { type: 'text/plain;charset=utf-8' }), name);
			statusEl.textContent = 'Downloaded ' + name;
		});
		const saveFramesBtn = makeBtn('Save screenshots', '', () => {
			if (!state.frames.length) {
				statusEl.textContent = 'No screenshots captured yet.';
				return;
			}
			const stamp = EnvRef ? EnvRef.fileStamp() : 'run';
			state.frames.forEach((f, idx) => {
				const src = frameToCanvas(f);
				const name = prefix + '-' + stamp + '-' + String(idx + 1).padStart(2, '0') + '-' + slug(f.label, 'frame') + '.png';
				src.toBlob(blob => { if (blob) triggerDownload(blob, name); }, 'image/png');
			});
			statusEl.textContent = 'Downloaded ' + state.frames.length + ' screenshot(s).';
		});
		actionsEl.appendChild(copyBtn);
		actionsEl.appendChild(saveLogBtn);
		actionsEl.appendChild(saveFramesBtn);

		if (isHttp) {
			const sendBtn = makeBtn('Send log & frames', '', async () => {
				sendBtn.disabled = true;
				statusEl.textContent = 'Saving evidence to experiments/logs/…';
				try {
					const out = await sendEvidence();
					statusEl.textContent = out.ok
						? 'Saved ' + out.log + ' (' + out.frames.length + ' frame(s))'
						: 'Save failed: ' + (out.error || 'unknown error');
				} catch (err) {
					statusEl.textContent = 'Save failed: ' + String(err && err.message || err);
				} finally {
					sendBtn.disabled = false;
				}
			});
			actionsEl.appendChild(sendBtn);
		}

		root.__ready = true;
		root.__done = false;
		root.__harness = { runSelected, sendEvidence };

		const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
		const autorun = params.get('autorun') !== '0';
		const req = params.get('run');
		if (req) {
			const chosen = req === 'all' ? allIds : req.split(',').map(s => s.trim()).filter(Boolean);
			if (chosen.length) setTimeout(() => runSelected(chosen), 30);
		} else if (autorun) {
			setTimeout(() => runSelected(allIds), 30);
		} else {
			setBanner('idle', 'READY');
			statusEl.textContent = 'Pick a suite to run.';
		}
		return { runSelected, sendEvidence };
	}

	const BrowserTest = Object.freeze({
		timerQuantumMs,
		formatQuantum,
		isolationLine,
		analyzePixels,
		diffPixels,
		collectEvidenceFrames,
		captureErrors,
		runSuite,
		renderThumbnails,
		mount
	});
	if (typeof module !== 'undefined' && module.exports) module.exports = BrowserTest;
	else root.BrowserTest = BrowserTest;
})(typeof globalThis !== 'undefined' ? globalThis : this);
