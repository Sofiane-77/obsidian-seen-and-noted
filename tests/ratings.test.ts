import { afterEach, describe, expect, it, vi } from 'vitest';
import { challengePool } from '../src/modules/screen/domain/bingo';
import { parseCsv } from '../src/modules/screen/domain/csv';
import { episodeNoteProperties, parseEpisodeNotes } from '../src/modules/screen/domain/episodeNotes';
import { fullExport, letterboxdFilms } from '../src/modules/screen/domain/export';
import { ratingFor } from '../src/modules/screen/domain/exportRatings';
import { hasFeature, missingFor } from '../src/modules/screen/domain/features';
import { toRating } from '../src/modules/screen/domain/importedTitle';
import { groupMedia } from '../src/modules/screen/domain/libraryView';
import { givable, parseDecimal, useScale, type RatingScale } from '../src/modules/screen/domain/rating';
import { formatRun, parseRun } from '../src/modules/screen/domain/runs';
import { parseSearch } from '../src/modules/screen/domain/search';
import { sensCritiqueFile, simklFile, toRound, traktFile, yamtrackFile, type TitleToSend } from '../src/modules/screen/domain/siteExports';
import { parseViewings, viewingProperties } from '../src/modules/screen/domain/viewings';
import { formatRating } from '../src/modules/screen/i18n';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const on = (scale: RatingScale) => useScale(() => scale);
afterEach(() => on('five'));

describe('decimal ratings', () => {
	it('are typed with a comma or a point', () => {
		expect(['8,7', '8.7', ' 8.7 / 10', '10', '8.66', ''].map(parseDecimal)).toEqual([4.35, 4.35, 4.35, 5, 4.35, null]);
		for (const wrong of ['0', '0.9', '10.1', '87', '-3', 'good', '8,', '1e1']) expect(parseDecimal(wrong)).toBeUndefined();
	});
	it('come back the same, for every tenth', () => {
		on('decimal');
		for (let tenth = 10; tenth <= 100; tenth++) {
			const rating = parseDecimal(String(tenth / 10)) ?? 0;
			expect(formatRating(rating)).toBe(`${tenth / 10}/10`);
			expect(parseSearch(`rating:${tenth / 10}`)(media({ Rating: rating }))).toBe(true);
			expect(parseViewings(viewingProperties([{ date: '2026-01-01', rating, comment: 'Good' }], {}))[0]).toMatchObject({ rating, comment: 'Good' });
			expect(parseEpisodeNotes(episodeNoteProperties({}, [{ season: 1, number: 2, rating, comment: '' }])['episode_notes']).get('S1E2')?.rating).toBe(rating);
			expect(parseRun(formatRun({ from: null, to: null, episodes: new Map([[1, new Set([1])]]), rating }))?.rating).toBe(rating);
			expect(ratingFor('yamtrack', rating, 'down')).toBe(tenth / 10);
		}
	});
	it('are proposed for an average', () => {
		expect(givable(4.3333)).toBe(4.5);
		on('decimal');
		expect(givable(4.3333)).toBe(4.35);
	});
	it('are grouped with the closest whole rating', () => {
		on('decimal');
		const groups = groupMedia([media({ Rating: 4.35 }), media({ Rating: 4.5 }), media({ Rating: 4.2 })], 'rating');
		expect(groups.map(({ value, items }) => [value, items.length])).toEqual([[9, 2], [8, 1]]);
	});
});

it('imports the rating as it is', () => {
	expect([toRating('8.7', 10), toRating(87, 100), toRating('8,75', 10), toRating(4.5, 5), toRating(0.1, 10), toRating(0, 10)]).toEqual([4.35, 4.35, 4.375, 4.5, 0.5, null]);
});

describe('export of ratings', () => {
	const title = (rating: number, values = {}, viewings: TitleToSend['viewings'] = []): TitleToSend => ({ media: media({ Rating: rating, ...values }), viewings, seen: new Map() });

	it('rounds the way the user wants', () => {
		const all = (rating: number) => (['nearest', 'up', 'down'] as const).map(rounding => [ratingFor('trakt', rating, rounding), ratingFor('letterboxd', rating, rounding)]);
		expect(all(4.35)).toEqual([[9, 4.5], [9, 4.5], [8, 4]]);
		expect(all(4.1)).toEqual([[8, 4], [9, 4.5], [8, 4]]);
		// Nothing to round
		expect(all(4.5)).toEqual([[9, 4.5], [9, 4.5], [9, 4.5]]);
		expect(all(0.1)).toEqual([[1, 0.5], [1, 0.5], [1, 0.5]]);
		expect(ratingFor('trakt', null, 'up')).toBeNull();
	});
	it('writes what each site takes', () => {
		const titles = [title(4.35)];
		const cell = (text: string, name: string) => parseCsv(text)[0]?.[name];
		expect(cell(letterboxdFilms(titles, false, 'down'), 'Rating')).toBe('4');
		expect(cell(traktFile(titles, '2026-01-01', 'down'), 'rating')).toBe('8');
		expect(cell(simklFile(titles), 'Rating')).toBe('9');
		expect(cell(sensCritiqueFile(titles, 'up'), 'rating')).toBe('9');
		expect(cell(yamtrackFile(titles, 'up'), 'score')).toBe('8.7');
		expect(cell(fullExport(titles).replace('\uFEFF', ''), 'Rating')).toBe('4.35');
	});
	it('only asks when a site cannot take a rating', () => {
		const film = title(4.35);
		const show = title(4.35, { Type: 'Series', Status: 'Complete' });
		expect(toRound([title(4.5), film, show], ['letterboxd', 'trakt', 'yamtrack']).map(({ title, sites }) => [title.media.type, sites])).toEqual([['Movie', ['letterboxd', 'trakt']], ['Series', ['trakt']]]);
		expect(toRound([film], ['yamtrack'])).toEqual([]);
		expect(toRound([title(4.5)], ['letterboxd', 'trakt', 'simkl', 'senscritique'])).toEqual([]);
		expect(toRound([title(4.35, { Status: 'Watchlist' })], ['letterboxd', 'senscritique'])).toEqual([]);
	});
	it('looks at the viewings for Letterboxd, the only one that takes them', () => {
		const film = title(4, {}, [{ date: '2025-01-01', rating: 3.7, comment: '' }, { date: '2026-01-01', rating: null, comment: '' }]);
		expect(toRound([film], ['letterboxd', 'trakt'])).toMatchObject([{ rating: 3.7, sites: ['letterboxd'] }]);
	});
});

describe('without ratings', () => {
	it('turns off what needs them', () => {
		for (const feature of ['rateQueue', 'rerate', 'meanings', 'surprises', 'stats.ratings'] as const) expect(hasFeature(['ratings'], feature)).toBe(false);
		expect(hasFeature(['ratings'], 'stats.months')).toBe(true);
		expect([missingFor(['ratings'], 'surprises'), missingFor(['statistics', 'ratings'], 'surprises'), missingFor([], 'surprises')]).toEqual(['ratings', 'statistics', undefined]);
	});
	it('has no challenge about them', () => {
		expect(challengePool([], [], false)).toContain('loved');
		expect(challengePool([], [], false, Math.random, false)).not.toContain('loved');
	});
});
