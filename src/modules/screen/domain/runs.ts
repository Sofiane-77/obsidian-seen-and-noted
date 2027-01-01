import { isValidDate } from './dates';
import { countSeen, formatSeen, joinEpisodes, parseSeen, type SeenEpisodes } from './episodes';
import type { Frontmatter } from './frontmatter';

// Lines of "earlier_runs", one each time a show is started again:
// 2025-01-03 → 2025-03-02 · S1E1-10, S2E1-8 · 4.5/5
export interface Run {
	// null: nobody knows when
	from: string | null;
	to: string | null;
	episodes: SeenEpisodes;
	rating: number | null;
}

const LINE = /^(?:(\d{4}-\d{2}-\d{2})(?:\s*→\s*(\d{4}-\d{2}-\d{2}))?\s*·\s*)?(S\d[^·]*?)(?:\s*·\s*(\d(?:[.,]\d{1,3})?)\/5)?$/i;

export const linesOf = (value: unknown): unknown[] => Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value];

export function parseRun(line: unknown): Run | null {
	const match = typeof line === 'string' ? LINE.exec(line.trim()) : null;
	const episodes = parseSeen(match?.[3]);
	if (!match || episodes.size === 0) return null;
	const from = match[1] && isValidDate(match[1]) ? match[1] : null;
	const to = match[2] && isValidDate(match[2]) ? match[2] : from;
	const rating = match[4] ? Number(match[4].replace(',', '.')) : null;
	return { from, to, episodes, rating: rating !== null && rating >= 0.5 && rating <= 5 ? rating : null };
}

export function formatRun({ from, to, episodes, rating }: Run): string {
	const dates = from === null ? '' : from === to || to === null ? from : `${from} → ${to}`;
	return [dates, formatSeen(episodes).join(', '), rating === null ? '' : `${rating}/5`].filter(Boolean).join(' · ');
}

export function readRuns(current: Frontmatter): Run[] {
	return linesOf(current['earlier_runs']).flatMap(line => parseRun(line) ?? []);
}

// Up to this day, the dates of the episodes belong to an earlier run. Empty: to none.
export function runsEnd(current: Frontmatter): string {
	return readRuns(current).map(({ to }) => to ?? '').sort().pop() ?? '';
}

export const countEarlier = (current: Frontmatter): number => readRuns(current).reduce((total, { episodes }) => total + countSeen(episodes), 0);

// Seen at least once, now or before
export function everSeen(current: Frontmatter): SeenEpisodes {
	return readRuns(current).reduce((seen, { episodes }) => joinEpisodes(seen, episodes), parseSeen(current['seen_episodes']));
}

// Another site still has the first run: it says nothing about the new one, unless a date is later
export function onlyNew<T extends { season: number; number: number; dates?: string[] }>(current: Frontmatter, episodes: T[]): T[] {
	const runs = readRuns(current);
	if (runs.length === 0) return episodes;
	const end = runsEnd(current);
	return episodes.filter(({ season, number, dates = [] }) =>
		!runs.some(run => run.episodes.get(season)?.has(number)) || (end !== '' && dates.some(date => date > end)));
}
