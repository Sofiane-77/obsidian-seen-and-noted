import { datesOf, type EpisodeDates } from './episodeDates';
import { episodeKey, type EpisodeNote } from './episodeNotes';
import { type SeenEpisodes } from './episodes';
import { writeCsv, type ExportedTitle } from './export';
import { isBetweenSteps, ratingFor, type RatedSite, type Rounding } from './exportRatings';
import { STATUSES, WATCHED_STATUSES } from './media';
import { instantOf } from './remote';

// Files that other sites import. Each format comes from the site itself.
export type TitleToSend = ExportedTitle & { seen: SeenEpisodes; episodeDates?: EpisodeDates; episodeNotes?: Map<string, EpisodeNote>; undated?: number };

const isSeen = ({ media }: TitleToSend) => WATCHED_STATUSES.includes(media.status);
const isToWatch = ({ media }: TitleToSend) => media.status === 'Watchlist';
const listEpisodes = (seen: SeenEpisodes) => Array.from(seen).sort(([a], [b]) => a - b).flatMap(([season, numbers]) => Array.from(numbers).sort((a, b) => a - b).map(number => ({ season, number })));

// A status that means nothing here, or none at all: what was seen says it
export function withSiteStatus<T extends TitleToSend>(title: T): T {
	const { media, viewings, seen } = title;
	if ((STATUSES as readonly string[]).includes(media.status)) return title;
	const status = media.type === 'Series' ? seen.size > 0 ? 'In Progress' : '' : viewings.length > 0 ? 'Watched' : '';
	return status ? { ...title, media: { ...media, status } } : title;
}

// A line per viewing of an episode. Empty: nobody knows the day.
const daysOf = ({ episodeDates }: TitleToSend, episode: { season: number; number: number }): string[] => {
	const days = episodeDates ? datesOf(episodeDates, episode) : [];
	return days.length > 0 ? days : [''];
};

// The day the note was created, when the user wants it for a date
export function withEstimatedDay(title: TitleToSend): TitleToSend {
	const { media, viewings } = title;
	return media.type === 'Movie' && media.isDateEstimated && viewings.length === 0 ? { ...title, viewings: media.watched.map(date => ({ date, rating: null, comment: '' })) } : title;
}

// Old notes only count the episodes: nothing says which ones
export const countOnly = (titles: TitleToSend[]) => titles.filter(({ media, seen }) => media.type === 'Series' && media.episodesSeen > 0 && seen.size === 0).length;

// A movie seen on days nobody remembers, once at least when nothing else says it was seen
const timesWithoutDay = ({ viewings, undated = 0 }: TitleToSend): number[] => Array.from({ length: Math.max(undated, viewings.length > 0 ? 0 : 1) }, (_, i) => i);

// How a site finds a title. Trakt also searches a movie by its name and asks. Yamtrack would take the first result.
export type NumberedSite = 'trakt' | 'yamtrack';
const isFoundBy = (site: NumberedSite, { type, tmdbId, imdbId, year }: TitleToSend['media']) =>
	tmdbId !== null || (site === 'trakt' && (imdbId !== '' || (type === 'Movie' && year !== null)));
export const leftOut = (site: NumberedSite, titles: TitleToSend[]) => titles.filter(title =>
	!isFoundBy(site, title.media) && (isSeen(title) || isToWatch(title) || title.seen.size > 0 || title.media.rating !== null));

// The titles with a rating that one of these sites cannot take as it is
export function toRound(titles: TitleToSend[], sites: readonly RatedSite[]): { title: TitleToSend; rating: number; sites: RatedSite[] }[] {
	const sent: Record<RatedSite, (title: TitleToSend) => boolean> = {
		letterboxd: title => title.media.type === 'Movie' && isSeen(title),
		trakt: title => isFoundBy('trakt', title.media) && (title.media.type === 'Series' || isSeen(title) || isToWatch(title)),
		simkl: ({ media }) => SIMKL_STATUS[media.status] !== undefined,
		senscritique: isSeen,
		yamtrack: ({ media }) => media.tmdbId !== null && YAMTRACK_STATUS[media.status] !== undefined,
	};
	return titles.flatMap(title => {
		// Only Letterboxd takes the ratings of the viewings
		const all = [title.media.rating, ...title.viewings.map(({ rating }) => rating)];
		const found = all.flatMap((rating, i) => {
			const wrong = sites.filter(site => (i === 0 || site === 'letterboxd') && sent[site](title) && isBetweenSteps(site, rating));
			return rating !== null && wrong.length > 0 ? [{ title, rating, sites: wrong }] : [];
		});
		return found.slice(0, 1);
	});
}

// https://github.com/trakt/trakt-web: "unknown" is a viewing without a date. A day alone is noon in universal time there: already tomorrow in Auckland.
export const TRAKT_LINES = 5000;
export function traktFile(titles: TitleToSend[], today: string, rounding: Rounding = 'nearest'): string {
	const rows = titles.filter(({ media }) => isFoundBy('trakt', media)).flatMap(title => {
		const { media, viewings, seen } = title;
		const rating = ratingFor('trakt', media.rating, rounding);
		const line = (type: string, season: number | null, number: number | null, watchedAt: string, listedAt: string, rated: number | null) =>
			[type, media.tmdbId, media.title, media.year, season, number, watchedAt, listedAt, rated, media.tmdbId === null ? media.imdbId : ''];
		if (media.type === 'Movie') {
			if (!isSeen(title)) return isToWatch(title) ? [line('movie', null, null, '', today, rating)] : [];
			const dates = [...viewings.map(({ date }) => instantOf(date)), ...timesWithoutDay(title).map(() => 'unknown')];
			return dates.map((date, i) => line('movie', null, null, date, '', i === dates.length - 1 ? rating : null));
		}
		const own = isToWatch(title) ? [line('show', null, null, '', today, rating)] : rating !== null ? [line('show', null, null, '', '', rating)] : [];
		return [...own, ...listEpisodes(seen).flatMap(episode => daysOf(title, episode).map(day => line('episode', episode.season, episode.number, day ? instantOf(day) : 'unknown', '', null)))];
	});
	return writeCsv(['media_type', 'tmdb_id', 'title', 'year', 'season', 'episode', 'watched_at', 'watchlisted_at', 'rating', 'imdb_id'], rows);
}

// Read by Simkl and by TMDB. Only the last episode has a place in it.
const SIMKL_STATUS: Record<string, string> = { Watched: 'completed', Complete: 'completed', Watchlist: 'plan to watch', 'In Progress': 'watching', Paused: 'on hold', Incomplete: 'dropped' };
export function simklFile(titles: TitleToSend[], rounding: Rounding = 'nearest'): string {
	return writeCsv(['SIMKL_ID', 'Title', 'Type', 'Year', 'Watchlist', 'LastEpWatched', 'WatchedDate', 'Rating', 'Memo', 'TVDB', 'TMDB', 'IMDB'], titles.filter(({ media }) => SIMKL_STATUS[media.status]).map(title => {
		const { media, viewings, seen } = title;
		const last = listEpisodes(seen).filter(({ season }) => season > 0).pop();
		const viewing = viewings[viewings.length - 1];
		return ['', media.title, media.type === 'Movie' ? 'movie' : 'tv', media.year, SIMKL_STATUS[media.status] ?? '', last ? `s${last.season}e${last.number}` : '', viewing?.date ?? (last ? daysOf(title, last).pop() : '') ?? '', ratingFor('simkl', media.rating, rounding), viewing?.comment ?? '', '', media.tmdbId, media.tmdbId === null ? media.imdbId : ''];
	}));
}

// https://www.senscritique.com/l-edito/post/comment_importer_ses_notes_sur_senscritique
export function sensCritiqueFile(titles: TitleToSend[], rounding: Rounding = 'nearest'): string {
	return writeCsv(['universe', 'title', 'release_date', 'rating', 'is_wishlisted', 'is_recommended', 'is_done'], titles.filter(title => isSeen(title) || isToWatch(title)).map(title => [
		title.media.type === 'Movie' ? 'movie' : 'tvshow', title.media.title.slice(0, 255), title.media.year, isSeen(title) ? ratingFor('senscritique', title.media.rating, rounding) : null, isToWatch(title), false, isSeen(title),
	]));
}

// https://github.com/FuzzyGrim/Yamtrack: a line per viewing, per season and per episode
const YAMTRACK_STATUS: Record<string, string> = { Watched: 'Completed', Complete: 'Completed', Watchlist: 'Planning', 'In Progress': 'In progress', Paused: 'Paused', Incomplete: 'Dropped' };
const yamtrackTime = (day: string): string => day && instantOf(day).replace('T', ' ').replace('.000Z', '+00:00');
export function yamtrackFile(titles: TitleToSend[], rounding: Rounding = 'nearest'): string {
	return writeCsv(['media_id', 'source', 'media_type', 'title', 'image', 'season_number', 'episode_number', 'score', 'status', 'notes', 'start_date', 'end_date', 'progress'], titles.filter(({ media }) => media.tmdbId !== null && YAMTRACK_STATUS[media.status]).flatMap(title => {
		const { media, viewings, seen } = title;
		const status = YAMTRACK_STATUS[media.status] ?? '';
		const line = (type: string, season: number | null, number: number | null, score: number | null, state: string, notes = '', date = '', started = '') =>
			[media.tmdbId, 'tmdb', type, media.title, '', season, number, score, state, notes, yamtrackTime(started), yamtrackTime(date), ''];
		const rating = ratingFor('yamtrack', media.rating, rounding);
		if (media.type === 'Movie') return status !== 'Completed' ? [line('movie', null, null, rating, status)] : [...viewings.map(({ date, started, comment }) => line('movie', null, null, rating, status, comment, date, started)), ...timesWithoutDay(title).map(() => line('movie', null, null, rating, status))];
		const noteOf = (season: number, number: number | null) => title.episodeNotes?.get(episodeKey({ season, number }));
		return [line('tv', null, null, rating, status), ...Array.from(seen).sort(([a], [b]) => a - b).flatMap(([season, numbers]) => [
			line('season', season, null, ratingFor('yamtrack', noteOf(season, null)?.rating ?? null, rounding), status === 'Completed' ? status : 'In progress', noteOf(season, null)?.comment ?? ''),
			...Array.from(numbers).sort((a, b) => a - b).flatMap(number => daysOf(title, { season, number }).map(day => line('episode', season, number, null, 'Completed', '', day))),
		])];
	}));
}
