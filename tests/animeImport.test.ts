import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { AnimeListClient } from '../src/modules/screen/providers/animeList';
import { placeParts, readAnimeList, readMal, type EpisodePart } from '../src/modules/screen/domain/anime';
import { readImport } from '../src/modules/screen/domain/imports';
import { newTitle, type ImportedTitle } from '../src/modules/screen/domain/importedTitle';
import { findOnTmdb, matchTitles } from '../src/modules/screen/services/importer';
import type { ScreenModule } from '../src/modules/screen/module';
import { gunzip } from '../src/modules/screen/services/zip';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const anime = (values: Record<string, string | number>) => `<anime>${Object.entries({ series_type: 'TV', my_status: 'Completed', my_start_date: '0000-00-00', my_finish_date: '0000-00-00', my_score: 0, ...values })
	.map(([name, value]) => `<${name}>${['series_title', 'my_comments'].includes(name) ? `<![CDATA[${value}]]>` : value}</${name}>`).join('')}</anime>`;
const file = (...items: Record<string, string | number>[]) => `<?xml version="1.0" encoding="UTF-8" ?>\n<!-- comment -->\n<myanimelist><myinfo><user_name>someone</user_name></myinfo>${items.map(anime).join('')}</myanimelist>`;

const line = (mal_id: number, tmdb: object, more: object = {}) => ({ type: 'TV', mal_id, themoviedb_id: tmdb, ...more });
const season = (tmdb: number, offset?: number) => ({ season: { tmdb }, ...(offset ? { episode_offset: { tmdb: offset } } : {}) });
const LIST = readAnimeList([
	line(1, { tv: 100 }, season(1)), line(2, { tv: 100 }, season(2)), line(3, { tv: 100 }, season(2, 12)), line(4, { tv: 100 }, season(0, 4)),
	line(5, { movie: [500] }, { type: 'MOVIE' }), line(6, { tv: 100 }, { type: 'MOVIE', imdb_id: ['tt6'], ...season(0) }),
	line(7, { tv: 700 }), line(8, { movie: [1, 2] }, { type: 'MOVIE' }), { mal_id: 9, type: 'TV' }, { themoviedb_id: { tv: 1 } }, null,
]);
const entry = (id: number, more: Record<string, string | number> = {}) => ({ series_animedb_id: id, series_title: `Title ${id}`, series_episodes: 12, my_watched_episodes: 12, ...more });
const read = (...items: Record<string, string | number>[]) => readMal(file(...items), LIST).titles;

describe('MyAnimeList', () => {
	it('keeps from the list what says where a title is', () => {
		expect(Array.from(LIST.keys())).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(LIST.get(3)).toEqual({ tv: 100, movie: null, imdb: '', season: 2, offset: 12 });
		expect(readAnimeList('oops').size).toBe(0);
	});

	it('gathers the seasons into one show', () => {
		const [show, ...others] = read(entry(3, { my_score: 6 }), entry(1, { my_score: 10, my_start_date: '2020-01-02', my_finish_date: '2020-02-03' }), entry(2, { my_score: 8, my_status: 'On-Hold', my_watched_episodes: 5 }));
		expect(others).toEqual([]);
		expect(show).toMatchObject({ type: 'Series', tmdbId: 100, title: 'Title 1', status: 'In Progress', rating: 4 });
		expect(show?.episodeNotes).toEqual([{ season: 1, number: null, rating: 5, comment: '' }, { season: 2, number: null, rating: 3.5, comment: '' }]);
		expect(show?.parts.map(({ season, offset, seen, start, end }) => [season, offset, seen, start, end])).toEqual([[1, 0, 12, '2020-01-02', '2020-02-03'], [2, 0, 5, null, null], [2, 12, 12, null, null]]);
	});

	it.each([['Dropped', 'Incomplete'], ['On-Hold', 'Paused'], ['Watching', 'In Progress'], ['4', 'Incomplete'], ['Plan to Watch', 'In Progress']])('takes the status of the last season started: %s', (my_status, status) => {
		expect(read(entry(1), entry(2, { my_status, my_watched_episodes: 0 }))[0]?.status).toBe(status);
	});
	it('stays on the watchlist until something is seen', () => {
		expect(read(entry(1, { my_status: 'Plan to Watch', my_watched_episodes: 0 }))[0]).toMatchObject({ status: 'Watchlist', parts: [] });
	});

	it('gives the rating of an only season to the show', () => {
		expect(read(entry(1, { my_score: 7 }))[0]).toMatchObject({ rating: 3.5, episodeNotes: [] });
		expect(read(entry(2, { my_score: 7 }))[0]).toMatchObject({ rating: 3.5, episodeNotes: [{ season: 2, rating: 3.5 }] });
	});
	it('can leave the show without the average', () => {
		const text = file(entry(1, { my_score: 7 }), entry(2, { my_score: 9 }));
		expect(readMal(text, LIST)).toMatchObject({ averaged: 1, titles: [{ rating: 4 }] });
		expect(readMal(text, LIST, false)).toMatchObject({ averaged: 1, titles: [{ rating: null, episodeNotes: [{ rating: 3.5 }, { rating: 4.5 }] }] });
	});
	it('a special has its own rating and does not speak for the show', () => {
		const special = entry(4, { series_type: 'Special', series_episodes: 1, my_watched_episodes: 1, my_score: 4, my_status: 'Dropped' });
		expect(read(entry(1, { my_score: 10 }), special)[0]).toMatchObject({ rating: 5, status: 'In Progress', episodeNotes: [{ season: 0, number: 5, rating: 2 }] });
		expect(read(special)[0]).toMatchObject({ rating: null });
	});

	it('reads films, even the ones TMDB also has among the specials of a show', () => {
		const film = { series_type: 'Movie', series_episodes: 1, my_watched_episodes: 1, my_finish_date: '2021-05-06', my_score: 9, my_comments: 'Two <b> & more' };
		expect(read(entry(5, film), entry(6, film), entry(8, film), entry(5, { ...film, my_status: 'Plan to Watch', my_score: 0 }))).toMatchObject([
			{ type: 'Movie', tmdbId: 500, imdbId: '', status: 'Watched', rating: 4.5, viewings: [{ date: '2021-05-06', comment: 'Two <b> & more' }] },
			{ type: 'Movie', tmdbId: null, imdbId: 'tt6' }, { type: 'Movie', tmdbId: null, imdbId: '', title: 'Title 8' }, { status: 'Watchlist', isWatched: false, viewings: [] },
		]);
	});
	it('leaves out music videos, and manga', () => {
		expect(read(entry(1, { series_type: 'Music' }))).toEqual([]);
		expect(readMal('<myanimelist><manga><series_title>A</series_title></manga></myanimelist>', LIST).titles).toEqual([]);
	});
	it('a finished title without its episodes has them all, and a partial date is no date', () => {
		expect(read(entry(1, { my_watched_episodes: 0, my_finish_date: '2015-00-00' }))[0]?.parts).toMatchObject([{ seen: 12, end: null }]);
	});
	it('is recognised among other files', () => {
		const { titles, averaged, ignored } = readImport([{ name: 'animelist.xml', text: file(entry(1, { my_score: 8 }), entry(2, { my_score: 8 }), entry(77)) }], { animeList: LIST });
		expect([titles.length, averaged, ignored]).toEqual([2, 1, []]);
	});
});

describe('the episodes on TMDB', () => {
	const part = (values: Partial<EpisodePart>): EpisodePart => ({ title: 'A', season: 1, offset: 0, seen: 2, total: 2, isGuess: false, start: null, end: null, ...values });
	const counts = [{ season: 0, episodes: 3 }, { season: 1, episodes: 3 }, { season: 2, episodes: 5 }];
	const place = (values: Partial<EpisodePart>, seasons = counts) => {
		const { episodes, lost } = placeParts([part(values)], seasons);
		return [episodes.map(({ season, number }) => `${season}x${number}`).join(' '), lost.map(({ name }) => name).join(' ')];
	};
	it('knows the season, or counts from the first episode', () => {
		expect(place({ season: 2, offset: 3 })).toEqual(['2x4 2x5', '']);
		expect(place({ season: null, seen: 5 })).toEqual(['1x1 1x2 1x3 2x1 2x2', '']);
	});
	it('says which episodes TMDB does not have', () => {
		expect(place({ season: 2, offset: 4 })).toEqual(['2x5', 'A · 2']);
		expect(place({ season: 3 })).toEqual(['', 'A · 1 A · 2']);
	});
	it('finds a season in the only one of TMDB, when the ones before are known', () => {
		const one = [{ season: 1, episodes: 9 }];
		const all = (...parts: Partial<EpisodePart>[]) => placeParts(parts.map(part), one).episodes.map(({ number }) => number);
		expect(all({ seen: 0, total: 4 }, { season: 2, total: 5 })).toEqual([5, 6]);
		expect(all({ season: 2 })).toEqual([]);
		expect(all({ seen: 0, total: 0 }, { season: 2 })).toEqual([]);
	});
	it('guesses a season by its length, and only when it is sure', () => {
		expect(place({ season: null, isGuess: true, total: 5 })).toEqual(['2x1 2x2', '']);
		expect(place({ season: null, isGuess: true, total: 4 })).toEqual(['', 'A · 1 A · 2']);
		expect(place({ season: null, isGuess: true, total: 0 }, [{ season: 1, episodes: 8 }])).toEqual(['1x1 1x2', '']);
	});
	it('dates the first and the last one', () => {
		expect(placeParts([part({ seen: 3, start: '2020-01-01', end: '2020-02-02' })], counts).episodes.map(({ dates }) => dates)).toEqual([['2020-01-01'], undefined, ['2020-02-02']]);
		expect(placeParts([part({ seen: 1, start: '2020-01-01', end: '2020-02-02' })], counts).episodes[0]?.dates).toEqual(['2020-02-02']);
	});

	it('are placed when the titles are matched', async () => {
		const plugin = {
			shows: () => true, language: () => 'en-US', library: { all: () => [] },
			tmdb: { details: async () => ({ seasons: [{ season_number: 1, episode_count: 12 }, { season_number: 2, episode_count: 12 }] }), candidates: async () => [] },
		} as unknown as ScreenModule;
		const { matches, notFound } = await matchTitles(plugin, read(entry(1), entry(3, { my_watched_episodes: 1, my_status: 'Watching' }), entry(77)), { update: () => {}, isCancelled: () => false });
		const match = matches.get('tv-100');
		expect([match?.title.episodes.length, match?.title.parts, match?.lost]).toEqual([12, [], [{ season: 2, name: 'Title 3 · 1' }]]);
		expect(notFound.map(({ title }) => title)).toEqual(['Title 77']);
	});
});

describe('without a number of TMDB', () => {
	const find = (title: Partial<ImportedTitle>, candidates: object[], byImdb: object | null = null) => findOnTmdb({
		tmdb: { findByImdb: async () => byImdb, candidates: async () => candidates },
	} as unknown as ScreenModule, newTitle({ isAnime: true, type: 'Movie', title: 'Kimi no Na wa.', ...title }));
	const candidate = (id: number, more: object = {}) => ({ id, title: 'Your Name.', originalTitle: '君の名は。', year: '2016', votes: 9, isAnimated: true, ...more });
	it('never takes a show for a film', async () => {
		expect(await find({ imdbId: 'tt1' }, [], { type: 'Movie', id: 3 })).toEqual({ type: 'Movie', id: 3 });
		expect(await find({ imdbId: 'tt1' }, [], { type: 'Series', id: 3 })).toBeNull();
		expect(await find({ imdbId: 'tt1' }, [candidate(4)], { type: 'Series', id: 3 })).toEqual({ type: 'Movie', id: 4 });
	});
	it('trusts a single animated answer and leaves the rest to the user', async () => {
		expect(await find({}, [candidate(4, { isAnimated: false })])).toBeNull();
		expect(await find({}, [candidate(4), candidate(5)])).toBeNull();
		expect(await find({}, [candidate(4), candidate(5, { title: 'Kimi no Na Wa' })])).toEqual({ type: 'Movie', id: 5 });
	});
});

describe('the files', () => {
	it('opens the .gz of the site', async () => {
		expect(await gunzip(new Blob([gzipSync(file(entry(1)))]))).toContain('Title 1');
		await expect(gunzip(new Blob(['not a gz']))).rejects.toThrow();
	});
	it('downloads the list once, and says when it cannot', async () => {
		const get = vi.fn(async () => ({ status: 200, headers: {}, json: [line(1, { tv: 100 })] as unknown }));
		const client = new AnimeListClient(get);
		await client.load();
		expect((await client.load()).size).toBe(1);
		expect(get).toHaveBeenCalledTimes(1);
		await expect(new AnimeListClient(async () => { throw new Error('offline'); }).load()).rejects.toThrow('could not be downloaded');
		await expect(new AnimeListClient(async () => ({ status: 200, headers: {}, json: {} })).load()).rejects.toThrow('could not be downloaded');
	});
});
