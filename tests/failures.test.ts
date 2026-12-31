import { describe, expect, it } from 'vitest';
import { failedTitles } from '../src/modules/screen/domain/failures';

const fail = (title: string, reason = 'No connection.') => ({ title, reason });

describe('titles that failed', () => {
	it('says a shared reason once', () => {
		expect(failedTitles([fail('Heat'), fail('Alien')])).toBe('Heat, Alien. No connection.');
		expect(failedTitles(['A', 'B', 'C', 'D', 'E', 'F'].map(title => fail(title)))).toBe('A, B, C, D, E… No connection.');
	});
	it('gives each its own reason when they differ, even past the ones shown', () => {
		expect(failedTitles([fail('Heat'), fail('Alien', 'Gone.')])).toBe('Heat (No connection.), Alien (Gone.)');
		expect(failedTitles([...['A', 'B', 'C', 'D', 'E'].map(title => fail(title)), fail('F', 'Gone.')])).toContain('A (No connection.)');
		expect(failedTitles([fail('Heat')])).toBe('Heat (No connection.)');
	});
});
