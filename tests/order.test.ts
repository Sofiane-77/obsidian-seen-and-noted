import { expect, it } from 'vitest';
import { move } from '../src/modules/screen/domain/order';
import { inOrder } from '../src/modules/screen/domain/inOrder';

const all = ['a', 'b', 'c', 'd'] as const;
const every = () => true;

it('keeps the usual order until the user changes it', () => {
	expect(inOrder(all, [])).toEqual(['a', 'b', 'c', 'd']);
	expect(inOrder(all, ['d', 'a', 'b', 'c'])).toEqual(['d', 'a', 'b', 'c']);
});

it('finds a place for what is new and forgets what is gone or repeated', () => {
	expect(inOrder(all, ['d', 'gone', 'b', 'a', 'b'])).toEqual(['d', 'b', 'c', 'a']);
	expect(inOrder(all, ['c', 'b'])).toEqual(['a', 'c', 'd', 'b']);
});

it('moves one place at a time, over the hidden ones', () => {
	expect(move(all, 'c', -1, every)).toEqual(['a', 'c', 'b', 'd']);
	expect(move(all, 'c', -1, name => name !== 'b')).toEqual(['c', 'b', 'a', 'd']);
	expect(move(all, 'a', -1, every)).toEqual([...all]);
	expect(move(all, 'd', 1, every)).toEqual([...all]);
});
