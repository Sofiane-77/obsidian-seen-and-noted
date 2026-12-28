import { isValidDate } from './dates';
import type { Media } from './media';

export interface Memory { media: Media; date: string; years: number }

// Seen on this day, in earlier years. The most recent first.
export function memories(items: Media[], today: string): Memory[] {
	const year = Number(today.slice(0, 4));
	const days = [today.slice(5)];
	// The 29th of February is remembered every year
	if (days[0] === '02-28' && !isValidDate(`${year}-02-29`)) days.push('02-29');
	return items.flatMap(media => media.watched
		.filter(date => days.includes(date.slice(5)) && Number(date.slice(0, 4)) < year)
		.map(date => ({ media, date, years: year - Number(date.slice(0, 4)) })))
		.sort((a, b) => a.years - b.years || a.media.title.localeCompare(b.media.title));
}

// "2026-12-25 Friday" is the note of a day
export function dayOfNote(path: string): string | null {
	const date = /(?:^|\D)(\d{4}-\d{2}-\d{2})(?!\d)/.exec(path.split('/').pop() ?? '')?.[1];
	return date && isValidDate(date) ? date : null;
}

export interface Quote { media: Media; text: string }

// The same one all day, another tomorrow. "skip" moves on to the next ones.
export function quoteOfDay(items: Media[], today: string, skip = 0): Quote | null {
	const quotes = items.flatMap(media => media.quotes.map(text => ({ media, text })));
	if (quotes.length === 0) return null;
	const day = Math.round(Date.parse(`${today}T00:00:00Z`) / 86_400_000);
	// Not in the order of the library: two days in a row should not be about the same film
	let step = Math.max(1, Math.floor(quotes.length * 0.618));
	const divisor = (a: number, b: number): number => b === 0 ? a : divisor(b, a % b);
	while (divisor(step, quotes.length) !== 1) step++;
	return quotes[((day + skip) * step) % quotes.length] ?? null;
}
