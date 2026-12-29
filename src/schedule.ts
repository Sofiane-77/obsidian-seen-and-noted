import { toLocalDate } from './domain/dates';
import { countSeen, hasAired, joinEpisodes, nextEpisode, readSeen, type Episode } from './domain/episodes';
import type { Media } from './domain/media';
import type { TmdbDetails } from './domain/properties';
import { groupReleases, isCheckDue, type Release } from './domain/schedule';
import type SeenAndNotedPlugin from './main';
import { runPool } from './pool';
import { TmdbError } from './tmdb';

export interface Waiting {
	media: Media;
	details: TmdbDetails;
	next: Episode;
	count: number;
}
export interface Schedule {
	waiting: Waiting[];
	releases: Release[];
	failed: number;
	error: unknown;
}

// Episodes and films to come, and the episodes already out of the shows being watched
export async function releases(plugin: SeenAndNotedPlugin, isCancelled: () => boolean): Promise<Schedule> {
	const { library, tmdb, settings } = plugin;
	const today = toLocalDate(new Date());
	const isDue = isCheckDue(settings.ended.checkedOn, today);
	const back: number[] = [];
	const isEnded = (media: Media) => media.status === 'Complete' && library.frontmatter(media)['in_production'] === 'No';
	const schedule: Schedule = { waiting: [], releases: [], failed: 0, error: null };

	const addShow = async (media: Media, id: number) => {
		const details = await tmdb.details('Series', id);
		if (isEnded(media)) {
			if (details.in_production === false && !details.next_episode_to_air) return;
			back.push(id);
		}
		const seasons = (details.seasons ?? []).filter(({ season_number }) => season_number > 0).sort((a, b) => a.season_number - b.season_number);
		const seen = readSeen(library.frontmatter(media), seasons.map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })));

		// During a break, only what comes out is announced
		const done = joinEpisodes(seen, plugin.skipped(library.frontmatter(media)));
		if (countSeen(seen) > 0 && media.status !== 'Paused') {
			const count = await plugin.countAired(details) - countSeen(done);
			const current = seasons.find(season => (done.get(season.season_number)?.size ?? 0) < (season.episode_count ?? 0));
			const next = count > 0 && current ? nextEpisode(await tmdb.season(id, current.season_number), done) : null;
			if (next && hasAired(next, today)) schedule.waiting.push({ media, details, next, count });
		}
		if (details.next_episode_to_air) {
			const episodes = await tmdb.season(id, details.next_episode_to_air.season_number);
			schedule.releases.push(...groupReleases(media, episodes.filter(({ season, number }) => !done.get(season)?.has(number)), today));
		}
	};
	const addFilm = async (media: Media, id: number) => {
		const date = await tmdb.releaseDate(id, settings.country) ?? media.releaseDate;
		if (date && date >= today) schedule.releases.push({ date, media, episodes: [] });
	};

	const items = library.all().filter(media => media.tmdbId !== null && (media.type === 'Series'
		? media.status !== 'Incomplete' && (isDue || !isEnded(media) || settings.ended.back.includes(media.tmdbId))
		: media.status === 'Watchlist' && (media.releaseDate === null || media.releaseDate >= shiftYear(today))));
	const { failed } = await runPool(items, 4, media => media.type === 'Series' ? addShow(media, media.tmdbId ?? 0) : addFilm(media, media.tmdbId ?? 0), isCancelled);
	// Removed from TMDB: it would fail every day
	const problems = failed.filter(({ error }) => !(error instanceof TmdbError && error.code === 'not-found'));
	if (isDue && problems.length === 0 && !isCancelled()) {
		settings.ended = { checkedOn: today, back };
		await plugin.keepSettings();
	}
	schedule.failed = failed.length;
	schedule.error = (problems[0] ?? failed[0])?.error ?? null;
	schedule.releases.sort((a, b) => a.date.localeCompare(b.date) || a.media.title.localeCompare(b.media.title));
	schedule.waiting.sort((a, b) => (b.next.airDate ?? '').localeCompare(a.next.airDate ?? '') || a.media.title.localeCompare(b.media.title));
	return schedule;
}

// A film can come out in a country long after its first release
function shiftYear(today: string): string {
	return `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
}
