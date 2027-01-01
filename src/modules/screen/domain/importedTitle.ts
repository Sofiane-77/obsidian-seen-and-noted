import type { EpisodePart } from './anime';
import { toLocalDate } from './dates';
import type { MediaType } from './media';
import { toNumber, type Frontmatter } from './frontmatter';
import { episodeKey, type EpisodeNote } from './episodeNotes';
import { joinDates, type WatchedEpisode } from './episodeDates';
import type { Found } from './elsewhere';
import { tidyRating } from './rating';
import type { Viewing } from './viewings';
import { joinWarnings } from './warnings';

// One title of an export, whatever the site, and what every reader of exports needs to make one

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

export function newTitle(values: Partial<ImportedTitle>): ImportedTitle {
	return { type: null, title: '', original: '', language: '', year: null, tmdbId: null, tvdbId: null, imdbId: '', rating: null, isWatched: false, viewings: [], markedOn: null, episodes: [], seenUpTo: null, parts: [], episodeNames: [], episodeNotes: [], comment: '', isUnsure: false, status: '', lists: [], isFavorite: false, isRewatch: false, started: null, extras: [], from: '', text: '', isOnlyListed: false, isNetflix: false, maybeEpisode: null, isFromPlayer: false, isAnime: false, ...values };
}

// Out of 5, exactly: 8.7 out of 10 is 4.35
export function toRating(value: unknown, scale: number): number | null {
	const rating = toNumber(value);
	return rating !== null && rating > 0 ? tidyRating(rating * 5 / scale) : null;
}

export const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#039': "'", apos: "'", nbsp: ' ' };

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
export function ownStatusOf(a: ImportedTitle, b: ImportedTitle): Pick<ImportedTitle, 'ownStatus'> {
	const kept = (a.status === 'Watchlist' && b.status) || !a.status ? b : a;
	const name = kept.ownStatus ?? (a.status === b.status ? a.ownStatus ?? b.ownStatus : undefined);
	return name ? { ownStatus: name } : {};
}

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

export const dated = (date: string | null): { dates?: string[] } => date ? { dates: [date] } : {};

export function toDay(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const date = new Date(value);
	// Trakt writes 1970 for "I do not know when"
	return Number.isNaN(date.getTime()) || date.getTime() < 86_400_000 ? null : toLocalDate(date);
}

export interface TextFile { name: string; text: string }
