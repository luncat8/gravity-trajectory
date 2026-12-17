/* Clipboard helper with textarea fallback for file:// and strict contexts.
 * Adapted from luncat8/gpu-browser-tests.html.
 */
(function (root) {
	'use strict';

	async function copyText(text) {
		const value = String(text === undefined ? '' : text);
		if (typeof navigator !== 'undefined' && navigator.clipboard &&
			typeof navigator.clipboard.writeText === 'function') {
			try {
				await navigator.clipboard.writeText(value);
				return true;
			} catch (err) {
				/* Fall through to execCommand fallback. */
			}
		}
		if (typeof document === 'undefined' || !document.body) return false;
		const area = document.createElement('textarea');
		area.value = value;
		area.setAttribute('readonly', '');
		area.style.position = 'fixed';
		area.style.top = '-9999px';
		area.style.left = '-9999px';
		area.style.opacity = '0';
		document.body.appendChild(area);
		area.focus();
		area.select();
		area.setSelectionRange(0, value.length);
		let ok = false;
		try {
			ok = Boolean(document.execCommand && document.execCommand('copy'));
		} catch (err) {
			ok = false;
		}
		document.body.removeChild(area);
		return ok;
	}

	const ClipboardHelper = Object.freeze({ copyText });
	if (typeof module !== 'undefined' && module.exports) module.exports = ClipboardHelper;
	else root.ClipboardHelper = ClipboardHelper;
})(typeof globalThis !== 'undefined' ? globalThis : this);
