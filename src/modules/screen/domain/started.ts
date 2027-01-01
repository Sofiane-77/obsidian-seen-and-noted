import { parseDate } from './dates';
import { meaningOf, WATCHED_STATUSES } from './media';
import { type Frontmatter } from './frontmatter';

// The day a movie in progress was started. Once it is finished, the day goes to its viewing.
export const NO_START = { started: undefined };

export const startOf = (current: Frontmatter): string | null => parseDate(current['started']);

// Put on pause then resumed, it keeps its first day
export function startOnStatus(current: Frontmatter, chosen: string, today: string, isOn: boolean): Frontmatter {
	const status = meaningOf(chosen);
	if (status === 'In Progress') return isOn && !startOf(current) ? { started: today } : {};
	// Taken back, or finished the same day: nothing is in progress any more
	return isOn && ['Watchlist', ...WATCHED_STATUSES].includes(status) && 'started' in current ? NO_START : {};
}

// Started on an earlier day and now marked as watched: it was finished on that day.
// On the same day, it may only be a status chosen by mistake.
export function isFinished(current: Frontmatter, from: string, to: string, date: string): boolean {
	const started = startOf(current);
	return started !== null && started < date && WATCHED_STATUSES.includes(meaningOf(to)) && !WATCHED_STATUSES.includes(meaningOf(from));
}

// Null: this viewing is older than the one in progress
export function endStart(current: Frontmatter, date: string): { started?: string } | null {
	const started = startOf(current);
	if (started === null || started > date) return null;
	return started < date ? { started } : {};
}
