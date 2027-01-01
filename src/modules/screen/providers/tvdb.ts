import { readTvdbEpisodes, readTvdbOrders, type TvdbEpisode, type TvdbOrder } from '../domain/tvdb';
import { isObject } from '../domain/imports';
import { type MediaType } from '../domain/media';
import { toText } from '../domain/frontmatter';
import type { HttpSend } from './jellyfin';
import type { HttpResponse } from './tmdb';

const API = 'https://api4.thetvdb.com/v4';
export const TVDB_PAGE = 'https://thetvdb.com';
// Its token lasts a month
const TOKEN_DURATION = 25 * 86_400_000;
const CACHE_DURATION = 12 * 60 * 60 * 1000;
const PAGES = 20;

export type TvdbErrorCode = 'missing-key' | 'invalid-key' | 'limit' | 'offline' | 'unavailable' | 'not-found' | 'no-match';
export class TvdbError extends Error {
	constructor(readonly code: TvdbErrorCode) {
		super(`TheTVDB: ${code}`);
	}
}

// Only with the key of the user: the order of the episodes, and the titles that TMDB does not have.
export class TvdbClient {
	private readonly cache = new Map<string, { expires: number; answer: Promise<unknown> }>();
	private token: { for: string; expires: number; value: Promise<string> } | null = null;

	constructor(private readonly http: HttpSend, private readonly keys: () => { key: string; pin: string }) {}

	hasKey(): boolean {
		return this.keys().key.trim() !== '';
	}

	async checkKey(): Promise<void> {
		this.token = null;
		await this.access();
	}

	orders(id: number): Promise<TvdbOrder[]> {
		return this.keeping(`orders-${id}`, async () => readTvdbOrders((await this.read(`/series/${id}/extended?short=true`)).json));
	}

	episodes(id: number, order: TvdbOrder): Promise<TvdbEpisode[]> {
		return this.keeping(`${order}-${id}`, async () => {
			const all: TvdbEpisode[] = [];
			for (let page = 0; page < PAGES; page++) {
				const { episodes, hasMore } = readTvdbEpisodes((await this.read(`/series/${id}/episodes/${order}?page=${page}`)).json);
				all.push(...episodes);
				if (!hasMore || episodes.length === 0) break;
			}
			return all;
		});
	}

	// For a title that TMDB does not have
	search(title: string): Promise<unknown> {
		return this.keeping(`search-${title}`, async () => (await this.read(`/search?${new URLSearchParams({ query: title, limit: '20' })}`)).json);
	}

	title(type: MediaType, id: number): Promise<unknown> {
		return this.keeping(`${type}-${id}`, async () => (await this.read(`/${type === 'Movie' ? 'movies' : 'series'}/${id}/extended?short=true&meta=translations`)).json);
	}

	private keeping<T>(name: string, ask: () => Promise<T>): Promise<T> {
		const kept = this.cache.get(name);
		if (kept && kept.expires > Date.now()) return kept.answer as Promise<T>;
		const answer = ask();
		this.cache.set(name, { expires: Date.now() + CACHE_DURATION, answer });
		answer.catch(() => this.cache.delete(name));
		return answer;
	}

	// Errors never carry the request, it has the key
	private async send(request: Parameters<HttpSend>[0]): Promise<HttpResponse> {
		try {
			return await this.http(request);
		} catch {
			throw new TvdbError('offline');
		}
	}

	private access(): Promise<string> {
		const { key, pin } = this.keys();
		const name = `${key.trim()} ${pin.trim()}`;
		if (!key.trim()) return Promise.reject(new TvdbError('missing-key'));
		if (this.token?.for === name && this.token.expires > Date.now()) return this.token.value;
		const value = (async () => {
			const answer = await this.send({ url: `${API}/login`, method: 'POST', headers: { Accept: 'application/json' }, contentType: 'application/json', body: JSON.stringify({ apikey: key.trim(), ...(pin.trim() ? { pin: pin.trim() } : {}) }) });
			if ([400, 401, 403].includes(answer.status)) throw new TvdbError('invalid-key');
			const data = isObject(answer.json) && isObject(answer.json['data']) ? answer.json['data'] : {};
			const token = toText(data['token']);
			if (answer.status === 429) throw new TvdbError('limit');
			if (answer.status !== 200 || !token) throw new TvdbError('unavailable');
			return token;
		})();
		const token = this.token = { for: name, expires: Date.now() + TOKEN_DURATION, value };
		value.catch(() => { if (this.token === token) this.token = null; });
		return value;
	}

	private async read(path: string): Promise<HttpResponse> {
		for (let attempt = 0; ; attempt++) {
			const answer = await this.send({ url: `${API}${path}`, method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${await this.access()}` } });
			if (answer.status === 200) return answer;
			// The token is over: another one, once
			if (answer.status === 401 && attempt === 0) this.token = null;
			else throw new TvdbError(answer.status === 401 ? 'invalid-key' : answer.status === 404 ? 'not-found' : answer.status === 429 ? 'limit' : 'unavailable');
		}
	}
}
