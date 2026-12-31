export const TIMES = [30, 45, 60, 90, 120, 150, 180] as const;
// Nobody plans a whole season for tonight
const MOST_EPISODES = 6;

export interface EpisodesThatFit { count: number; minutes: number }

// The best ones first, the longest of two equals: it makes better use of the evening
export function filmsThatFit<T extends { runtime: number | null; score: number }>(films: readonly T[], minutes: number): T[] {
	return films.filter(({ runtime }) => runtime !== null && runtime > 0 && runtime <= minutes)
		.sort((a, b) => b.score - a.score || (b.runtime ?? 0) - (a.runtime ?? 0));
}

// waiting: how many are left to watch
export function episodesThatFit(runtime: number | null, waiting: number, minutes: number): EpisodesThatFit | null {
	if (!runtime || runtime <= 0) return null;
	const count = Math.min(Math.floor(minutes / runtime), waiting, MOST_EPISODES);
	return count > 0 ? { count, minutes: count * runtime } : null;
}
