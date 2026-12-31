import { isObject } from '../domain/imports';
import type { MediaType } from '../domain/media';
import { readRating } from './omdb';
import type { HttpGet } from './tmdb';

const BASE_URL = 'https://v3-cinemeta.strem.io/meta';
const CACHE_DURATION = 24 * 60 * 60 * 1000;

// The IMDb rating for those who have no OMDb key, from the public catalogue of Stremio
export class CinemetaClient {
	private readonly cache = new Map<string, { expires: number; rating: number | null }>();

	constructor(private readonly get: HttpGet) {}

	// Null: no rating, or no answer. It is a detail of the sheet, not worth an error.
	async imdbRating(type: MediaType, imdbId: string): Promise<number | null> {
		const cached = this.cache.get(imdbId);
		if (cached && cached.expires > Date.now()) return cached.rating;
		try {
			const { status, json } = await this.get(`${BASE_URL}/${type === 'Movie' ? 'movie' : 'series'}/${imdbId}.json`, { Accept: 'application/json' });
			if (status !== 404 && (status < 200 || status >= 300)) return null;
			const meta = isObject(json) && isObject(json['meta']) ? json['meta'] : {};
			// Another title would be worse than none
			const rating = meta['id'] === imdbId ? readRating(meta['imdbRating'], 10) : null;
			this.cache.set(imdbId, { expires: Date.now() + CACHE_DURATION, rating });
			return rating;
		} catch {
			return null;
		}
	}
}
