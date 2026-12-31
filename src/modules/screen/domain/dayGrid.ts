import { toLocalDate } from './dates';
import { likelyDays } from './littleFacts';
import { viewingDays, type Media } from './media';

export interface GridDay {
	date: string;
	titles: Media[];
	// 0: nothing, 3: the fullest days
	level: number;
}
export interface DayGrid {
	// One column a week, from Monday to Sunday. null: outside the year.
	weeks: (GridDay | null)[][];
	// The week in which each month starts
	months: { month: number; week: number }[];
	// Days with something
	count: number;
	// Titles whose day says nothing: many notes written at once
	leftOut: number;
}

const WEEK = 7;
const LEVELS = 3;

// A year, or the twelve months that end today
export function dayGrid(items: Media[], year: number | null, today: string): DayGrid {
	const [thisYear = 0, month = 1, day = 1] = today.split('-').map(Number);
	const first = year === null ? new Date(thisYear - 1, month - 1, day) : new Date(year, 0, 1);
	// The day after, except from the 29th of February: a year without it already moved to the 1st of March
	if (year === null && first.getDate() === day) first.setDate(day + 1);
	const last = year === null ? new Date(thisYear, month - 1, day) : new Date(year, 11, 31);
	const from = toLocalDate(first);
	const to = toLocalDate(last);
	const isInside = (date: string) => date >= from && date <= to;

	const titles = new Map<string, Media[]>();
	for (const { date, media } of likelyDays(items)) if (isInside(date)) titles.set(date, [...(titles.get(date) ?? []), media]);
	const shown = new Set(Array.from(titles.values()).flat());
	const leftOut = items.filter(media => !shown.has(media) && viewingDays(media).some(isInside)).length;

	const cells: (GridDay | null)[] = Array.from({ length: (first.getDay() + 6) % WEEK }, () => null);
	const months: DayGrid['months'] = [];
	// By day of the month: adding 24 hours would miss the change to summer time
	for (const date = new Date(first); date <= last; date.setDate(date.getDate() + 1)) {
		if (date.getDate() === 1) months.push({ month: date.getMonth(), week: Math.floor(cells.length / WEEK) });
		const text = toLocalDate(date);
		const seen = titles.get(text) ?? [];
		cells.push({ date: text, titles: seen, level: Math.min(LEVELS, seen.length) });
	}
	while (cells.length % WEEK > 0) cells.push(null);
	return {
		weeks: Array.from({ length: cells.length / WEEK }, (_, i) => cells.slice(i * WEEK, (i + 1) * WEEK)),
		months, count: titles.size, leftOut,
	};
}
