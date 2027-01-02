// What leaves for an account that already has things. The real clients of Trakt and MyAnimeList talk to sites that
// keep what they receive and give it back their own way: what is checked is what reaches the account.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AnimeList } from '../src/modules/screen/domain/anime';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import type { AccountStore } from '../src/modules/screen/providers/account';
import type { HttpRequest } from '../src/modules/screen/providers/jellyfin';
import { MalClient } from '../src/modules/screen/providers/mal';
import { TraktClient } from '../src/modules/screen/providers/trakt';
import { startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';
import { toLocalDate } from '../src/modules/screen/domain/dates';
import { utc } from './support/clock';

const HEAT = 'Films/Heat.md', DARK = 'Films/Dark.md';
const note = (values: string) => `---\n${values}\ntags:\n  - tvtracker\n---\n`;
const movie = (title: string, id: number, more = 'Status: Watched\nRating: 4\nwatched:\n  - 2026-05-02') => note(`Title: ${title}\nType: Movie\nTMDB ID: ${id}\n${more}`);
const series = (title: string, id: number, seen: string, more = '') => note(`Title: ${title}\nType: Series\nTMDB ID: ${id}\nStatus: In Progress\nRating: 0\nseason_episodes: S1 (3), S2 (2)\nseen_episodes:\n  - ${seen}${more}`);

const progress = { update: () => undefined, isCancelled: () => false };
const store: AccountStore = { clientId: () => 'app', token: () => JSON.stringify({ access: 'A', refresh: 'R', expires: Date.now() + 3_600_000 }), keep: async () => {} };
type Row = Record<string, unknown>;
const ids = (tmdb: number, imdb = '') => ({ ids: { ...(tmdb ? { tmdb } : {}), ...(imdb ? { imdb } : {}) }, title: `Title ${tmdb}`, year: 2000 });

// Trakt: one list of rows for each thing it keeps
function traktSite() {
	const rows: Record<string, Row[]> = { 'history/movies': [], 'history/episodes': [], 'ratings/movies': [], 'ratings/shows': [], 'watchlist/movies/rank/asc': [], 'watchlist/shows/rank/asc': [] };
	const site = {
		rows,
		// What was written there, by path
		posted: [] as [string, Row][],
		asked: [] as string[],
		refused: new Set<string>(),
		unknown: new Set<number>(),
		stamp: 1,
		add(path: string, row: Row): void {
			const of = (other: Row) => JSON.stringify((other['movie'] ?? other['show']) as Row);
			// One rating for a title
			if (path.startsWith('ratings')) rows[path] = (rows[path] ?? []).filter(other => of(other) !== of(row));
			(rows[path] ??= []).push(row);
			site.stamp++;
		},
		send: async ({ url, method, body }: HttpRequest) => {
			const { pathname, searchParams } = new URL(url);
			const path = pathname.replace('/sync/', '');
			const answer = (json: unknown, status = 200) => ({ status, headers: {}, json });
			site.asked.push(path);
			if (path === 'last_activities') return answer({ all: `T${site.stamp}` });
			if (method !== 'POST') return answer(searchParams.get('page') === '1' ? rows[path] ?? [] : []);
			if (site.refused.has(path)) return answer(null, 503);
			const sent = JSON.parse(body ?? '{}') as { movies?: Row[]; shows?: Row[] };
			site.posted.push([path, sent as Row]);
			const idOf = (item: Row) => (item['ids'] as { tmdb: number }).tmdb;
			const keeps = (items: Row[] = []) => items.filter(item => !site.unknown.has(idOf(item)));
			for (const item of keeps(sent.movies)) {
				const media = ids(idOf(item));
				if (path === 'history') site.add('history/movies', { watched_at: item['watched_at'], movie: media });
				if (path === 'ratings') site.add('ratings/movies', { rating: item['rating'], movie: media });
				if (path === 'watchlist') site.add('watchlist/movies/rank/asc', { movie: media });
			}
			for (const item of keeps(sent.shows)) {
				const media = ids(idOf(item));
				for (const season of (item['seasons'] ?? []) as { number: number; episodes: { number: number; watched_at: string }[] }[]) {
					for (const { number, watched_at } of season.episodes) site.add('history/episodes', { watched_at, episode: { season: season.number, number }, show: media });
				}
				if (path === 'ratings') site.add('ratings/shows', { rating: item['rating'], show: media });
				if (path === 'watchlist') site.add('watchlist/shows/rank/asc', { show: media });
			}
			return answer({ not_found: { movies: (sent.movies ?? []).filter(item => site.unknown.has(idOf(item))), shows: (sent.shows ?? []).filter(item => site.unknown.has(idOf(item))) } }, 201);
		},
	};
	return site;
}

let vault: FakeVault;
let trakt: ReturnType<typeof traktSite>;

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00') });
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vault = new FakeVault({ [HEAT]: movie('Heat', 949) });
	trakt = traktSite();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

// A client waits between two writings
async function run<T>(work: Promise<T>): Promise<T> {
	let isOver = false;
	const done = work.finally(() => { isOver = true; });
	done.catch(() => {});
	for (let i = 0; i < 200 && !isOver; i++) await vi.advanceTimersByTimeAsync(500);
	return done;
}
async function start(settings: object = {}): Promise<SeenAndNoted> {
	const plugin = await startPlugin(vault, { folder: 'Films', ...settings });
	plugin.trakt = new TraktClient(trakt.send, store);
	return plugin;
}
const plan = async (plugin: SeenAndNoted) => await run(plugin.sender.plan('trakt', progress)) ?? [];
const send = async (plugin: SeenAndNoted) => run(plugin.sender.send('trakt', await plan(plugin), progress));
// What reached the account, one line for each thing
const posted = () => trakt.posted.flatMap(([path, body]) => Object.values(body).flatMap(items => (items as Row[]).flatMap(item => {
	const id = (item['ids'] as { tmdb: number }).tmdb;
	const seasons = (item['seasons'] ?? []) as { number: number; episodes: { number: number }[] }[];
	if (seasons.length > 0) return seasons.flatMap(season => season.episodes.map(({ number }) => `${path} ${id} S${season.number}E${number}`));
	return [`${path} ${id}${item['watched_at'] ? ` ${toLocalDate(new Date(String(item['watched_at'])))}` : ''}${item['rating'] ? ` ${String(item['rating'])}/10` : ''}`];
})));
const rate = async (plugin: SeenAndNoted, path: string, rating: number) => {
	const media = plugin.library.at(path);
	if (media) await plugin.titles.setRating(media, rating, true);
};

describe('what the account has already', () => {
	test('is not sent again', async () => {
		trakt.add('history/movies', { watched_at: utc('2026-05-02T20:00'), movie: ids(949) });
		trakt.add('ratings/movies', { rating: 8, movie: ids(949) });
		const plugin = await start();
		expect(await plan(plugin)).toEqual([]);
		await send(plugin);
		expect(posted()).toEqual([]);
	});

	test('a day apart is the same viewing', async () => {
		trakt.add('history/movies', { watched_at: utc('2026-05-03T01:00'), movie: ids(949) });
		trakt.add('ratings/movies', { rating: 8, movie: ids(949) });
		expect(await plan(await start())).toEqual([]);
	});

	test('another day is another viewing, and only that one leaves', async () => {
		vault = new FakeVault({ [HEAT]: movie('Heat', 949, 'Status: Watched\nRating: 4\nwatched:\n  - 2020-01-10\n  - 2026-05-02') });
		trakt.add('history/movies', { watched_at: utc('2020-01-10T20:00'), movie: ids(949) });
		trakt.add('ratings/movies', { rating: 8, movie: ids(949) });
		await send(await start());
		expect(posted()).toEqual(['history 949 2026-05-02']);
	});

	test('only the episodes it does not have', async () => {
		vault = new FakeVault({ [DARK]: series('Dark', 70523, 'S1E1-3') });
		trakt.add('history/episodes', { watched_at: utc('2024-01-01T20:00'), episode: { season: 1, number: 2 }, show: ids(70523) });
		await send(await start());
		expect(posted()).toEqual(['history 70523 S1E1', 'history 70523 S1E3']);
	});

	// The first time, what is there stays. Later, what the user has just changed is the newest.
	test('its rating stays until the user rates again', async () => {
		trakt.add('history/movies', { watched_at: utc('2026-05-02T20:00'), movie: ids(949) });
		trakt.add('ratings/movies', { rating: 3, movie: ids(949) });
		const plugin = await start();
		await send(plugin);
		expect(posted()).toEqual([]);
		await rate(plugin, HEAT, 5);
		await send(plugin);
		expect(posted()).toEqual(['ratings 949 10/10']);
	});

	test('a title seen there is not put back in its watchlist', async () => {
		vault = new FakeVault({ [HEAT]: movie('Heat', 949, 'Status: Watchlist\nRating: 0') });
		trakt.add('history/movies', { watched_at: utc('2024-05-02T20:00'), movie: ids(949) });
		await send(await start());
		expect(posted()).toEqual([]);
	});

	test('a title to watch is put in its watchlist, once', async () => {
		vault = new FakeVault({ [HEAT]: movie('Heat', 949, 'Status: Watchlist\nRating: 0') });
		const plugin = await start();
		await send(plugin);
		await send(plugin);
		expect(posted()).toEqual(['watchlist 949']);
	});

	test('a title it only knows by its IMDb number is recognised', async () => {
		vault = new FakeVault({ [HEAT]: movie('Heat', 949, 'imdb_id: tt0113277\nStatus: Watched\nRating: 0\nwatched:\n  - 2026-05-02') });
		trakt.add('history/movies', { watched_at: utc('2026-05-02T20:00'), movie: ids(0, 'tt0113277') });
		expect(await plan(await start())).toEqual([]);
	});
});

describe('what was sent', () => {
	test('is remembered after Obsidian was closed, and the account is not read again', async () => {
		const first = await start();
		await send(first);
		expect(posted()).toEqual(['history 949 2026-05-02', 'ratings 949 8/10']);
		stopPlugin(first);
		const second = await start();
		trakt.asked.length = 0;
		expect(await plan(second)).toEqual([]);
		// Nothing moved there since: one question is enough
		expect(trakt.asked).toEqual(['last_activities']);
	});

	// The account can take a while to give it back
	test('is not sent twice even if the account does not show it yet', async () => {
		const plugin = await start();
		await send(plugin);
		for (const path of Object.keys(trakt.rows)) trakt.rows[path] = [];
		trakt.stamp++;
		await send(plugin);
		expect(trakt.rows['history/movies']).toHaveLength(1);
	});

	test('what it does not know is said, and not asked again', async () => {
		trakt.unknown.add(949);
		const plugin = await start();
		expect(await send(plugin)).toEqual({ sent: 0, unknown: ['Heat'] });
		expect(await plan(plugin)).toEqual([]);
	});

	test('stopped by the site halfway: what arrived is not sent again, the rest is', async () => {
		const plugin = await start();
		trakt.refused.add('ratings');
		await expect(send(plugin)).rejects.toThrow();
		expect(posted()).toEqual(['history 949 2026-05-02']);
		stopPlugin(plugin);
		trakt.refused.clear();
		await send(await start());
		expect(posted()).toEqual(['history 949 2026-05-02', 'ratings 949 8/10']);
	});

	test('nothing kept from before once the account is forgotten', async () => {
		const plugin = await start();
		await send(plugin);
		for (const path of Object.keys(trakt.rows)) trakt.rows[path] = [];
		trakt.stamp++;
		await plugin.sender.forget('trakt');
		expect(await plan(plugin)).toHaveLength(1);
	});
});

describe('what the user chose to send', () => {
	const only = async (sendParts: object) => {
		await send(await start({ sendParts: { viewings: true, ratings: true, statuses: true, ...sendParts } }));
		return posted();
	};
	test('without the viewings', async () => expect(await only({ viewings: false })).toEqual(['ratings 949 8/10']));
	test('without the ratings', async () => expect(await only({ ratings: false })).toEqual(['history 949 2026-05-02']));
	test('without the statuses', async () => {
		vault = new FakeVault({ [HEAT]: movie('Heat', 949, 'Status: Watchlist\nRating: 0') });
		expect(await only({ statuses: false })).toEqual([]);
	});
});

describe('a change that leaves by itself', () => {
	const A_WHILE = 20_000;
	test('asks the account first: another device may have sent it', async () => {
		const plugin = await start({ autoSend: ['trakt'] });
		await send(plugin);
		trakt.posted.length = 0;
		trakt.add('ratings/movies', { rating: 10, movie: ids(949) });
		await rate(plugin, HEAT, 5);
		await run(vi.advanceTimersByTimeAsync(A_WHILE));
		expect(posted()).toEqual([]);
	});

	test('then leaves when the account does not have it', async () => {
		const plugin = await start({ autoSend: ['trakt'] });
		await send(plugin);
		trakt.posted.length = 0;
		await rate(plugin, HEAT, 5);
		await run(vi.advanceTimersByTimeAsync(A_WHILE));
		expect(posted()).toEqual(['ratings 949 10/10']);
	});
});

describe('what is sent by itself stays under control', () => {
	const A_WHILE = 20_000;
	test('says how much left', async () => {
		expect(await send(await start())).toEqual({ sent: 1, unknown: [] });
	});
	test('only goes to an account that was chosen for it', async () => {
		const plugin = await start();
		await send(plugin);
		trakt.posted.length = 0;
		await rate(plugin, HEAT, 5);
		await run(vi.advanceTimersByTimeAsync(A_WHILE));
		expect(posted()).toEqual([]);
	});
	// Forgotten, the account is new again: the first time is with the user
	test('stops once the account is forgotten, also after Obsidian was closed', async () => {
		const first = await start({ autoSend: ['trakt'] });
		await send(first);
		await first.sender.forget('trakt');
		stopPlugin(first);
		const second = await start();
		trakt.posted.length = 0;
		await rate(second, HEAT, 5);
		await run(vi.advanceTimersByTimeAsync(A_WHILE));
		expect(posted()).toEqual([]);
	});
});

describe('an anime site', () => {
	const TITAN = 'Films/Titan.md';
	// Two seasons, one title each on the site
	const list: AnimeList = new Map([[16498, { tv: 1429, movie: null, imdb: '', season: 1, offset: 0 }], [25777, { tv: 1429, movie: null, imdb: '', season: 2, offset: 0 }]]);
	const seasons = [{ season: 1, episodes: 3 }, { season: 2, episodes: 2 }];
	function malSite(has: Record<number, number>) {
		const patched: string[] = [];
		const entry = ([id, seen]: [string, number]) => ({ node: { id: Number(id), title: `T${id}`, num_episodes: id === '16498' ? 3 : 2, media_type: 'tv' }, list_status: { status: 'watching', score: 0, num_episodes_watched: seen } });
		const send = async ({ url, method, body }: HttpRequest) => {
			const id = Number(/anime\/(\d+)/.exec(url)?.[1] ?? 0);
			if (method === 'PATCH') patched.push(`${id} ${new URLSearchParams(body).toString()}`);
			return { status: 200, headers: {}, json: url.includes('animelist') ? { data: Object.entries(has).map(entry) } : { num_episodes: id === 16498 ? 3 : 2 } };
		};
		return { send, patched };
	}
	async function connect(site: ReturnType<typeof malSite>): Promise<SeenAndNoted> {
		const plugin = await start();
		plugin.mal = new MalClient(site.send, store, { list: async () => list, seasons: async () => seasons, seasonRating: () => null });
		plugin.details.seasonsOf = async () => seasons as unknown as Awaited<ReturnType<SeenAndNoted['details']['seasonsOf']>>;
		plugin.tmdb = { details: async () => ({ seasons: [] }) as unknown as TmdbDetails } as unknown as SeenAndNoted['tmdb'];
		return plugin;
	}
	const planned = async (plugin: SeenAndNoted) => await run(plugin.sender.plan('mal', progress)) ?? [];

	test('is only sent the titles it has', async () => {
		vault = new FakeVault({ [HEAT]: movie('Heat', 949), [TITAN]: series('Titan', 1429, 'S1E1-3') });
		expect((await planned(await connect(malSite({})))).map(({ title }) => title.title)).toEqual(['Titan']);
	});

	// Its numbers are those of one season: they are placed on those of the show before they are compared
	test('what it has is compared season by season', async () => {
		vault = new FakeVault({ [TITAN]: series('Titan', 1429, 'S1E1-3\n  - S2E1-2') });
		const items = await planned(await connect(malSite({ 16498: 3, 25777: 1 })));
		expect(items.flatMap(({ episodes }) => episodes.map(({ season, number }) => `S${season}E${number}`))).toEqual(['S2E2']);
	});

	test('has no place for the rating of a show with several seasons', async () => {
		vault = new FakeVault({ [TITAN]: series('Titan', 1429, 'S1E1-3').replace('Rating: 0', 'Rating: 5') });
		expect((await planned(await connect(malSite({}))))[0]?.rating).toBeNull();
	});
});
