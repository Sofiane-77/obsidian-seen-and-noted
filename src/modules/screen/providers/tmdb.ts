import { StoppedError } from '../../../core/http';
import type { Keeper } from '../services/offline';
import type { SharedLink } from '../domain/sharedLink';
import type { MediaType } from '../domain/media';
import { neighbourOf } from '../domain/languages';
import type { Episode } from '../domain/episodes';
import { readGroups, type EpisodeGroup, type RawGroup } from '../domain/episodeOrder';
import { parseDate } from '../domain/dates';
import { isWriting, progressOf, type RawTitle, type ShowProgress, type TmdbDetails } from '../domain/properties';
import type { Candidate } from '../domain/imports';
import type { Person } from '../domain/person';
import type { SearchResult } from '../domain/searchResult';
import { smallDetails } from '../domain/offline';
import { releaseDateIn } from '../domain/schedule';
import { normalize } from '../domain/search';
import { KeylessSource } from './keyless';

const BASE_URL = 'https://api.themoviedb.org/3';
const CACHE_DURATION = 60 * 60 * 1000;
const CACHE_SIZE = 200;
// How far each show is, its seasons and release dates are small: a large library has all of them at once
const SMALL_CACHE_SIZE = 2000;
const MAX_ATTEMPTS = 3;
// After a failure, the sheets kept answer at once for a while
const OFFLINE_PAUSE = 20_000;
const PERSON_CREDITS = 200;
// The genre, for films and shows
const ANIMATION = 16;

export type TmdbErrorCode = 'missing-key' | 'invalid-key' | 'not-found' | 'offline' | 'unavailable';

export class TmdbError extends Error {
	constructor(readonly code: TmdbErrorCode, readonly status?: number) {
		super(`TMDB: ${code}${status ? ` (${status})` : ''}`);
	}
}

export interface HttpResponse {
	status: number;
	headers: Record<string, string>;
	json: unknown;
}
export type HttpGet = (url: string, headers: Record<string, string>) => Promise<HttpResponse>;

// Popular films and shows of the week, films in cinemas and films about to be there
export type MomentList = 'films' | 'shows' | 'cinema' | 'soon';
export type DatedResult = SearchResult & { date: string | null };

interface RawPerson {
	name?: string;
	profile_path?: string | null;
	birthday?: string | null;
	deathday?: string | null;
	biography?: string;
	combined_credits?: { cast?: RawTitle[]; crew?: RawTitle[] };
}

interface RawImage { file_path: string; iso_639_1: string | null; vote_average?: number }
interface RawImages {
	posters?: RawImage[];
	backdrops?: RawImage[];
}

export function toResult(raw: RawTitle, type?: MediaType): SearchResult {
	return {
		id: raw.id,
		type: type ?? (raw.media_type === 'tv' ? 'Series' : 'Movie'),
		title: raw.title || raw.name || '',
		year: (raw.release_date || raw.first_air_date || '').slice(0, 4),
		posterPath: raw.poster_path ?? null,
		overview: raw.overview ?? '',
		genreIds: raw.genre_ids ?? [],
		average: raw.vote_average ?? null,
		votes: raw.vote_count ?? 0,
	};
}

const isTitle = (raw: RawTitle) => raw.media_type === 'movie' || raw.media_type === 'tv';
// "Superman (1978)" or "Superman 1978", but not "1984"
export function splitYear(query: string): { title: string; year: string } | null {
	const match = /^(.*\S)\s+\(?((?:18|19|20)\d{2})\)?$/.exec(query.trim());
	return match?.[1] && match[2] ? { title: match[1], year: match[2] } : null;
}
const typePath = (type: MediaType) => type === 'Movie' ? 'movie' : 'tv';

// "Self - Host", "Himself (archive footage)": a guest, not a part
export const isOwnRole = (character: string | undefined): boolean => /^\s*(self|himself|herself|themself|themselves|lui-même|elle-même)(?![\p{L}])/iu.test(character ?? '');

// Japanese, Korean, Cyrillic…
const isNotLatin = (title: string) => /(?!\p{Script=Latin})\p{L}/u.test(title);

// What was read not long ago, the oldest leaving first
class Answers {
	private readonly kept = new Map<string, { expires: number; data: unknown }>();

	constructor(private readonly size: number) {}

	get(key: string): { data: unknown } | null {
		const found = this.kept.get(key);
		return found && found.expires > Date.now() ? found : null;
	}

	set(key: string, data: unknown): void {
		this.kept.delete(key);
		this.kept.set(key, { expires: Date.now() + CACHE_DURATION, data });
		const oldest = this.kept.keys().next().value;
		if (this.kept.size > this.size && oldest !== undefined) this.kept.delete(oldest);
	}
}

const wait = (duration: number) => new Promise<void>(resolve => window.setTimeout(resolve, duration));

interface Translations { translations?: { translations?: { iso_639_1: string; iso_3166_1: string; data?: { title?: string; name?: string } }[] } }
const hasOwnTitle = ({ translations }: Translations, code: string): boolean =>
	(translations?.translations ?? []).some(({ iso_639_1: language, iso_3166_1: country, data }) => `${language}-${country}` === code && Boolean(data?.title || data?.name));

export class TmdbClient {
	private readonly cache = new Answers(CACHE_SIZE);
	private readonly small = new Answers(SMALL_CACHE_SIZE);
	// Asked and not answered yet: the same question is not asked twice
	private readonly asking = new Map<string, Promise<unknown>>();
	// What comes from an earlier day, and when it was read
	private readonly old = new WeakMap<object, number>();
	private offlineUntil = 0;
	private readonly keyless = new KeylessSource((url, headers) => this.request(url, headers), (type, id) => this.options().imdbIdOf?.(type, id) ?? '');

	constructor(
		private readonly get: HttpGet,
		private readonly options: () => { apiKey: string; language: string; latinTitles?: boolean; sagaNumbers?: boolean; country?: string; isKeyless?: boolean; imdbIdOf?: (type: MediaType, id: number) => string },
		private readonly sleep = wait,
		private readonly keeper: Keeper | null = null,
	) {}

	// null: fresh from TMDB
	keptOn(answer: object): number | null {
		return this.old.get(answer) ?? null;
	}

	// With "isOldFine", what was read another day takes the place of TMDB when there is no connection
	private async keeping<T extends object>(key: string, isOldFine: boolean, load: () => Promise<T>, small: ((answer: T) => { data: unknown; isMain: boolean } | null) | null): Promise<T> {
		const { keeper } = this;
		if (!keeper?.isOn()) return load();
		const kept = async (): Promise<T | null> => {
			const copy = isOldFine ? await keeper.get(key) : null;
			if (!copy) return null;
			const data = copy.data as T;
			this.old.set(data, copy.at);
			return data;
		};
		// Known to be offline: no need to try three times for each part of the sheet
		const isOffline = navigator.onLine === false || Date.now() < this.offlineUntil;
		if (isOffline) {
			const copy = await kept();
			if (copy) return copy;
		}
		try {
			const answer = await load();
			this.offlineUntil = 0;
			const copy = small?.(answer);
			if (copy) void keeper.put(key, copy.data, copy.isMain);
			return answer;
		} catch (error) {
			if (!(error instanceof TmdbError) || !['offline', 'unavailable'].includes(error.code)) throw error;
			if (error.code === 'offline') this.offlineUntil = Date.now() + OFFLINE_PAUSE;
			const copy = await kept();
			if (copy) return copy;
			throw error;
		}
	}

	private keyOf(path: string, language = this.options().language): string {
		return `${path} ${language} ${this.options().country ?? ''}`;
	}

	// "Superman 1978": TMDB does not read a year in a name. The full text comes first, for "Blade Runner 2049".
	async search(query: string): Promise<SearchResult[]> {
		const ask = async (path: string, text: string, extra: Record<string, string> = {}) =>
			(await this.fetch<{ results?: RawTitle[] }>(`/search/${path}`, { query: text, language: this.options().language, include_adult: 'false', ...extra })).results ?? [];
		const dated = splitYear(query);
		const [all, films, shows] = await Promise.all([
			ask('multi', query),
			dated ? ask('movie', dated.title, { year: dated.year }) : [],
			dated ? ask('tv', dated.title, { first_air_date_year: dated.year }) : [],
		]);
		const found = [...all.filter(isTitle).map(raw => toResult(raw)), ...films.map(raw => toResult(raw, 'Movie')), ...shows.map(raw => toResult(raw, 'Series'))];
		// The very title first: "M" would come after everything with an M in it
		const [whole, name] = [normalize(query), normalize(dated?.title ?? '')];
		const isExact = ({ title, year }: SearchResult) => normalize(title) === whole || (dated !== null && year === dated.year && normalize(title) === name);
		return Array.from(new Map(found.map(result => [`${result.type}-${result.id}`, result])).values()).sort((a, b) => Number(isExact(b)) - Number(isExact(a)));
	}

	// "isFull" adds what a sheet shows but a note does not keep
	// isOldFine: offline, the sheet opened another day is enough
	async details(type: MediaType, id: number, isFull = false, isOldFine = isFull): Promise<TmdbDetails> {
		return this.keeping(this.keyOf(`/${typePath(type)}/${id}`), isOldFine, () => this.askDetails(type, id, isFull), isFull ? answer => ({ data: smallDetails(answer, this.options().country ?? ''), isMain: true }) : null);
	}

	private async askDetails(type: MediaType, id: number, isFull: boolean): Promise<TmdbDetails> {
		const { language, latinTitles } = this.options();
		const path = `/${typePath(type)}/${id}`;
		const extras = ['credits', 'videos', 'watch/providers', ...(latinTitles ? ['alternative_titles'] : []),
			// A film has its IMDb number without asking
			...(type === 'Series' ? ['external_ids', 'content_ratings'] : ['release_dates']),
			...(isFull ? ['recommendations', ...(type === 'Series' ? ['episode_groups'] : [])] : [])];
		const details = await this.fetch<TmdbDetails>(path, {
			language,
			append_to_response: extras.join(','),
			include_video_language: Array.from(new Set([language.slice(0, 2), 'en'])).join(','),
		}, {
			// What a sheet just read is also what is followed: the two never disagree
			onAnswer: answer => { if (type === 'Series') this.small.set(this.keyed(`tv ${id} ${language}`), progressOf(answer)); },
		});
		if (language.startsWith('en')) return details;
		// Without a key, the overviews are in English only
		const neighbour = this.options().apiKey.trim() ? neighbourOf(language) : null;
		let shown = details, isLocalized = false;
		// Better in the same language from elsewhere, then in English, than nothing or than an alphabet the user may not read
		for (const other of [...(neighbour ? [neighbour] : []), 'en-US']) {
			// Without a translation, TMDB answers with the original title
			const title = shown.title ?? shown.name ?? '';
			const isOriginal = !isLocalized && title === (details.original_title ?? details.original_name) && !language.startsWith(details.original_language ?? '-');
			if (shown.overview && !(isOriginal && isNotLatin(title))) break;
			const answer = await this.fetch<TmdbDetails & Translations>(path, { language: other, ...(other === neighbour ? { append_to_response: 'translations' } : {}) });
			// The same title as the original one can be the real one there: TMDB says when it was written for this language
			if (other === neighbour) isLocalized = hasOwnTitle(answer, language.includes('-') ? language : neighbourOf(other) ?? language);
			const name = answer.title || answer.name;
			const isNamed = isOriginal && !isLocalized && name && (other === neighbour || isNotLatin(title));
			shown = {
				...shown,
				overview: shown.overview || (answer.overview ?? ''),
				...(other === neighbour && !shown.tagline && answer.tagline ? { tagline: answer.tagline } : {}),
				...(isNamed ? (details.title === undefined ? { name } : { title: name }) : {}),
			};
		}
		return shown;
	}

	// How far a show is and what comes. Without what only its sheet and its note say, so the answer is light.
	async progress(id: number, isOldFine = false): Promise<ShowProgress> {
		const { language } = this.options();
		return this.keeping<ShowProgress>(this.keyOf(`/tv/${id}`), isOldFine, () => this.remembered(`tv ${id} ${language}`,
			async () => progressOf(await this.fetch<TmdbDetails>(`/tv/${id}`, { language }, { isKept: false }))), null);
	}

	// What a note is made of. The place in a saga needs one more answer, shared by all its films.
	async noteDetails(type: MediaType, id: number): Promise<TmdbDetails> {
		const details = await this.details(type, id);
		const saga = details.belongs_to_collection;
		if (type !== 'Movie' || !saga || !this.options().sagaNumbers) return details;
		// A note without its number is better than no note
		const parts = await this.collection(saga.id).catch(() => []);
		const place = parts.findIndex(part => part.id === id);
		// Alone, or without a date: its place is not known yet
		return parts.length > 1 && parts[place]?.year ? { ...details, saga_number: place + 1 } : details;
	}

	async season(id: number, season: number, language = this.options().language): Promise<Episode[]> {
		// Only the ones of a show whose sheet is kept: an import reads hundreds of them
		const isKept = await this.keeper?.has(this.keyOf(`/tv/${id}`, language)) ?? false;
		return this.keeping(this.keyOf(`/tv/${id}/season/${season}`, language), true, () => this.remembered(`tv ${id} ${season} ${language}`, () => this.askSeason(id, season, language)), isKept ? data => ({ data, isMain: false }) : null);
	}

	private async askSeason(id: number, season: number, language: string): Promise<Episode[]> {
		const data = await this.fetch<{ episodes?: { episode_number: number; name?: string; air_date?: string | null; runtime?: number | null; overview?: string }[] }>(
			`/tv/${id}/season/${season}`, { language }, { isKept: false });
		return (data.episodes ?? []).map(episode => ({
			season,
			number: episode.episode_number,
			name: episode.name ?? '',
			airDate: parseDate(episode.air_date),
			runtime: episode.runtime ?? null,
			overview: episode.overview ?? '',
		}));
	}

	async episodeGroups(orderId: string): Promise<EpisodeGroup[]> {
		return this.keeping(this.keyOf(`/tv/episode_group/${orderId}`), true, () => this.askGroups(orderId), data => ({ data, isMain: false }));
	}

	private async askGroups(orderId: string): Promise<EpisodeGroup[]> {
		const data = await this.fetch<{ groups?: RawGroup[] }>(`/tv/episode_group/${encodeURIComponent(orderId)}`, { language: this.options().language });
		return readGroups(data.groups);
	}

	async collection(id: number): Promise<SearchResult[]> {
		return this.keeping(this.keyOf(`/collection/${id}`), true, () => this.askCollection(id), titles => ({ data: titles.map(title => ({ ...title, overview: '' })), isMain: false }));
	}

	private async askCollection(id: number): Promise<SearchResult[]> {
		const data = await this.fetch<{ parts?: RawTitle[] }>(`/collection/${id}`, { language: this.options().language });
		// Films without a date are only announced
		return [...data.parts ?? []].sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999')).map(raw => toResult(raw, 'Movie'));
	}

	// Several pages at once. A page that is not there is empty.
	private async pages(path: string, params: Record<string, string>, type: MediaType, count: number): Promise<SearchResult[]> {
		const lists = await Promise.all(Array.from({ length: count }, async (_, i) =>
			(await this.fetch<{ results?: RawTitle[] }>(path, { ...params, language: this.options().language, page: String(i + 1) })).results ?? []));
		return Array.from(new Map(lists.flat().map(raw => [raw.id, toResult(raw, type)])).values());
	}

	async recommendations(type: MediaType, id: number, pages: number): Promise<SearchResult[]> {
		return this.pages(`/${typePath(type)}/${id}/recommendations`, {}, type, pages);
	}

	async discover(type: MediaType, params: Record<string, string>, pages: number): Promise<SearchResult[]> {
		return this.pages(`/discover/${typePath(type)}`, params, type, pages);
	}

	// The themes of a title: "heist", "detective"…
	async keywords(type: MediaType, id: number): Promise<number[]> {
		const data = await this.fetch<{ keywords?: { id: number }[]; results?: { id: number }[] }>(`/${typePath(type)}/${id}/keywords`, {});
		return (data.keywords ?? data.results ?? []).map(keyword => keyword.id);
	}

	async filmGenres(): Promise<{ id: number; name: string }[]> {
		return (await this.fetch<{ genres?: { id: number; name: string }[] }>('/genre/movie/list', { language: this.options().language })).genres ?? [];
	}

	async moment(list: MomentList, country: string, today: string, pages = list === 'soon' ? 2 : 1): Promise<DatedResult[]> {
		const path = { films: '/trending/movie/week', shows: '/trending/tv/week', cinema: '/movie/now_playing', soon: '/movie/upcoming' }[list];
		const isCinema = list === 'cinema' || list === 'soon';
		const page = async (number: number) => (await this.fetch<{ results?: RawTitle[] }>(path, {
			language: this.options().language, ...(isCinema && country ? { region: country } : {}), ...(number > 1 ? { page: String(number) } : {}),
		})).results ?? [];
		// Many of the "upcoming" films are already out: one page would leave few of them
		const raws = (await Promise.all(Array.from({ length: pages }, (_, i) => page(i + 1)))).flat();
		const titles = Array.from(new Map(raws.map(raw => [raw.id, raw])).values())
			.map(raw => ({ ...toResult(raw, list === 'shows' ? 'Series' : 'Movie'), date: parseDate(raw.release_date || raw.first_air_date) }));
		if (list !== 'soon') return titles;
		return titles.filter(({ date }) => date !== null && date > today).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
	}

	// Exports of other sites use English titles
	async candidates(title: string, year: number | null, type: MediaType = 'Movie', language = 'en-US'): Promise<Candidate[]> {
		const data = await this.fetch<{ results?: RawTitle[] }>(`/search/${typePath(type)}`, { query: title, language, include_adult: 'false', ...(year ? { year: String(year) } : {}) });
		return (data.results ?? []).map(raw => ({
			id: raw.id, title: raw.title ?? raw.name ?? '', originalTitle: raw.original_title ?? raw.original_name ?? '',
			year: (raw.release_date ?? raw.first_air_date ?? '').slice(0, 4), votes: raw.vote_count ?? 0, posterPath: raw.poster_path ?? null,
			isAnimated: raw.genre_ids?.includes(ANIMATION) ?? false,
		}));
	}

	// Its names in the other countries
	async otherTitles(id: number): Promise<string[]> {
		const data = await this.fetch<{ titles?: { title?: string }[] }>(`/movie/${id}/alternative_titles`, {});
		return (data.titles ?? []).flatMap(({ title }) => title ?? []);
	}

	async findByImdb(imdbId: string): Promise<{ type: MediaType; id: number } | null> {
		const data = await this.fetch<{ movie_results?: RawTitle[]; tv_results?: RawTitle[] }>(`/find/${encodeURIComponent(imdbId)}`, { external_source: 'imdb_id' });
		const [movie] = data.movie_results ?? [];
		const [show] = data.tv_results ?? [];
		if (movie) return { type: 'Movie', id: movie.id };
		return show ? { type: 'Series', id: show.id } : null;
	}

	// The same, with what a list of results shows
	async findTitle(id: string, source: 'imdb_id' | 'tvdb_id'): Promise<SearchResult | null> {
		const data = await this.fetch<{ movie_results?: RawTitle[]; tv_results?: RawTitle[] }>(`/find/${encodeURIComponent(id)}`, { external_source: source, language: this.options().language });
		const [movie] = data.movie_results ?? [];
		const [show] = data.tv_results ?? [];
		if (movie) return toResult(movie, 'Movie');
		return show ? toResult(show, 'Series') : null;
	}

	async findByTvdb(tvdbId: number): Promise<{ type: MediaType; id: number } | null> {
		const data = await this.fetch<{ tv_results?: RawTitle[] }>(`/find/${tvdbId}`, { external_source: 'tvdb_id' });
		const [show] = data.tv_results ?? [];
		return show ? { type: 'Series', id: show.id } : null;
	}

	// The title of a shared link, or null
	async fromLink({ tmdb, imdbId }: SharedLink): Promise<SearchResult | null> {
		const found = tmdb ?? (imdbId ? await this.findByImdb(imdbId) : null);
		if (!found) return null;
		try {
			return toResult(await this.details(found.type, found.id), found.type);
		} catch (error) {
			if (error instanceof TmdbError && error.code === 'not-found') return null;
			throw error;
		}
	}

	// Included in a subscription, in this country
	async platforms(type: MediaType, id: number, country: string): Promise<string[]> {
		const data = await this.fetch<NonNullable<TmdbDetails['watch/providers']>>(`/${typePath(type)}/${id}/watch/providers`, {}, { isFresh: true });
		return (data.results?.[country]?.flatrate ?? []).map(({ provider_name }) => provider_name);
	}

	// The best known first
	async countryPlatforms(country: string): Promise<string[]> {
		type Platform = { provider_name: string; display_priority?: number; display_priorities?: Record<string, number> };
		const answers = await Promise.all((['movie', 'tv'] as const).map(type => this.fetch<{ results?: Platform[] }>(`/watch/providers/${type}`, { language: 'en-US', ...(country ? { watch_region: country } : {}) })));
		const places = new Map<string, number>();
		for (const { provider_name: name, display_priority, display_priorities } of answers.flatMap(({ results }) => results ?? [])) {
			places.set(name, Math.min(places.get(name) ?? Infinity, display_priorities?.[country] ?? display_priority ?? 999));
		}
		return Array.from(places.keys()).sort((a, b) => (places.get(a) ?? 0) - (places.get(b) ?? 0));
	}

	async releaseDate(id: number, country: string): Promise<string | null> {
		const data = await this.remembered(`movie ${id} dates`, () => this.fetch<{ results?: Parameters<typeof releaseDateIn>[0] }>(`/movie/${id}/release_dates`, {}, { isKept: false }));
		return releaseDateIn(data.results ?? [], country);
	}

	async pictures(type: MediaType, id: number, kind: 'posters' | 'backdrops'): Promise<string[]> {
		const language = this.options().language.slice(0, 2);
		const data = await this.fetch<RawImages>(`/${typePath(type)}/${id}/images`, { include_image_language: Array.from(new Set([language, 'en', 'null'])).join(',') });
		// A poster is better in the language of the user, a banner without the title written on it
		const wanted = kind === 'posters' ? [language, 'en'] : [null, language];
		const order = (code: string | null) => wanted.includes(code) ? wanted.indexOf(code) : wanted.length;
		return (data[kind] ?? []).filter(({ file_path }) => !file_path.endsWith('.svg'))
			.sort((a, b) => order(a.iso_639_1) - order(b.iso_639_1) || (b.vote_average ?? 0) - (a.vote_average ?? 0))
			.slice(0, 60).map(({ file_path }) => file_path);
	}

	async person(id: number): Promise<Person> {
		return this.keeping(this.keyOf(`/person/${id}`), true, () => this.askPerson(id), person => ({ data: { ...person, credits: person.credits.slice(0, PERSON_CREDITS).map(credit => ({ ...credit, overview: '' })) }, isMain: true }));
	}

	private async askPerson(id: number): Promise<Person> {
		const { language } = this.options();
		const data = await this.fetch<RawPerson>(`/person/${id}`, { language, append_to_response: 'combined_credits' });
		const credits = new Map<string, Person['credits'][number]>();
		const add = (raw: RawTitle, isCast: boolean) => {
			// Talk shows and award ceremonies would hide the real filmography
			if (!isTitle(raw) || raw.genre_ids?.some(genre => genre === 10767 || genre === 10763)) return;
			const result = toResult(raw);
			const key = `${result.type}-${result.id}`;
			if (!credits.has(key)) credits.set(key, { ...result, role: raw.character || raw.job || '', isCast, isSelf: isCast && isOwnRole(raw.character), date: parseDate(raw.release_date || raw.first_air_date) });
		};
		data.combined_credits?.crew?.filter(({ job }) => job === 'Director' || job === 'Creator').forEach(raw => add(raw, false));
		data.combined_credits?.cast?.forEach(raw => add(raw, true));
		// Last: someone who also directs or plays is known for that
		data.combined_credits?.crew?.filter(({ job }) => isWriting(job) && job !== 'Story').forEach(raw => add(raw, false));
		// The script says more than the idea, when someone did both
		data.combined_credits?.crew?.filter(({ job }) => job === 'Story').forEach(raw => add(raw, false));
		return {
			id,
			name: data.name ?? '',
			photoPath: data.profile_path ?? null,
			born: parseDate(data.birthday),
			died: parseDate(data.deathday),
			biography: data.biography ?? '',
			credits: Array.from(credits.values()).sort((a, b) => b.votes - a.votes),
		};
	}

	// "Drama", "Drame" -> "18"
	async genreKeys(): Promise<Map<string, string>> {
		const languages = Array.from(new Set(['en-US', this.options().language]));
		const lists = await Promise.all(languages.flatMap(language => ['movie', 'tv'].map(type =>
			this.fetch<{ genres?: { id: number; name: string }[] }>(`/genre/${type}/list`, { language }))));
		return new Map(lists.flatMap(({ genres }) => (genres ?? []).map(({ id, name }): [string, string] => [normalize(name), String(id)])));
	}

	async checkKey(): Promise<void> {
		await this.fetch('/configuration', {}, { isFresh: true });
	}

	// A key and no key do not answer the same
	private keyed(path: string): string {
		return `${this.options().apiKey.trim() ? '' : 'keyless '}${path}`;
	}

	private async remembered<T>(name: string, load: () => Promise<T>): Promise<T> {
		const key = this.keyed(name);
		const known = this.small.get(key);
		if (known) return known.data as T;
		return this.once(key, async () => {
			const data = await load();
			this.small.set(key, data);
			return data;
		});
	}

	// A failure is not kept: the next one asks again
	private once<T>(key: string, load: () => Promise<T>): Promise<T> {
		const asked = this.asking.get(key);
		if (asked) return asked as Promise<T>;
		const asking = load().finally(() => this.asking.delete(key));
		this.asking.set(key, asking);
		return asking;
	}

	// isFresh: asked again whatever was read before. isKept: false when a smaller form of the answer is kept instead.
	private async fetch<T>(path: string, params: Record<string, string>, { isFresh = false, isKept = true, onAnswer }: { isFresh?: boolean; isKept?: boolean; onAnswer?: (data: T) => void } = {}): Promise<T> {
		const apiKey = this.options().apiKey.trim();
		const query = new URLSearchParams(params);
		const cacheKey = this.keyed(`${path}?${query}`);
		if (!apiKey && !this.options().isKeyless) throw new TmdbError('missing-key');
		const ask = async (): Promise<T> => {
			const data = await this.ask(apiKey, path, query, params) as T;
			if (isKept && !isFresh) this.cache.set(cacheKey, data);
			onAnswer?.(data);
			return data;
		};
		if (isFresh) return ask();
		const cached = this.cache.get(cacheKey);
		return cached ? cached.data as T : this.once(cacheKey, ask);
	}

	private async ask(apiKey: string, path: string, query: URLSearchParams, params: Record<string, string>): Promise<unknown> {
		if (!apiKey) {
			const answer = await this.keyless.answer(path, params);
			if (answer === undefined) throw new TmdbError('missing-key');
			if (answer === null) throw new TmdbError('not-found', 404);
			return answer;
		}

		// v4 tokens are JWTs and go in a header, v3 keys go in the URL
		const headers: Record<string, string> = { Accept: 'application/json' };
		if (apiKey.startsWith('eyJ')) {
			headers['Authorization'] = `Bearer ${apiKey}`;
		} else {
			query.set('api_key', apiKey);
		}
		return this.request(`${BASE_URL}${path}?${query}`, headers);
	}

	// Errors never carry the URL, it may contain the key
	private async request(url: string, headers: Record<string, string>): Promise<unknown> {
		for (let attempt = 1; ; attempt++) {
			let response: HttpResponse | null = null;
			try {
				response = await this.get(url, headers);
			} catch (error) {
				// Not a problem of connection: nothing to retry nor to replace with a copy
				if (error instanceof StoppedError) throw error;
			}
			if (response && response.status >= 200 && response.status < 300) return response.json;
			if (response?.status === 401) throw new TmdbError('invalid-key', 401);
			if (response?.status === 404) throw new TmdbError('not-found', 404);

			const canRetry = !response || response.status === 429 || response.status >= 500;
			if (!canRetry || attempt === MAX_ATTEMPTS) {
				throw response ? new TmdbError('unavailable', response.status) : new TmdbError('offline');
			}
			const header = Object.entries(response?.headers ?? {}).find(([name]) => name.toLowerCase() === 'retry-after')?.[1];
			const seconds = Number(header);
			await this.sleep(header && Number.isFinite(seconds) ? Math.min(seconds, 30) * 1000 : 500 * 2 ** (attempt - 1));
		}
	}
}
