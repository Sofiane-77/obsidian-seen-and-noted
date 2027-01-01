import { parseDate } from './dates';
import type { EpisodeNote } from './episodeNotes';
import type { WatchedEpisode } from './episodeDates';
import { toObjects, isObject, type Json } from './json';
import { joinExtras, newTitle, toRating, type EpisodeName, type Extra, type ImportedTitle } from './importedTitle';
import { toNumber } from './frontmatter';
import { tidyRating } from './rating';
import { isStartOf } from './viewings';

// Anime sites have one title per season, TMDB has one per show. Where the episodes of one of their titles go.
export interface EpisodePart {
	// The title there, to say which episodes were not found
	title: string;
	// null: counted from the first episode of the show
	season: number | null;
	// How many episodes of the season come before
	offset: number;
	seen: number;
	// 0: not known
	total: number;
	// Not in the list of ids: the season has to be recognised
	isGuess: boolean;
	start: string | null;
	end: string | null;
}

// One title of MyAnimeList or AniList on TMDB
export interface AnimeIds {
	tv: number | null;
	movie: number | null;
	imdb: string;
	season: number | null;
	offset: number;
}
export type AnimeList = Map<number, AnimeIds>;

const idIn = (value: unknown): number | null => {
	const ids = Array.isArray(value) ? value : [value];
	// Several films in one title: nobody can tell
	return ids.length === 1 ? toNumber(ids[0]) : null;
};

// The list of https://github.com/Fribb/anime-lists, without what is not needed
export type AnimeSite = 'mal_id' | 'anilist_id' | 'kitsu_id';
export function readAnimeList(data: unknown, site: AnimeSite = 'mal_id'): AnimeList {
	const list: AnimeList = new Map();
	for (const item of toObjects(data)) {
		const id = toNumber(item[site]);
		if (id === null) continue;
		const part = (name: string): Json => isObject(item[name]) ? item[name] : {};
		const tmdb = part('themoviedb_id');
		const [imdb] = Array.isArray(item['imdb_id']) && item['imdb_id'].length === 1 ? item['imdb_id'] as unknown[] : [];
		const isFilm = item['type'] === 'MOVIE';
		// The number of the show is no help for a film
		const ids: AnimeIds = {
			tv: idIn(tmdb['tv']), movie: idIn(tmdb['movie']), imdb: isFilm && typeof imdb === 'string' ? imdb : '',
			season: toNumber(part('season')['tmdb']), offset: toNumber(part('episode_offset')['tmdb']) ?? 0,
		};
		if (ids.tv !== null || ids.movie !== null || ids.imdb) list.set(id, ids);
	}
	return list;
}

const STATUSES: Record<string, Status> = {
	'1': 'watching', watching: 'watching', '2': 'completed', completed: 'completed', '3': 'paused', 'on-hold': 'paused', '4': 'dropped', dropped: 'dropped', '6': 'planned', 'plan to watch': 'planned',
};
export type AnimeStatus = Status;
type Status = 'watching' | 'completed' | 'paused' | 'dropped' | 'planned';
// Not on TMDB
const LEFT_OUT = /^(music|cm|pv)$/i;
export const isListed = (kind: string) => !LEFT_OUT.test(kind);

export interface Entry { id: number; title: string; kind: string; total: number; seen: number; start: string | null; end: string | null; rating: number | null; status: Status; comment: string; extras: Extra[] }

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&#039;': "'" };

function field(text: string, name: string): string {
	const value = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim() ?? '';
	const inside = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(value);
	return (inside?.[1] ?? value.replace(/&(?:amp|lt|gt|quot|apos|#0?39);/g, entity => ENTITIES[entity] ?? entity)).trim();
}

export const isMalXml = (text: string) => /<myanimelist>/i.test(text.slice(0, 2000));

function readEntries(text: string): Entry[] {
	return (text.match(/<anime>[\s\S]*?<\/anime>/g) ?? []).map((anime): Entry => {
		const count = (name: string) => Math.min(5000, Math.max(0, Math.floor(toNumber(field(anime, name)) ?? 0)));
		const status = STATUSES[field(anime, 'my_status').toLowerCase()] ?? 'planned';
		const total = count('series_episodes');
		const seen = count('my_watched_episodes');
		return {
			id: toNumber(field(anime, 'series_animedb_id')) ?? 0, title: field(anime, 'series_title'), kind: field(anime, 'series_type'), total,
			// Marked as finished in one click, without its episodes
			seen: status === 'completed' ? Math.max(seen, total) : seen,
			// "0000-00-00": not said
			start: parseDate(field(anime, 'my_start_date')), end: status === 'completed' ? parseDate(field(anime, 'my_finish_date')) : null,
			rating: toRating(field(anime, 'my_score'), 10), status, comment: field(anime, 'my_comments'),
			extras: joinExtras([{ name: 'tags', value: field(anime, 'my_tags') }, { name: 'timesSeen', value: count('my_times_watched') > 0 ? String(count('my_times_watched') + 1) : '' },
				// LOW is what everybody has
				{ name: 'priority', value: field(anime, 'my_priority').replace(/^low$/i, '') }, { name: 'Rewatch value', value: field(anime, 'my_rewatch_value') }, { name: 'Storage', value: [field(anime, 'my_storage'), field(anime, 'my_storage_value').replace(/^0(\.0+)?$/, '')].filter(Boolean).join(' ') }]),
		};
	}).filter(({ title, kind }) => title && !LEFT_OUT.test(kind));
}

const isStarted = ({ status, seen }: Entry) => status !== 'planned' || seen > 0;
const NAMES: Record<Status, string> = { watching: 'In Progress', completed: 'In Progress', paused: 'Paused', dropped: 'Incomplete', planned: 'Watchlist' };

function toFilm(entry: Entry, ids: AnimeIds | undefined): ImportedTitle {
	const isWatched = entry.status === 'completed';
	const status = isWatched ? 'Watched' : entry.status === 'dropped' ? 'Incomplete' : 'Watchlist';
	return newTitle({
		type: 'Movie', isAnime: true, title: entry.title, tmdbId: ids?.movie ?? null, imdbId: ids?.movie ? '' : ids?.imdb ?? '', rating: entry.rating, isWatched, status,
		viewings: isWatched && entry.end ? [{ date: entry.end, rating: null, comment: entry.comment, ...(entry.start && isStartOf(entry.start, entry.end) ? { started: entry.start } : {}) }] : [], extras: entry.extras, comment: isWatched && entry.end ? '' : entry.comment,
	});
}

interface Placed { entry: Entry; season: number | null; offset: number; isGuess: boolean }
const average = (ratings: number[]) => tidyRating(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length);

// All the titles of one show, in the order of the show
function toShow(tv: number | null, titles: Placed[], ratesShow: boolean): { title: ImportedTitle; isAveraged: boolean } | null {
	const place = ({ season, offset }: Placed) => (season ?? 0) * 10_000 + offset;
	const sorted = [...titles].sort((a, b) => place(a) - place(b));
	// Specials come with the show, they do not speak for it
	const regular = sorted.filter(({ season }) => season !== 0);
	const main = regular.length > 0 ? regular : sorted;
	const [first] = main;
	if (!first) return null;
	const started = main.filter(({ entry }) => isStarted(entry));
	const status = NAMES[started[started.length - 1]?.entry.status ?? 'planned'];

	const rated = main.filter(({ entry }) => entry.rating !== null);
	const isAlone = regular.length === 1 && (first.season ?? 1) === 1 && first.offset === 0;
	const notes = new Map<string, { note: EpisodeNote; ratings: number[] }>();
	for (const { entry, season, offset } of sorted) {
		if (entry.rating === null || season === null || (isAlone && season !== 0)) continue;
		// A special of one episode has its own rating
		const number = season === 0 && entry.total === 1 ? offset + 1 : null;
		if (season === 0 && number === null) continue;
		const key = `${season}-${number}`;
		const { ratings } = notes.get(key) ?? { ratings: [] };
		// Two halves of a season make one rating
		const all = [...ratings, entry.rating];
		notes.set(key, { note: { season, number, rating: average(all), comment: '' }, ratings: all });
	}
	const isAveraged = regular.length > 0 && rated.length > 1;
	const comments = sorted.filter(({ entry }) => entry.comment);
	// The seasons not started yet tell how long they are
	const parts = !sorted.some(({ entry }) => entry.seen > 0) ? [] : sorted.map(({ entry: { title, seen, total, start, end }, season, offset, isGuess }): EpisodePart => ({ title, season, offset, seen, total, isGuess, start, end }));
	return {
		title: newTitle({
			type: 'Series', isAnime: true, title: first.entry.title, tmdbId: tv, status, parts,
			rating: regular.length === 0 || rated.length === 0 || (isAveraged && !ratesShow) ? null : average(rated.flatMap(({ entry }) => entry.rating ?? [])),
			episodeNotes: Array.from(notes.values(), ({ note }) => note),
			// Counted season by season: only a show in one piece has one number
			extras: joinExtras(sorted.flatMap(({ entry }) => entry.extras.filter(({ name }) => name !== 'timesSeen' || sorted.length === 1))),
			comment: comments.map(({ entry }) => sorted.length > 1 ? `${entry.title}: ${entry.comment}` : entry.comment).join('\n\n'),
		}),
		isAveraged,
	};
}

// averaged: how many shows get the average of several titles
export const readMal = (text: string, list: AnimeList, ratesShow = true) => animeTitles(readEntries(text), list, ratesShow);

export function animeTitles(entries: Entry[], list: AnimeList, ratesShow = true): { titles: ImportedTitle[]; averaged: number } {
	const titles: ImportedTitle[] = [];
	const shows = new Map<number, Placed[]>();
	let averaged = 0;
	const addShow = (tv: number | null, placed: Placed[]) => {
		const show = toShow(tv, placed, ratesShow);
		if (!show) return;
		titles.push(show.title);
		if (show.isAveraged) averaged++;
	};
	for (const entry of entries) {
		const ids = list.get(entry.id);
		if (ids?.movie || /^movie$/i.test(entry.kind)) titles.push(toFilm(entry, ids));
		else if (ids?.tv) shows.set(ids.tv, [...(shows.get(ids.tv) ?? []), { entry, season: ids.season, offset: ids.offset, isGuess: false }]);
		else addShow(null, [{ entry, season: null, offset: 0, isGuess: true }]);
	}
	shows.forEach((placed, tv) => addShow(tv, placed));
	return { titles, averaged };
}

// The episodes of these parts on TMDB, and the ones that are not there
export function placeParts(parts: EpisodePart[], counts: { season: number; episodes: number }[]): { episodes: WatchedEpisode[]; lost: EpisodeName[] } {
	const episodes = new Map<string, WatchedEpisode>();
	const lost: EpisodeName[] = [];
	const inSeason = (wanted: number) => counts.filter(({ season }) => season === wanted).flatMap(({ season, episodes }) => Array.from({ length: episodes }, (_, i) => ({ season, number: i + 1 })));
	const regular = counts.filter(({ season }) => season > 0).sort((a, b) => a.season - b.season);
	const all = regular.flatMap(({ season }) => inSeason(season));
	// TMDB can make one long season of several: the ones before say where this one starts
	const inOneSeason = (wanted: number): typeof all | null => {
		let before = 0;
		for (let number = 1; number < wanted; number++) {
			const length = Math.max(0, ...parts.filter(({ season, isGuess, total }) => season === number && !isGuess && total > 0).map(({ offset, total }) => offset + total));
			if (length === 0) return null;
			before += length;
		}
		return all.slice(before);
	};
	for (const { title, season, offset, seen, total, isGuess, start, end } of parts) {
		const same = regular.filter(({ episodes }) => episodes === total);
		// Without its number, a season is recognised by its length, when no other has the same
		const guessed = regular.length === 1 ? regular[0] : same.length === 1 ? same[0] : undefined;
		const places = isGuess ? inSeason(guessed?.season ?? -1) : season === null ? all : regular.length === 1 && season > 1 ? inOneSeason(season) ?? [] : inSeason(season);
		for (let i = 0; i < seen; i++) {
			const place = places[offset + i];
			if (!place) {
				lost.push({ season: isGuess ? null : season, name: `${title} · ${i + 1}` });
				continue;
			}
			// Only the first and the last day are known
			const day = i === seen - 1 && end ? end : i === 0 ? start : null;
			const key = `${place.season}-${place.number}`;
			if (day || !episodes.has(key)) episodes.set(key, { ...place, ...(day ? { dates: [day] } : {}) });
		}
	}
	return { episodes: Array.from(episodes.values()), lost };
}
