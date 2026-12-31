import { toLocalDate } from '../domain/dates';
import { isObject } from '../domain/imports';
import { factsQuery, imdbQuery, mix, originQuery, readCatalog, readFacts, readOrigin, readRows, toDetails, toRaw, toSeason, tvdbQuery, type Fact, type Listed } from '../domain/keyless';
import type { MediaType } from '../domain/media';
import { WIKIDATA_URL } from './wikidata';

const CINEMETA = 'https://v3-cinemeta.strem.io';
const LISTED = 14;
// Titles that Wikidata does not know are asked one by one
const ASKED = 6;
const CACHE_SIZE = 30;

type Request = (url: string, headers: Record<string, string>) => Promise<unknown>;

// Answers in the place of TMDB when there is no key. Undefined: only TMDB can say.
export class KeylessSource {
	// The numbers of IMDb behind the ones of TMDB
	private readonly imdbIds = new Map<string, string>();
	private readonly metas = new Map<string, Record<string, unknown>>();

	constructor(private readonly request: Request, private readonly knownImdbId: (type: MediaType, id: number) => string) {}

	async answer(path: string, params: Record<string, string>): Promise<unknown> {
		const [, kind = '', first = '', part = '', number = ''] = path.split('/');
		const language = params['language'] ?? 'en-US';
		if (kind === 'search') return { results: await this.search(first, params['query'] ?? '', params['year'] ?? params['first_air_date_year'] ?? '', language) };
		if (kind === 'find') return this.find(decodeURIComponent(first), params['external_source'] === 'tvdb_id');
		if (kind !== 'movie' && kind !== 'tv') return undefined;
		const type: MediaType = kind === 'movie' ? 'Movie' : 'Series';
		const id = Number(first);
		if (!Number.isInteger(id)) return undefined;
		// No list of them here: the title it has is the only one
		if (part === 'alternative_titles') return { titles: [] };
		if (part && part !== 'season') return undefined;
		const imdbId = await this.imdbId(type, id);
		const meta = imdbId ? await this.meta(type, imdbId) : null;
		if (!meta) return null;
		if (part === 'season') return toSeason(meta, Number(number));
		const origin = await this.wikidata(originQuery(imdbId, language)).then(readOrigin).catch(() => null);
		return toDetails(type, id, meta, origin, language, toLocalDate(new Date()));
	}

	private async search(path: string, query: string, year: string, language: string): Promise<unknown[]> {
		const ask = async (type: MediaType) => readCatalog(await this.request(`${CINEMETA}/catalog/${type === 'Movie' ? 'movie' : 'series'}/top/search=${encodeURIComponent(query)}.json`, { Accept: 'application/json' }), type).slice(0, LISTED);
		const [films, shows] = await Promise.all([path === 'tv' ? [] : ask('Movie'), path === 'movie' ? [] : ask('Series')]);
		const listed = mix(films, shows).filter(title => !year || title.year === year);
		if (listed.length === 0) return [];
		const facts = await this.wikidata(factsQuery(listed.map(({ imdbId }) => imdbId), language)).then(readFacts).catch((): Fact[] => []);
		const byImdb = new Map(facts.map(fact => [`${fact.type}-${fact.imdbId}`, fact]));
		const missing = listed.filter(({ type, imdbId }) => !byImdb.has(`${type}-${imdbId}`)).slice(0, ASKED);
		await Promise.all(missing.map(async ({ type, imdbId }) => {
			const id = await this.numberOf(type, imdbId).catch(() => 0);
			if (id > 0) byImdb.set(`${type}-${imdbId}`, { type, id, imdbId, label: '', links: 0 });
		}));
		return listed.flatMap((title: Listed) => {
			const fact = byImdb.get(`${title.type}-${title.imdbId}`);
			if (!fact) return [];
			this.imdbIds.set(`${fact.type}-${fact.id}`, title.imdbId);
			return [toRaw(title, fact)];
		});
	}

	private async find(id: string, isTvdb: boolean): Promise<unknown> {
		const facts = await this.wikidata(isTvdb ? tvdbQuery(Number(id)) : factsQuery([id], 'en')).then(readFacts).catch((): Fact[] => []);
		let [fact] = facts;
		if (!fact && !isTvdb) {
			for (const type of ['Movie', 'Series'] as const) {
				const number = await this.numberOf(type, id);
				if (number <= 0) continue;
				fact = { type, id: number, imdbId: id, label: '', links: 0 };
				break;
			}
		}
		if (fact?.imdbId) this.imdbIds.set(`${fact.type}-${fact.id}`, fact.imdbId);
		const results = fact ? [{ id: fact.id }] : [];
		return fact?.type === 'Movie' ? { movie_results: results, tv_results: [] } : { movie_results: [], tv_results: results };
	}

	private async imdbId(type: MediaType, id: number): Promise<string> {
		const key = `${type}-${id}`;
		const known = this.imdbIds.get(key) || this.knownImdbId(type, id);
		if (known) return known;
		const found = readRows(await this.wikidata(imdbQuery(type, id))).map(({ imdb = '' }) => imdb).find(imdb => /^tt\d+$/.test(imdb)) ?? '';
		if (found) this.imdbIds.set(key, found);
		return found;
	}

	private async numberOf(type: MediaType, imdbId: string): Promise<number> {
		return Number((await this.meta(type, imdbId))?.['moviedb_id']) || 0;
	}

	private async meta(type: MediaType, imdbId: string): Promise<Record<string, unknown> | null> {
		const key = `${type}-${imdbId}`;
		const kept = this.metas.get(key);
		if (kept) return kept;
		const json = await this.request(`${CINEMETA}/meta/${type === 'Movie' ? 'movie' : 'series'}/${encodeURIComponent(imdbId)}.json`, { Accept: 'application/json' });
		const meta = isObject(json) && isObject(json['meta']) ? json['meta'] : null;
		// Another title would be worse than none
		if (!meta || meta['id'] !== imdbId || !meta['name']) return null;
		this.metas.set(key, meta);
		const oldest = this.metas.keys().next().value;
		if (this.metas.size > CACHE_SIZE && oldest !== undefined) this.metas.delete(oldest);
		return meta;
	}

	private wikidata(query: string): Promise<unknown> {
		return this.request(`${WIKIDATA_URL}?${new URLSearchParams({ format: 'json', query })}`, { Accept: 'application/json' });
	}
}
