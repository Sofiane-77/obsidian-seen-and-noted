import type { App } from 'obsidian';
import { describe, expect, test, vi } from 'vitest';
import type { Kept } from '../src/modules/screen/domain/kept';
import { Library } from '../src/modules/screen/library';
import { DEFAULT_SETTINGS, type SeenAndNotedSettings } from '../src/modules/screen/settings';
import { FakeVault } from './support/vault';

vi.stubGlobal('window', globalThis);

const HEAT = 'Films/Heat.md';
const UNDO = 'undo.json';
const TEXT = '# My notes\n\nSeen with [[Alex]]. A table:\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n---\n\nRating: not a property\n';
const NOTE = `---\nTitle: Heat\nType: Movie\nTMDB ID: 949\nStatus: Watchlist\nRating: 0\nmine: kept\ntags:\n  - tvtracker\n---\n${TEXT}`;
const never = () => false;
const quiet = () => undefined;

function open(notes: Record<string, string> = { [HEAT]: NOTE }, changes: Partial<SeenAndNotedSettings> = {}) {
	const vault = new FakeVault(notes);
	const settings: SeenAndNotedSettings = { ...DEFAULT_SETTINGS, folder: 'Films', ...changes };
	return { vault, settings, library: new Library(vault.app as App, () => settings, UNDO) };
}
const textOf = (vault: FakeVault, path = HEAT) => vault.text(path).replace(/^---\r?\n[\s\S]*?\n---\r?\n/, '');
function sure<T>(value: T | null | undefined): T {
	if (value === null || value === undefined) throw new Error('Nothing was changed');
	return value;
}

describe('update', () => {
	test('changes only what is asked and gives it all back', async () => {
		const { vault, library } = open();
		const entry = sure(await library.update({ path: HEAT }, { Status: 'Watched', favorite: true }));
		expect(vault.properties(HEAT)).toEqual({ 'Title': 'Heat', 'Type': 'Movie', 'TMDB ID': 949, 'Status': 'Watched', 'Rating': 0, 'mine': 'kept', 'tags': ['tvtracker'], 'favorite': true });
		expect(textOf(vault)).toBe(TEXT);
		expect(entry).toEqual({ path: HEAT, before: { Status: 'Watchlist', favorite: undefined }, after: { Status: 'Watched', favorite: true } });
		expect(await library.restore(entry)).toBe(true);
		expect(vault.text(HEAT)).toBe(NOTE);
	});

	test('undefined takes a property away', async () => {
		const { vault, library } = open();
		const entry = sure(await library.update({ path: HEAT }, { Rating: undefined }));
		expect(vault.properties(HEAT)).not.toHaveProperty('Rating');
		await library.restore(entry);
		expect(vault.properties(HEAT)['Rating']).toBe(0);
	});

	test('the same value writes nothing', async () => {
		const { vault, library } = open();
		const { mtime } = vault.at(HEAT).stat;
		expect(await library.update({ path: HEAT }, { Status: 'Watchlist' })).toBeNull();
		expect(vault.at(HEAT).stat.mtime).toBe(mtime);
	});

	test('counts on the note, not on the late cache of Obsidian', async () => {
		const { vault, library } = open();
		vault.isLate = true;
		const add = (current: Record<string, unknown>) => ({ Rating: Number(current['Rating']) + 1 });
		await library.update({ path: HEAT }, add);
		await library.update({ path: HEAT }, add);
		expect(vault.properties(HEAT)['Rating']).toBe(2);
		expect(library.frontmatter({ path: HEAT })['Rating']).toBe(0);
		vault.catchUp();
		expect(library.frontmatter({ path: HEAT })['Rating']).toBe(2);
	});

	test('a note keeps the name a property has in it, new notes get the chosen one', async () => {
		const renamed = { propertyNames: { Rating: 'Note' }, formerNames: { Rating: ['Avis'] } };
		const { vault, library } = open({
			'Films/Chosen.md': '---\nNote: 1\n---\n', 'Films/Former.md': '---\nAvis: 1\n---\n', 'Films/Usual.md': '---\nRating: 1\n---\n', 'Films/None.md': '---\nTitle: None\n---\n',
		}, renamed);
		for (const path of vault.paths) await library.update({ path }, { Rating: 4 });
		expect(vault.paths.map(path => vault.properties(path))).toEqual([{ Note: 4 }, { Avis: 4 }, { Rating: 4 }, { Title: 'None', Note: 4 }]);
	});

	test('the text keeps its Windows line ends', async () => {
		const { vault, library } = open({ [HEAT]: NOTE.replace(/\n/g, '\r\n') });
		const entry = sure(await library.update({ path: HEAT }, { Rating: 4 }));
		expect(vault.properties(HEAT)).toMatchObject({ 'Title': 'Heat', 'TMDB ID': 949, 'Rating': 4 });
		expect(textOf(vault)).toBe(TEXT.replace(/\n/g, '\r\n'));
		await library.restore(entry);
		expect(textOf(vault)).toBe(TEXT.replace(/\n/g, '\r\n'));
		expect(vault.properties(HEAT)['Rating']).toBe(0);
	});

	test('a note that is gone is said, not made again', async () => {
		const { vault, library } = open();
		await expect(library.update({ path: 'Films/Ran.md' }, { Rating: 4 })).rejects.toThrow('Note not found');
		expect(vault.paths).toEqual([HEAT]);
	});
});

describe('restore', () => {
	test('leaves alone what was changed since', async () => {
		const { vault, library } = open();
		const entry = sure(await library.update({ path: HEAT }, { Status: 'Watched', Rating: 4 }));
		vault.write(HEAT, vault.text(HEAT).replace('Rating: 4', 'Rating: 5'));
		expect(await library.restore(entry)).toBe(true);
		expect(vault.properties(HEAT)).toMatchObject({ Status: 'Watchlist', Rating: 5 });
	});

	test('says when everything was changed since or when the note is gone', async () => {
		const { vault, library } = open();
		const entry = sure(await library.update({ path: HEAT }, { Rating: 4 }));
		vault.write(HEAT, vault.text(HEAT).replace('Rating: 4', 'Rating: 5'));
		const now = vault.text(HEAT);
		expect(await library.restore(entry)).toBe(false);
		expect(vault.text(HEAT)).toBe(now);
		await library.trash({ path: HEAT });
		expect(await library.restore(entry)).toBeNull();
	});

	test('gives back the name of the note', async () => {
		const { vault, library } = open();
		const entry = sure(await library.update({ path: HEAT }, { Rating: 4 }));
		const file = vault.at(HEAT);
		expect(await library.rename(HEAT, 'Films/Heat (1995).md')).toBe(true);
		expect(await library.restore({ ...entry, path: 'Films/Heat (1995).md', oldPath: HEAT })).toBe(true);
		expect(vault.at(HEAT)).toBe(file);
		expect(vault.text(HEAT)).toBe(NOTE);
	});

	test('never takes the name of another note', async () => {
		const { vault, library } = open({ [HEAT]: NOTE, 'Films/Ran.md': '---\nTitle: Ran\n---\n' });
		expect(await library.rename(HEAT, 'Films/Ran.md')).toBe(false);
		expect(vault.properties('Films/Ran.md')).toEqual({ Title: 'Ran' });
	});

	test('undoes a conversion of names and lists', async () => {
		const note = '---\nRating: 4\nGenre: Crime, Drama\nTitle: Heat\n---\nText\n';
		const { vault, library } = open({ [HEAT]: note }, { propertyNames: { Rating: 'Note' }, listFormat: 'list', propertyOrder: ['Title', 'Rating', 'Genre'] });
		const entry = sure(await library.convert({ path: HEAT }));
		expect(vault.text(HEAT)).toBe('---\nTitle: Heat\nNote: 4\nGenre:\n  - Crime\n  - Drama\n---\nText\n');
		expect(await library.restore(entry)).toBe(true);
		expect(vault.text(HEAT)).toBe(note);
	});
});

describe('the text of a note', () => {
	test('links are replaced in the text and never in the properties', async () => {
		const note = '---\nPoster: "[[old.jpg]]"\n---\n![[old.jpg]] and [[old.jpg]], not [[older.jpg]]\n';
		const { vault, library } = open({ [HEAT]: note });
		const links = await library.replaceLinks(HEAT, [['[[old.jpg]]', '[[new.jpg]]'], ['[[missing]]', '[[x]]']]);
		expect(links).toEqual([['[[old.jpg]]', '[[new.jpg]]']]);
		expect(vault.text(HEAT)).toBe('---\nPoster: "[[old.jpg]]"\n---\n![[new.jpg]] and [[new.jpg]], not [[older.jpg]]\n');
		await library.restore({ path: HEAT, before: {}, after: {}, links });
		expect(vault.text(HEAT)).toBe(note);
	});

	const kept: Kept = { from: 'Letterboxd', fields: [['Shelf', 'Crime']], text: 'A line' };

	test('what an import keeps is added once, then taken back', async () => {
		const { vault, library } = open();
		const block = sure(await library.writeKept(HEAT, kept, 'Imported', {}));
		expect(vault.text(HEAT).startsWith(NOTE)).toBe(true);
		expect(vault.text(HEAT)).toContain('> [!imported|');
		expect(await library.writeKept(HEAT, kept, 'Imported', {})).toBeNull();
		expect(await library.restore({ path: HEAT, before: {}, after: {}, block })).toBe(true);
		expect(vault.text(HEAT)).toBe(NOTE);
	});

	test('what the user writes after the block stays', async () => {
		const { vault, library } = open();
		const block = sure(await library.writeKept(HEAT, kept, 'Imported', {}));
		vault.write(HEAT, `${vault.text(HEAT)}\nWritten later\n`);
		await library.restore({ path: HEAT, before: {}, after: {}, block });
		expect(vault.text(HEAT)).toBe(`${NOTE}\nWritten later\n`);
	});

	const episodes = (name: string) => `> [!episodes|seen-and-noted]- Episodes\n> **Season 1**\n>\n> - S1E1 · 2008-01-20 · ${name}`;

	test('the episodes are written, replaced and removed without touching the rest', async () => {
		const { vault, library } = open();
		const added = sure(await library.writeEpisodes(HEAT, () => episodes('Pilot')));
		vault.write(HEAT, `${vault.text(HEAT)}\nWritten later\n`);
		const first = vault.text(HEAT);

		const replaced = sure(await library.writeEpisodes(HEAT, known => {
			expect(known.get(1)?.map(({ name }) => name)).toEqual(['Pilot']);
			return episodes('Pilot, again');
		}));
		expect(vault.text(HEAT)).toBe(first.replace('Pilot', 'Pilot, again'));
		await library.restore({ path: HEAT, before: {}, after: {}, block: replaced });
		expect(vault.text(HEAT)).toBe(first);

		const removed = sure(await library.writeEpisodes(HEAT, null));
		expect(vault.text(HEAT)).toBe(`${NOTE}\nWritten later\n`);
		await library.restore({ path: HEAT, before: {}, after: {}, block: removed });
		expect(vault.text(HEAT)).toBe(first);

		await library.restore({ path: HEAT, before: {}, after: {}, block: added });
		expect(vault.text(HEAT)).toBe(`${NOTE}\nWritten later\n`);
	});

	test('the same episodes with Windows line ends write nothing', async () => {
		const { vault, library } = open({ [HEAT]: `${NOTE}\n${episodes('Pilot')}\n`.replace(/\n/g, '\r\n') });
		const before = vault.text(HEAT);
		expect(await library.writeEpisodes(HEAT, () => episodes('Pilot'))).toBeNull();
		expect(vault.text(HEAT)).toBe(before);
	});
});

describe('create and bringBack', () => {
	test('a new note is read back as the title it is', async () => {
		const { vault, library } = open({}, { propertyNames: { Rating: 'Note' } });
		const { file, problem } = await library.create('Movie', 949, { 'Title': 'Heat', 'Type': 'Movie', 'TMDB ID': 949, 'Status': 'Watchlist', 'Rating': 0, 'release_date': '1995-12-15' }, 'First words');
		expect(problem).toBe('');
		expect(file.path.startsWith('Films/')).toBe(true);
		expect(vault.properties(file.path)).toMatchObject({ 'Title': 'Heat', 'TMDB ID': 949, 'Note': 0, 'tags': expect.arrayContaining(['tvtracker']) as unknown });
		expect(vault.text(file.path).endsWith('\n\nFirst words\n')).toBe(true);
		library.invalidate();
		expect(library.find('Movie', 949)?.title).toBe('Heat');
	});

	test('two titles with the same name are two notes', async () => {
		const { vault, library } = open({}, { fileName: '{{title}}' });
		const add = (id: number) => library.create('Movie', id, { 'Title': 'Heat', 'Type': 'Movie', 'TMDB ID': id });
		await add(949);
		await add(950);
		expect(vault.paths).toEqual(['Films/Heat.md', 'Films/Heat (TMDB-M950).md']);
		expect(vault.properties('Films/Heat.md')['TMDB ID']).toBe(949);
	});

	test('a deleted note comes back with its text and its dates', async () => {
		const { vault, library } = open();
		const { ctime, mtime } = vault.at(HEAT).stat;
		await library.trash({ path: HEAT });
		expect(vault.trashed).toEqual([HEAT]);
		expect(await library.bringBack(HEAT, NOTE, { ctime, mtime })).toBe(true);
		expect(vault.text(HEAT)).toBe(NOTE);
		expect(vault.at(HEAT).stat).toMatchObject({ ctime, mtime });
	});

	test('it never replaces a note made since', async () => {
		const { vault, library } = open();
		expect(await library.bringBack(HEAT, 'old', { ctime: 1, mtime: 1 })).toBe(false);
		expect(vault.text(HEAT)).toBe(NOTE);
	});
});

describe('saveUndo then undo', () => {
	const RAN = 'Films/Ran.md';
	const ran = NOTE.replace('Heat', 'Ran');

	test('puts everything back, also after Obsidian was closed', async () => {
		const { vault, settings, library } = open({ [HEAT]: NOTE, [RAN]: ran });
		const entries = [
			sure(await library.update({ path: HEAT }, { Rating: undefined, favorite: true })),
			sure(await library.update({ path: RAN }, { Rating: 3 })),
		];
		await library.saveUndo(entries);
		const { file } = await library.create('Movie', 1, { Title: 'New', Type: 'Movie' });
		await library.saveUndo([], [{ path: file.path, mtime: file.stat.mtime }], true);

		const next = new Library(vault.app, () => settings, UNDO);
		expect((await next.bulk())?.paths).toEqual([HEAT, RAN, file.path]);
		const steps: string[] = [];
		expect(await next.undo((done, total) => steps.push(`${done}/${total}`), never)).toBe(3);
		expect(steps).toEqual(['1/3', '2/3', '3/3']);
		expect(vault.paths).toEqual([HEAT, RAN]);
		// A property that was removed goes back at the end
		expect(vault.properties(HEAT)).toEqual({ 'Title': 'Heat', 'Type': 'Movie', 'TMDB ID': 949, 'Status': 'Watchlist', 'mine': 'kept', 'tags': ['tvtracker'], 'Rating': 0 });
		expect(textOf(vault)).toBe(TEXT);
		expect(vault.text(RAN)).toBe(ran);
		expect(vault.file(UNDO)).toBeUndefined();
		expect(await next.undo(quiet, never)).toBe(0);
	});

	test('a note written in since the import stays', async () => {
		const { vault, library } = open({});
		const { file } = await library.create('Movie', 1, { Title: 'New', Type: 'Movie' });
		await library.saveUndo([], [{ path: file.path, mtime: file.stat.mtime }]);
		vault.write(file.path, `${vault.text(file.path)}My words\n`);
		expect(await library.undo(quiet, never)).toBe(0);
		expect(vault.paths).toEqual([file.path]);
	});

	test('the same note changed twice goes back to the first state', async () => {
		const { vault, library } = open();
		const entries = [sure(await library.update({ path: HEAT }, { Rating: 3 })), sure(await library.update({ path: HEAT }, { Rating: 4 }))];
		await library.saveUndo(entries);
		await library.undo(quiet, never);
		expect(vault.text(HEAT)).toBe(NOTE);
	});

	test('stopped halfway, it can be started again', async () => {
		const { vault, library } = open({ [HEAT]: NOTE, [RAN]: ran });
		for (const path of [HEAT, RAN]) await library.saveUndo([sure(await library.update({ path }, { Rating: 5 }))], [], path === RAN);
		let done = 0;
		expect(await library.undo(() => done++, () => done > 0)).toBe(1);
		expect([HEAT, RAN].map(path => vault.properties(path)['Rating'])).toEqual([5, 0]);
		await library.undo(quiet, never);
		expect([HEAT, RAN].map(path => vault.text(path))).toEqual([NOTE, ran]);
	});
});
