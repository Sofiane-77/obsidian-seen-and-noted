import type { MediaType } from '../domain/media';
import type { HttpGet, HttpResponse } from './tmdb';

export const WIKIDATA_URL = 'https://query.wikidata.org/sparql';
const CACHE_DURATION = 24 * 60 * 60 * 1000;
const CACHE_SIZE = 200;
// When Wikidata asks to slow down
const PAUSE = 10 * 60 * 1000;

export interface SourceBook { title: string; authors: string[] }
export interface Background {
	// The best known first. Wikidata can miss some: never show their number as a total.
	awards: string[];
	books: SourceBook[];
}

// The property of Wikidata that holds the number of TMDB
export const tmdbProperty = (type: MediaType) => type === 'Movie' ? 'P4947' : 'P4983';

interface Row { item?: { value?: unknown }; itemLabel?: { value?: unknown }; links?: { value?: unknown }; authorLabel?: { value?: unknown } }

const readText = (cell: { value?: unknown } | undefined) => typeof cell?.value === 'string' ? cell.value.trim() : '';
// Without a name, Wikidata answers with the number of the item
const readName = (cell: { value?: unknown } | undefined) => readText(cell).replace(/^Q\d+$/, '');

export function readBackground(json: unknown): Background {
	const rows = (json as { results?: { bindings?: Row[] } } | null)?.results?.bindings;
	const awards = new Map<string, number>();
	const books = new Map<string, SourceBook>();
	for (const row of Array.isArray(rows) ? rows : []) {
		const label = readName(row.itemLabel);
		if (!label) continue;
		// "oscar du meilleur acteur"
		const name = label.charAt(0).toUpperCase() + label.slice(1);
		if (row.links) {
			awards.set(name, Math.max(awards.get(name) ?? 0, Number(readText(row.links)) || 0));
			continue;
		}
		const key = readText(row.item) || name;
		const book = books.get(key) ?? { title: name, authors: [] };
		const author = readName(row.authorLabel);
		if (author && !book.authors.includes(author)) book.authors.push(author);
		books.set(key, book);
	}
	return {
		awards: Array.from(awards).sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).map(([name]) => name),
		books: Array.from(books.values()),
	};
}

// An award is known by the number of Wikipedias that have a page about it. Some "awards" are in fact
// magazines or companies, and some "books" are toys or characters: their kind is checked.
export function backgroundQuery(type: MediaType, tmdbId: number, language: string): string {
	const code = /^[a-z]{2,3}(?=$|-)/.exec(language.toLowerCase())?.[0] ?? 'en';
	return `SELECT DISTINCT ?item ?itemLabel ?links ?authorLabel WHERE{
?film wdt:${tmdbProperty(type)} "${Math.trunc(tmdbId)}".
{?film p:P166/ps:P166 ?item. ?item wikibase:sitelinks ?links; wdt:P31|wdt:P279 ?t. ?t wdt:P279* wd:Q618779. hint:Prior hint:gearing "forward".}
UNION{?film wdt:P144 ?item. ?item wdt:P50 ?author. ?item wdt:P31 ?k. ?k wdt:P279* ?kind. hint:Prior hint:gearing "forward". VALUES ?kind{wd:Q47461344 wd:Q1004 wd:Q838795 wd:Q8274}}
SERVICE wikibase:label{bd:serviceParam wikibase:language "${code},mul,en".}} LIMIT 300`;
}

export class WikidataClient {
	private readonly cache = new Map<string, { expires: number; background: Background }>();
	private pausedUntil = 0;

	constructor(private readonly get: HttpGet, private readonly language: () => string) {}

	// Null: no answer. It is a bonus, so nobody is told why.
	async background(type: MediaType, tmdbId: number): Promise<Background | null> {
		const query = backgroundQuery(type, tmdbId, this.language());
		const cached = this.cache.get(query);
		if (cached && cached.expires > Date.now()) return cached.background;
		if (Date.now() < this.pausedUntil) return null;
		let response: HttpResponse;
		try {
			response = await this.get(`${WIKIDATA_URL}?${new URLSearchParams({ format: 'json', query })}`, { Accept: 'application/json' });
		} catch {
			return null;
		}
		if (response.status === 429 || response.status === 403) this.pausedUntil = Date.now() + PAUSE;
		if (response.status < 200 || response.status >= 300 || !response.json) return null;
		const background = readBackground(response.json);
		this.cache.delete(query);
		this.cache.set(query, { expires: Date.now() + CACHE_DURATION, background });
		const oldest = this.cache.keys().next().value;
		if (this.cache.size > CACHE_SIZE && oldest !== undefined) this.cache.delete(oldest);
		return background;
	}
}
