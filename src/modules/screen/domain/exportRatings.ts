// What each site takes. A rating between two steps has to go one way or the other: the user chooses.
export const ROUNDINGS = ['nearest', 'up', 'down'] as const;
export type Rounding = typeof ROUNDINGS[number];

export interface RatingRule { outOf: 5 | 10; step: number }
export type RatedSite = 'letterboxd' | 'trakt' | 'simkl' | 'senscritique' | 'yamtrack';
export const RATING_RULES: Record<RatedSite, RatingRule> = {
	letterboxd: { outOf: 5, step: 0.5 },
	trakt: { outOf: 10, step: 1 },
	simkl: { outOf: 10, step: 1 },
	senscritique: { outOf: 10, step: 1 },
	yamtrack: { outOf: 10, step: 0.1 },
};

const tidy = (value: number) => Math.round(value * 1e6) / 1e6;
const stepsIn = (rating: number, { outOf, step }: RatingRule) => tidy(rating * outOf / 5 / step);

// From a rating out of 5 to the scale of the site
export function ratingFor(site: RatedSite, rating: number | null, rounding: Rounding): number | null {
	if (rating === null || rating <= 0) return null;
	const rule = RATING_RULES[site];
	const steps = stepsIn(rating, rule);
	// Less than a tenth: nobody wants to be asked
	const round = rule.step < 0.5 || rounding === 'nearest' ? Math.round : rounding === 'up' ? Math.ceil : Math.floor;
	const lowest = rule.outOf / 10;
	return tidy(Math.min(rule.outOf, Math.max(lowest, round(steps) * rule.step)));
}

// Whether the site cannot take it as it is
export function isBetweenSteps(site: RatedSite, rating: number | null): boolean {
	return rating !== null && rating > 0 && RATING_RULES[site].step >= 0.5 && !Number.isInteger(stepsIn(rating, RATING_RULES[site]));
}
