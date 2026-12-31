import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readMerge } from '../src/modules/screen/services/merger';
import { notices } from './support/obsidian';
import { FOLDER, startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

// Every file of the plugin, through the real module: what cannot be read is never lost
const HEAT = 'Films/Heat.md';
const NOTE = '---\nTitle: Heat\nType: Movie\nTMDB ID: 949\nStatus: Watchlist\nRating: 0\ntags:\n  - tvtracker\n---\nMy words\n';
const CUT = '{"cut": [';
let vault: FakeVault;
const path = (name: string) => `${FOLDER}/${name}.json`;
const copy = (name: string) => `${FOLDER}/${name}-damaged.json`;
const said = () => notices.map(({ messageEl }) => messageEl.textContent).filter(text => text.includes('.json'));

beforeEach(() => {
	vault = new FakeVault({ [HEAT]: NOTE });
});

const heat = (plugin: SeenAndNoted) => {
	const found = plugin.library.at(HEAT);
	if (!found) throw new Error('Not in the library');
	return found;
};
// What lets the platforms be checked
const SETTINGS = { folder: 'Films', apiKey: 'a-key', platforms: ['Netflix'] };
const entry = { path: HEAT, before: { Rating: 0 }, after: { Rating: 3 } };

// What makes each file be read then written
const USES: Record<string, (plugin: SeenAndNoted) => Promise<unknown>> = {
	history: async plugin => { await plugin.setRating(heat(plugin), 4); await plugin.history.load(); },
	accounts: plugin => plugin.sender.send('trakt', [], { update: () => undefined, isCancelled: () => false }),
	sync: plugin => plugin.autoSync.forget('trakt'),
	availability: plugin => plugin.availability.isDue(),
	doesthedogdie: plugin => plugin.dogDie.load(),
	exports: plugin => plugin.sent.write({}),
	merge: plugin => readMerge(plugin),
	undo: plugin => plugin.library.saveUndo([entry]),
};

describe.each(Object.keys(USES))('a damaged %s.json', name => {
	test('is copied and said', async () => {
		vault.setFile(path(name), CUT);
		const plugin = await startPlugin(vault, SETTINGS);
		if (name === 'accounts') plugin.trakt = { send: async () => undefined, activity: async () => 'now' } as unknown as SeenAndNoted['trakt'];
		await USES[name]?.(plugin);
		expect(vault.file(copy(name))).toBe(CUT);
		expect(said().filter(text => text.includes(copy(name)))).toHaveLength(1);
	});

	test('stays as it is when the copy fails', async () => {
		vault.setFile(path(name), CUT);
		vi.spyOn(vault.app.vault.adapter, 'writeBinary').mockRejectedValue(new Error('Disk full'));
		const plugin = await startPlugin(vault, SETTINGS);
		if (name === 'accounts') plugin.trakt = { send: async () => undefined, activity: async () => 'now' } as unknown as SeenAndNoted['trakt'];
		await USES[name]?.(plugin);
		expect(said()).toEqual([expect.stringContaining('could not make a copy')]);
		stopPlugin(plugin);
		await new Promise(resolve => setTimeout(resolve, 20));
		expect(vault.file(path(name))).toBe(CUT);
		expect(vault.file(copy(name))).toBeUndefined();
	});
});

test('a change of many notes is made even if its way back cannot be kept', async () => {
	vault.setFile(path('undo'), CUT);
	vi.spyOn(vault.app.vault.adapter, 'writeBinary').mockRejectedValue(new Error('Disk full'));
	const plugin = await startPlugin(vault, SETTINGS);
	expect(await plugin.bulk([heat(plugin)], 1, async () => ({ Rating: 2 }))).toBe(1);
	expect(vault.properties(HEAT)['Rating']).toBe(2);
	expect(vault.file(path('undo'))).toBe(CUT);
	expect(said()).toEqual([expect.stringContaining('nothing new is saved')]);
	// Nothing wrong is offered to be undone
	expect(await plugin.library.bulkDate()).toBe(0);
	await plugin.undoBulk();
	expect(vault.properties(HEAT)['Rating']).toBe(2);
});

test('clearing the history is asked by the user and removes even a damaged one', async () => {
	vault.setFile(path('history'), CUT);
	vi.spyOn(vault.app.vault.adapter, 'writeBinary').mockRejectedValue(new Error('Disk full'));
	const plugin = await startPlugin(vault, SETTINGS);
	await plugin.history.clear();
	expect(vault.file(path('history'))).toBeUndefined();
});

test('data.json stays as it is when its copy fails', async () => {
	vault.setFile(path('data'), CUT);
	vi.spyOn(vault.app.vault.adapter, 'writeBinary').mockRejectedValue(new Error('Disk full'));
	await expect(startPlugin(vault)).resolves.toBeDefined();
	notices.find(({ messageEl }) => messageEl.textContent.includes('cannot read its settings'))?.messageEl.button('Start with new settings').click();
	await vi.waitFor(() => expect(notices.some(({ messageEl }) => messageEl.textContent.includes('data-damaged.json: not written'))).toBe(true));
	expect(vault.file(path('data'))).toBe(CUT);
});

test('a file found damaged by the last save of the plugin is still said', async () => {
	const plugin = await startPlugin(vault, SETTINGS);
	await plugin.setRating(heat(plugin), 4);
	vault.setFile(path('history'), CUT);
	stopPlugin(plugin);
	await new Promise(resolve => setTimeout(resolve, 20));
	expect(vault.file(copy('history'))).toBe(CUT);
	expect(said()).toEqual([expect.stringContaining(copy('history'))]);
});
