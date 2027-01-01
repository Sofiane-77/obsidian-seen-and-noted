import type { Episode } from './episodes';
import { genreName } from './genres';
import { isObject } from './imports';
import { type MediaType } from './media';
import { toNumber, toText } from './frontmatter';
import type { TmdbDetails, TmdbSeason } from './properties';
import { normalize } from './text';
import type { TvdbEpisode } from './tvdb';

// Where a title is looked for when TMDB does not find it, in the order they are asked
export const ELSEWHERE = ['cinemeta', 'tvmaze', 'tvdb', 'kitsu', 'anilist'] as const;
export type ElsewhereSource = typeof ELSEWHERE[number];
export const ELSEWHERE_NAMES: Record<ElsewhereSource, string> = { cinemeta: 'Cinemeta', tvmaze: 'TVmaze', tvdb: 'TheTVDB', kitsu: 'Kitsu', anilist: 'AniList' };
// They only have anime, with one title for each season
export const isAnimeSource = (source: ElsewhereSource): source is 'kitsu' | 'anilist' => source === 'kitsu' || source === 'anilist';

export interface Found {
	source: ElsewhereSource;
	type: MediaType;
	title: string;
	// Its names in other languages, when the site gives them
	others?: string[];
	year: string;
	imdbId: string;
	tvdbId: number | null;
	// Its page on that site: kept in the note, to ask again and to give credit
	page: string;
	poster: string | null;
	overview: string;
}

// A file of settings changed by hand must not break the search
export const cleanSources = (value: unknown): ElsewhereSource[] => Array.isArray(value) ? ELSEWHERE.filter(name => value.includes(name)).sort((a, b) => value.indexOf(a) - value.indexOf(b)) : [...ELSEWHERE];

// ---- The page of a title ----

export function pageOf(source: ElsewhereSource, type: MediaType, id: string): string {
	if (source === 'cinemeta') return `https://www.imdb.com/title/${id}/`;
	if (source === 'kitsu') return `https://kitsu.app/anime/${id}`;
	if (source === 'anilist') return `https://anilist.co/anime/${id}`;
	return source === 'tvmaze' ? `https://www.tvmaze.com/shows/${id}` : `https://thetvdb.com/dereferrer/${type === 'Movie' ? 'movie' : 'series'}/${id}`;
}

export function readPage(page: string): { source: ElsewhereSource; id: string } | null {
	const [, imdb, maze, tvdb, kitsu, anilist] = /^https:\/\/(?:www\.imdb\.com\/title\/(tt\d{5,})|www\.tvmaze\.com\/shows\/(\d+)|thetvdb\.com\/dereferrer\/(?:movie|series)\/(\d+)|kitsu\.app\/anime\/(\d+)|anilist\.co\/anime\/(\d+))(?:\/|$)/.exec(page) ?? [];
	if (imdb) return { source: 'cinemeta', id: imdb };
	if (maze) return { source: 'tvmaze', id: maze };
	if (kitsu) return { source: 'kitsu', id: kitsu };
	if (anilist) return { source: 'anilist', id: anilist };
	return tvdb ? { source: 'tvdb', id: tvdb } : null;
}

// ---- Which ones look like what was typed ----

const words = (text: string) => normalize(text).replace(/&/g, ' and ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Letters to change, add, remove or swap to go from one to the other
function distance(a: string, b: string): number {
	let older: number[] = [];
	let last = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const row = [i];
		for (let j = 1; j <= b.length; j++) {
			const isSame = a[i - 1] === b[j - 1];
			let least = Math.min((last[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (last[j - 1] ?? 0) + (isSame ? 0 : 1));
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) least = Math.min(least, (older[j - 2] ?? 0) + 1);
			row.push(least);
		}
		[older, last] = [last, row];
	}
	return last[b.length] ?? 0;
}
const alike = (a: string, b: string) => a && b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0;

// From 0 to 1. A part of a longer title counts too, a little less.
export function closeness(typed: string, title: string): number {
	const [first, second] = [words(typed), words(title)];
	const whole = first.join('');
	const parts = second.slice(0, Math.max(0, second.length - first.length)).map((_, i) => alike(whole, second.slice(i, i + first.length).join('')));
	return Math.max(alike(whole, second.join('')), 0.85 * Math.max(0, ...parts));
}

export const namesOf = ({ title, others = [] }: Pick<Found, 'title' | 'others'>) => Array.from(new Set([title, ...others]));
export const closestName = (typed: string, found: Pick<Found, 'title' | 'others'>) => Math.max(...namesOf(found).map(name => closeness(typed, name)));

const NEAR = 0.65;
// Far behind the best one, it is only noise
const BEHIND = 0.2;

export function nearest(all: readonly Found[], { title, year }: { title: string; year: string }): Found[] {
	const rated = all.map(found => ({ found, near: closestName(title, found) - (year && found.year && Math.abs(Number(year) - Number(found.year)) > 1 ? BEHIND : 0) }))
		.filter(({ near }) => near >= NEAR).sort((a, b) => b.near - a.near);
	const best = rated[0]?.near ?? 0;
	return rated.filter(({ near }) => near >= best - BEHIND).map(({ found }) => found);
}

// "Rocky II" is one letter away from "Rocky III"
const numbersIn = (text: string) => words(text).filter(word => /^(?:\d+|[ivx]+)$/.test(word)).join(' ');
const LIKELY = 0.86;
const SAME = 0.05;

// The one that nobody would doubt, else none. acceptsTypos: false for the exact name only.
export function surest<T extends { found: Found | null; result: { title: string; year: string } | null }>(typed: string, year: string, all: readonly T[], acceptsTypos: boolean): T | null {
	const isNear = ({ found, result }: T) => !year || [found?.year, result?.year].some(shown => shown && Math.abs(Number(shown) - Number(year)) <= 1);
	const rated = all.filter(isNear).map(item => {
		const names = [...(item.found ? namesOf(item.found) : []), ...(item.result ? [item.result.title] : [])];
		return { item, near: Math.max(0, ...names.map(name => numbersIn(name) === numbersIn(typed) ? closeness(typed, name) : 0)) };
	}).sort((a, b) => b.near - a.near);
	const [best, second] = rated;
	if (!best || best.near < (acceptsTypos ? LIKELY : 1) || (second && second.near >= best.near - SAME)) return null;
	return best.item;
}

// The same title on several sites, once: the one that says the most is kept, with the numbers of the others
export function merged(all: readonly Found[]): Found[] {
	const own: Found[] = [];
	const says = ({ overview, poster }: Found) => (overview ? 2 : 0) + (poster ? 1 : 0);
	for (const found of all) {
		const i = own.findIndex(other => other.type === found.type && ((found.imdbId !== '' && other.imdbId === found.imdbId)
			|| (namesOf(other).some(a => namesOf(found).some(b => closeness(a, b) === 1)) && (!other.year || !found.year || Math.abs(Number(other.year) - Number(found.year)) <= 1))));
		const other = own[i];
		if (!other) own.push(found);
		else {
			const [best, rest] = says(found) > says(other) ? [found, other] : [other, found];
			own[i] = { ...best, year: best.year || rest.year, imdbId: best.imdbId || rest.imdbId, tvdbId: best.tvdbId ?? rest.tvdbId };
		}
	}
	return own;
}

// "Attack on Titan Season 3", "Dark saison 2", "Dark S2", "Overlord 2nd season": TMDB knows the show, not its season
export function withoutSeason(text: string): string {
	return text.replace(/[\s:,–-]+\(?(?:(?:season|saison|temporada|staffel)\s*\d{1,2}|s\d{1,2}|\d{1,2}(?:st|nd|rd|th|e|ère|ème)\s+(?:season|saison))\)?\s*$/i, '').trim() || text;
}

// What the search said, when the site no longer answers: enough for a note
export const bareDetails = ({ type, title, year, imdbId, poster, overview }: Pick<Found, 'type' | 'title' | 'year' | 'imdbId' | 'poster' | 'overview'>): TmdbDetails =>
	({ id: 0, title, overview, poster_path: poster, imdb_id: imdbId, ...(type === 'Movie' ? { release_date: year } : { first_air_date: year }) });

// ---- What the sites answer ----

const objects = (value: unknown) => (Array.isArray(value) ? value : []).filter(isObject);
const field = (value: unknown, name: string): unknown => isObject(value) ? value[name] : undefined;
const day = (value: unknown) => /^\d{4}-\d{2}-\d{2}/.exec(toText(value))?.[0] ?? '';
const https = (value: unknown) => /^https:\/\/\S+$/.exec(toText(value))?.[0] ?? null;
const imdb = (value: unknown) => /^tt\d{5,}$/.exec(toText(value))?.[0] ?? '';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
// "<p><b>Dark</b> is…</p>"
export const plainText = (html: string) => html.replace(/<\/p>\s*<p>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
	.replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot|apos|nbsp));/g, (whole, code?: string, name?: string) => name ? ENTITIES[name] ?? whole : Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : whole).trim();

export function readMazeSearch(json: unknown): Found[] {
	return objects(json).flatMap(({ show }) => isObject(show) ? readMazeShow(show) : []);
}

function readMazeShow(show: Record<string, unknown>): Found[] {
	const id = toNumber(show['id']), title = toText(show['name']);
	if (id === null || !title) return [];
	return [{
		source: 'tvmaze', type: 'Series', title, year: day(show['premiered']).slice(0, 4), imdbId: imdb(field(show['externals'], 'imdb')), tvdbId: toNumber(field(show['externals'], 'thetvdb')),
		page: pageOf('tvmaze', 'Series', String(id)), poster: https(field(show['image'], 'original')) ?? https(field(show['image'], 'medium')), overview: plainText(toText(show['summary'])),
	}];
}

const remoteImdb = (remotes: unknown) => objects(remotes).map(({ id }) => imdb(id)).find(Boolean) ?? '';

export function readTvdbSearch(json: unknown): Found[] {
	return objects(field(json, 'data')).flatMap((item): Found[] => {
		const type = { series: 'Series', movie: 'Movie' }[toText(item['type'])] as MediaType | undefined;
		const id = /^\d+$/.exec(toText(item['tvdb_id']))?.[0], title = toText(field(item['translations'], 'eng')) || toText(item['name']);
		return type && id && title ? [{
			source: 'tvdb', type, title, year: /^\d{4}/.exec(toText(item['year']))?.[0] ?? '', imdbId: remoteImdb(item['remote_ids']), tvdbId: Number(id),
			page: pageOf('tvdb', type, id), poster: https(item['image_url']), overview: toText(field(item['overviews'], 'eng')) || toText(item['overview']),
		}] : [];
	});
}

// ---- The title, in the shape of the answers of TMDB ----

const GENRES: Record<string, string> = { 'science-fiction': 'Science Fiction', 'sci-fi': 'Science Fiction', anime: 'Animation', children: 'Kids' };
const genresOf = (names: string[], language: string) => Array.from(new Set(names.filter(Boolean).map(name => genreName(GENRES[name.toLowerCase()] ?? name, language))), name => ({ name }));
const LANGUAGES: Record<string, string> = { english: 'en', japanese: 'ja', korean: 'ko', french: 'fr', spanish: 'es', german: 'de', italian: 'it', chinese: 'zh', portuguese: 'pt', swedish: 'sv', danish: 'da', norwegian: 'no', finnish: 'fi', dutch: 'nl', polish: 'pl', russian: 'ru', turkish: 'tr', hindi: 'hi', arabic: 'ar', hebrew: 'he', thai: 'th', icelandic: 'is', eng: 'en', jpn: 'ja', kor: 'ko', fra: 'fr', spa: 'es', deu: 'de', ita: 'it', zho: 'zh', por: 'pt' };
const languageOf = (value: unknown) => LANGUAGES[toText(value).toLowerCase()] ?? '';

// How its seasons stand today. The details come from a site that is not TMDB: they have no number of their own.
export function showFrom(all: readonly Episode[], isOver: boolean, today: string): Partial<TmdbDetails> {
	const usual = all.filter(({ season }) => season > 0);
	const seasons = new Map<number, Episode[]>();
	for (const episode of [...all].sort((a, b) => a.season - b.season || a.number - b.number)) seasons.set(episode.season, [...seasons.get(episode.season) ?? [], episode]);
	const dated = usual.filter(({ airDate }) => airDate).sort((a, b) => (a.airDate ?? '').localeCompare(b.airDate ?? '') || a.season - b.season || a.number - b.number);
	const last = dated.filter(({ airDate }) => (airDate ?? '') <= today).pop();
	const next = dated.find(({ airDate }) => (airDate ?? '') > today);
	return {
		// Some have no day: the last one known may not be the last one
		last_air_date: usual.some(({ airDate }) => airDate === '') ? null : last?.airDate ?? null, in_production: !isOver, status: isOver ? 'Ended' : 'Returning Series',
		next_episode_to_air: next ? { season_number: next.season, episode_number: next.number, air_date: next.airDate } : null,
		number_of_episodes: usual.length, number_of_seasons: Array.from(seasons.keys()).filter(season => season > 0).length,
		seasons: Array.from(seasons, ([season, episodes]): TmdbSeason => ({ season_number: season, episode_count: episodes.length, air_date: episodes.find(({ airDate }) => airDate)?.airDate ?? (episodes.some(({ airDate }) => airDate === '') ? '1900-01-01' : null) })),
		note_episodes: seasons,
	};
}

// People of these sites have no page here: below zero, nobody looks for them
const castOf = (people: { name: string; character: string }[]) => Array.from(new Map(people.filter(({ name }) => name).map(person => [person.name, person])).values()).map((person, i) => ({ id: -(i + 1), ...person }));

export function mazeDetails(json: unknown, language: string, today: string): TmdbDetails | null {
	const [found] = isObject(json) ? readMazeShow(json) : [];
	if (!found || !isObject(json)) return null;
	const channel = isObject(json['network']) ? json['network'] : json['webChannel'];
	const country = toText(field(field(channel, 'country'), 'code'));
	const runtime = toNumber(json['averageRuntime']) ?? toNumber(json['runtime']);
	const network = toText(field(channel, 'name'));
	const episodes = objects(field(json['_embedded'], 'episodes')).flatMap((episode): Episode[] => {
		const season = toNumber(episode['season']), number = toNumber(episode['number']);
		return season === null || number === null || number < 1 ? [] : [{ season, number, name: toText(episode['name']), airDate: day(episode['airdate']) || null, runtime: toNumber(episode['runtime']), overview: plainText(toText(episode['summary'])) }];
	});
	return {
		id: 0, found_on: 'tvmaze', name: found.title, original_name: found.title, overview: found.overview, poster_path: found.poster, first_air_date: day(json['premiered']),
		genres: genresOf([...(Array.isArray(json['genres']) ? json['genres'].map(toText) : []), toText(json['type']) === 'Animation' ? 'Animation' : ''], language),
		original_language: languageOf(json['language']), origin_country: country ? [country] : [], networks: network ? [{ name: network }] : [],
		episode_run_time: runtime ? [runtime] : [], external_ids: { imdb_id: found.imdbId, tvdb_id: found.tvdbId },
		credits: { cast: castOf(objects(field(json['_embedded'], 'cast')).map(({ person, character }) => ({ name: toText(field(person, 'name')), character: toText(field(character, 'name')) }))) },
		...showFrom(episodes, toText(json['status']) === 'Ended', today),
	};
}

export function tvdbDetails(json: unknown, type: MediaType, aired: readonly TvdbEpisode[], language: string, today: string): TmdbDetails | null {
	const data = field(json, 'data');
	const id = toNumber(field(data, 'id')), name = toText(field(data, 'name'));
	if (!isObject(data) || id === null || !name) return null;
	const translations = objects(field(data['translations'], 'nameTranslations')), overviews = objects(field(data['translations'], 'overviewTranslations'));
	const english = (list: Record<string, unknown>[], what: string) => toText(list.find(item => item['language'] === 'eng')?.[what]);
	const title = english(translations, 'name') || name;
	const imdbId = remoteImdb(data['remoteIds']);
	const shared: TmdbDetails = {
		id: 0, found_on: 'tvdb', overview: english(overviews, 'overview') || toText(data['overview']), poster_path: https(data['image']),
		genres: genresOf(objects(data['genres']).map(genre => toText(genre['name'])), language), original_language: languageOf(data['originalLanguage']),
	};
	if (type === 'Movie') {
		const date = day(field(data['first_release'], 'date')) || toText(data['year']);
		return { ...shared, title, original_title: name, runtime: toNumber(data['runtime']), release_date: date, imdb_id: imdbId };
	}
	const runtime = toNumber(data['averageRuntime']);
	return {
		...shared, name: title, original_name: name, first_air_date: day(data['firstAired']) || toText(data['year']), episode_run_time: runtime ? [runtime] : [], external_ids: { imdb_id: imdbId, tvdb_id: id },
		...showFrom(aired.filter(({ season, number }) => season >= 0 && number > 0).map(({ season, number, name: episode, aired: airDate }) => ({ season, number, name: episode, airDate, runtime: null, overview: '' })), toText(field(data['status'], 'name')) === 'Ended', today),
	};
}

// ---- Kitsu and AniList: anime only, one title for each season ----

const listOf = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const texts = (values: unknown[]) => Array.from(new Set(values.map(toText).filter(Boolean)));

function readKitsuAnime(item: unknown): Found[] {
	const id = toText(field(item, 'id')), about = field(item, 'attributes');
	if (!/^\d+$/.test(id) || !isObject(about) || about['nsfw'] === true || toText(about['subtype']) === 'music') return [];
	const names = about['titles'];
	const [title = '', ...others] = texts([field(names, 'en'), field(names, 'en_us'), about['canonicalTitle'], field(names, 'en_jp'), field(names, 'ja_jp'), ...listOf(about['abbreviatedTitles'])]);
	const type = toText(about['subtype']) === 'movie' ? 'Movie' : 'Series';
	return title ? [{ source: 'kitsu', type, title, others, year: day(about['startDate']).slice(0, 4), imdbId: '', tvdbId: null, page: pageOf('kitsu', type, id), poster: https(field(about['posterImage'], 'large')), overview: plainText(toText(about['synopsis'])) }] : [];
}
export const readKitsuSearch = (json: unknown): Found[] => objects(field(json, 'data')).flatMap(readKitsuAnime);

const NAMES = 'title { romaji english native }';
export const ANILIST_SEARCH = `query ($text: String) { Page(perPage: 8) { media(search: $text, type: ANIME, isAdult: false) { id format ${NAMES} synonyms description startDate { year month day } coverImage { extraLarge } } } }`;
export const ANILIST_ONE = `query ($id: Int) { Media(id: $id, type: ANIME) { id format status episodes duration countryOfOrigin genres ${NAMES} synonyms description startDate { year month day } endDate { year month day } nextAiringEpisode { episode airingAt } coverImage { extraLarge } bannerImage studios(isMain: true) { nodes { name } } } }`;

function readAnilistAnime(item: unknown): Found[] {
	const id = toNumber(field(item, 'id')), format = toText(field(item, 'format'));
	if (id === null || !isObject(item) || format === 'MUSIC') return [];
	const names = item['title'];
	const [title = '', ...others] = texts([field(names, 'english'), field(names, 'romaji'), field(names, 'native'), ...listOf(item['synonyms'])]);
	const type = format === 'MOVIE' ? 'Movie' : 'Series';
	return title ? [{ source: 'anilist', type, title, others, year: toText(field(item['startDate'], 'year')), imdbId: '', tvdbId: null, page: pageOf('anilist', type, String(id)), poster: https(field(item['coverImage'], 'extraLarge')), overview: plainText(toText(item['description'])) }] : [];
}
export const readAnilistSearch = (json: unknown): Found[] => objects(field(field(field(json, 'data'), 'Page'), 'media')).flatMap(readAnilistAnime);

// Every episode has a number, few have a name or a day. '': already out, without its day. null: not out yet.
export function animeEpisodes(total: number, known: readonly Episode[], start: string, isOver: boolean, next: { number: number; day: string } | null = null): Episode[] {
	const byNumber = new Map(known.map(episode => [episode.number, episode]));
	const isDated = known.some(({ airDate }) => airDate);
	const dayOf = (number: number): string | null => {
		if (next && number >= next.number) return number === next.number ? next.day : null;
		if (number === 1 && start) return start;
		return isOver || next !== null || (start !== '' && !isDated) ? '' : null;
	};
	return Array.from({ length: Math.max(total, next?.number ?? 0, ...byNumber.keys()) }, (_, i) => {
		const episode = byNumber.get(i + 1);
		return { season: 1, number: i + 1, name: episode?.name ?? '', airDate: episode?.airDate || dayOf(i + 1), runtime: episode?.runtime ?? null, overview: episode?.overview ?? '' };
	});
}

export function readKitsuEpisodes(json: unknown): Episode[] {
	return objects(field(json, 'data')).flatMap((item): Episode[] => {
		const about = item['attributes'], number = toNumber(field(about, 'number'));
		return number === null || !Number.isInteger(number) || number < 1 ? [] : [{ season: 1, number, name: toText(field(field(about, 'titles'), 'en')) || toText(field(about, 'canonicalTitle')), airDate: day(field(about, 'airdate')) || null, runtime: toNumber(field(about, 'length')), overview: plainText(toText(field(about, 'synopsis'))) }];
	});
}

const KNOWN_GENRES = ['action', 'adventure', 'comedy', 'crime', 'documentary', 'drama', 'family', 'fantasy', 'horror', 'music', 'mystery', 'romance', 'thriller', 'science fiction', 'sci-fi'];

function animeDetails(found: Found, original: string, start: string, end: string, episodes: Episode[], isOver: boolean, runtime: number | null, today: string): TmdbDetails {
	const shared: TmdbDetails = { id: 0, found_on: found.source, overview: found.overview, poster_path: found.poster, original_language: 'ja', origin_country: ['JP'] };
	if (found.type === 'Movie') return { ...shared, title: found.title, original_title: original, release_date: start, runtime };
	return { ...shared, name: found.title, original_name: original, first_air_date: start, episode_run_time: runtime ? [runtime] : [], ...showFrom(episodes, isOver, today), ...(isOver && end ? { last_air_date: end } : {}) };
}

export function kitsuDetails(json: unknown, known: readonly Episode[], language: string, today: string): TmdbDetails | null {
	const data = field(json, 'data');
	const [found] = readKitsuAnime(data);
	if (!found) return null;
	const about = field(data, 'attributes');
	const start = day(field(about, 'startDate')), isOver = toText(field(about, 'status')) === 'finished';
	const isOut = start !== '' && start <= today;
	const genres = objects(field(json, 'included')).map(item => toText(field(item['attributes'], 'title'))).filter(name => KNOWN_GENRES.includes(name.toLowerCase()));
	const original = toText(field(field(about, 'titles'), 'ja_jp')) || toText(field(about, 'canonicalTitle'));
	return { ...animeDetails(found, original, start, day(field(about, 'endDate')), animeEpisodes(toNumber(field(about, 'episodeCount')) ?? 0, known, isOut ? start : '', isOver), isOver, toNumber(field(about, 'episodeLength')), today), genres: genresOf(['Animation', ...genres], language) };
}

const fuzzyDay = (value: unknown) => {
	const [year, month, date] = ['year', 'month', 'day'].map(name => toNumber(field(value, name)));
	return year && month && date ? `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}` : year ? String(year) : '';
};

export function anilistDetails(json: unknown, language: string, today: string): TmdbDetails | null {
	const item = field(field(json, 'data'), 'Media');
	const [found] = readAnilistAnime(item);
	if (!found || !isObject(item)) return null;
	const start = fuzzyDay(item['startDate']), isOver = ['FINISHED', 'CANCELLED'].includes(toText(item['status']));
	const isOut = isOver || ['RELEASING', 'HIATUS'].includes(toText(item['status']));
	const number = toNumber(field(item['nextAiringEpisode'], 'episode')), at = toNumber(field(item['nextAiringEpisode'], 'airingAt'));
	const next = number && at ? { number, day: new Date(at * 1000).toISOString().slice(0, 10) } : null;
	const country = toText(item['countryOfOrigin']), studios = objects(field(item['studios'], 'nodes')).map(studio => ({ name: toText(studio['name']) })).filter(({ name }) => name);
	return {
		...animeDetails(found, toText(field(item['title'], 'native')) || found.title, start, day(fuzzyDay(item['endDate'])), animeEpisodes(toNumber(item['episodes']) ?? 0, [], isOut ? day(start) : '', isOver, next), isOver, toNumber(item['duration']), today),
		genres: genresOf(['Animation', ...(Array.isArray(item['genres']) ? item['genres'].map(toText) : [])], language), production_companies: studios, backdrop_path: https(item['bannerImage']),
		origin_country: country ? [country] : [], original_language: { JP: 'ja', KR: 'ko', CN: 'zh', TW: 'zh' }[country] ?? '',
	};
}
