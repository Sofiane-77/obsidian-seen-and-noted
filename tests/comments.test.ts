import { describe, expect, it } from 'vitest';
import { readImport } from '../src/modules/screen/domain/imports';
import { plainLines } from '../src/modules/screen/domain/importedTitle';
import { parseViewings, viewingProperties } from '../src/modules/screen/domain/viewings';

describe('the lines of a comment', () => {
	it.each([
		['<p>Un <b>grand</b> film.</p><p>Deux&nbsp;fois.</p>', 'Un grand film.\n\nDeux fois.'],
		['a<br>b<br/>c', 'a\nb\nc'], ['a\r\nb\n\n\n\nc', 'a\nb\n\nc'], ['<a\nhref="x">lien</a> 2 &lt; 3', 'lien 2 < 3'], ['', ''],
	])('are kept from %j', (html, text) => expect(plainLines(html)).toBe(text));

	it('stay in the note of a viewing', () => {
		const viewing = { date: '2026-12-20', rating: 4, comment: ' Un  film.\r\n\r\n\r\nÀ revoir · vite. ' };
		const properties = viewingProperties([viewing], {});
		expect(properties['watch_notes']).toEqual(['2026-12-20 · 4/5 · Un film.\n\nÀ revoir · vite.']);
		expect(viewingProperties(parseViewings(properties), properties)).toEqual(properties);
	});
	it('come from a file', () => {
		const { titles } = readImport([{ name: 'reviews.csv', text: 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2026-01-02,Heat,1995,x,4,,"Un\n\ndeux",,2026-01-01\n' }]);
		expect(titles[0]?.viewings[0]?.comment).toBe('Un\n\ndeux');
	});
});
