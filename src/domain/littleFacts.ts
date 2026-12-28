import { toLocalDate } from './dates';
import { viewingDays, type Media } from './media';

// More notes than this written on one day: a catch-up, which says nothing of the day of the viewing
const MAX_NOTES = 5;
const PACE_DAYS = 90;
const MIN_PACE_DAYS = 30;
const MIN_VIEWINGS = 5;
const MIN_WEEKDAYS = 10;

interface Day { date: string; media: Media }

export interface WatchlistTime {
	films: number;
	shows: number;
	minutes: number;
	// Without a length, so not in the minutes
	unknown: number;
	// Null: not enough recent viewings to say
	endsOn: string | null;
}
export interface LittleFacts {
	streak: { days: number; from: string; to: string } | null;
	busiest: { date: string; count: number } | null;
	weekday: { day: number; share: number } | null;
	longest: Media | null;
	oldest: Media | null;
	again: { media: Media; count: number } | null;
	// Average length of a film, in minutes
	length: number | null;
	countries: number;
}

const addDays = (date: string, days: number) => {
	const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
	return toLocalDate(new Date(year, month - 1, day + days));
};
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

// The days that can be trusted
export function likelyDays(items: Media[]): Day[] {
	const notes = new Map<string, number>();
	for (const { isDateEstimated, watched } of items) if (isDateEstimated) for (const date of watched) notes.set(date, (notes.get(date) ?? 0) + 1);
	return items.flatMap(media => viewingDays(media).filter(date => !media.isDateEstimated || (notes.get(date) ?? 0) <= MAX_NOTES).map(date => ({ date, media })));
}

function minutesOf({ date, media }: Day): number {
	const runtime = media.runtime ?? 0;
	return media.type === 'Movie' ? runtime : runtime * (media.episodeDays.find(day => day.date === date)?.count ?? 0);
}

// How long the watchlist lasts, and when it ends at the pace of the last three months
export function watchlistTime(items: Media[], today: string): WatchlistTime | null {
	const list = items.filter(({ status }) => status === 'Watchlist');
	if (list.length === 0) return null;
	let minutes = 0;
	let unknown = 0;
	for (const { type, runtime, episodesTotal, episodesSeen } of list) {
		const length = (runtime ?? 0) * (type === 'Movie' ? 1 : Math.max(0, (episodesTotal ?? 0) - episodesSeen));
		if (length > 0) minutes += length;
		else unknown++;
	}
	const start = addDays(today, -PACE_DAYS);
	const recent = likelyDays(items).filter(({ date }) => date > start && date <= today);
	const first = recent.reduce((oldest, { date }) => date < oldest ? date : oldest, today);
	// Someone who started last week has not watched for three months
	const pace = recent.reduce((total, day) => total + minutesOf(day), 0) / Math.max(MIN_PACE_DAYS, daysBetween(first, today) + 1);
	const films = list.filter(({ type }) => type === 'Movie').length;
	return {
		films, shows: list.length - films, minutes, unknown,
		endsOn: recent.length >= MIN_VIEWINGS && pace > 0 && minutes > 0 ? addDays(today, Math.ceil(minutes / pace)) : null,
	};
}

export function longestStreak(dates: string[]): LittleFacts['streak'] {
	let best: LittleFacts['streak'] = null;
	let from = '';
	let previous = '';
	let days = 0;
	for (const date of Array.from(new Set(dates)).sort()) {
		if (previous && addDays(previous, 1) === date) days++;
		else {
			from = date;
			days = 1;
		}
		previous = date;
		// The latest one, when two are as long
		if (days > 1 && days >= (best?.days ?? 0)) best = { days, from, to: date };
	}
	return best;
}

const best = <T>(items: T[], measure: (item: T) => number | null): T | null =>
	items.reduce<T | null>((found, item) => measure(item) !== null && (found === null || (measure(item) ?? 0) > (measure(found) ?? 0)) ? item : found, null);

export function littleFacts(items: Media[], year: number | null): LittleFacts {
	const inYear = (date: string) => year === null || date.startsWith(`${year}-`);
	const seen = items.filter(media => viewingDays(media).some(inYear));
	const films = seen.filter(({ type }) => type === 'Movie');
	const days = likelyDays(items).filter(({ date }) => inYear(date));
	const counts = new Map<string, number>();
	const weekdays = Array.from({ length: 7 }, () => 0);
	for (const { date } of days) {
		counts.set(date, (counts.get(date) ?? 0) + 1);
		const weekday = (new Date(`${date}T12:00:00`).getDay() + 6) % 7;
		weekdays[weekday] = (weekdays[weekday] ?? 0) + 1;
	}
	const busiest = best(Array.from(counts, ([date, count]) => ({ date, count })), ({ count }) => count > 1 ? count : null);
	const most = Math.max(...weekdays);
	const isAlone = weekdays.filter(count => count === most).length === 1;
	const again = best(films.map(media => ({ media, count: media.watched.filter(inYear).length })), ({ count }) => count > 1 ? count : null);
	const lengths = films.flatMap(({ runtime }) => runtime ? [runtime] : []);
	return {
		streak: longestStreak(days.map(({ date }) => date)),
		busiest,
		weekday: days.length >= MIN_WEEKDAYS && isAlone ? { day: weekdays.indexOf(most), share: Math.round(100 * most / days.length) } : null,
		longest: best(films, ({ runtime }) => runtime || null),
		oldest: best(seen, ({ year }) => year === null ? null : -year),
		again,
		length: lengths.length >= MIN_VIEWINGS ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : null,
		countries: new Set(seen.flatMap(({ countries }) => countries)).size,
	};
}
