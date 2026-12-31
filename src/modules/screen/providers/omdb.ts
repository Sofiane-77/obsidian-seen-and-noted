import type { HttpGet, HttpResponse } from './tmdb';

const BASE_URL = 'https://www.omdbapi.com/';
const CACHE_DURATION = 24 * 60 * 60 * 1000;
const CACHE_SIZE = 200;
// Heat, to try a key
const KNOWN_TITLE = 'tt0113277';

export type OmdbErrorCode = 'missing-key' | 'invalid-key' | 'limit' | 'offline' | 'unavailable';

export class OmdbError extends Error {
	constructor(readonly code: OmdbErrorCode) {
		super(`OMDb: ${code}`);
	}
}

export interface OtherRatings {
	// Out of 10
	imdb: number | null;
	// How many people rated it there
	imdbVotes?: number | null;
	// Percentage of good reviews
	rottenTomatoes: number | null;
	// Out of 100
	metacritic: number | null;
}

export const isImdbId = (id: unknown): id is string => typeof id === 'string' && /^tt\d+$/.test(id);

// "8.3/10", "83%", "76/100". "N/A" when there is none.
export function readRating(value: unknown, max: number): number | null {
	const match = typeof value === 'string' ? /^(\d+(?:\.\d+)?)(?:%|\/\d+)?$/.exec(value.trim()) : null;
	const rating = match ? Number(match[1]) : NaN;
	return rating >= 0 && rating <= max ? rating : null;
}

// "663,123". "N/A" when there is none.
function readVotes(value: unknown): number | null {
	return typeof value === 'string' && /^\d[\d,]*$/.test(value.trim()) ? Number(value.replace(/,/g, '')) : null;
}

export function readRatings(json: unknown): OtherRatings {
	const data = (json ?? {}) as { imdbRating?: unknown; imdbVotes?: unknown; Metascore?: unknown; Ratings?: unknown };
	const others = (Array.isArray(data.Ratings) ? data.Ratings : []) as ({ Source?: unknown; Value?: unknown } | null)[];
	const votes = readVotes(data.imdbVotes);
	return {
		imdb: readRating(data.imdbRating, 10),
		...(votes === null ? {} : { imdbVotes: votes }),
		rottenTomatoes: readRating(others.find(other => other?.Source === 'Rotten Tomatoes')?.Value, 100),
		metacritic: readRating(data.Metascore, 100),
	};
}

export class OmdbClient {
	private readonly cache = new Map<string, { expires: number; ratings: OtherRatings }>();

	constructor(private readonly get: HttpGet, private readonly key: () => string) {}

	async ratings(imdbId: string): Promise<OtherRatings> {
		const cached = this.cache.get(imdbId);
		if (cached && cached.expires > Date.now()) return cached.ratings;
		const ratings = readRatings(await this.request(imdbId));
		this.cache.delete(imdbId);
		this.cache.set(imdbId, { expires: Date.now() + CACHE_DURATION, ratings });
		const oldest = this.cache.keys().next().value;
		if (this.cache.size > CACHE_SIZE && oldest !== undefined) this.cache.delete(oldest);
		return ratings;
	}

	async checkKey(): Promise<void> {
		await this.request(KNOWN_TITLE);
	}

	// Errors never carry the URL, it contains the key
	private async request(imdbId: string): Promise<unknown> {
		const apiKey = this.key().trim();
		if (!apiKey) throw new OmdbError('missing-key');
		let response: HttpResponse;
		try {
			response = await this.get(`${BASE_URL}?${new URLSearchParams({ i: imdbId, apikey: apiKey })}`, { Accept: 'application/json' });
		} catch {
			throw new OmdbError('offline');
		}
		// The same status for a wrong key and for too many requests in a day
		if (response.status === 401) {
			const { Error: message } = (response.json ?? {}) as { Error?: unknown };
			throw new OmdbError(typeof message === 'string' && /limit/i.test(message) ? 'limit' : 'invalid-key');
		}
		if (response.status < 200 || response.status >= 300) throw new OmdbError('unavailable');
		return response.json;
	}
}
