import { describe, expect, it, vi } from 'vitest';
import { computeRecap } from '../src/modules/screen/domain/recap';
import { chosenTitle } from '../src/modules/screen/domain/yearTitle';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const on = (date: string, count: number, fields: Record<string, unknown> = {}, isDateEstimated = false) =>
	Array.from({ length: count }, (_, i) => ({ ...media({ watched: [date], ...fields }, `${date}${JSON.stringify(fields)}${i}.md`), isDateEstimated }));
const recapOf = (...groups: ReturnType<typeof on>[]) => computeRecap(groups.flat(), 2026, () => []);
const namesOf = (...groups: ReturnType<typeof on>[]) => recapOf(...groups).yearTitles.map(({ name }) => name);
// 2026-07-03 is a Friday, the day before a Thursday
const [FRIDAY, THURSDAY] = ['2026-07-03', '2026-07-02'];

describe('the title of the year', () => {
	it('only says what is true, the most striking first', () => {
		expect(namesOf(on(FRIDAY, 7), on(THURSDAY, 3))).toEqual(['weekends']);
		expect(namesOf(on(FRIDAY, 5), on(THURSDAY, 5))).toEqual([]);
		expect(namesOf(on(FRIDAY, 2), on(THURSDAY, 8))).toEqual(['week']);
		expect(namesOf(on(FRIDAY, 7), on(THURSDAY, 3, { release_date: '1960-01-01' }), on(THURSDAY, 9, { release_date: '1970-01-01' }))).toEqual(['classics']);
		expect(namesOf(on(FRIDAY, 5, { release_date: '2025-01-01' }), on(THURSDAY, 5, { release_date: '2026-01-01' }))).toEqual(['recent']);
	});
	it('gives the name or the number that goes with it', () => {
		const { yearTitles } = recapOf(on(FRIDAY, 55, { Genre: 'Drama' }), on(THURSDAY, 55));
		expect(yearTitles).toEqual([{ name: 'many', value: '100' }]);
		expect(recapOf(on(FRIDAY, 5, { Genre: 'Drama' }), on(THURSDAY, 5, { Genre: 'War, Drama' })).yearTitles[0]).toMatchObject({ name: 'genre' });
	});
	it('says nothing with few viewings', () => {
		expect(namesOf(on(FRIDAY, 9))).toEqual([]);
	});
	it('is never chosen alone when most dates come from notes written all at once', () => {
		const recap = recapOf(on(FRIDAY, 120, {}, true));
		expect(recap.yearTitles.map(({ name }) => name)).toEqual(['many']);
		expect(chosenTitle(recap, undefined)).toBeNull();
		expect(chosenTitle(recap, { pick: 'many', own: '' })).toEqual({ name: 'many', value: '100' });
	});
	it('follows the choice of the user, as long as it is true', () => {
		const recap = recapOf(on(FRIDAY, 120));
		expect(chosenTitle(recap, undefined)).toMatchObject({ name: 'weekends' });
		expect(chosenTitle(recap, { pick: 'many', own: 'Mine' })).toMatchObject({ name: 'many' });
		expect(chosenTitle(recap, { pick: 'shows', own: 'Mine' })).toMatchObject({ name: 'weekends' });
		expect(chosenTitle(recap, { pick: 'own', own: ' Mine ' })).toBe('Mine');
		expect(chosenTitle(recap, { pick: 'own', own: ' ' })).toBeNull();
	});
});
