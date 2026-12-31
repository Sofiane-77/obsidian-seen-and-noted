import type { MediaType } from '../domain/media';
import { readQuotePage, readSeasonPages, type FoundQuote, type QuoteLanguage, type SeasonPage } from '../domain/wikiquote';
import type { HttpGet, HttpResponse } from './tmdb';
import { tmdbProperty, WIKIDATA_URL } from './wikidata';

const CACHE_SIZE = 50;

export type WikiquoteErrorCode = 'limit' | 'offline' | 'unavailable';

export class WikiquoteError extends Error {
	constructor(readonly code: WikiquoteErrorCode) {
		super(`Wikiquote: ${code}`);
	}
}

export interface QuotePage { language: QuoteLanguage; url: string; quotes: FoundQuote[]; seasons: SeasonPage[] }

// The title of the page in each language, readable here or not
export type QuotePages = Record<string, string>;

export const pageUrl = (language: string, page: string) => `https://${language}.wikiquote.org/wiki/${encodeURIComponent(page.replace(/ /g, '_'))}`;

export class WikiquoteClient {
	private readonly cache = new Map<string, unknown>();

	constructor(private readonly get: HttpGet) {}

	// Wikidata knows the page of a TMDB number: no confusion between two films with the same title
	async find(type: MediaType, tmdbId: number): Promise<QuotePages> {
		return this.remember(`${type}|${tmdbId}`, async () => {
			const query = `SELECT ?page WHERE{?item wdt:${tmdbProperty(type)} "${Math.trunc(tmdbId)}". ?page schema:about ?item; schema:isPartOf ?site. ?site wikibase:wikiGroup "wikiquote".} LIMIT 200`;
			const json = await this.request(`${WIKIDATA_URL}?${new URLSearchParams({ format: 'json', query })}`) as { results?: { bindings?: { page?: { value?: unknown } }[] } } | null;
			const pages: QuotePages = {};
			for (const { page } of json?.results?.bindings ?? []) {
				const [, language, name] = typeof page?.value === 'string' ? /^https:\/\/([a-z-]+)\.wikiquote\.org\/wiki\/(.+)$/.exec(page.value) ?? [] : [];
				if (language && name) pages[language] ??= decodeURIComponent(name).replace(/_/g, ' ');
			}
			return pages;
		});
	}

	async page(language: QuoteLanguage, page: string, isSeason = false): Promise<QuotePage> {
		return this.remember(`${language}|${page}`, async () => {
			const parameters = new URLSearchParams({ action: 'parse', page, prop: 'wikitext', redirects: '1', format: 'json', formatversion: '2' });
			const json = await this.request(`https://${language}.wikiquote.org/w/api.php?${parameters}`) as { parse?: { wikitext?: unknown }; error?: { code?: unknown } } | null;
			const wikitext = json?.parse?.wikitext;
			if (typeof wikitext !== 'string' && json?.error?.code !== 'missingtitle') throw new WikiquoteError('unavailable');
			const text = typeof wikitext === 'string' ? wikitext : '';
			return { language, url: pageUrl(language, page), quotes: readQuotePage(text, language, isSeason), seasons: isSeason ? [] : readSeasonPages(text) };
		});
	}

	private async remember<T>(key: string, load: () => Promise<T>): Promise<T> {
		if (this.cache.has(key)) return this.cache.get(key) as T;
		const value = await load();
		this.cache.set(key, value);
		const oldest = this.cache.keys().next().value;
		if (this.cache.size > CACHE_SIZE && oldest !== undefined) this.cache.delete(oldest);
		return value;
	}

	private async request(url: string): Promise<unknown> {
		let response: HttpResponse;
		try {
			response = await this.get(url, { Accept: 'application/json' });
		} catch {
			throw new WikiquoteError('offline');
		}
		if (response.status === 429) throw new WikiquoteError('limit');
		if (response.status < 200 || response.status >= 300) throw new WikiquoteError('unavailable');
		return response.json;
	}
}
