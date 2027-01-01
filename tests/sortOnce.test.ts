import { describe, expect, it, vi } from 'vitest';
import type { Media } from '../src/modules/screen/domain/media';
import { sortMedia } from '../src/modules/screen/domain/sort';
import { normalize } from '../src/modules/screen/domain/text';

describe('what a large library does not repeat', () => {
	it('reads what it sorts on once for each title', () => {
		const items = Array.from({ length: 100 }, (_, i) => ({ path: `${i}.md`, title: `T${i}` })) as Media[];
		const addedAt = vi.fn((media: Media) => Number(media.path.slice(0, -3)));
		expect(sortMedia(items, 'added', true, addedAt)[0]?.title).toBe('T99');
		expect(addedAt).toHaveBeenCalledTimes(100);
	});

	it('compares names with and without accents the same way', () => {
		expect(normalize('The L Word: 2')).toBe('the l word: 2');
		expect(normalize('L’ÉTÉ Brûlant')).toBe("l'ete brulant");
		expect(normalize('L‘été\n')).toBe("l'ete\n");
	});
});
