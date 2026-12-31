import { expect, it } from 'vitest';
import { canShowStats, FEATURE_GROUPS, FEATURES, hasFeature, isStatsBlockShown, NOT_ESSENTIAL, setFeature, statsFeature, type Feature } from '../src/modules/screen/domain/features';
import { STATS_BLOCKS } from '../src/modules/screen/domain/order';

const without = (...hidden: Feature[]) => (feature: Feature) => hasFeature(hidden, feature);

it('gives every statistic a switch of its own', () => {
	for (const name of STATS_BLOCKS) {
		const feature = statsFeature(name);
		expect(FEATURES).toContain(feature);
		expect(isStatsBlockShown(name, without())).toBe(true);
		const shows = (other: Feature) => hasFeature(setFeature([], feature, false), other);
		expect(STATS_BLOCKS.filter(other => !isStatsBlockShown(other, shows))).toEqual([name]);
		// Still in the window, to be turned on again
		expect(canShowStats(name, shows)).toBe(true);
	}
});

it('keeps the biggest hits without the money on the sheet', () => {
	expect(isStatsBlockShown('boxOfficeHits', without('boxOffice'))).toBe(true);
	expect(hasFeature(['stats.boxOfficeHits'], 'boxOffice')).toBe(true);
});

it('follows what the sheet asks for and the rankings', () => {
	expect(canShowStats('writers', without('writers'))).toBe(false);
	expect(canShowStats('places', without('company'))).toBe(false);
	expect(STATS_BLOCKS.filter(name => canShowStats(name, without('rankings')))).toEqual(['goal', 'watchlistTime', 'memories', 'dayGrid', 'months', 'ratings', 'criteria', 'companions', 'places', 'littleFacts', 'surprises']);
	expect(NOT_ESSENTIAL).toContain('stats.studios');
	expect(NOT_ESSENTIAL).not.toContain('stats.genres');
});

it('keeps the groups short, the sheet aside', () => {
	for (const [name, features] of Object.entries(FEATURE_GROUPS)) if (name !== 'sheet') expect(features.length).toBeLessThan(15);
});
