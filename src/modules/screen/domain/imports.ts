import { undatedOf, undatedProperty, undatedTimes } from './timesSeen';
import { isMalXml, readMal, type AnimeList, type EpisodePart } from './anime';
import { parseCsv } from './csv';
import { parseDate, toLocalDate } from './dates';
import { keepOwn, meaningOf, ownStatus, type MediaType } from './media';
import { toNumber, toText, type Frontmatter } from './frontmatter';
import { episodeKey, episodeNoteProperties, parseEpisodeNotes, type EpisodeNote } from './episodeNotes';
import { joinDates, type WatchedEpisode } from './episodeDates';
import type { Found } from './elsewhere';
import { normalize } from './search';
import { isCritickerXml, isMovieLensLog, isPrime, readCritickerXml, readJson, readMovieLensLog, readPrime, repairFilmtipset } from './formats';
import { isNetflix, isNetflixRatings, joinNetflixRatings, netflixProfiles, readNetflix, readNetflixRatings, type Thumb, type ThumbValues } from './netflix';
import { isSimklCsv, isSimklJson, readSimklCsv, readSimklJson } from './simkl';
import { isNotionTable, isPartOfNotion } from './notion';
import { readTable, toImdbId, type ChosenColumns, type Row, type TableColumn } from './table';
import { isTvTime, readTvTime, withoutBulkDays } from './tvTime';
import { tidyRating } from './rating';
import { parseViewings, viewingProperties, type Viewing } from './viewings';
import { joinWarnings, readWarnings } from './warnings';

// Netflix and Prime Video give the name of an episode, not its number. null: the season is not said either.
// rating and comment: Letterboxd has a few episodes among its films
export interface EpisodeName { season: number | null; name: string; dates?: string[]; rating?: number | null; comment?: string }
// How far a show was watched, when the export does not list its episodes
export type SeenUpTo = { season: number; number: number } | { count: number };

// One title of an export, whatever the site
// What has no place here. It is kept in a folded block of the note.
export const EXTRAS = ['priority', 'mood', 'tags', 'reason', 'timesSeen', 'place', 'owned'] as const;
export interface Extra { name: typeof EXTRAS[number] | (string & {}); value: string }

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
	// The one added by the user, when the file names it
	ownStatus?: string;
	warnings?: string[];
	// Lines of a note, from our own export
	raw?: Frontmatter;
	lists: { name: string; position: number }[];
	isFavorite: boolean;
	// To see again
	isRewatch: boolean;
	// The day a movie in progress was started
	started: string | null;
	// The day it came in the other plugin
	addedOn?: string | null;
	extras: Extra[];
	// The site, the plugin or the file, and what the user wrote in its note
	from: string;
	text: string;
	// In a list, liked or commented, and nothing says that it was seen or is to be
	isOnlyListed: boolean;
	// Named in the language of the account, and a show with something seen is not a show finished
	isNetflix: boolean;
	// When no film has this title, it is an episode of this show
	maybeEpisode: { show: string; name: string } | null;
	// Dated by an app: a film seen after midnight, or noted the day after, is the same viewing
	isFromPlayer: boolean;
	// Named in Japanese with our letters, which TMDB only knows as another title
	isAnime: boolean;
	// TMDB does not have it: the page of the other site that does
	elsewhere?: Found;
}

export type Json = Record<string, unknown>;

export function newTitle(values: Partial<ImportedTitle>): ImportedTitle {
	return { type: null, title: '', original: '', language: '', year: null, tmdbId: null, tvdbId: null, imdbId: '', rating: null, isWatched: false, viewings: [], markedOn: null, episodes: [], seenUpTo: null, parts: [], episodeNames: [], episodeNotes: [], comment: '', isUnsure: false, status: '', lists: [], isFavorite: false, isRewatch: false, started: null, extras: [], from: '', text: '', isOnlyListed: false, isNetflix: false, maybeEpisode: null, isFromPlayer: false, isAnime: false, ...values };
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

// One line for each name
export function joinExtras(extras: Extra[]): Extra[] {
	return Array.from(new Set<string>([...EXTRAS, ...extras.map(({ name }) => name)])).flatMap(name => {
		const values = new Set(extras.filter(extra => extra.name === name && extra.value.trim()).flatMap(({ value }) => name === 'tags' ? value.split(',').map(tag => tag.trim()).filter(Boolean) : [value.trim()]));
		return values.size > 0 ? [{ name, value: Array.from(values).join(', ') }] : [];
	});
}

// It goes with the status that is kept
function ownStatusOf(a: ImportedTitle, b: ImportedTitle): Pick<ImportedTitle, 'ownStatus'> {
	const kept = (a.status === 'Watchlist' && b.status) || !a.status ? b : a;
	const name = kept.ownStatus ?? (a.status === b.status ? a.ownStatus ?? b.ownStatus : undefined);
	return name ? { ownStatus: name } : {};
}
export const namedStatus = ({ ownStatus }: Pick<ImportedTitle, 'ownStatus'>, status: string) => ownStatus ? keepOwn(ownStatus, status) : status;

export function mergeTitles(a: ImportedTitle, b: ImportedTitle): ImportedTitle {
	const episodes = new Map<string, WatchedEpisode>();
	for (const episode of [...a.episodes, ...b.episodes]) {
		const key = `${episode.season}-${episode.number}`;
		const dates = joinDates(episodes.get(key)?.dates, episode.dates);
		episodes.set(key, { season: episode.season, number: episode.number, ...(dates.length > 0 ? { dates } : {}) });
	}
	const notes = new Map<string, EpisodeNote>();
	for (const note of [...a.episodeNotes, ...b.episodeNotes]) {
		const known = notes.get(episodeKey(note));
		notes.set(episodeKey(note), known ? { ...known, rating: known.rating ?? note.rating, comment: known.comment || note.comment } : note);
	}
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
		comment: Array.from(new Set([a.comment, b.comment])).filter(Boolean).join('\n\n'),
		viewings: mergeViewings(a.viewings, b.viewings),
		planned: a.planned ?? b.planned ?? null,
		markedOn: a.markedOn ?? b.markedOn,
		episodes: Array.from(episodes.values()),
		seenUpTo: a.seenUpTo ?? b.seenUpTo,
		parts: [...a.parts, ...b.parts],
		episodeNames: [...a.episodeNames, ...b.episodeNames],
		episodeNotes: Array.from(notes.values()),
		status: (a.status === 'Watchlist' ? b.status : '') || a.status || b.status,
		...ownStatusOf(a, b),
		...(a.elsewhere ?? b.elsewhere ? { elsewhere: a.elsewhere ?? b.elsewhere } : {}),
		...(a.warnings || b.warnings ? { warnings: joinWarnings(a.warnings ?? [], b.warnings ?? []) } : {}),
		lists: [...a.lists, ...b.lists.filter(({ name }) => !a.lists.some(list => list.name === name))],
		isFavorite: a.isFavorite || b.isFavorite,
		isRewatch: a.isRewatch || b.isRewatch,
		started: a.started ?? b.started,
		...(a.addedOn || b.addedOn ? { addedOn: [a.addedOn, b.addedOn].filter(Boolean).sort()[0] ?? null } : {}),
		extras: joinExtras([...a.extras, ...b.extras]),
		from: a.from || b.from,
		text: Array.from(new Set([a.text, b.text])).filter(Boolean).join('\n\n'),
		isOnlyListed: a.isOnlyListed && b.isOnlyListed,
		isNetflix: a.isNetflix || b.isNetflix,
		maybeEpisode: a.maybeEpisode ?? b.maybeEpisode,
		isFromPlayer: a.isFromPlayer && b.isFromPlayer,
		isAnime: a.isAnime || b.isAnime,
	};
}

// The user does not want these dates
export function withoutEpisodeDates(title: ImportedTitle): ImportedTitle {
	return { ...title, episodes: title.episodes.map(({ season, number }) => ({ season, number })), episodeNames: title.episodeNames.map(name => ({ ...name, dates: undefined })) };
}

export const dated = (date: string | null): { dates?: string[] } => date ? { dates: [date] } : {};

// diary.csv, reviews.csv, ratings.csv, watched.csv and watchlist.csv
function readLetterboxd(rows: Row[], isWatchlist: boolean): ImportedTitle[] {
	return rows.map(row => {
		const date = parseDate(row['Watched Date']);
		const isDiary = 'Watched Date' in row;
		const rating = toRating(row['Rating'], 5);
		const [, show = '', name = ''] = /^(.+?): (.+)$/.exec(row['Name'] ?? '') ?? [];
		return newTitle({
			type: 'Movie',
			title: row['Name'] ?? '',
			// "Black Mirror: San Junipero", or simply the name of a film
			maybeEpisode: show && !isWatchlist ? { show, name } : null,
			year: toNumber(row['Year']),
			// The rating of a diary line belongs to that viewing. ratings.csv has the one of the film.
			rating: isDiary ? null : rating,
			isWatched: !isWatchlist,
			viewings: date ? [{ date, rating, comment: plainLines(row['Review'] ?? '') }] : [],
			comment: date ? '' : plainLines(row['Review'] ?? ''),
			extras: joinExtras([{ name: 'tags', value: row['Tags'] ?? '' }, { name: 'Rewatch', value: row['Rewatch'] ?? '' }]),
			markedOn: isWatchlist || isDiary ? null : parseDate(row['Date']),
		});
	});
}

// likes/films.csv
const readLikes = (rows: Row[]): ImportedTitle[] => rows.map(row => newTitle({ type: 'Movie', title: row['Name'] ?? '', year: toNumber(row['Year']), isFavorite: true, isOnlyListed: true }));

// lists/*.csv: two tables, one about the list and one with its films
const LIST_COLUMNS = /^Position,Name,Year,/m;
const isLetterboxdList = (text: string) => /^\uFEFF?Letterboxd list export/.test(text) && LIST_COLUMNS.test(text);
function readLetterboxdList(text: string): ImportedTitle[] {
	const start = text.search(LIST_COLUMNS);
	const name = parseCsv(text.slice(0, start).replace(/^.*\r?\n/, ''))[0]?.['Name']?.trim();
	if (!name) return [];
	return parseCsv(text.slice(start)).map((row, i) => newTitle({ type: 'Movie', title: row['Name'] ?? '', year: toNumber(row['Year']), lists: [{ name, position: toNumber(row['Position']) ?? i + 1 }], comment: plainLines(row['Description'] ?? ''), isOnlyListed: true }));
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
			// What the user wrote next to a title of a list
			comment: plainLines(row['Description'] ?? ''),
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
// list: the name of a list of the user. comments and notes say { comment: { comment } } and { note: { notes } }.
// isOwned: the collection, what the user has at home. It has seasons too, that nobody said were seen.
interface TraktFile { list?: string; page?: number; isFavorite?: boolean; isOwned?: boolean }
function readTrakt(items: Json[], isWatchlist: boolean, { list = '', page = 0, isFavorite = false, isOwned = false }: TraktFile = {}): ImportedTitle[] {
	return items.flatMap((item, i) => {
		const isMovie = isObject(item['movie']);
		const media = isMovie ? item['movie'] : item['show'];
		if (!isObject(media)) return [];
		const watchedAt = item['watched_at'] ?? item['last_watched_at'];
		const hasRating = item['rating'] !== undefined;
		const comment = (isObject(item['comment']) ? toText(item['comment']['comment']) : isObject(item['note']) ? toText(item['note']['notes']) : toText(item['notes'])).trim();
		const isOnlyListed = !watchedAt && !hasRating && !isWatchlist;
		if (isOnlyListed && !comment && !list && !isFavorite) return [];
		const episode = isObject(item['episode']) ? item['episode'] : null;
		const season = isObject(item['season']) ? item['season'] : null;
		// The rating of an episode or of a season is not the one of the show
		const part = isMovie ? null : episode ?? season;
		if (part && !watchedAt && !hasRating && !comment) return [];

		const episodes = (isOwned ? [] : toObjects(item['seasons'])).flatMap(season => toObjects(season['episodes']).map((seen): WatchedEpisode => ({ season: toNumber(season['number']) ?? -1, number: toNumber(seen['number']) ?? 0, ...dated(toDay(seen['last_watched_at'])) })));
		if (episode && !isOnlyListed) episodes.push({ season: toNumber(episode['season']) ?? -1, number: toNumber(episode['number']) ?? 0, ...dated(toDay(watchedAt)) });
		const partNote: EpisodeNote | null = part && {
			season: toNumber(episode ? episode['season'] : part['number']) ?? -1, number: episode ? toNumber(episode['number']) ?? 0 : null, rating: toRating(item['rating'], 10), comment,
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
			isWatched: !isWatchlist && !isOnlyListed,
			isOnlyListed,
			isFavorite,
			comment: part ? '' : comment,
			extras: joinExtras([
				{ name: 'timesSeen', value: isMovie && (toNumber(item['plays']) ?? 0) > 1 ? String(item['plays']) : '' },
				{ name: 'owned', value: isOwned ? ownedAs(item) : '' },
			]),
			lists: list ? [{ name: list, position: toNumber(item['rank']) ?? page * PAGE + i + 1 }] : [],
			viewings: date ? [{ date, rating: null, comment: '' }] : [],
			markedOn: isMovie ? toDay(item['rated_at']) : null,
			episodes: episodes.filter(({ season, number }) => season >= 0 && number > 0),
			episodeNotes: partNote && (partNote.rating !== null || partNote.comment) && partNote.season >= 0 && partNote.number !== 0 ? [partNote] : [],
		})];
	});
}

// Long files are cut: "lists-list-12-best-1.json", "lists-list-12-best-2.json"
const PAGE = 100_000;
const pageOf = (path: string) => Number(/-(\d{1,3})\.json$/.exec(path)?.[1] ?? 0);

// "bluray, uhd_4k, 2024-01-02"
function ownedAs(item: Json): string {
	const about = isObject(item['metadata']) ? item['metadata'] : item;
	return [...['media_type', 'resolution'].map(name => toText(about[name])), toDay(item['collected_at'] ?? item['last_collected_at']) ?? ''].filter(Boolean).join(', ');
}
const isCollection = (path: string, items: Json[]) => /(^|\/)[^/]*collection[^/]*\.json$/.test(path) && !/(^|\/)lists?-/.test(path) || items.some(item => 'collected_at' in item || 'last_collected_at' in item);

// They describe the other files and have no film to import
const isTraktSide = (name: string) => /(^|\/)(lists-lists|hidden-[\w-]+)\.json$/i.test(name);

// "lists-list-12-best-of-2024.json". Its real name is in the file that describes the lists, that its number finds after a new name.
function traktListName(path: string, names: ReadonlyMap<string, string> = new Map()): string {
	const [, id = '', slug = ''] = /^lists?-(?:list-)?(?:(\d+)-)?(.*)\.json$/.exec(path.split('/').pop() ?? path) ?? [];
	const words = slug.replace(/-/g, ' ').trim();
	return names.get(id) ?? names.get(slug) ?? words.charAt(0).toUpperCase() + words.slice(1);
}

// Shows the user gave up. Before Trakt had a button for it, they were hidden from both the calendar and the progress.
function traktDropped(files: TextFile[]): Set<string> {
	const found = new Map<string, Set<string>>();
	for (const { name, text } of files) {
		const place = /(^|\/)hidden[^/]*?(dropped|calendar|progress[_-]watched)[^/]*\.json$/i.exec(name)?.[2]?.toLowerCase().replace('_', '-');
		if (!place) continue;
		try {
			for (const { show, season } of toObjects(JSON.parse(text))) {
				if (!isObject(show) || season) continue;
				const key = traktKey(show);
				found.set(key, (found.get(key) ?? new Set()).add(place));
			}
		} catch {
			// Reported with the other files
		}
	}
	return new Set(Array.from(found).filter(([, places]) => places.has('dropped') || places.size > 1).map(([key]) => key));
}
function traktKey(show: Json): string {
	const ids = isObject(show['ids']) ? show['ids'] : {};
	return keyOf(newTitle({ type: 'Series', title: toText(show['title']), year: toNumber(show['year']), tmdbId: toNumber(ids['tmdb']), imdbId: toText(ids['imdb']) }));
}

function traktListNames(files: TextFile[]): Map<string, string> {
	const names = new Map<string, string>();
	for (const { name, text } of files) {
		if (!/(^|\/)lists?[^/]*\.json$/i.test(name)) continue;
		try {
			for (const list of toObjects(JSON.parse(text))) if (!list['movie'] && !list['show'] && isObject(list['ids']) && toText(list['name'])) {
				names.set(toText(list['ids']['slug']), toText(list['name']));
				if (list['ids']['trakt']) names.set(String(toNumber(list['ids']['trakt'])), toText(list['name']));
			}
		} catch {
			// Reported with the other files
		}
	}
	return names;
}

export interface TextFile { name: string; text: string }
export interface ImportOptions {
	// What the ratings are out of, when the file does not say it
	scale?: number;
	// A Netflix account has several people
	profile?: string;
	// Its thumbs are not ratings: the user says what they are worth
	thumbs?: ThumbValues;
	// The pages of Notion that go with its table
	pages?: TextFile[];
	// Columns the user explained
	columns?: ChosenColumns;
	// Where the titles of MyAnimeList are on TMDB
	animeList?: AnimeList;
	// Its seasons are rated one by one: the show gets their average
	ratesShow?: boolean;
	// The collection of Trakt becomes a list
	listsOwned?: boolean;
	// Names of the lists of Trakt, by their place in its addresses
	listNames?: ReadonlyMap<string, string>;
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
	// Titles of a collection: what the user has at home
	owned: number;
}
// site: null when only the name of the file says something
interface Reading { site?: string; averaged?: number; owned?: number; titles: ImportedTitle[]; guessedScale?: number | null; profiles?: string[]; thumbs?: Thumb[]; columns?: TableColumn[] }

// isKnownOnly: a zip is full of side files, and a guess would find films in them
function readFile({ name, text }: TextFile, options: ImportOptions, days: Map<string, string>, isKnownOnly: boolean): Reading {
	const path = name.toLowerCase();
	if (/(^|\/)(deleted|orphaned)\//.test(path)) return { titles: [] };
	if (isLetterboxdList(text)) return { site: 'Letterboxd', titles: readLetterboxdList(text) };
	// Likes have the same columns as the films seen. The ones of reviews and lists are about other people.
	if (/(^|\/)likes\/films\.csv$/.test(path)) return { site: 'Letterboxd', titles: readLikes(parseCsv(text)) };
	if (/(^|\/)(likes|lists)\/[^/]*\.csv$/.test(path)) return { titles: [] };
	const isWatchlist = path.includes('watchlist');
	if (isMalXml(text)) return { site: 'MyAnimeList', ...readMal(text, options.animeList ?? new Map<number, never>(), options.ratesShow) };
	if (isCritickerXml(text)) return { site: 'Criticker', titles: readCritickerXml(text) };
	let rows: Row[];
	if (/^\uFEFF?\s*[[{]/.test(text)) {
		const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
		if (isSimklJson(data)) return { site: 'Simkl', titles: readSimklJson(data) };
		if (toObjects(data).some(item => isObject(item['movie']) || isObject(item['show']))) {
			const items = toObjects(data);
			if (isCollection(path, items)) {
				const titles = readTrakt(items, false, { list: 'Collection', page: pageOf(path), isOwned: true });
				return { site: 'Trakt', titles: options.listsOwned === false ? [] : titles, owned: titles.length };
			}
			const isPersonalList = /(^|\/)lists?-/.test(path) && !isWatchlist;
			const isFavorite = /favorites/.test(path);
			return { site: 'Trakt', titles: readTrakt(items, isWatchlist, { isFavorite, page: pageOf(path), list: isPersonalList && !isFavorite ? traktListName(path, options.listNames) : '' }) };
		}
		const known = readJson(name, data);
		if ('titles' in known) return known;
		({ rows } = known);
	} else rows = parseCsv(repairFilmtipset(text));
	const columns = rows[0] ?? {};
	if (isSimklCsv(columns)) return { site: 'Simkl', titles: readSimklCsv(rows) };
	if ('Const' in columns) return { site: 'IMDb', titles: readImdb(rows, isWatchlist || 'Position' in columns) };
	if ('Name' in columns && 'Letterboxd URI' in columns) return { site: 'Letterboxd', titles: readLetterboxd(rows, isWatchlist) };
	if (isPrime(columns)) return { titles: readPrime(rows) };
	if (isNetflixRatings(columns)) return { ...readNetflixRatings(rows, options.profile ?? null, options.thumbs ?? {}), profiles: netflixProfiles(rows) };
	if (isNetflix(columns)) return { titles: readNetflix(rows, options.profile ?? null), profiles: netflixProfiles(rows) };
	if (isKnownOnly) return { titles: [] };
	const table = readTable(name, rows, options.scale ?? null, days, options.columns, options.pages);
	if (isNotionTable(name)) return { site: 'Notion', ...table };
	return /tv-?time/.test(path) ? { ...table, titles: withoutBulkDays(table.titles) } : table;
}

const fileTitle = (name: string) => (name.split('/').pop() ?? name).replace(/\.\w+$/, '').replace(/[ _-][0-9a-f]{32}(_all)?$/i, '');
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
	const result: ImportResult = { titles: [], ignored: [], guessedScale: null, profiles: [], thumbs: [], columns: [], averaged: 0, owned: 0 };
	const add = (found: ImportedTitle[]) => {
		for (const title of found.filter(hasIdentity)) {
			const key = keyOf(title);
			const known = titles.get(key);
			titles.set(key, known ? mergeTitles(known, title) : title);
		}
	};
	const listNames = traktListNames(files);
	const dropped = traktDropped(files);
	const attempt = (name: string, read: () => Reading): boolean => {
		try {
			const { site = fileTitle(name), titles: found, guessedScale, profiles, thumbs = [], columns = [], averaged = 0, owned = 0 } = read();
			add(found.map(title => ({ ...title, from: title.from || site })));
			result.averaged += averaged;
			result.owned += owned;
			result.guessedScale ??= guessedScale ?? null;
			result.profiles = Array.from(new Set([...result.profiles, ...profiles ?? []]));
			result.thumbs = Array.from(new Set([...result.thumbs, ...thumbs]));
			result.columns.push(...columns.filter(({ name }) => !result.columns.some(known => known.name === name)));
			return found.length > 0 || owned > 0 || (profiles ?? []).length > 0;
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
	const pages = files.filter(({ name }) => /\.md$/i.test(name));
	const others = files.filter(file => !tvTime.includes(file) && !logs.includes(file) && !pages.includes(file) && !isPartOfNotion(file.name, files) && !isTraktSide(file.name));
	const unknown = others.filter(file => !attempt(file.name, () => readFile(file, { ...options, listNames }, days, true)));
	if (tvTime.length > 0) attempt('TV Time', () => ({ titles: readTvTime(tvTime) }));
	const hasKnown = titles.size > 0;
	for (const file of unknown) {
		// Next to a known export, only the files chosen one by one are worth a guess
		if ((hasKnown && file.name.includes('/')) || !attempt(file.name, () => readFile(file, { ...options, pages }, days, false))) result.ignored.push(file.name);
	}
	result.titles = joinNetflixRatings(Array.from(titles.values())).map(title => withShowStatus(withLastRating(dropped.has(keyOf(title)) && title.episodes.length > 0 ? { ...title, status: 'Incomplete' } : title)));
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
const isBlank = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

export function importChanges(current: Frontmatter, type: MediaType, title: ImportedTitle): Frontmatter {
	const changes: Frontmatter = {};
	if (hasViewings(type, title)) {
		const before = parseViewings(current);
		const after = mergeViewings(before, title.isFromPlayer ? title.viewings.filter(({ date }) => !before.some(known => isNextTo(known.date, date))) : title.viewings);
		if (JSON.stringify(before) !== JSON.stringify(after)) Object.assign(changes, viewingProperties(after, current));
	}
	if (type === 'Series' && title.episodeNotes.length > 0) {
		const known = parseEpisodeNotes(current['episode_notes']);
		const added = title.episodeNotes.filter(note => {
			const own = known.get(episodeKey(note));
			return (note.rating !== null && (own?.rating ?? null) === null) || (note.comment !== '' && !own?.comment);
		})
			.map(note => ({ ...note, rating: known.get(episodeKey(note))?.rating ?? note.rating, comment: known.get(episodeKey(note))?.comment ?? note.comment }));
		if (added.length > 0) Object.assign(changes, episodeNoteProperties(current, added));
	}
	if (title.rating !== null && !((toNumber(current['Rating']) ?? 0) > 0)) changes['Rating'] = title.rating;
	const status = title.status || (title.isWatched ? 'Watched' : 'Watchlist');
	const [known, named] = [toText(current['Status']), namedStatus(title, status)];
	if (['', 'Watchlist'].includes(meaningOf(known)) && (status !== 'Watchlist' || (named !== status && !ownStatus(known)))) changes['Status'] = named;
	if (title.planned && !toText(current['planned'])) Object.assign(changes, plannedProperties(title.planned));
	for (const [name, value] of Object.entries(title.raw ?? {})) if (!(name in changes) && isBlank(current[name]) && (name !== 'stopped_at' || type === 'Movie')) changes[name] = value;
	const all = { ...changes, ...markProperties({ ...current, ...changes }, type, title) };
	return { ...all, ...memoryProperties({ ...current, ...all }, type, title) };
}

// The number of times and the day it was added, when the other place knows more. They fill a note like the rest.
export function memoryProperties(current: Frontmatter, type: MediaType, title: ImportedTitle): Frontmatter {
	const times = toNumber(title.extras.find(({ name }) => name === 'timesSeen')?.value) ?? 0;
	const undated = undatedOf(current, type, times);
	const added = parseDate(current['added']);
	return {
		...(undated > undatedTimes(current) ? undatedProperty(undated) : {}),
		...(title.addedOn && (!added || title.addedOn < added) ? { added: title.addedOn } : {}),
	};
}

// Only added: what the user took off here can come back with a new import, never the other way round
export function markProperties(current: Frontmatter, type: MediaType, title: ImportedTitle): Frontmatter {
	const known = readWarnings(current['content_warnings']);
	const warnings = joinWarnings(known, title.warnings ?? []);
	const isOn = (name: string) => [true, 'true'].includes(current[name] as boolean);
	return {
		...(title.isFavorite && !isOn('favorite') ? { favorite: true } : {}),
		...(title.isRewatch && !isOn('rewatch') ? { rewatch: true } : {}),
		...(warnings.length > known.length ? { content_warnings: warnings } : {}),
		...(type === 'Movie' && title.started && meaningOf(toText(current['Status'])) === 'In Progress' && !toText(current['started']) ? { started: title.started } : {}),
	};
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

export function namesakes(candidates: Candidate[], title: string): Candidate[] {
	const expected = simplify(title);
	return candidates.filter(candidate => [candidate.title, candidate.originalTitle].some(name => simplify(name) === expected));
}

// The only one, or by far the most known
export function clearest(candidates: Candidate[]): Candidate | null {
	const [best, second] = [...candidates].sort((a, b) => b.votes - a.votes);
	return best && (!second || best.votes >= Math.max(20, second.votes * 10)) ? best : null;
}

// released: found by TMDB among the films that came out that year, somewhere. It can show the year of a later release,
// after the festivals. An earlier year would be an old film shown again.
export function pickReleased(released: Candidate[], title: string, year: number): Candidate | null {
	return clearest(namesakes(released, title).filter(candidate => Number(candidate.year) >= year));
}

// A wrong film is worse than a missing one: without an obvious match, the user decides
export function pickMatch(candidates: Candidate[], title: string, year: number | null): number | null {
	const same = namesakes(candidates, title);
	const byYear = (gap: number) => same.filter(candidate => year !== null && candidate.year !== '' && Math.abs(Number(candidate.year) - year) <= gap);
	return clearest(year === null ? same : byYear(0).length > 0 ? byYear(0) : byYear(1))?.id ?? null;
}
