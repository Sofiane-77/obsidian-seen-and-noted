import { describe, expect, it } from 'vitest';
import { episodesAround } from '../src/modules/screen/domain/episodes';
import { FEATURES, NOT_ESSENTIAL, presetOf } from '../src/modules/screen/domain/features';
import { menuStatuses } from '../src/modules/screen/domain/media';
import { PHONE_SHEET_BLOCKS, SHEET_BLOCKS } from '../src/modules/screen/domain/order';
import { inOrder } from '../src/modules/screen/domain/inOrder';

describe('ready-made sets of features', () => {
	it('knows which one is in use', () => {
		expect(presetOf([])).toBe('all');
		expect(presetOf([...NOT_ESSENTIAL].reverse())).toBe('essential');
		expect(presetOf(['games'])).toBe('own');
		expect(presetOf(NOT_ESSENTIAL.slice(1))).toBe('own');
		expect(presetOf(FEATURES)).toBe('own');
	});
	it('ignores a feature that is gone', () => expect(presetOf(['old-one'])).toBe('all'));
});

describe('statuses of the quick menu', () => {
	it('leaves out the ones made for shows, for a film', () => {
		expect(menuStatuses([], { type: 'Movie', statusText: 'Watched' })).toEqual(['Watched', 'Watchlist', 'In Progress', 'Incomplete']);
		expect(menuStatuses([], { type: 'Series', statusText: 'Watched' })).toHaveLength(6);
	});
	it('keeps the one the film has', () => {
		expect(menuStatuses([], { type: 'Movie', statusText: 'Paused' })).toContain('Paused');
		expect(menuStatuses(['Complete'], { type: 'Movie', statusText: 'Complete' })).toContain('Complete');
		expect(menuStatuses([], { type: 'Movie', statusText: 'À revoir' })).toContain('À revoir');
	});
});

describe('long seasons', () => {
	it('shows what is around the next episode', () => {
		expect(episodesAround(24, 12)).toEqual({ from: 10, to: 18 });
		expect(episodesAround(24, 0)).toEqual({ from: 0, to: 8 });
		expect(episodesAround(24, 23)).toEqual({ from: 16, to: 24 });
	});
	it('shows a short or finished one whole', () => {
		expect(episodesAround(10, 4)).toBeNull();
		expect(episodesAround(24, -1)).toBeNull();
	});
});

it('keeps the order chosen for the sheet', () => {
	expect(inOrder(SHEET_BLOCKS, [])[0]).toBe('episodes');
	const own = ['opinion', 'fields', 'mentions', 'overview', 'about', 'episodes', 'cast', 'saga', 'facts', 'similar', 'comments'];
	expect(inOrder(SHEET_BLOCKS, own)).toEqual(own);
});

it('puts the opinion before the seasons on a phone, unless another order was chosen', () => {
	expect(inOrder(PHONE_SHEET_BLOCKS, []).slice(0, 2)).toEqual(['opinion', 'episodes']);
	expect([...PHONE_SHEET_BLOCKS].sort()).toEqual([...SHEET_BLOCKS].sort());
	expect(inOrder(PHONE_SHEET_BLOCKS, SHEET_BLOCKS)).toEqual([...SHEET_BLOCKS]);
});
