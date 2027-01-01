import { genreName } from './genres';
import { isObject } from './json';
import { wikidataCodes } from './languages';
import { type MediaType } from './media';
import { toText } from './frontmatter';
import type { RawTitle, TmdbDetails, TmdbSeason } from './properties';

// Without a TMDB key, titles come from the public catalogue of Stremio (Cinemeta) and from Wikidata.
// Here they take the shape of the answers of TMDB, with the same numbers: the notes are the same with or without a key.

export interface Listed { imdbId: string; title: string; year: string; type: MediaType }
export interface Fact { type: MediaType; id: number; imdbId: string; label: string; links: number }
export interface Origin { label: string; original: string; language: string; countries: string[] }

const IMDB = /^tt\d{5,}$/;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const words = (value: unknown): string[] => list(value).map(toText).filter(Boolean);
const day = (value: unknown): string => /^\d{4}-\d{2}-\d{2}/.exec(toText(value))?.[0] ?? '';

// An episode of the evening in America is already tomorrow in universal time
export function airDay(value: unknown): string {
	const text = toText(value);
	if (!day(text) || /T00:00:00/.test(text) || !text.includes('T')) return day(text);
	const at = Date.parse(text);
	return Number.isNaN(at) ? '' : new Date(at - 6 * 3600 * 1000).toISOString().slice(0, 10);
}

export function readCatalog(json: unknown, type: MediaType): Listed[] {
	return list(isObject(json) ? json['metas'] : null).filter(isObject).map(meta => ({
		type, imdbId: toText(meta['imdb_id']) || toText(meta['id']), title: toText(meta['name']), year: /\d{4}/.exec(toText(meta['releaseInfo']))?.[0] ?? '',
	})).filter(({ imdbId, title }) => IMDB.test(imdbId) && title !== '');
}

const quoted = (ids: readonly string[]) => ids.filter(id => IMDB.test(id)).map(id => `"${id}"`).join(' ');
const FACTS = 'OPTIONAL{?item wdt:P4947 ?film.} OPTIONAL{?item wdt:P4983 ?show.} ?item wikibase:sitelinks ?links.';
const label = (language: string) => {
	const codes = wikidataCodes(language);
	const names = codes.map((_, i) => `?label${i}`);
	return `${codes.map((code, i) => `OPTIONAL{?item rdfs:label ${names[i]}. FILTER(LANG(${names[i]})="${code}")}`).join(' ')} BIND(COALESCE(${names.join(',')}) AS ?label)`;
};

// The numbers of TMDB for these numbers of IMDb, with their names in the language of the user
export const factsQuery = (imdbIds: readonly string[], language: string) =>
	`SELECT ?imdb ?film ?show ?links ?label WHERE{VALUES ?imdb{${quoted(imdbIds)}} ?item wdt:P345 ?imdb. ${FACTS} ${label(language)}}`;
export const tvdbQuery = (tvdbId: number) =>
	`SELECT ?imdb ?film ?show ?links WHERE{?item wdt:P4835 "${Math.trunc(tvdbId)}". OPTIONAL{?item wdt:P345 ?imdb.} ${FACTS}} LIMIT 5`;
export const imdbQuery = (type: MediaType, id: number) =>
	`SELECT ?imdb WHERE{?item wdt:${type === 'Movie' ? 'P4947' : 'P4983'} "${Math.trunc(id)}"; wdt:P345 ?imdb.} LIMIT 5`;
export const originQuery = (imdbId: string, language: string) =>
	`SELECT ?label ?original (LANG(?original) AS ?in) ?code ?country WHERE{?item wdt:P345 "${IMDB.test(imdbId) ? imdbId : ''}". ${label(language)} OPTIONAL{?item wdt:P1476 ?original.} OPTIONAL{?item wdt:P364/wdt:P218 ?code.} OPTIONAL{?item wdt:P495/wdt:P297 ?country.}} LIMIT 50`;

type Row = Record<string, string>;
export function readRows(json: unknown): Row[] {
	const results = isObject(json) ? json['results'] : null;
	return list(isObject(results) ? results['bindings'] : null).filter(isObject).map(row =>
		Object.fromEntries(Object.entries(row).map(([name, cell]) => [name, isObject(cell) ? toText(cell['value']) : ''])));
}

export function readFacts(json: unknown): Fact[] {
	return readRows(json).flatMap(({ imdb = '', film, show, links, label: name = '' }): Fact[] => {
		const id = Number(film || show);
		return Number.isInteger(id) && id > 0 ? [{ type: film ? 'Movie' : 'Series', id, imdbId: imdb, label: name, links: Number(links) || 0 }] : [];
	});
}

export function readOrigin(json: unknown): Origin {
	const rows = readRows(json);
	const all = (name: string) => Array.from(new Set(rows.map(row => row[name] ?? '').filter(Boolean)));
	// Anybody can write there: a title in another language than the one of the film is a mistake
	const original = rows.find(row => row['original'] && row['in'] && row['in'] === row['code'])?.['original'] ?? '';
	return { label: all('label')[0] ?? '', original, language: all('code')[0] ?? '', countries: all('country') };
}

// Films and shows one after the other, in the order the catalogue found them
export function mix<T>(a: readonly T[], b: readonly T[]): T[] {
	return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter((item): item is T & object => item !== undefined && item !== null);
}

// What TMDB does not know cannot become a note
export function toRaw(listed: Listed, fact: Pick<Fact, 'id' | 'label' | 'links'>): RawTitle {
	const isMovie = listed.type === 'Movie';
	const title = fact.label || listed.title;
	const date = listed.year ? `${listed.year}` : '';
	return {
		id: fact.id, media_type: isMovie ? 'movie' : 'tv', poster_path: posterOf(listed.imdbId), vote_count: fact.links,
		...(isMovie ? { title, original_title: listed.title, release_date: date } : { name: title, original_name: listed.title, first_air_date: date }),
	};
}

export const posterOf = (imdbId: string) => `https://images.metahub.space/poster/medium/${imdbId}/img`;

export interface Video { season: number; number: number; name: string; date: string; overview: string }
export function videosOf(meta: Record<string, unknown>): Video[] {
	const videos = list(meta['videos']).filter(isObject).map(video => ({
		season: Number(video['season']), number: Number(video['episode'] ?? video['number']), name: toText(video['name']) || toText(video['title']),
		date: airDay(video['firstAired'] ?? video['released']), overview: toText(video['overview']) || toText(video['description']),
	})).filter(({ season, number }) => Number.isInteger(season) && Number.isInteger(number) && season >= 0 && number > 0);
	return Array.from(new Map(videos.map(video => [`${video.season}-${video.number}`, video])).values()).sort((a, b) => a.season - b.season || a.number - b.number);
}

const SAME_GENRE: Record<string, string> = { 'sci-fi': 'Science Fiction', scifi: 'Science Fiction', 'science-fiction': 'Science Fiction' };
const minutes = (value: unknown): number => {
	const [, hours, rest] = /^(?:(\d+)\s*h\w*\s*)?(?:(\d+)\s*(?:m\w*)?)?/i.exec(toText(value).trim()) ?? [];
	return (Number(hours) || 0) * 60 + (Number(rest) || 0);
};
// These people have no number of TMDB: below zero, so that nobody looks for their page
const people = (names: string[], from: number) => names.map((name, i) => ({ id: -(from + i), name }));
export const isUnnumbered = (id: number) => id < 0;

export function toDetails(type: MediaType, id: number, meta: Record<string, unknown>, origin: Origin | null, language: string, today: string): TmdbDetails {
	const isMovie = type === 'Movie';
	const name = toText(meta['name']);
	const title = origin?.label || name;
	const original = origin?.original || name;
	const imdbId = toText(meta['imdb_id']) || toText(meta['id']);
	const genres = words(meta['genres'] ?? meta['genre']).map(genre => ({ name: genreName(SAME_GENRE[genre.toLowerCase()] ?? genre, language) }));
	const directors = people(words(meta['director']), 1000);
	const writers = people(words(meta['writer']), 2000);
	const released = airDay(meta['released']);
	const length = minutes(meta['runtime']);
	const background = toText(meta['background']);
	const shared: TmdbDetails = {
		id,
		overview: toText(meta['description']),
		poster_path: imdbId ? posterOf(imdbId) : null,
		// The small ones are too blurred for a banner
		backdrop_path: background.startsWith('https://images.metahub.space/') ? background.replace('/medium/', '/big/') : null,
		genres,
		credits: {
			cast: people(words(meta['cast']), 1),
			crew: [...directors.map(member => ({ ...member, job: 'Director' })), ...(isMovie ? writers.map(member => ({ ...member, job: 'Screenplay' })) : [])],
		},
		videos: { results: list(meta['trailers']).filter(isObject).map(trailer => ({ type: toText(trailer['type']), site: 'YouTube', key: toText(trailer['source']) })).filter(({ key }) => /^[\w-]{6,20}$/.test(key)) },
		...(origin?.language ? { original_language: origin.language } : {}),
		origin_country: origin?.countries ?? [],
	};
	if (isMovie) return { ...shared, title, original_title: original, runtime: length, release_date: released, status: released && released <= today ? 'Released' : '', imdb_id: imdbId };

	const videos = videosOf(meta);
	const usual = videos.filter(({ season }) => season > 0);
	const seasons: TmdbSeason[] = Array.from(new Set(videos.map(({ season }) => season)), season => {
		const episodes = videos.filter(video => video.season === season);
		return { season_number: season, episode_count: episodes.length, air_date: episodes[0]?.date || null };
	});
	const aired = usual.filter(({ date }) => date !== '' && date <= today).sort((a, b) => a.date.localeCompare(b.date));
	const last = aired[aired.length - 1];
	const next = usual.filter(({ date }) => date > today).sort((a, b) => a.date.localeCompare(b.date) || a.season - b.season || a.number - b.number)[0];
	const isOver = /^(ended|canceled|cancelled)$/i.test(toText(meta['status']));
	return {
		...shared, name: title, original_name: original, external_ids: { imdb_id: imdbId }, created_by: writers,
		first_air_date: usual[0]?.date || released, last_air_date: last?.date ?? null,
		episode_run_time: length > 0 ? [length] : [],
		last_episode_to_air: last ? { season_number: last.season, episode_number: last.number } : null,
		next_episode_to_air: next ? { season_number: next.season, episode_number: next.number, air_date: next.date } : null,
		in_production: !isOver, status: isOver ? 'Ended' : 'Returning Series',
		number_of_episodes: usual.length, number_of_seasons: seasons.filter(({ season_number }) => season_number > 0).length, seasons,
	};
}

// In the shape of "/tv/{id}/season/{number}"
export function toSeason(meta: Record<string, unknown>, season: number): unknown {
	const runtime = minutes(meta['runtime']) || null;
	return { episodes: videosOf(meta).filter(video => video.season === season).map(({ number, name, date, overview }) => ({ episode_number: number, name, air_date: date || null, runtime, overview })) };
}
