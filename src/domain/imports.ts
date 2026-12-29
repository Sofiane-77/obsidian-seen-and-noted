import { isMalXml, readMal, type AnimeList, type EpisodePart } from './anime';
import { parseCsv } from './csv';
import { parseDate, toLocalDate } from './dates';
import { toNumber, toText, type Frontmatter, type MediaType } from './media';
import { episodeKey, episodeNoteProperties, parseEpisodeNotes, type EpisodeNote } from './episodeNotes';
import { joinDates, type WatchedEpisode } from './episodeDates';
import { normalize } from './search';
import { isCritickerXml, isMovieLensLog, isPrime, readCritickerXml, readJson, readMovieLensLog, readPrime, repairFilmtipset } from './formats';
import { isNetflix, isNetflixRatings, joinNetflixRatings, netflixProfiles, readNetflix, readNetflixRatings, type Thumb, type ThumbValues } from './netflix';
import { isSimklCsv, isSimklJson, readSimklCsv, readSimklJson } from './simkl';
import { readTable, toImdbId, type ChosenColumns, type Row, type TableColumn } from './table';
import { isTvTime, readTvTime, withoutBulkDays } from './tvTime';
import { tidyRating } from './rating';
import { parseViewings, viewingProperties, type Viewing } from './viewings';

// Netflix and Prime Video give the name of an episode, not its number. null: the season is not said either.
export interface EpisodeName { season: number | null; name: string; dates?: string[] }
// How far a show was watched, when the export does not list its episodes
export type SeenUpTo = { season: number; number: number } | { count: number };

// One title of an export, whatever the site
export interface ImportedTitle {
	// null: IMDb and TMDB decide
	type: MediaType | null;
	title: string;
	// Another name of the same title, tried first. Empty: only one is known
	original: string;
	// Language of the title for TMDB. Empty: English
	language: string;
	year: number | null;
	tmdbId: number | null;
	tvdbId: number | null;
	imdbId: string;
	rating: number | null;
	isWatched: boolean;
	viewings: Viewing[];
	// To watch that day, there
	planned?: { date: string; place: string } | null;
	// Day the title was rated or ticked: not always the day it was watched
	markedOn: string | null;
	episodes: WatchedEpisode[];
	seenUpTo: SeenUpTo | null;
	// From the anime sites: placed once the seasons of TMDB are known
	parts: EpisodePart[];
	episodeNames: EpisodeName[];
	// Ratings of episodes and seasons
	episodeNotes: EpisodeNote[];
	// A comment without a viewing to go with
	comment: string;
	// The file does not say if it was seen: the user does
	isUnsure: boolean;
	// Empty: only isWatched is known
	status: string;
	lists: { name: string; position: number }[];
	// Named in the language of the account, and a show with something seen is not a show finished
	isNetflix: boolean;
	// When no film has this title, it is an episode of this show
	maybeEpisode: { show: string; name: string } | null;
	// Dated by an app: a film seen after midnight, or noted the day after, is the same viewing
	isFromPlayer: boolean;
	// Named in Japanese with our letters, which TMDB only knows as another title
	isAnime: boolean;
}

export type Json = Record<string, unknown>;

export function newTitle(values: Partial<ImportedTitle>): ImportedTitle {
	return { type: null, title: '', original: '', language: '', year: null, tmdbId: null, tvdbId: null, imdbId: '', rating: null, isWatched: false, viewings: [], markedOn: null, episodes: [], seenUpTo: null, parts: [], episodeNames: [], episodeNotes: [], comment: '', isUnsure: false, status: '', lists: [], isNetflix: false, maybeEpisode: null, isFromPlayer: false, isAnime: false, ...values };
}

// Out of 5, exactly: 8.7 out of 10 is 4.35
export function toRating(value: unknown, scale: number): number | null {
	const rating = toNumber(value);
	return rating !== null && rating > 0 ? tidyRating(rating * 5 / scale) : null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#039': "'", apos: "'", nbsp: ' ' };
export function plainText(html: string): string {
	return html.replace(/<[^>]*>/g, ' ').replace(/&(#?\w+);/g, (entity, name: string) => ENTITIES[name] ?? entity).replace(/\s+/g, ' ').trim();
}

// The same, with the lines and paragraphs of the text
export function plainLines(html: string): string {
	return html.replace(/<br\s*\/?>|<\/(?:div|li|h\d)>/gi, '\n').replace(/<\/(?:p|blockquote|ul|ol)>/gi, '\n\n').replace(/<[^>]*>/g, ' ').split(/\r\n?|\n/).map(plainText).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function mergeViewings(...lists: Viewing[][]): Viewing[] {
	const viewings = new Map<string, Viewing>();
	for (const viewing of lists.flat()) {
		const known = viewings.get(viewing.date);
		viewings.set(viewing.date, known ? { ...viewing, ...known, rating: known.rating ?? viewing.rating, comment: known.comment || viewing.comment } : { ...viewing });
	}
	return Array.from(viewings.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function mergeTitles(a: ImportedTitle, b: ImportedTitle): ImportedTitle {
	const episodes = new Map<string, WatchedEpisode>();
	for (const episode of [...a.episodes, ...b.episodes]) {
		const key = `${episode.season}-${episode.number}`;
		const dates = joinDates(episodes.get(key)?.dates, episode.dates);
		episodes.set(key, { season: episode.season, number: episode.number, ...(dates.length > 0 ? { dates } : {}) });
	}
	const notes = new Map([...b.episodeNotes, ...a.episodeNotes].map(note => [episodeKey(note), note]));
	return {
		type: a.type ?? b.type,
		title: a.title || b.title,
		original: a.original || b.original,
		language: a.title ? a.language : b.language,
		year: a.year ?? b.year,
		tmdbId: a.tmdbId ?? b.tmdbId,
		tvdbId: a.tvdbId ?? b.tvdbId,
		imdbId: a.imdbId || b.imdbId,
		rating: a.rating ?? b.rating,
		// A file that knows beats one that does not
		isWatched: a.isUnsure === b.isUnsure ? a.isWatched || b.isWatched : a.isUnsure ? b.isWatched : a.isWatched,
		isUnsure: a.isUnsure && b.isUnsure,
		comment: a.comment || b.comment,
		viewings: mergeViewings(a.viewings, b.viewings),
		planned: a.planned ?? b.planned ?? null,
		markedOn: a.markedOn ?? b.markedOn,
		episodes: Array.from(episodes.values()),
		seenUpTo: a.seenUpTo ?? b.seenUpTo,
		parts: [...a.parts, ...b.parts],
		episodeNames: [...a.episodeNames, ...b.episodeNames],
		episodeNotes: Array.from(notes.values()),
		status: (a.status === 'Watchlist' ? b.status : '') || a.status || b.status,
		lists: [...a.lists, ...b.lists.filter(({ name }) => !a.lists.some(list => list.name === name))],
		isNetflix: a.isNetflix || b.isNetflix,
		maybeEpisode: a.maybeEpisode ?? b.maybeEpisode,
		isFromPlayer: a.isFromPlayer && b.isFromPlayer,
		isAnime: a.isAnime || b.isAnime,
	};
}

// The user does not want these dates
export function withoutEpisodeDates(title: ImportedTitle): ImportedTitle {
	return { ...title, episodes: title.episodes.map(({ season, number }) => ({ season, number })), episodeNames: title.episodeNames.map(({ season, name }) => ({ season, name })) };
}

export const dated = (date: string | null): { dates?: string[] } => date ? { dates: [date] } : {};

// diary.csv, reviews.csv, ratings.csv, watched.csv and watchlist.csv
function readLetterboxd(rows: Row[], isWatchlist: boolean): ImportedTitle[] {
	return rows.map(row => {
		const date = parseDate(row['Watched Date']);
		const isDiary = 'Watched Date' in row;
		const rating = toRating(row['Rating'], 5);
		return newTitle({
			type: 'Movie',
			title: row['Name'] ?? '',
			year: toNumber(row['Year']),
			// The rating of a diary line belongs to that viewing. ratings.csv has the one of the film.
			rating: isDiary ? null : rating,
			isWatched: !isWatchlist,
			viewings: date ? [{ date, rating, comment: plainLines(row['Review'] ?? '') }] : [],
			markedOn: isWatchlist || isDiary ? null : parseDate(row['Date']),
		});
	});
}

const IMDB_IGNORED = /episode|game|music|podcast/i;
function readImdb(rows: Row[], isWatchlist: boolean): ImportedTitle[] {
	// RatS writes the same columns, without the id when it does not know it
	return rows.filter(row => (toImdbId(row['Const'] ?? '') || row['Title']) && !IMDB_IGNORED.test(row['Title Type'] ?? '')).map(row => {
		// The watchlist also gives the rating of titles already seen
		const rating = toRating(row['Your Rating'], 10);
		return newTitle({
			title: row['Title'] ?? '',
			year: toNumber(row['Year']),
			imdbId: row['Const'] ?? '',
			rating,
			isWatched: !isWatchlist || rating !== null,
			markedOn: parseDate(row['Date Rated']),
		});
	});
}

export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
export const toObjects = (value: unknown): Json[] => Array.isArray(value) ? value.filter(isObject) : [];

export function toDay(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const date = new Date(value);
	// Trakt writes 1970 for "I do not know when"
	return Number.isNaN(date.getTime()) || date.getTime() < 86_400_000 ? null : toLocalDate(date);
}

// The files of Trakt are lists of { movie | show, episode?, seasons?, watched_at?, rating?, listed_at? }
function readTrakt(items: Json[], isWatchlist: boolean): ImportedTitle[] {
	return items.flatMap(item => {
		const isMovie = isObject(item['movie']);
		const media = isMovie ? item['movie'] : item['show'];
		if (!isObject(media)) return [];
		const watchedAt = item['watched_at'] ?? item['last_watched_at'];
		const hasRating = item['rating'] !== undefined;
		if (!watchedAt && !hasRating && !isWatchlist) return [];
		const episode = isObject(item['episode']) ? item['episode'] : null;
		const season = isObject(item['season']) ? item['season'] : null;
		// The rating of an episode or of a season is not the one of the show
		const part = isMovie ? null : episode ?? season;
		if (part && !watchedAt && !hasRating) return [];

		const episodes = toObjects(item['seasons']).flatMap(season => toObjects(season['episodes']).map((seen): WatchedEpisode => ({ season: toNumber(season['number']) ?? -1, number: toNumber(seen['number']) ?? 0, ...dated(toDay(seen['last_watched_at'])) })));
		if (episode) episodes.push({ season: toNumber(episode['season']) ?? -1, number: toNumber(episode['number']) ?? 0, ...dated(toDay(watchedAt)) });
		const partNote: EpisodeNote | null = part && {
			season: toNumber(episode ? episode['season'] : part['number']) ?? -1, number: episode ? toNumber(episode['number']) ?? 0 : null, rating: toRating(item['rating'], 10), comment: '',
		};
		const ids = isObject(media['ids']) ? media['ids'] : {};
		const date = isMovie ? toDay(watchedAt) : null;
		return [newTitle({
			type: isMovie ? 'Movie' : 'Series',
			title: toText(media['title']),
			year: toNumber(media['year']),
			tmdbId: toNumber(ids['tmdb']),
			imdbId: toText(ids['imdb']),
			rating: part ? null : toRating(item['rating'], 10),
			isWatched: !isWatchlist,
			viewings: date ? [{ date, rating: null, comment: '' }] : [],
			markedOn: isMovie ? toDay(item['rated_at']) : null,
			episodes: episodes.filter(({ season, number }) => season >= 0 && number > 0),
			episodeNotes: partNote && partNote.rating !== null && partNote.season >= 0 && partNote.number !== 0 ? [partNote] : [],
		})];
	});
}

export interface TextFile { name: string; text: string }
export interface ImportOptions {
	// What the ratings are out of, when the file does not say it
	scale?: number;
	// A Netflix account has several people
	profile?: string;
	// Its thumbs are not ratings: the user says what they are worth
	thumbs?: ThumbValues;
	// Columns the user explained
	columns?: ChosenColumns;
	// Where the titles of MyAnimeList are on TMDB
	animeList?: AnimeList;
	// Its seasons are rated one by one: the show gets their average
	ratesShow?: boolean;
}
export interface ImportResult {
	titles: ImportedTitle[];
	ignored: string[];
	guessedScale: number | null;
	profiles: string[];
	thumbs: Thumb[];
	// Of the tables that are not from a known site
	columns: TableColumn[];
	// Shows with several ratings, one for each season
	averaged: number;
}
interface Reading { averaged?: number; titles: ImportedTitle[]; guessedScale?: number | null; profiles?: string[]; thumbs?: Thumb[]; columns?: TableColumn[] }

// isKnownOnly: a zip is full of side files, and a guess would find films in them
function readFile({ name, text }: TextFile, options: ImportOptions, days: Map<string, string>, isKnownOnly: boolean): Reading {
	const path = name.toLowerCase();
	// Likes, personal lists and deleted entries have the same columns as the films seen
	if (/(^|\/)(likes|lists|deleted|orphaned)\//.test(path)) return { titles: [] };
	const isWatchlist = path.includes('watchlist');
	if (isMalXml(text)) return readMal(text, options.animeList ?? new Map<number, never>(), options.ratesShow);
	if (isCritickerXml(text)) return { titles: readCritickerXml(text) };
	let rows: Row[];
	if (/^\uFEFF?\s*[[{]/.test(text)) {
		const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
		if (isSimklJson(data)) return { titles: readSimklJson(data) };
		if (toObjects(data).some(item => isObject(item['movie']) || isObject(item['show']))) {
			const isPersonalList = /(^|\/)lists?-/.test(path) && !isWatchlist;
			return { titles: isPersonalList ? [] : readTrakt(toObjects(data), isWatchlist) };
		}
		const known = readJson(name, data);
		if ('titles' in known) return known;
		({ rows } = known);
	} else rows = parseCsv(repairFilmtipset(text));
	const columns = rows[0] ?? {};
	if (isSimklCsv(columns)) return { titles: readSimklCsv(rows) };
	if ('Const' in columns) return { titles: readImdb(rows, isWatchlist || 'Position' in columns) };
	if ('Name' in columns && 'Letterboxd URI' in columns) return { titles: readLetterboxd(rows, isWatchlist) };
	if (isPrime(columns)) return { titles: readPrime(rows) };
	if (isNetflixRatings(columns)) return { ...readNetflixRatings(rows, options.profile ?? null, options.thumbs ?? {}), profiles: netflixProfiles(rows) };
	if (isNetflix(columns)) return { titles: readNetflix(rows, options.profile ?? null), profiles: netflixProfiles(rows) };
	if (isKnownOnly) return { titles: [] };
	const table = readTable(name, rows, options.scale ?? null, days, options.columns);
	return /tv-?time/.test(path) ? { ...table, titles: withoutBulkDays(table.titles) } : table;
}

const hasIdentity = ({ title, tmdbId, tvdbId, imdbId }: ImportedTitle) => Boolean(title || tmdbId || tvdbId || imdbId);

function keyOf(title: ImportedTitle): string {
	if (title.tmdbId !== null) return `${title.type}-${title.tmdbId}`;
	// Netflix can have both the film and the show
	if (title.isNetflix && title.type !== 'Series') return `netflix-${title.type}-${normalize(title.title)}`;
	return title.imdbId || (title.title ? `${normalize(title.title)}-${title.year}` : `tvdb-${title.tvdbId}`);
}

// The files of one export complete each other. Unknown files are returned, never fatal.
export function readImport(files: TextFile[], options: ImportOptions = {}): ImportResult {
	const titles = new Map<string, ImportedTitle>();
	const result: ImportResult = { titles: [], ignored: [], guessedScale: null, profiles: [], thumbs: [], columns: [], averaged: 0 };
	const add = (found: ImportedTitle[]) => {
		for (const title of found.filter(hasIdentity)) {
			const key = keyOf(title);
			const known = titles.get(key);
			titles.set(key, known ? mergeTitles(known, title) : title);
		}
	};
	const attempt = (name: string, read: () => Reading): boolean => {
		try {
			const { titles: found, guessedScale, profiles, thumbs = [], columns = [], averaged = 0 } = read();
			add(found);
			result.averaged += averaged;
			result.guessedScale ??= guessedScale ?? null;
			result.profiles = Array.from(new Set([...result.profiles, ...profiles ?? []]));
			result.thumbs = Array.from(new Set([...result.thumbs, ...thumbs]));
			result.columns.push(...columns.filter(({ name }) => !result.columns.some(known => known.name === name)));
			return found.length > 0 || (profiles ?? []).length > 0;
		} catch {
			// Not the file of an export
			return false;
		}
	};
	// The files of TV Time only make sense together
	const tvTime = files.filter(({ name }) => isTvTime(name));
	const isLog = ({ text }: TextFile) => isMovieLensLog(parseCsv(text.slice(0, 2000))[0] ?? {});
	const logs = files.filter(isLog);
	const days = new Map(logs.flatMap(({ text }) => Array.from(readMovieLensLog(parseCsv(text)))));
	const others = files.filter(file => !tvTime.includes(file) && !logs.includes(file));
	const unknown = others.filter(file => !attempt(file.name, () => readFile(file, options, days, true)));
	if (tvTime.length > 0) attempt('TV Time', () => ({ titles: readTvTime(tvTime) }));
	const hasKnown = titles.size > 0;
	for (const file of unknown) {
		// Next to a known export, only the files chosen one by one are worth a guess
		if ((hasKnown && file.name.includes('/')) || !attempt(file.name, () => readFile(file, options, days, false))) result.ignored.push(file.name);
	}
	result.titles = joinNetflixRatings(Array.from(titles.values())).map(title => withShowStatus(withLastRating(title)));
	return result;
}

// One episode seen is not the whole show. The importer completes the shows that have none left.
function withShowStatus(title: ImportedTitle): ImportedTitle {
	if (title.type !== 'Series') return title;
	const status = title.status || (title.episodes.length + title.episodeNotes.length > 0 ? 'In Progress' : '');
	return status ? { ...title, status, isWatched: ['Complete', 'Watched'].includes(status) } : title;
}

function withLastRating(title: ImportedTitle): ImportedTitle {
	const rated = title.viewings.filter(({ rating }) => rating !== null);
	return title.rating === null ? { ...title, rating: rated[rated.length - 1]?.rating ?? null } : title;
}

export function withMarkedDate(title: ImportedTitle): ImportedTitle {
	return title.isWatched && title.viewings.length === 0 && title.markedOn ? { ...title, viewings: [{ date: title.markedOn, rating: null, comment: title.comment }], comment: '' } : title;
}

// For a show, only a day when it was finished: the other dates are the ones of its episodes
export const hasViewings = (type: MediaType, title: ImportedTitle) => type === 'Movie' || title.status === 'Complete';

const isNextTo = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 86_400_000;

export const plannedProperties = ({ date, place }: { date: string; place: string }): Frontmatter => ({ planned: date, ...(place ? { planned_at: place } : {}) });

// What an import adds to an existing note: it fills gaps and never replaces a value
export function importChanges(current: Frontmatter, type: MediaType, title: ImportedTitle): Frontmatter {
	const changes: Frontmatter = {};
	if (hasViewings(type, title)) {
		const before = parseViewings(current);
		const after = mergeViewings(before, title.isFromPlayer ? title.viewings.filter(({ date }) => !before.some(known => isNextTo(known.date, date))) : title.viewings);
		if (JSON.stringify(before) !== JSON.stringify(after)) Object.assign(changes, viewingProperties(after, current));
	}
	if (type === 'Series' && title.episodeNotes.length > 0) {
		const known = parseEpisodeNotes(current['episode_notes']);
		const added = title.episodeNotes.filter(note => (known.get(episodeKey(note))?.rating ?? null) === null)
			.map(note => ({ ...note, comment: known.get(episodeKey(note))?.comment ?? note.comment }));
		if (added.length > 0) Object.assign(changes, episodeNoteProperties(current, added));
	}
	if (title.rating !== null && !((toNumber(current['Rating']) ?? 0) > 0)) changes['Rating'] = title.rating;
	const status = title.status || (title.isWatched ? 'Watched' : 'Watchlist');
	if (status !== 'Watchlist' && ['', 'Watchlist'].includes(toText(current['Status']))) changes['Status'] = status;
	if (title.planned && !toText(current['planned'])) Object.assign(changes, plannedProperties(title.planned));
	return changes;
}

export interface Candidate {
	id: number;
	title: string;
	originalTitle: string;
	year: string;
	votes: number;
	posterPath?: string | null;
	isAnimated?: boolean;
}

export const simplify = (title: string) => normalize(title).replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');

// A wrong film is worse than a missing one: without an obvious match, the user decides
export function pickMatch(candidates: Candidate[], title: string, year: number | null): number | null {
	const expected = simplify(title);
	const same = candidates.filter(candidate => [candidate.title, candidate.originalTitle].some(name => simplify(name) === expected));
	const byYear = (gap: number) => same.filter(candidate => year !== null && candidate.year !== '' && Math.abs(Number(candidate.year) - year) <= gap);
	const matches = (year === null ? same : byYear(0).length > 0 ? byYear(0) : byYear(1)).sort((a, b) => b.votes - a.votes);
	const [best, second] = matches;
	if (!best) return null;
	return !second || best.votes >= Math.max(20, second.votes * 10) ? best.id : null;
}
