/* Compact environment and timestamp formatting for real-browser GPU tests.
 * Adapted from luncat8/gpu-browser-tests.html.
 *
 * Conventions:
 *  - Log timestamps:      HH:MM:SS.mmm (local time)
 *  - Filename timestamps: YYYY-MM-DD-HH-MM-SS (local time)
 *  - Browser labels:      short name + major version (e.g. "Chrome 123"), never raw UA
 *  - GPU labels:          short class/vendor or vendor/arch (e.g. "hardware nvidia",
 *                         "nvidia/ampere", "software swiftshader"), never full model string
 */
(function (root) {
	'use strict';

	function pad(n, width) {
		return String(n).padStart(width || 2, '0');
	}

	function stamp(date) {
		const d = date instanceof Date ? date : new Date();
		return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' +
			pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3);
	}

	function fileStamp(date) {
		const d = date instanceof Date ? date : new Date();
		return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
			'-' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds());
	}

	function browser(uaInput) {
		const ua = uaInput !== undefined ? String(uaInput || '')
			: (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '');
		if (!ua) {
			if (typeof process !== 'undefined' && process.versions && process.versions.node) {
				const major = String(process.versions.node).split('.')[0];
				return 'Node ' + major;
			}
			return 'unknown';
		}
		const rules = [
			[/Edg(?:A|iOS)?\/(\d+)/, 'Edge'],
			[/OPR\/(\d+)/, 'Opera'],
			[/HeadlessChrome\/(\d+)/, 'Chrome'],
			[/Chrome\/(\d+)/, 'Chrome'],
			[/CriOS\/(\d+)/, 'Chrome'],
			[/Firefox\/(\d+)/, 'Firefox'],
			[/FxiOS\/(\d+)/, 'Firefox'],
			[/Version\/(\d+).*Safari\//, 'Safari']
		];
		for (let i = 0; i < rules.length; i++) {
			const match = ua.match(rules[i][0]);
			if (match) return rules[i][1] + ' ' + match[1];
		}
		return 'unknown';
	}

	function platform(uaInput) {
		const ua = uaInput !== undefined ? String(uaInput || '')
			: (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '');
		if (!ua) {
			if (typeof process !== 'undefined' && process.platform) {
				return process.platform + (process.arch ? ' ' + process.arch : '');
			}
			return 'unknown';
		}
		if (/Android/i.test(ua)) return 'android';
		if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
		if (/Windows/i.test(ua)) {
			if (/ARM64|aarch64/i.test(ua)) return 'win arm64';
			if (/Win64|WOW64|x86_64|x64/i.test(ua)) return 'win x86_64';
			return 'win';
		}
		if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
		if (/CrOS/i.test(ua)) return 'chromeos';
		if (/Linux/i.test(ua)) {
			if (/aarch64|arm64/i.test(ua)) return 'linux arm64';
			if (/x86_64|amd64|x64/i.test(ua)) return 'linux x86_64';
			return 'linux';
		}
		return 'unknown';
	}

	function cleanToken(text) {
		return String(text || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '');
	}

	function gpu(info) {
		if (!info) return 'none';
		if (typeof info === 'string') return info.trim() || 'none';
		const vendorRaw = String(info.vendor || '').toLowerCase();
		const rendererRaw = String(info.renderer || '').toLowerCase();
		const combined = vendorRaw + ' ' + rendererRaw;
		if (!combined.trim() && !info.architecture) return 'none';
		if (/swiftshader/.test(combined)) return 'software swiftshader';
		if (/llvmpipe/.test(combined)) return 'software llvmpipe';
		if (/softpipe/.test(combined)) return 'software softpipe';
		if (/lavapipe/.test(combined)) return 'software lavapipe';
		if (/microsoft basic render|warp/.test(combined)) return 'software warp';
		if (/software rasterizer|disabled software/.test(combined)) return 'software';
		let vendor = '';
		if (/nvidia|geforce|quadro|tesla|rtx|gtx/.test(combined)) vendor = 'nvidia';
		else if (/amd|ati |radeon|renoir|navi|polaris|vega/.test(combined)) vendor = 'amd';
		else if (/intel|iris|uhd graphics|arc\(tm\)|mesa intel/.test(combined)) vendor = 'intel';
		else if (/apple/.test(combined)) vendor = 'apple';
		else if (/qualcomm|adreno/.test(combined)) vendor = 'qualcomm';
		else if (/arm|mali/.test(combined)) vendor = 'arm';
		else if (/broadcom|videocore/.test(combined)) vendor = 'broadcom';
		const arch = cleanToken(info.architecture);
		if (info.isFallbackAdapter) return 'software' + (vendor ? ' ' + vendor : '');
		if (vendor && arch && arch !== vendor && arch.length <= 24) return vendor + '/' + arch;
		if (vendor) return 'hardware ' + vendor;
		if (arch && arch.length <= 24) return 'hardware ' + arch;
		return 'hardware unknown';
	}

	function line(opts) {
		const o = opts || {};
		const parts = [
			o.browser || browser(),
			o.platform || platform(),
			'gpu=' + (typeof o.gpu === 'string' ? o.gpu : gpu(o.gpu))
		];
		if (o.api) parts.push('api=' + o.api);
		if (o.width && o.height) parts.push('view=' + o.width + 'x' + o.height);
		else if (typeof window !== 'undefined' && window.innerWidth && window.innerHeight) {
			parts.push('view=' + window.innerWidth + 'x' + window.innerHeight);
		}
		if (o.dpr !== undefined) parts.push('dpr=' + o.dpr);
		else if (typeof window !== 'undefined' && window.devicePixelRatio) {
			parts.push('dpr=' + Number(window.devicePixelRatio).toFixed(2).replace(/\.00$/, ''));
		}
		if (o.isolated !== undefined) parts.push('coi=' + (o.isolated ? 'yes' : 'no'));
		if (o.timerQuantumMs !== undefined) parts.push('timer=' + o.timerQuantumMs);
		if (o.note) parts.push(o.note);
		return parts.join(' | ');
	}

	const Env = Object.freeze({ stamp, fileStamp, browser, platform, gpu, line });
	if (typeof module !== 'undefined' && module.exports) module.exports = Env;
	else root.Env = Env;
})(typeof globalThis !== 'undefined' ? globalThis : this);
