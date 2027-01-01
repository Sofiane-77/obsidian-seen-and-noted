import { meaningOf, type MediaType } from './media';
import { toDates, toNumber, toText, type Frontmatter } from './frontmatter';
import { linesOf } from './runs';

// How many times it was seen. The dates say it by themselves: only the times nobody remembers the day of are written.
export const UNDATED = 'seen_without_date';

export const undatedTimes = (note: Frontmatter): number => Math.max(0, Math.floor(toNumber(note[UNDATED]) ?? 0));

const isSeen = (note: Frontmatter, type: MediaType) => ['Watched', 'Complete'].includes(meaningOf(toText(note['Status']), type));
// A show started again counts by its runs
const datedTimes = (note: Frontmatter, type: MediaType): number =>
	Math.max(toDates(note['watched']).length, type === 'Series' ? linesOf(note['earlier_runs']).length + (isSeen(note, type) ? 1 : 0) : 0);

// Seen, without anything that says when: once
export const timesSeen = (note: Frontmatter, type: MediaType): number => Math.max(datedTimes(note, type) + undatedTimes(note), isSeen(note, type) ? 1 : 0);

// How many have no date when it was seen that many times
export const undatedOf = (note: Frontmatter, type: MediaType, times: number): number => Math.max(0, times - datedTimes(note, type));

// 0 leaves nothing in the note
export const undatedProperty = (count: number): Frontmatter => ({ [UNDATED]: count > 0 ? count : undefined });
