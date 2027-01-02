// The viewings an account has of a movie or of an episode, next to the ones of the note.
// The day of each one, empty when the site has none.
export type Plays = Record<string, string[]>;
// A movie has no episode to name
export const MOVIE = '';

const DAY = 86_400_000;
const distance = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b));
// A day apart: another time zone or a movie that ended after midnight
export const isNear = (day: string, other: string) => distance(day, other) <= DAY;

// there: empty when the site has no day
export interface Doubt { day: string; there: string }

// missing: viewings that the account does not have. doubtful: the day differs from one that is there, it can be the same
// viewing with its day corrected, to an earlier or a later one. Only a viewing more than the account has is surely new.
// times: how many the note has, with the ones without a day.
export function compareViewings(dates: readonly string[], times: number, plays: readonly string[]): { missing: string[]; doubtful: Doubt[] } {
	const free = [...plays];
	const take = (isIt: (day: string) => boolean) => {
		const place = free.findIndex(isIt);
		if (place >= 0) free.splice(place, 1);
		return place >= 0;
	};
	let rest = dates.filter(date => !take(day => day === date));
	rest = rest.filter(date => !take(day => day !== '' && isNear(date, day)) && !plays.some(day => day !== '' && isNear(date, day)));
	free.sort();
	// The ones without a day here are there too, whatever the day
	for (let i = dates.length; i < times; i++) free.shift();

	const doubtful: Doubt[] = [];
	// The ones with a day first: they say more
	for (const day of free.reverse()) {
		const [found] = [...rest].sort((a, b) => day ? distance(a, day) - distance(b, day) : a.localeCompare(b));
		if (found === undefined) continue;
		doubtful.push({ day: found, there: day });
		rest = rest.filter(date => date !== found);
	}
	return { missing: rest, doubtful };
}
