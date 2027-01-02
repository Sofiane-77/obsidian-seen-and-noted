// An undo that is not over, because a note could not be read, it was stopped or Obsidian was closed: what comes next
// must not make it forgotten
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import { applyMerge, planMerge } from '../src/modules/screen/services/merger';
import { FOLDER, startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const NAMES = ['A', 'B', 'C'];
const pathOf = (name: string) => `Films/${name}.md`;
const note = (name: string, id: number) => `---\nTitle: ${name}\nType: Movie\nTMDB ID: ${id}\nStatus: Watchlist\nRating: 2\ntags:\n  - tvtracker\n---\nAbout ${name}\n`;
const NOTES = Object.fromEntries(NAMES.map((name, i) => [pathOf(name), note(name, 100 + i)]));
const details = { id: 102, title: 'C', original_title: 'C', release_date: '1999-01-01', runtime: 90, genres: [], credits: { cast: [], crew: [] }, production_companies: [] } as unknown as TmdbDetails;
let vault: FakeVault;
beforeEach(() => {
	vault = new FakeVault(NOTES);
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

async function start(): Promise<SeenAndNoted> {
	const plugin = await startPlugin(vault, { folder: 'Films', apiKey: 'k', language: 'en' });
	plugin.tmdb = { details: async () => details, noteDetails: async () => details } as unknown as SeenAndNoted['tmdb'];
	return plugin;
}
function broken(path: string): () => void {
	const good = vault.text(path);
	vault.isLate = true;
	vault.write(path, good.replace('---\n', '---\noops: ["\n'));
	return () => { vault.write(path, good); vault.isLate = false; vault.catchUp(); };
}
const rating = (name: string) => vault.properties(pathOf(name))['Rating'];
const at = (plugin: SeenAndNoted, name: string) => {
	const media = plugin.library.at(pathOf(name));
	if (!media) throw new Error(`No ${name}`);
	return media;
};
const rate = (plugin: SeenAndNoted, names: string[], value: number) => plugin.bulkRunner.bulk(names.map(name => at(plugin, name)), 1, async () => ({ Rating: value }));
// Two operations never have the same date
const later = () => new Promise(resolve => setTimeout(resolve, 3));

// A is left, the others are back
async function halfUndone(plugin: SeenAndNoted): Promise<void> {
	await rate(plugin, NAMES, 5);
	const mend = broken(pathOf('A'));
	await plugin.undoing.undo();
	mend();
	expect(NAMES.map(rating)).toEqual([5, 2, 2]);
	await later();
}

const NEXT: Record<string, (plugin: SeenAndNoted) => Promise<unknown>> = {
	'another change of many notes': plugin => rate(plugin, ['B', 'C'], 4),
	'one title updated': plugin => plugin.updates.refreshNote(at(plugin, 'C')),
	'an operation cut by Obsidian': async plugin => {
		const { adapter } = vault.app.vault;
		const write = adapter.write.bind(adapter);
		const cut = vi.spyOn(adapter, 'write').mockImplementation((path, content) => path.includes('/undo') && content.includes('"entries"') ? new Promise(() => {}) : write(path, content));
		void rate(plugin, ['B', 'C'], 4);
		await vi.waitFor(() => expect([rating('B'), rating('C')]).toEqual([4, 4]), { timeout: 60_000 });
		await later();
		cut.mockRestore();
	},
};

describe.each(Object.entries(NEXT))('after %s', (_, next) => {
	test.each([['at once', false], ['after Obsidian was closed', true]])('what was left is still undone, %s', async (_, isClosed) => {
		let plugin = await start();
		await halfUndone(plugin);
		const before = { B: vault.text(pathOf('B')), C: vault.text(pathOf('C')) };
		await next(plugin);
		if (isClosed || next === NEXT['an operation cut by Obsidian']) {
			stopPlugin(plugin);
			delete (window as unknown as { seenAndNotedLeftover?: unknown }).seenAndNotedLeftover;
			plugin = await start();
		}
		expect(await plugin.library.notes.bulks()).toHaveLength(2);
		await plugin.undoing.undoBulk();
		expect([vault.text(pathOf('B')), rating('C'), rating('A')]).toEqual([before.B, 2, 5]);
		await plugin.undoing.undoBulk();
		expect(rating('A')).toBe(2);
		expect(vault.file(`${FOLDER}/undo.json`)).toBeUndefined();
	});
});

test('what was left can be undone alone, without the operation that came after', async () => {
	const plugin = await start();
	await halfUndone(plugin);
	await rate(plugin, ['B', 'C'], 4);
	const [last, left] = await plugin.library.notes.bulks();
	expect([last?.paths, left?.paths]).toEqual([['B', 'C'].map(pathOf), [pathOf('A')]]);
	await plugin.undoing.undoBulk(left?.at);
	expect(NAMES.map(rating)).toEqual([2, 4, 4]);
	expect((await plugin.library.notes.bulks()).map(({ paths }) => paths)).toEqual([['B', 'C'].map(pathOf)]);
	await plugin.undoing.undoBulk();
	expect(NAMES.map(rating)).toEqual([2, 2, 2]);
});

test('an undo that the user stopped is not forgotten either', async () => {
	const plugin = await start();
	await rate(plugin, NAMES, 5);
	let done = 0;
	await plugin.library.notes.undo(() => done++, () => done > 0);
	expect(NAMES.map(rating)).toEqual([5, 5, 2]);
	await later();
	await rate(plugin, ['C'], 4);
	await plugin.undoing.undoBulk();
	await plugin.undoing.undoBulk();
	expect(NAMES.map(rating)).toEqual([2, 2, 2]);
});

test('a change that nobody began to undo still gives way to the next one', async () => {
	const plugin = await start();
	await rate(plugin, NAMES, 5);
	await later();
	await rate(plugin, ['C'], 4);
	expect(await plugin.library.notes.bulks()).toHaveLength(1);
});

test('a merge that is half undone stays behind the next one', async () => {
	vault = new FakeVault({ ...NOTES, [pathOf('A bis')]: note('A', 100), [pathOf('B bis')]: note('B', 101), 'Club.md': '---\nnext: "[[A bis]]"\n---\n' });
	Object.assign(vault.app.fileManager, { generateMarkdownLink: (file: { basename: string }) => `[[${file.basename}]]` });
	Object.assign(vault.app.metadataCache, { fileToLinktext: (file: { basename: string }) => file.basename, resolvedLinks: { 'Club.md': { [pathOf('A bis')]: 1 } } });
	const texts = () => Object.fromEntries(vault.paths.sort().map(path => [path, vault.text(path)]));
	const before = texts();
	const first = await start();
	const merge = async (name: string) => applyMerge(first, await planMerge(first, at(first, name), [at(first, `${name} bis`)]));
	await merge('A');
	const mend = broken('Club.md');
	await first.undoing.undo();
	mend();
	await later();
	await merge('B');
	stopPlugin(first);
	const second = await start();
	const items = await second.history.load();
	const line = items.find(({ path }) => path === pathOf('A'));
	if (!line) throw new Error('No line');
	// The line of the older one still works, then the last one
	await second.changes.undo(second.history.changeOf(line));
	expect(vault.text('Club.md')).toBe(before['Club.md']);
	await second.undoing.undo();
	expect(texts()).toEqual(before);
	expect(vault.file(`${FOLDER}/merge.json`)).toBeUndefined();
});
