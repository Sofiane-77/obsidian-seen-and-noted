import { describe, expect, it } from 'vitest';
import { importChanges } from '../src/modules/screen/domain/imports';
import { mergeTitles, newTitle } from '../src/modules/screen/domain/importedTitle';
import { guessScale, readNotes, readPluginFile, readWatchLog, type Note } from '../src/modules/screen/domain/pluginImports';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';

const note = (path: string, properties: Frontmatter): Note => ({ path, properties });
const read = (...notes: Note[]) => readNotes(notes).map(source => ({ name: source.name, scale: source.scale, titles: source.read(source.scale) }));

it('guesses the scale from the highest rating', () => {
	expect([[], [3, '4.5'], [5, 7], [80]].map(guessScale)).toEqual([5, 5, 10, 100]);
});

it('ignores ordinary notes, games, books and people', () => {
	expect(read(
		note('a.md', { title: 'A day', rating: 3 }), note('b.md', { type: 'movie', title: 'x' }),
		note('c.md', { type: 'game', dataSource: 'SteamAPI', id: 1, title: 'x' }), note('d.md', { type: 'videogame', rewatches: [], tmdb_id: '' }),
		note('e.md', { schema_version: 1, marathoner_person_id: 4 }),
	)).toEqual([]);
});

it('reads Marathoner', () => {
	const [source] = read(
		note('Heat.md', { schema_version: 1, tmdb_id: 949, type: 'movie', status: 'completed', rating: 9, date_completed: '2024-02-01', title: 'Heat', year: 1995 }),
		note('Fargo.md', { schema_version: 1, tmdb_id: 275, type: 'tv', status: 'dropped', title: 'Fargo', date_last_watched: '2024-03-01', watched: { 1: [1, 2], 2: [1] }, episode_ratings: { 1: { 2: 7 } } }),
	);
	expect(source).toMatchObject({ name: 'Marathoner', scale: 10 });
	expect(source?.titles[0]).toMatchObject({ type: 'Movie', tmdbId: 949, rating: 4.5, status: 'Watched', isWatched: true, viewings: [{ date: '2024-02-01' }] });
	expect(source?.titles[1]).toMatchObject({ type: 'Series', status: 'Incomplete', isWatched: false, viewings: [], episodes: [{ season: 1, number: 1 }, { season: 1, number: 2 }, { season: 2, number: 1 }], episodeNotes: [{ season: 1, number: 2, rating: 3.5 }] });
});

it('reads Media DB, with ids of TMDB or IMDb', () => {
	const [source] = read(
		note('a.md', { type: 'movie', dataSource: 'OMDbAPI', id: 'tt0113277', title: 'Heat', year: '1995', watched: true, lastWatched: '', personalRating: 0 }),
		note('b.md', { type: 'series', dataSource: 'TMDBSeriesAPI', id: '275', title: 'Fargo', watched: false, personalRating: 8 }),
		note('c.md', { type: 'movie', dataSource: 'MALAPI', id: '5114', title: 'Akira', watched: false }),
	);
	expect(source?.scale).toBe(10);
	expect(source?.titles[0]).toMatchObject({ imdbId: 'tt0113277', tmdbId: null, year: 1995, rating: null, status: 'Watched' });
	expect(source?.titles[1]).toMatchObject({ imdbId: '', tmdbId: 275, rating: 4, status: 'Watchlist' });
	expect(source?.titles[2]).toMatchObject({ imdbId: '', tmdbId: null });
});

it('reads Media Tracker, with the ratings of its season notes', () => {
	const [source, ...others] = read(
		note('M/Heat.md', { title: 'Heat', type: 'movie', date: '2024-02-01', rewatches: ['2024-05-01'], releaseDate: '1995-12-15', status: 'My own', rating: 4, tmdbId: '949' }),
		note('M/Fargo.md', { title: 'Fargo', type: 'tv', rewatches: [], release_date: '2014-04-15', status: 'Not Started', tmdb_id: '275' }),
		note('M/Fargo S1.md', { type: 'season', series: '[[M/Fargo|Fargo]]', season_number: 1, rating: 5 }),
	);
	expect(others).toEqual([]);
	expect(source?.titles).toHaveLength(2);
	expect(source?.titles[0]).toMatchObject({ tmdbId: 949, year: 1995, status: 'Watched', viewings: [{ date: '2024-02-01' }, { date: '2024-05-01' }] });
	expect(source?.titles[1]).toMatchObject({ status: 'Watchlist', episodeNotes: [{ season: 1, number: null, rating: 5 }] });
});

it('reads WatchDeck, also in Swedish', () => {
	const [source] = read(note('Heat.md', { typ: 'film', titel: 'Heat', år: 1995, status: 'Sedd', betyg: 4, sett_datum: '2024-02-01', imdb: 'https://www.imdb.com/title/tt0113277/' }), note('Ran.md', { type: 'movie', status: 'Watchlist', watched_date: '', imdb: '' }));
	expect(source?.titles[0]).toMatchObject({ type: 'Movie', title: 'Heat', year: 1995, imdbId: 'tt0113277', rating: 4, status: 'Watched', viewings: [{ date: '2024-02-01' }] });
	expect(source?.titles[1]).toMatchObject({ title: 'Ran', status: 'Watchlist', rating: null });
});

describe('WatchLog', () => {
	const data = {
		titles: [
			{ id: 'a', title: 'Fargo', type: 'TV Show', status: 'Watching', rating: 4.5, tmdbId: 275, tmdbMediaType: 'tv', seasons: [{ name: 'Season 1', episodes: 10, offset: 0 }, { name: 'Season 2', episodes: 8, offset: 10 }], watchedEpisodes: [1, 10, 11, 99] },
			{ id: 'b', title: 'Heat', type: 'Movie', status: 'Completed', rating: 0, dateFinished: '2024-02-01', externalLink: 'https://www.imdb.com/title/tt0113277/', watchedEpisodes: [1], seasons: [] },
			{ id: 'c', title: 'Akira', type: 'Anime', status: 'Completed', tmdbId: 149, watchedEpisodes: [] },
		],
		groups: [{ name: 'Crime', titleIds: ['b', 'a'] }],
	};
	it('turns absolute episodes into seasons, and keeps the groups', () => {
		const titles = readWatchLog(data)?.read(5) ?? [];
		expect(titles[0]).toMatchObject({ type: 'Series', tmdbId: 275, rating: 4.5, status: 'In Progress', episodes: [{ season: 1, number: 1 }, { season: 1, number: 10 }, { season: 2, number: 1 }], lists: [{ name: 'Crime', position: 1 }] });
		expect(titles[1]).toMatchObject({ type: 'Movie', imdbId: 'tt0113277', rating: null, status: 'Watched', episodes: [], viewings: [{ date: '2024-02-01' }], lists: [{ name: 'Crime', position: 0 }] });
		// Without the kind of id, 149 could be a film or a show
		expect(titles[2]).toMatchObject({ type: null, tmdbId: null, status: 'Watched' });
	});
	it('keeps the day a movie was started, when it was not the same day', () => {
		const film = (dateStarted: string | null) => readWatchLog({ titles: [{ title: 'Heat', type: 'Movie', status: 'Completed', dateStarted, dateFinished: '2024-02-02', watchedEpisodes: [1], notes: 'Long' }] })?.read(5)[0]?.viewings;
		expect(film('2024-02-01')).toEqual([{ date: '2024-02-02', started: '2024-02-01', rating: null, comment: 'Long' }]);
		for (const day of ['2024-02-02', '2024-02-03', null]) expect(film(day)?.[0]).not.toHaveProperty('started');
	});
	it('keeps the review and the notes, without a day too', () => {
		const film = (more: object) => readWatchLog({ titles: [{ title: 'Heat', type: 'Movie', status: 'Completed', dateFinished: '2024-02-02', watchedEpisodes: [1], review: 'Superb', notes: 'At home', ...more }] })!.read(5)[0]!;
		expect(film({})).toMatchObject({ viewings: [{ date: '2024-02-02', comment: 'Superb\n\nAt home' }], comment: '' });
		expect(film({ notes: 'Superb' }).viewings[0]?.comment).toBe('Superb');
		expect(film({ dateFinished: null })).toMatchObject({ viewings: [], comment: 'Superb\n\nAt home' });
		expect(film({ status: 'Watching', notes: '' })).toMatchObject({ viewings: [], comment: 'Superb' });
	});
	it('adds the start day to a movie already imported and keeps what was written since', () => {
		const film = readWatchLog({ titles: [{ title: 'Heat', type: 'Movie', status: 'Completed', rating: 3, dateStarted: '2024-02-01', dateFinished: '2024-02-02', watchedEpisodes: [1], notes: 'Long' }] })!.read(5)[0]!;
		const current = (line: string): Frontmatter => ({ Type: 'Movie', Title: 'Heat', Status: 'Watched', Rating: 4, watched: ['2024-02-02'], watch_notes: [line] });
		const again = (line: string) => importChanges(current(line), 'Movie', film);
		expect(again('2024-02-02 · Long')).toEqual({ watched: ['2024-02-02'], watch_notes: ['2024-02-02 · from: 2024-02-01 · Long'] });
		expect(again('2024-02-02 · 4/5 · with: Ana · Mine')).toEqual({ watched: ['2024-02-02'], watch_notes: ['2024-02-02 · 4/5 · from: 2024-02-01 · with: Ana · Mine'] });
		// A start day chosen by hand stays and a second import changes nothing
		for (const day of ['2024-01-31', '2024-02-01']) expect(again(`2024-02-02 · from: ${day} · Long`)).toEqual({});
	});
	it('does not take the data of another plugin', () => {
		expect([null, {}, { titles: [] }, { titles: [{ title: 'x' }] }].map(data => readWatchLog(data))).toEqual([null, null, null, null]);
	});
});

it('reads the export of MediaVault', () => {
	const file = {
		mediavault: true, lists: [{ title: 'Best', mediaIds: ['m1'] }, { title: 'Favorites', mediaIds: ['m1'], isSystem: true }],
		items: [
			{ media: { id: 'm1', type: 'movie', title: 'Heat', year: 1995, tmdbId: 949, status: 'completed' }, watchSessions: [
				{ mediaId: 'm1', watchDate: '2024-05-01', completedDate: null, rating: 5, review: 'Good' }, { mediaId: 'm1', watchDate: '2024-06-01', inProgress: true }] },
			{ media: { id: 'm2', type: 'tv', title: 'Fargo', tmdbId: 275, status: 'watching' }, episodeProgress: [{ mediaId: 'm2', seasonNumber: 1, episodeNumber: 1, watched: true, rating: 8 }, { mediaId: 'm2', seasonNumber: 1, episodeNumber: 2, watched: false }] },
			{ media: { id: 'm3', type: 'book', title: 'Dune' } },
		],
	};
	const source = readPluginFile(JSON.stringify(file));
	expect(source).toMatchObject({ name: 'MediaVault', count: 2, scale: 10 });
	const titles = source?.read(10) ?? [];
	expect(titles[0]).toMatchObject({ status: 'Watched', rating: 2.5, viewings: [{ date: '2024-05-01', rating: 2.5, comment: 'Good' }], lists: [{ name: 'Best', position: 0 }] });
	expect(titles[0]?.lists).toHaveLength(1);
	expect(titles[1]).toMatchObject({ status: 'In Progress', episodes: [{ season: 1, number: 1 }], episodeNotes: [{ season: 1, number: 1, rating: 4 }] });
	expect([readPluginFile('not json'), readPluginFile('[]')]).toEqual([null, null]);
});

it('keeps the strongest status and never replaces one', () => {
	expect(mergeTitles(newTitle({ status: 'Watchlist' }), newTitle({ status: 'Watched' })).status).toBe('Watched');
	expect(importChanges({ Status: 'Watchlist' }, 'Series', newTitle({ status: 'Incomplete' }))['Status']).toBe('Incomplete');
	expect(importChanges({ Status: 'Watched' }, 'Movie', newTitle({ status: 'In Progress' }))['Status']).toBeUndefined();
});
