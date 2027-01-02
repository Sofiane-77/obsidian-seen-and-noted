import { formatSeen, parseSeen, type SeenEpisodes } from './episodes';
import { ratingFor, type Rounding } from './exportRatings';
import { WATCHED_STATUSES, type Media } from './media';
import { toText, type Frontmatter } from './frontmatter';
import type { Viewing } from './viewings';

export interface ExportedTitle { media: Media; viewings: Viewing[] }

type Cell = string | number | boolean | null;

export function writeCsv(header: string[], rows: Cell[][]): string {
	const field = (value: Cell) => {
		const text = value === null ? '' : String(value);
		return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
	};
	return [header, ...rows].map(row => row.map(field).join(',')).join('\r\n') + '\r\n';
}

// https://letterboxd.com/about/importing-data/ Films only: Letterboxd does not track shows.
// It refuses a file over 1 MB
export const LETTERBOXD_BYTES = 1_000_000;
const LETTERBOXD = ['tmdbID', 'Title', 'Year', 'Directors', 'Rating', 'WatchedDate', 'Rewatch', 'Review'];
const isFilm = ({ media }: ExportedTitle) => media.type === 'Movie';

export function letterboxdFilms(titles: ExportedTitle[], useEstimated: boolean, rounding: Rounding = 'nearest'): string {
	return writeCsv(LETTERBOXD, titles.filter(title => isFilm(title) && WATCHED_STATUSES.includes(title.media.status)).flatMap(({ media, viewings }) => {
		const known: Viewing[] = viewings.length > 0 ? viewings : useEstimated && media.isDateEstimated ? media.watched.map(date => ({ date, rating: null, comment: '' })) : [];
		const film = [media.tmdbId, media.title, media.year, media.directors.join(', ')];
		// One line per viewing. The rating of the film is the one of the last.
		const lines: Viewing[] = known.length > 0 ? known : [{ date: '', rating: null, comment: '' }];
		return lines.map(({ date, rating, comment }, i) => [...film, ratingFor('letterboxd', i === lines.length - 1 ? media.rating ?? rating : rating, rounding), date, i > 0, comment]);
	}));
}

export function letterboxdWatchlist(titles: ExportedTitle[]): string {
	return writeCsv(LETTERBOXD.slice(0, 4), titles.filter(title => isFilm(title) && title.media.status === 'Watchlist')
		.map(({ media }) => [media.tmdbId, media.title, media.year, media.directors.join(', ')]));
}

// Everything, for a spreadsheet. The mark at the start gives Excel the accents.
export const USUAL_COLUMNS: readonly string[] = ['Type', 'Title', 'Original title', 'Year', 'TMDB ID', 'IMDb ID', 'Status', 'Rating', 'Watched', 'Started', 'Comments', 'With', 'Where', 'Quotes', 'Note created', 'Episodes seen', 'Episodes', 'Genres', 'Directors', 'Writers', 'Cast', 'Runtime', 'Age', 'Saga', 'Number in the saga', 'Network', 'Note', 'Favorite', 'To rewatch', 'Planned for', 'Planned at', 'Ratings by date', 'Episodes list', 'Lists'];
export const OWN_COLUMNS = ['Number in the saga', 'Note created'];
// Only when there are some: the usual column says what they mean, for the other apps
export const OWN_STATUS = 'Own status';
export const WARNINGS = 'Content warnings';
// The lines of a note, as they are: Seen & Noted reads them again
export const RAW_COLUMNS: Record<string, string> = {
	'Stopped at (minutes)': 'stopped_at', Moods: 'moods', 'Ratings by criterion': 'rating_details', 'Ratings of episodes': 'episode_notes', 'Days of episodes': 'episode_dates', 'Skipped episodes': 'skipped_episodes', 'Earlier runs': 'earlier_runs', 'Viewings in detail': 'watch_notes', 'Times seen without a date': 'seen_without_date', 'Added on': 'added',
};
const rawText = (value: unknown): string => Array.isArray(value) ? value.map(toText).filter(Boolean).join('\n') : typeof value === 'boolean' ? String(value) : toText(value);

// own: the properties the user has on the sheet
export function fullExport(titles: (ExportedTitle & { seen?: SeenEpisodes; lists?: string[]; raw?: Frontmatter })[], own: readonly string[] = []): string {
	const header = [...USUAL_COLUMNS];
	const hasOwn = titles.some(({ media }) => media.statusText !== media.status);
	if (hasOwn) header.push(OWN_STATUS);
	const hasWarnings = titles.some(({ media }) => media.warnings.length > 0);
	if (hasWarnings) header.push(WARNINGS);
	const has = (name: string) => titles.some(({ raw }) => rawText(raw?.[name]) !== '');
	const lines = Object.entries(RAW_COLUMNS).filter(([, name]) => has(name));
	const fields = own.filter(name => has(name) && !header.includes(name) && !(name in RAW_COLUMNS));
	const extra = [...lines.map(([, name]) => name), ...fields];
	header.push(...lines.map(([column]) => column), ...fields);
	return '\uFEFF' + writeCsv(header, titles.map(({ media, viewings, seen: everSeen, lists, raw = {} }) => { const seen = rawText(raw['earlier_runs']) ? parseSeen(raw['seen_episodes']) : everSeen; return [
		media.type, media.title, media.originalTitle, media.year, media.tmdbId, media.imdbId, media.status, media.rating,
		viewings.map(({ date }) => date).join(', '), [...viewings.flatMap(({ date, started }) => started ? [`${started} → ${date}`] : []), ...(media.started ? [media.started] : [])].join(', '), viewings.filter(({ comment }) => comment).map(({ date, comment }) => `${date}: ${comment}`).join('\n'),
		Array.from(new Set(viewings.flatMap(({ people }) => people ?? []))).join(', '), Array.from(new Set(viewings.flatMap(({ place }) => place || []))).join(', '), media.quotes.join('\n'),
		media.isDateEstimated ? media.watched.join(', ') : '',
		media.type === 'Series' ? media.episodesSeen : null, media.episodesTotal,
		media.genres.join(', '), media.directors.join(', '), media.writers.join(', '), media.cast.join(', '), media.runtime, media.age, media.collection, media.sagaNumber, media.networks.join(', '), media.path,
		media.isFavorite ? 'yes' : '', media.isRewatch ? 'yes' : '', media.planned, media.plannedAt,
		viewings.flatMap(({ date, rating }) => rating === null ? [] : [`${date}: ${rating}`]).join('\n'), seen ? formatSeen(seen).join(', ') : '', (lists ?? []).join('\n'), ...(hasOwn ? [media.statusText === media.status ? '' : media.statusText] : []), ...(hasWarnings ? [media.warnings.join(', ')] : []), ...extra.map(name => rawText(raw[name])),
	]; }));
}
