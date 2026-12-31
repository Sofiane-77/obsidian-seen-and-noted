import { describe, expect, it } from 'vitest';
import type { Media } from '../src/modules/screen/domain/media';
import { computeRecap, countUndatedEpisodes, recapTypes, SHOW_BLOCKS, RECAP_BLOCKS } from '../src/modules/screen/domain/recap';
import { media } from './helpers';

const film = (title: string, rating: number, date = '2026-03-01') => media({ Title: title, Rating: rating, Duration: '100 minutes', watched: [date] }, `${title}.md`);
const show = (title: string, rating: number, days: [string, number][], more: Partial<Media> = {}): Media => ({
	...media({ Title: title, Type: 'Series', Rating: rating, Status: 'In Progress', episode_runtime: 50, episodes_seen: days.reduce((total, [, count]) => total + count, 0) }, `${title}.md`),
	episodeDays: days.map(([date, count]) => ({ date, count })), ...more,
});
const none = () => [];
const names = (list: { media: Media }[]) => list.map(({ media: { title } }) => title);

const films = ['A', 'B', 'C', 'D', 'E', 'F'].map(name => film(name, 5));
const dark = show('Dark', 4, [['2026-01-02', 4], ['2026-05-03', 6], ['2025-01-01', 2]], { status: 'Complete', episodesTotal: 26 });
const lost = show('Lost', 3, [['2026-01-02', 5]], { episodesTotal: 121 });

describe('year in review, movies and shows', () => {
	it('knows which ones a year has', () => {
		expect(recapTypes([...films, dark], 2026)).toEqual(['Movie', 'Series']);
		expect(recapTypes([...films, dark], 2025)).toEqual(['Series']);
		expect(computeRecap([...films, dark], 2025, none).kind).toBe('Series');
		expect(computeRecap(films, 2026, none).kind).toBe('Movie');
		expect(computeRecap([...films, dark], 2026, none).kind).toBe('');
		expect(computeRecap([], 2026, none).kind).toBe('');
	});
	it('keeps a place for the shows among the favourites', () => {
		const recap = computeRecap([...films, dark, lost], 2026, none);
		expect(names(recap.favourites)).toEqual(['A', 'B', 'C', 'Dark', 'Lost']);
		expect(names(recap.favouriteMovies)).toHaveLength(5);
		expect(names(computeRecap([film('A', 1), dark, lost, show('X', 5, [['2026-02-02', 1]]), show('Y', 5, [['2026-02-02', 1]]), show('Z', 2, [['2026-02-02', 1]])], 2026, none).favourites)).toEqual(['X', 'Y', 'Dark', 'Lost', 'A']);
		expect(names(computeRecap([...films, dark], 2026, none).favourites)).toHaveLength(5);
	});
	it('tells the shows in episodes', () => {
		const recap = computeRecap([...films, dark, lost], 2026, none, '2026-12-31', 'Series');
		expect(recap).toMatchObject({ movies: 0, shows: 2, episodeCount: 15, finished: 1, isByEpisodes: true, minutes: 750, busiestDay: { date: '2026-01-02', count: 9 }, longestShow: { title: 'Lost' } });
		expect(recap.months.slice(0, 5)).toEqual([9, 0, 0, 0, 6]);
		expect(recap.weekdays.reduce((a, b) => a + b, 0)).toBe(15);
		expect(recap.episodes.map(({ name, count }) => [name, count])).toEqual([['Dark', 10], ['Lost', 5]]);
	});
	it('counts viewings when most shows only have a last day', () => {
		const old = ['P', 'Q', 'R'].map(name => ({ ...show(name, 4, []), watched: ['2026-04-04'] }));
		expect(computeRecap([dark, ...old], 2026, none)).toMatchObject({ isByEpisodes: false, shows: 4 });
	});
	it('leaves the shows out of the movies', () => {
		const recap = computeRecap([...films, dark], 2026, none, '2026-12-31', 'Movie');
		expect(recap).toMatchObject({ kind: 'Movie', movies: 6, shows: 0, episodes: [], isByEpisodes: false, months: computeRecap(films, 2026, none).months });
	});
	it('says how many episodes have no date', () => {
		expect(countUndatedEpisodes([...films, dark, { ...lost, episodesSeen: 30 }])).toBe(25);
	});
	it('names a year of episodes, never "the year of shows" on the shows alone', () => {
		const big = Array.from({ length: 6 }, (_, i) => show(`S${i}`, 4, [[`2026-0${i + 1}-02`, 50]]));
		const titles = computeRecap(big, 2026, none).yearTitles;
		expect(titles).toContainEqual({ name: 'episodes', value: '300' });
		expect(titles.map(({ name }) => name)).not.toContain('shows');
		expect([...SHOW_BLOCKS].sort()).toEqual([...RECAP_BLOCKS].sort());
	});
});
