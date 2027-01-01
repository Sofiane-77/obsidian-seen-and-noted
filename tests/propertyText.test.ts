import { describe, expect, it, vi } from 'vitest';
import { PROPERTIES } from '../src/modules/screen/domain/noteProperties';
import { propertyLabel, valueText } from '../src/modules/screen/ui/propertyText';

const language = vi.hoisted(() => ({ now: 'en' }));
vi.mock('obsidian', () => ({ getLanguage: () => language.now }));

describe('the properties in the windows that show changes', () => {
	it('have a readable name in each language', () => {
		language.now = 'en';
		expect(propertyLabel('watch_notes')).toBe('Opinions by viewing');
		for (const { name } of PROPERTIES) expect(propertyLabel(name)).not.toMatch(/_/);
		expect(propertyLabel('my_own')).toBe('my_own');
		language.now = 'en-GB';
		expect(propertyLabel('favorite')).toBe('Favourite');
		language.now = 'fr';
		expect(propertyLabel('watched')).toBe('Vu le');
	});
	it('show dates and ratings like everywhere else', () => {
		language.now = 'fr';
		expect(valueText('watched', ['2019-03-04', '2022-05-05'])).toBe('4 mars 2019, 5 mai 2022');
		expect(valueText('watch_notes', ['2019-03-04 · 4.5/5 · Vu le 2010-01-01, 3/5', '2022-05-05 · Bien'])).toBe('4 mars 2019 · 4,5 ★ · Vu le 2010-01-01, 3/5\n5 mai 2022 · Bien');
		expect(valueText('episode_dates', ['2020-01-05 · S1E1-3, S2E1'])).toBe('5 janv. 2020 · S1E1-3, S2E1');
		expect(valueText('earlier_runs', ['2025-01-03 → 2025-03-02 · S1E1-10 · 4/5'])).toBe('3 janv. 2025 → 2 mars 2025 · S1E1-10 · 4 ★');
		expect(valueText('TMDB ID', 329865)).toBe('329865');
		expect(valueText('release_date', 2016)).toBe('2016');
		expect(valueText('favorite', true)).toBe('Oui');
		expect(valueText('overview', '')).toBe('—');
	});
});
