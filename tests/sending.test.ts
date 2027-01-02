// What leaves for an account that already has things. The real clients of Trakt and MyAnimeList talk to sites that
// keep what they receive and give it back their own way: what is checked is what reaches the account.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AnimeList } from '../src/modules/screen/domain/anime';
import { importChanges } from '../src/modules/screen/domain/imports';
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
	const rows: Record<string, Row[]> = { 'history/movies': [], 'history/episodes': [], 'ratings/movies': [], 'ratings/shows': [], 'ratings/seasons': [], 'ratings/episodes': [], 'watchlist/movies/rank/asc': [], 'watchlist/shows/rank/asc': [] };
	const site = {
		rows,
		// What was written there, by path
		posted: [] as [string, Row][],
		asked: [] as string[],
		refused: new Set<string>(),
		unknown: new Set<number>(),
		stamp: 1,
		add(path: string, row: Row): void {
			const of = (other: Row) => JSON.stringify([other['movie'] ?? other['show'], other['season'], other['episode']]);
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
				for (const season of (item['seasons'] ?? []) as { number: number; rating?: number; episodes?: { number: number; watched_at: string; rating?: number }[] }[]) {
					if (path === 'ratings' && season.rating) site.add('ratings/seasons', { rating: season.rating, season: { number: season.number }, show: media });
					for (const { number, watched_at, rating } of season.episodes ?? []) {
						const episode = { season: season.number, number };
						if (path === 'history') site.add('history/episodes', { watched_at, episode, show: media });
						else if (path === 'ratings') site.add('ratings/episodes', { rating, episode, show: media });
					}
				}
				// With its seasons, they are rated instead of the show
				if (path === 'ratings' && !item['seasons']) site.add('ratings/shows', { rating: item['rating'], show: media });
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
	const seasons = (item['seasons'] ?? []) as { number: number; rating?: number; episodes?: { number: number; rating?: number }[] }[];
	const mark = (rating?: number) => rating ? ` ${rating}/10` : '';
	if (seasons.length > 0) return seasons.flatMap(season => season.episodes ? season.episodes.map(({ number, rating }) => `${path} ${id} S${season.number}E${number}${mark(rating)}`) : [`${path} ${id} S${season.number}${mark(season.rating)}`]);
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

// Every viewing of an episode the account has, as it shows them
const plays = () => (trakt.rows['history/episodes'] ?? []).map(({ watched_at, episode }) => {
	const { season, number } = episode as { season: number; number: number };
	return `S${season}E${number} ${watched_at === 'unknown' || String(watched_at).startsWith('1970') ? '?' : toLocalDate(new Date(String(watched_at)))}`;
}).sort();
const play = (number: number, day: string) => trakt.add('history/episodes', { watched_at: day === '?' ? '1970-01-01T00:00:00.000Z' : utc(`${day}T20:00`), episode: { season: 1, number }, show: ids(70523) });
const AGAIN = '\nearlier_runs:\n  - 2024-01-01 → 2024-01-03 · S1E1-3\nepisode_dates:\n  - 2024-01-01 · S1E1-2\n  - 2024-01-03 · S1E3\n  - 2026-05-02 · S1E1';
const FIRST = ['S1E1 2024-01-01', 'S1E2 2024-01-01', 'S1E3 2024-01-03'];

describe('a show seen again', () => {
	beforeEach(() => { vault = new FakeVault({ [DARK]: series('Dark', 70523, 'S1E1', AGAIN) }); });

	test('leaves with the days of each time, once', async () => {
		const plugin = await start();
		await send(plugin);
		expect(plays()).toEqual(['S1E1 2024-01-01', 'S1E1 2026-05-02', 'S1E2 2024-01-01', 'S1E3 2024-01-03']);
		// An episode once in each request
		for (const [, body] of trakt.posted) for (const show of body['shows'] as { seasons: { episodes: { number: number }[] }[] }[]) for (const { episodes } of show.seasons) expect(new Set(episodes.map(({ number }) => number)).size).toBe(episodes.length);
		expect(await plan(plugin)).toEqual([]);
		// Also read from the account, by another device
		await plugin.sender.forget('trakt');
		expect(await plan(plugin)).toEqual([]);
	});

	test('the first time alone is missing there: only it leaves', async () => {
		play(1, '2026-05-03');
		await send(await start());
		expect(plays()).toEqual(['S1E1 2024-01-01', 'S1E1 2026-05-03', ...FIRST.slice(1)]);
	});

	test('just started again: what was seen before leaves, nothing is made up for now', async () => {
		vault = new FakeVault({ [DARK]: series('Dark', 70523, 'S1E1', AGAIN).replace('seen_episodes:\n  - S1E1', 'seen_episodes: []').replace('\n  - 2026-05-02 · S1E1', '') });
		await send(await start());
		expect(plays()).toEqual(FIRST);
	});

	test('a time without the day of each episode is not given one', async () => {
		vault = new FakeVault({ [DARK]: series('Dark', 70523, 'S1E1', '\nearlier_runs:\n  - 2024-01-01 → 2024-01-03 · S1E1-2\nepisode_dates:\n  - 2026-05-02 · S1E1') });
		const plugin = await start();
		await send(plugin);
		expect(plays()).toEqual(['S1E1 2026-05-02', 'S1E2 ?']);
		expect(await plan(plugin)).toEqual([]);
	});

	test('never more viewings there than here', async () => {
		play(1, '?');
		play(1, '2026-05-02');
		play(2, '?');
		play(3, '2019-06-06');
		expect(await plan(await start())).toEqual([]);
	});

	test('one without a day there can be the first: the last one leaves', async () => {
		play(1, '?');
		await send(await start());
		expect(plays().filter(line => line.startsWith('S1E1'))).toEqual(['S1E1 2026-05-02', 'S1E1 ?']);
	});

	test('a day that the user corrects is not another viewing', async () => {
		const plugin = await start();
		await send(plugin);
		const before = plays();
		vault.write(DARK, vault.text(DARK).replace('2026-05-02 · S1E1', '2026-05-20 · S1E1'));
		await run(vi.advanceTimersByTimeAsync(1000));
		expect(await plan(plugin)).toEqual([]);
		expect(plays()).toEqual(before);
	});

	test('comes back from the account without a change in the note', async () => {
		const plugin = await start();
		await send(plugin);
		const [title] = (await run(plugin.trakt.library()))?.titles ?? [];
		const media = plugin.library.at(DARK);
		expect(title && media && importChanges(plugin.library.notes.frontmatter(media), 'Series', title)).toEqual({});
	});

	test('cut between two requests: nothing twice at the next try', async () => {
		const plugin = await start();
		const { send: answer } = trakt;
		let posts = 0;
		plugin.trakt = new TraktClient(async request => request.method === 'POST' && ++posts === 2 ? { status: 503, headers: {}, json: null } : answer(request), store);
		await expect(send(plugin)).rejects.toThrow();
		await send(plugin);
		expect(plays()).toHaveLength(4);
	});

	test('a list that was already sent adds nothing', async () => {
		const plugin = await start();
		const items = await plan(plugin);
		await run(plugin.sender.send('trakt', items, progress));
		await run(plugin.sender.send('trakt', items, progress));
		expect(plays()).toHaveLength(4);
	});
});

// The same rules for both: each scenario is played with a movie, then with an episode
describe.each([
	{ what: 'a movie', path: HEAT, list: 'history/movies', key: 'Movie-949', noteOf: (days: string[], undated = 0) => movie('Heat', 949, `Status: Watched\nRating: 0${days.length > 0 ? `\nwatched:${days.map(day => `\n  - ${day}`).join('')}` : ''}${undated ? `\nseen_without_date: ${undated}` : ''}`), row: { movie: ids(949) } },
	{ what: 'an episode', path: DARK, list: 'history/episodes', key: 'Series-70523', noteOf: (days: string[], undated = 0) => series('Dark', 70523, 'S1E1', `${Array.from({ length: days.length + undated - 1 }, (_, i) => i === 0 ? '\nearlier_runs:\n  - S1E1' : '\n  - S1E1').join('')}${days.length > 0 ? `\nepisode_dates:${days.map(day => `\n  - ${day} · S1E1`).join('')}` : ''}`), row: { episode: { season: 1, number: 1 }, show: ids(70523) } },
])('the day of $what', ({ path, list, key, noteOf, row }) => {
	const there = () => (trakt.rows[list] ?? []).map(({ watched_at }) => watched_at === 'unknown' || String(watched_at).startsWith('1970') ? '?' : toLocalDate(new Date(String(watched_at)))).sort();
	const has = (day: string) => trakt.add(list, { watched_at: day === '?' ? '1970-01-01T00:00:00.000Z' : utc(`${day}T20:00`), ...row });
	const says = async (days: string[], undated = 0) => {
		vault.write(path, noteOf(days, undated));
		await run(vi.advanceTimersByTimeAsync(1000));
	};
	const begin = (days: string[], undated = 0, settings: object = {}) => {
		vault = new FakeVault({ [path]: noteOf(days, undated) });
		return start(settings);
	};
	const on = (day: string) => vi.setSystemTime(new Date(`${day}T12:00:00`));
	const doubts = async (plugin: SeenAndNoted) => (await plugin.sender.doubts('trakt')).flatMap(({ doubts: found }) => found.map(({ day, there: other }) => `${day} ~ ${other || '?'}`));

	test('corrected after it was sent, adds nothing, however often it is sent', async () => {
		const plugin = await begin(['2026-05-02']);
		await send(plugin);
		await says(['2026-04-20']);
		for (let i = 0; i < 3; i++) await send(plugin);
		expect(there()).toEqual(['2026-05-02']);
		expect(await doubts(plugin)).toEqual(['2026-04-20 ~ 2026-05-02']);
	});

	test('corrected twice, with Obsidian closed in between', async () => {
		const first = await begin(['2026-05-02']);
		await send(first);
		await says(['2026-04-20']);
		await send(first);
		stopPlugin(first);
		on('2026-06-20');
		const second = await start();
		await says(['2026-03-01']);
		await send(second);
		expect(there()).toEqual(['2026-05-02']);
	});

	test('taken away, then given again another day', async () => {
		const plugin = await begin(['2026-05-02', '2026-05-20']);
		await send(plugin);
		await says(['2026-05-02']);
		await send(plugin);
		await says(['2026-05-02', '2026-05-15']);
		await send(plugin);
		expect(there()).toEqual(['2026-05-02', '2026-05-20']);
	});

	test('seen again: the new one leaves', async () => {
		const plugin = await begin(['2026-05-02']);
		await send(plugin);
		on('2026-07-10');
		await says(['2026-05-02', '2026-07-09']);
		await send(plugin);
		expect(there()).toEqual(['2026-05-02', '2026-07-09']);
	});

	// Sent the day it was ticked, then moved to a day that had not come yet: still the same viewing
	test('moved to a later day: the user is asked, by itself or not, on this device or another', async () => {
		const plugin = await begin(['2026-05-30'], 0, { autoSend: ['trakt'] });
		await send(plugin);
		on('2026-06-10');
		await says(['2026-06-05']);
		await run(vi.advanceTimersByTimeAsync(20_000));
		await send(plugin);
		expect(there()).toEqual(['2026-05-30']);
		expect(await doubts(plugin)).toEqual(['2026-06-05 ~ 2026-05-30']);
		await plugin.sender.forget('trakt');
		await send(plugin);
		on('2026-07-10');
		await says(['2026-07-09']);
		await send(plugin);
		expect(there()).toEqual(['2026-05-30']);
		// Then really seen again
		on('2026-08-10');
		await says(['2026-07-09', '2026-08-09']);
		await send(plugin);
		await send(plugin);
		expect(there()).toHaveLength(2);
	});

	// Whatever is changed and whenever it is sent
	test('without the user, never more viewings there than in the note', async () => {
		const days = ['2019-06-06', '2026-04-20', '2026-05-02', '2026-06-05', '2026-07-09'];
		const sets = Array.from({ length: 2 ** days.length - 1 }, (_, i) => days.filter((_day, bit) => (i + 1) & 1 << bit));
		for (const before of sets) for (const after of [sets[(sets.indexOf(before) * 7 + 3) % sets.length] ?? [], sets[(sets.indexOf(before) * 11 + 5) % sets.length] ?? []]) {
			on('2026-06-01');
			trakt = traktSite();
			const plugin = await begin(before);
			await send(plugin);
			on('2026-07-10');
			await says(after);
			await send(plugin);
			await send(plugin);
			expect(there().length, `${before.join()} then ${after.join()}`).toBe(Math.max(before.length, after.length));
			stopPlugin(plugin);
		}
	});

	test('an older viewing added to the note is one more', async () => {
		const plugin = await begin(['2026-05-02']);
		await send(plugin);
		await says(['2020-01-10', '2026-05-02']);
		await send(plugin);
		expect(there()).toEqual(['2020-01-10', '2026-05-02']);
	});

	test('corrected and seen again at once: only the new one leaves', async () => {
		const plugin = await begin(['2026-05-02']);
		await send(plugin);
		on('2026-07-10');
		await says(['2026-04-20', '2026-07-09']);
		await send(plugin);
		await send(plugin);
		expect(there()).toEqual(['2026-05-02', '2026-07-09']);
	});

	test('a day given later to a viewing that had none', async () => {
		const plugin = await begin([], 1);
		await send(plugin);
		expect(there()).toEqual(['?']);
		await says(['2026-04-20']);
		await send(plugin);
		expect(there()).toEqual(['?']);
		on('2026-07-10');
		await says(['2026-07-09'], 1);
		await send(plugin);
		expect(there()).toEqual(['2026-07-09', '?']);
	});

	test('the user says that it was seen once more', async () => {
		has('2019-06-06');
		const plugin = await begin(['2024-01-01']);
		await send(plugin);
		expect(there()).toEqual(['2019-06-06']);
		expect(await doubts(plugin)).toEqual(['2024-01-01 ~ 2019-06-06']);
		const items = await run(plugin.sender.plan('trakt', progress, { seenAgain: new Set([key]) })) ?? [];
		await run(plugin.sender.send('trakt', items, progress));
		await send(plugin);
		expect(there()).toEqual(['2019-06-06', '2024-01-01']);
		expect(await doubts(plugin)).toEqual([]);
	});

	test('the old one removed there by the user: the right day leaves', async () => {
		const plugin = await begin(['2026-05-02']);
		await send(plugin);
		await says(['2026-04-20']);
		await send(plugin);
		trakt.rows[list] = [];
		trakt.stamp++;
		await send(plugin);
		expect(there()).toEqual(['2026-04-20']);
	});

	test('received by a site whose answer is lost, then corrected or not', async () => {
		const plugin = await begin(['2026-05-02']);
		const { send: answer } = trakt;
		let isCut = true;
		plugin.trakt = new TraktClient(async request => {
			const given = await answer(request);
			return isCut && request.method === 'POST' ? { status: 503, headers: {}, json: null } : given;
		}, store);
		await expect(send(plugin)).rejects.toThrow();
		isCut = false;
		await send(plugin);
		expect(there()).toEqual(['2026-05-02']);
		await says(['2026-04-20']);
		await send(plugin);
		expect(there()).toEqual(['2026-05-02']);
	});

	test('never received: leaves at the next try, with the day of the note', async () => {
		const plugin = await begin(['2026-05-02']);
		trakt.refused.add('history');
		await expect(send(plugin)).rejects.toThrow();
		trakt.refused.clear();
		await says(['2026-04-20']);
		await send(plugin);
		await send(plugin);
		expect(there()).toEqual(['2026-04-20']);
	});

	test('forgotten or read by another device, a correction is still not added', async () => {
		const plugin = await begin(['2026-05-02']);
		await send(plugin);
		await says(['2026-04-20']);
		await plugin.sender.forget('trakt');
		await send(plugin);
		expect(there()).toEqual(['2026-05-02']);
	});

	test('by itself: a correction stays, a new viewing leaves', async () => {
		const plugin = await begin(['2026-05-02'], 0, { autoSend: ['trakt'] });
		await send(plugin);
		await says(['2026-04-20']);
		await run(vi.advanceTimersByTimeAsync(20_000));
		expect(there()).toEqual(['2026-05-02']);
		on('2026-07-10');
		await says(['2026-04-20', '2026-07-09']);
		await run(vi.advanceTimersByTimeAsync(20_000));
		expect(there()).toEqual(['2026-05-02', '2026-07-09']);
	});

	test('already there before it was in the library: the user says if it is the same', async () => {
		has('2019-06-06');
		const plugin = await begin(['2026-05-02']);
		await send(plugin);
		expect(there()).toEqual(['2019-06-06']);
		expect(await doubts(plugin)).toEqual(['2026-05-02 ~ 2019-06-06']);
	});
});

test('a movie only rated there has no viewing yet', async () => {
	trakt.add('ratings/movies', { rating: 8, movie: ids(949) });
	await send(await start());
	expect(posted()).toEqual(['history 949 2026-05-02']);
});

// With the file of 1.1.1
test('a day corrected around an update adds nothing', async () => {
	trakt.add('history/movies', { watched_at: utc('2026-05-02T20:00'), movie: ids(949) });
	vault = new FakeVault({ [HEAT]: movie('Heat', 949, 'Status: Watched\nRating: 0\nwatched:\n  - 2026-04-20') });
	const plugin = await start();
	const { file } = plugin.sender as unknown as { file: { write(value: unknown): Promise<void> } };
	await file.write({ trakt: { stamp: 'T2', date: '2026-05-10', known: { 'Movie-949': { isSeen: true, days: ['2026-05-02'], episodes: [], rating: null, status: '', said: { rating: null, status: 'Watched' } } } } });
	await send(plugin);
	expect(posted()).toEqual([]);
	vault.write(HEAT, vault.text(HEAT).replace('  - 2026-04-20', '  - 2026-05-28'));
	await run(vi.advanceTimersByTimeAsync(1000));
	await send(plugin);
	expect(posted()).toEqual([]);
});

describe('the ratings of seasons and episodes', () => {
	const NOTES = '\nepisode_notes:\n  - S1 · 4/5 · Slow start\n  - S1E2 · 5/5\n  - S1E3 · No rating';
	const rated = (more = '') => series('Dark', 70523, 'S1E1-3', NOTES + more).replace('Rating: 0', 'Rating: 4.5');
	const ratings = () => posted().filter(line => line.startsWith('ratings'));
	beforeEach(() => { vault = new FakeVault({ [DARK]: rated() }); });

	test('leave with the one of the show, each at its place, once', async () => {
		const plugin = await start();
		await send(plugin);
		expect(ratings()).toEqual(['ratings 70523 9/10', 'ratings 70523 S1 8/10', 'ratings 70523 S1E2 10/10']);
		expect(trakt.rows['ratings/shows']).toHaveLength(1);
		await plugin.sender.forget('trakt');
		expect(await plan(plugin)).toEqual([]);
	});

	test('the ones that are there stay, until the user changes theirs', async () => {
		trakt.add('ratings/seasons', { rating: 3, season: { number: 1 }, show: ids(70523) });
		trakt.add('ratings/episodes', { rating: 2, episode: { season: 1, number: 2 }, show: ids(70523) });
		const plugin = await start();
		await send(plugin);
		expect(ratings()).toEqual(['ratings 70523 9/10']);
		vault.write(DARK, vault.text(DARK).replace('S1E2 · 5/5', 'S1E2 · 1.5/5'));
		await run(vi.advanceTimersByTimeAsync(1000));
		await send(plugin);
		expect(ratings().slice(1)).toEqual(['ratings 70523 S1E2 3/10']);
		// Taken away here: it stays there
		vault.write(DARK, vault.text(DARK).replace('S1E2 · 1.5/5', 'S1E2 · A word'));
		await run(vi.advanceTimersByTimeAsync(1000));
		expect(await plan(plugin)).toEqual([]);
	});

	test('an episode rated there and not in its history still has to be sent', async () => {
		trakt.add('ratings/episodes', { rating: 10, episode: { season: 1, number: 2 }, show: ids(70523) });
		await send(await start());
		expect(plays()).toEqual(['S1E1 ?', 'S1E2 ?', 'S1E3 ?']);
	});

	test('stay here without the ratings', async () => {
		await send(await start({ sendParts: { viewings: true, ratings: false, statuses: true } }));
		expect(ratings()).toEqual([]);
	});

	test('a change that could not leave is tried again', async () => {
		const plugin = await start();
		await send(plugin);
		vault.write(DARK, vault.text(DARK).replace('S1E2 · 5/5', 'S1E2 · 3/5').replace('- S1E1-3', '- S1E1-3\n  - S2E1').replace('Rating: 4.5', 'Rating: 2'));
		await run(vi.advanceTimersByTimeAsync(1000));
		trakt.refused.add('ratings');
		await expect(send(plugin)).rejects.toThrow();
		trakt.refused.clear();
		trakt.posted.length = 0;
		await send(plugin);
		expect(posted()).toEqual(['ratings 70523 4/10', 'ratings 70523 S1E2 6/10']);
	});
});

// The file of 1.1.1 knows the episodes, not their days nor the ratings of the parts
describe('after an update', () => {
	const A_WHILE = 20_000;
	async function older(): Promise<SeenAndNoted> {
		vault = new FakeVault({ [DARK]: series('Dark', 70523, 'S1E1', `${AGAIN}\nepisode_notes:\n  - S1E2 · 5/5`), [HEAT]: movie('Heat', 949) });
		play(1, '2026-05-02');
		const plugin = await start({ autoSend: ['trakt'] });
		const file = (plugin.sender as unknown as { file: { write(value: unknown): Promise<void> } }).file;
		await file.write({ trakt: { stamp: `T${trakt.stamp}`, date: '2026-05-30', known: {
			'Series-70523': { isSeen: true, days: [], episodes: ['1x1'], rating: null, status: '', said: { rating: null, status: 'In Progress' } },
			'Movie-949': { isSeen: true, days: ['2026-05-02'], episodes: [], rating: 8, status: '', said: { rating: 8, status: 'Watched' } },
		} } });
		trakt.add('history/movies', { watched_at: utc('2026-05-02T20:00'), movie: ids(949) });
		trakt.add('ratings/movies', { rating: 8, movie: ids(949) });
		return plugin;
	}

	test('the account is read again, even when nothing moved there', async () => {
		const plugin = await older();
		trakt.stamp = Number((await plugin.trakt.activity()).slice(1));
		await send(plugin);
		expect(plays()).toEqual(['S1E1 2024-01-01', 'S1E1 2026-05-02', ...FIRST.slice(1)]);
	});

	test('what is old does not leave by itself before the user has sent it', async () => {
		const plugin = await older();
		await rate(plugin, HEAT, 5);
		await run(vi.advanceTimersByTimeAsync(A_WHILE));
		expect(posted()).toEqual(['ratings 949 10/10']);
		await send(plugin);
		expect(plays()).toHaveLength(4);
		trakt.posted.length = 0;
		vault.write(DARK, vault.text(DARK).replace('S1E2 · 5/5', 'S1E2 · 4/5'));
		await run(vi.advanceTimersByTimeAsync(A_WHILE));
		expect(posted()).toEqual(['ratings 70523 S1E2 8/10']);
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

	// The account says what it has
	test('is sent again when it was removed there', async () => {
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
