export const RATINGS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;
export type Rating = typeof RATINGS[number];

// Notes always keep ratings out of 5. The scale is only how they are shown, typed and searched.
export const RATING_SCALES = ['five', 'ten', 'number', 'decimal'] as const;
export type RatingScale = typeof RATING_SCALES[number];
let scale: () => RatingScale = () => 'five';
export function useScale(read: () => RatingScale): void {
	scale = read;
}
export const ratingScale = () => scale();
export const outOf = () => scale() === 'five' ? 5 : 10;
// 4.5 is 9 out of 10
export const inScale = (rating: number) => Math.round(rating * outOf() / 5 * 1e6) / 1e6;
const between = (rating: number) => Math.min(5, Math.max(0.5, rating));
// An average, as the user could have given it: 8.7 with decimals, else the closest half star
export const givable = (rating: number) => between(scale() === 'decimal' ? Math.round(rating * 20) / 20 : Math.round(rating * 2) / 2);
// Up to three digits are kept in the notes: 8.75 out of 10 is 4.375
export const tidyRating = (rating: number) => between(Math.round(rating * 1000) / 1000);

// Out of 10, with a comma or a point: "8,7". Null: empty. Undefined: not a rating.
export function parseDecimal(text: string): number | null | undefined {
	const typed = text.trim();
	if (!typed) return null;
	const match = /^(\d{1,2}(?:[.,]\d+)?)(?:\s*\/\s*10)?$/.exec(typed);
	const value = match?.[1] ? Math.round(Number(match[1].replace(',', '.')) * 10) / 10 : 0;
	return value >= 1 && value <= 10 ? tidyRating(value / 2) : undefined;
}

// A rating typed by hand, 3.7 for example, takes the words of the closest half star
export function closestRating(rating: number): Rating {
	return RATINGS[Math.min(RATINGS.length, Math.max(1, Math.round(rating * 2))) - 1] ?? 5;
}

// The words of the user, or the default ones
export function ratingMeaning(rating: number, custom: Record<string, string>, defaults: (rating: Rating) => string): string {
	const closest = closestRating(rating);
	return custom[closest]?.trim() || defaults(closest);
}
