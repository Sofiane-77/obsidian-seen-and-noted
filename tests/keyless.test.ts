import { describe, expect, it } from 'vitest';
import { airDay, factsQuery, originQuery, readOrigin, toDetails } from '../src/modules/screen/domain/keyless';
import { pictureUrl } from '../src/modules/screen/domain/poster';
import { newNoteProperties, refreshChanges, type TmdbDetails } from '../src/modules/screen/domain/properties';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';

const cell = (value: string) => ({ type: 'literal', value });
const listed = (id: string, name: string, year: string) => ({ id, imdb_id: id, name, releaseInfo: year });
const DARK = {
	id: 'tt5753856', imdb_id: 'tt5753856', name: 'Dark', moviedb_id: 70523, description: 'A child goes missing.', genres: ['Crime', 'Drama', 'Sci-Fi'], cast: ['Louis Hofmann'], writer: ['Baran bo Odar'],
	runtime: '53 min', status: 'Ended', background: 'https://images.metahub.space/background/medium/tt5753856/img', trailers: [{ source: 'ESEUoa-mz2c', type: 'Trailer' }],
	videos: [
		{ season: 0, episode: 1, name: 'Special', firstAired: '2017-11-01T00:00:00.000Z' },
		{ season: 1, episode: 2, name: 'Lies', firstAired: '2017-12-02T05:00:00.000Z' }, { season: 1, episode: 1, name: 'Secrets', firstAired: '2017-12-01T08:00:00.000Z', overview: 'First.' },
		{ season: 2, episode: 1, name: 'Beginnings', firstAired: '2099-06-21T07:00:00.000Z' },
	],
};
const FILM = { id: 'tt0111161', imdb_id: 'tt0111161', name: 'The Shawshank Redemption', moviedb_id: 278, runtime: '2h 22min', released: '1994-10-14T00:00:00.000Z', director: ['Frank Darabont'], writer: ['Stephen King'], genres: ['Drama'] };

function setup(options: { apiKey?: string; isKeyless?: boolean; isWikidataDown?: boolean } = {}) {
	const urls: string[] = [];
	const settings = { apiKey: options.apiKey ?? '', language: 'fr-FR', isKeyless: options.isKeyless ?? true };
	const client = new TmdbClient(async url => {
		urls.push(url);
		const answer = (json: unknown, status = 200) => ({ status, headers: {}, json });
		if (url.includes('wikidata')) {
			if (options.isWikidataDown) return answer(null, 500);
			const query = new URL(url).searchParams.get('query') ?? '';
			if (query.includes('P1476')) return answer({ results: { bindings: [{ label: cell('Les Évadés'), original: cell('The Shawshank Redemption'), in: cell('en'), code: cell('en'), country: cell('US') }] } });
			if (query.includes('P4835')) return answer({ results: { bindings: [{ imdb: cell('tt5753856'), show: cell('70523'), links: cell('50') }] } });
			if (/P4947 "278"/.test(query)) return answer({ results: { bindings: [{ imdb: cell('tt0111161') }] } });
			return answer({ results: { bindings: query.includes('tt0111161') ? [{ imdb: cell('tt0111161'), film: cell('278'), links: cell('80'), label: cell('Les Évadés') }] : [] } });
		}
		if (url.includes('/catalog/movie/')) return answer({ metas: [listed('tt0111161', 'The Shawshank Redemption', '1994'), { id: 'bad' }] });
		if (url.includes('/catalog/series/')) return answer({ metas: [listed('tt5753856', 'Dark', '2017–2020')] });
		if (url.includes('/meta/movie/tt0111161')) return answer({ meta: FILM });
		if (url.includes('/meta/series/tt5753856')) return answer({ meta: DARK });
		return answer({});
	}, () => settings, async () => {});
	return { client, urls, settings };
}

describe('Without a TMDB key', () => {
	it('finds films and shows with the numbers of TMDB and the names of the user', async () => {
		const { client, urls } = setup();
		const found = await client.search('les evades');
		expect(found.map(({ id, type, title, year }) => [id, type, title, year])).toEqual([[278, 'Movie', 'Les Évadés', '1994'], [70523, 'Series', 'Dark', '2017']]);
		expect(urls.some(url => url.includes('themoviedb'))).toBe(false);
	});
	it('still finds them when Wikidata does not answer', async () => {
		const { client } = setup({ isWikidataDown: true });
		expect((await client.search('dark')).map(({ id }) => id)).toEqual([70523, 278]);
	});
	it('gives a film its details', async () => {
		const { client } = setup();
		const details = await client.details('Movie', 278);
		expect(details).toMatchObject({ id: 278, title: 'Les Évadés', original_title: 'The Shawshank Redemption', runtime: 142, release_date: '1994-10-14', imdb_id: 'tt0111161', original_language: 'en', origin_country: ['US'] });
		const note = newNoteProperties('Movie', details, { status: 'Watched', rating: null, watched: [] }, 'fr-FR', 'FR');
		expect(note).toMatchObject({ 'TMDB ID': 278, Genre: 'Drame', Director: 'Frank Darabont', Writer: 'Stephen King', Duration: '142 minutes', 'Avg vote': 0 });
	});
	it('gives a show its seasons and its episodes', async () => {
		const { client } = setup();
		await client.search('dark');
		const details = await client.details('Series', 70523);
		expect(details).toMatchObject({ number_of_episodes: 3, number_of_seasons: 2, first_air_date: '2017-12-01', in_production: false, last_episode_to_air: { season_number: 1, episode_number: 2 }, next_episode_to_air: { season_number: 2, episode_number: 1 } });
		expect(details.genres?.map(({ name }) => name)).toEqual(['Crime', 'Drame', 'Science-Fiction']);
		const episodes = await client.season(70523, 1);
		expect(episodes.map(({ number, name, airDate, runtime }) => [number, name, airDate, runtime])).toEqual([[1, 'Secrets', '2017-12-01', 53], [2, 'Lies', '2017-12-01', 53]]);
	});
	it('knows a title by the numbers of IMDb and TheTVDB', async () => {
		const { client } = setup();
		expect(await client.findByImdb('tt0111161')).toEqual({ type: 'Movie', id: 278 });
		expect(await client.findByImdb('tt5753856')).toEqual({ type: 'Series', id: 70523 });
		expect(await client.findByTvdb(334824)).toEqual({ type: 'Series', id: 70523 });
	});
	it('says that the rest needs a key, and nothing works when it is turned off', async () => {
		const { client } = setup();
		await expect(client.person(1)).rejects.toMatchObject({ code: 'missing-key' });
		await expect(client.moment('films', 'FR', '2026-01-01')).rejects.toMatchObject({ code: 'missing-key' });
		await expect(client.checkKey()).rejects.toMatchObject({ code: 'missing-key' });
		await expect(client.details('Movie', 5)).rejects.toMatchObject({ code: 'not-found' });
		await expect(setup({ isKeyless: false }).client.search('dark')).rejects.toMatchObject({ code: 'missing-key' });
	});
	it('goes back to TMDB as soon as there is a key', async () => {
		const { client, urls, settings } = setup();
		await client.details('Movie', 278);
		settings.apiKey = 'secret';
		await client.details('Movie', 278);
		expect(urls[urls.length - 1]).toContain('themoviedb');
	});
	it('only sends numbers it knows to Wikidata', () => {
		expect(factsQuery(['tt0111161', '"} DROP'], 'fr-FR')).toContain('{"tt0111161"}');
		expect(originQuery('x"', 'fr')).toContain('P345 ""');
	});
	it('does not believe an original title in another language', () => {
		expect(readOrigin({ results: { bindings: [{ original: cell('Dark hosen'), in: cell('en'), code: cell('de') }] } })).toMatchObject({ original: '', language: 'de' });
	});
	it('reads the day an episode was shown', () => {
		expect([airDay('2008-01-21T05:00:00.000Z'), airDay('2017-12-01T00:00:00.000Z'), airDay('2017-12-01'), airDay(null)]).toEqual(['2008-01-20', '2017-12-01', '2017-12-01', '']);
	});
	it('lets the poster of TMDB replace the first one, never another choice', () => {
		const details = { ...toDetails('Movie', 278, FILM, null, 'fr', '2026-01-01'), poster_path: '/abc.jpg' } as TmdbDetails;
		const options = { language: 'fr', country: 'FR', translateTitle: false };
		expect(refreshChanges({ Poster: 'https://images.metahub.space/poster/medium/tt0111161/img' }, 'Movie', details, options)['Poster']).toBe('https://image.tmdb.org/t/p/original/abc.jpg');
		expect(refreshChanges({ Poster: 'https://example.com/mine.jpg' }, 'Movie', details, options)['Poster']).toBeUndefined();
		expect(pictureUrl('/abc.jpg', 'w185')).toBe('https://image.tmdb.org/t/p/w185/abc.jpg');
	});
});
