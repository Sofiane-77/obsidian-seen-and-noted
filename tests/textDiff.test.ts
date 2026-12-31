import { describe, expect, it } from 'vitest';
import { piecesOf } from '../src/modules/screen/domain/textDiff';

const marked = (text: string, other: string) => piecesOf(text, other).map(({ text, isOwn }) => isOwn ? `[${text}]` : text).join('');

describe('what differs between two versions', () => {
	it('marks the words the other one lacks', () => {
		expect(marked('Seen at the Rex with Ana', 'Seen at the Rex, room 2')).toBe('Seen at the Rex [with Ana]');
		expect(marked('Seen at the Rex, room 2', 'Seen at the Rex with Ana')).toBe('Seen at the Rex[, room 2]');
		expect(marked('At the Rex and Paul, we loved it.', 'At the Rex, room 2, first row.')).toBe('At the Rex [and Paul, we loved it.]');
		expect(marked('one two three four', 'one three four')).toBe('one [two] three four');
	});
	it('keeps the text as it is', () => {
		const text = 'A  first\nline\n\n- and a list ';
		expect(piecesOf(text, 'A line, and a list').map(piece => piece.text).join('')).toBe(text);
	});
	it('marks nothing when all is different or all is the same', () => {
		expect(marked('joy', 'sad')).toBe('joy');
		expect(marked('joy, always', 'sad, never')).toBe('joy, always');
		expect(marked('same text', 'same  text')).toBe('same text');
	});
	it('stays quick with long texts', () => {
		const long = Array.from({ length: 6000 }, (_, i) => `w${i * 7 % 1000}`).join(' ');
		const start = performance.now();
		piecesOf(`${long} a`, `b ${long.split(' ').reverse().join(' ')}`);
		expect(performance.now() - start).toBeLessThan(500);
	});
});
