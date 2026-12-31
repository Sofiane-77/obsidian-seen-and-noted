import { meaningOf, toDates, toNumber, toText, type Frontmatter, type MediaType } from './media';
import { linesOf } from './runs';

// How many times it was seen. The dates say it by themselves: only the times nobody remembers the day of are written.
export const UNDATED = 'seen_without_date';

export const undatedTimes = (note: Frontmatter): number => Math.max(0, Math.floor(toNumber(note[UNDATED]) ?? 0));

export function datedTimes(note: Frontmatter, type: MediaType): number {
	const dates = toDates(note['watched']).length;
	const isSeen = ['Watched', 'Complete'].includes(meaningOf(toText(note['Status']), type)) ? 1 : 0;
	return Math.max(dates, type === 'Series' ? linesOf(note['earlier_runs']).length + isSeen : isSeen);
}

export const timesSeen = (note: Frontmatter, type: MediaType): number => datedTimes(note, type) + undatedTimes(note);

// 0 leaves nothing in the note
export const undatedProperty = (count: number): Frontmatter => ({ [UNDATED]: count > 0 ? count : undefined });
