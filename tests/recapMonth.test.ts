import { describe, expect, it, vi } from 'vitest';
import { addEpisodeDates, spreadEpisodes, undatedSeasons } from '../src/modules/screen/domain/episodeDates';
import { parseSeen } from '../src/modules/screen/domain/episodes';
import { storyPages } from '../src/modules/screen/domain/pictures';
import { computeRecap, periodOf, pickId, recapMonths, recapTypes } from '../src/modules/screen/domain/recap';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const ids: string[] = [];
const idOf = (title: string) => ids.includes(title) ? ids.indexOf(title) : ids.push(title) - 1;
const film = (title: string, rating: number | null, date: string, more: Record<string, unknown> = {}) =>
	media({ Title: title, ...(rating === null ? {} : { Rating: rating }), Duration: '100 minutes', watched: [date], 'TMDB ID': 1000 + idOf(title), ...more }, `${title}.md`);
const none = () => [];
const names = (list: { media: { title: string } }[]) => list.map(({ media: { title } }) => title);

describe('a month in review', () => {
	const films = [film('A', 5, '2026-03-02'), film('B', 4, '2026-03-02'), film('C', 3, '2026-03-31'), film('D', 5, '2026-02-10'), film('E', 5, '2025-12-10')];
	it('names a period and knows the months with something in them', () => {
		expect([periodOf(2026, null), periodOf(2026, 0), periodOf(2026, 11)]).toEqual(['2026', '2026-01', '2026-12']);
		expect(recapMonths(films, 2026)).toEqual([2, 1]);
		expect(recapTypes(films, '2026-01')).toEqual([]);
	});
	it('only counts that month, day by day', () => {
		const recap = computeRecap(films, 2026, none, '2026-12-31', '', { month: 2 });
		expect(recap).toMatchObject({ movies: 3, minutes: 300, month: 2, yearTitles: [] });
		expect(recap.days).toHaveLength(31);
		expect([recap.days[1], recap.days[30], recap.days[0]]).toEqual([2, 1, 0]);
		expect(names(recap.favourites)).toEqual(['A', 'B', 'C']);
		expect(computeRecap(films, 2026, none, '2026-12-31', '', { month: 1 }).days).toHaveLength(28);
		expect(computeRecap(films, 2026, none).days).toEqual([]);
	});
	it('compares with the month before, at the same day when it is not over', () => {
		const many = (month: string, count: number) => Array.from({ length: count }, (_, i) => film(`${month}${i}`, 3, `${month}-${String(i + 1).padStart(2, '0')}`));
		const all = [...many('2025-12', 8), ...many('2026-01', 10)];
		expect(computeRecap(all, 2026, none, '2026-06-01', '', { month: 0 }).comparison).toMatchObject({ gap: 2, isPartial: false });
		expect(computeRecap(all, 2026, none, '2026-01-06', '', { month: 0 }).comparison).toMatchObject({ gap: 0, isPartial: true });
	});
});

describe('the favourites of a picture', () => {
	const ring = (n: number) => film(`Ring ${n}`, 5, '2026-01-01', { belongs_to_collection: 'The Lord of the Rings' });
	const films = [ring(1), ring(2), ring(3), film('X', 4, '2026-01-02'), film('Y', 3, '2026-01-03'), film('Z', null, '2026-01-03'), film('W', 2, '2026-01-05'), film('V', 1, '2026-01-05')];
	const favourites = (more: Parameters<typeof computeRecap>[5]) => names(computeRecap(films, 2026, none, '2026-12-31', '', more).favourites);
	it('gives one place to a saga, the others only fill the holes', () => {
		expect(favourites({})).toEqual(['Ring 1', 'Ring 2', 'Ring 3', 'X', 'Y']);
		expect(favourites({ isOneBySaga: true })).toEqual(['Ring 1', 'X', 'Y', 'W', 'V']);
		expect(names(computeRecap(films.slice(0, 4), 2026, none, '2026-12-31', '', { isOneBySaga: true }).favourites)).toHaveLength(4);
		expect(computeRecap(films, 2026, none).hasSagas).toBe(true);
		expect(computeRecap(films.slice(3), 2026, none).hasSagas).toBe(false);
	});
	it('puts the hearts before the stars, when they are used', () => {
		const loved = [...films, film('H', 1, '2026-01-06', { favorite: true }), film('I', null, '2026-01-07', { favorite: true })];
		const of = (hasHearts: boolean) => names(computeRecap(loved, 2026, none, '2026-12-31', '', { hasHearts, isOneBySaga: true }).favourites);
		expect(of(true)).toEqual(['H', 'I', 'Ring 1', 'X', 'Y']);
		expect(of(false)).toEqual(['Ring 1', 'X', 'Y', 'W', 'H']);
	});
	it('puts the choices of the user first, in their order, even without a rating', () => {
		const picks = [films[5], films[2]].flatMap(one => one ? [pickId(one)] : []);
		expect(favourites({ picks, isOneBySaga: true })).toEqual(['Z', 'Ring 3', 'X', 'Y', 'W']);
		expect(favourites({ picks: ['Movie-999999'] })).toHaveLength(5);
	});
});

describe('the pages of a story', () => {
	it('uses few pages, and shares the blocks between them', () => {
		expect(storyPages([300, 300, 300], 1200, 1400, 80)).toEqual([[0, 1, 2]]);
		expect(storyPages([500, 500, 500, 500], 1100, 1400, 80)).toEqual([[0, 1], [2, 3]]);
		expect(storyPages([700, 200, 200, 200, 200, 200], 1000, 1400, 80).flat()).toEqual([0, 1, 2, 3, 4, 5]);
		expect(storyPages([1300, 200], 1000, 1400, 80)).toEqual([[], [0], [1]]);
		expect(storyPages([], 1000, 1400, 80)).toEqual([[]]);
	});
});

describe('dates for a whole season', () => {
	const note = { episode_dates: ['2026-01-05 · S1E1-2'] };
	it('finds the episodes without a day', () => {
		expect(undatedSeasons(note, parseSeen(['S0E1', 'S1E1-4', 'S2E1-2']))).toEqual([{ season: 1, numbers: [3, 4] }, { season: 2, numbers: [1, 2] }, { season: 0, numbers: [1] }]);
		expect(undatedSeasons(note, parseSeen(['S1E1-2']))).toEqual([]);
	});
	it('spreads them from the first day to the last', () => {
		const episodes = [1, 2, 3].map(number => ({ season: 1, number }));
		expect(spreadEpisodes(episodes, '2026-02-27', '2026-03-03').map(({ dates }) => dates?.[0])).toEqual(['2026-02-27', '2026-03-01', '2026-03-03']);
		expect(new Set(spreadEpisodes(episodes, '2026-02-27', '2026-02-27').flatMap(({ dates }) => dates))).toEqual(new Set(['2026-02-27']));
	});
	it('never moves a date that is there', () => {
		expect(addEpisodeDates(note, [{ season: 1, number: 2, dates: ['2026-02-01'] }, { season: 1, number: 3, dates: ['2026-02-01'] }])).toEqual({ episode_dates: ['2026-01-05 · S1E1-2', '2026-02-01 · S1E3'] });
		expect(addEpisodeDates(note, [])).toEqual({});
	});
});
