import type { SeenUpTo } from './importedTitle';
import { keepOwn, meaningOf } from './media';
import { toNumber, type Frontmatter } from './frontmatter';

// Seen episodes are saved as ranges: ["S1E1-10", "S2E3"]. A long show stays readable in its note.
export type SeenEpisodes = Map<number, Set<number>>;

export interface Episode {
	season: number;
	number: number;
	name: string;
	airDate: string | null;
	runtime: number | null;
	overview: string;
}

const RANGE = /^S(\d+)E(\d+)(?:-(\d+))?$/i;
const MAX_EPISODE = 5000;

export function parseSeen(value: unknown): SeenEpisodes {
	const seen: SeenEpisodes = new Map();
	for (const item of Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []) {
		const match = typeof item === 'string' ? RANGE.exec(item.trim()) : null;
		if (!match) continue;
		const season = Number(match[1]);
		const first = Number(match[2]);
		const last = Math.min(Number(match[3] ?? match[2]), MAX_EPISODE);
		const episodes = seen.get(season) ?? new Set<number>();
		for (let number = first; number <= last; number++) episodes.add(number);
		if (episodes.size > 0) seen.set(season, episodes);
	}
	return seen;
}

export function formatSeen(seen: SeenEpisodes): string[] {
	const ranges: string[] = [];
	for (const [season, episodes] of Array.from(seen).sort(([a], [b]) => a - b)) {
		const numbers = Array.from(episodes).sort((a, b) => a - b);
		let start = 0;
		numbers.forEach((number, i) => {
			if (numbers[i + 1] === number + 1) return;
			const first = numbers[start];
			ranges.push(`S${season}E${first}${first === number ? '' : `-${number}`}`);
			start = i + 1;
		});
	}
	return ranges;
}

export function withEpisodes(seen: SeenEpisodes, episodes: Pick<Episode, 'season' | 'number'>[], isSeen: boolean): SeenEpisodes {
	const result: SeenEpisodes = new Map(Array.from(seen, ([season, numbers]) => [season, new Set(numbers)]));
	for (const { season, number } of episodes) {
		const numbers = result.get(season) ?? new Set<number>();
		if (isSeen) numbers.add(number);
		else numbers.delete(number);
		if (numbers.size > 0) result.set(season, numbers);
		else result.delete(season);
	}
	return result;
}

// Seen or skipped: nothing left to watch there
export function joinEpisodes(a: SeenEpisodes, b: SeenEpisodes): SeenEpisodes {
	return withEpisodes(a, Array.from(b).flatMap(([season, numbers]) => Array.from(numbers, number => ({ season, number }))), true);
}

// An episode is seen or skipped, never both. What did not change is left out.
export function skippedProperty(before: SeenEpisodes, after: SeenEpisodes): Frontmatter {
	const value = formatSeen(after);
	return formatSeen(before).join() === value.join() ? {} : { skipped_episodes: value };
}

// Specials are season 0 and do not count
export function countSeen(seen: SeenEpisodes): number {
	return Array.from(seen).reduce((total, [season, episodes]) => season > 0 ? total + episodes.size : total, 0);
}

export function hasAired(episode: Pick<Episode, 'airDate'>, today: string): boolean {
	return episode.airDate !== null && episode.airDate <= today;
}

// Movie and TV show tracker only counts episodes: the first ones are the seen ones
export function readSeen(frontmatter: Frontmatter, seasons: { season: number; episodes: number }[]): SeenEpisodes {
	const list = frontmatter['seen_episodes'];
	let left = toNumber(frontmatter['episodes_seen']) ?? 0;
	// An empty list beside a count says nothing: trusting it would start the show again from zero
	if (Array.isArray(list) && (list.length > 0 || left === 0)) return parseSeen(list);
	const seen: SeenEpisodes = new Map();
	for (const { season, episodes } of seasons.filter(({ season }) => season > 0).sort((a, b) => a.season - b.season)) {
		const count = Math.min(left, episodes);
		if (count <= 0) break;
		seen.set(season, new Set(Array.from({ length: count }, (_, i) => i + 1)));
		left -= count;
	}
	return seen;
}

export function nextEpisode(episodes: Episode[], seen: SeenEpisodes): Episode | null {
	return episodes.filter(({ season }) => season > 0)
		.sort((a, b) => a.season - b.season || a.number - b.number)
		.find(({ season, number }) => !seen.get(season)?.has(number)) ?? null;
}

// Specials are not part of the way
export function episodesUpTo(seasons: { season: number; episodes: number }[], upTo: SeenUpTo): { season: number; number: number }[] {
	const all = seasons.filter(({ season }) => season > 0).sort((a, b) => a.season - b.season)
		.flatMap(({ season, episodes }) => Array.from({ length: episodes }, (_, i) => ({ season, number: i + 1 })));
	return 'count' in upTo ? all.slice(0, upTo.count) : all.filter(({ season, number }) => season < upTo.season || (season === upTo.season && number <= upTo.number));
}

// A show is complete when it has ended and everything was seen. A new season reopens it.
export function showStatus(current: string, seenCount: number, leftCount: number, airedCount: number, hasEnded: boolean): string {
	if (seenCount === 0) return ['Complete', 'In Progress', 'Watched'].includes(meaningOf(current)) ? 'Watchlist' : current;
	return keepOwn(current, hasEnded && airedCount > 0 && leftCount <= 0 ? 'Complete' : 'In Progress');
}

const AROUND_BEFORE = 2;
const AROUND = 8;
// The part of a long season worth showing at first: around the next episode. null: all of it.
export function episodesAround(count: number, next: number): { from: number; to: number } | null {
	if (next < 0 || count <= AROUND + AROUND_BEFORE) return null;
	const from = Math.max(0, Math.min(next - AROUND_BEFORE, count - AROUND));
	return { from, to: from + AROUND };
}
