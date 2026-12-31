import type { Media } from './media';
import type { Episode } from './episodes';
import { episodeCode, type Release } from './schedule';

export interface ReleaseNews { media: Media; what: string }

// What came out since the last message. "waiting": the last episode of a season is no longer among the ones to come.
export function releaseNews(releases: readonly Release[], waiting: readonly { media: Media; next: Episode }[], since: string, today: string): ReleaseNews[] {
	const isNew = (date: string | null) => date !== null && date > since && date <= today;
	const found = new Map<string, ReleaseNews & { episodes: Episode[] }>();
	for (const { media, date, episodes } of releases) {
		if (!isNew(date)) continue;
		// Episode 5 of a show that was not started is no news
		if (media.type === 'Series' && media.status === 'Watchlist' && !episodes.some(({ number }) => number === 1)) continue;
		const known = found.get(media.path);
		found.set(media.path, { media, what: '', episodes: [...known?.episodes ?? [], ...episodes] });
	}
	for (const { media, next } of waiting) {
		if (isNew(next.airDate) && !found.has(media.path)) found.set(media.path, { media, what: '', episodes: [next] });
	}
	return Array.from(found.values(), ({ media, episodes }) => {
		const isOneSeason = episodes.every(({ season }) => season === episodes[0]?.season);
		return { media, what: isOneSeason ? episodeCode(episodes) : episodes.map(episode => episodeCode([episode])).join(' ') };
	});
}

const DAY = 86_400_000;
const LONGEST = 7;
// The day of the last message, or the day before for the first one. After a holiday, a week is enough.
export function newsSince(last: unknown, today: string): string {
	const before = (days: number) => new Date(Date.parse(today) - days * DAY).toISOString().slice(0, 10);
	const isDay = typeof last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(last);
	if (!isDay || last > today) return before(1);
	const oldest = before(LONGEST);
	return last < oldest ? oldest : last;
}
