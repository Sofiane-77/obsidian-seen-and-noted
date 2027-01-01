import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPool } from '../src/core/pool';
import { TmdbClient, type HttpResponse } from '../src/modules/screen/providers/tmdb';

function setup(answers: (Partial<HttpResponse> | Error)[], apiKey = 'secret') {
	const calls: { url: string; headers: Record<string, string> }[] = [];
	const waits: number[] = [];
	const client = new TmdbClient(async (url, headers) => {
		calls.push({ url, headers });
		const answer = answers.shift() ?? {};
		if (answer instanceof Error) throw answer;
		return { status: 200, headers: {}, json: {}, ...answer };
	}, () => ({ apiKey, language: 'fr-FR' }), async duration => { waits.push(duration); });
	return { client, calls, waits };
}

describe('TMDB client', () => {
	it('asks for the chosen language and caches the answer', async () => {
		const { client, calls } = setup([{ json: { id: 1, overview: 'Résumé' } }]);
		await client.details('Movie', 1);
		await client.details('Movie', 1);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toContain('/movie/1?language=fr-FR');
	});
	it('falls back to the English overview', async () => {
		const { client } = setup([{ json: { id: 1, title: 'Titre', overview: '' } }, { json: { id: 1, title: 'Title', overview: 'Summary' } }]);
		expect(await client.details('Series', 1)).toMatchObject({ title: 'Titre', overview: 'Summary' });
	});
	it('prefers an English title to an unreadable one', async () => {
		const korean = { id: 1, title: '황야', original_title: '황야', original_language: 'ko', overview: 'Résumé' };
		const { client } = setup([{ json: korean }, { json: { id: 1, title: 'Badland Hunters', overview: 'Summary' } }]);
		expect(await client.details('Movie', 1)).toMatchObject({ title: 'Badland Hunters', original_title: '황야', overview: 'Résumé' });
	});
	it('sends long tokens in a header, not in the URL', async () => {
		const { client, calls } = setup([{}], 'eyJtoken');
		await client.checkKey();
		expect(calls[0]?.url).not.toContain('eyJtoken');
		expect(calls[0]?.headers['Authorization']).toBe('Bearer eyJtoken');
	});
	it('waits when TMDB asks for it, then retries', async () => {
		const { client, waits } = setup([{ status: 429, headers: { 'Retry-After': '2' } }, { status: 503 }, {}]);
		await client.checkKey();
		expect(waits).toEqual([2000, 1000]);
	});
	it.each([[401, 'invalid-key', 1], [404, 'not-found', 1], [500, 'unavailable', 3]])('reports a %i without leaking the key', async (status, code, attempts) => {
		const { client, calls } = setup([{ status }, { status }, { status }]);
		const error = await client.checkKey().catch((e: Error) => e) as Error;
		expect(error).toMatchObject({ code });
		expect(error.message).not.toContain('secret');
		expect(calls).toHaveLength(attempts);
	});
	it('reports a missing connection without leaking the key', async () => {
		const failure = new Error('failed: https://x?api_key=secret');
		const { client } = setup([failure, failure, failure]);
		const error = await client.checkKey().catch((e: Error) => e) as Error;
		expect(error).toMatchObject({ code: 'offline' });
		expect(error.message).not.toContain('secret');
	});
	it('keeps only films and shows in the results', async () => {
		const { client } = setup([{ json: { results: [{ id: 1, media_type: 'person', name: 'x' }, { id: 2, media_type: 'tv', name: 'Show', first_air_date: '2020-01-01' }] } }]);
		expect(await client.search('x')).toMatchObject([{ id: 2, type: 'Series', title: 'Show', year: '2020' }]);
	});
});

it('goes on after a failure', async () => {
	const { done, failed } = await runPool([1, 2, 3, 4], 2, async item => { if (item === 2) throw new Error('no'); });
	expect(done).toBe(3);
	expect(failed.map(({ item }) => item)).toEqual([2]);
});

describe('what is asked again', () => {
	const show = (url: string) => ({
		id: Number(/\/tv\/(\d+)/.exec(url)?.[1]), name: 'Show', overview: 'Long', in_production: true, number_of_episodes: 8, credits: { cast: [] },
		seasons: [{ season_number: 1, episode_count: 8, air_date: '2020-01-01', overview: 'Long', poster_path: '/s.jpg' }],
		next_episode_to_air: { season_number: 1, episode_number: 8, air_date: '2027-02-01', overview: 'Long' },
	});
	function server() {
		const urls: string[] = [];
		const answer = { fail: false };
		const client = new TmdbClient(async url => {
			urls.push(url);
			if (answer.fail) return { status: 404, headers: {}, json: null };
			return { status: 200, headers: {}, json: url.includes('/season/') ? { episodes: [{ episode_number: 1, name: 'One', crew: [{}] }] } : show(url) };
		}, () => ({ apiKey: 'secret', language: 'fr-FR' }));
		return { client, urls, answer };
	}
	const followAll = (client: TmdbClient) => Promise.all(Array.from({ length: 500 }, (_, i) => Promise.all([client.progress(i + 1), client.season(i + 1, 1)])));
	afterEach(() => { vi.useRealTimers(); });

	it('asks each show of a large library once, and again an hour later', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { client, urls } = server();
		await followAll(client);
		await followAll(client);
		expect(urls).toHaveLength(1000);
		vi.setSystemTime(Date.now() + 61 * 60 * 1000);
		await followAll(client);
		expect(urls).toHaveLength(2000);
	});

	it('asks once what several screens want at the same moment', async () => {
		const { client, urls } = server();
		await Promise.all([client.progress(1), client.progress(1), client.season(1, 1), client.season(1, 1), client.details('Series', 2), client.details('Series', 2)]);
		expect(urls).toHaveLength(3);
	});

	it('follows a show with what its sheet was just given', async () => {
		const { client, urls } = server();
		await client.progress(5);
		await client.details('Series', 6);
		await client.progress(6);
		expect(urls).toHaveLength(2);
		const before = await client.progress(5);
		await client.details('Series', 5);
		// Newer than what was read first, and not asked a third time
		expect(await client.progress(5)).not.toBe(before);
		expect(urls).toHaveLength(3);
	});

	it('asks for little to follow a show, and keeps what is followed', async () => {
		const { client, urls } = server();
		expect(await client.progress(3)).toEqual({
			id: 3, in_production: true, number_of_episodes: 8,
			seasons: [{ season_number: 1, episode_count: 8, air_date: '2020-01-01' }],
			next_episode_to_air: { season_number: 1, episode_number: 8, air_date: '2027-02-01' },
		});
		expect(urls[0]).not.toContain('append_to_response');
	});

	it('does not let the shows push the sheets out', async () => {
		const { client, urls } = server();
		await client.details('Series', 900);
		await followAll(client);
		await client.details('Series', 900);
		expect(urls.filter(url => url.includes('/tv/900?') && url.includes('append_to_response'))).toHaveLength(1);
	});

	it('asks again after a failure', async () => {
		const { client, urls, answer } = server();
		answer.fail = true;
		await expect(Promise.all([client.progress(1), client.progress(1)])).rejects.toMatchObject({ code: 'not-found' });
		answer.fail = false;
		expect(await client.progress(1)).toMatchObject({ id: 1 });
		expect(urls).toHaveLength(2);
	});
});
