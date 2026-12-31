import { expect, it } from 'vitest';
import { hasOwnRating, keepRating, parseViewings } from '../src/modules/screen/domain/viewings';

it('asks for the rating of a day from the second viewing on', () => {
	const shown = (watched: string[], watch_notes: string[] = []) => {
		const viewings = parseViewings({ watched, watch_notes });
		return viewings.map(viewing => hasOwnRating(viewing, viewings));
	};
	expect(shown(['2026-01-07'])).toEqual([false]);
	expect(shown(['2026-01-07'], ['2026-01-07 · 4/5'])).toEqual([true]);
	expect(shown(['2015-03-12', '2026-01-07'])).toEqual([true, true]);
});

it('keeps what the user thought the time before', () => {
	const kept = (watch_notes: string[], next: string, rating: number | null) => keepRating(parseViewings({ watched: ['2015-03-12', '2020-05-01'], watch_notes }), next, rating).map(viewing => viewing.rating);
	expect(kept([], '2026-01-07', 5)).toEqual([null, 5]);
	expect(kept(['2020-05-01 · 4/5'], '2026-01-07', 5)).toEqual([null, 4]);
	expect(kept([], '2018-01-01', 5)).toEqual([null, null]);
	for (const rating of [null, 0]) expect(kept([], '2026-01-07', rating)).toEqual([null, null]);
	expect(kept([], '2026-01-07', 4.35)).toEqual([null, 4.35]);
	expect(keepRating([], '2026-01-07', 5)).toEqual([]);
});
