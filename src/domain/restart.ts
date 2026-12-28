import { parseEpisodeDates } from './episodeDates';
import { readSeen } from './episodes';
import { toDates, toNumber, type Frontmatter } from './media';
import { formatRun, linesOf, runsEnd } from './runs';

// The show starts again from its first episode. What was seen becomes a line of "earlier_runs":
// the dates, the ratings and the comments of the episodes stay where they are.
export function restartProperties(current: Frontmatter, seasons: { season: number; episodes: number }[]): Frontmatter {
	const episodes = readSeen(current, seasons);
	if (episodes.size === 0) return {};
	const end = runsEnd(current);
	const days = Array.from(parseEpisodeDates(current['episode_dates']).keys()).filter(date => date > end).sort();
	// Shows made before the dates of episodes often have the day of the end only
	const known = days.length > 0 ? days : toDates(current['watched']).filter(date => date > end);
	const rating = toNumber(current['Rating']);
	const run = formatRun({ from: known[0] ?? null, to: known[known.length - 1] ?? null, episodes, rating: rating !== null && rating > 0 ? Math.min(rating, 5) : null });
	return { earlier_runs: [...linesOf(current['earlier_runs']), run], seen_episodes: [], episodes_seen: 0, Status: 'In Progress' };
}
