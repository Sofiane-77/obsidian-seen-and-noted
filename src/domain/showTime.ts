import type { TmdbDetails } from './properties';

export const episodeLength = (details: Pick<TmdbDetails, 'episode_run_time' | 'last_episode_to_air'>, own: number | null): number =>
	own || details.episode_run_time?.[0] || details.last_episode_to_air?.runtime || 0;

export interface ShowTime { seen: number; left: number; percent: number }

// In minutes. seen: without the skipped ones. done: with them, they are no longer to watch. aired: the others cannot be watched yet.
export function showTime(length: number, seen: number, done: number, aired: number): ShowTime | null {
	if (length <= 0 || Math.max(aired, seen) <= 0) return null;
	const left = Math.max(0, aired - done);
	const share = aired > 0 ? done / aired * 100 : 100;
	// 100 % is for a show with nothing left
	const percent = left === 0 ? 100 : done === 0 ? 0 : Math.min(99, Math.max(1, Math.round(share)));
	return { seen: seen * length, left: left * length, percent };
}
