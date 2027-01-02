import { describe, expect, it, vi } from 'vitest';
import { lineKeys, onlyNew, splitBytes, splitLines } from '../src/modules/screen/domain/exportDiff';
import { hasQuote, previewImport, quoteBlock } from '../src/modules/screen/domain/importPreview';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import { parseCsv } from '../src/modules/screen/domain/csv';
import { addMatch, type Match } from '../src/modules/screen/services/importer';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

describe('What an import will write', () => {
	const film = newTitle({ type: 'Movie', title: 'Heat', isWatched: true, rating: 4, viewings: [{ date: '2024-01-01', rating: null, comment: '' }], comment: 'Good' });
	it('a new title', () => expect(previewImport(null, 'Movie', film, false)).toMatchObject({ kind: 'new', status: 'Watched', rating: 4, dates: 1, hasText: false }));
	it('completes or leaves alone', () => {
		expect(previewImport({ Status: 'Watched', Rating: 5, watched: ['2020-01-01'] }, 'Movie', film, false)).toMatchObject({ kind: 'changed', status: '', rating: null, dates: 1 });
		const same = { Status: 'Watched', Rating: 5, watched: ['2024-01-01'] };
		expect(previewImport(same, 'Movie', film, false).kind).toBe('same');
		expect(previewImport(same, 'Movie', film, true)).toMatchObject({ kind: 'changed', hasText: true });
	});
	it('tells a start day from a comment', () => {
		const started = newTitle({ type: 'Movie', title: 'Heat', isWatched: true, viewings: [{ date: '2024-01-02', started: '2024-01-01', rating: null, comment: 'Long' }] });
		const current = (line: string) => ({ Status: 'Watched', watched: ['2024-01-02'], watch_notes: [line] });
		expect(previewImport(current('2024-01-02 · Mine'), 'Movie', started, false)).toMatchObject({ kind: 'changed', dates: 0, starts: 1, hasDetails: false });
		expect(previewImport({ Status: 'Watched', watched: ['2024-01-02'] }, 'Movie', started, false)).toMatchObject({ starts: 1, hasDetails: true });
		expect(previewImport(current('2024-01-02 · from: 2023-12-31 · Mine'), 'Movie', started, false).kind).toBe('same');
	});
	it('counts the episodes that are missing', () => {
		const show = newTitle({ type: 'Series', title: 'Fargo', status: 'In Progress', episodes: [{ season: 1, number: 1 }, { season: 1, number: 2 }] });
		expect(previewImport({ Status: 'In Progress', seen_episodes: ['S1E1'] }, 'Series', show, false)).toMatchObject({ kind: 'changed', episodes: 1 });
		expect(previewImport({ Status: 'In Progress', seen_episodes: ['S1E1-4'] }, 'Series', show, false).kind).toBe('same');
		expect(previewImport({ Status: 'In Progress' }, 'Series', { ...show, episodes: [], episodeNames: [{ season: 1, name: 'x' }] }, false)).toMatchObject({ kind: 'changed', hasMoreEpisodes: true });
	});
	it('sees that a comment is already in the note', () => {
		const comment = 'Un\n\ntexte  long';
		for (const text of ['x\n\n> Un\n> \n> texte long\n', '> Un texte long', 'a\r\n> Un\r\n> texte long\r\nfin']) expect(hasQuote(text, comment)).toBe(true);
		for (const text of ['', 'Un texte long', '> Un texte long et plus', '> Un']) expect(hasQuote(text, comment)).toBe(false);
		expect(previewImport({ Status: 'Watched' }, 'Movie', newTitle({ isWatched: true, comment }), true, '> Un texte long').kind).toBe('same');
	});
	it('quotes each line', () => expect(quoteBlock('a\nb ')).toBe('> a\n> b'));
});

describe('Only what is new', () => {
	const csv = (...lines: string[]) => ['tmdbID,Title,Rating,WatchedDate', ...lines].join('\n');
	const sent = lineKeys(csv('1,Heat,4.5,2020-01-01', '2,Ran,3,', '3,"A, b",,'));
	it('leaves out what was sent', () => expect(onlyNew(csv('1,Heat,4.5,2020-01-01', '3,"A, b",,'), sent)).toBeNull());
	it('sends a new viewing, not the older one that lost the rating', () => {
		expect(parseCsv(onlyNew(csv('1,Heat,,2020-01-01', '1,Heat,5,2024-01-01', '2,Ran,3,'), sent) ?? '')).toEqual([{ tmdbID: '1', Title: 'Heat', Rating: '5', WatchedDate: '2024-01-01' }]);
	});
	it('sends a rating that changed', () => expect(parseCsv(onlyNew(csv('2,Ran,4,'), sent) ?? '')).toHaveLength(1));
	it('cuts heavy files, accents counted for what they weigh', () => {
		const text = csv(...Array.from({ length: 40 }, (_, i) => `${i},"Été, ""${i}""",4,2024-01-01`));
		const files = splitBytes(text, 300);
		expect(files.length).toBeGreaterThan(3);
		for (const file of files) expect([file.startsWith('tmdbID,Title,Rating,WatchedDate'), new TextEncoder().encode(file).length <= 300]).toEqual([true, true]);
		expect(files.flatMap(file => parseCsv(file))).toEqual(parseCsv(text));
		expect(splitBytes(text, 1e6)).toEqual([text]);
	});
	it('cuts long files', () => expect(splitLines(csv('1,a,,', '2,b,,', '3,c,,'), 2).map(text => parseCsv(text).length)).toEqual([2, 1]));
});

describe('A title whose type was not known', () => {
	const status = (type: 'Movie' | 'Series', values: Parameters<typeof newTitle>[0]) => {
		const matches = new Map<string, Match>();
		addMatch(matches, { type, id: 1, title: newTitle(values) });
		return Array.from(matches.values())[0]?.title.status;
	};
	it('a show that was seen is complete', () => expect(status('Series', { title: 'Fargo', isWatched: true })).toBe('Complete'));
	it('a few episodes are not the whole show', () => expect(status('Series', { title: 'Fargo', isWatched: true, episodeNames: [{ season: 1, name: 'x' }] })).toBe(''));
	it('a film is watched', () => expect(status('Movie', { title: 'Heat', status: 'Complete' })).toBe('Watched'));
});
