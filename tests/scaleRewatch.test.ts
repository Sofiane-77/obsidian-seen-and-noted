import { afterEach, describe, expect, it, vi } from 'vitest';
import { outOf, RATING_SCALES, useScale, type RatingScale } from '../src/modules/screen/domain/rating';
import { restartProperties, rewatched } from '../src/modules/screen/domain/restart';
import { parseSearch } from '../src/modules/screen/domain/search';
import { computeStats } from '../src/modules/screen/domain/stats';
import { formatRating, ratingText, t } from '../src/modules/screen/i18n';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const on = (scale: RatingScale) => useScale(() => scale);
afterEach(() => on('five'));

describe('rating scale', () => {
	it('shows the same rating out of 5 or out of 10', () => {
		expect([outOf(), formatRating(4.5), ratingText(4.5)]).toEqual([5, '4.5 ★', '4.5']);
		for (const scale of RATING_SCALES.filter(name => name !== 'five')) {
			on(scale);
			expect([outOf(), formatRating(4.5), ratingText(4.5)]).toEqual([10, '9/10', '9/10']);
			expect(t('stars', { rating: 9 })).toBe('9 out of 10');
		}
	});
	it('is the one of the search', () => {
		const good = media({ Rating: 4.5 });
		expect([parseSearch('rating:>4')(good), parseSearch('rating:>8')(good)]).toEqual([true, false]);
		on('ten');
		expect([parseSearch('rating:>8')(good), parseSearch('rating:9')(good), parseSearch('rating:>9')(good)]).toEqual([true, true, false]);
		expect(parseSearch('rating:<8')(media({ Rating: null }))).toBe(false);
	});
	it('does not touch what the note says', () => {
		on('number');
		expect(media({ Rating: 4.5 }).rating).toBe(4.5);
	});
});

describe('to rewatch', () => {
	it('is read and searched', () => {
		expect(media().isRewatch).toBe(false);
		const marked = media({ rewatch: true });
		expect(marked.isRewatch).toBe(true);
		expect([parseSearch('is:rewatch')(marked), parseSearch('is:rewatch')(media())]).toEqual([true, false]);
	});
	it('goes away with a new viewing, not with an old date', () => {
		expect(rewatched({ rewatch: true }, '2026-12-29', '2026-12-29')).toEqual({ rewatch: undefined });
		expect(rewatched({ rewatch: true }, '2019-05-01', '2026-12-29')).toEqual({});
		expect(rewatched({}, '2026-12-29', '2026-12-29')).toEqual({});
	});
	it('goes away when a show starts again', () => {
		const shows = restartProperties({ rewatch: true, seen_episodes: ['S1E1'] }, [{ season: 1, episodes: 1 }]);
		expect('rewatch' in shows && shows['rewatch'] === undefined).toBe(true);
		expect('rewatch' in restartProperties({ seen_episodes: ['S1E1'] }, [{ season: 1, episodes: 1 }])).toBe(false);
	});
});

describe('studios and box office', () => {
	const film = (id: number, more: Record<string, unknown>) => media({ 'TMDB ID': id, Title: `Film ${id}`, Status: 'Watched', watched: ['2026-01-01'], ...more });
	it('ranks the studios seen twice and the films that earned the most', () => {
		const stats = computeStats([
			film(1, { production_company: ['A24'], revenue: 100 }), film(2, { production_company: ['A24', 'Neon'], revenue: 900 }),
			film(3, { revenue: 0 }), media({ 'TMDB ID': 4, Status: 'Watchlist', watched: [], revenue: 5000 }),
		], null);
		expect(stats.studios.map(({ name, count }) => [name, count])).toEqual([['A24', 2]]);
		expect(stats.boxOffice.map(({ media: { title }, revenue }) => [title, revenue])).toEqual([['Film 2', 900], ['Film 1', 100]]);
	});
});
