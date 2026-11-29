/* Headless page check for drafts/prototype/debris-wear.html: prints the page's
 * own checks (WebGL2 context, shader compile/link, GPU-vs-JS law probe,
 * readback health), runs 600 s and saves a screenshot. Software GL
 * (SwiftShader) only proves the shaders compile and run; judge pixels and
 * speed in a real browser. Not in run_fast: needs Chromium from npm, installed
 * outside the repo (findings-pitfalls-skills.md, "headless browser"):
 *
 *	cd /tmp && npm i @sparticuz/chromium puppeteer-core
 *	CHROMIUM_DIR=/tmp node experiments/debris_wear_browser_check.mjs [?query] [out.png]
 *
 * `?glGrid=200` keeps the SwiftShader run short (~15 s for 600 steps). */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const dir = process.env.CHROMIUM_DIR || '/tmp';
/* Packages live outside the repo, so resolve their ESM entry by hand. */
async function load(name) {
	const base = path.join(dir, 'node_modules', name);
	const pkg = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8'));
	const entry = pkg.exports ? pkg.exports['.'].import || pkg.exports['.'].default : pkg.main;
	return import(pathToFileURL(path.join(base, entry)).href);
}
const chromiumModule = await load('@sparticuz/chromium');
const chromium = chromiumModule.default;
const puppeteer = (await load('puppeteer-core')).default;
await chromiumModule.inflate(path.join(dir, 'node_modules/@sparticuz/chromium/bin/al2023.tar.br'));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const query = process.argv[2] || '';
const shot = process.argv[3] || '/tmp/debris-wear.png';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await puppeteer.launch({
	executablePath: await chromium.executablePath(),
	args: [...chromium.args, '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
	headless: 'shell', defaultViewport: { width: 1700, height: 1300, deviceScaleFactor: 1 },
	env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023/lib' }
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(pathToFileURL(path.join(root, 'drafts/prototype/debris-wear.html')).href + query);
await sleep(1000);
await page.evaluate(() => document.getElementById('warm').click());
await sleep(300);
const checks = await page.evaluate(() => DebrisPage.checks().map(c => ({ ok: c.ok, level: c.level, line: c.name + (c.info ? ' — ' + c.info : '') })));
for (const c of checks) console.log((c.level === 'info' ? '·' : c.ok ? '✓' : c.level === 'warn' ? '!' : '✗') + ' ' + c.line);
await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
await page.screenshot({ path: shot });
console.log('screenshot', shot);
await browser.close();
const failed = checks.filter(c => !c.ok && c.level !== 'warn' && c.level !== 'info');
for (const e of errors) console.log('page error:', e);
if (failed.length || errors.length) process.exit(1);
