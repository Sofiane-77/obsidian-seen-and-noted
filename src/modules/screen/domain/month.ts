import { toLocalDate } from './dates';
import type { JournalEntry } from './journal';
import type { Media } from './media';
import { episodeCode, type Release } from './schedule';

export const MONTH_KINDS = ['seen', 'planned', 'release'] as const;
export type MonthKind = typeof MONTH_KINDS[number];

export interface MonthItem {
	kind: MonthKind;
	media: Media;
	date: string;
	// Of a title seen that day
	entry?: JournalEntry;
	// S1E3 of a release. Empty: a film
	code: string;
	name: string;
}

// The weeks of a month such as 2026-12. Null: a day of another month.
export function monthWeeks(month: string, isSundayFirst: boolean): (string | null)[][] {
	const [year = 2000, number = 1] = month.split('-').map(Number);
	const day = new Date(year, number - 1, 1).getDay();
	const count = new Date(year, number, 0).getDate();
	const days: (string | null)[] = Array.from({ length: isSundayFirst ? day : (day + 6) % 7 }, () => null);
	for (let i = 1; i <= count; i++) days.push(`${month}-${String(i).padStart(2, '0')}`);
	while (days.length % 7 !== 0) days.push(null);
	return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}

export function shiftMonth(month: string, step: number): string {
	const [year = 2000, number = 1] = month.split('-').map(Number);
	return toLocalDate(new Date(year, number - 1 + step, 1)).slice(0, 7);
}

// What there is each day: planned first, then seen, then what comes out
export function monthItems(month: string, seen: JournalEntry[], planned: Media[], releases: Release[], hidden: readonly string[]): Map<string, MonthItem[]> {
	const items: MonthItem[] = [
		...planned.flatMap(media => media.planned ? [{ kind: 'planned' as const, media, date: media.planned, code: '', name: '' }] : []),
		...seen.map(entry => ({ kind: 'seen' as const, media: entry.media, date: entry.date, entry, code: '', name: '' })),
		// Planned for the day it comes out: once is enough
		...releases.filter(({ media, date }) => hidden.includes('planned') || media.planned !== date)
			.map(({ media, date, episodes }) => ({ kind: 'release' as const, media, date, code: episodeCode(episodes), name: episodes.length === 1 ? episodes[0]?.name ?? '' : '' })),
	];
	const days = new Map<string, MonthItem[]>();
	for (const item of items) {
		if (!item.date.startsWith(month) || hidden.includes(item.kind)) continue;
		days.set(item.date, [...(days.get(item.date) ?? []), item]);
	}
	return days;
}

// A day of episodes has no single viewing to move
export const canMove = ({ kind, entry, date, media }: MonthItem): boolean => kind === 'planned' || (kind === 'seen' && entry?.episodes === 0 && media.watched.includes(date));
