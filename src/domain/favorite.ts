import { shuffle } from './games';

// The winner stays where it is, and the next titles take the places of the others
export interface Match<T> { shown: T[]; waiting: T[] }

export const draw = <T>(titles: readonly T[], count: number, random = Math.random): T[] => shuffle(titles, random).slice(0, count);

export function startMatch<T>(titles: readonly T[], atOnce = 2): Match<T> | null {
	return titles.length < 2 ? null : { shown: titles.slice(0, atOnce), waiting: titles.slice(atOnce) };
}

// Each choice removes all the titles shown but one
export const matchCount = (titles: number, atOnce: number): number => Math.ceil((titles - 1) / (atOnce - 1));

// The next match, or the favourite when nobody is left to challenge it
export function keep<T>({ shown, waiting }: Match<T>, winner: number): { match: Match<T> } | { favorite: T } | null {
	const favorite = shown[winner];
	if (favorite === undefined) return null;
	if (waiting.length === 0) return { favorite };
	const next = [...waiting];
	return { match: { shown: shown.flatMap((title, i) => i === winner ? [title] : next.splice(0, 1)), waiting: next } };
}
