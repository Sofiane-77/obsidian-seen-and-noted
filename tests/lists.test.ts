import { describe, expect, it } from 'vitest';
import { moveItem, parseItems, writeItems } from '../src/modules/screen/domain/lists';
import { parseWidget } from '../src/modules/screen/domain/widget';

const note = `---
seen-and-noted: list
tags:
- "[[Not a title]]"
---
Intro [[Heat]]

1. [[Heat (TMDB-M949)|Heat]] — the best heist
   - seen twice
2. [Se7en](Films/Se7en%20(1).md)
3. [Ran](<Films/Ran (1985).md>)

- a line without a link
- [site](https://example.com)
\`\`\`
- [[Code]]
\`\`\`
End
`;

describe('lists', () => {
	it('finds the titles only', () => {
		const items = parseItems(note);
		expect(items.map(({ name, comment }) => [name, comment])).toEqual([['Heat', 'the best heist'], ['Se7en', ''], ['Ran', '']]);
		expect(items[0]).toMatchObject({ link: 'Heat (TMDB-M949)', below: ['   - seen twice'] });
		expect(items[1]?.link).toBe('Films/Se7en (1).md');
		expect(items[2]?.link).toBe('Films/Ran (1985).md');
	});
	it('writes the same note back', () => {
		expect(writeItems(note, parseItems(note), true)).toBe(note);
	});
	it('moves a title with its comment, and nothing else', () => {
		const moved = writeItems(note, moveItem(parseItems(note), 0, 2), true);
		expect(moved).toContain('3. [[Heat (TMDB-M949)|Heat]] — the best heist\n   - seen twice\n\n- a line without a link');
		const lines = (text: string) => text.replace(/^\d\. /gm, '').split('\n').sort();
		expect(lines(moved)).toEqual(lines(note));
	});
	it('adds, removes and changes the numbers', () => {
		const items = parseItems(note);
		expect(writeItems(note, [...items, { text: '[[New]]', below: [] }], true)).toContain('3. [Ran](<Films/Ran (1985).md>)\n4. [[New]]\n\n- a line');
		expect(writeItems(note, items.slice(1), true)).toContain('Intro [[Heat]]\n\n1. [Se7en]');
		expect(writeItems(note, items, false)).toContain('\n- [Ran]');
		expect(writeItems(note, [], true)).toContain('Intro [[Heat]]\n\n\n- a line');
		expect(writeItems('---\na: 1\n---\n', [{ text: '[[A]]', below: [] }], false)).toBe('---\na: 1\n---\n\n- [[A]]\n');
		expect(writeItems('a\r\n', [{ text: '[[A]]', below: [] }], true)).toBe('a\r\n\r\n1. [[A]]\r\n');
	});
	it('can be shown in a note', () => {
		expect(parseWidget('list: Top 10\nlimit: 3')).toMatchObject({ list: 'Top 10', isSorted: false, limit: 3, unknown: [] });
		expect(parseWidget('liste: [[Top 10]]\ntri: note')).toMatchObject({ list: 'Top 10', isSorted: true, sort: 'rating' });
	});
});
