// Obsidian closed in the middle of an operation on notes, at every write in turn: the command "Undo" then brings
// everything back. The write that is cut never happens, or leaves half of a file of the plugin. Nothing after it happens.
import type { TFile } from 'obsidian';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import { Journal } from '../src/modules/screen/services/journal';
import { applyMerge, planMerge } from '../src/modules/screen/services/merger';
import { FOLDER, startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const note = (title: string, id: number, more = '') => `---\nTitle: ${title}\nType: Movie\nTMDB ID: ${id}\nStatus: Watchlist\nRating: 0\n${more}tags:\n  - tvtracker\n---\n# ${title}\n`;
const NOTES = {
	'Films/Heat.md': note('Heat', 949),
	'Films/Ran.md': note('Ran', 11645),
	'Films/Ran bis.md': note('Ran', 11645, 'watched:\n  - 2020-05-01\n'),
	'Films/Old (TMDB-M603).md': `---\nTitle: Old\nType: Movie\nTMDB ID: 603\nStatus: Watched\nRating: 1\nPoster: https://image.tmdb.org/t/p/original/p603.jpg\ntags:\n  - tvtracker\n---\n![](https://image.tmdb.org/t/p/original/p603.jpg)\n`,
	'Best.md': '---\nseen-and-noted: list\nranked: true\n---\n1. [[Ran bis]]\n2. [[Heat]]\n',
	'2027-01-15.md': 'Morning\n',
};
const details = (id: number): TmdbDetails => ({
	id, title: `Film ${id}`, original_title: `Original ${id}`, release_date: '1995-12-15', runtime: 100, overview: `About ${id}`, poster_path: `/p${id}.jpg`,
	genres: [{ name: 'Crime' }], credits: { cast: [], crew: [] }, production_companies: [],
}) as unknown as TmdbDetails;

// What the user has: every note, its properties and its text
const library = (vault: FakeVault) => Object.fromEntries(vault.paths.sort().map(path => [path, [vault.properties(path), vault.text(path).replace(/^---\n[\s\S]*?\n---\n/, '')]]));

// How much of the last write reached the disk. Obsidian empties a file before it fills it.
type Cut = 'nothing' | 'emptied' | 'half';

// From the write number "after", nothing reaches the disk any more, except what that one had begun
function closeObsidian(vault: FakeVault, after: number, how: Cut): { writes: number; cut: boolean; restore: () => void } {
	const state = { writes: 0, cut: false, restore: () => {} };
	const spies: { mockRestore(): void }[] = [];
	const guard = (owner: object, name: string) => {
		const real = (owner as Record<string, (...args: unknown[]) => Promise<unknown>>)[name] as (...args: unknown[]) => Promise<unknown>;
		spies.push(vi.spyOn(owner as Record<string, () => Promise<unknown>>, name).mockImplementation(((...args: unknown[]) => {
			const number = state.writes++;
			if (number < after) return real.apply(owner, args);
			state.cut = true;
			const [path, content] = args;
			const part = (text: string) => how === 'half' ? text.slice(0, text.length / 2) : '';
			if (number !== after || how === 'nothing') return new Promise(() => {});
			if (typeof content === 'string' && ['write', 'create', 'append'].includes(name)) void real.apply(owner, [path, part(content)]);
			if (['process', 'processFrontMatter'].includes(name)) void cutNote(vault, path as TFile, () => real.apply(owner, args), part);
			return new Promise(() => {});
		}) as never));
	};
	const { vault: files, fileManager } = vault.app;
	for (const name of ['create', 'process']) guard(files, name);
	for (const name of ['processFrontMatter', 'renameFile', 'trashFile']) guard(fileManager, name);
	for (const name of ['write', 'append', 'remove']) guard(files.adapter, name);
	state.restore = () => spies.forEach(spy => spy.mockRestore());
	return state;
}

// What it would have said, cut
async function cutNote(vault: FakeVault, { path }: TFile, write: () => Promise<unknown>, part: (text: string) => string): Promise<void> {
	const before = vault.text(path);
	await write();
	if (vault.text(path) !== before) vault.write(path, part(vault.text(path)));
}

const at = (plugin: SeenAndNoted, path: string) => {
	const media = plugin.library.at(path);
	if (!media) throw new Error(`No ${path}`);
	return media;
};
const found = (id: number, values: Parameters<typeof newTitle>[0]) => [`movie-${id}`, { type: 'Movie' as const, id, title: newTitle({ type: 'Movie', tmdbId: id, ...values }) }] as const;

const OPERATIONS: Record<string, (plugin: SeenAndNoted) => Promise<unknown>> = {
	'a change of many notes': plugin => plugin.bulkRunner.bulk(plugin.library.all(), 2, async () => ({ Rating: 5 })),
	'titles changed by hand at once': plugin => plugin.bulkRunner.changeMany(plugin.library.all(), count => `${count}`, media => plugin.titles.setFavorite(media, true)),
	'titles deleted at once': plugin => plugin.bulkRunner.changeMany(plugin.library.all(), count => `${count}`, media => plugin.titles.deleteTitle(media)),
	'viewings read in the daily notes': plugin => plugin.titles.addFromDaily([{ media: at(plugin, 'Films/Heat.md'), date: '2027-01-15', episodes: [], rating: 4, comment: 'Loud', isRest: false, key: 'heat', path: '2027-01-15.md', line: 'Heat', oldRating: null, isSure: true }]),
	'an import': plugin => plugin.imports.importMatches({ matches: new Map([
		found(949, { title: 'Heat', rating: 4.5, isWatched: true, viewings: [{ date: '2024-03-02', rating: 4.5, comment: 'Again', place: '', people: [] }], comment: 'A line', from: 'Letterboxd', text: 'Words' }),
		found(680, { title: 'New film', status: 'Watched', isWatched: true, lists: [{ name: 'Favourites', position: 1 }] }),
	]), notFound: [], failed: [] }, { writesComments: true }),
	// Both are one to undo
	'an import that goes on with the one before': async plugin => {
		await plugin.imports.importMatches({ matches: new Map([found(680, { title: 'New film', status: 'Watched' })]), notFound: [], failed: [] });
		// The date tells one operation from the next
		vi.setSystemTime(Date.now() + 60_000);
		await plugin.imports.importMatches({ matches: new Map([found(949, { title: 'Heat', rating: 4.5 }), found(681, { title: 'Another' })]), notFound: [], failed: [] }, { isMore: true });
	},
	'a title replaced': plugin => plugin.updates.replaceTitle(at(plugin, 'Films/Old (TMDB-M603).md'), 550),
	'a merge': async plugin => applyMerge(plugin, await planMerge(plugin, at(plugin, 'Films/Ran.md'), [at(plugin, 'Films/Ran bis.md')])),
};

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T12:00:00Z') }); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const SETTINGS = { folder: 'Films', apiKey: 'k', country: 'FR', language: 'en', dailyNote: true, offlinePosters: false, hiddenFeatures: [] };
const wait = () => new Promise(resolve => setTimeout(resolve, 5));
async function open(vault: FakeVault): Promise<SeenAndNoted> {
	const plugin = await startPlugin(vault, SETTINGS);
	plugin.tmdb = { details: async (_: string, id: number) => details(id), noteDetails: async (_: string, id: number) => details(id) } as unknown as SeenAndNoted['tmdb'];
	return plugin;
}

// A process that is gone leaves nothing to wait for
const forget = () => { delete (window as unknown as { seenAndNotedLeftover?: unknown }).seenAndNotedLeftover; };

// after: how many writes get through. Returns whether there was one more to cut.
async function runCut(vault: FakeVault, plugin: SeenAndNoted, run: (plugin: SeenAndNoted) => Promise<unknown>, after: number, how: Cut): Promise<boolean> {
	const closing = closeObsidian(vault, after, how);
	let isOver = false;
	void run(plugin).finally(() => { isOver = true; });
	for (let i = 0; i < 100 && !isOver && !closing.cut; i++) await wait();
	await wait();
	stopPlugin(plugin);
	closing.restore();
	forget();
	return closing.cut;
}

async function closedAt(run: (plugin: SeenAndNoted) => Promise<unknown>, after: number, how: Cut): Promise<boolean> {
	const vault = new FakeVault(NOTES);
	const first = await open(vault);
	const before = library(vault);
	const isCut = await runCut(vault, first, run, after, how);

	const second = await open(vault);
	await second.undoing.undo();
	await wait();
	expect(library(vault), `closed after ${after} writes`).toEqual(before);
	stopPlugin(second);
	forget();
	return isCut;
}

// The way back writes as many notes as the way there
async function undoClosedAt(run: (plugin: SeenAndNoted) => Promise<unknown>, after: number, how: Cut): Promise<boolean> {
	const vault = new FakeVault(NOTES);
	const first = await open(vault);
	const before = library(vault);
	await run(first);
	const isCut = await runCut(vault, first, plugin => plugin.undoing.undo(), after, how);

	const second = await open(vault);
	if (isCut) await second.undoing.undo();
	await wait();
	expect(library(vault), `undo closed after ${after} writes`).toEqual(before);
	stopPlugin(second);
	forget();
	return isCut;
}

describe.each<[string, Cut]>([['between two writes', 'nothing'], ['just after it emptied a file', 'emptied'], ['in the middle of a file', 'half']])('Obsidian closed %s', (_, how) => {
	test.each(Object.entries(OPERATIONS))('during %s: everything comes back', async (_, run) => {
		let after = 0;
		while (await closedAt(run, after, how)) after++;
		// It did write something, else nothing was tried
		expect(after).toBeGreaterThan(1);
	}, 60_000);

	test.each(Object.entries(OPERATIONS))('while %s is undone: undoing again finishes it', async (_, run) => {
		let after = 0;
		while (await undoClosedAt(run, after, how)) after++;
		expect(after).toBeGreaterThan(1);
	}, 60_000);
});

test('the journal is gone once the operation is over', async () => {
	const vault = new FakeVault(NOTES);
	const plugin = await open(vault);
	await plugin.bulkRunner.bulk(plugin.library.all(), 2, async () => ({ Rating: 5 }));
	await OPERATIONS['titles changed by hand at once']?.(plugin);
	expect(vault.file(`${FOLDER}/undo-journal.jsonl`)).toBeUndefined();
});

test('a line cut in the middle of the journal is left out', async () => {
	const vault = new FakeVault(NOTES);
	const entry = { path: 'Films/Heat.md', before: { Rating: 2 }, after: { Rating: 0 } };
	vault.setFile(`${FOLDER}/undo-journal.jsonl`, `${JSON.stringify({ date: '2027-01-15T11:00:00.000Z', isMore: false })}\n${JSON.stringify({ entry })}\n{"entry":{"pa`);
	const plugin = await open(vault);
	expect((await plugin.library.notes.bulks())[0]?.paths).toEqual(['Films/Heat.md']);
	await plugin.undoing.undo();
	expect(vault.properties('Films/Heat.md')['Rating']).toBe(2);
});

// A full disk can take a part of a line and refuse the rest, and Obsidian goes on
test('a line refused halfway does not take the next one with it', async () => {
	const vault = new FakeVault();
	const { adapter } = vault.app.vault;
	const journal = new Journal(adapter, 'journal.jsonl');
	await journal.start({ date: '2027-01-15T11:00:00.000Z', isMore: false });
	const append = adapter.append.bind(adapter);
	vi.spyOn(adapter, 'append').mockImplementationOnce(async (path, content) => {
		await append(path, content.slice(0, content.length / 2));
		throw new Error('Disk full');
	});
	await expect(journal.add({ number: 1 })).rejects.toThrow('Disk full');
	await journal.add({ number: 2 });
	expect((await journal.read())?.lines).toEqual([{ number: 2 }]);
});

// Anything can be in a file that a synchronisation mixed up: it must not stop what comes after
test('a line of the journal that says nothing is left out', async () => {
	const vault = new FakeVault(NOTES);
	vault.setFile(`${FOLDER}/undo-journal.jsonl`, `${JSON.stringify({ date: '2027-01-15T11:00:00.000Z', isMore: false })}\nnull\n12\n"entry"\n`);
	const plugin = await open(vault);
	await plugin.bulkRunner.bulk(plugin.library.all(), 2, async () => ({ Rating: 5 }));
	expect(vault.properties('Films/Heat.md')['Rating']).toBe(5);
});

// The way back that the disk refused must be saved before another operation writes over the journal
test('a way back that was refused is not lost by an operation that changes nothing', async () => {
	const vault = new FakeVault(NOTES);
	const first = await open(vault);
	const before = library(vault);
	const { adapter } = vault.app.vault;
	const write = adapter.write.bind(adapter);
	const refused = vi.spyOn(adapter, 'write').mockImplementation(async (path, content) => {
		if (/undo(-next)?\.json$/.test(path)) throw new Error('Refused');
		await write(path, content);
	});
	await first.bulkRunner.bulk(first.library.all(), 2, async () => ({ Rating: 5 }));
	refused.mockRestore();
	await first.bulkRunner.changeMany(first.library.all(), count => `${count}`, async () => {});
	stopPlugin(first);
	forget();

	const second = await open(vault);
	await second.undoing.undo();
	expect(library(vault)).toEqual(before);
});
