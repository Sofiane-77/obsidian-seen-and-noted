import { describe, expect, it } from 'vitest';
import { matchTvdb, readTvdbEpisodes, readTvdbOrders, tvdbGroups, tvdbOrderId, tvdbOrderOf, type TvdbEpisode } from '../src/modules/screen/domain/tvdb';
import type { Episode } from '../src/modules/screen/domain/episodes';
import type { HttpRequest } from '../src/modules/screen/providers/jellyfin';
import type { HttpResponse } from '../src/modules/screen/providers/tmdb';
import { TvdbClient } from '../src/modules/screen/providers/tvdb';

const day = (from: string, days: number) => new Date(Date.parse(from) + days * 86_400_000).toISOString().slice(0, 10);
const own = (season: number, number: number, airDate: string | null, name = ''): Episode => ({ season, number, name, airDate, runtime: null, overview: '' });
const theirs = (id: number, season: number, number: number, aired: string | null, name = ''): TvdbEpisode => ({ id, season, number, name, aired });
const names = { season: (number: number) => `Season ${number}`, specials: 'Specials', others: 'Others' };
const codes = (found: Map<number, Episode>) => Object.fromEntries(Array.from(found, ([id, { season, number }]) => [id, `${season}x${number}`]));

describe('reading TheTVDB', () => {
	it('keeps the orders it knows, without the ones that only have specials', () => {
		const season = (type: string, number: number) => ({ number, type: { type } });
		expect(readTvdbOrders({ data: { seasons: [season('absolute', 1), season('official', 0), season('official', 1), season('dvd', 0), season('new', 1)] } })).toEqual(['official', 'absolute']);
		expect(readTvdbOrders({ data: { seasonTypes: [{ type: 'dvd' }] } })).toEqual(['dvd']);
		expect(readTvdbOrders('oops')).toEqual([]);
	});
	it('reads the episodes', () => {
		expect(readTvdbEpisodes({ data: { episodes: [{ id: 5, seasonNumber: 1, number: 2, name: 'B', aired: '2020-01-02' }, { id: 6 }] }, links: { next: 'https://…' } })).toEqual({ hasMore: true, episodes: [theirs(5, 1, 2, '2020-01-02', 'B')] });
	});
	it('knows its own orders in the settings', () => {
		expect(tvdbOrderOf(tvdbOrderId('dvd'))).toBe('dvd');
		expect(tvdbOrderOf('tvdb:what')).toBeNull();
		expect(tvdbOrderOf('5ae1')).toBeNull();
		expect(tvdbOrderOf(undefined)).toBeNull();
	});
});

describe('the same episodes on both sites', () => {
	it('two seasons there, a single long one here', () => {
		const there = [1, 2, 3, 4].map(i => theirs(i, i < 3 ? 1 : 2, i < 3 ? i : i - 2, day('2020-01-01', i * 7)));
		expect(codes(matchTvdb(there, [1, 2, 3, 4].map(i => own(1, i, day('2020-01-01', i * 7)))))).toEqual({ 1: '1x1', 2: '1x2', 3: '1x3', 4: '1x4' });
	});
	it('aired after midnight: a day apart', () => {
		const there = [1, 2, 3].map(i => theirs(i, 1, i, day('2020-01-01', i * 7)));
		expect(codes(matchTvdb(there, [1, 2, 3].map(i => own(2, i + 10, day('2020-01-02', i * 7)))))).toEqual({ 1: '2x11', 2: '2x12', 3: '2x13' });
	});
	it('a whole season on the same day', () => {
		const there = [1, 2, 3].map(i => theirs(i, 1, i, '2020-01-01'));
		expect(codes(matchTvdb(there, [1, 2, 3].map(i => own(1, i, '2020-01-01'))))).toEqual({ 1: '1x1', 2: '1x2', 3: '1x3' });
	});
	it('never takes a special for an episode of the same day', () => {
		expect(codes(matchTvdb([theirs(1, 1, 1, '2020-01-01'), theirs(2, 0, 1, '2020-01-01')], [own(0, 4, '2020-01-01'), own(1, 1, '2020-01-01')]))).toEqual({ 1: '1x1', 2: '0x4' });
	});
	it('one episode in two parts there: nothing is guessed', () => {
		const found = matchTvdb([theirs(1, 1, 1, '2020-01-01', 'Pilot (1)'), theirs(2, 1, 2, '2020-01-01', 'Pilot (2)'), theirs(3, 1, 3, '2020-01-08')], [own(1, 1, '2020-01-01', 'Pilot'), own(1, 2, '2020-01-08')]);
		expect(codes(found)).toEqual({ 1: '1x1', 3: '1x2' });
	});
	it('without a day, the number then the name', () => {
		expect(codes(matchTvdb([theirs(1, 1, 1, null), theirs(2, 5, 9, null, 'The Train Job')], [own(1, 1, '2020-01-01'), own(1, 2, '2020-01-08', 'the train job')]))).toEqual({ 1: '1x1', 2: '1x2' });
		// The same number, years apart
		expect(matchTvdb([theirs(1, 1, 1, '1990-01-01')], [own(1, 1, '2020-01-01')]).size).toBe(0);
	});
});

describe('an order of TheTVDB', () => {
	it('puts the episodes in the order of the DVDs', () => {
		const aired = [1, 2, 3].map(i => theirs(i, 1, i, day('2020-01-01', i * 7)));
		const dvd = [theirs(3, 1, 1, null), theirs(1, 1, 2, null), theirs(2, 1, 3, null)];
		const groups = tvdbGroups('dvd', dvd, aired, [1, 2, 3].map(i => own(1, i, day('2020-01-01', i * 7))), names);
		expect(groups).toMatchObject([{ name: 'Season 1', places: [1, 2, 3], episodes: [{ number: 3 }, { number: 1 }, { number: 2 }] }]);
	});
	it('cuts a long show without seasons and loses nothing', () => {
		const days = Array.from({ length: 230 }, (_, i) => day('2000-01-01', i * 7));
		const aired = days.map((date, i) => theirs(i + 1, 1 + Math.floor(i / 50), 1 + i % 50, date));
		const mine = [...days.map((date, i) => own(1 + Math.floor(i / 80), 1 + i % 80, date)), own(0, 1, '1999-01-01')];
		const groups = tvdbGroups('absolute', aired.map(({ id, aired: date }) => theirs(id, 1, id, date)), aired, mine, names) ?? [];
		expect(groups.map(({ name, episodes }) => [name, episodes.length])).toEqual([['1–100', 100], ['101–200', 100], ['201–230', 30], ['Others', 1]]);
		expect(groups[1]?.places?.[0]).toBe(101);
		expect(groups[1]?.episodes[0]).toMatchObject({ season: 2, number: 21 });
		expect(groups.flatMap(({ episodes }) => episodes)).toHaveLength(mine.length);
	});
	it('says nothing when the sites do not agree', () => {
		expect(tvdbGroups('dvd', [theirs(1, 1, 1, null)], [theirs(1, 1, 1, '1990-01-01')], [own(1, 1, '2020-01-01')], names)).toBeNull();
		expect(tvdbGroups('dvd', [], [], [own(1, 1, '2020-01-01')], names)).toBeNull();
	});
});

describe('asking TheTVDB', () => {
	const client = (answer: (request: HttpRequest, count: number) => Partial<HttpResponse>, keys = { key: ' KEY ', pin: '' }) => {
		const asked: HttpRequest[] = [];
		return { asked, keys, tvdb: new TvdbClient(request => { asked.push(request); return Promise.resolve({ status: 200, headers: {}, json: null, ...answer(request, asked.length) }); }, () => keys) };
	};
	const login = { json: { data: { token: 'T' } } };
	it('signs in once, reads every page and remembers', async () => {
		const { tvdb, asked } = client(({ url }) => url.endsWith('/login') ? login : { json: { data: { episodes: [{ id: url.endsWith('page=0') ? 1 : 2, seasonNumber: 1, number: 1 }] }, links: { next: url.endsWith('page=0') ? 'more' : null } } });
		expect(await tvdb.episodes(7, 'dvd')).toHaveLength(2);
		await tvdb.episodes(7, 'dvd');
		expect(asked.map(({ url }) => url.replace('https://api4.thetvdb.com/v4', ''))).toEqual(['/login', '/series/7/episodes/dvd?page=0', '/series/7/episodes/dvd?page=1']);
		expect(asked[0]?.body).toBe('{"apikey":"KEY"}');
		expect(asked[1]?.headers['Authorization']).toBe('Bearer T');
	});
	it('sends the PIN when there is one', async () => {
		const { tvdb, asked } = client(() => login, { key: 'KEY', pin: '1234' });
		await tvdb.checkKey();
		expect(asked[0]?.body).toBe('{"apikey":"KEY","pin":"1234"}');
	});
	it('signs in again when its token is over, once', async () => {
		const { tvdb, asked } = client(({ url }, count) => url.endsWith('/login') ? login : count === 2 ? { status: 401 } : { json: { data: { seasons: [{ number: 1, type: { type: 'dvd' } }] } } });
		expect(await tvdb.orders(7)).toEqual(['dvd']);
		expect(asked).toHaveLength(4);
		await expect(client(({ url }) => url.endsWith('/login') ? login : { status: 401 }).tvdb.orders(7)).rejects.toMatchObject({ code: 'invalid-key' });
	});
	it('says what went wrong without the key and asks again later', async () => {
		await expect(client(() => ({ status: 401 })).tvdb.checkKey()).rejects.toMatchObject({ code: 'invalid-key', message: 'TheTVDB: invalid-key' });
		await expect(client(() => login, { key: ' ', pin: '' }).tvdb.checkKey()).rejects.toMatchObject({ code: 'missing-key' });
		let isDown = true;
		const { tvdb } = client(({ url }) => url.endsWith('/login') ? login : isDown ? { status: 500 } : { json: { data: {} } });
		await expect(tvdb.orders(7)).rejects.toMatchObject({ code: 'unavailable' });
		isDown = false;
		expect(await tvdb.orders(7)).toEqual([]);
	});
});
