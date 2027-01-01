import { parseEpisodeDates } from './episodeDates';
import { readSeen } from './episodes';
import { keepOwn, meaningOf, ratingOf } from './media';
import { toDates, toText, type Frontmatter } from './frontmatter';
import { formatRun, linesOf, runsEnd } from './runs';

// The show starts again from its first episode. What was seen becomes a line of "earlier_runs":
// the dates, the ratings and the comments of the episodes stay where they are.
export function restartProperties(current: Frontmatter, seasons: { season: number; episodes: number }[]): Frontmatter {
	const episodes = readSeen(current, seasons);
	if (episodes.size === 0) return {};
	// Put back in the watchlist: it is for later
	const status = toText(current['Status']);
	const end = runsEnd(current);
	const days = Array.from(parseEpisodeDates(current['episode_dates']).keys()).filter(date => date > end).sort();
	// Shows made before the dates of episodes often have the day of the end only
	const known = days.length > 0 ? days : toDates(current['watched']).filter(date => date > end);
	const run = formatRun({ from: known[0] ?? null, to: known[known.length - 1] ?? null, episodes, rating: ratingOf(current) });
	return { earlier_runs: [...linesOf(current['earlier_runs']), run], seen_episodes: [], episodes_seen: 0, ...(meaningOf(status) === 'Watchlist' ? {} : { Status: keepOwn(status, 'In Progress') }), ...withoutRewatch(current) };
}

// Seeing it again was the plan. A date of the past only completes the history.
const withoutRewatch = (current: Frontmatter): Frontmatter => 'rewatch' in current ? { rewatch: undefined } : {};
const RECENT = 7 * 86_400_000;
export const rewatched = (current: Frontmatter, date: string, today: string): Frontmatter => Date.parse(today) - Date.parse(date) <= RECENT ? withoutRewatch(current) : {};
