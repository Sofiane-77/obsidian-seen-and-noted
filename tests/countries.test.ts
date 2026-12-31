import { describe, expect, it, vi } from 'vitest';
import { countryName, mapStep } from '../src/modules/screen/domain/countries';
import { hasFormat, lookOf } from '../src/modules/screen/domain/pictures';
import { originCountries } from '../src/modules/screen/domain/properties';
import { computeRecap } from '../src/modules/screen/domain/recap';
import { parseSearch } from '../src/modules/screen/domain/search';
import { MAP_POINTS, MAP_SHAPES } from '../src/modules/screen/domain/worldMap';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

describe('countries', () => {
	it('come from TMDB, the origin first', () => {
		expect(originCountries({ id: 1, origin_country: ['US'], production_countries: [{ iso_3166_1: 'GB' }] })).toBe('US');
		expect(originCountries({ id: 1, origin_country: [], production_countries: [{ iso_3166_1: 'FR' }, { iso_3166_1: 'BE' }] })).toBe('FR, BE');
		expect(originCountries({ id: 1 })).toBe('');
	});
	it('have a name in every language, even the ones that are gone', () => {
		expect([countryName('KR', 'fr'), countryName('KR', 'en'), countryName('SU', 'fr'), countryName('??', 'fr')]).toEqual(['Corée du Sud', 'South Korea', 'Union soviétique', '??']);
	});
	it('can be searched', () => {
		const film = media({ origin_country: 'fr, BE' });
		expect(['country:FR', 'pays:Belgique', 'country:"belgium"', 'pays:Italie'].map(query => parseSearch(query)(film))).toEqual([true, true, true, false]);
	});
	it('are on the map', () => {
		for (const code of ['US', 'FR', 'BE', 'GB', 'KR', 'JP', 'IN', 'NG', 'HK', 'SG', 'DK', 'IE', 'IL', 'NZ', 'HR']) expect([code, code in MAP_SHAPES || code in MAP_POINTS]).toEqual([code, true]);
		for (const path of Object.values(MAP_SHAPES)) expect(path).toMatch(/^(M\d+ \d+l[-\d ]+z)+$/);
	});
	it('have four colours', () => {
		expect([1, 2, 4, 5, 9, 10, 80].map(mapStep)).toEqual([0, 1, 1, 2, 2, 3, 3]);
	});
});

describe('the long year in review', () => {
	const items = [
		media({ Title: 'A', origin_country: 'US, GB', release_date: '1950-01-01', Duration: '90 minutes', watched: ['2026-03-02', '2026-03-03'] }, 'a.md'),
		media({ Title: 'B', origin_country: 'US', release_date: '1994-01-01', Duration: '200 minutes', watched: ['2026-03-02'] }, 'b.md'),
		media({ Title: 'C', release_date: '1995-01-01', watched: ['2026-03-02'] }, 'c.md'),
		{ ...media({ Title: 'D', origin_country: 'FR', watched: ['2026-03-07'] }, 'd.md'), isDateEstimated: true },
	];
	it('has countries, days and records', () => {
		const recap = computeRecap(items, 2026, () => []);
		expect(recap.countries.map(({ name, count }) => `${name}${count}`)).toEqual(['US2', 'FR1', 'GB1']);
		expect(recap.withoutCountry.map(({ title }) => title)).toEqual(['C']);
		// Too few to say anything
		expect(recap.weekdays).toEqual([]);
		expect(recap.busiestDay).toEqual({ date: '2026-03-02', count: 3 });
		expect([recap.longest?.title, recap.oldest?.title]).toEqual(['B', 'A']);
		expect(recap.decades.map(({ name }) => name)).toEqual(['1950', '1990']);
		expect(computeRecap([], 2026, () => [])).toMatchObject({ longest: null, oldest: null, busiestDay: null, countries: [] });
	});
	it('counts the days of the week once there are enough, without the notes written all at once', () => {
		const on = (date: string, count: number, isDateEstimated: boolean) => Array.from({ length: count }, (_, i) => ({ ...media({ watched: [date] }, `${date}${i}.md`), isDateEstimated }));
		const recap = computeRecap([...on('2026-03-02', 6, false), ...on('2026-03-07', 4, true), ...on('2026-03-04', 30, true)], 2026, () => []);
		expect(recap.weekdays).toEqual([6, 0, 0, 0, 0, 4, 0]);
		expect(recap.busiestDay?.count).toBe(6);
	});
	it('does not fit in a square', () => {
		expect(hasFormat('detailed', 'square')).toBe(false);
		expect(lookOf('recap', { recap: 'detailed', format: 'square' }).format).toBe('auto');
		expect(lookOf('recap', { recap: 'full', format: 'square' }).format).toBe('square');
	});
});
