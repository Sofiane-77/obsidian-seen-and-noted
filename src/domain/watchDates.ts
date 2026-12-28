import { toWatchDate } from './dates';
import { WATCHED_STATUSES, type Media } from './media';

// Several notes created the same day are more likely a catch-up than a film marathon
export const CATCH_UP_SIZE = 5;

export interface DayGroup {
	date: string;
	items: Media[];
	isCatchUp: boolean;
}

// Nobody watched it before it was released: the date of the file is wrong
const isPossible = (media: Media, date: string) => !media.releaseDate || date >= media.releaseDate;

// A watched title without a date counts on the day its note was created. The note does not change.
export function withEstimate(media: Media, createdAt: number): Media {
	if (createdAt <= 0 || media.watched.length > 0 || media.episodeDays.length > 0 || !WATCHED_STATUSES.includes(media.status)) return media;
	const date = toWatchDate(createdAt);
	return isPossible(media, date) ? { ...media, watched: [date], isDateEstimated: true } : media;
}

// Guesses the viewing date of the watched titles from the creation of their note
export function groupByCreation(items: Media[], createdAt: (media: Media) => number | null, dayStartsAt = 0): DayGroup[] {
	const groups = new Map<string, Media[]>();
	for (const media of items) {
		const created = createdAt(media);
		if (created === null || created <= 0 || (media.watched.length > 0 && !media.isDateEstimated) || media.episodeDays.length > 0 || !WATCHED_STATUSES.includes(media.status)) continue;
		const date = toWatchDate(created, dayStartsAt);
		if (!isPossible(media, date)) continue;
		groups.set(date, [...(groups.get(date) ?? []), media]);
	}
	return Array.from(groups, ([date, group]) => ({ date, items: group, isCatchUp: group.length >= CATCH_UP_SIZE }))
		.sort((a, b) => b.date.localeCompare(a.date));
}
