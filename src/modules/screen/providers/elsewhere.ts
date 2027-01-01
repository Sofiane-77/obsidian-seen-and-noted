import { toLocalDate } from '../domain/dates';
import { ANILIST_ONE, ANILIST_SEARCH, anilistDetails, closestName, isAnimeSource, kitsuDetails, mazeDetails, merged, namesOf, nearest, pageOf, readAnilistSearch, readKitsuEpisodes, readKitsuSearch, readMazeSearch, readPage, readTvdbSearch, showFrom, tvdbDetails, withoutSeason, type ElsewhereSource, type Found } from '../domain/elsewhere';
import { namesakes } from '../domain/imports';
import { isObject } from '../domain/json';
import { posterOf, readCatalog, toDetails, videosOf } from '../domain/keyless';
import { type MediaType } from '../domain/media';
import { toText } from '../domain/frontmatter';
import type { TmdbDetails } from '../domain/properties';
import type { SearchResult } from '../domain/searchResult';
import { splitYear, TmdbError, type HttpGet, type HttpResponse, type TmdbClient } from './tmdb';
import type { TvdbClient } from './tvdb';
import type { AnimeListClient } from './animeList';
import type { AnimeIds } from '../domain/anime';
import type { Episode } from '../domain/episodes';
import type { HttpSend } from './jellyfin';

const CINEMETA = 'https://v3-cinemeta.strem.io';
const MAZE = 'https://api.tvmaze.com';
const KITSU = 'https://kitsu.app/api/edge';
const KITSU_TYPE = 'application/vnd.api+json';
const ANILIST = 'https://graphql.anilist.co';
// Kitsu gives 20 episodes at a time. The ones after have their number only.
const PAGE = 20, PAGES = 10;
// The user is waiting: a slow site leaves its place to the next one
const LIMIT = 8000;
const LISTED = 14;
// Each one is asked to TMDB
const ASKED = 8;
const LINKED = 5;
const UNLINKED = 3;
const KEPT = 40;
const FRESH = 60 * 60 * 1000;

// found: null when TMDB itself has it under the name of the show, without its season. result: null when TMDB does not have it.
export interface ElsewhereResult { found: Found | null; result: SearchResult | null }
export interface ElsewhereAnswer { results: ElsewhereResult[]; hasFailed: boolean }
interface Wanted { type: MediaType; title: string; others?: string[]; page?: string; year: string; imdbId: string; tvdbId: number | null }

async function withLimit<T>(answer: Promise<T>): Promise<T> {
	let timer = 0;
	const limit = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('No answer')), LIMIT); });
	try {
		return await Promise.race([answer, limit]);
	} finally {
		window.clearTimeout(timer);
	}
}

// What TMDB does not find is looked for on other sites, one after the other. TMDB always has the last word:
// a title it knows under another name becomes a usual note.
export class ElsewhereClient {
	private readonly kept = new Map<string, { at: number; answer: Promise<unknown> }>();

	constructor(private readonly get: HttpGet, private readonly send: HttpSend, private readonly animeList: Pick<AnimeListClient, 'load'>, private readonly tmdb: TmdbClient, private readonly tvdb: TvdbClient, private readonly options: () => { sources: ElsewhereSource[]; hasTmdbKey: boolean; language: string }) {}

	// Without a TMDB key, the search is already the one of Cinemeta
	sources(): ElsewhereSource[] {
		const { sources, hasTmdbKey } = this.options();
		return sources.filter(source => source === 'cinemeta' ? hasTmdbKey : source !== 'tvdb' || this.tvdb.hasKey());
	}

	// isWanted: not on the screen yet, and of the right type
	async search(query: string, isWanted: (result: SearchResult) => boolean = () => true, imdbId = ''): Promise<ElsewhereAnswer> {
		const name = withoutSeason(query);
		if (name !== query) {
			const results = (await this.tmdb.search(name)).filter(isWanted).slice(0, LINKED);
			if (results.length > 0) return { results: results.map(result => ({ found: null, result })), hasFailed: false };
		}
		const dated = splitYear(name);
		const typed = { title: dated?.title ?? name, year: dated?.year ?? '' };
		const unlinked: Found[] = [], far: Found[] = [];
		let failures = 0;
		const sources = this.sources();
		for (const source of sources) {
			let all: Found[];
			try {
				all = await (imdbId ? this.byImdb(source, imdbId) : this.list(source, typed.title));
			} catch {
				failures++;
				continue;
			}
			const near = imdbId ? all : nearest(all, typed);
			// These two also search the other names of a title: "Shingeki no Kyojin" gives Attack on Titan
			if (near.length === 0 && (source === 'tvmaze' || source === 'tvdb')) far.push(...all.slice(0, UNLINKED));
			const { linked, others } = await this.link(near, isWanted, typed.title);
			if (linked.length > 0) return { results: linked, hasFailed: false };
			unlinked.push(...others);
		}
		if (unlinked.length === 0 && far.length > 0) {
			const { linked, others } = await this.link(far, isWanted);
			if (linked.length > 0) return { results: linked, hasFailed: false };
			unlinked.push(...others);
		}
		const own = await Promise.all(merged(unlinked).slice(0, UNLINKED).map(found => this.describe(found)));
		return { results: own.map(found => ({ found, result: null })), hasFailed: failures > 0 && failures === sources.length };
	}

	// An error of TMDB is not "TMDB does not have it": it goes up, no note is made from it
	private async link(all: readonly Found[], isWanted: (result: SearchResult) => boolean, typed = ''): Promise<{ linked: ElsewhereResult[]; others: Found[] }> {
		const answers = await Promise.all(all.slice(0, ASKED).map(async found => ({ found, result: await this.onTmdb(found, found.poster) })));
		const linked = new Map<string, ElsewhereResult>();
		for (const { found, result } of answers) if (result && isWanted(result) && !linked.has(`${result.type}-${result.id}`)) linked.set(`${result.type}-${result.id}`, { found, result });
		// Several have the same name: the one people know comes first
		const weight = ({ found, result }: ElsewhereResult) => (found ? closestName(typed, found) : 0) + 0.04 * Math.log10(1 + (result?.votes ?? 0));
		const sorted = Array.from(linked.values());
		if (typed) sorted.sort((a, b) => weight(b) - weight(a));
		return { linked: sorted.slice(0, LINKED), others: answers.filter(({ result }) => result === null).map(({ found }) => found) };
	}

	// By its numbers, then by its exact name: TMDB does not always know the numbers of the others
	// isWhole: a season alone is not the show, its episodes would not have the same numbers
	async onTmdb(wanted: Wanted, poster: string | null = null, isWhole = false): Promise<SearchResult | null> {
		const { type, title, year, imdbId, tvdbId } = wanted;
		const byNumber = async (id: string, source: 'imdb_id' | 'tvdb_id') => {
			try {
				return await this.tmdb.findTitle(id, source);
			} catch (error) {
				if (error instanceof TmdbError && error.code === 'not-found') return null;
				throw error;
			}
		};
		const known = (imdbId ? await byNumber(imdbId, 'imdb_id') : null) ?? (tvdbId !== null && type === 'Series' ? await byNumber(String(tvdbId), 'tvdb_id') : null);
		// Without a key, only its number comes back
		if (known) return known.title ? known : { ...known, title, year, posterPath: poster };
		const page = readPage(wanted.page ?? '');
		if (page && isAnimeSource(page.source)) return this.animeOnTmdb(wanted, page.source, Number(page.id), isWhole);
		const same = namesakes(await this.tmdb.candidates(title, null, type), title).filter(candidate => year ? Math.abs(Number(candidate.year) - Number(year)) <= 1 : true);
		const [only] = same;
		return only && (year || same.length === 1) ? { id: only.id, type, title: only.title, year: only.year, posterPath: only.posterPath ?? null, overview: '', genreIds: [], average: null, votes: only.votes } : null;
	}

	// A list kept by volunteers knows which show each season belongs to. Else by its names, with and without the season.
	private async animeOnTmdb(wanted: Wanted, source: 'kitsu' | 'anilist', id: number, isWhole: boolean): Promise<SearchResult | null> {
		const { type, title, year } = wanted;
		const ids = await withLimit(this.animeList.load(source === 'kitsu' ? 'kitsu_id' : 'anilist_id')).then(list => list.get(id) ?? null).catch((): AnimeIds | null => null);
		if (isWhole && (withoutSeason(title) !== title || (ids?.season ?? 1) > 1 || (ids?.offset ?? 0) > 0)) return null;
		if (ids) {
			const tmdb = ids.movie !== null && (type === 'Movie' || ids.tv === null) ? { type: 'Movie' as const, id: ids.movie } : ids.tv !== null ? { type: 'Series' as const, id: ids.tv } : null;
			const result = await this.tmdb.fromLink({ tmdb, imdbId: ids.imdb, query: '' });
			if (result) return result;
		}
		const names = Array.from(new Set(namesOf(wanted).slice(0, 3).flatMap(name => [name, withoutSeason(name)]))).slice(0, 4);
		for (const name of names) {
			// A season comes after the show
			const isLate = withoutSeason(title) !== title;
			const [only] = namesakes(await this.tmdb.candidates(name, null, type), name).filter(candidate => candidate.isAnimated && (!year || (isLate && Number(candidate.year) <= Number(year)) || Math.abs(Number(candidate.year) - Number(year)) <= 1));
			if (only) return { id: only.id, type, title: only.title, year: only.year, posterPath: only.posterPath ?? null, overview: '', genreIds: [], average: null, votes: only.votes };
		}
		return null;
	}

	private kitsu(path: string): Promise<unknown> {
		return this.read(`${KITSU}/${path}`, KITSU_TYPE);
	}

	private anilist(query: string, variables: Record<string, unknown>): Promise<unknown> {
		const body = JSON.stringify({ query, variables });
		return this.keep(body, () => this.send({ url: ANILIST, method: 'POST', headers: { Accept: 'application/json' }, contentType: 'application/json', body }));
	}

	private async kitsuEpisodes(id: string): Promise<Episode[]> {
		const page = (i: number) => this.kitsu(`anime/${id}/episodes?page[limit]=${PAGE}&page[offset]=${i * PAGE}&sort=number`);
		const first = await page(0);
		const count = isObject(first) && isObject(first['meta']) ? Number(first['meta']['count']) || 0 : 0;
		const rest = await Promise.all(Array.from({ length: Math.max(0, Math.min(PAGES, Math.ceil(count / PAGE)) - 1) }, (_, i) => page(i + 1).catch(() => null)));
		return [first, ...rest].flatMap(readKitsuEpisodes);
	}

	private async list(source: ElsewhereSource, title: string): Promise<Found[]> {
		const text = encodeURIComponent(title);
		if (source === 'tvmaze') return readMazeSearch(await this.read(`${MAZE}/search/shows?q=${text}`));
		if (source === 'kitsu') return readKitsuSearch(await this.kitsu(`anime?filter[text]=${text}&page[limit]=8`));
		if (source === 'anilist') return readAnilistSearch(await this.anilist(ANILIST_SEARCH, { text: title }));
		if (source === 'tvdb') return readTvdbSearch(await withLimit(this.tvdb.search(title)));
		const lists = await Promise.all((['Movie', 'Series'] as const).map(async type =>
			readCatalog(await this.read(`${CINEMETA}/catalog/${type === 'Movie' ? 'movie' : 'series'}/top/search=${text}.json`), type).slice(0, LISTED)));
		return lists.flat().map(({ type, title: name, year, imdbId }) => ({ source, type, title: name, year, imdbId, tvdbId: null, page: pageOf(source, type, imdbId), poster: posterOf(imdbId), overview: '' }));
	}

	// The link of a title that TMDB does not know
	private async byImdb(source: ElsewhereSource, imdbId: string): Promise<Found[]> {
		if (source === 'tvmaze') return readMazeSearch([{ show: await this.read(`${MAZE}/lookup/shows?imdb=${imdbId}`) }]);
		if (source !== 'cinemeta') return [];
		const metas = await Promise.all((['Movie', 'Series'] as const).map(async type => ({ type, meta: await this.meta(type, imdbId) })));
		return metas.flatMap(({ type, meta }) => meta ? readCatalog({ metas: [meta] }, type) : []).slice(0, 1)
			.map(({ type, title, year }) => ({ source, type, title, year, imdbId, tvdbId: null, page: pageOf(source, type, imdbId), poster: posterOf(imdbId), overview: '' }));
	}

	// The list of Cinemeta only has names, sometimes with a picture that does not exist
	private async describe(found: Found): Promise<Found> {
		if (found.source !== 'cinemeta') return found;
		try {
			const meta = await this.meta(found.type, found.imdbId);
			return { ...found, overview: toText(meta?.['description']), poster: meta?.['poster'] ? found.poster : null };
		} catch {
			return found;
		}
	}

	private async meta(type: MediaType, imdbId: string): Promise<Record<string, unknown> | null> {
		const json = await this.read(`${CINEMETA}/meta/${type === 'Movie' ? 'movie' : 'series'}/${imdbId}.json`);
		const meta = isObject(json) && isObject(json['meta']) ? json['meta'] : null;
		return meta && meta['id'] === imdbId && meta['name'] ? meta : null;
	}

	// Everything about a title, from the page kept in its note. Null: turned off or no longer there.
	async details(type: MediaType, page: string): Promise<TmdbDetails | null> {
		const known = readPage(page);
		if (!known || !this.options().sources.includes(known.source)) return null;
		const { source, id } = known;
		const { language } = this.options();
		const today = toLocalDate(new Date());
		if (source === 'tvmaze') return mazeDetails(await this.read(`${MAZE}/shows/${id}?embed[]=episodes&embed[]=cast`), language, today);
		if (source === 'anilist') return anilistDetails(await this.anilist(ANILIST_ONE, { id: Number(id) }), language, today);
		if (source === 'kitsu') {
			const [json, episodes] = await Promise.all([this.kitsu(`anime/${id}?include=categories`), type === 'Series' ? this.kitsuEpisodes(id).catch(() => []) : []]);
			return kitsuDetails(json, episodes, language, today);
		}
		if (source === 'tvdb') {
			if (!this.tvdb.hasKey()) return null;
			const [json, episodes] = await withLimit(Promise.all([this.tvdb.title(type, Number(id)), type === 'Series' ? this.tvdb.episodes(Number(id), 'official') : []]));
			return tvdbDetails(json, type, episodes, language, today);
		}
		const meta = await this.meta(type, id);
		if (!meta) return null;
		const details = { ...toDetails(type, 0, meta, null, language, today), found_on: source, ...(meta['poster'] ? {} : { poster_path: null }) };
		if (type === 'Movie') return details;
		const episodes = videosOf(meta).map(({ season, number, name, date, overview }) => ({ season, number, name, airDate: date || null, runtime: null, overview }));
		return { ...details, ...showFrom(episodes, details.in_production === false, today) };
	}

	private read(url: string, accept = 'application/json'): Promise<unknown> {
		return this.keep(url, () => this.get(url, { Accept: accept }));
	}

	private keep(url: string, ask: () => Promise<HttpResponse>): Promise<unknown> {
		const kept = this.kept.get(url);
		if (kept && kept.at > Date.now() - FRESH) return kept.answer;
		const answer = withLimit(ask()).then(({ status, json }) => {
			if (status === 404) return null;
			if (status !== 200) throw new Error(`Answer ${status}`);
			return json;
		});
		this.kept.set(url, { at: Date.now(), answer });
		const oldest = this.kept.keys().next().value;
		if (this.kept.size > KEPT && oldest !== undefined) this.kept.delete(oldest);
		answer.catch(() => this.kept.delete(url));
		return answer;
	}
}
