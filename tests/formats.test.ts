import { describe, expect, it, vi } from 'vitest';
import { parseCsv } from '../src/modules/screen/domain/csv';
import { fullExport } from '../src/modules/screen/domain/export';
import { readImport, withMarkedDate } from '../src/modules/screen/domain/imports';
import { countOnly, leftOut, sensCritiqueFile, simklFile, traktFile, withEstimatedDay, withSiteStatus, yamtrackFile, type TitleToSend } from '../src/modules/screen/domain/siteExports';
import { dateReader, toImdbId } from '../src/modules/screen/domain/table';
import { parseSeen } from '../src/modules/screen/domain/episodes';
import { parseEpisodeDates } from '../src/modules/screen/domain/episodeDates';
import { parseEpisodeNotes } from '../src/modules/screen/domain/episodeNotes';
import { hash, onlyNew } from '../src/modules/screen/domain/exportDiff';
import type { Media } from '../src/modules/screen/domain/media';
import { plainUtc, utc } from './support/clock';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const one = (name: string, text: string, options = {}) => readImport([{ name, text }], options);

describe('helpers', () => {
	it('reads the dates of a whole column', () => {
		expect(['03/04/2024', '25/04/2024'].map(dateReader(['03/04/2024', '25/04/2024']))).toEqual(['2024-04-03', '2024-04-25']);
		expect(dateReader(['3/4/24', '4/25/24'])('3/4/24')).toBe('2024-03-04');
		expect(dateReader([])('03.04.24')).toBe('2024-03-04');
		expect(dateReader(['03.04.24'])('03.04.24')).toBe('2024-04-03');
		const read = dateReader([]);
		expect([read('2009/1/5'), read('Jun 21 2014, 22:06'), read('2025-12-28 00:36:27.521'), read('0000/00/00'), read('soon')]).toEqual(['2009-01-05', '2014-06-21', '2025-12-28', null, null]);
	});
	it('reads the ids of IMDb', () => {
		expect(['114709', '0114709', 'https://www.imdb.com/title/tt0114709/', '-1', ''].map(toImdbId)).toEqual(['tt0114709', 'tt0114709', 'tt0114709', '', '']);
	});
	it('reads semicolons and tabs', () => {
		expect(parseCsv('Title;Year\n"A; b";1999')).toEqual([{ Title: 'A; b', Year: '1999' }]);
		expect(parseCsv('Title\tYear\nA, b\t1999')).toEqual([{ Title: 'A, b', Year: '1999' }]);
	});
});

describe('Files made for Letterboxd', () => {
	it('reads the columns of its import', () => {
		const { titles, guessedScale } = one('films.csv', 'Title,Year,Rating10,WatchedDate,Review\nHeat,1995,9,2024-01-02,"Long, good"\nHeat,1995,8,2020-01-02,\nRan,1985,,,\n');
		expect(titles[0]).toMatchObject({ type: 'Movie', title: 'Heat', rating: 4.5, isWatched: true, viewings: [{ date: '2020-01-02', rating: 4 }, { date: '2024-01-02', rating: 4.5, comment: 'Long, good' }] });
		expect(titles[1]).toMatchObject({ title: 'Ran', isUnsure: true });
		expect(guessedScale).toBeNull();
	});
	it('reads files with only ids', () => {
		expect(one('watched_movies.csv', 'tmdbID,WatchedDate\n862,2024-01-02').titles[0]).toMatchObject({ type: 'Movie', tmdbId: 862, title: '', viewings: [{ date: '2024-01-02' }] });
		expect(one('x.csv', 'tmdbID,imdbID,WatchedDate\n,tt0114709,').titles[0]).toMatchObject({ imdbId: 'tt0114709' });
	});
	it('knows a list of films to watch by the name of its file', () => {
		expect(one('me_want.csv', 'imdbID,Title,Year,Rating10,WatchedDate,Review\ntt0114709,Toy Story,1995,,2024-01-01,').titles[0]).toMatchObject({ isWatched: false, isUnsure: false, viewings: [] });
		expect(one('letterboxd-watchlist-1.csv', 'Title,Year\nRan,1985').titles[0]).toMatchObject({ isWatched: false, isUnsure: false });
		expect(one('me_watched.csv', 'Title,Year\nRan,1985').titles[0]).toMatchObject({ isWatched: true, isUnsure: false });
		expect(one('films.csv', 'Title,Year\nWanted,2008').titles[0]).toMatchObject({ isWatched: true, isUnsure: true });
	});
});

describe('Sites', () => {
	it('Criticker', () => {
		const text = 'Score, Film Name, Year, Date Rated, Mini Review, URL, IMDB ID\n100,"12 Angry Men",1957,"Jun 21 2014, 22:06","Yes",https://x/,tt0050083\n40,Bad,2000,"Jun 22 2014, 22:06","",https://x/,\n';
		const { titles, guessedScale } = one('ratings.csv', text);
		expect(titles[0]).toMatchObject({ title: '12 Angry Men', year: 1957, rating: 5, imdbId: 'tt0050083', markedOn: '2014-06-21', viewings: [], comment: 'Yes' });
		expect(withMarkedDate(titles[0]!)).toMatchObject({ comment: '', viewings: [{ date: '2014-06-21', comment: 'Yes' }] });
		expect(guessedScale).toBe(100);
		expect(one('ratings.csv', text, { scale: 200 }).titles[0]?.rating).toBe(2.5);
		const xml = '<recentratings>\n <film>\n <filmname>Fight Club (1999)</filmname><imdbid>tt0137523</imdbid><rating>100</rating><quote/><reviewdate>Apr 23 2017, 08:18</reviewdate></film></recentratings>';
		expect(one('my.xml', xml).titles[0]).toMatchObject({ title: 'Fight Club', year: 1999, rating: 5, markedOn: '2017-04-23' });
	});
	it('MovieLens, with the days of its log', () => {
		const { titles, ignored } = readImport([
			{ name: 'movielens-ratings.csv', text: 'movie_id,imdb_id,tmdb_id,rating,average_rating,title\n1,0114709,862,4.0,3.88912,Toy Story (1995)' },
			{ name: 'movielens-logs.csv', text: 'datetime,login_id,action_type,log_json\n2020-05-06 10:00:00.000,1,rating,"{""action"":""ADD"",""movieId"":1}"' },
			{ name: 'movielens-wishlist.csv', text: 'movie_id,imdb_id,tmdb_id,average_rating,title\n2,0113497,8844,3.2,Jumanji (1995)' },
		]);
		expect(titles).toMatchObject([{ type: 'Movie', title: 'Toy Story', year: 1995, tmdbId: 862, imdbId: 'tt0114709', rating: 4, markedOn: '2020-05-06' }, { title: 'Jumanji', isWatched: false }]);
		expect(ignored).toEqual([]);
	});
	it('Rate Your Music', () => {
		expect(one('export_film_catalog.txt', 'Film_ID, Title, Release_Date, Rating, Ownership, Catalog_Date\n1,"Fast &amp; Loose",1995/12/15,5,n,2020/01/02\n2,Owned,2001/01/01,0,o,').titles)
			.toMatchObject([{ title: 'Fast & Loose', year: 1995, rating: 2.5, markedOn: '2020-01-02' }, { title: 'Owned', rating: null, isUnsure: true }]);
	});
	it('Filmtipset, with its broken lines', () => {
		expect(one('ft.csv', 'VoteDate;MovieTitle;IMDB;Score\n2004-01-16,Mina jag &amp; Irene;183505;3\n2012-02-05,Between, You;-1;2\n2020-09-22;"Staten";9686708;4').titles)
			.toMatchObject([{ title: 'Mina jag & Irene', imdbId: 'tt0183505', rating: 3, markedOn: '2004-01-16' }, { title: 'Between, You', imdbId: '', rating: 2 }, { title: 'Staten', imdbId: 'tt9686708', rating: 4 }]);
	});
	it('SensCritique', () => {
		expect(one('sc.csv', 'universe,title,release_date,rating,is_wishlisted,is_recommended,is_done\nmovie,Heat,1995,4,false,false,true\ntvshow,Lost,2004,,true,false,false\nbook,Dune,1965,9,false,false,true').titles)
			.toMatchObject([{ type: 'Movie', title: 'Heat', rating: 2, isWatched: true }, { type: 'Series', title: 'Lost', isWatched: false }]);
	});
	it('Douban', () => {
		const { titles } = one('douban.csv', '\uFEFF"状态","豆瓣条目ID","片名","原名/别名","影片信息","我的评分(10分)","星级","标记日期","短评"\n"看过","1","花样年华","In the Mood for Love / Fa yeung","2000-09-29(法国) / 梁朝伟","10","5","2025-06-12","好"\n"想看","2","乱","","1985-05-31","","",""\n');
		expect(titles).toMatchObject([{ title: 'In the Mood for Love', year: 2000, rating: 5, isWatched: true, markedOn: '2025-06-12' }, { title: '乱', year: 1985, status: 'Watchlist' }]);
		expect(one('d.json', JSON.stringify({ exportedAt: 'x', records: [{ statusName: '读过', title: 'Livre', rating: 8 }, { statusName: '看过', title: '乱', originalTitle: 'Ran', info: '1985', rating: 8, markedAt: '2025-06-12' }] })).titles).toMatchObject([{ title: 'Ran', year: 1985, rating: 4 }]);
	});
	it('Cinemaniac, MUBI, RatS and Sofa Time', () => {
		expect(one('c.bak', JSON.stringify({ movies: [{ id_movie: 11, title: 'Star Wars', year: 1977, seen: 1, date: Date.parse(utc('2020-01-01T12:00')), note: '' }, { id_movie: 12, title: 'Nemo', year: 2003, seen: 0, date: 1 }], ratings: [{ id: 11, r: 9 }] })).titles)
			.toMatchObject([{ tmdbId: 11, rating: 4.5, isWatched: true, markedOn: '2020-01-01' }, { tmdbId: 12, isWatched: false }]);
		expect(one('mubi.json', JSON.stringify([{ film: { title: 'Ran', year: 1985 }, overall: 4, updated_at: utc('2020-01-02T12:00'), body: 'Rouge' }])).titles).toMatchObject([{ title: 'Ran', rating: 4, comment: 'Rouge' }]);
		expect(one('r.json', JSON.stringify([{ title: 'Ran', year: 0, site_data: { LISTAL: { id: 'x', url: '', my_rating: 7 }, IMDB: { id: 'tt0089881', url: '' } } }])).titles).toMatchObject([{ title: 'Ran', year: null, rating: 3.5, imdbId: 'tt0089881' }]);
		expect(one('watchedShow_(1).json', JSON.stringify([{ tmdb: 201, title: 'Show', release_date: '1999-01-01T00:00:00Z', seasons: [{ number: 1, episodes: [{ number: 1, rating: 8 }, { number: 2 }] }] }])).titles)
			.toMatchObject([{ type: 'Series', tmdbId: 201, year: 1999, episodes: [{ season: 1, number: 1 }, { season: 1, number: 2 }], episodeNotes: [{ number: 1, rating: 4 }] }]);
	});
	it('the newer export of TV Time', () => {
		const { titles } = readImport([
			{ name: 'zip/tvtime-series-episodes-2026.csv', text: 'series_tvdb_id,title,season,episode,tvdb_id,is_watched,watched_at\n346328,Elite,1,1,6671792,true,2019-10-04 03:43:42\n346328,Elite,1,2,6671793,false,' },
			{ name: 'zip/tvtime-movies-2026.csv', text: `uuid,tvdb_id,imdb_id,title,year,watched_at,is_watched\nu,1435,tt1396484,It,2017,${utc('2019-09-10T08:01')},true\n${[1, 2, 3, 4, 5, 6].map(i => `u,${i},-1,F${i},2000,${utc('2020-01-01T12:00')},true`).join('\n')}` },
			{ name: 'zip/tvtime-series-2026.csv', text: 'uuid,tvdb_id,imdb_id,title,status,created_at\nu,346328,,Elite,stopped,x\nu,5,,Later,not_started_yet,x' },
		]);
		const find = (name: string) => titles.filter(({ title }) => title === name);
		expect(find('Elite')).toMatchObject([{ type: 'Series', tvdbId: 346328, status: 'Incomplete', episodes: [{ season: 1, number: 1 }] }]);
		expect(find('It')[0]).toMatchObject({ imdbId: 'tt1396484', viewings: [{ date: '2019-09-10' }] });
		expect(find('F1')[0]).toMatchObject({ viewings: [], markedOn: '2020-01-01', isWatched: true });
		expect(find('Later')[0]).toMatchObject({ status: 'Watchlist' });
	});
	it('shows of Must', () => {
		expect(one('me_shows.csv', 'List,ShowMustID,ShowTitle,ShowReleaseDate,Status,Rating10,EpisodesWatched,EpisodeCount\nshows,1,Lost,2004-09-22,x,8,10,121\nshows,2,Dark,2017-12-01,x,,26,26\nwant,3,Fargo,2014-04-15,x,,0,51').titles)
			.toMatchObject([{ type: 'Series', title: 'Lost', year: 2004, rating: 4, status: 'In Progress', seenUpTo: { count: 10 } }, { status: 'Complete' }, { status: 'Watchlist' }]);
	});
	it('leaves the side files of a zip alone', () => {
		const { titles, ignored } = readImport([{ name: 'zip/watched.csv', text: 'Date,Name,Year,Letterboxd URI\n2024-01-01,Heat,1995,x' }, { name: 'zip/other.csv', text: 'Title,Year\nNo,1999' }]);
		expect(titles).toHaveLength(1);
		expect(ignored).toEqual(['zip/other.csv']);
	});
});

describe('Netflix and Prime Video', () => {
	it('tells films from episodes', () => {
		const { titles } = one('NetflixViewingHistory.csv', 'Title,Date\n"Dark: Season 1: Secrets","12/25/23"\n"Dark: Saison 1: Épisode 3","12/24/23"\n"Stranger Things: Stranger Things 4: Chapter One: The Hellfire Club","1/2/23"\n"The Queen\'s Gambit: Limited Series: Openings","1/2/23"\n"John Wick: Chapter 2","1/3/23"\n');
		expect(titles).toMatchObject([
			{ type: 'Series', title: 'Dark', status: 'In Progress', episodes: [{ season: 1, number: 3 }], episodeNames: [{ season: 1, name: 'Secrets' }] },
			{ title: 'Stranger Things', episodeNames: [{ season: 4, name: 'Chapter One: The Hellfire Club' }] },
			{ title: "The Queen's Gambit", episodeNames: [{ season: 1, name: 'Openings' }] },
			{ type: null, title: 'John Wick: Chapter 2', viewings: [{ date: '2023-01-03' }] },
		]);
	});
	it('keeps one profile and leaves trailers', () => {
		const text = `Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type,Device Type\nMe,${plainUtc('2024-01-01T12:00')},01:50:00,,Heat,,TV\nMe,${plainUtc('2024-01-01T12:00')},00:00:30,,Short look,,TV\nMe,${plainUtc('2024-01-01T12:00')},00:05:00,,Ran trailer,TRAILER,TV\nYou,${plainUtc('2024-01-01T12:00')},01:50:00,,Alien,,TV`;
		expect(one('ViewingActivity.csv', text)).toMatchObject({ profiles: ['Me', 'You'], titles: [{ title: 'Heat' }, { title: 'Alien' }] });
		expect(one('ViewingActivity.csv', text, { profile: 'Me' }).titles).toMatchObject([{ title: 'Heat', viewings: [{ date: '2024-01-01' }] }]);
	});
	it('Prime Video', () => {
		expect(one('p.csv', '"Date Watched","Type","Title","Episode Title"\n"2025-09-28 02:00:24.173","Series","Dark Wolf - Season 1","Episode 1: ""INHERENT"""\n"2025-09-29 02:00:24.173","Movie","Heat",""').titles)
			.toMatchObject([{ type: 'Series', title: 'Dark Wolf', episodes: [{ season: 1, number: 1 }] }, { type: 'Movie', title: 'Heat', viewings: [{ date: '2025-09-29' }] }]);
	});
});

const media = (values: Partial<Media>): Media => ({ path: 'a.md', type: 'Movie', tmdbId: 1, isFavorite: false, isRewatch: false, revenue: null, imdbId: '', foundOn: '', title: 'T', originalTitle: '', latinTitle: '', aliases: [], rating: null, status: 'Watched', poster: '', banner: '', bannerPosition: null, genres: [], cast: [], directors: [], writers: [], companies: [], networks: [], sagaNumber: null, providers: [], collection: '', countries: [], language: '', overview: '', trailer: '', runtime: null, average: null, age: null, releaseDate: null, year: 2000, watched: [], isDateEstimated: false, episodesSeen: 0, episodesBefore: 0, episodesTotal: null, episodeDays: [], started: null, stoppedAt: null, planned: null, plannedAt: '', quotes: [], warnings: [], moods: null, reported: [], company: [], statusText: values.status ?? 'Watched', ...values });
const library: TitleToSend[] = [
	{ media: media({ tmdbId: 949, title: 'Heat', year: 1995, rating: 4.5 }), viewings: [{ date: '2020-01-01', rating: null, comment: '' }, { date: '2024-01-01', rating: null, comment: 'Long, good' }], seen: new Map() },
	{ media: media({ tmdbId: 11, title: 'Undated', rating: 3 }), viewings: [], seen: new Map() },
	{ media: media({ tmdbId: 12, title: 'Later', status: 'Watchlist' }), viewings: [], seen: new Map() },
	{ media: media({ tmdbId: 1396, type: 'Series', title: 'Show', status: 'In Progress', rating: 5, episodesSeen: 3 }), viewings: [], seen: parseSeen(['S1E1-2', 'S2E1']) },
	{ media: media({ tmdbId: 60, type: 'Series', title: 'Old', status: 'In Progress', episodesSeen: 7 }), viewings: [], seen: new Map() },
];

describe('Exports', () => {
	const shape = (text: string, name: string) => one(name, text).titles;
	it('Trakt', () => {
		const text = traktFile(library, '2026-12-27');
		expect(parseCsv(text)).toHaveLength(9 - 1);
		expect(parseCsv(text)[0]).toEqual({ media_type: 'movie', tmdb_id: '949', title: 'Heat', year: '1995', season: '', episode: '', watched_at: utc('2020-01-01T12:00'), watchlisted_at: '', rating: '', imdb_id: '' });
		// Read again, nothing is lost
		expect(shape(text, 'trakt.csv')).toMatchObject([
			{ type: 'Movie', tmdbId: 949, rating: 4.5, viewings: [{ date: '2020-01-01' }, { date: '2024-01-01' }] }, { tmdbId: 11, rating: 3, isWatched: true, viewings: [] }, { tmdbId: 12, isWatched: false },
			{ type: 'Series', tmdbId: 1396, rating: 5, episodes: [{ season: 1, number: 1 }, { season: 1, number: 2 }, { season: 2, number: 1 }] },
		]);
	});
	it('Simkl', () => {
		const text = simklFile(library);
		expect(parseCsv(text)[3]).toMatchObject({ Type: 'tv', Watchlist: 'watching', LastEpWatched: 's2e1', Rating: '10', TMDB: '1396' });
		expect(shape(text, 's.csv')).toMatchObject([{ tmdbId: 949, status: 'Complete', viewings: [{ date: '2024-01-01', comment: 'Long, good' }] }, {}, { status: 'Watchlist' }, { seenUpTo: { season: 2, number: 1 } }, { seenUpTo: null }]);
	});
	it('SensCritique', () => {
		expect(parseCsv(sensCritiqueFile(library))).toEqual([
			{ universe: 'movie', title: 'Heat', release_date: '1995', rating: '9', is_wishlisted: 'false', is_recommended: 'false', is_done: 'true' },
			{ universe: 'movie', title: 'Undated', release_date: '2000', rating: '6', is_wishlisted: 'false', is_recommended: 'false', is_done: 'true' },
			{ universe: 'movie', title: 'Later', release_date: '2000', rating: '', is_wishlisted: 'true', is_recommended: 'false', is_done: 'false' },
		]);
	});
	it('Yamtrack', () => {
		const text = yamtrackFile(library);
		expect(parseCsv(text)).toHaveLength(2 + 1 + 1 + 6 + 1);
		// Noon for the user, whatever the time zone: noon in London is already tomorrow in Auckland
		expect(text).toContain(`${plainUtc('2020-01-01T12:00')}+00:00`);
		expect(shape(text, 'y.csv')).toMatchObject([
			{ type: 'Movie', tmdbId: 949, rating: 4.5, viewings: [{ date: '2020-01-01' }, { date: '2024-01-01' }] }, { tmdbId: 11, rating: 3 }, { status: 'Watchlist' },
			{ type: 'Series', tmdbId: 1396, status: 'In Progress', isWatched: false, rating: 5, episodes: [{}, {}, {}] }, { tmdbId: 60 },
		]);
	});
	it('the days of the episodes, each time they were seen', () => {
		const show: TitleToSend = { ...library[3]!, episodeDates: parseEpisodeDates(['2026-05-01 · S1E1-2', '2026-07-03 · S1E1']) };
		const trakt = traktFile([show], '2026-12-27'), yamtrack = yamtrackFile([show]);
		expect(parseCsv(trakt).slice(1).map(row => [`${row['season']}x${row['episode']}`, row['watched_at']])).toEqual([['1x1', utc('2026-05-01T12:00')], ['1x1', utc('2026-07-03T12:00')], ['1x2', utc('2026-05-01T12:00')], ['2x1', 'unknown']]);
		expect(parseCsv(yamtrack).filter(row => row['media_type'] === 'episode').map(row => row['end_date'])).toEqual([`${plainUtc('2026-05-01T12:00')}+00:00`, `${plainUtc('2026-07-03T12:00')}+00:00`, `${plainUtc('2026-05-01T12:00')}+00:00`, '']);
		for (const [name, text] of [['trakt.csv', trakt], ['y.csv', yamtrack]] as const) {
			const days = shape(text, name)[0]!.episodes.flatMap(({ season, number, dates }) => (dates ?? []).map(date => `${season}x${number} ${date}`));
			expect(days.sort()).toEqual(['1x1 2026-05-01', '1x1 2026-07-03', '1x2 2026-05-01']);
		}
	});
	it('ratings of seasons, times without a day', () => {
		const show: TitleToSend = { ...library[3]!, episodeNotes: parseEpisodeNotes(['S1 · 4/5 · Slow', 'S1E2 · 4.5/5', 'S9E9 · 1/5']) };
		expect(parseCsv(yamtrackFile([show])).find(row => row['media_type'] === 'season')).toMatchObject({ season_number: '1', score: '8', notes: 'Slow' });
		const film: TitleToSend = { ...library[0]!, undated: 2 };
		expect(parseCsv(traktFile([film], '')).map(row => row['watched_at'])).toEqual([utc('2020-01-01T12:00'), utc('2024-01-01T12:00'), 'unknown', 'unknown']);
		expect(parseCsv(yamtrackFile([film])).map(row => row['end_date'] !== '')).toEqual([true, true, false, false]);
	});
	it('titles without a TMDB number: by another way or named', () => {
		const without = (title: TitleToSend, values: Partial<Media>): TitleToSend => ({ ...title, media: { ...title.media, tmdbId: null, ...values } });
		const show = { ...without(library[3]!, { title: 'By IMDb', imdbId: 'tt0903747' }), episodeDates: parseEpisodeDates(['2026-05-01 · S1E1', '2026-07-03 · S2E1']) };
		const titles = [show, without(library[0]!, { title: 'By name' }), without(library[3]!, { title: 'Lost' }), library[0]!];
		const text = traktFile(titles, '');
		expect(shape(text, 'trakt.csv')).toMatchObject([{ type: 'Series', title: 'By IMDb', tmdbId: null, imdbId: 'tt0903747', episodes: [{}, {}, {}] }, { type: 'Movie', title: 'By name', tmdbId: null, viewings: [{}, {}] }, { tmdbId: 949, imdbId: '' }]);
		expect([leftOut('trakt', titles), leftOut('yamtrack', titles)].map(all => all.map(({ media }) => media.title))).toEqual([['Lost'], ['By IMDb', 'By name', 'Lost']]);
		expect(parseCsv(simklFile([show]))[0]).toMatchObject({ LastEpWatched: 's2e1', WatchedDate: '2026-07-03', TMDB: '', IMDB: 'tt0903747' });
	});
	it('a status that means nothing leaves no seen title behind', () => {
		const as = (title: TitleToSend, status: string) => withSiteStatus({ ...title, media: { ...title.media, status } }).media.status;
		expect([as(library[3]!, 'Watching'), as(library[0]!, ''), as(library[3]!, 'Paused')]).toEqual(['In Progress', 'Watched', 'Paused']);
		// Nothing was seen: nothing is made up
		expect([as(library[1]!, 'Maybe'), as(library[4]!, 'Maybe')]).toEqual(['Maybe', 'Maybe']);
	});
	it('what 1.1.1 sent is not new', () => {
		// The keys it kept: each line as it was written
		const keysThen = (text: string) => parseCsv(text).map(row => hash(JSON.stringify(Object.entries(row))));
		const trakt = keysThen(['media_type,tmdb_id,title,year,season,episode,watched_at,watchlisted_at,rating', 'movie,949,Heat,1995,,,2020-01-01,,', 'movie,949,Heat,1995,,,2024-01-01,,9', 'show,1396,Show,2000,,,,,10', 'episode,1396,Show,2000,1,1,unknown,,', 'episode,1396,Show,2000,1,2,unknown,,', 'episode,1396,Show,2000,2,1,unknown,,'].join('\n'));
		const titles = (...lines: string[]): TitleToSend[] => [library[0]!, { ...library[3]!, episodeDates: parseEpisodeDates(lines) }];
		expect(onlyNew(traktFile(titles('2026-05-01 · S1E1-2'), ''), trakt)).toBeNull();
		// Seen again since
		expect(parseCsv(onlyNew(traktFile(titles('2026-05-01 · S1E1-2', '2026-07-03 · S1E1'), ''), trakt) ?? '').map(row => row['watched_at'])).toEqual([utc('2026-07-03T12:00')]);
		const yamtrack = keysThen(yamtrackFile(titles()).split(plainUtc('2020-01-01T12:00')).join('2020-01-01 12:00:00').split(plainUtc('2024-01-01T12:00')).join('2024-01-01 12:00:00'));
		expect(onlyNew(yamtrackFile(titles('2026-05-01 · S1E1-2')), yamtrack)).toBeNull();
	});
	it('reads its own spreadsheet again', () => {
		expect(shape(fullExport(library), 'seen-and-noted.csv')).toMatchObject([
			{ type: 'Movie', tmdbId: 949, rating: 4.5, viewings: [{ date: '2020-01-01' }, { date: '2024-01-01' }] }, { rating: 3 }, { isWatched: false, status: 'Watchlist' }, { seenUpTo: null, episodes: [{}, {}, {}] }, { seenUpTo: { count: 7 } },
		]);
	});
	it('can take the day the note was created', () => {
		const film = { media: media({ isDateEstimated: true, watched: ['2023-05-06'] }), viewings: [], seen: new Map() };
		expect(withEstimatedDay(film).viewings).toMatchObject([{ date: '2023-05-06' }]);
		expect(withEstimatedDay(library[1]!).viewings).toEqual([]);
	});
	it('says which shows only have a count', () => expect(countOnly(library)).toBe(1));
});
