import { toLocalDate } from './dates';
import type { Media } from './media';
import type { Release } from './schedule';

// The day and the place go together
export const NO_PLAN = { planned: undefined, planned_at: undefined };

export interface Plan { date: string; media: Media }

// The days gone by are kept: the user says whether they watched it
export function plansOf(items: Media[]): Plan[] {
	return items.flatMap(media => media.planned === null ? [] : [{ date: media.planned, media }])
		.sort((a, b) => a.date.localeCompare(b.date) || a.media.title.localeCompare(b.media.title));
}

// Watched a little before the day still counts. An old viewing written down today does not.
export function isPlanDone(planned: string | null, seenOn: string, today: string): boolean {
	return planned !== null && (seenOn === today || seenOn >= planned);
}

// Saturday of this week, or of the next one from Saturday on
export function nextSaturday(now: Date): string {
	return toLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + (6 - now.getDay() || 7)));
}

export function nextDay(now: Date): string {
	return toLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

// In the file for a calendar, next to the releases
export function planReleases(items: Media[], today: string): Release[] {
	return plansOf(items).filter(({ date }) => date >= today).map(({ date, media }) => ({ date, media, episodes: [], isPlanned: true }));
}
