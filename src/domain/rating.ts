export const RATINGS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;
export type Rating = typeof RATINGS[number];

// A rating typed by hand, 3.7 for example, takes the words of the closest half star
export function closestRating(rating: number): Rating {
	return RATINGS[Math.min(RATINGS.length, Math.max(1, Math.round(rating * 2))) - 1] ?? 5;
}

// The words of the user, or the default ones
export function ratingMeaning(rating: number, custom: Record<string, string>, defaults: (rating: Rating) => string): string {
	const closest = closestRating(rating);
	return custom[closest]?.trim() || defaults(closest);
}
