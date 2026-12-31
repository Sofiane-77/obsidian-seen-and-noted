import { describe, expect, it } from 'vitest';
import { jobOf, nextTitles } from '../src/modules/screen/domain/follow';
import { replaceChanges } from '../src/modules/screen/domain/health';
import { readNotes } from '../src/modules/screen/domain/pluginImports';
import { newNoteProperties, tmdbProperties, writersOf, type TmdbDetails } from '../src/modules/screen/domain/properties';
import { parseSearch } from '../src/modules/screen/domain/search';
import { media } from './helpers';

const crew = (...jobs: [number, string, string][]): TmdbDetails => ({ id: 949, title: 'Heat', credits: { crew: jobs.map(([id, name, job]) => ({ id, name, job })) } });

describe('writers', () => {
	it('keeps those of the script, once', () => {
		expect(writersOf('Movie', crew([1, 'A', 'Screenplay'], [1, 'A', 'Writer'], [2, 'B', 'Story'], [3, 'C', 'Novel'])).map(({ name }) => name)).toEqual(['A']);
		expect(writersOf('Movie', crew([2, 'B', 'Story'], [3, 'C', 'Novel'])).map(({ name }) => name)).toEqual(['B']);
		expect(writersOf('Series', crew([1, 'A', 'Writer']))).toEqual([]);
	});
	it('names each job of TMDB', () => {
		expect(['Director', 'Creator', 'Writer', 'Screenplay', 'Teleplay', 'Story', 'Author'].map(jobOf)).toEqual(['director', 'creator', 'writer', 'screenplay', 'teleplay', 'story', 'author']);
	});
	it('writes nothing empty', () => {
		expect(tmdbProperties('Movie', crew(), 'fr-FR', 'FR')).not.toHaveProperty('Writer');
		expect(tmdbProperties('Movie', crew(), 'fr-FR', 'FR')).not.toHaveProperty('imdb_id');
		const properties = newNoteProperties('Movie', { ...crew([1, 'A', 'Writer']), imdb_id: 'tt0113277' }, { status: 'Watched', rating: null, watched: [] }, 'fr-FR', 'FR');
		expect(properties).toMatchObject({ Writer: 'A', imdb_id: 'tt0113277' });
		expect(tmdbProperties('Series', { id: 1, external_ids: { imdb_id: 'tt2802850' } }, 'fr-FR', 'FR')).toMatchObject({ imdb_id: 'tt2802850' });
	});
	it('does not leave those of a wrong title', () => {
		const current = { Title: 'Heat', Writer: 'Someone', imdb_id: 'tt0000001' };
		expect(replaceChanges(current, media(current), crew(), 'fr-FR', 'FR')).toMatchObject({ Writer: '', imdb_id: '' });
	});
	it('is found with its own word only', () => {
		const film = media({ Writer: 'Michael Mann' });
		expect([parseSearch('scénariste:mann')(film), parseSearch('writer:mann')(film), parseSearch('mann')(film)]).toEqual([true, true, false]);
	});
	it('says what a followed person does in a coming film', () => {
		const credit = { type: 'Movie' as const, id: 1, title: 'X', year: '2027', posterPath: null, date: '2027-01-01', role: 'Screenplay', isCast: false };
		const person = { id: 1, name: 'A', credits: [credit] } as unknown as Parameters<typeof nextTitles>[0][number];
		expect(nextTitles([person], '2026-12-27')[0]?.people).toEqual([{ name: 'A', part: 'writer' }]);
	});
});

it('reads the notes of the script IMDb Markdown Importer', () => {
	const note = (values: Record<string, unknown>) => ({ path: 'x.md', properties: { title: 'Heat', year: '1995', imdbID: 'tt0113277', imdbRating: '8.3', yourRating: 9, progress: 'Completed', type: 'movie', ...values } });
	const [source] = readNotes([note({}), note({ yourRating: null, progress: 'Backlog' }), note({ type: 'series', year: '2008–2013', yourRating: 10 })]);
	expect(source).toMatchObject({ name: 'IMDb Markdown Importer', scale: 10 });
	expect(source?.read(10)).toMatchObject([
		{ type: 'Movie', year: 1995, imdbId: 'tt0113277', rating: 4.5, status: 'Watched' }, { rating: null, status: 'Watchlist' }, { type: 'Series', year: 2008, rating: 5, status: 'Complete' },
	]);
});
