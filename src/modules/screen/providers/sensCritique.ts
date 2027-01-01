import { newTitle, plainLines, toRating, type ImportedTitle } from '../domain/importedTitle';
import type { MediaType } from '../domain/media';
import type { HttpResponse } from './tmdb';

// What the site itself asks. It is not documented and can change without notice.
const URL = 'https://apollo.senscritique.com/';
const PAGE = 500;
const MAX_TITLES = 100_000;
const QUERY = `query($username: String!, $universe: String, $limit: Int, $offset: Int) {
	user(username: $username) {
		collection(universe: $universe, limit: $limit, offset: $offset) {
			total
			products {
				id title originalTitle yearOfProduction
				otherUserInfos(username: $username) { rating dateDone isDone isWished isCurrent review { bodyText } }
			}
		}
	}
}`;
const UNIVERSES: [string, MediaType][] = [['movie', 'Movie'], ['tvShow', 'Series']];

export type SensCritiqueErrorCode = 'unknown-user' | 'empty' | 'offline' | 'unavailable';

export class SensCritiqueError extends Error {
	constructor(readonly code: SensCritiqueErrorCode) {
		super(`SensCritique: ${code}`);
	}
}

export type HttpPost = (url: string, body: string, headers: Record<string, string>) => Promise<HttpResponse>;

export interface ReadingOptions {
	onProgress?: (done: number, total: number) => void;
	isCancelled?: () => boolean;
}

interface Product {
	id?: unknown;
	title?: unknown;
	originalTitle?: unknown;
	yearOfProduction?: unknown;
	otherUserInfos?: { rating?: unknown; dateDone?: unknown; isDone?: unknown; isWished?: unknown; isCurrent?: unknown; review?: { bodyText?: unknown } | null } | null;
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

// A name or the address of a profile
export function readUsername(value: string): string {
	const [, inLink] = /senscritique\.com\/([^/?#\s]+)/i.exec(value) ?? [];
	const name = (inLink ?? value).trim().replace(/^@/, '');
	try {
		return decodeURIComponent(name);
	} catch {
		return name;
	}
}

// A day is written as its midnight in Paris: "2026-12-21T23:00:00.000Z" is the 22nd
const PARIS = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
export function parisDay(value: unknown): string | null {
	const date = new Date(text(value));
	if (Number.isNaN(date.getTime())) return null;
	const parts = new Map(PARIS.formatToParts(date).map(({ type, value }) => [type, value]));
	return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
}

export function readProduct(product: Product, type: MediaType): ImportedTitle | null {
	const infos = product.otherUserInfos;
	const original = text(product.originalTitle);
	const title = text(product.title) || original;
	if (!infos || !title) return null;
	const rating = toRating(infos.rating, 10);
	// A show can be rated before its end
	const isStarted = type === 'Series' && infos.isCurrent === true;
	const isWatched = !isStarted && (infos.isDone === true || rating !== null);
	if (!isStarted && !isWatched && infos.isWished !== true) return null;
	const date = isWatched ? parisDay(infos.dateDone) : null;
	const comment = plainLines(text(infos.review?.bodyText));
	const year = Number(product.yearOfProduction);
	return newTitle({
		type, title, original, language: 'fr-FR', year: Number.isInteger(year) && year > 1800 ? year : null, rating, isWatched,
		status: isStarted ? 'In Progress' : !isWatched ? 'Watchlist' : type === 'Series' ? 'Complete' : 'Watched',
		viewings: date ? [{ date, rating: null, comment }] : [],
		comment: date ? '' : comment,
	});
}

export class SensCritiqueClient {
	constructor(private readonly post: HttpPost) {}

	// The films and shows of a public collection. null: cancelled.
	async collection(username: string, { onProgress, isCancelled }: ReadingOptions = {}): Promise<ImportedTitle[] | null> {
		if (!username) throw new SensCritiqueError('unknown-user');
		const titles: ImportedTitle[] = [];
		let before = 0;
		for (const [universe, type] of UNIVERSES) {
			// The same title comes twice when the collection changes between two pages
			const known = new Set<unknown>();
			let total = 0;
			let offset = 0;
			do {
				const page = await this.page(username, universe, offset);
				if (isCancelled?.()) return null;
				total = page.total;
				for (const product of page.products) {
					if (!product || known.has(product.id)) continue;
					known.add(product.id);
					const title = readProduct(product, type);
					if (title) titles.push(title);
				}
				if (page.products.length === 0) break;
				// The site may give fewer titles than asked
				offset += page.products.length;
				onProgress?.(before + Math.min(offset, total), before + total);
			} while (offset < Math.min(total, MAX_TITLES));
			before += total;
		}
		if (titles.length === 0) throw new SensCritiqueError('empty');
		return titles;
	}

	private async page(username: string, universe: string, offset: number): Promise<{ total: number; products: (Product | null)[] }> {
		let response: HttpResponse;
		try {
			response = await this.post(URL, JSON.stringify({ query: QUERY, variables: { username, universe, limit: PAGE, offset } }), { Accept: 'application/json' });
		} catch {
			throw new SensCritiqueError('offline');
		}
		const { data } = (response.json ?? {}) as { data?: { user?: { collection?: { total?: unknown; products?: unknown } | null } | null } | null };
		if (response.status < 200 || response.status >= 300 || !data) throw new SensCritiqueError('unavailable');
		if (data.user === null) throw new SensCritiqueError('unknown-user');
		const { total, products } = data.user?.collection ?? {};
		if (typeof total !== 'number' || !Array.isArray(products)) throw new SensCritiqueError('unavailable');
		return { total, products: products as (Product | null)[] };
	}
}
