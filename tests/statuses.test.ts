import { expect, it, vi } from 'vitest';
import { episodesUpTo, showStatus } from '../src/modules/screen/domain/episodes';
import { importChanges, readImport } from '../src/modules/screen/domain/imports';
import { shownStatuses } from '../src/modules/screen/domain/media';
import { nameStatuses, statusLabel } from '../src/modules/screen/i18n';
import { utc } from './support/clock';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

it('hides a status without losing the one of a title', () => {
	expect(shownStatuses([])).toEqual(['Watched', 'Watchlist', 'In Progress', 'Paused', 'Complete', 'Incomplete']);
	expect(shownStatuses(['Paused', 'Watched', 'Watchlist'])).toEqual(['Watched', 'Watchlist', 'In Progress', 'Complete', 'Incomplete']);
	expect(shownStatuses(['Paused'], 'Paused')).toContain('Paused');
	expect(shownStatuses([], 'Lent')).toContain('Lent');
	expect(shownStatuses([], '')).toContain('');
});

it('uses the names of the user', () => {
	nameStatuses(() => ({ Paused: 'Later maybe', Incomplete: '' }));
	expect(statusLabel('Paused')).toBe('Later maybe');
	expect(statusLabel('Incomplete')).toBe('Dropped');
	expect(statusLabel('Lent')).toBe('Lent');
});

it('goes on with a paused show', () => {
	expect(showStatus('Paused', 0, 10, 10, false)).toBe('Paused');
	expect(showStatus('Paused', 3, 7, 10, false)).toBe('In Progress');
});

it('finds the episodes before the last one', () => {
	const seasons = [{ season: 2, episodes: 3 }, { season: 0, episodes: 5 }, { season: 1, episodes: 2 }];
	expect(episodesUpTo(seasons, { season: 2, number: 1 })).toEqual([{ season: 1, number: 1 }, { season: 1, number: 2 }, { season: 2, number: 1 }]);
	expect(episodesUpTo(seasons, { count: 4 })).toHaveLength(4);
	expect(episodesUpTo(seasons, { count: 40 })).toHaveLength(5);
});

const V1 = 'type,series_name,created_at,movie_name,entity_type,release_date,episode_number,season_number,watch_date,series_id';
const V2 = 'season_number,key,episode_number,s_id,created_at,series_name,updated_at,ep_watch_count,is_followed,is_archived,is_for_later,most_recent_ep_watched';
it('reads TV Time', () => {
	const { titles, ignored } = readImport([
		{ name: 'gdpr/tracking-prod-records.csv', text: [V1,
			'towatch,,2024-01-01 10:00:00,Heat,movie,1995-12-15 00:00:00,,,,', 'watch,,2024-02-01 12:00:00,Heat,movie,1995-12-15 00:00:00,,,,', `rewatch,,2024-03-01 12:00:00,Heat,movie,1995-12-15 00:00:00,,,${Date.parse(utc('2024-05-17T12:00')) / 1000},`,
			'towatch,,2024-01-01 10:00:00,Ran,movie,1985-06-01 00:00:00,,,,',
			...[1, 2, 3, 4, 5, 6].map(i => `watch,,2020-05-05 12:00:0${i},Film ${i},movie,2001-01-01,,,,`),
			'last-episode-watched,Fringe,2021-03-28,,episode,,13,5,1.6e+09,82066'].join('\n') },
		{ name: 'gdpr/tracking-prod-records-v2.csv', text: [V2,
			',user-series-a,,362250,51727513-11-13 21:26:40,Y: The Last Man,51914156-09-02,,false,false,false,',
			',user-series-b,,82066,48117704-12-21,Fringe,,100,true,false,false,map[ep_id:4.4e+06 ep_no:13 s_no:5 uuid:d1b4 watch_date:1.5e+15]',
			',user-series-c,,73244,x,The Office (US),,2,true,false,true,', '1,watch-episode-1,1,73244,2020-05-23 10:26:29,The Office (US),,,,,,', '2011,watch-episode-2,1,73244,2020-05-23 10:26:29,The Office (US),,,,,,',
			',user-series-d,,294206,x,BattleBots (2015),,,true,true,false,', ',user-series-e,,5,x,Dark,,,true,false,false,'].join('\n') },
		{ name: 'gdpr/seen_episode_source.csv', text: 'tv_show_name,episode_season_number,episode_number\nThe Office (US),1,2\nThe Office (US),1,1' },
		{ name: 'gdpr/episode_comment.csv', text: 'tv_show_name,comment,episode_season_number,episode_number\nLost,hi,1,2' },
	]);
	const of = (name: string) => titles.find(({ title }) => title === name);
	expect(of('Heat')).toMatchObject({ type: 'Movie', year: 1995, isWatched: true, status: 'Watched', viewings: [{ date: '2024-02-01' }, { date: '2024-05-17' }] });
	expect(of('Ran')).toMatchObject({ isWatched: false, status: 'Watchlist', viewings: [] });
	expect(of('Film 1')).toMatchObject({ isWatched: true, viewings: [], markedOn: '2020-05-05' });
	expect(of('Y: The Last Man')).toBeUndefined();
	expect(of('Lost')).toMatchObject({ isOnlyListed: true, episodes: [], episodeNotes: [{ season: 1, number: 2, comment: 'hi' }] });
	expect(of('Fringe')).toMatchObject({ tvdbId: 82066, status: 'In Progress', episodes: [], seenUpTo: { season: 5, number: 13 } });
	expect(of('The Office (US)')).toMatchObject({ tvdbId: 73244, status: 'Paused', episodes: [{ season: 1, number: 1 }, { season: 1, number: 2 }], seenUpTo: null });
	expect(of('BattleBots')).toMatchObject({ year: 2015, status: 'Incomplete' });
	expect(of('Dark')).toMatchObject({ status: 'Watchlist' });
	expect(ignored).toEqual([]);
});

it('reads the csv of Simkl', () => {
	const { titles } = readImport([{ name: 'SimklBackup.csv', text: ['SIMKL_ID,Title,Type,Year,Watchlist,LastEpWatched,WatchedDate,Rating,Memo,TVDB,TMDB,IMDB',
		'1,Heat,movie,1995,completed,,2024-02-01 20:00:00,9,"Great, again",,949,tt0113277', '2,Fargo,tv,2014,hold,S02E03,2024-02-01,,,269613,60622,tt2802850',
		'3,Ran,movie,1985,plan to watch,,,,,,11645,', '4,Bebop,anime,1998,completed,,2024-01-01,,,76885,,', '5,Titan,anime,2013,completed,E25,2024-01-01,,,267440,1429,', '6,Titan 2,anime,2017,watching,E2,2024-01-01,,,267440,1429,', '7,Lost,tv,2004,dropped,s1e4,,,,,4607,'].join('\n') }]);
	expect(titles).toHaveLength(6);
	expect(titles[0]).toMatchObject({ type: 'Movie', tmdbId: 949, rating: 4.5, isWatched: true, viewings: [{ date: '2024-02-01', comment: 'Great, again' }] });
	expect(titles[1]).toMatchObject({ type: 'Series', status: 'Paused', seenUpTo: { season: 2, number: 3 }, viewings: [] });
	expect(titles[2]).toMatchObject({ status: 'Watchlist', isWatched: false });
	expect(titles[3]).toMatchObject({ type: null, tvdbId: 76885, status: 'Complete' });
	expect(titles[4]).toMatchObject({ title: 'Titan', status: 'In Progress', viewings: [] });
	expect(titles[5]).toMatchObject({ status: 'Incomplete', seenUpTo: { season: 1, number: 4 } });
});

it('reads the json of Simkl', () => {
	const show = (title: string, tmdb: string) => ({ title, year: 2010, ids: { simkl: 1, imdb: 'tt1520211', tvdb: '153021', tmdb } });
	const { titles } = readImport([{ name: 'SimklBackup.json', text: JSON.stringify({
		shows: [
			{ status: 'watching', user_rating: 8, watched_episodes_count: 2, last_watched: 'S01E03', show: show('Walking', '1402'), seasons: [{ number: 1, episodes: [{ number: 2 }, { number: 3 }] }] },
			{ status: 'hold', watched_episodes_count: 176, last_watched: 'S01E01', show: show('Partial', '2'), seasons: [{ number: 1, episodes: [{ number: 2 }] }] },
			{ status: 'completed', is_rewatch: true, watched_episodes_count: 0, show: show('Partial', '2') },
		],
		anime: [
			{ status: 'completed', watched_episodes_count: 25, last_watched_at: utc('2024-02-01T12:00'), anime_type: 'tv', show: show('Titan', '3') },
			{ status: 'plantowatch', watched_episodes_count: 0, anime_type: 'tv', show: show('Titan 2', '3') }, { status: 'completed', anime_type: 'movie', show: show('Akira', '149') },
		],
		movies: [{ status: 'completed', user_rating: 10, last_watched_at: utc('2024-02-01T12:00'), movie: show('Heat', '949'), memo: { text: 'Yes' } }],
	}) }]);
	const of = (name: string) => titles.find(({ title }) => title === name);
	expect(of('Heat')).toMatchObject({ type: 'Movie', rating: 5, viewings: [{ date: '2024-02-01', comment: 'Yes' }] });
	expect(of('Walking')).toMatchObject({ tmdbId: 1402, rating: 4, status: 'In Progress', episodes: [{ season: 1, number: 2 }, { season: 1, number: 3 }], seenUpTo: null });
	expect(of('Partial')).toMatchObject({ status: 'Paused', episodes: [], seenUpTo: { count: 176 } });
	expect(of('Titan')).toMatchObject({ status: 'In Progress', seenUpTo: { count: 25 }, viewings: [] });
	expect(of('Akira')).toMatchObject({ type: 'Movie', status: 'Complete' });
	expect(titles).toHaveLength(5);
});

it('keeps a pause on a new note, not over what the user chose', () => {
	const [title] = readImport([{ name: 's.csv', text: 'SIMKL_ID,Title,Type,Watchlist,TMDB\n2,Fargo,tv,hold,60622' }]).titles;
	expect(importChanges({ Status: 'Watchlist' }, 'Series', title!)).toEqual({ Status: 'Paused' });
	expect(importChanges({ Status: 'Complete' }, 'Series', title!)).toEqual({});
});

it('a movie is watched, not complete, unless its note already says so', () => {
	expect(shownStatuses([], undefined, 'Movie')).toEqual(['Watched', 'Watchlist', 'In Progress', 'Paused', 'Incomplete']);
	expect(shownStatuses([], 'Watched', 'Movie')).not.toContain('Complete');
	expect(shownStatuses([], 'Complete', 'Movie')).toEqual(['Watched', 'Watchlist', 'In Progress', 'Paused', 'Complete', 'Incomplete']);
	expect(shownStatuses(['Complete'], 'Complete', 'Movie')).toContain('Complete');
	expect(shownStatuses([], undefined, 'Series')).toContain('Complete');
});
