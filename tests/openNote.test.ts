import { expect, it } from 'vitest';
import { readNotes } from '../src/modules/screen/domain/pluginImports';
import { seasonNews } from '../src/modules/screen/domain/refreshPreview';
import { hasLink, parseShared } from '../src/modules/screen/domain/sharedLink';

it('takes an IMDb number alone', () => {
	expect(['tt0113277', ' TT0113277 ', 'tt12', 'tt0113277 heat', 'Heat'].map(hasLink)).toEqual([true, true, false, false, false]);
	expect(parseShared(' TT0113277 ').imdbId).toBe('tt0113277');
});

it('tells which shows have new seasons', () => {
	expect(seasonNews('Fargo', { total_seasons: 4 }, { total_seasons: 5 })).toEqual({ title: 'Fargo', from: 4, to: 5 });
	expect([seasonNews('A', {}, { total_seasons: 5 }), seasonNews('A', { total_seasons: 0 }, { total_seasons: 1 }), seasonNews('A', { total_seasons: 5 }, { total_seasons: 4 }), seasonNews('A', { Cast: 'x' }, { Cast: 'y' })]).toEqual([null, null, null, null]);
});

it('reads the older notes of IMDb Importer', () => {
	const note = { Watched: 'S02E05', Title: 'Fargo', Year: '2014–2024', Type: 'series', Genre: 'Crime, Drama', Metascore: 'N/A', imdbRating: '8.8', imdbVotes: '400,000', imdbID: 'tt2802850', Response: 'True' };
	const [source, ...others] = readNotes([{ path: 'Shows/data/tt2802850.md', properties: note }]);
	expect(others).toEqual([]);
	expect(source?.name).toBe('IMDb Importer');
	expect(source?.read(source.scale)).toMatchObject([{ type: 'Series', title: 'Fargo', imdbId: 'tt2802850', seenUpTo: { season: 2, number: 5 }, rating: null }]);
});
