// Opens the built plugin in a real Obsidian, on a vault made for it: npm run smoke
// By hand only, it needs Obsidian. OBSIDIAN: another program. OBSIDIAN_ASAR: another version, an obsidian-x.y.z.asar file. SMOKE_LANGUAGE: only en or fr.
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
// They can have a window of their own. Closed within 60 ms, its title bar fails in Obsidian 1.13.7, with no plugin too.
const openSettings = async page => {
	await page.evaluate(id => { app.setting.open(); app.setting.openTabById(id); }, ID);
	await wait(300);
};
const file = name => readFileSync(join(vault, name), 'utf8');

async function walk(page, isMobile) {
	await check('the library shows the four titles', async () => {
		await run(page, 'open');
		await until('four posters', () => page.evaluate(() => {
			const text = app.workspace.getLeavesOfType('seen-and-noted-library')[0]?.view.contentEl.innerText ?? '';
			return ['Heat', 'Ran', 'Dark', 'Yojimbo'].every(title => text.includes(title));
		}));
	});
	await check('every tab opens', async () => {
		for (const tab of TABS) {
			await run(page, tab === 'journal' ? tab : `open-${tab}`);
			await until(`something in ${tab}`, () => page.evaluate(() => app.workspace.getLeavesOfType('seen-and-noted-library')[0]?.view.contentEl.innerText.trim().length > 40));
			await wait(150);
		}
	});
	await check('the search by status, type and rating', async () => {
		await run(page, 'open-library');
		const box = () => app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl.querySelector('input.seen-and-noted-search');
		const type = text => page.evaluate(([find, text]) => { const input = new Function(`return (${find})()`)(); input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); }, [box.toString(), text]);
		await until('the search box', () => page.evaluate(find => !!new Function(`return (${find})()`)(), box.toString()));
		const TITLES = ['Heat', 'Ran', 'Dark', 'Yojimbo'];
		for (const [text, wanted] of [['status:watchlist', 'Ran Yojimbo'], ['statut:"this summer"', 'Yojimbo'], ['type:movie is:unrated runtime:<120', 'Yojimbo'], ['type:série|est:vu', 'Heat Dark'], ['-status:watchlist -type:show', 'Heat'], ['kurosawa', 'Ran Yojimbo']]) {
			await type(text);
			await until(`${text}: ${wanted}`, () => page.evaluate(([titles, wanted]) => {
				const shown = app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl.innerText;
				return titles.filter(title => shown.includes(title)).join(' ') === wanted;
			}, [TITLES, wanted]));
			if (process.env.SHOTS && text.startsWith('status')) await page.screenshot({ path: `${process.env.SHOTS}/search-${isMobile}.png` });
		}
		await type('');
		await until('every title again', () => page.evaluate(() => app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl.innerText.includes('Heat')));
		await page.evaluate(async () => { await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath('Search.md'), { state: { mode: 'preview' } }); });
		await until('the titles to watch in a note', () => page.evaluate(() => Array.from(document.querySelectorAll('.markdown-preview-view .block-language-seen-and-noted')).some(({ innerText }) => innerText.includes('Ran') && innerText.includes('Yojimbo') && !innerText.includes('Heat'))));
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/note-${isMobile}.png` });
		await run(page, 'help');
		await until('the help', () => page.evaluate(() => document.querySelector('.modal')?.innerText.includes(':watchlist') || document.querySelector('.modal')?.innerText.includes('statut:à-voir')));
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/help-${isMobile}.png` });
		await page.keyboard.press('Escape');
		await until('the help is closed', () => page.evaluate(() => !document.querySelector('.modal')));
	});
	await check('the first steps and the lists that need a key', async () => {
		const shown = selector => page.evaluate(selector => app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl.querySelectorAll(selector).length, selector);
		const isOpen = () => page.evaluate(() => app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl.hasClass('is-welcome'));
		await run(page, 'first-steps');
		await until('the steps', async () => await isOpen() && await shown('.seen-and-noted-welcome [data-preset]') === 2);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/steps-${isMobile}.png` });
		await run(page, 'open-tonight');
		await until('the steps are closed', async () => !await isOpen());
		const lists = '.seen-and-noted-segments button:has(> span)';
		await until('the lists with a key', async () => await shown(lists) > 0);
		if (await shown('.seen-and-noted-key-needed') > 0) throw new Error('The watchlist asks for a key');
		await page.evaluate(selector => app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl.querySelector(selector).click(), lists);
		await until('the place for a key', async () => await shown('.seen-and-noted-key-needed input') === 1);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/key-${isMobile}.png` });
		await run(page, 'open-library');
	});
	await check('nothing is wider than the screen', async () => {
		const wide = await page.evaluate(() => { const { scrollWidth, clientWidth } = app.workspace.getLeavesOfType('seen-and-noted-library')[0].view.contentEl; return scrollWidth - clientWidth; });
		if (wide > 1) throw new Error(`${wide} px too wide`);
	});
	await check('the link of a title opens its sheet', async () => {
		// Not reachable from here before Obsidian 1.11
		if (!await page.evaluate(() => !!app.workspace.protocolHandler)) return 'skipped: no handlers to call in this version';
		await page.evaluate(id => app.workspace.protocolHandler.handlers.get(id)({ action: id, open: 'movie-949' }), ID);
		await until('the sheet of Heat', () => page.evaluate(() => document.querySelector('.seen-and-noted-sheet')?.innerText.includes('Heat')));
		await page.keyboard.press('Escape');
		await until('the sheet is closed', () => page.evaluate(() => !document.querySelector('.seen-and-noted-sheet')));
	});
	await check('the start day of a viewing can be cancelled', async () => {
		if (!await page.evaluate(() => !!app.workspace.protocolHandler)) return 'skipped: no handlers to call in this version';
		const before = file(HEAT);
		const row = '.seen-and-noted-sheet .seen-and-noted-viewing.is-dated';
		await page.evaluate(id => app.workspace.protocolHandler.handlers.get(id)({ action: id, open: 'movie-949' }), ID);
		await until('the viewing', () => page.evaluate(row => { const day = document.querySelector(`${row} button.seen-and-noted-viewing-date`); day?.click(); return !!day; }, row));
		// The cross removes the viewing: it is not there while a day is chosen
		await until('the day without the cross', () => page.evaluate(row => !!document.querySelector(`${row} .seen-and-noted-start-row input`) && !document.querySelector(`${row} .lucide-x`), row));
		await page.evaluate(row => Array.from(document.querySelectorAll(`${row} .seen-and-noted-start-row button`)).find(({ innerText }) => ['Cancel', 'Annuler'].includes(innerText)).click(), row);
		await until('the line as it was', () => page.evaluate(row => !document.querySelector(`${row} .seen-and-noted-start-row`) && !!document.querySelector(`${row} .lucide-x`), row));
		if (file(HEAT) !== before) throw new Error('The note changed');
		await page.keyboard.press('Escape');
		await until('the sheet is closed', () => page.evaluate(() => !document.querySelector('.seen-and-noted-sheet')));
	});
	await check('a widget in a note and a base', async () => {
		const open = path => page.evaluate(async path => { await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(path), { state: { mode: 'preview' } }); }, path);
		await open('Widget.md');
		await until('the widget', () => page.evaluate(() => document.querySelector('.markdown-preview-view .block-language-seen-and-noted')?.innerText.includes('Ran')));
		await open('Posters.base');
		await until('the posters of the base', () => page.evaluate(() => app.workspace.getLeavesOfType('bases').some(leaf => leaf.view.containerEl.innerText.includes('Dark')))).catch(async error => {
			const seen = await page.evaluate(() => JSON.stringify(app.workspace.getLeavesOfType('bases').map(leaf => ({ deferred: leaf.isDeferred, visible: leaf.view.containerEl.isShown(), text: leaf.view.containerEl.innerText.slice(0, 120), type: app.plugins.plugins['seen-and-noted'].module !== null })))) ;
			throw new Error(`${error.message.split('\n')[0]} ${seen}`);
		});
	});
	// Only the answers of the site are made up
	await check('what leaves for Trakt', async () => {
		await page.evaluate(id => {
			const plugin = app.plugins.plugins[id].module;
			window.sentToTrakt = [];
			plugin.trakt.call = async (url, { method, body } = {}) => {
				if (method === 'POST') window.sentToTrakt.push([url.split('/sync/')[1], JSON.parse(body)]);
				return { status: 200, headers: {}, json: url.includes('last_activities') ? { all: `T${window.sentToTrakt.length}` } : method === 'POST' ? {} : url.includes('/history/movies?page=1&') ? [{ watched_at: '2025-12-20T12:00:00.000Z', movie: { title: 'Heat', year: 1995, ids: { tmdb: 949 } } }] : [] };
			};
			plugin.navigator.openSend('trakt');
		}, ID);
		const shown = await until('what is about to leave', () => page.evaluate(() => document.querySelector('.modal .seen-and-noted-pills')?.innerText));
		// 4 episodes in 2024, 3 of them again in 2026. The ratings of Heat, Dark, a season and an episode.
		if (!/\b7\b/.test(shown) || !/\b4\b/.test(shown)) throw new Error(`Other numbers: ${shown}`);
		// Heat has another day there: it only leaves once the user says it was seen once more
		if (!await page.evaluate(() => { const row = document.querySelector('.modal .seen-and-noted-doubt'); row.parentElement.open = true; return row.innerText.includes('Heat'); })) throw new Error('Nothing is said of Heat');
		await wait(300);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/doubt-${isMobile}-${Date.now()}.png` });
		await page.evaluate(() => document.querySelector('.modal .seen-and-noted-doubt .checkbox-container').click());
		await until('the viewing of Heat in the list', () => page.evaluate(() => /Heat · 1/.test(document.querySelector('.modal .seen-and-noted-sending:not(.seen-and-noted-doubts)')?.textContent)));
		await page.evaluate(() => { document.querySelector('.modal details').open = true; });
		const wide = await page.evaluate(() => { const { scrollWidth, clientWidth } = document.querySelector('.modal .modal-content'); return scrollWidth - clientWidth; });
		if (wide > 1) throw new Error(`${wide} px too wide`);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/send-${isMobile}-${Date.now()}.png` });
		await page.evaluate(() => document.querySelector('.modal .modal-button-container .mod-cta').click());
		const sent = await until('everything is sent', () => page.evaluate(() => window.sentToTrakt.length >= 6 && window.sentToTrakt), 30_000);
		const days = sent.filter(([path]) => path === 'history').flatMap(([, { shows }]) => shows.flatMap(({ seasons }) => seasons.flatMap(({ episodes }) => episodes.map(({ number, watched_at }) => `${number} ${watched_at.slice(0, 10)}`)))).sort().join();
		if (days !== '1 2024-01-01,1 2026-02-01,2 2024-01-01,2 2026-02-01,3 2024-01-01,3 2026-02-01,4 2024-01-01') throw new Error(`Other viewings: ${days}`);
		const movies = sent.filter(([path]) => path === 'history').flatMap(([, { movies }]) => movies.map(({ ids, watched_at }) => `${ids.tmdb} ${watched_at.slice(0, 10)}`)).join();
		if (movies !== '949 2026-01-10') throw new Error(`Other movies: ${movies}`);
		const ratings = sent.filter(([path]) => path === 'ratings').flatMap(([, { shows }]) => shows.map(({ rating, seasons }) => JSON.stringify(rating ?? seasons))).join();
		if (ratings !== '10,[{"number":1,"rating":8}],[{"number":1,"episodes":[{"number":2,"rating":10}]}]') throw new Error(`Other ratings: ${ratings}`);
		await page.evaluate(async id => { const plugin = app.plugins.plugins[id].module; await plugin.sender.forget('trakt'); delete plugin.trakt.call; document.querySelectorAll('.notice').forEach(notice => notice.remove()); }, ID);
	});
	await check('the side panel', async () => {
		await run(page, 'open-sidebar');
		await until('the panel', () => page.evaluate(() => app.workspace.getLeavesOfType('seen-and-noted-side')[0]?.view.contentEl.innerText.trim().length > 0));
	});
	await check('the settings', async () => {
		await openSettings(page);
		await until('its page', () => page.evaluate(() => app.setting.activeTab?.id === 'seen-and-noted' && app.setting.activeTab.containerEl.innerText.length > 200));
		await page.evaluate(() => app.setting.close());
	});
	await check('another language offers to update the library', async () => {
		// The window opens without asking anything to TMDB: a key that does not work is enough
		const old = await page.evaluate(id => { const { settings } = app.plugins.plugins[id].module, old = { apiKey: settings.apiKey, language: settings.language }; settings.apiKey = 'smoke'; return old; }, ID);
		try {
			await openSettings(page);
			await until('the list of languages', () => page.evaluate(() => !!app.setting.activeTab?.containerEl.querySelector('select.seen-and-noted-language')));
			await page.evaluate(() => { const select = app.setting.activeTab.containerEl.querySelector('select.seen-and-noted-language'); select.value = 'it-IT'; select.dispatchEvent(new Event('change')); });
			// On a computer the settings can have a window of their own, where the message and the update open too
			const find = (selector, isClicked) => page.evaluate(([selector, isClicked]) => {
				const found = [document, app.setting.activeTab?.containerEl.ownerDocument].map(from => from?.querySelector(selector)).find(Boolean);
				if (isClicked) found?.click();
				return !!found;
			}, [selector, isClicked]);
			await until('the message', () => find('.notice .seen-and-noted-notice-actions button', true));
			await until('the window of the update', () => find('.modal.seen-and-noted-window .checkbox-container', false));
			await until('its button to close', () => find('.modal.seen-and-noted-window .modal-close-button, .modal.seen-and-noted-window .modal-header-button', true));
		} finally {
			await page.evaluate(async ([id, old]) => { const { module } = app.plugins.plugins[id]; Object.assign(module.settings, old); await module.saveSettings(); app.setting.close(); }, [ID, old]);
		}
		await until('the window closed', () => page.evaluate(() => !document.querySelector('.modal.seen-and-noted-window')));
	});
	// A base in a note that is being edited: Obsidian does not draw it again by itself
	const embedded = () => page.evaluate(async () => {
		const leaf = app.workspace.getLeavesOfType('markdown').find(({ view }) => view.file?.path === 'Embed.md') ?? app.workspace.getLeaf('tab');
		if (leaf.view.file?.path !== 'Embed.md') await leaf.openFile(app.vault.getFileByPath('Embed.md'), { state: { mode: 'source', source: false } });
		app.workspace.setActiveLeaf(leaf);
		const text = leaf.view.containerEl.querySelector('.markdown-source-view')?.innerText ?? '';
		return text.includes('Dark') && !/turned off|désactivée|seen-and-noted-posters/.test(text);
	});
	await check('the module turned off then on from its switch', async () => {
		const open = path => page.evaluate(async path => { await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(path), { state: { mode: 'preview' } }); }, path);
		await run(page, 'open');
		await run(page, 'open-sidebar');
		await until('the posters of the base in a note', embedded);
		await open('Widget.md');
		await open('Posters.base');
		await until('the posters of the base', () => page.evaluate(() => app.workspace.getLeavesOfType('bases').some(leaf => leaf.view.containerEl.innerText.includes('Dark'))));
		await page.evaluate(id => {
			app.hotkeyManager.setHotkeys(`${id}:add`, [{ modifiers: ['Mod', 'Shift'], key: 'J' }]);
			const icon = app.workspace.leftRibbon.items.find(item => item.id.startsWith(`${id}:`));
			if (icon) icon.hidden = true;
		}, ID);
		const files = () => [HEAT, 'Films/Ran.md', 'Films/Dark.md', 'Best.md', 'Widget.md', 'Posters.base'].map(file);
		const data = () => JSON.parse(file('.obsidian/plugins/seen-and-noted/data.json'));
		const state = () => page.evaluate(id => ({
			commands: Object.keys(app.commands.commands).filter(name => name.startsWith(`${id}:`)).length,
			views: ['seen-and-noted-library', 'seen-and-noted-side'].flatMap(type => app.workspace.getLeavesOfType(type)).length,
			icons: app.workspace.leftRibbon.items.filter(item => item.id.startsWith(`${id}:`) && item.buttonEl?.isConnected && !item.hidden).length,
			hidden: app.workspace.leftRibbon.items.find(item => item.id.startsWith(`${id}:`))?.hidden === true,
			hotkey: app.hotkeyManager.getHotkeys(`${id}:add`)?.[0]?.key ?? '',
			base: app.workspace.getLeavesOfType('bases').map(leaf => leaf.view.containerEl.innerText).join(' '),
		}), ID);
		// Opened from the start each time: a phone shows the list of tabs first
		const openTab = async () => {
			await page.evaluate(() => app.setting.close());
			await wait(300);
			await openSettings(page);
			await until('the settings of the plugin', () => page.evaluate(() => (app.setting.activeTab?.containerEl.querySelectorAll('.setting-item').length ?? 0) > 1));
		};
		const press = async () => {
			await openTab();
			await page.evaluate(() => Array.from(app.setting.activeTab.containerEl.querySelectorAll('.setting-item')).find(item => /^(Movies and TV shows|Films et séries)$/.test(item.querySelector('.setting-item-name')?.textContent)).querySelector('.checkbox-container').click());
		};
		const rows = () => page.evaluate(() => Array.from(app.setting.activeTab.containerEl.querySelectorAll('.setting-item:not(.setting-item-heading) > .setting-item-info > .setting-item-name')).map(name => name.textContent));
		await openTab();
		await until('the rows of the settings', async () => (await rows()).length > 5);
		// Every setting written once: the switch is then the only news
		await page.evaluate(id => app.plugins.plugins[id].module.saveSettings(), ID);
		const settingsBefore = data(), notes = files(), before = await state(), full = (await rows()).length;

		await press();
		await until('its commands are gone', async () => (await state()).commands === 0);
		await until('only the modules and the colors in the settings', async () => (await rows()).length === 2);
		const off = await state();
		await page.evaluate(() => app.setting.close());
		// One more, opened while it is off: Obsidian does not know the view then
		await open('Widget.md');
		await open('Posters.base');
		await wait(300);
		if (off.views + off.icons !== 0 || !/turned off|désactivée/.test(off.base)) throw new Error(`Still there: ${JSON.stringify(off)}`);
		await until('its choice is saved', async () => data().modules.screen === false);

		await press();
		await until('its commands are back', async () => (await state()).commands === before.commands);
		await page.evaluate(() => app.setting.close());
		await until('the posters of every base again', async () => {
			const { base } = await state();
			return base.includes('Dark') && !/turned off|désactivée|seen-and-noted-posters/.test(base);
		});
		await until('the posters of the base in the note again', embedded);
		await open('Widget.md');
		await until('the widget again', () => page.evaluate(() => Array.from(document.querySelectorAll('.markdown-preview-view .block-language-seen-and-noted')).some(block => block.innerText.includes('Ran'))));
		const after = await state();
		if (after.hotkey !== 'J' || after.hidden !== before.hidden) throw new Error(`Choices of the person lost: ${JSON.stringify(after)}`);
		const { modules, ...rest } = data();
		const { modules: _, ...old } = settingsBefore;
		const changed = Object.keys({ ...rest, ...old }).filter(name => JSON.stringify(rest[name]) !== JSON.stringify(old[name])).map(name => `${name}: ${JSON.stringify(old[name])} -> ${JSON.stringify(rest[name])}`);
		if (changed.length > 0 || !modules.screen) throw new Error(`data.json changed beyond the switch: ${changed.join(', ')}`);
		if (JSON.stringify(files()) !== JSON.stringify(notes)) throw new Error('A file of the vault changed');
		await page.evaluate(id => {
			app.hotkeyManager.removeHotkeys(`${id}:add`);
			const icon = app.workspace.leftRibbon.items.find(item => item.id.startsWith(`${id}:`));
			if (icon) icon.hidden = false;
			// Left as it was found, for the checks that follow
			app.workspace.detachLeavesOfType('bases');
			app.workspace.detachLeavesOfType('markdown');
		}, ID);
		return `${full} rows of settings, ${before.commands} commands`;
	});
	await check('a module that fails can still be turned off and on', async () => {
		const set = isOn => page.evaluate(([id, isOn]) => app.plugins.plugins[id].modules.set('screen', isOn), [ID, isOn]);
		const count = () => page.evaluate(id => Object.keys(app.commands.commands).filter(name => name.startsWith(`${id}:`)).length, ID);
		const full = await count();
		await run(page, 'help');
		await page.evaluate(id => { for (const window of app.plugins.plugins[id].module.windows) window.onClose = () => { throw new Error('expected: window'); }; }, ID);
		await set(false);
		if (await count() !== 0) throw new Error('Commands left by a window that fails');
		// A phone moves it away first
		await until('the window is closed', () => page.evaluate(() => !document.querySelector('.modal-container')));
		// The last thing its start does
		await page.evaluate(() => { const { workspace } = app; workspace.onLayoutReady = () => { delete workspace.onLayoutReady; throw new Error('expected: start'); }; });
		await set(true);
		if (await count() !== 0) throw new Error('Commands left by a start that fails');
		if (!await page.evaluate(() => Array.from(document.querySelectorAll('.notice')).some(notice => notice.innerText.includes('expected: start')))) throw new Error('Nothing is said');
		await set(false);
		await set(true);
		if (await count() !== full) throw new Error('Not all the commands are back');
		const others = errors.splice(0).filter(error => !error.includes('expected:'));
		errors.push(...others);
		await page.evaluate(() => document.querySelectorAll('.notice').forEach(notice => notice.remove()));
	});
	await check('a rating is written and undone after the plugin was closed', async () => {
		const before = file(HEAT);
		await page.evaluate(async ([id, path]) => { const plugin = app.plugins.plugins[id].module; await plugin.titles.setRating(plugin.library.at(path), 2); }, [ID, HEAT]);
		await until('the rating in the note', async () => file(HEAT) !== before);
		if (file(HEAT) !== before.replace('Rating: 4', 'Rating: 2').replace('watched: [2026-01-10]', 'watched:\n  - 2026-01-10').replace('tags: [tvtracker]', 'tags:\n  - tvtracker')) throw new Error(`More than the rating has changed:\n${file(HEAT)}`);
		const rated = file(HEAT);
		await until('the posters of the base in a note', embedded);
		await page.evaluate(id => app.plugins.disablePlugin(id), ID);
		await page.evaluate(id => app.plugins.enablePlugin(id), ID);
		await loaded(page);
		await until('the posters of the base in the note, as after an update', embedded);
		await run(page, 'undo');
		await until('the rating it had', async () => file(HEAT) === rated.replace('Rating: 2', 'Rating: 4'));
	});
	await check('a history that cannot be read is copied before anything is written', async () => {
		const folder = join(vault, '.obsidian/plugins/seen-and-noted');
		const history = join(folder, 'history.json'), copy = join(folder, 'history-damaged.json');
		// Cut short and not even text: the copy must have the same bytes
		const cut = Buffer.concat([Buffer.from('{"items":[{"at":'), Buffer.from([0xff, 0xfe, 0x00])]);
		const note = file(HEAT);
		const rateWith = async (rating, prepare) => {
			await page.evaluate(id => app.plugins.disablePlugin(id), ID);
			// What it had left to save would be written over the file made below
			await page.evaluate(() => window.seenAndNotedLeftover);
			rmSync(copy, { recursive: true, force: true });
			writeFileSync(history, cut);
			prepare();
			await page.evaluate(() => document.querySelectorAll('.notice').forEach(notice => notice.remove()));
			await page.evaluate(id => app.plugins.enablePlugin(id), ID);
			await loaded(page);
			await until('the note of Heat', () => page.evaluate(([id, path]) => !!app.plugins.plugins[id].module.library.at(path), [ID, HEAT]));
			await page.evaluate(async ([id, path, rating]) => { const plugin = app.plugins.plugins[id].module; await plugin.titles.setRating(plugin.library.at(path), rating); await plugin.history.load(); }, [ID, HEAT, rating]);
		};
		// innerText is empty while a phone brings the message in
		const said = () => page.evaluate(() => Array.from(document.querySelectorAll('.notice')).map(notice => notice.textContent).join(' '));

		await rateWith(1, () => {});
		await until('a new history', async () => JSON.parse(readFileSync(history, 'utf8')).items.length === 1);
		if (!readFileSync(copy).equals(cut)) throw new Error('The copy is not the file that was there');
		await until('the copy is said', async () => (await said()).includes('history-damaged.json'));

		// A folder where the copy should go: it cannot be made
		await rateWith(3, () => mkdirSync(copy));
		await until('the failure is said', async () => /could not make a copy|sa copie a échoué/.test(await said()));
		if (!readFileSync(history).equals(cut)) throw new Error('A file without a copy was written over');
		if (!file(HEAT).includes('Rating: 3')) throw new Error('The change of the note is lost');

		await page.evaluate(id => app.plugins.disablePlugin(id), ID);
		rmSync(copy, { recursive: true, force: true });
		rmSync(history, { force: true });
		writeFileSync(join(vault, HEAT), note);
		await page.evaluate(() => document.querySelectorAll('.notice').forEach(notice => notice.remove()));
		await page.evaluate(id => app.plugins.enablePlugin(id), ID);
		await loaded(page);
		await until('the rating of before', () => page.evaluate(([id, path]) => app.metadataCache.getCache(path)?.frontmatter?.Rating === 4, [ID, HEAT]));
	});
	await check('turned off, nothing is left', async () => {
		const left = await page.evaluate(async id => {
			await app.plugins.disablePlugin(id);
			const commands = Object.keys(app.commands.commands).filter(name => name.startsWith(`${id}:`));
			const icons = app.workspace.leftRibbon.items.filter(item => item.id.startsWith(`${id}:`) && item.buttonEl?.isConnected).map(item => item.id);
			// A message that fades out is already gone
			const sheets = Array.from(document.querySelectorAll('.seen-and-noted-sheet, .seen-and-noted-notice')).filter(element => !element.closest('.is-closing')).length;
			return { commands, icons, sheets };
		}, ID);
		if (left.commands.length + left.icons.length + left.sheets > 0) throw new Error(JSON.stringify(left));
		await page.evaluate(id => app.plugins.enablePlugin(id), ID);
		await loaded(page);
	});
	// Last: Obsidian remembers that windows and its settings were opened
	await check('every window of the commands opens', async () => {
		// Without a key some only say that one is needed. Those that write or send are left out.
		const names = ['add', 'add-by-hand', 'add-many', 'paste-list', 'calendar', 'check-library', 'duel', 'export', 'fill-dates', 'fill-episode-dates', 'help', 'history', 'import', 'month-in-review', 'year-in-review', 'rate-seen', 'refresh', 'template', 'together', 'check-platforms', 'download-banners', 'download-posters', 'open-sidebar'];
		const isOpen = () => page.evaluate(() => !!document.querySelector('.modal-container'));
		let opened = 0;
		for (const name of names) {
			if (!await run(page, name)) continue;
			await wait(250);
			if (await isOpen()) opened++;
			// Closed as a person would: a window taken out of the page leaves Obsidian believing it is there
			await page.evaluate(() => app.setting.close());
			for (let i = 0; i < 6 && await isOpen(); i++) {
				await page.keyboard.press('Escape');
				await wait(200);
			}
			if (await isOpen()) throw new Error(`The window of ${name} stays open`);
		}
		await page.evaluate(() => document.querySelectorAll('.notice').forEach(notice => notice.remove()));
		if (opened < 10) throw new Error(`Only ${opened} windows`);
		return `${opened} windows`;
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

	for (const language of process.env.SMOKE_LANGUAGE ? [process.env.SMOKE_LANGUAGE] : ['en', 'fr']) {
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
