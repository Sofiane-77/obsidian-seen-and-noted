// Obsidian closed in the middle of an operation on notes, then opened again: « Undo » brings everything back.
// By hand like smoke.mjs, with the same OBSIDIAN and OBSIDIAN_ASAR: npm run smoke:interrupted
// While titles are changed at once, one of them gets a rating by hand: it must stay.
// One Obsidian for each way of closing and each operation. A part of them: node tests/smoke/interrupted.mjs kill merge
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { parse } from 'yaml';
import { HEAT, makeVault } from './vault.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PROGRAMS = { win32: join(process.env.LOCALAPPDATA ?? '', 'Programs/Obsidian/Obsidian.exe'), darwin: '/Applications/Obsidian.app/Contents/MacOS/Obsidian' };
const PROGRAM = process.env.OBSIDIAN ?? PROGRAMS[process.platform] ?? 'obsidian';
const ID = 'seen-and-noted';
// quit: closed the usual way. kill: the process dies. reload: the window is loaded again. mobile: the same on a
// simulated phone. plugin: only the plugin is turned off then on.
const HOWS = ['quit', 'kill', 'reload', 'mobile', 'plugin'];
const OPERATIONS = ['bulk', 'group', 'delete', 'import', 'merge'];
const AT_ONCE = 5;
// Where a rating is given by hand while the operation runs
const BY_HAND = ['bulk', 'group', 'import'];
const RATED = 'Films/Heat.md', RATING = 1.5;

const wait = time => new Promise(resolve => { setTimeout(resolve, time); });
async function until(what, check, time = 30_000) {
	const end = Date.now() + time;
	for (;;) {
		const found = await check().catch(() => null);
		if (found) return found;
		if (Date.now() > end) throw new Error(`Never happened: ${what}`);
		await wait(100);
	}
}
const freePort = () => new Promise(resolve => {
	const server = createServer().listen(0, '127.0.0.1', () => {
		const { port } = server.address();
		server.close(() => resolve(port));
	});
});

// What the notes say, not the way Obsidian writes their properties
function read(vault) {
	const names = readdirSync(vault, { recursive: true }).filter(name => name.endsWith('.md') && !name.startsWith('.')).sort();
	return Object.fromEntries(names.map(name => {
		const text = readFileSync(join(vault, name), 'utf8').replace(/\r/g, '');
		const [, head = '', body = text] = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text) ?? [];
		return [name, JSON.stringify([Object.entries(parse(head) ?? {}).sort(([a], [b]) => a.localeCompare(b)), body.trim()])];
	}));
}
const changed = (before, now) => Object.keys({ ...before, ...now }).filter(name => before[name] !== now[name]).length;

// Enough notes to be cut in the middle
function fill(vault, operation) {
	makeVault(vault, ROOT);
	const heat = readFileSync(join(vault, HEAT), 'utf8');
	const add = (name, text) => writeFileSync(join(vault, HEAT.replace(/[^/]+$/, `${name}.md`)), text);
	const copy = (id, title) => heat.replace(/949/g, String(id)).replace(/Heat/g, title);
	for (let i = 0; i < 30; i++) add(`Film ${i}`, copy(5000 + i, `Film ${i}`));
	if (operation !== 'merge') return;
	for (let i = 0; i < 25; i++) add(`Link ${i}`, 'See [[Film 1]]\n');
	add('Twin', copy(5001, 'Film 1'));
}

// Started in the page, slowed down so that it can be cut
async function start(page, operation) {
	await page.evaluate(([id, operation]) => {
		const plugin = app.plugins.plugins[id].module, all = plugin.library.all();
		const slow = () => new Promise(resolve => { setTimeout(resolve, 120); });
		const details = number => ({ id: number, title: `New ${number}`, original_title: `New ${number}`, release_date: '1999-01-01', runtime: 90, overview: '', genres: [], credits: { cast: [], crew: [] }, production_companies: [] });
		// There is no network
		plugin.tmdb = { details: async (_, number) => { await slow(); return details(number); }, noteDetails: async (_, number) => { await slow(); return details(number); } };
		const many = action => void plugin.bulkRunner.changeMany(all, count => `${count}`, async media => { await slow(); await action(media); });
		if (operation === 'bulk') void plugin.bulkRunner.bulk(all, 2, async () => { await slow(); return { Rating: 5 }; });
		if (operation === 'group') many(media => plugin.titles.setFavorite(media, true));
		if (operation === 'delete') many(media => plugin.titles.deleteTitle(media));
		if (operation === 'import') {
			const title = number => ({ type: 'Movie', tmdbId: number, imdbId: '', title: `New ${number}`, year: 1999, status: 'Watched', isWatched: true, rating: 3, comment: '', viewings: [], episodes: [], episodeNames: [], episodeNotes: [], parts: [], lists: [], extras: [], from: '', text: '', aliases: [], language: '' });
			void plugin.imports.importMatches({ matches: new Map(Array.from({ length: 40 }, (_, i) => [`movie-${9000 + i}`, { type: 'Movie', id: 9000 + i, title: title(9000 + i) }])), notFound: [], failed: [] }, {});
		}
		if (operation === 'merge') {
			const replace = plugin.library.notes.replaceLinks.bind(plugin.library.notes);
			plugin.library.notes.replaceLinks = async (...args) => { await slow(); return replace(...args); };
			app.commands.executeCommandById(`${id}:check-library`);
		}
	}, [ID, operation]);
	if (operation !== 'merge') return;
	// A merge is only started from its window
	const press = pattern => until(`a button ${pattern}`, () => page.evaluate(source => {
		const button = Array.from(document.querySelectorAll('.modal-container button')).findLast(element => new RegExp(source).test(element.textContent));
		button?.click();
		return !!button;
	}, pattern), 15_000);
	await press('^Merge these');
	await wait(800);
	await press('^Merge');
}

async function trial(how, operation) {
	const folder = mkdtempSync(join(tmpdir(), 'seen-and-noted-cut-'));
	const vault = join(folder, 'vault'), profile = join(folder, 'profile');
	let app, browser;
	const launch = async () => {
		const port = await freePort();
		app = spawn(PROGRAM, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'], { stdio: 'ignore' });
		browser = await until('Obsidian answers', () => chromium.connectOverCDP(`http://127.0.0.1:${port}`));
	};
	// Obsidian makes its page again when it is loaded again
	const pageOf = () => until('Obsidian is open', async () => {
		for (const page of browser.contexts()[0].pages()) {
			if (await Promise.race([page.evaluate(() => window.app?.workspace?.layoutReady === true).catch(() => false), wait(1000)])) return page;
		}
		return null;
	}, 60_000);
	const ready = page => until('the library', () => page.evaluate(id => app.plugins.plugins[id]?.module?.library.all().length >= 30, ID), 60_000);
	const trust = page => page.evaluate(() => { document.querySelectorAll('.modal-container').forEach(element => element.remove()); return app.plugins.setEnable(true); });
	try {
		mkdirSync(profile);
		fill(vault, operation);
		const before = read(vault);
		if (process.env.OBSIDIAN_ASAR) cpSync(process.env.OBSIDIAN_ASAR, join(profile, basename(process.env.OBSIDIAN_ASAR)));
		writeFileSync(join(profile, 'obsidian.json'), JSON.stringify({ updateDisabled: true, vaults: { aaaaaaaaaaaaaaaa: { path: vault, ts: 1, open: true } } }));
		await launch();
		let page = await pageOf();
		await page.evaluate(() => { localStorage.setItem('language', 'en'); setTimeout(() => location.reload(), 50); });
		await wait(1500);
		page = await pageOf();
		await trust(page);
		await ready(page);
		if (how === 'mobile') {
			await page.evaluate(() => { setTimeout(() => app.emulateMobile(true), 50); });
			await wait(2000);
			page = await pageOf();
			await ready(page);
		}
		await start(page, operation);
		await until('ten notes changed', async () => changed(before, read(vault)) >= 10, 60_000);
		const isRated = BY_HAND.includes(operation);
		if (isRated) {
			await page.evaluate(([id, path, rating]) => { const plugin = app.plugins.plugins[id].module; return plugin.titles.setRating(plugin.library.at(path), rating, true); }, [ID, RATED, RATING]);
			await wait(300);
		}
		if (how === 'kill' || how === 'quit') {
			if (how === 'kill') app.kill('SIGKILL');
			else await page.evaluate(() => { setTimeout(() => window.electron.remote.app.quit(), 0); });
			await wait(6000);
			await browser.close().catch(() => {});
			await launch();
			page = await pageOf();
			await trust(page);
		} else if (how === 'plugin') {
			await page.evaluate(async id => { await app.plugins.disablePlugin(id); await app.plugins.enablePlugin(id); }, ID);
		} else {
			await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
			await wait(3000);
			page = await pageOf();
		}
		await ready(page).catch(() => {});
		await wait(1500);
		const cut = changed(before, read(vault));
		// Turned off or closed slowly, the plugin had the time to keep the rating: it is the last change now, and the operation has its own button
		const isOlder = ['plugin', 'quit'].includes(how) && ['bulk', 'import'].includes(operation);
		await page.evaluate(([id, isOlder]) => { const { undoing } = app.plugins.plugins[id].module; return isOlder ? undoing.undoBulk() : undoing.undo(); }, [ID, isOlder]);
		await wait(2500);
		const now = read(vault);
		const left = changed(before, now);
		// The rating given by hand is the only difference that may stay
		const isKept = !isRated || now[join(RATED)].includes(`["Rating",${RATING}]`);
		return { isGood: cut > 0 && left === (isRated ? 1 : 0) && isKept, text: `changed when opened again: ${cut}, left after Undo: ${left}${isRated ? `, rating given by hand ${isKept ? 'kept' : 'LOST'}` : ''}` };
	} catch (error) {
		return { isGood: false, text: String(error.message).split('\n')[0] };
	} finally {
		const session = await browser?.newBrowserCDPSession().catch(() => null);
		await session?.send('Browser.close').catch(() => {});
		await wait(1500);
		app?.kill();
		rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
	}
}

if (!existsSync(join(ROOT, 'main.js'))) throw new Error('main.js is missing: npm run build first');
const [onlyHow, onlyOperation] = process.argv.slice(2);
const trials = HOWS.filter(how => !onlyHow || how === onlyHow).flatMap(how => OPERATIONS.filter(name => !onlyOperation || name === onlyOperation).map(operation => [how, operation]));
let next = 0, good = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
	while (next < trials.length) {
		const [how, operation] = trials[next++];
		const { isGood, text } = await trial(how, operation);
		if (isGood) good++;
		console.log(`${isGood ? '✓' : '✗'} ${how} ${operation} | ${text}`);
	}
}));
console.log(`\n${good} of ${trials.length}`);
process.exit(good === trials.length ? 0 : 1);
