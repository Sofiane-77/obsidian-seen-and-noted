import { expect, it } from 'vitest';
import { replaceQuote } from '../src/modules/screen/domain/media';

it('corrects a quote in its place', () => {
	expect(replaceQuote(['A', 'B', 'C'], 'B', 'b')).toEqual(['A', 'b', 'C']);
});

it('keeps one of two quotes that became the same', () => {
	expect(replaceQuote(['A', 'B'], 'B', 'A')).toEqual(['A']);
});

it('does not lose a correction when the quote left the note', () => {
	expect(replaceQuote(['A'], 'B', 'b')).toEqual(['A', 'b']);
});
