// What the user does by hand while a long operation runs is theirs: « Undo » of the operation leaves it alone, also
// when Obsidian was closed before the operation was over.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Media } from '../src/modules/screen/domain/media';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import { applyMerge, planMerge } from '../src/modules/screen/services/merger';
import { startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const note = (title: string, id: number) => `---\nTitle: ${title}\nType: Movie\nTMDB ID: ${id}\nStatus: Watchlist\nRating: 0\ntags:\n  - tvtracker\n---\nMy words\n`;
const NOTES = { 'Films/Alien.md': note('Alien', 348), 'Films/Heat.md': note('Heat', 949), 'Films/Ran.md': note('Ran', 11645), 'Films/Ran bis.md': note('Ran', 11645).replace('Rating: 0', 'Rating: 4'), 'Best.md': '---\nseen-and-noted: list\nranked: true\n---\n' };
const details = { id: 680, title: 'New', original_title: 'New', release_date: '1999-01-01', runtime: 90, genres: [], credits: { cast: [], crew: [] }, production_companies: [] } as unknown as TmdbDetails;

let vault: FakeVault;
let plugin: SeenAndNoted;
beforeEach(() => {
	// An operation left waiting by a failed test must not hold the next one
	delete (window as unknown as { seenAndNotedLeftover?: unknown }).seenAndNotedLeftover;
	vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T12:00:00Z') });
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vault = new FakeVault(NOTES);
	// What a list needs from Obsidian about links
	Object.assign(vault.app.fileManager, { generateMarkdownLink: (file: { basename: string }) => `[[${file.basename}]]` });
	Object.assign(vault.app.metadataCache, { fileToLinktext: (file: { basename: string }) => file.basename, resolvedLinks: {} });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function start(): Promise<SeenAndNoted> {
	const started = await startPlugin(vault, { folder: 'Films', apiKey: 'k', hiddenFeatures: [] });
	started.tmdb = { details: async () => details, noteDetails: async () => details } as unknown as SeenAndNoted['tmdb'];
	return started;
}
const at = (name: string) => {
	const media = plugin.library.at(`Films/${name}.md`);
	if (!media) throw new Error(`No ${name}`);
	return media;
};
const of = (name: string) => vault.properties(`Films/${name}.md`);
const pause = () => new Promise(resolve => setTimeout(resolve, 5));

// An operation on Alien, then Heat. It waits before Heat, the time for the user to do something.
async function during(run: (change: (media: Media) => Promise<void>) => Promise<unknown>, change: (media: Media) => Promise<unknown>) {
	let goOn = () => {};
	const held = new Promise<void>(resolve => { goOn = resolve; });
	let reached = () => {};
	const waiting = new Promise<void>(resolve => { reached = resolve; });
	const running = run(async media => {
		if (media.path.endsWith('Heat.md')) { reached(); await held; }
		await change(media);
	});
	await waiting;
	return { goOn, running };
}
const grouped = (change: (media: Media) => Promise<unknown>) => during(held => plugin.bulkRunner.changeMany([at('Alien'), at('Heat')], count => `${count}`, held), change);
const inBulk = () => during(held => plugin.bulkRunner.bulk([at('Alien'), at('Heat')], 1, async media => { await held(media); return { Rating: 3 }; }), async () => {});

const BY_HAND: Record<string, [() => Promise<unknown>, () => void]> = {
	'a rating of another title': [() => plugin.titles.setRating(at('Ran'), 2), () => expect(of('Ran')['Rating']).toBe(2)],
	'another property of a title already changed': [() => plugin.titles.setRewatch(at('Alien'), true), () => expect(of('Alien')['rewatch']).toBe(true)],
	'a rating of a title already changed': [() => plugin.titles.setRating(at('Alien'), 5), () => expect(of('Alien')['Rating']).toBe(5)],
	'a title added': [() => plugin.titles.addTitle('Movie', 680, { status: 'Watchlist', rating: null, watched: [] }), () => expect(vault.paths.some(path => path.includes('TMDB-M680'))).toBe(true)],
	'a title deleted': [() => plugin.titles.deleteTitle(at('Ran')), () => expect(vault.paths).not.toContain('Films/Ran.md')],
	'two notes merged': [async () => applyMerge(plugin, await planMerge(plugin, at('Ran'), [at('Ran bis')])), () => { expect(vault.paths).not.toContain('Films/Ran bis.md'); expect(of('Ran')['Rating']).toBe(4); }],
	'a list made': [() => plugin.lists.create('Mine', false, [at('Ran')]), () => expect(vault.paths.some(path => path.endsWith('Mine.md'))).toBe(true)],
};
const OPERATIONS = { 'titles changed at once': () => grouped(media => plugin.titles.setFavorite(media, true)), 'a change of many notes': inBulk };

describe.each(Object.entries(OPERATIONS))('by hand during %s', (_, operation) => {
	test.each(Object.entries(BY_HAND))('%s stays after Undo', async (_name, [byHand, isStillThere]) => {
		plugin = await start();
		const { goOn, running } = await operation();
		await byHand();
		goOn();
		await running;
		await pause();
		await plugin.undoing.undo();
		isStillThere();
		// The operation itself is taken back
		expect(of('Heat')['favorite'] ?? false).toBe(false);
		expect(of('Heat')['Rating']).toBe(0);
	});

	test.each(Object.entries(BY_HAND))('%s stays when Obsidian is closed, then Undo', async (_name, [byHand, isStillThere]) => {
		plugin = await start();
		await operation();
		await byHand();
		await pause();
		stopPlugin(plugin);
		delete (window as unknown as { seenAndNotedLeftover?: unknown }).seenAndNotedLeftover;
		plugin = await start();
		await plugin.undoing.undoBulk();
		isStillThere();
		expect(of('Alien')['favorite'] ?? false).toBe(false);
		if (of('Alien')['Rating'] !== 5) expect(of('Alien')['Rating']).toBe(0);
	});
});
