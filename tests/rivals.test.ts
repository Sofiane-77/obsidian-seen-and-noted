import { describe, expect, it } from 'vitest';
import { isCheckDue } from '../src/modules/screen/domain/schedule';
import { parseSearch } from '../src/modules/screen/domain/search';
import { splitYear, TmdbClient } from '../src/modules/screen/providers/tmdb';
import { media } from './helpers';

// Problems reported by the users of other trackers
describe('problems of other trackers', () => {
	it('reads a year after a title', () => {
		expect(splitYear('Superman 1978')).toEqual({ title: 'Superman', year: '1978' });
		expect(splitYear('Teenage Mutant Ninja Turtles (2003)')).toEqual({ title: 'Teenage Mutant Ninja Turtles', year: '2003' });
		expect([splitYear('1984'), splitYear('Superman'), splitYear('Apollo 13'), splitYear('Room 9999')]).toEqual([null, null, null, null]);
	});
	it('finds the old one of two films with the same name', async () => {
		const urls: string[] = [];
		const client = new TmdbClient(async url => {
			urls.push(url);
			const results = url.includes('/multi') ? [{ id: 1, media_type: 'movie', title: 'A' }, { id: 9, media_type: 'person', name: 'B' }] : url.includes('/movie') ? [{ id: 1, title: 'A' }, { id: 2, title: 'Superman', release_date: '1978-12-13' }] : [{ id: 2, name: 'Superman' }];
			return { status: 200, headers: {}, json: { results } };
		}, () => ({ apiKey: 'k', language: 'fr-FR' }));
		expect((await client.search('Superman 1978')).map(({ type, id }) => `${type}-${id}`)).toEqual(['Movie-2', 'Movie-1', 'Series-2']);
		expect(urls.some(url => url.includes('/search/tv') && url.includes('first_air_date_year=1978'))).toBe(true);
		urls.length = 0;
		await client.search('Superman');
		expect(urls).toHaveLength(1);
	});
	it('looks at the shows that had ended once a week', () => {
		expect([isCheckDue('', '2026-12-27'), isCheckDue('2026-12-20', '2026-12-27'), isCheckDue('2026-12-21', '2026-12-27'), isCheckDue('2027-02-01', '2026-12-27')]).toEqual([true, true, false, true]);
	});
	it('searches before and after a date', () => {
		const film = media({ watched: ['2025-03-31', '2026-05-02'] });
		const matches = (query: string) => parseSearch(query)(film);
		expect(['watched:>=2026', 'watched:>2026-04', 'vu:<2025-04-01', 'watched:<=2025-03'].map(matches)).toEqual([true, true, true, true]);
		expect(['watched:>2026', 'watched:<2025-03', 'watched:>2026-05'].map(matches)).toEqual([false, false, false]);
	});
});
