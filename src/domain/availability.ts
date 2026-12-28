// Where a title of the watchlist can be streamed, as seen by the daily checks
export interface TitleState {
	checked: string;
	// Platform -> last day it had the title
	on: Record<string, string>;
	// Platform -> day the title arrived there
	news: Record<string, string>;
}

const DAY = 24 * 60 * 60 * 1000;
// The data sometimes loses a platform for a few days: coming back is not an arrival
const GAP = 7;
const NEWS_DURATION = 30;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

// The first check only learns where the title is: nothing has arrived yet
export function checkTitle(previous: TitleState | undefined, platforms: string[], today: string): TitleState {
	const on = { ...previous?.on };
	const news = { ...previous?.news };
	for (const name of platforms) {
		const last = on[name];
		// Still there at the last check, however old it is: nothing happened
		if (previous && last !== previous.checked && (last === undefined || daysBetween(last, today) > GAP)) news[name] = today;
		on[name] = today;
	}
	return { checked: today, on, news };
}

// Recent arrivals on the platforms of the user, still there at the last check
// The user can see several names as one: nothing has arrived when one of them was already there.
export function arrivals(state: TitleState, mine: string[], today: string, nameOf = (name: string) => name): { platforms: string[]; since: string } | null {
	const found = mine.flatMap(name => {
		const days = Object.keys(state.on).filter(other => nameOf(other) === name && state.on[other] === state.checked).map(other => state.news[other] ?? '').sort();
		const since = days[0];
		return since && daysBetween(since, today) <= NEWS_DURATION ? [{ name, since }] : [];
	});
	const since = found.map(({ since }) => since).sort().pop();
	return since ? { platforms: found.map(({ name }) => name), since } : null;
}
