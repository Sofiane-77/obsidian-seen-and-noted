import { isValidDate } from './dates';
import { formatSeen, parseSeen, withEpisodes, type Episode, type SeenEpisodes } from './episodes';
import type { Frontmatter } from './frontmatter';
import { linesOf, runsEnd } from './runs';

// Lines of "episode_dates", one per day: a marathon takes a single one.
// 2026-07-03 · S2E10, S3E1-7
type EpisodeNumber = Pick<Episode, 'season' | 'number'>;
export type WatchedEpisode = EpisodeNumber & { dates?: string[] };
export type EpisodeDates = Map<string, SeenEpisodes>;

const LINE = /^(\d{4}-\d{2}-\d{2})\s*·\s*(.+)$/;
// More episodes of one show than this on a day: a site filled in afterwards, not a marathon
export const DAY_LIMIT = 12;

function parseLine(line: unknown): { date: string; episodes: SeenEpisodes } | null {
	const [, date = '', text = ''] = typeof line === 'string' ? LINE.exec(line.trim()) ?? [] : [];
	const episodes = parseSeen(text);
	return isValidDate(date) && episodes.size > 0 ? { date, episodes } : null;
}

const numbersOf = (episodes: SeenEpisodes): EpisodeNumber[] => Array.from(episodes).flatMap(([season, numbers]) => Array.from(numbers, number => ({ season, number })));

export function parseEpisodeDates(value: unknown): EpisodeDates {
	const dates: EpisodeDates = new Map();
	for (const line of linesOf(value)) {
		const parsed = parseLine(line);
		if (parsed) dates.set(parsed.date, withEpisodes(dates.get(parsed.date) ?? new Map<number, Set<number>>(), numbersOf(parsed.episodes), true));
	}
	return dates;
}

// Oldest first
export function datesOf(dates: EpisodeDates, { season, number }: EpisodeNumber): string[] {
	return Array.from(dates).flatMap(([date, episodes]) => episodes.get(season)?.has(number) ? [date] : []).sort();
}

export function countByDay(dates: EpisodeDates): { date: string; count: number }[] {
	return Array.from(dates, ([date, episodes]) => ({ date, count: numbersOf(episodes).length })).sort((a, b) => a.date.localeCompare(b.date));
}

// What did not change is left out. Lines written by hand that mean nothing here are kept.
function toProperty(current: Frontmatter, dates: EpisodeDates): Frontmatter {
	const format = (all: EpisodeDates) => Array.from(all).filter(([, episodes]) => episodes.size > 0).sort(([a], [b]) => a.localeCompare(b))
		.map(([date, episodes]) => `${date} · ${formatSeen(episodes).join(', ')}`);
	const lines = format(dates);
	if (format(parseEpisodeDates(current['episode_dates'])).join() === lines.join()) return {};
	return { episode_dates: [...lines, ...linesOf(current['episode_dates']).filter(line => !parseLine(line))] };
}

// The ones since the show was started again
export function currentDates(current: Frontmatter): EpisodeDates {
	const end = runsEnd(current);
	return new Map(Array.from(parseEpisodeDates(current['episode_dates'])).filter(([date]) => date > end));
}

// An episode that is not seen any more has no date. The dates of an earlier run stay.
export function episodeDateProperties(current: Frontmatter, seen: SeenEpisodes, added: WatchedEpisode[]): Frontmatter {
	const end = runsEnd(current);
	const dates: EpisodeDates = new Map(Array.from(parseEpisodeDates(current['episode_dates']), ([date, episodes]) =>
		[date, date <= end ? episodes : withEpisodes(episodes, numbersOf(episodes).filter(({ season, number }) => !seen.get(season)?.has(number)), false)]));
	for (const episode of added) {
		for (const date of episode.dates ?? []) dates.set(date, withEpisodes(dates.get(date) ?? new Map<number, Set<number>>(), [episode], true));
	}
	return toProperty(current, dates);
}

// The user corrects the last date of an episode. Null removes it.
export function changeEpisodeDate(current: Frontmatter, episode: EpisodeNumber, date: string | null): Frontmatter {
	const dates = parseEpisodeDates(current['episode_dates']);
	const last = datesOf(currentDates(current), episode).pop();
	const day = last === undefined ? undefined : dates.get(last);
	if (last !== undefined && day) dates.set(last, withEpisodes(day, [episode], false));
	if (date !== null) dates.set(date, withEpisodes(dates.get(date) ?? new Map<number, Set<number>>(), [episode], true));
	return toProperty(current, dates);
}

// The seen episodes that no day is known for, season by season
export function undatedSeasons(current: Frontmatter, seen: SeenEpisodes): { season: number; numbers: number[] }[] {
	const dates = currentDates(current);
	const dated = new Map<number, Set<number>>();
	for (const day of dates.values()) for (const [season, numbers] of day) dated.set(season, new Set([...(dated.get(season) ?? []), ...numbers]));
	return Array.from(seen, ([season, numbers]) => ({ season, numbers: Array.from(numbers).filter(number => !dated.get(season)?.has(number)).sort((a, b) => a - b) }))
		.filter(({ numbers }) => numbers.length > 0).sort((a, b) => (a.season || Infinity) - (b.season || Infinity));
}

// Watched between two days: the episodes follow each other from the first to the last
export function spreadEpisodes(episodes: readonly EpisodeNumber[], from: string, to: string): WatchedEpisode[] {
	const start = new Date(`${from}T12:00:00Z`);
	const days = Math.round((Date.parse(`${to}T12:00:00Z`) - start.getTime()) / 86_400_000);
	return episodes.map(({ season, number }, i) => {
		const day = new Date(start);
		day.setUTCDate(day.getUTCDate() + (episodes.length === 1 ? days : Math.round(days * i / (episodes.length - 1))));
		return { season, number, dates: [day.toISOString().slice(0, 10)] };
	});
}

// Dates given by the user to episodes that had none. The ones already there stay.
export function addEpisodeDates(current: Frontmatter, added: readonly WatchedEpisode[]): Frontmatter {
	const known = currentDates(current);
	const dates = parseEpisodeDates(current['episode_dates']);
	for (const episode of added) {
		if (datesOf(known, episode).length > 0) continue;
		for (const date of episode.dates ?? []) dates.set(date, withEpisodes(dates.get(date) ?? new Map<number, Set<number>>(), [episode], true));
	}
	return toProperty(current, dates);
}

// What an import knows and the note does not. The dates of the note are never replaced.
export function newEpisodeDates(current: Frontmatter, episodes: WatchedEpisode[]): WatchedEpisode[] {
	const known = currentDates(current);
	const perDay = new Map<string, Set<string>>();
	for (const { season, number, dates = [] } of episodes) for (const date of dates) perDay.set(date, (perDay.get(date) ?? new Set()).add(`${season}-${number}`));
	return episodes.filter(episode => datesOf(known, episode).length === 0)
		.map(episode => ({ ...episode, dates: (episode.dates ?? []).filter(date => (perDay.get(date)?.size ?? 0) <= DAY_LIMIT) }))
		.filter(({ dates }) => dates.length > 0);
}

export const joinDates = (a: string[] = [], b: string[] = []): string[] => Array.from(new Set([...a, ...b])).sort();

// Two notes about the same show: every day of both
export function mergeEpisodeDates(current: Frontmatter, other: Frontmatter): Frontmatter {
	const dates = parseEpisodeDates(current['episode_dates']);
	for (const [date, episodes] of parseEpisodeDates(other['episode_dates'])) dates.set(date, withEpisodes(dates.get(date) ?? new Map<number, Set<number>>(), numbersOf(episodes), true));
	return toProperty(current, dates);
}
