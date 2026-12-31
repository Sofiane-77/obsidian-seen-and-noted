import { viewingDays, WATCHED_STATUSES, type Media, type MediaType } from './media';
import type { Viewing } from './viewings';

// One title on one day
export interface JournalEntry {
	media: Media;
	date: string;
	rating: number | null;
	comment: string;
	people: string[];
	place: string;
	// When it was started on an earlier day
	started: string;
	// Episodes seen that day. 0: a film, or nobody knows
	episodes: number;
	isAgain: boolean;
}
export interface JournalMonth {
	// 2026-12
	month: string;
	days: { date: string; entries: JournalEntry[] }[];
	count: number;
	average: number | null;
}

// Every viewing, the last one first. A film seen twice is there twice.
export function journal(items: Media[], viewingsOf: (media: Media) => Viewing[]): JournalEntry[] {
	return items.flatMap(media => {
		const days = viewingDays(media);
		if (days.length === 0) return [];
		const viewings = new Map(viewingsOf(media).map(viewing => [viewing.date, viewing]));
		const last = media.watched[media.watched.length - 1];
		return days.map((date): JournalEntry => {
			const viewing = viewings.get(date);
			return {
				media, date,
				// The rating of a title is the one of its last viewing
				rating: viewing?.rating ?? (date === last ? media.rating : null),
				comment: viewing?.comment ?? '', people: viewing?.people ?? [], place: viewing?.place ?? '', started: viewing?.started ?? '',
				episodes: media.episodeDays.find(day => day.date === date)?.count ?? 0,
				isAgain: media.watched.indexOf(date) > 0,
			};
		});
	}).sort((a, b) => b.date.localeCompare(a.date) || a.media.title.localeCompare(b.media.title));
}

export function byMonth(entries: JournalEntry[]): JournalMonth[] {
	const months: JournalMonth[] = [];
	for (const entry of entries) {
		const month = entry.date.slice(0, 7);
		let current = months[months.length - 1];
		if (current?.month !== month) months.push(current = { month, days: [], count: 0, average: null });
		const day = current.days[current.days.length - 1];
		if (day?.date === entry.date) day.entries.push(entry);
		else current.days.push({ date: entry.date, entries: [entry] });
		current.count++;
	}
	for (const month of months) {
		const ratings = month.days.flatMap(({ entries }) => entries.flatMap(({ rating }) => rating === null ? [] : [rating]));
		if (ratings.length > 0) month.average = ratings.reduce((a, b) => a + b, 0) / ratings.length;
	}
	return months;
}

// Whole months, until there are enough lines
export function firstMonths(months: JournalMonth[], lines: number): JournalMonth[] {
	let total = 0;
	return months.filter(({ count }) => {
		const isShown = total < lines;
		total += count;
		return isShown;
	});
}

// Seen and not rated, the last seen first: it is the one the user remembers best
export function toRate(items: Media[], type: MediaType | '' = ''): Media[] {
	const lastDay = (media: Media) => viewingDays(media).slice(-1)[0] ?? '';
	return items.filter(media => media.rating === null && WATCHED_STATUSES.includes(media.status) && (!type || media.type === type))
		.sort((a, b) => lastDay(b).localeCompare(lastDay(a)) || a.title.localeCompare(b.title));
}
