// Opens the built plugin in a real Obsidian, on a vault made for it: npm run smoke
// By hand only, it needs Obsidian. OBSIDIAN: another program. OBSIDIAN_ASAR: another version, an obsidian-x.y.z.asar file.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { HEAT, makeVault } from './vault.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PROGRAMS = { win32: join(process.env.LOCALAPPDATA ?? '', 'Programs/Obsidian/Obsidian.exe'), darwin: '/Applications/Obsidian.app/Contents/MacOS/Obsidian' };
const PROGRAM = process.env.OBSIDIAN ?? PROGRAMS[process.platform] ?? 'obsidian';
const ID = 'seen-and-noted';
const TABS = ['library', 'tonight', 'upcoming', 'journal', 'lists', 'games', 'statistics'];
// Without a network, asking for the details of a title fails and it is expected
const EXPECTED = /net::ERR_|Failed to load resource/;
// Obsidian says it now and then when a note changes on a busy computer, with an empty plugin too
const NOT_OURS = 'illegal access';

const wait = time => new Promise(resolve => { setTimeout(resolve, time); });
async function until(what, check, time = 15_000) {
	const end = Date.now() + time;
	for (;;) {
		const found = await check().catch(() => null);
		if (found) return found;
		if (Date.now() > end) throw new Error(`Never happened: ${what}`);
		await wait(150);
	}
}
const freePort = () => new Promise(resolve => {
	const server = createServer().listen(0, '127.0.0.1', () => {
		const { port } = server.address();
		server.close(() => resolve(port));
	});
});

const folder = mkdtempSync(join(tmpdir(), 'seen-and-noted-smoke-'));
const vault = join(folder, 'vault'), profile = join(folder, 'profile');
const errors = [];
let app, browser, failed = 0;

async function check(name, test) {
	const start = Date.now();
	try {
		const detail = await test();
		const found = errors.splice(0);
		if (found.length > 0) throw new Error(found.join('\n'));
		console.log(`  ✓ ${name}${typeof detail === 'string' ? ` (${detail})` : ''} ${Date.now() - start} ms`);
	} catch (error) {
		failed++;
		errors.length = 0;
		console.log(`  ✗ ${name}\n    ${String(error.message).split('\n').slice(0, 6).join('\n    ')}`);
	}
}

// Obsidian makes its page again for another language and for the mobile mode
const watched = new WeakSet();
const pageOf = () => until('Obsidian is open', async () => {
	for (const page of browser.contexts()[0].pages()) {
		const isReady = await Promise.race([page.evaluate(() => window.app?.workspace?.layoutReady === true).catch(() => false), wait(1000)]);
		if (!isReady) continue;
		if (!watched.has(page)) {
			watched.add(page);
			page.on('pageerror', error => { if (error.message !== NOT_OURS) errors.push(error.stack || error.message); });
			page.on('console', message => { if (message.type() === 'error' && !EXPECTED.test(message.text())) errors.push(`${message.text()} ${message.location().url}:${message.location().lineNumber}`); });
		}
		return page;
	}
	return null;
}, 40_000);
const loaded = page => until('the plugin is loaded', () => page.evaluate(id => app.plugins.plugins[id]?._loaded && app.commands.findCommand(`${id}:insert-widget`) !== undefined, ID));
const run = (page, command) => page.evaluate(id => app.commands.executeCommandById(id), `${ID}:${command}`);
const file = name => readFileSync(join(vault, name), 'utf8');

async function walk(page, isMobile) {
	await check('the library shows the three titles', async () => {
		await run(page, 'open');
		await until('three posters', () => page.evaluate(() => {
			const text = app.workspace.getLeavesOfType('seen-and-noted-library')[0]?.view.contentEl.innerText ?? '';
			return ['Heat', 'Ran', 'Dark'].every(title => text.includes(title));
		}));
	});
	await check('every tab opens', async () => {
		for (const tab of TABS) {
			await run(page, tab === 'journal' ? tab : `open-${tab}`);
			await until(`something in ${tab}`, () => page.evaluate(() => app.workspace.getLeavesOfType('seen-and-noted-library')[0]?.view.contentEl.innerText.trim().length > 40));
			await wait(150);
		}
	});
	await check('nothing is wider than the screen', async () => {
		const wide = await page.evaluate(() => { const { scrollWidth, clientWidth } = app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl; return scrollWidth - clientWidth; });
		if (wide > 1) throw new Error(`${wide} px too wide`);
	});
	await check('the link of a title opens its sheet', async () => {
		await page.evaluate(id => app.workspace.protocolHandler.handlers.get(id)({ action: id, open: 'movie-949' }), ID);
		await until('the sheet of Heat', () => page.evaluate(() => document.querySelector('.seen-and-noted-sheet')?.innerText.includes('Heat')));
		await page.keyboard.press('Escape');
		await until('the sheet is closed', () => page.evaluate(() => !document.querySelector('.seen-and-noted-sheet')));
	});
	await check('a widget in a note and a base', async () => {
		const open = path => page.evaluate(async path => { await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(path), { state: { mode: 'preview' } }); }, path);
		await open('Widget.md');
		await until('the widget', () => page.evaluate(() => document.querySelector('.markdown-preview-view .block-language-seen-and-noted')?.innerText.includes('Ran')));
		await open('Posters.base');
		await until('the posters of the base', () => page.evaluate(() => app.workspace.getLeavesOfType('bases')[0]?.view.containerEl.innerText.includes('Dark')));
	});
	await check('the side panel', async () => {
		await run(page, 'open-sidebar');
		await until('the panel', () => page.evaluate(() => app.workspace.getLeavesOfType('seen-and-noted-side')[0]?.view.contentEl.innerText.trim().length > 0));
	});
	await check('the settings', async () => {
		await page.evaluate(id => { app.setting.open(); app.setting.openTabById(id); }, ID);
		await until('its page', () => page.evaluate(() => app.setting.activeTab?.id === 'seen-and-noted' && app.setting.activeTab.containerEl.innerText.length > 200));
		await page.evaluate(() => app.setting.close());
	});
	await check('a rating is written and undone after the plugin was closed', async () => {
		const before = file(HEAT);
		await page.evaluate(async ([id, path]) => { const plugin = app.plugins.plugins[id].module; await plugin.setRating(plugin.library.at(path), 2); }, [ID, HEAT]);
		await until('the rating in the note', async () => file(HEAT) !== before);
		if (file(HEAT) !== before.replace('Rating: 4', 'Rating: 2').replace('watched: [2026-01-10]', 'watched:\n  - 2026-01-10').replace('tags: [tvtracker]', 'tags:\n  - tvtracker')) throw new Error(`More than the rating has changed:\n${file(HEAT)}`);
		const rated = file(HEAT);
		await page.evaluate(id => app.plugins.disablePlugin(id), ID);
		await page.evaluate(id => app.plugins.enablePlugin(id), ID);
		await loaded(page);
		await run(page, 'undo');
		await until('the rating it had', async () => file(HEAT) === rated.replace('Rating: 2', 'Rating: 4'));
	});
	await check('turned off, nothing is left', async () => {
		const left = await page.evaluate(async id => {
			await app.plugins.disablePlugin(id);
			const commands = Object.keys(app.commands.commands).filter(name => name.startsWith(`${id}:`));
			const icons = app.workspace.leftRibbon.items.filter(item => item.id.startsWith(`${id}:`) && item.buttonEl?.isConnected).map(item => item.id);
			const sheets = document.querySelectorAll('.seen-and-noted-sheet, .seen-and-noted-notice').length;
			return { commands, icons, sheets };
		}, ID);
		if (left.commands.length + left.icons.length + left.sheets > 0) throw new Error(JSON.stringify(left));
		await page.evaluate(id => app.plugins.enablePlugin(id), ID);
		await loaded(page);
	});
	if (!isMobile) await check('how long onload takes', async () => {
		const times = await page.evaluate(async id => {
			const plugin = app.plugins.plugins[id], times = [];
			for (let i = 0; i < 9; i++) {
				plugin.unload();
				const start = performance.now();
				await plugin.load();
				times.push(performance.now() - start);
			}
			return times.sort((a, b) => a - b);
		}, ID);
		return `median ${times[4].toFixed(1)} ms, from ${times[0].toFixed(1)} to ${times[8].toFixed(1)}`;
	});
}

try {
	if (!existsSync(join(ROOT, 'main.js'))) throw new Error('main.js is missing: npm run build first');
	mkdirSync(profile);
	makeVault(vault, ROOT);
	const asar = process.env.OBSIDIAN_ASAR;
	if (asar) cpSync(asar, join(profile, basename(asar)));
	writeFileSync(join(profile, 'obsidian.json'), JSON.stringify({ updateDisabled: true, vaults: { aaaaaaaaaaaaaaaa: { path: vault, ts: 1, open: true } } }));
	const port = await freePort();
	app = spawn(PROGRAM, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'], { stdio: 'ignore' });
	app.on('error', error => { console.error(`Obsidian cannot be opened (${PROGRAM}): ${error.message}`); process.exit(1); });
	browser = await until('Obsidian answers', () => chromium.connectOverCDP(`http://127.0.0.1:${port}`), 30_000);
	console.log(`main.js: ${statSync(join(ROOT, 'main.js')).size} bytes`);

	for (const language of ['en', 'fr']) {
		let page = await pageOf();
		await page.evaluate(language => { localStorage.setItem('language', language); setTimeout(() => location.reload(), 50); }, language);
		await wait(1500);
		page = await pageOf();
		// What the button "Trust author and enable plugins" does
		await page.evaluate(() => { document.querySelectorAll('.modal-container').forEach(element => element.remove()); return app.plugins.setEnable(true); });
		await page.setViewportSize({ width: 1280, height: 800 });
		await loaded(page);
		console.log(`\nObsidian ${await page.evaluate(() => document.title.split(' ').pop())}, ${language}`);
		await walk(page, false);
		await page.evaluate(() => { setTimeout(() => app.emulateMobile(true), 50); });
		await wait(1500);
		page = await pageOf();
		await page.setViewportSize({ width: 390, height: 800 });
		await loaded(page);
		console.log(`\n${language}, simulated phone`);
		await walk(page, true);
		await page.evaluate(() => { setTimeout(() => app.emulateMobile(false), 50); });
		await wait(1500);
	}
} catch (error) {
	failed++;
	console.error(error);
} finally {
	const session = await browser?.newBrowserCDPSession().catch(() => null);
	await session?.send('Browser.close').catch(() => {});
	await wait(1500);
	app?.kill();
	rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
console.log(failed > 0 ? `\n${failed} failed` : '\nAll good');
process.exit(failed > 0 ? 1 : 0);
