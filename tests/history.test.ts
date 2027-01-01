import { beforeEach, expect, test, vi } from 'vitest';
import { notices } from './support/obsidian';
import { FOLDER, startPlugin, type SeenAndNoted, stopPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

const HEAT = 'Films/Heat.md';
const NOTE = '---\nTitle: Heat\nType: Movie\nTMDB ID: 949\nStatus: Watchlist\nRating: 0\ntags:\n  - tvtracker\n---\nMy words\n';
let vault: FakeVault;

beforeEach(() => {
	vault = new FakeVault({ [HEAT]: NOTE });
});

const start = () => startPlugin(vault, { folder: 'Films' });
function heat(plugin: SeenAndNoted, path = HEAT) {
	const found = plugin.library.at(path);
	if (!found) throw new Error('Not in the library');
	return found;
}
async function reopen(plugin: SeenAndNoted): Promise<SeenAndNoted> {
	stopPlugin(plugin);
	return startPlugin(vault);
}
const states = async (plugin: SeenAndNoted) => (await plugin.history.load()).map(({ label, state }) => [label, state]);

test('a change is added, read again and undone by a new instance', async () => {
	const first = await start();
	await first.titles.setRating(heat(first), 4);
	expect(vault.properties(HEAT)['Rating']).toBe(4);

	const second = await reopen(first);
	expect(await states(second)).toEqual([['Heat · 4 ★', undefined]]);
	await second.undoing.undo();
	expect(vault.text(HEAT)).toBe(NOTE);
	expect(await states(await reopen(second))).toEqual([['Heat · 4 ★', 'undone']]);
});

test('what was already undone is not undone again', async () => {
	const first = await start();
	await first.titles.setFavorite(heat(first), true);
	await first.titles.setRating(heat(first), 4);
	await first.undoing.undo();
	const second = await reopen(first);
	await second.undoing.undo();
	expect(vault.text(HEAT)).toBe(NOTE);
	await second.titles.setRating(heat(second), 2, true);
	expect(vault.properties(HEAT)).toMatchObject({ Rating: 2 });
	expect((await states(second)).map(([, state]) => state)).toEqual(['undone', 'undone', undefined]);
});

test('the button of the message undoes', async () => {
	const plugin = await start();
	await plugin.titles.setRating(heat(plugin), 4);
	notices[notices.length - 1]?.messageEl.button('Undo').click();
	await expect.poll(async () => (await states(plugin))[0]?.[1]).toBe('undone');
	expect(vault.text(HEAT)).toBe(NOTE);
	expect(notices).toHaveLength(1);
});

test('a value changed since then stays and it is said', async () => {
	const first = await start();
	await first.titles.setRating(heat(first), 4);
	vault.write(HEAT, vault.text(HEAT).replace('Rating: 4', 'Rating: 5'));
	const second = await reopen(first);
	await second.undoing.undo();
	expect(vault.properties(HEAT)['Rating']).toBe(5);
	expect((await states(second))[0]?.[1]).toBe('late');
});

test('a deleted title comes back', async () => {
	const first = await start();
	const { ctime, mtime } = vault.at(HEAT).stat;
	await first.titles.deleteTitle(heat(first));
	expect(vault.paths).toEqual([]);
	await (await reopen(first)).undoing.undo();
	expect(vault.text(HEAT)).toBe(NOTE);
	expect(vault.at(HEAT).stat).toMatchObject({ ctime, mtime });
});

test('a refused title can be proposed again', async () => {
	const first = await start();
	await first.titles.refuse({ type: 'Movie', id: 1, title: 'Ran' });
	const second = await reopen(first);
	expect(second.settings.refused).toHaveLength(1);
	await second.undoing.undo();
	expect(second.settings.refused).toEqual([]);
});

test('a renamed note is still found', async () => {
	const first = await start();
	await first.titles.setRating(heat(first), 4);
	await vault.app.fileManager.renameFile(vault.at(HEAT) as never, 'Films/Heat (1995).md');
	await expect.poll(async () => (await first.history.load())[0]?.path).toBe('Films/Heat (1995).md');
	await (await reopen(first)).undoing.undo();
	expect(vault.text('Films/Heat (1995).md')).toBe(NOTE);
});

test('turned off, nothing is written', async () => {
	const plugin = await startPlugin(vault, { folder: 'Films', hiddenFeatures: ['history'] });
	await plugin.titles.setRating(heat(plugin), 4);
	stopPlugin(plugin);
	expect(vault.file(`${FOLDER}/history.json`)).toBeUndefined();
});

test('an unreadable file does not prevent a change', async () => {
	vault.setFile(`${FOLDER}/history.json`, '{"items": [');
	const plugin = await start();
	await plugin.titles.setRating(heat(plugin), 4);
	expect(await states(plugin)).toEqual([['Heat · 4 ★', undefined]]);
});

test('an undo that failed can be asked again, without the history', async () => {
	const plugin = await startPlugin(vault, { folder: 'Films', hiddenFeatures: ['history'] });
	await plugin.titles.setRating(heat(plugin), 4, true);
	const refused = vi.spyOn(vault.app.fileManager, 'processFrontMatter').mockRejectedValue(new Error('Locked'));
	await plugin.changes.undo();
	refused.mockRestore();
	await plugin.undoing.undo();
	expect(vault.properties(HEAT)['Rating']).toBe(0);
});

test('titles changed at once: an undo that failed halfway is finished the next time', async () => {
	vault = new FakeVault({ [HEAT]: NOTE, 'Films/Ran.md': NOTE.replace('Heat', 'Ran').replace('949', '11645') });
	const plugin = await startPlugin(vault, { folder: 'Films', hiddenFeatures: ['history'] });
	await plugin.bulkRunner.changeMany([heat(plugin), heat(plugin, 'Films/Ran.md')], count => `${count}`, media => plugin.titles.setRating(media, 3, true));
	const real = vault.app.fileManager.processFrontMatter.bind(vault.app.fileManager);
	let writes = 0;
	const refused = vi.spyOn(vault.app.fileManager, 'processFrontMatter').mockImplementation((file, change) => ++writes === 2 ? Promise.reject(new Error('Locked')) : real(file, change));
	await plugin.changes.undo();
	refused.mockRestore();
	await plugin.changes.undo();
	expect([vault.properties(HEAT)['Rating'], vault.properties('Films/Ran.md')['Rating']]).toEqual([0, 0]);
});
