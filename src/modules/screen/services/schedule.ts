import { toLocalDate } from '../domain/dates';
import { countSeen, hasAired, joinEpisodes, nextEpisode, readSeen, type Episode } from '../domain/episodes';
import type { Media } from '../domain/media';
import type { TmdbDetails } from '../domain/properties';
import { groupReleases, isCheckDue, type Release } from '../domain/schedule';
import type { ScreenModule } from '../module';
import { runPool } from '../../../core/pool';
import { TmdbError } from '../providers/tmdb';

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

// What comes next in a show, when it is already out
export async function nextWaiting(plugin: ScreenModule, media: Media, details: TmdbDetails): Promise<Waiting | null> {
	const { library } = plugin;
	const seasons = usualSeasons(details);
	const done = joinEpisodes(seenIn(plugin, media, seasons), plugin.episodes.skipped(library.notes.frontmatter(media)));
	const count = await plugin.episodes.countAired(details) - countSeen(done);
	const current = seasons.find(season => (done.get(season.season_number)?.size ?? 0) < (season.episode_count ?? 0));
	const next = count > 0 && current ? nextEpisode(await plugin.details.season(details, current.season_number), done) : null;
	return next && hasAired(next, toLocalDate(new Date())) ? { media, details, next, count } : null;
}

const usualSeasons = (details: TmdbDetails) => (details.seasons ?? []).filter(({ season_number }) => season_number > 0).sort((a, b) => a.season_number - b.season_number);
const seenIn = (plugin: ScreenModule, media: Media, seasons: ReturnType<typeof usualSeasons>) =>
	readSeen(plugin.library.notes.frontmatter(media), seasons.map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })));

// since: an earlier day, for what came out in the meantime
// Episodes and films to come, and the episodes already out of the shows being watched
export async function releases(plugin: ScreenModule, isCancelled: () => boolean, since = toLocalDate(new Date())): Promise<Schedule> {
	const { library, tmdb, settings } = plugin;
	const today = toLocalDate(new Date());
	const isDue = isCheckDue(settings.ended.checkedOn, today);
	const back: number[] = [];
	const isEnded = (media: Media) => media.status === 'Complete' && library.notes.frontmatter(media)['in_production'] === 'No';
	const schedule: Schedule = { waiting: [], releases: [], failed: 0, error: null };

	const addShow = async (media: Media, id: number | null) => {
		// Another site knows the ones that TMDB does not have
		const details = id === null ? await plugin.details.showDetails(media) : await tmdb.details('Series', id);
		if (isEnded(media)) {
			if (details.in_production === false && !details.next_episode_to_air) return;
			if (id !== null) back.push(id);
		}
		const seen = seenIn(plugin, media, usualSeasons(details));

		// During a break, only what comes out is announced
		const done = joinEpisodes(seen, plugin.episodes.skipped(library.notes.frontmatter(media)));
		if (countSeen(seen) > 0 && media.status !== 'Paused') {
			const waiting = await nextWaiting(plugin, media, details);
			if (waiting) schedule.waiting.push(waiting);
		}
		if (details.next_episode_to_air) {
			const episodes = await plugin.details.season(details, details.next_episode_to_air.season_number);
			schedule.releases.push(...groupReleases(media, episodes.filter(({ season, number }) => !done.get(season)?.has(number)), since));
		}
	};
	const addFilm = async (media: Media, id: number) => {
		const date = await tmdb.releaseDate(id, settings.country) ?? media.releaseDate;
		if (date && date >= since) schedule.releases.push({ date, media, episodes: [] });
	};

	const items = library.all().filter(media => (media.tmdbId !== null || (media.foundOn !== '' && media.type === 'Series')) && (media.type === 'Series'
		? media.status !== 'Incomplete' && (isDue || !isEnded(media) || (media.tmdbId !== null && settings.ended.back.includes(media.tmdbId)))
		: media.status === 'Watchlist' && (media.releaseDate === null || media.releaseDate >= shiftYear(today))));
	const { failed } = await runPool(items, 4, media => media.type === 'Series' ? addShow(media, media.tmdbId) : addFilm(media, media.tmdbId ?? 0), isCancelled);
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
