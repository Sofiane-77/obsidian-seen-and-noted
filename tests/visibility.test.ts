import { expect, it } from 'vitest';
import { FEATURES, hasFeature, NOT_ESSENTIAL, setFeature } from '../src/modules/screen/domain/features';
import { DEFAULT_SETTINGS } from '../src/modules/screen/settings';

it('shows everything by default, also features added later', () => {
	expect(FEATURES.every(feature => hasFeature(DEFAULT_SETTINGS.hiddenFeatures, feature))).toBe(true);
	expect(new Set(FEATURES).size).toBe(FEATURES.length);
});

it('hides and shows a feature, with the ones that need it', () => {
	const hidden = setFeature(setFeature([], 'lists', false), 'lists', false);
	expect(hidden).toEqual(['lists']);
	expect([hasFeature(hidden, 'lists'), hasFeature(hidden, 'duel'), hasFeature(hidden, 'recap')]).toEqual([false, false, true]);
	// The choice made for duels is not lost
	expect(hasFeature(setFeature(hidden, 'lists', true), 'duel')).toBe(true);
	expect(hasFeature(setFeature(['lists', 'duel'], 'lists', true), 'duel')).toBe(false);
	expect(hasFeature(NOT_ESSENTIAL, 'statistics')).toBe(true);
});
