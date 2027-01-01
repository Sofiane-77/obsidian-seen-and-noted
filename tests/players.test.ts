import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { importChanges } from '../src/modules/screen/domain/imports';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import { nuvioTitles, timeAt } from '../src/modules/screen/domain/nuvio';
import { readPlayer, tickedTogether } from '../src/modules/screen/domain/player';
import { readWatchSync, readWatchSyncSettings } from '../src/modules/screen/domain/pluginImports';
import { episodeOf, idsOf, readEpisodes, stremioTitles, type StremioItem, type StremioState, type StremioVideo } from '../src/modules/screen/domain/stremio';
import type { HttpRequest } from '../src/modules/screen/providers/jellyfin';
import { NuvioClient, readSession, type NuvioSession } from '../src/modules/screen/providers/nuvio';
import { isPageOf } from '../src/modules/screen/providers/pairing';
import { StremioClient } from '../src/modules/screen/providers/stremio';

const list = (id: string, ...counts: number[]): StremioVideo[] => counts.flatMap((count, season) => Array.from({ length: count }, (_, i) => ({ id: `${id}:${season + 1}:${i + 1}`, season: season + 1, episode: i + 1, released: `202${season}-01-0${i + 1}` })));
const bits = (...values: number[]) => deflateSync(Uint8Array.from(Array.from({ length: Math.ceil(values.length / 8) }, (_, i) => values.slice(i * 8, i * 8 + 8).reduce((byte, bit, j) => byte | (bit << j), 0)))).toString('base64');
const decode = (base64: string) => Uint8Array.from(Buffer.from(base64, 'base64')).buffer;
const read = (state: StremioState, videos: StremioVideo[]) => readEpisodes(state, videos, decode);
const at = (day: string) => new Date(`${day}T12:00:00`).toISOString();
const choices = { withUnseen: true, minutes: 5, language: 'fr-FR' };
const MIN = 60_000;
const film = (_id: string, state: StremioItem['state'], more: Partial<StremioItem> = {}): StremioItem => ({ _id, name: _id, type: 'movie', state: { duration: 100 * MIN, ...state }, ...more });

describe('episodes of Stremio', () => {
	const hijack = { watched: 'tt19854762:2:8:15:eJxrqAcAAYEBAA==', video_id: 'tt19854762:2:8', timesWatched: 8, lastWatched: at('2026-03-10') };
	it('reads what a real account says', async () => {
		const seen = await read(hijack, list('tt19854762', 7, 8).reverse());
		expect(seen?.map(({ season, number }) => `${season}x${number}`)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map(number => `2x${number}`));
		expect(seen?.filter(({ dates }) => dates)).toEqual([{ season: 2, number: 8, dates: ['2026-03-10'] }]);
	});
	it('is not lost when episodes are added', async () => {
		expect(await read(hijack, list('tt19854762', 7, 8, 6))).toHaveLength(8);
		// One was added before the last one: the count starts from the last one
		const watched = `tt1:1:3:3:${bits(1, 0, 1)}`;
		expect((await read({ watched }, list('tt1', 3)))?.map(({ number }) => number)).toEqual([1, 3]);
		expect(await read({ watched: `tt1:1:2:3:${bits(0, 1, 1)}` }, list('tt1', 3))).toEqual([{ season: 1, number: 1 }, { season: 1, number: 2 }]);
	});
	it('ticks nothing when the list does not match', async () => {
		expect(await read(hijack, list('tt19854762', 7))).toBeNull();
		expect(await read({ ...hijack, watched: 'tt19854762:2:8:3:eJxrqAcAAYEBAA==' }, list('tt19854762', 7, 8))).toBeNull();
		expect(await read({ ...hijack, watched: 'tt19854762:2:8:15:AAAA' }, list('tt19854762', 7, 8))).toBeNull();
		expect(await read({ timesWatched: 2 }, list('tt1', 3))).toBeNull();
		expect(await read({ watched: `tt1:1:3:3:${bits(0, 0, 0)}`, timesWatched: 1 }, list('tt1', 3))).toBeNull();
		expect(await read({}, [])).toEqual([]);
	});
});

describe('titles of Stremio', () => {
	const items = [
		film('tt0000001', { flaggedWatched: 1, timesWatched: 1, overallTimeWatched: 95 * MIN, lastWatched: at('2026-02-01') }, { removed: true, temp: true }),
		film('tt0000002', { timeWatched: 2 * MIN, timeOffset: 2 * MIN, overallTimeWatched: 2 * MIN, lastWatched: at('2026-02-02') }),
		film('tt0000003', { timeWatched: 2 * MIN, overallTimeWatched: 2 * MIN }, { removed: true }),
		film('tt0000004', { timeWatched: 30 * MIN, timeOffset: 30 * MIN, overallTimeWatched: 30 * MIN }),
		film('tt0000005', { timeWatched: 72 * MIN, timeOffset: 72 * MIN, lastWatched: at('2026-02-05') }),
		film('tt0000006', { lastWatched: at('2026-02-06') }),
		film('tt0000007', { flaggedWatched: 1, timesWatched: 1, lastWatched: at('2026-02-07') }),
		film('tt0000008', { timesWatched: 1, timeOffset: 10 * MIN, overallTimeWatched: 110 * MIN, lastWatched: at('2026-02-08') }),
		film('tmdb:949', { video_id: 'tt0113277' }),
		film('yt_id:1', {}, { type: 'channel' }),
	];
	const read = (more = {}) => readPlayer(stremioTitles(items, new Map()), { ...choices, ...more }).map(({ title, status, viewings, markedOn }) => [title.slice(-1), status, viewings[0]?.date ?? null, markedOn]);
	it('tells apart what was seen, started, only opened and added', () => {
		expect(read()).toEqual([
			['1', 'Watched', '2026-02-01', '2026-02-01'], ['2', 'Watchlist', null, null], ['4', 'In Progress', null, null], ['5', 'Watched', '2026-02-05', '2026-02-05'], ['6', 'Watchlist', null, null],
			// Ticked by hand, then started again
			['7', 'Watched', null, '2026-02-07'], ['8', 'Watched', null, '2026-02-08'], ['9', 'Watchlist', null, null],
		]);
	});
	it('follows the choices of the user', () => {
		expect(read({ withUnseen: false }).map(([title]) => title)).toEqual(['1', '4', '5', '7', '8']);
		expect(read({ minutes: 0 }).filter(([, status]) => status === 'In Progress').map(([title]) => title)).toEqual(['2', '3', '4']);
	});
	it('finds the numbers of a title', () => {
		expect(idsOf('tmdb:949', 'tt0113277')).toEqual({ tmdbId: 949, imdbId: 'tt0113277' });
		expect([idsOf('tt0944947:1:2').imdbId, idsOf('kitsu:1', null)]).toEqual(['tt0944947', { tmdbId: null, imdbId: '' }]);
		expect([episodeOf('tt1:2:8'), episodeOf('tt1'), episodeOf(null)]).toEqual([{ season: 2, number: 8 }, null, null]);
	});
	it('says when a show cannot be read', () => {
		const shows: StremioItem[] = [{ _id: 'tt1', name: 'A', type: 'series', state: { watched: 'x', timesWatched: 2 } }, { _id: 'tt2', name: 'B', type: 'series', state: { overallTimeWatched: 2 * MIN } }];
		const titles = stremioTitles(shows, new Map([['tt1', null]]));
		expect(titles.map(({ isUnreadable }) => isUnreadable)).toEqual([true, false]);
		expect(readPlayer(titles, choices).map(({ status, episodes }) => [status, episodes.length])).toEqual([['In Progress', 0], ['Watchlist', 0]]);
	});
});

describe('a viewing already in the notes', () => {
	const title = (date: string, isFromPlayer = true) => newTitle({ type: 'Movie', isWatched: true, isFromPlayer, viewings: [{ date, rating: null, comment: '' }] });
	const note = { Status: 'Watched', watched: ['2026-02-01'] };
	it('is not added twice when it was noted the day after', () => {
		expect(importChanges(note, 'Movie', title('2026-02-02'))).toEqual({});
		expect(importChanges(note, 'Movie', title('2026-02-05'))).not.toEqual({});
		expect(importChanges(note, 'Movie', title('2026-02-02', false))).not.toEqual({});
	});
	it('ignores what was ticked at once', () => {
		expect(tickedTogether([0, 30_000, null, 200_000])).toEqual([true, true, false, false]);
	});
});

describe('client of Stremio', () => {
	const make = (answers: (request: HttpRequest) => unknown, status = 200) => {
		const log: HttpRequest[] = [];
		return { log, client: new StremioClient(request => { log.push(request); return Promise.resolve({ status, headers: {}, json: answers(request) }); }, () => 'KEY', decode) };
	};
	it('waits for the code', async () => {
		let isAccepted = false;
		const { client } = make(({ url }) => url.endsWith('/create') ? { success: true, code: 'AB12', link: 'https://link.stremio.com/AB12' } : isAccepted ? { result: { authKey: 'K' } } : { result: null, error: { code: 101 } });
		const pairing = await client.pair();
		expect(await pairing.check()).toBeNull();
		isAccepted = true;
		expect(await pairing.check()).toBe('K');
	});
	it('only opens a page of Stremio', async () => {
		await expect(make(() => ({ code: 'A', link: 'https://stremio.com.evil.org/A' })).client.pair()).rejects.toMatchObject({ code: 'unavailable' });
		expect(['http://stremio.com', 'https://a@stremio.com', 'https://notstremio.com', 'x'].map(link => isPageOf(link, 'stremio.com'))).toEqual([false, false, false, false]);
	});
	it('says when the access was taken back, without the key', async () => {
		const error = await make(() => ({ error: { message: 'Session does not exist', code: 1 } })).client.library().catch((error: unknown) => error);
		expect(error).toMatchObject({ code: 'expired' });
		expect(String(error)).not.toContain('KEY');
	});
	it('asks for nothing more when nothing changed', async () => {
		const { client, log } = make(({ url }) => ({ result: url.endsWith('Meta') ? [['tt1', '2026-01-01T00:00:00Z']] : [film('tt0000001', {}, { _mtime: '2026-01-01T00:00:00Z' }), film('tt0000002', {}, { _mtime: '2026-02-01T00:00:00Z' })] }));
		expect((await client.library({ since: Date.parse('2026-01-02') }))?.titles).toEqual([]);
		expect(log).toHaveLength(1);
		const all = await client.library();
		expect([all?.titles.length, all?.newest]).toEqual([2, Date.parse('2026-02-01T00:00:00Z')]);
		expect((await client.library({ since: Date.parse('2025-12-01') }))?.titles).toHaveLength(2);
	});
});

describe('Nuvio', () => {
	const s = (day: string) => Date.parse(at(day)) / 1000;
	it('reads seconds and milliseconds', () => {
		expect([timeAt(1_700_000_000), timeAt(1_700_000_000_000), timeAt(0), timeAt('x')]).toEqual([1.7e12, 1.7e12, null, null]);
	});
	it('gives a date to each episode', () => {
		const titles = readPlayer(nuvioTitles({
			library: [{ content_id: 'tt0000009', content_type: 'movie', name: 'Later', release_info: '1999' }, { content_id: 'tt0944947', content_type: 'series', name: 'Show' }],
			progress: [{ content_id: 'tt0944947', content_type: 'series', video_id: 'tt0944947:1:3', position: 10 * MIN, duration: 50 * MIN, last_watched: s('2026-03-03') }, { content_id: 'tt0000010', content_type: 'movie', name: 'Opened', position: 100, duration: 6000, last_watched: s('2026-03-03') }],
			watched: [{ content_id: 'tt0944947', content_type: 'series', season: 1, episode: 1, watched_at: s('2026-03-01') * 1000 }, { content_id: 'tt0944947', content_type: 'series', video_id: 'tt0944947:1:2', watched_at: s('2026-03-02') }, { content_id: 'tt0000011', content_type: 'movie', watched_at: s('2026-03-04') }],
		}), choices);
		expect(titles.map(({ title, imdbId, status, year }) => [title || imdbId, status, year])).toEqual([['Later', 'Watchlist', 1999], ['Show', 'In Progress', null], ['tt0000011', 'Watched', null]]);
		expect(titles[1]?.episodes).toEqual([{ season: 1, number: 1, dates: ['2026-03-01'] }, { season: 1, number: 2, dates: ['2026-03-02'] }]);
		expect(titles[2]?.viewings[0]?.date).toBe('2026-03-04');
	});
	const account = { url: 'https://api.nuvio.tv', key: 'PUB', profiles: [], profile: 2 };
	it('renews its access once and keeps the new one', async () => {
		let session: NuvioSession = { access: 'old', refresh: 'r1', expires: 0 };
		const log: string[] = [];
		const client = new NuvioClient(({ url, headers, body }) => {
			log.push(`${url.split('/').pop()} ${headers['Authorization']}`);
			const json = url.includes('/token') ? { access_token: 'new', refresh_token: 'r2', expires_in: 3600 } : url.endsWith('library') ? [{ content_id: 'tt0000001', content_type: 'movie', name: 'A' }] : [];
			expect(body).toContain(url.includes('/token') ? 'r1' : '"p_profile_id":2');
			return Promise.resolve({ status: 200, headers: {}, json });
		}, () => ({ account, session }), next => { session = next; return Promise.resolve(); });
		expect(await client.library()).toHaveLength(1);
		expect(log.filter(line => line.startsWith('token'))).toHaveLength(1);
		expect(log.slice(1).every(line => line.endsWith('Bearer new'))).toBe(true);
		expect([session.refresh, readSession(JSON.stringify(session))?.access, readSession('{')]).toEqual(['r2', 'new', null]);
	});
	it('connects with a code', async () => {
		let status = 'pending';
		const client = new NuvioClient(({ url }) => Promise.resolve({ status: 200, headers: {}, json: url.endsWith('nuvio') ? { version: 1, service: 'nuvio', backend_url: 'https://api.nuvio.tv', publishable_key: 'PUB' }
			: url.endsWith('signup') ? { access_token: 'a' } : url.includes('start_tv') ? [{ code: 'XY', web_url: 'https://nuvio.tv/tv-login?code=XY' }] : url.includes('poll_tv') ? [{ status }]
				: url.includes('exchange') ? { access_token: 'mine', refresh_token: 'r', expires_at: 2e9 } : [{ id: 'p', profile_index: 1, name: 'Moi' }] }), () => null, () => Promise.resolve());
		const pairing = await client.pair();
		expect([pairing.code, pairing.interval, await pairing.check()]).toEqual(['XY', 3000, null]);
		status = 'approved';
		expect(await pairing.check()).toEqual({ session: { access: 'mine', refresh: 'r', expires: 2e12 }, account: { ...account, profiles: [{ index: 1, name: 'Moi' }], profile: 1 } });
		status = 'expired';
		await expect(pairing.check()).rejects.toMatchObject({ code: 'code-expired' });
	});
});

describe('notes of Watch Sync', () => {
	const settings = readWatchSyncSettings({ settings: { properties: { watched: 'fin', status: 'etat', link: 'source', current: 'ep' }, doneTag: '#vu' }, index: { tt0113277: 'F/Heat (1995).md' } });
	const link = (type: string, id: string) => `https://web.stremio.com/#/detail/${type}/${id}`;
	const read = (path: string, properties: Record<string, unknown>, text = '') => readWatchSync(settings, [{ path, properties, text }])?.read(5)[0];
	it('reads the names chosen by the user', () => {
		expect(read('F/Heat (1995).md', { etat: 'watched', fin: '2026-01-05' })).toMatchObject({ title: 'Heat', year: 1995, imdbId: 'tt0113277', status: 'Watched', viewings: [{ date: '2026-01-05' }] });
		expect(read('F/Ran.md', { source: link('movie', 'tt0089881'), tags: ['vu'] })).toMatchObject({ type: 'Movie', title: 'Ran', status: 'Watched' });
		expect(read('F/Ran.md', { source: 'nuvio://meta?type=movie&id=tmdb%3A11645', etat: 'sampled', fin: '2026-01-05' })).toMatchObject({ type: 'Movie', tmdbId: 11645, status: 'Watchlist', viewings: [] });
	});
	it('reads the episodes ticked in the text', () => {
		const text = '# Show\n\n### Season 1\n\n1. [x] A\n2. [ ] B\n\n### Season 2: More\n- [x] C\n- [ ] D\n- [X] E\n\n## Notes\n- [x] buy bread\n';
		expect(read('F/Show (2020-2022).md', { source: link('series', 'tt0944947'), etat: 'watched', fin: '2026-01-05', ep: 'S02E03' }, text)).toMatchObject({
			type: 'Series', title: 'Show', year: 2020, status: 'In Progress', viewings: [], episodes: [{ season: 1, number: 1 }, { season: 2, number: 1 }, { season: 2, number: 3, dates: ['2026-01-05'] }],
		});
	});
	it('leaves the other notes alone', () => {
		expect(readWatchSync(settings, [{ path: 'a.md', properties: { imdb: 'https://www.imdb.com/title/tt0113277/', source: 'https://web.stremio.com/' } }])).toBeNull();
		expect(readWatchSync(readWatchSyncSettings(null), [{ path: 'F/Heat (1995).md', properties: {} }])).toBeNull();
	});
});
