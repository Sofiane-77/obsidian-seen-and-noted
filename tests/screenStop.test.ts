import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Outgoing } from '../src/modules/screen/domain/remote';
import type { SendingOptions } from '../src/modules/screen/providers/account';
import { network, notices, type Answer } from './support/obsidian';
import { DATA, FOLDER, startHost, startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const HEAT = 'Films/Heat.md';
const NOTE = '---\nTitle: Heat\nType: Movie\nTMDB ID: 949\nStatus: Watched\nRating: 4\nwatched:\n  - 2026-05-02\ntags:\n  - tvtracker\n---\nMy words\n';
const ON = { folder: 'Films', apiKey: 'a-key', hidesWelcome: true };
let vault: FakeVault;

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00') });
	vault = new FakeVault({ [HEAT]: NOTE });
	network.asked.length = 0;
});
afterEach(() => {
	network.answer = null;
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const answer = (json: unknown): Answer => ({ status: 200, headers: {}, json, arrayBuffer: new ArrayBuffer(0) });
// The sites answer only when the test says so
function held() {
	const waiting: (() => void)[] = [];
	network.answer = url => new Promise(resolve => waiting.push(() => resolve(answer(url.includes('doesthedogdie') ? { items: [] } : { id: 949, title: 'Heat', runtime: 170, genres: [{ name: 'Crime' }] }))));
	return async () => {
		waiting.splice(0).forEach(send => send());
		await vi.advanceTimersByTimeAsync(5000);
	};
}
async function turn(plugin: SeenAndNoted, isOn: boolean): Promise<void> {
	const host = plugin.host as Awaited<ReturnType<typeof startHost>>;
	const modules = (host as unknown as { modules: { set(id: string, isOn: boolean): Promise<boolean> } }).modules;
	void modules.set('screen', isOn);
	await vi.advanceTimersByTimeAsync(0);
}
const heat = (plugin: SeenAndNoted) => {
	const found = plugin.library.at(HEAT);
	if (!found) throw new Error('Not in the library');
	return found;
};

test('an answer of TMDB that comes after the stop changes no note', async () => {
	const release = held();
	const plugin = await startPlugin(vault, ON);
	const refreshed = plugin.run(() => plugin.updates.refreshNote(heat(plugin)));
	await vi.advanceTimersByTimeAsync(0);
	expect(network.asked.length).toBeGreaterThan(0);
	await turn(plugin, false);
	await release();
	expect(await refreshed).toBe(false);
	expect(vault.text(HEAT)).toBe(NOTE);
	// Nothing to say about a stop that was asked
	expect(notices).toEqual([]);
});

test('nor one of DoesTheDogDie', async () => {
	const release = held();
	const plugin = await startPlugin(vault, { ...ON, warnings: true, dogDieNotes: true, dogDieKey: 'a-key' });
	const read = plugin.run(() => plugin.warningVotes.readVotes({ type: 'Movie', tmdbId: 949, imdbId: '', titles: ['Heat'], year: 1995 }, heat(plugin)));
	await vi.advanceTimersByTimeAsync(0);
	await turn(plugin, false);
	await release();
	expect(await read).toBe(false);
	expect(vault.text(HEAT)).toBe(NOTE);
});

// An account that has accepted what it received, its answer being on the way
function slowTrakt() {
	const sent: string[] = [];
	const account = {
		accept: () => {},
		isConnected: () => true,
		rules: { countsAgain: true, statuses: { Movie: ['Watchlist'], Series: ['Watchlist'] } },
		library: async () => ({ titles: [], newest: 'now', isPart: true }),
		activity: async () => 'now',
		send: async (items: Outgoing[], { onSent }: SendingOptions) => {
			sent.push(...items.map(({ title }) => title.title));
			await new Promise<void>(resolve => { account.accept = resolve; });
			await onSent?.({ done: items, unknown: [] });
		},
	};
	return { sent, account, trakt: account as unknown as SeenAndNoted['trakt'] };
}
const progress = { update: () => undefined, isCancelled: () => false };

test('nor a poster, which is not saved', async () => {
	const saved: string[] = [];
	Object.assign(vault.app.vault, { createBinary: async (path: string) => { saved.push(path); } });
	vault.write(HEAT, NOTE.replace('Status', 'Poster: https://image.tmdb.org/t/p/w500/heat.jpg\nStatus'));
	let release = () => {};
	const picture = new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
	network.answer = () => new Promise(resolve => { release = () => resolve({ status: 200, headers: {}, json: null, arrayBuffer: picture }); });
	for (const isStopped of [false, true]) {
		saved.length = 0;
		const plugin = await startPlugin(vault, { ...ON, offlinePosters: true });
		const done = plugin.run(() => plugin.posters.download(heat(plugin)));
		await vi.advanceTimersByTimeAsync(0);
		if (isStopped) stopPlugin(plugin);
		release();
		expect(await done).toBe(!isStopped);
		expect(saved).toHaveLength(isStopped ? 0 : 1);
		if (!isStopped) stopPlugin(plugin);
	}
});

test('a send in progress is noted before the next module reads the accounts, and does not leave again', async () => {
	const { sent, account, trakt } = slowTrakt();
	const first = await startPlugin(vault, { ...ON, autoSend: ['trakt'] });
	first.trakt = trakt;
	void first.accounts.sendTo('trakt', await first.sender.plan('trakt', progress) ?? []);
	await vi.advanceTimersByTimeAsync(0);
	// Another device turns it off then on again
	const host = first.host as Awaited<ReturnType<typeof startHost>>;
	for (const screen of [false, true]) {
		vault.setFile(DATA, JSON.stringify({ ...JSON.parse(vault.file(DATA) ?? '{}') as object, modules: { screen } }));
		await host.onExternalSettingsChange();
		await vi.advanceTimersByTimeAsync(0);
	}
	expect(host.module).toBeNull();
	account.accept();
	await vi.advanceTimersByTimeAsync(0);
	const second = host.module;
	if (!second) throw new Error('Not started again');
	second.trakt = trakt;
	expect(vault.file(`${FOLDER}/accounts.json`)).toContain('"trakt"');
	expect(await second.sender.plan('trakt', progress)).toEqual([]);
	expect(sent).toEqual(['Heat']);
});

test('nor when the whole plugin is updated in the middle of a send', async () => {
	const { sent, account, trakt } = slowTrakt();
	const first = await startPlugin(vault, { ...ON, autoSend: ['trakt'] });
	first.trakt = trakt;
	void first.accounts.sendTo('trakt', await first.sender.plan('trakt', progress) ?? []);
	await vi.advanceTimersByTimeAsync(0);
	stopPlugin(first);
	const host = await startHost(vault);
	await vi.advanceTimersByTimeAsync(0);
	expect(host.module).toBeNull();
	account.accept();
	await vi.advanceTimersByTimeAsync(0);
	const second = host.module as SeenAndNoted | null;
	if (!second) throw new Error('Not started');
	second.trakt = trakt;
	expect(await second.sender.plan('trakt', progress)).toEqual([]);
	expect(sent).toEqual(['Heat']);
});

// The next note is written only when the test says so
function slowWrite() {
	const { fileManager } = vault.app;
	const real = fileManager.processFrontMatter.bind(fileManager);
	let write = () => {};
	vi.spyOn(fileManager, 'processFrontMatter').mockImplementationOnce(async (file, change) => {
		await new Promise<void>(resolve => { write = resolve; });
		await real(file, change);
	});
	return () => write();
}

test('a note being written is finished, with its way back, before the next module starts', async () => {
	const first = await startPlugin(vault, ON);
	const write = slowWrite();
	// Not awaited by anyone, as from a window that was closed
	void first.titles.setRating(heat(first), 2, true);
	const host = first.host as Awaited<ReturnType<typeof startHost>>;
	await turn(first, false);
	await turn(first, true);
	expect(host.module).toBeNull();
	write();
	await vi.advanceTimersByTimeAsync(0);
	expect(vault.properties(HEAT)['Rating']).toBe(2);
	expect(await host.module?.history.load()).toHaveLength(1);
});

test('nor does it start before what the plugin was completing by itself is written', async () => {
	network.answer = async () => answer({ items: [] });
	const works: ((plugin: SeenAndNoted) => void)[] = [
		plugin => plugin.details.keepDetails(heat(plugin), { imdb: 8.3 }),
		plugin => void plugin.warningVotes.readVotes({ type: 'Movie', tmdbId: 949, imdbId: '', titles: ['Heat'], year: 1995 }, heat(plugin), true),
	];
	for (const work of works) {
		vault.write(HEAT, NOTE.replace('---\nMy', 'warnings_page: 1\n---\nMy'));
		const plugin = await startPlugin(vault, { ...ON, warnings: true, dogDieNotes: true, dogDieKey: 'a-key', dogDiePages: { 'movie-949': 0 } });
		const host = plugin.host as Awaited<ReturnType<typeof startHost>>;
		const write = slowWrite();
		work(plugin);
		await vi.advanceTimersByTimeAsync(3000);
		expect(vault.app.fileManager.processFrontMatter).toHaveBeenCalled();
		await turn(plugin, false);
		await turn(plugin, true);
		expect(host.module).toBeNull();
		write();
		await vi.advanceTimersByTimeAsync(0);
		if (!host.module) throw new Error('Not started again');
		stopPlugin(host.module);
		vi.restoreAllMocks();
	}
});

test('nor does it start while the history is being written', async () => {
	const first = await startPlugin(vault, { ...ON, history: true });
	const adapter = vault.app.vault.adapter;
	const real = adapter.write.bind(adapter);
	let write = () => {};
	vi.spyOn(adapter, 'write').mockImplementation(async (to, text) => {
		if (to.endsWith('/history.json')) await new Promise<void>(resolve => { write = resolve; });
		await real(to, text);
	});
	await first.titles.setRating(heat(first), 2, true);
	// The pause before the history is saved is over: the file is being written
	await vi.advanceTimersByTimeAsync(1500);
	const host = first.host as Awaited<ReturnType<typeof startHost>>;
	await turn(first, false);
	await turn(first, true);
	expect(host.module).toBeNull();
	write();
	await vi.advanceTimersByTimeAsync(0);
	expect(await host.module?.history.load()).toHaveLength(1);
});

test('what was waiting for its turn to complete a note is dropped at the stop', async () => {
	const plugin = await startPlugin(vault, ON);
	const writes = vi.spyOn(vault.app.fileManager, 'processFrontMatter');
	plugin.details.keepDetails(heat(plugin), { imdb: 8.3 });
	vi.advanceTimersByTime(2500);
	void turn(plugin, false);
	await vi.advanceTimersByTimeAsync(5000);
	expect(writes).not.toHaveBeenCalled();
	expect(vault.text(HEAT)).toBe(NOTE);
});

test('a change of many notes cut by another device can still be undone', async () => {
	for (let i = 1; i <= 12; i++) await vault.app.vault.create(`Films/Title ${i}.md`, NOTE.replace('Heat', `Title ${i}`).replace('949', String(i)));
	const first = await startPlugin(vault, ON);
	const waiting: (() => void)[] = [];
	const done = first.bulkRunner.bulk(first.library.all(), 1, async () => {
		await new Promise<void>(resolve => waiting.push(resolve));
		return { Rating: 1 };
	});
	for (let i = 0; i < 2; i++) {
		await vi.advanceTimersByTimeAsync(0);
		waiting.shift()?.();
	}
	await vi.advanceTimersByTimeAsync(0);
	const host = first.host as Awaited<ReturnType<typeof startHost>>;
	vault.setFile(DATA, JSON.stringify({ ...ON, modules: { screen: false } }));
	await host.onExternalSettingsChange();
	waiting.shift()?.();
	const changed = await done;
	expect(changed).toBeGreaterThan(0);
	expect(changed).toBeLessThan(13);
	vault.setFile(DATA, JSON.stringify({ ...ON, modules: { screen: true } }));
	await host.onExternalSettingsChange();
	await vi.advanceTimersByTimeAsync(0);
	await host.module?.undoing.undo();
	expect(vault.paths.filter(path => vault.properties(path)['Rating'] !== 4)).toEqual([]);
});

test('off then on, only the switch is new in the files', async () => {
	const host = await startHost(vault, ON);
	const first = host.module;
	if (!first) throw new Error('No module');
	await first.saveSettings();
	const before = JSON.parse(vault.file(DATA) ?? '') as Record<string, unknown>;
	const notes = vault.paths.map(path => [path, vault.text(path)]);
	await turn(first, false);
	expect(host.module).toBeNull();
	await turn(first, true);
	expect(host.module).not.toBeNull();
	await vi.advanceTimersByTimeAsync(20_000);
	expect(JSON.parse(vault.file(DATA) ?? '')).toEqual({ ...before, modules: { screen: true } });
	expect(vault.paths.map(path => [path, vault.text(path)])).toEqual(notes);
});

test('a new install with everything turned on keeps its choice through three switches', async () => {
	const host = await startHost(vault);
	const plugin = host.module;
	if (!plugin) throw new Error('No module');
	expect(plugin.settings.hiddenFeatures.length).toBeGreaterThan(0);
	plugin.settings.hiddenFeatures = [];
	await plugin.saveSettings();
	for (let i = 0; i < 3; i++) {
		await turn(plugin, false);
		await turn(plugin, true);
	}
	expect(host.module?.settings.hiddenFeatures).toEqual([]);
});

test('turned off, its listeners leave with it', async () => {
	const plugin = await startPlugin(vault, ON);
	const full = vault.listeners;
	await turn(plugin, false);
	// The colors stay: they are of the plugin
	expect(vault.listeners).toBe(2);
	await turn(plugin, true);
	expect(vault.listeners).toBe(full);
});
