import { beforeAll, describe, expect, it, vi } from 'vitest';
import { chunks, type AccountStore } from '../src/account';
import { MalClient, readMalList } from '../src/mal';
import { knownOf, whatToSend, type LocalTitle, type Outgoing } from '../src/domain/remote';
import type { HttpRequest } from '../src/jellyfin';
import { SimklClient, simklHistory } from '../src/simkl';
import { historyBody, readComments, TraktClient } from '../src/trakt';
import type { HttpResponse } from '../src/tmdb';

// Obsidian's window, without its pauses
beforeAll(() => vi.stubGlobal('window', { setTimeout: (run: () => void) => setTimeout(run, 0) }));

type Answer = Partial<HttpResponse> | undefined;
function site(answer: (request: HttpRequest, count: number) => Answer) {
	const asked: HttpRequest[] = [];
	const send = (request: HttpRequest) => {
		asked.push(request);
		return Promise.resolve({ status: 200, headers: {}, json: null, ...answer(request, asked.length) });
	};
	return { asked, send };
}
const store = (expires = Date.now() + 3_600_000): AccountStore & { saved: string } => ({
	saved: JSON.stringify({ access: 'A1', refresh: 'R1', expires }), clientId: () => 'app', token() { return this.saved; }, keep(token) { this.saved = token; return Promise.resolve(); },
});
const film = (tmdbId: number, values: Partial<Outgoing> = {}): Outgoing => ({ title: { type: 'Movie', tmdbId, imdbId: '', title: `Film ${tmdbId}`, isSeen: true, days: ['2024-05-10'], episodes: [], rating: null, status: 'Watched' }, days: ['2024-05-10'], isUndated: false, episodes: [], rating: null, status: '', ...values });
const show = (tmdbId: number, numbers: number[], values: Partial<LocalTitle> = {}): Outgoing => {
	const episodes = numbers.map(number => ({ season: 1, number, date: number === 1 ? '2024-01-01' : null }));
	const title: LocalTitle = { type: 'Series', tmdbId, imdbId: '', title: 'Show', isSeen: true, days: [], episodes, rating: null, status: 'In Progress', ...values };
	return { title, days: [], isUndated: false, episodes, rating: title.rating, status: '' };
};
const bodyOf = (request: HttpRequest | undefined) => JSON.parse(request?.body ?? '{}') as Record<string, unknown[]>;

describe('Trakt', () => {
	it('reads the whole account and says who said it', async () => {
		const { send, asked } = site(({ url }) => {
			if (url.includes('last_activities')) return { json: { all: 'T2' } };
			if (url.includes('page=2')) return { json: [] };
			if (url.includes('history/movies')) return { json: [{ watched_at: '2024-05-10T20:00:00.000Z', movie: { title: 'Heat', year: 1995, ids: { tmdb: 949 } } }] };
			if (url.includes('history/episodes')) return { json: [{ watched_at: '2024-01-02T20:00:00.000Z', episode: { season: 1, number: 3 }, show: { title: 'Dark', year: 2017, ids: { tmdb: 70523 } } }] };
			if (url.includes('ratings/movies')) return { json: [{ rating: 9, rated_at: '2024-05-11T00:00:00.000Z', movie: { title: 'Heat', year: 1995, ids: { tmdb: 949 } } }] };
			if (url.includes('watchlist/shows')) return { json: [{ rank: 1, listed_at: '2024-01-01T00:00:00.000Z', show: { title: 'Lost', year: 2004, ids: { tmdb: 4607 } } }] };
			return { json: [] };
		});
		const reading = await new TraktClient(send, store()).library();
		const known = new Map(reading?.titles.map(title => [title.tmdbId, knownOf(title)]));
		expect(reading?.newest).toBe('T2');
		expect(known.get(949)).toMatchObject({ isSeen: true, days: ['2024-05-10'], rating: 9 });
		expect(known.get(70523)).toMatchObject({ isSeen: true, episodes: ['1x3'] });
		expect(known.get(4607)).toMatchObject({ isSeen: false, status: 'Watchlist' });
		expect(reading?.titles.every(({ from }) => from === 'Trakt')).toBe(true);
		expect(asked[0]?.headers).toMatchObject({ Authorization: 'Bearer A1', 'trakt-api-key': 'app' });
	});
	it('asks one thing when nothing moved', async () => {
		const { send, asked } = site(() => ({ json: { all: 'T2' } }));
		expect(await new TraktClient(send, store()).library({ since: 'T2' })).toMatchObject({ titles: [], isPart: true });
		expect(asked).toHaveLength(1);
	});
	it('writes days, unknown days and episodes by season', () => {
		const body = historyBody([film(1), film(2, { days: [], isUndated: true }), show(3, [1, 2])]) as { movies: { watched_at: string }[]; shows: { seasons: { number: number; episodes: { number: number; watched_at: string }[] }[] }[] };
		expect(body.movies.map(({ watched_at }) => watched_at.slice(0, 7))).toEqual(['2024-05', 'unknown']);
		expect(body.shows[0]?.seasons[0]?.episodes.map(({ number, watched_at }) => [number, watched_at.length > 7])).toEqual([[1, true], [2, false]]);
	});
	it('tells which titles are not there', async () => {
		const { send } = site(() => ({ status: 201, json: { not_found: { movies: [{ ids: { tmdb: 2 } }] } } }));
		const sent: unknown[] = [];
		await new TraktClient(send, store()).send([film(1), film(2)], { onSent: ({ done, unknown }) => { sent.push(done.map(({ title }) => title.tmdbId), unknown.map(({ title }) => title.tmdbId)); return Promise.resolve(); } });
		expect(sent).toEqual([[1], [2]]);
	});
	it('still sends what was seen when the watchlist is full', async () => {
		const { send, asked } = site(({ url }) => url.endsWith('/watchlist') ? { status: 420 } : { status: 201, json: {} });
		const many = [...Array.from({ length: 100 }, (_, i) => film(i, { days: [], status: 'Watchlist' })), film(500)];
		await expect(new TraktClient(send, store()).send(many)).rejects.toMatchObject({ code: 'full' });
		expect(asked.map(({ url }) => url.split('/').pop())).toEqual(['watchlist', 'history']);
	});
	it('writes down the viewings that left when the ratings fail', async () => {
		const { send } = site(({ url }) => url.endsWith('/ratings') ? { status: 500 } : { status: 201, json: {} });
		const done: Outgoing[] = [];
		await expect(new TraktClient(send, store()).send([film(1, { rating: 8 })], { onSent: sent => { done.push(...sent.done); return Promise.resolve(); } })).rejects.toMatchObject({ code: 'unavailable' });
		expect(done).toMatchObject([{ days: ['2024-05-10'], rating: null }]);
	});
	it('renews its access once, even asked twice', async () => {
		const own = store(0);
		const { send, asked } = site(({ url }) => url.includes('/oauth/token') ? { json: { access_token: 'A2', refresh_token: 'R2', expires_in: 1000 } } : { json: { all: 'T' } });
		const client = new TraktClient(send, own);
		await Promise.all([client.activity(), client.activity()]);
		expect(asked.filter(({ url }) => url.includes('/oauth/token'))).toHaveLength(1);
		expect(own.saved).toContain('R2');
	});
	it('says when the access was taken back', async () => {
		await expect(new TraktClient(site(() => ({ status: 400 })).send, store(0)).activity()).rejects.toMatchObject({ code: 'expired' });
		await expect(new TraktClient(site(() => ({ status: 401 })).send, store()).activity()).rejects.toMatchObject({ code: 'expired' });
	});
	it('waits when it is out of breath, not forever', async () => {
		const { send, asked } = site((_, count) => count === 1 ? { status: 429, headers: { 'Retry-After': '1' } } : { json: { all: 'T' } });
		expect(await new TraktClient(send, store()).activity()).toBe('T');
		expect(asked).toHaveLength(2);
		await expect(new TraktClient(site(() => ({ status: 429 })).send, store()).activity()).rejects.toMatchObject({ code: 'limit' });
	});
	it('pairs with a code', async () => {
		let polls = 0;
		const { send } = site(({ url }) => url.endsWith('/device/code') ? { json: { device_code: 'D', user_code: 'ABCD', verification_url: 'https://trakt.tv/activate', interval: 5 } } : ++polls === 1 ? { status: 400 } : { json: { access_token: 'A', refresh_token: 'R', expires_in: 10 } });
		const pairing = await new TraktClient(send, store()).pair();
		expect(pairing).toMatchObject({ code: 'ABCD', interval: 5000 });
		expect(await pairing.check()).toBeNull();
		expect(await pairing.check()).toMatchObject({ access: 'A', refresh: 'R' });
	});
	it('never opens a page of somebody else', async () => {
		const { send } = site(() => ({ json: { device_code: 'D', user_code: 'ABCD', verification_url: 'https://trakt.tv.example.com/activate' } }));
		await expect(new TraktClient(send, store()).pair()).rejects.toMatchObject({ code: 'unavailable' });
	});
	it('reads comments and hides the ones that spoil', () => {
		const comments = readComments([{ id: 1, comment: 'He is [spoiler]dead[/spoiler]', spoiler: false, review: false, likes: 3, user: { username: 'ann', name: '' }, user_stats: { rating: 8 }, created_at: '2024-01-02T00:00:00.000Z' }, { id: 2, comment: '' }]);
		expect(comments).toEqual([{ user: 'ann', text: 'He is dead', isSpoiler: true, isReview: false, likes: 3, rating: 8, date: '2024-01-02', link: 'https://trakt.tv/comments/1' }]);
	});
});

describe('Simkl', () => {
	it('uses the numbers of TMDB and says who is asking', async () => {
		const { send, asked } = site(({ url }) => url.includes('activities') ? { json: { all: 'S1' } } : url.includes('/anime') ? { json: { anime: [{ status: 'watching', watched_episodes_count: 1, show: { title: 'Attack on Titan', year: 2017, ids: { tmdb: '1429' } }, seasons: [{ number: 1, episodes: [{ number: 1, watched_at: '2024-02-01T10:00:00Z', tmdb: { season: 2, episode: 1 } }] }] }] } } : { json: null });
		const reading = await new SimklClient(send, store(), '1.0').library();
		expect(knownOf(reading!.titles[0]!)).toMatchObject({ episodes: ['2x1'], status: 'In Progress' });
		expect(asked.map(({ url }) => /all-items\/(\w+)/.exec(url)?.[1])).toEqual([undefined, 'shows', 'movies', 'anime']);
		expect(asked.every(({ url }) => url.includes('client_id=app') && url.includes('app-name=seen-and-noted'))).toBe(true);
	});
	it('then only asks for what changed', async () => {
		const { send, asked } = site(({ url }) => url.includes('activities') ? { json: { all: '2026-05-08T14:23:11Z' } } : { json: {} });
		expect(await new SimklClient(send, store(), '1.0').library({ since: '2026-05-01T00:00:00Z' })).toMatchObject({ isPart: true, newest: '2026-05-08T14:23:11Z' });
		expect(asked[1]?.url).toContain('all-items?date_from=2026-05-01T00%3A00%3A00Z');
		expect(asked).toHaveLength(2);
	});
	it('never marks a whole show by accident', () => {
		expect(simklHistory([show(3, []), film(1, { days: [], status: 'Watchlist' })])).toEqual({ movies: [], shows: [] });
		expect(simklHistory([show(3, [1])])).toMatchObject({ shows: [{ use_tmdb_seasons: true, seasons: [{ number: 1, episodes: [{ number: 1 }] }] }] });
	});
	it('puts statuses after the episodes', async () => {
		const { send, asked } = site(() => ({ status: 201, json: {} }));
		await new SimklClient(send, store(), '1.0').send([{ ...show(3, [1]), status: 'Paused', rating: 7 }]);
		expect(asked.map(({ url }) => /sync\/([\w-]+)/.exec(url)?.[1])).toEqual(['history', 'add-to-list', 'ratings']);
		expect(bodyOf(asked[1])).toMatchObject({ shows: [{ to: 'hold' }] });
	});
	it('stops waiting for a code that is too old', async () => {
		const { send } = site(({ url }) => url.includes('/device') ? { json: { device_code: 'D', user_code: 'X-Y', verification_uri: 'https://simkl.com/pin', expires_in: 0 } } : { status: 400, json: { error: 'authorization_pending' } });
		const pairing = await new SimklClient(send, store(), '1.0').pair();
		await new Promise(resolve => setTimeout(resolve, 5));
		await expect(pairing.check()).rejects.toMatchObject({ code: 'code-expired' });
	});
});

describe('MyAnimeList', () => {
	// Two titles there for one show of two seasons here
	const ids = (season: number) => ({ tv: 1429, movie: null, imdb: '', season, offset: 0 });
	const list = new Map([[16498, ids(1)], [25777, ids(2)]]);
	const client = (send: ReturnType<typeof site>['send']) => new MalClient(send, store(), { list: () => Promise.resolve(list), seasons: () => Promise.resolve([{ season: 1, episodes: 25 }, { season: 2, episodes: 12 }]), seasonRating: (_, season) => season === 2 ? 9 : null });
	const entry = (id: number, seen: number, status: string, score = 0) => ({ node: { id, title: `T${id}`, num_episodes: id === 16498 ? 25 : 12, media_type: 'tv' }, list_status: { status, score, num_episodes_watched: seen } });
	const title = (one: number, two: number, status = 'In Progress'): Outgoing => {
		const episodes = [...Array.from({ length: one }, (_, i) => ({ season: 1, number: i + 1, date: null })), ...Array.from({ length: two }, (_, i) => ({ season: 2, number: i + 1, date: null }))];
		return { title: { type: 'Series', tmdbId: 1429, imdbId: '', title: 'Titan', isSeen: true, days: [], episodes, rating: null, status }, days: [], isUndated: false, episodes, rating: null, status: '' };
	};
	const changes = async (item: Outgoing, rows: unknown[]) => {
		const { send, asked } = site(({ url }) => url.includes('/users/@me') ? { json: { data: rows } } : { json: { num_episodes: url.includes('16498') ? 25 : 12 } });
		await client(send).send([item]);
		return asked.filter(({ method }) => method === 'PATCH').map(({ url, body }) => `${/anime\/(\d+)/.exec(url)?.[1]} ${body}`);
	};
	it('counts the episodes of each season', async () => {
		expect(await changes(title(25, 3), [])).toEqual(['16498 status=completed&num_watched_episodes=25', '25777 status=watching&num_watched_episodes=3&score=9']);
	});
	it('never goes back', async () => {
		expect(await changes(title(10, 0), [entry(16498, 20, 'watching')])).toEqual([]);
		expect(await changes(title(25, 2), [entry(16498, 25, 'completed', 8), entry(25777, 1, 'watching', 7)])).toEqual(['25777 num_watched_episodes=2']);
	});
	it('stops at a hole', async () => {
		const item = title(5, 0);
		item.title.episodes = item.title.episodes.filter(({ number }) => number !== 3);
		expect(await changes(item, [])).toEqual(['16498 status=watching&num_watched_episodes=2']);
	});
	it('puts one season in the list to watch', async () => {
		const item = title(0, 0, 'Watchlist');
		item.title.isSeen = false;
		expect(await changes({ ...item, status: 'Watchlist' }, [])).toEqual(['16498 status=plan_to_watch']);
	});
	it('only believes the link it is waiting for', async () => {
		const { send } = site(() => ({ json: { access_token: 'A', refresh_token: 'R', expires_in: 10 } }));
		const mal = client(send);
		expect(mal.receive({ code: 'C', state: '' })).toBe(false);
		const pairing = await mal.pair();
		const state = new URL(pairing.link).searchParams.get('state') ?? '';
		expect(mal.receive({ code: 'C', state: 'other' })).toBe(false);
		expect(await pairing.check()).toBeNull();
		expect(mal.receive({ code: 'C', state })).toBe(true);
		expect(await pairing.check()).toMatchObject({ access: 'A' });
	});
	it('reads its list', () => {
		expect(readMalList([entry(1, 0, 'completed', 8), { node: { id: 2, title: 'Song', media_type: 'music' } }])).toMatchObject([{ seen: 12, status: 'completed', rating: 4 }]);
	});
});

it('sends nothing twice when the account gives back what it got', () => {
	const item = show(3, [1, 2]);
	expect(whatToSend(item.title, { isSeen: true, days: [], episodes: ['1x1', '1x2'], rating: null, status: '' }, { countsAgain: true, statuses: { Movie: [], Series: [] } })).toBeNull();
	expect(chunks([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
});
