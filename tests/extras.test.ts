import { describe, expect, it } from 'vitest';
import { goalOf, goalProgress, nextGoalYear } from '../src/modules/screen/domain/goal';
import { ratingMeaning } from '../src/modules/screen/domain/rating';
import { episodeCode, groupReleases, releaseDateIn } from '../src/modules/screen/domain/schedule';
import { parseWidget } from '../src/modules/screen/domain/widget';
import { media } from './helpers';

describe('widgets', () => {
	it('reads options in English and French', () => {
		expect(parseWidget('search: genre:drama rating:>=4\nsort: title\nlimit: 6')).toMatchObject({ search: 'genre:drama rating:>=4', sort: 'title', descending: false, limit: 6, unknown: [] });
		expect(parseWidget('Afficher: À venir\ntri: durée asc\ntitre: [[Films/Heat|Heat]]')).toMatchObject({ show: 'upcoming', sort: 'runtime', descending: false, title: 'Films/Heat', unknown: [] });
	});
	it('knows the episodes of a show', () => {
		expect([parseWidget('show: episodes\ntitle: Fargo'), parseWidget('afficher: Épisodes')].map(({ show, title }) => [show, title])).toEqual([['episodes', 'Fargo'], ['episodes', '']]);
	});
	it('says what it does not understand', () => {
		expect(parseWidget('colour: red\nsort: best\nlimit: 0\nhello').unknown).toEqual(['colour: red', 'sort: best', 'limit: 0', 'hello']);
		expect(parseWidget('')).toMatchObject({ show: null, limit: 12, unknown: [] });
	});
});

describe('meaning of ratings', () => {
	const read = (rating: number, custom = {}) => ratingMeaning(rating, custom, value => `default ${value}`);
	it('prefers the words of the user', () => {
		expect(read(3, { 3: 'Fine' })).toBe('Fine');
		expect(read(3.5, { 3: 'Fine' })).toBe('default 3.5');
		expect(read(3, { 3: ' ' })).toBe('default 3');
	});
	it('takes the closest half star', () => {
		expect([3.7, 0.1, 9].map(rating => read(rating))).toEqual(['default 3.5', 'default 0.5', 'default 5']);
	});
});

describe('goal', () => {
	const items = [media({ watched: ['2026-01-01', '2026-06-01', '2025-01-01', '2026-12-30'] }), media({ Type: 'Series', watched: ['2026-01-01'] })];
	it('counts the viewings of films this year, up to today', () => {
		expect(goalProgress(items, 12, '2026-07-01')).toEqual({ year: 2026, count: 2, target: 12, ahead: -3 });
	});
	it('expects everything on the last day only', () => {
		expect(goalProgress([], 10, '2026-12-31').ahead).toBe(-10);
		expect(goalProgress([], 10, '2026-01-01').ahead).toBe(0);
	});
	it('gives each year its own', () => {
		expect(goalOf({}, 2026, 50)).toBe(50);
		expect(goalOf({ 2026: 50, 2027: 80 }, 2026, 50)).toBe(50);
		expect(goalOf({ 2026: 50, 2027: 80 }, 2027, 50)).toBe(80);
	});
	it('goes on with the year before, unless there is none on purpose', () => {
		expect(goalOf({ 2025: 30, 2026: 50 }, 2027, 0)).toBe(50);
		expect(goalOf({ 2026: 50, 2027: 0 }, 2027, 50)).toBe(0);
		expect(goalOf({ 2027: 80 }, 2026, 50)).toBe(50);
	});
	it('talks about the next year in December only', () => {
		expect(nextGoalYear('2026-11-30')).toBeNull();
		expect(nextGoalYear('2026-12-01')).toBe(2027);
		expect(nextGoalYear('2027-01-01')).toBeNull();
	});
});

describe('calendar', () => {
	const episode = (number: number, airDate: string | null) => ({ season: 2, number, airDate, name: '', runtime: null, overview: '' });
	it('groups the episodes of a day and drops the past', () => {
		const groups = groupReleases(media({ Type: 'Series' }), [episode(1, '2026-01-01'), episode(2, '2026-01-05'), episode(3, '2026-01-05'), episode(4, null), episode(5, '2026-01-12')], '2026-01-05');
		expect(groups.map(({ date, episodes }) => [date, episodeCode(episodes)])).toEqual([['2026-01-05', 'S2E2-3'], ['2026-01-12', 'S2E5']]);
	});
	it('takes the cinema date of the country', () => {
		const countries = [{ iso_3166_1: 'FR', release_dates: [{ type: 1, release_date: '2026-01-01T00:00:00.000Z' }, { type: 4, release_date: '2026-02-01T00:00:00.000Z' }, { type: 3, release_date: '2026-03-01T00:00:00.000Z' }] }];
		expect(releaseDateIn(countries, 'FR')).toBe('2026-03-01');
		expect(releaseDateIn(countries, 'BE')).toBeNull();
	});
});
