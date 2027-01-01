// A note whose properties cannot be read any more: the others are restored all the same, and it is once it is repaired
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { takeBack } from '../src/modules/screen/services/takeBack';
import { applyMerge, planMerge } from '../src/modules/screen/services/merger';
import { notices } from './support/obsidian';
import { startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const NAMES = ['A', 'B', 'C', 'D'];
const pathOf = (name: string) => `Films/${name}.md`;
const note = (name: string, id: number) => `---\nTitle: ${name}\nType: Movie\nTMDB ID: ${id}\nStatus: Watchlist\nRating: 2\ntags:\n  - tvtracker\n---\nAbout ${name}\n`;
const NOTES = Object.fromEntries(NAMES.map((name, i) => [pathOf(name), note(name, 100 + i)]));
let vault: FakeVault;
beforeEach(() => {
	vault = new FakeVault(NOTES);
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

const start = () => startPlugin(vault, { folder: 'Films' });
const said = () => notices.map(({ messageEl }) => messageEl.textContent).join('\n');
// A mistake made by hand in the properties, then mended
function broken(name: string): () => void {
	const good = vault.text(pathOf(name));
	// Obsidian keeps what it knew of a note that it cannot read
	vault.isLate = true;
	vault.write(pathOf(name), good.replace('Title: ', 'Title: [oops: "'));
	return () => { vault.write(pathOf(name), good); vault.isLate = false; vault.catchUp(); };
}
const ratings = (names = NAMES) => names.map(name => vault.properties(pathOf(name))['Rating']);
const bulk = (plugin: SeenAndNoted) => plugin.bulkRunner.bulk(plugin.library.all(), 1, async () => ({ Rating: 5 }));

describe.each(NAMES)('with %s unreadable', name => {
	const others = NAMES.filter(other => other !== name);

	test('a change of many notes is undone for the others, then for it, even after Obsidian was closed', async () => {
		const first = await start();
		await bulk(first);
		expect(ratings()).toEqual([5, 5, 5, 5]);
		const mend = broken(name);
		await first.undoing.undo();
		expect(ratings(others)).toEqual([2, 2, 2]);
		expect(said()).toContain('1 note is not restored yet');
		expect(said()).toContain(name);
		expect((await first.library.notes.bulks())[0]?.paths).toEqual([pathOf(name)]);
		// Asked again too early: nothing is lost
		await first.undoing.undo();
		mend();
		stopPlugin(first);
		const second = await startPlugin(vault);
		await second.undoing.undo();
		expect(NAMES.map(other => vault.text(pathOf(other)))).toEqual(Object.values(NOTES));
		expect(await second.library.notes.bulks()).toEqual([]);
	});

	test.each([['while it is open', false], ['after it was closed', true]])('titles changed at once are undone the same way, %s', async (_, isClosed) => {
		let plugin = await start();
		await plugin.bulkRunner.changeMany(plugin.library.all(), count => `${count}`, media => plugin.titles.setRating({ ...media, inBatch: true }, 4));
		if (isClosed) {
			stopPlugin(plugin);
			plugin = await startPlugin(vault);
		}
		const mend = broken(name);
		await plugin.undoing.undo();
		expect(ratings(others)).toEqual([2, 2, 2]);
		expect(said()).toContain('1 note is not restored yet');
		mend();
		await plugin.undoing.undo();
		expect(NAMES.map(other => vault.text(pathOf(other)))).toEqual(Object.values(NOTES));
		expect(said()).not.toContain('changed since');
	});
});

test('what the user wrote in the repaired note stays', async () => {
	const plugin = await start();
	await bulk(plugin);
	const mend = broken('B');
	await plugin.undoing.undo();
	mend();
	vault.write(pathOf('B'), vault.text(pathOf('B')).replace('Rating: 5', 'Rating: 1'));
	await plugin.undoing.undo();
	expect(ratings()).toEqual([2, 1, 2, 2]);
});

test('a merge: the note that fails does not stop the others', async () => {
	vault = new FakeVault({ ...NOTES, [pathOf('A bis')]: note('A', 100), 'Diary.md': 'See [[A bis]]\n', 'Club.md': '---\nnext: "[[A bis]]"\n---\n' });
	Object.assign(vault.app.fileManager, { generateMarkdownLink: (file: { basename: string }) => `[[${file.basename}]]` });
	Object.assign(vault.app.metadataCache, { fileToLinktext: (file: { basename: string }) => file.basename, resolvedLinks: { 'Diary.md': { [pathOf('A bis')]: 1 }, 'Club.md': { [pathOf('A bis')]: 1 } } });
	const plugin = await start();
	const at = (name: string) => plugin.library.at(pathOf(name)) ?? (() => { throw new Error(name); })();
	const before = Object.fromEntries(vault.paths.sort().map(path => [path, vault.text(path)]));
	await applyMerge(plugin, await planMerge(plugin, at('A'), [at('A bis')]));
	const good = vault.text('Club.md');
	vault.isLate = true;
	vault.write('Club.md', good.replace('next: ', 'next: ['));
	await plugin.undoing.undo();
	expect(vault.text('Diary.md')).toBe(before['Diary.md']);
	expect(said()).toContain('1 note is not restored yet');
	vault.write('Club.md', good);
	await plugin.undoing.undo();
	expect(Object.fromEntries(vault.paths.sort().map(path => [path, vault.text(path)]))).toEqual(before);
});

describe('the order of the way back', () => {
	const changes = ['a1', 'b1', 'a2', 'c1'];
	const run = async (fails: string[], isCancelled?: () => boolean) => {
		const done: string[] = [];
		const { left, failed } = await takeBack(changes, change => [change[0]], async change => { if (fails.includes(change)) throw new Error(change); done.push(change); }, isCancelled);
		return { done, left, failed: failed.map(({ path }) => path) };
	};
	test('the last one first', async () => expect(await run([])).toEqual({ done: ['c1', 'a2', 'b1', 'a1'], left: [], failed: [] }));
	test('an earlier change of the same note waits with the one that fails', async () => expect(await run(['a2'])).toEqual({ done: ['c1', 'b1'], left: ['a1', 'a2'], failed: ['a'] }));
	test('a later change of the same note is not asked again', async () => expect(await run(['a1'])).toEqual({ done: ['c1', 'a2', 'b1'], left: ['a1'], failed: ['a'] }));
});
