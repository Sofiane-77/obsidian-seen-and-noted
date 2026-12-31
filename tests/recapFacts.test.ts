import { describe, expect, it, vi } from 'vitest';
import { computeRecap } from '../src/modules/screen/domain/recap';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const on = (date: string, count: number, { genre = '', isDateEstimated = false } = {}) =>
	Array.from({ length: count }, (_, i) => ({ ...media({ watched: [date], Genre: genre }, `${date}${genre}${i}.md`), isDateEstimated }));
const factsOf = (...groups: ReturnType<typeof on>[]) => computeRecap(groups.flat(), 2026, () => []).facts;

describe('the sentences under the charts', () => {
	it('say which month stands out and count the empty ones between two viewings', () => {
		expect(factsOf(on('2026-03-02', 4), on('2026-07-03', 6)).months).toEqual({ peak: { month: 6, share: 60 }, empty: 3 });
		expect(factsOf(on('2026-03-02', 5), on('2026-04-03', 5)).months).toBeNull();
		expect(factsOf(on('2026-03-02', 5), on('2026-05-04', 5)).months).toEqual({ peak: null, empty: 1 });
		expect(factsOf(on('2026-03-02', 12)).months).toBeNull();
	});
	it('say if the week or its end wins', () => {
		// A Friday, then a Thursday
		expect(factsOf(on('2026-07-03', 7), on('2026-07-02', 3)).weekdays).toEqual({ isWeekend: true, share: 70 });
		expect(factsOf(on('2026-07-03', 3), on('2026-07-02', 7)).weekdays).toEqual({ isWeekend: false, share: 70 });
	});
	it('say how often the first genre comes back, unless two are first', () => {
		expect(factsOf(on('2026-03-02', 6, { genre: 'Drama' }), on('2026-03-02', 4, { genre: 'War' })).genre).toEqual({ name: 'Drama', share: 60 });
		expect(factsOf(on('2026-03-02', 5, { genre: 'Drama' }), on('2026-03-02', 5, { genre: 'War' })).genre).toBeNull();
		expect(factsOf(on('2026-03-02', 10, { genre: 'Drama' }), on('2026-03-02', 9)).genre).toBeNull();
	});
	it('say nothing with few viewings, or months made of notes written all at once', () => {
		expect(factsOf()).toEqual({ months: null, weekdays: null, genre: null, age: null });
		expect(factsOf(on('2026-03-02', 2, { genre: 'Drama' }), on('2026-07-03', 4))).toEqual({ months: null, weekdays: null, genre: null, age: null });
		expect(factsOf(on('2026-03-02', 6), on('2026-07-03', 30, { isDateEstimated: true })).months).toBeNull();
	});
	it('say how old the titles are', () => {
		const from = (year: number, count: number) => Array.from({ length: count }, (_, i) => media({ watched: ['2026-03-02'], release_date: `${year}-01-01` }, `${year}-${i}.md`));
		const ageOf = (...groups: ReturnType<typeof from>[]) => computeRecap(groups.flat(), 2026, () => []).facts.age;
		expect(ageOf(from(1990, 4), from(2024, 6))).toEqual({ years: 30, share: 40, isOlder: true });
		expect(ageOf(from(1990, 1), from(2024, 9))).toEqual({ years: 10, share: 90, isOlder: false });
	});
});

describe('the comparison with the year before', () => {
	const compare = (today: string, ...groups: ReturnType<typeof on>[]) => computeRecap(groups.flat(), 2026, () => [], today).comparison;
	it('uses the whole year once it is over', () => {
		expect(compare('2027-01-05', on('2025-03-02', 10), on('2025-11-02', 5), on('2026-04-02', 12))).toEqual({ gap: -3, isFilms: true, isPartial: false });
	});
	it('stops at the same day for the year in progress', () => {
		expect(compare('2026-06-01', on('2025-03-02', 10), on('2025-11-02', 5), on('2026-04-02', 12))).toEqual({ gap: 2, isFilms: true, isPartial: true });
	});
	it('needs a real year before', () => {
		expect(compare('2027-01-05', on('2025-03-02', 9), on('2026-04-02', 12))).toBeNull();
		expect(compare('2027-01-05', on('2025-03-02', 30, { isDateEstimated: true }), on('2026-04-02', 12))).toBeNull();
	});
});
