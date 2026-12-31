import { describe, expect, it } from 'vitest';
import { computeRecap, countUndated } from '../src/modules/screen/domain/recap';
import { parseViewings } from '../src/modules/screen/domain/viewings';
import { media } from './helpers';

describe('year in review', () => {
	const seen = media({ Title: 'A', Rating: 3, Duration: '100 minutes', watched: ['2025-01-01', '2026-02-01', '2026-03-01'] });
	const best = media({ Title: 'B', Rating: 5, 'Avg vote': 7, watched: ['2026-02-02'] });
	const other = media({ Title: 'C', Rating: 5, 'Avg vote': 8, watched: ['2025-02-02'] });
	const undated = media({ Title: 'D' });
	const items = [seen, best, other, undated, media({ Status: 'Watchlist' })];
	it('only counts the year, and what was seen again', () => {
		const recap = computeRecap(items, 2026, () => []);
		expect(recap).toMatchObject({ movies: 2, minutes: 200, rewatches: 2 });
		expect(recap.months.slice(0, 4)).toEqual([0, 2, 1, 0]);
		expect(recap.favourites.map(({ media: { title } }) => title)).toEqual(['B', 'A']);
	});
	it('uses the rating given that year', () => {
		const notes = () => parseViewings({ watched: ['2025-01-01', '2026-02-01'], watch_notes: ['2025-01-01 · 1/5', '2026-02-01 · 4.5/5'] });
		expect(computeRecap([seen], 2026, notes).favourites[0]?.rating).toBe(4.5);
		expect(computeRecap([seen], 2025, notes).favourites[0]?.rating).toBe(1);
	});
	it('counts the titles without a date', () => {
		expect(countUndated(items)).toBe(1);
		expect(computeRecap([], 2026, () => [])).toMatchObject({ movies: 0, favourites: [], actor: null });
	});
});
