import { expect, it } from 'vitest';
import { draw, keep, matchCount, startMatch } from '../src/modules/screen/domain/favorite';

it('keeps the winner in its place and changes the other one', () => {
	const match = startMatch(['a', 'b', 'c', 'd']);
	if (!match) throw new Error('No match');
	expect(keep(match, 0)).toEqual({ match: { shown: ['a', 'c'], waiting: ['d'] } });
	expect(keep(match, 1)).toEqual({ match: { shown: ['c', 'b'], waiting: ['d'] } });
	expect(keep({ shown: ['a', 'd'], waiting: [] }, 1)).toEqual({ favorite: 'd' });
	expect(keep(match, 2)).toBeNull();
	expect(startMatch(['a'])).toBeNull();
});

it('shows fewer titles at the end when several are shown at once', () => {
	expect(keep({ shown: ['a', 'b', 'c', 'd'], waiting: ['e'] }, 2)).toEqual({ match: { shown: ['e', 'c'], waiting: [] } });
});

it.each([[16, 2, 15], [16, 3, 8], [16, 4, 5], [2, 4, 1], [5, 4, 2]])('finds the best of %i, %i at once, in %i choices', (count, atOnce, expected) => {
	const titles = draw(Array.from({ length: 40 }, (_, i) => i), count);
	expect(new Set(titles).size).toBe(count);
	let match = startMatch(titles, atOnce);
	let choices = 0;
	let favorite = -1;
	while (match) {
		choices++;
		const result = keep(match, match.shown.indexOf(Math.max(...match.shown)));
		match = result && 'match' in result ? result.match : null;
		if (result && 'favorite' in result) favorite = result.favorite;
	}
	expect([choices, matchCount(count, atOnce), favorite]).toEqual([expected, expected, Math.max(...titles)]);
});
