import { type SeenEpisodes } from './episodes';
import { writeCsv, type ExportedTitle } from './export';
import { isBetweenSteps, ratingFor, type RatedSite, type Rounding } from './exportRatings';
import { WATCHED_STATUSES } from './media';
import { instantOf } from './remote';

// Files that other sites import. Each format comes from the site itself.
export type TitleToSend = ExportedTitle & { seen: SeenEpisodes };

const isSeen = ({ media }: TitleToSend) => WATCHED_STATUSES.includes(media.status);
const isToWatch = ({ media }: TitleToSend) => media.status === 'Watchlist';
const listEpisodes = (seen: SeenEpisodes) => Array.from(seen).sort(([a], [b]) => a - b).flatMap(([season, numbers]) => Array.from(numbers).sort((a, b) => a - b).map(number => ({ season, number })));

// The day the note was created, when the user wants it for a date
export function withEstimatedDay(title: TitleToSend): TitleToSend {
	const { media, viewings } = title;
	return media.type === 'Movie' && media.isDateEstimated && viewings.length === 0 ? { ...title, viewings: media.watched.map(date => ({ date, rating: null, comment: '' })) } : title;
}

// Old notes only count the episodes: nothing says which ones
export const countOnly = (titles: TitleToSend[]) => titles.filter(({ media, seen }) => media.type === 'Series' && media.episodesSeen > 0 && seen.size === 0).length;

// The titles with a rating that one of these sites cannot take as it is
export function toRound(titles: TitleToSend[], sites: readonly RatedSite[]): { title: TitleToSend; rating: number; sites: RatedSite[] }[] {
	const sent: Record<RatedSite, (title: TitleToSend) => boolean> = {
		letterboxd: title => title.media.type === 'Movie' && isSeen(title),
		trakt: title => title.media.tmdbId !== null && (title.media.type === 'Series' || isSeen(title) || isToWatch(title)),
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

// https://github.com/trakt/trakt-web: "unknown" is a viewing without a date
export const TRAKT_LINES = 5000;
export function traktFile(titles: TitleToSend[], today: string, rounding: Rounding = 'nearest'): string {
	const rows = titles.filter(({ media }) => media.tmdbId !== null).flatMap(title => {
		const { media, viewings, seen } = title;
		const rating = ratingFor('trakt', media.rating, rounding);
		const line = (type: string, season: number | null, number: number | null, watchedAt: string, listedAt: string, rated: number | null) =>
			[type, media.tmdbId, media.title, media.year, season, number, watchedAt, listedAt, rated];
		if (media.type === 'Movie') {
			if (!isSeen(title)) return isToWatch(title) ? [line('movie', null, null, '', today, rating)] : [];
			const dates = viewings.length > 0 ? viewings.map(({ date }) => date) : ['unknown'];
			return dates.map((date, i) => line('movie', null, null, date, '', i === dates.length - 1 ? rating : null));
		}
		const own = isToWatch(title) ? [line('show', null, null, '', today, rating)] : rating !== null ? [line('show', null, null, '', '', rating)] : [];
		return [...own, ...listEpisodes(seen).map(({ season, number }) => line('episode', season, number, 'unknown', '', null))];
	});
	return writeCsv(['media_type', 'tmdb_id', 'title', 'year', 'season', 'episode', 'watched_at', 'watchlisted_at', 'rating'], rows);
}

// Read by Simkl and by TMDB. Only the last episode has a place in it.
const SIMKL_STATUS: Record<string, string> = { Watched: 'completed', Complete: 'completed', Watchlist: 'plan to watch', 'In Progress': 'watching', Paused: 'on hold', Incomplete: 'dropped' };
export function simklFile(titles: TitleToSend[], rounding: Rounding = 'nearest'): string {
	return writeCsv(['SIMKL_ID', 'Title', 'Type', 'Year', 'Watchlist', 'LastEpWatched', 'WatchedDate', 'Rating', 'Memo', 'TVDB', 'TMDB', 'IMDB'], titles.filter(({ media }) => SIMKL_STATUS[media.status]).map(({ media, viewings, seen }) => {
		const last = listEpisodes(seen).filter(({ season }) => season > 0).pop();
		const viewing = viewings[viewings.length - 1];
		return ['', media.title, media.type === 'Movie' ? 'movie' : 'tv', media.year, SIMKL_STATUS[media.status] ?? '', last ? `s${last.season}e${last.number}` : '', viewing?.date ?? '', ratingFor('simkl', media.rating, rounding), viewing?.comment ?? '', '', media.tmdbId, ''];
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
	return writeCsv(['media_id', 'source', 'media_type', 'title', 'image', 'season_number', 'episode_number', 'score', 'status', 'notes', 'start_date', 'end_date', 'progress'], titles.filter(({ media }) => media.tmdbId !== null && YAMTRACK_STATUS[media.status]).flatMap(({ media, viewings, seen }) => {
		const status = YAMTRACK_STATUS[media.status] ?? '';
		const line = (type: string, season: number | null, number: number | null, score: number | null, state: string, notes = '', date = '', started = '') =>
			[media.tmdbId, 'tmdb', type, media.title, '', season, number, score, state, notes, yamtrackTime(started), yamtrackTime(date), ''];
		const rating = ratingFor('yamtrack', media.rating, rounding);
		if (media.type === 'Movie') return status === 'Completed' && viewings.length > 0 ? viewings.map(({ date, started, comment }) => line('movie', null, null, rating, status, comment, date, started)) : [line('movie', null, null, rating, status)];
		return [line('tv', null, null, rating, status), ...Array.from(seen).sort(([a], [b]) => a - b).flatMap(([season, numbers]) => [
			line('season', season, null, null, status === 'Completed' ? status : 'In progress'),
			...Array.from(numbers).sort((a, b) => a - b).map(number => line('episode', season, number, null, 'Completed')),
		])];
	}));
}
