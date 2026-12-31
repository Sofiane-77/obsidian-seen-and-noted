import type { Criterion } from './criteria';
import { parseDate } from './dates';

export type MediaType = 'Movie' | 'Series';
export type Frontmatter = Record<string, unknown>;

// Names used in the notes. They are the ones of the "Movie and TV show tracker" plugin,
// so a library made with it opens as is and stays readable by it.
export const STATUSES = ['Watched', 'Watchlist', 'In Progress', 'Paused', 'Complete', 'Incomplete'] as const;
// The other ones can be hidden: nothing works without these two
export const NEEDED_STATUSES: readonly string[] = ['Watched', 'Watchlist'];
export const WATCHED_STATUSES: readonly string[] = ['Watched', 'Complete'];
// Chosen by the user: importing or removing episodes does not change them
export const STOPPED_STATUSES: readonly string[] = ['Paused', 'Incomplete'];

// Added by the user. The notes hold its name as it is and it works like one of ours: "With Sam" is a title in progress.
export interface OwnStatus { name: string; as: string; type: MediaType | '' }
export const STATUS_MEANINGS: readonly string[] = ['Watchlist', 'In Progress', 'Paused', 'Incomplete', 'Watched'];
let ownStatuses: () => readonly OwnStatus[] = () => [];
export function useOwnStatuses(read: () => readonly OwnStatus[]): void {
	ownStatuses = () => read().filter(({ name, as }) => typeof name === 'string' && name !== '' && STATUS_MEANINGS.includes(as));
}
export const isSameStatus = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const ownStatus = (status: string): OwnStatus | undefined => status === '' || (STATUSES as readonly string[]).includes(status) ? undefined : ownStatuses().find(({ name }) => isSameStatus(name, status));

export const isKnownStatus = (status: string) => (STATUSES as readonly string[]).includes(status) || ownStatus(status) !== undefined;

// What the plugin goes by. A show that was seen is complete.
export function meaningOf(status: string, type?: MediaType): string {
	const own = ownStatus(status);
	return !own ? status : own.as === 'Watched' && type === 'Series' ? 'Complete' : own.as;
}
const isSameMeaning = (own: string, status: string) => ownStatus(own) !== undefined && meaningOf(own) === (status === 'Complete' ? 'Watched' : status);
// The status of the user stays as long as it says the same thing as the new one
export const keepOwn = (current: string, next: string): string => isSameMeaning(current, next) ? current : next;

// The ones to choose from. A title keeps its own, even hidden since or typed by hand.
export function shownStatuses(hidden: string[], current?: string, type: MediaType | '' = ''): string[] {
	const own = (as: string) => ownStatuses().filter(status => status.as === as && (!type || !status.type || status.type === type)).map(({ name }) => name);
	const shown = STATUSES.flatMap(status => [status, ...own(status)]).filter(status => status === current || NEEDED_STATUSES.includes(status) || !hidden.includes(status));
	return current === undefined || shown.includes(current) ? shown : [...shown, current];
}
// In the quick menu, a film is seen or not: the ones made for shows stay in its sheet
const SHOW_STATUSES: readonly string[] = ['Paused', 'Complete'];
export function menuStatuses(hidden: string[], { type, statusText: current }: Pick<Media, 'type' | 'statusText'>): string[] {
	return shownStatuses(hidden, current, type).filter(status => type === 'Series' || status === current || !SHOW_STATUSES.includes(status));
}
export const DEFAULT_TAG = 'tvtracker';

export interface Media {
	path: string;
	type: MediaType;
	tmdbId: number | null;
	// tt0113277. Often empty in older notes.
	imdbId: string;
	// The page of a title that TMDB does not have, on the site that knows it
	foundOn: string;
	title: string;
	originalTitle: string;
	// Japanese, Korean… written in our alphabet. Often empty.
	latinTitle: string;
	aliases: string[];
	rating: number | null;
	// The heart, whatever the rating
	isFavorite: boolean;
	isRewatch: boolean;
	// What it means here. The one to test
	status: string;
	// What the note says: a status added by the user has its own name. The one to show
	statusText: string;
	poster: string;
	// Chosen by the user. Empty: the picture of TMDB
	banner: string;
	// What is seen of it: 0 is the top, 100 the bottom
	bannerPosition: number | null;
	genres: string[];
	cast: string[];
	directors: string[];
	writers: string[];
	companies: string[];
	providers: string[];
	// The channel or the platform a show was made for
	networks: string[];
	collection: string;
	// 2: the second film of its saga
	sagaNumber: number | null;
	language: string;
	// Codes of two letters
	countries: string[];
	overview: string;
	trailer: string;
	runtime: number | null;
	average: number | null;
	revenue: number | null;
	// From which age. 0: everyone. null: not known.
	age: number | null;
	releaseDate: string | null;
	year: number | null;
	// Oldest first
	watched: string[];
	// The only date is the creation of the note
	isDateEstimated: boolean;
	episodesSeen: number;
	episodesTotal: number | null;
	// The ones of the earlier runs, when the show was started again
	episodesBefore: number;
	// Episodes seen each day, when that is known
	episodeDays: { date: string; count: number }[];
	// The day a movie in progress was started
	started: string | null;
	// Where it was left, in minutes
	stoppedAt: number | null;
	// The day the user means to watch it
	planned: string | null;
	// Where: a platform, a cinema, a disc… Empty: not said
	plannedAt: string;
	quotes: string[];
	// What the user wants to be told before watching
	warnings: string[];
	// What the user says of it. null: deduced from its genres
	moods: string[] | null;
	// Rated piece by piece
	criteria?: Criterion[];
	// The properties that are not ours
	own?: Frontmatter;
	// Reported by the votes kept in the note, when the user keeps them
	reported: string[];
	company: { date: string; people: string[]; place: string }[];
}

export function toText(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	return typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

// Out of 5. 0 means that there is none.
export function ratingOf(frontmatter: Frontmatter): number | null {
	const rating = toNumber(frontmatter['Rating']);
	return rating !== null && rating > 0 ? Math.min(5, Math.round(rating * 1000) / 1000) : null;
}

export function toNumber(value: unknown): number | null {
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	if (typeof value !== 'string') return null;
	const match = /^\s*(-?\d+(?:[.,]\d+)?)/.exec(value);
	return match?.[1] ? Number(match[1].replace(',', '.')) : null;
}

// "[[Al Pacino]]" and "[[People/Al Pacino|Al Pacino]]" are Al Pacino
const unlink = (item: string) => item.trim().replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, '$1').trim();

// Accepts both real lists and "a, b, c"
export function toList(value: unknown): string[] {
	const items = Array.isArray(value) ? value.map(toText) : toText(value).split(',');
	return Array.from(new Set(items.map(unlink).filter(Boolean)));
}

export function toDates(value: unknown): string[] {
	const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [value];
	const dates = items.map(parseDate).filter((date): date is string => date !== null);
	return Array.from(new Set(dates)).sort();
}

export function toTags(value: unknown): string[] {
	const items = Array.isArray(value) ? value.map(toText) : toText(value).split(/[,\s]+/);
	return items.map(tag => tag.trim().replace(/^#/, '')).filter(Boolean);
}

// One line can hold commas: it is one quote
export function readQuotes({ quotes }: Frontmatter): string[] {
	return Array.from(new Set((Array.isArray(quotes) ? quotes : [quotes]).map(toText).filter(Boolean)));
}

// In its place. A quote that left the note in the meantime comes back rather than being lost.
export function replaceQuote(quotes: readonly string[], before: string, after: string): string[] {
	const next = quotes.includes(before) ? quotes.map(quote => quote === before ? after : quote) : [...quotes, after];
	return Array.from(new Set(next));
}

function toMediaType(value: unknown): MediaType | null {
	const type = toText(value).toLowerCase();
	if (type === 'movie') return 'Movie';
	return type === 'series' ? 'Series' : null;
}

// Returns null when the note is not a film or a show
export const isYes = (value: unknown) => ['true', 'yes', 'oui'].includes(toText(value).toLowerCase());

export function parseMedia(path: string, frontmatter: Frontmatter | undefined): Media | null {
	if (!frontmatter) return null;
	const type = toMediaType(frontmatter['Type']);
	if (!type) return null;

	const id = toNumber(frontmatter['TMDB ID']);
	const tmdbId = id !== null && Number.isInteger(id) && id > 0 ? id : null;
	if (tmdbId === null && !toTags(frontmatter['tags']).includes(DEFAULT_TAG)) return null;

	const position = toNumber(frontmatter['banner_position']);
	const releaseDate = parseDate(frontmatter['release_date']) ?? parseDate(frontmatter['First Air Date']);
	// Written by hand, often only the year is known
	const year = /^\d{4}/.exec(releaseDate ?? (toText(frontmatter['release_date']) || toText(frontmatter['First Air Date'])))?.[0];
	const fileName = path.split('/').pop() ?? path;
	return {
		path,
		type,
		tmdbId,
		imdbId: /\btt\d{5,}\b/.exec(toText(frontmatter['imdb_id']))?.[0] ?? '',
		foundOn: toText(frontmatter['found_on']),
		title: toText(frontmatter['Title']) || fileName.replace(/\.md$/, ''),
		originalTitle: toText(frontmatter['original_title']),
		latinTitle: toText(frontmatter['latin_title']),
		aliases: toList(frontmatter['aliases']),
		rating: ratingOf(frontmatter),
		isFavorite: isYes(frontmatter['favorite']),
		isRewatch: isYes(frontmatter['rewatch']),
		status: meaningOf(toText(frontmatter['Status']), type),
		statusText: toText(frontmatter['Status']),
		poster: toText(frontmatter['Poster']),
		banner: toText(frontmatter['banner']),
		bannerPosition: position === null ? null : Math.min(100, Math.max(0, position)),
		genres: toList(frontmatter['Genre']),
		cast: toList(frontmatter['Cast']),
		directors: toList(frontmatter['Director']),
		writers: toList(frontmatter['Writer']),
		companies: toList(frontmatter['production_company']),
		providers: toList(frontmatter['Available On']),
		networks: toList(frontmatter['network']),
		collection: toText(frontmatter['belongs_to_collection']),
		sagaNumber: toNumber(frontmatter['saga_number']),
		language: toText(frontmatter['original_language']),
		countries: toList(frontmatter['origin_country']).map(code => code.toUpperCase()),
		overview: toText(frontmatter['overview']),
		trailer: toText(frontmatter['trailer']),
		runtime: toNumber(frontmatter['Duration']) ?? toNumber(frontmatter['episode_runtime']),
		average: toNumber(frontmatter['Avg vote']),
		revenue: toNumber(frontmatter['revenue']),
		age: toNumber(frontmatter['age_rating']),
		releaseDate,
		year: year ? Number(year) : null,
		watched: toDates(frontmatter['watched']),
		isDateEstimated: false,
		episodesSeen: type === 'Series' ? Math.max(0, toNumber(frontmatter['episodes_seen']) ?? 0) : 0,
		episodesTotal: type === 'Series' ? toNumber(frontmatter['total_episodes']) : null,
		episodesBefore: 0,
		episodeDays: [],
		started: parseDate(frontmatter['started']),
		stoppedAt: Math.round(toNumber(frontmatter['stopped_at']) ?? 0) || null,
		planned: parseDate(frontmatter['planned']),
		plannedAt: toText(frontmatter['planned_at']),
		quotes: readQuotes(frontmatter),
		warnings: toList(frontmatter['content_warnings']),
		moods: 'moods' in frontmatter && frontmatter['moods'] !== null ? toList(frontmatter['moods']) : null,
		reported: [],
		company: [],
	};
}

// Every day something of it was watched. A show counts once a day, whatever the number of episodes.
export function viewingDays({ watched, episodeDays }: Pick<Media, 'watched' | 'episodeDays'>): readonly string[] {
	return episodeDays.length === 0 ? watched : Array.from(new Set([...watched, ...episodeDays.map(({ date }) => date)])).sort();
}

// TMDB numbers films and shows separately: the same id can be both
export function mediaKey(type: MediaType, tmdbId: number): string {
	return `${type === 'Movie' ? 'movie' : 'tv'}-${tmdbId}`;
}
