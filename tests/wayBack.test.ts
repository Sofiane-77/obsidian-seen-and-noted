// The way back when things have moved since: the user wrote in a note, Obsidian was closed, or something failed halfway.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { OwnField } from '../src/modules/screen/domain/fields';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import { applyMerge, planMerge } from '../src/modules/screen/services/merger';
import { notices } from './support/obsidian';
import { startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const note = (values: string, text = '') => `---\n${values}\ntags:\n  - tvtracker\n---\n${text}`;
const movie = (title: string, id: number, more = 'Status: Watchlist\nRating: 0', text = '') => note(`Title: ${title}\nType: Movie\nTMDB ID: ${id}\n${more}`, text);
const NOTES = {
	'Films/Heat.md': movie('Heat', 949, undefined, 'My words\n'),
	'Films/Ran.md': movie('Ran', 11645),
	'Films/Ran bis.md': movie('Ran', 11645, 'Status: Watched\nRating: 4\nwatched:\n  - 2020-05-01'),
	'Diary.md': 'Tonight [[Ran bis]] again.\n',
	'Club.md': '---\nnext: "[[Ran bis]]"\n---\nBring snacks.\n',
};

const details = { id: 680, title: 'New', original_title: 'New', release_date: '1999-01-01', runtime: 90, genres: [], credits: { cast: [], crew: [] }, production_companies: [] } as unknown as TmdbDetails;
let vault: FakeVault;
beforeEach(() => {
	vault = new FakeVault(NOTES);
	// What a merge needs from Obsidian about links
	Object.assign(vault.app.fileManager, { generateMarkdownLink: (file: { basename: string }) => `[[${file.basename}]]` });
	Object.assign(vault.app.metadataCache, { fileToLinktext: (file: { basename: string }) => file.basename, resolvedLinks: { 'Diary.md': { 'Films/Ran bis.md': 1 }, 'Club.md': { 'Films/Ran bis.md': 1 } } });
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

const start = (settings: object = {}) => startPlugin(vault, { folder: 'Films', ...settings });
async function reopen(plugin: SeenAndNoted): Promise<SeenAndNoted> {
	stopPlugin(plugin);
	return startPlugin(vault);
}
const at = (plugin: SeenAndNoted, name: string) => {
	const media = plugin.library.at(`Films/${name}.md`);
	if (!media) throw new Error(`No ${name}`);
	return media;
};
const merge = async (plugin: SeenAndNoted, kept: string, gone: string) => applyMerge(plugin, await planMerge(plugin, at(plugin, kept), [at(plugin, gone)]));
const texts = () => Object.fromEntries(vault.paths.sort().map(path => [path, [vault.properties(path), vault.text(path).replace(/^---\n[\s\S]*?\n---\n/, '')]]));
const newest = async (plugin: SeenAndNoted) => {
	const items = await plugin.history.load();
	const item = items[items.length - 1];
	if (!item) throw new Error('No history');
	return item;
};

describe('a merge undone', () => {
	test('moves the links of other notes, then puts them back', async () => {
		const plugin = await start();
		const before = texts();
		await merge(plugin, 'Ran', 'Ran bis');
		expect(vault.text('Diary.md')).toBe('Tonight [[Ran]] again.\n');
		expect(vault.properties('Club.md')['next']).toBe('[[Ran]]');
		await plugin.undoing.undo();
		expect(texts()).toEqual(before);
	});

	test('keeps what the user wrote since, in the kept note and in the others', async () => {
		const plugin = await start();
		await merge(plugin, 'Ran', 'Ran bis');
		vault.write('Films/Ran.md', `${vault.text('Films/Ran.md')}Added later.\n`);
		vault.write('Diary.md', `${vault.text('Diary.md')}A new line.\n`);
		vault.write('Club.md', `${vault.text('Club.md')}And drinks.\n`);
		await plugin.undoing.undo();
		expect(vault.properties('Films/Ran.md')).toMatchObject({ Status: 'Watchlist', Rating: 0 });
		expect(vault.text('Films/Ran.md')).toContain('Added later.');
		expect(vault.text('Diary.md')).toBe('Tonight [[Ran bis]] again.\nA new line.\n');
		expect(vault.properties('Club.md')['next']).toBe('[[Ran bis]]');
		expect(vault.text('Club.md')).toContain('And drinks.');
		expect(vault.paths).toContain('Films/Ran bis.md');
	});

	test('after Obsidian was closed, from the history', async () => {
		const first = await start();
		const before = texts();
		await merge(first, 'Ran', 'Ran bis');
		const second = await reopen(first);
		expect(second.history.canUndo(await newest(second))).toBe(true);
		await second.undoing.undo();
		expect(texts()).toEqual(before);
		expect((await newest(second)).state).toBe('undone');
	});

	test('a merge that fails changes nothing, and the one before can still be undone', async () => {
		const plugin = await start();
		const before = texts();
		await merge(plugin, 'Ran', 'Ran bis');
		const between = texts();
		vi.spyOn(vault.app.fileManager, 'trashFile').mockRejectedValueOnce(new Error('Locked'));
		await expect(merge(plugin, 'Heat', 'Ran')).rejects.toThrow('Locked');
		expect(texts()).toEqual(between);
		const second = await reopen(plugin);
		await second.undoing.undo();
		expect(texts()).toEqual(before);
	});
});

describe('from the history, after Obsidian was closed', () => {
	test('a deleted title comes back', async () => {
		const first = await start();
		const before = texts();
		await first.titles.deleteTitle(at(first, 'Heat'));
		const second = await reopen(first);
		expect(second.history.canUndo(await newest(second))).toBe(true);
		await second.undoing.undo();
		expect(texts()).toEqual(before);
		expect(second.history.canUndo(await newest(second))).toBe(false);
	});

	async function added(): Promise<SeenAndNoted> {
		const plugin = await start({ apiKey: 'k' });
		plugin.tmdb = { details: async () => details, noteDetails: async () => details } as unknown as SeenAndNoted['tmdb'];
		await plugin.titles.addTitle('Movie', 680, { status: 'Watchlist', rating: null, watched: [] });
		return reopen(plugin);
	}
	test('an added title is taken away', async () => {
		const plugin = await added();
		expect(plugin.history.canUndo(await newest(plugin))).toBe(true);
		await plugin.undoing.undo();
		expect(vault.paths.sort()).toEqual(Object.keys(NOTES).sort());
		expect(plugin.history.canUndo(await newest(plugin))).toBe(false);
	});
	test('an added title the user wrote in since is kept', async () => {
		const plugin = await added();
		const path = vault.paths.find(path => path.includes('TMDB-M680')) ?? '';
		vault.write(path, `${vault.text(path)}My notes on it.\n`);
		await plugin.undoing.undo();
		expect(vault.text(path)).toContain('My notes on it.');
		expect((await newest(plugin)).state).toBe('late');
	});

	test('a renamed property of the user is renamed back', async () => {
		vault = new FakeVault({ 'Films/Heat.md': movie('Heat', 949, 'Status: Watchlist\nlent: Ann') });
		const field: OwnField = { name: 'lent', label: '', kind: 'text', options: [], type: '' };
		const first = await start({ ownFields: [field] });
		await first.userFields.changeField(field, { ...field, name: 'loaned' });
		const second = await reopen(first);
		expect(second.history.canUndo(await newest(second))).toBe(true);
		await second.undoing.undo();
		expect(vault.properties('Films/Heat.md')).toMatchObject({ lent: 'Ann' });
		expect(vault.properties('Films/Heat.md')['loaned']).toBeUndefined();
		expect(second.settings.ownFields.map(({ name }) => name)).toEqual(['lent']);
	});
});

test('titles changed at once and one changed again since: the others come back, and it is said', async () => {
	const plugin = await start();
	const both = [at(plugin, 'Heat'), at(plugin, 'Ran')];
	await plugin.bulkRunner.changeMany(both, count => `${count}`, media => plugin.titles.setRating(media, 3, true));
	vault.write('Films/Heat.md', vault.text('Films/Heat.md').replace('Rating: 3', 'Rating: 5'));
	notices.length = 0;
	await plugin.changes.undo();
	expect(vault.properties('Films/Heat.md')['Rating']).toBe(5);
	expect(vault.properties('Films/Ran.md')['Rating']).toBe(0);
	expect(notices.map(({ messageEl }) => messageEl.textContent).join()).toContain('1 of 2');
});

test('an import undone keeps the new note the user has written in, and takes the untouched one', async () => {
	const plugin = await start({ apiKey: 'k' });
	const title = (id: number) => [`movie-${id}`, { type: 'Movie' as const, id, title: newTitle({ type: 'Movie', tmdbId: id, title: `New ${id}` }) }] as const;
	const of = async (_: string, id: number) => ({ ...details, id, title: `New ${id}` });
	plugin.tmdb = { details: of, noteDetails: of } as unknown as SeenAndNoted['tmdb'];
	await plugin.imports.importMatches({ matches: new Map([title(1), title(2)]), notFound: [], failed: [] });
	const made = vault.paths.filter(path => /TMDB-M[12]\)/.test(path)).sort();
	expect(made).toHaveLength(2);
	const [written = '', untouched = ''] = made;
	vault.write(written, `${vault.text(written)}Seen it twice.\n`);
	// Touched without a change, as a synchronisation does
	vault.write(untouched, vault.text(untouched));
	const second = await reopen(plugin);
	await second.undoing.undo();
	expect(vault.paths).toContain(written);
	expect(vault.paths).not.toContain(untouched);
});

test.each([['at once', false], ['after Obsidian was closed', true]])('a change of a property of the user is taken back whole, %s', async (_, isClosed) => {
	const before: OwnField = { name: 'lent', label: 'Lent to', kind: 'text', options: [], type: '' };
	let plugin = await start({ ownFields: [before] });
	await plugin.userFields.changeField(before, { ...before, name: 'loaned', label: 'Loaned to', kind: 'choice', options: ['Ann'], type: 'Movie' });
	if (isClosed) plugin = await reopen(plugin);
	await plugin.undoing.undo();
	expect(plugin.settings.ownFields).toEqual([before]);
});

test('a part of a property of the user changed again since is left as it is', async () => {
	const before: OwnField = { name: 'lent', label: 'Lent to', kind: 'text', options: [], type: '' };
	const plugin = await start({ ownFields: [before] });
	await plugin.userFields.changeField(before, { ...before, label: 'Loaned to', kind: 'list' });
	plugin.settings.ownFields = plugin.settings.ownFields.map(field => ({ ...field, label: 'Borrowed by' }));
	await plugin.undoing.undo();
	expect(plugin.settings.ownFields).toEqual([{ ...before, label: 'Borrowed by' }]);
});
