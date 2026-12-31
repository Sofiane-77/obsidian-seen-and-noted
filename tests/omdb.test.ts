import { describe, expect, it } from 'vitest';
import { isImdbId, OmdbClient, readRatings } from '../src/modules/screen/providers/omdb';
import type { HttpResponse } from '../src/modules/screen/providers/tmdb';

const HEAT = {
	Title: 'Heat', imdbRating: '8.3', Metascore: '76', Response: 'True',
	Ratings: [{ Source: 'Internet Movie Database', Value: '8.3/10' }, { Source: 'Rotten Tomatoes', Value: '83%' }, { Source: 'Metacritic', Value: '76/100' }],
};
const NONE = { imdb: null, rottenTomatoes: null, metacritic: null };

function setup(answers: (Partial<HttpResponse> | Error)[], key = 'secret') {
	const urls: string[] = [];
	const client = new OmdbClient(async url => {
		urls.push(url);
		const answer = answers.shift() ?? {};
		if (answer instanceof Error) throw answer;
		return { status: 200, headers: {}, json: {}, ...answer };
	}, () => key);
	return { client, urls };
}

describe('OMDb', () => {
	it('reads the three ratings', () => {
		expect(readRatings(HEAT)).toEqual({ imdb: 8.3, rottenTomatoes: 83, metacritic: 76 });
	});
	it.each([[{ imdbRating: 'N/A', Metascore: 'N/A', Ratings: [] }], [{ Response: 'False', Error: 'Incorrect IMDb ID.' }], [null], [{ Ratings: [null, {}], imdbRating: '83', Metascore: 76 }]])('has nothing to show for %j', json => {
		expect(readRatings(json)).toEqual(NONE);
	});
	it('asks once a day for a title, also when it has no rating', async () => {
		const { client, urls } = setup([{ json: { Response: 'False' } }]);
		await client.ratings('tt1');
		expect(await client.ratings('tt1')).toEqual(NONE);
		expect(urls).toHaveLength(1);
		expect(urls[0]).toMatch(/^https:\/\//);
	});
	it('sends nothing without a key', async () => {
		const { client, urls } = setup([], ' ');
		await expect(client.ratings('tt1')).rejects.toMatchObject({ code: 'missing-key' });
		expect(urls).toHaveLength(0);
	});
	it.each([
		[{ status: 401, json: { Error: 'Invalid API key!' } }, 'invalid-key'],
		[{ status: 401, json: { Error: 'Request limit reached!' } }, 'limit'],
		[{ status: 401, json: null }, 'invalid-key'],
		[{ status: 503 }, 'unavailable'],
		[new Error('https://x/?apikey=secret'), 'offline'],
	])('explains a failure without leaking the key: %j', async (answer, code) => {
		const { client, urls } = setup([answer, { json: HEAT }]);
		const error = await client.ratings('tt1').catch((e: Error) => e) as Error;
		expect(error).toMatchObject({ code });
		expect(error.message).not.toContain('secret');
		// A failure is not kept
		expect(await client.ratings('tt1')).toMatchObject({ imdb: 8.3 });
		expect(urls).toHaveLength(2);
	});
	it('only sends IMDb identifiers', () => {
		expect(['tt0113277', 'tt12345678', '', null, 'nm0000199', 'tt1&s=x'].map(isImdbId)).toEqual([true, true, false, false, false, false]);
	});
});
