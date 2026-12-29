import { afterEach, describe, expect, it } from 'vitest';
import { groupMedia, hasFilters, isSameView, NO_FILTERS, readFilters, readView } from '../src/domain/libraryView';
import { inOrder, STATS_BLOCKS } from '../src/domain/order';
import { useScale } from '../src/domain/rating';
import { media } from './helpers';

afterEach(() => useScale(() => 'five'));
const items = [
	media({ Title: 'A', release_date: '1995-01-01', Rating: 4.5, belongs_to_collection: 'Zorro', watched: ['2024-01-01', '2026-02-02'] }),
	media({ Title: 'B', release_date: '1991-01-01', Rating: 3, belongs_to_collection: 'Alien', watched: [] }),
	media({ Title: 'C', release_date: '', Rating: null, watched: ['2024-05-01'] }),
	media({ Title: 'D', release_date: '2010-01-01', Rating: 4.5, belongs_to_collection: 'Alien', watched: [] }),
];
const shape = (groups: ReturnType<typeof groupMedia>) => groups.map(({ value, items }) => [value, items.map(({ title }) => title).join('')]);

describe('groups of the library', () => {
	it('go from the newest or the best, without a value last', () => {
		expect(shape(groupMedia(items, 'decade'))).toEqual([[2010, 'D'], [1990, 'AB'], [null, 'C']]);
		expect(shape(groupMedia(items, 'release', true))).toEqual([[1991, 'B'], [1995, 'A'], [2010, 'D'], [null, 'C']]);
		expect(shape(groupMedia(items, 'watched'))).toEqual([[2026, 'A'], [2024, 'C'], [null, 'BD']]);
		expect(shape(groupMedia(items, 'rating'))).toEqual([[4.5, 'AD'], [3, 'B'], [null, 'C']]);
	});
	it('follow the scale of the ratings and the names', () => {
		useScale(() => 'ten');
		expect(shape(groupMedia(items, 'rating'))).toEqual([[9, 'AD'], [6, 'B'], [null, 'C']]);
		expect(shape(groupMedia(items, 'saga'))).toEqual([['Alien', 'BD'], [null, 'AC']]);
	});
});

describe('what the library remembers', () => {
	it('survives anything', () => {
		for (const broken of [null, undefined, 3, 'x', [], { type: 'Book', query: 4, favorites: 'yes' }]) expect(readFilters(broken)).toEqual(NO_FILTERS);
		expect(readFilters({ query: 'heat', type: 'Movie', favorites: true })).toEqual({ ...NO_FILTERS, query: 'heat', type: 'Movie', favorites: true });
	});
	it('knows when nothing is chosen', () => {
		expect(hasFilters({ ...NO_FILTERS, query: '  ' })).toBe(false);
		expect(hasFilters({ ...NO_FILTERS, rewatch: true })).toBe(true);
	});
	it('recognises a saved view', () => {
		const view = readView({ ...NO_FILTERS, name: 'Best', query: 'rating:>4', sort: 'rating', descending: true, group: 'saga' });
		expect(isSameView(view, { ...view, query: 'rating:>4 ' })).toBe(true);
		expect(isSameView(view, { ...view, descending: false })).toBe(false);
		expect(readView({ ...view, sort: 'x' as never, group: 'y' as never })).toMatchObject({ sort: 'watched', group: '' });
	});
});

it('puts the statistics in the order of the user', () => {
	expect(inOrder(STATS_BLOCKS, [])).toEqual([...STATS_BLOCKS]);
	expect(inOrder(STATS_BLOCKS, ['studios', ...STATS_BLOCKS.filter(name => name !== 'studios')])[0]).toBe('studios');
});
