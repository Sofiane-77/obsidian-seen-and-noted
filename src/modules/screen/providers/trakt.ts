import { AccountClient, chunks, type AccountReading, type AccountReadingOptions, type SendingOptions, type Sent, type Session } from './account';
import { readImport } from '../domain/imports';
import { isObject, toObjects, type Json } from '../domain/json';
import { type TextFile } from '../domain/importedTitle';
import { type MediaType } from '../domain/media';
import { toNumber, toText } from '../domain/frontmatter';
import { instantOf, type Outgoing } from '../domain/remote';
import { isOk, isPageOf, PlayerError, type Pairing } from './pairing';
import type { HttpResponse } from './tmdb';

const AUTH = 'https://auth.trakt.tv';
const API = 'https://api.trakt.tv';
const PAGE = 1000;
const BATCH = 100;
// What the account has, and the name of the file its export gives it
const PARTS = [['history/movies', 'history-movies'], ['history/episodes', 'history-episodes'], ['ratings/movies', 'ratings-movies'], ['ratings/shows', 'ratings-shows'], ['ratings/seasons', 'ratings-seasons'], ['ratings/episodes', 'ratings-episodes'], ['watchlist/movies/rank/asc', 'watchlist-movies'], ['watchlist/shows/rank/asc', 'watchlist-shows']] as const;

export interface TraktComment {
	user: string;
	text: string;
	isSpoiler: boolean;
	isReview: boolean;
	likes: number;
	// Out of 10
	rating: number | null;
	date: string;
	link: string;
}

export function readComments(json: unknown): TraktComment[] {
	return toObjects(json).flatMap(item => {
		const text = toText(item['comment']);
		const user = isObject(item['user']) ? item['user'] : {};
		const id = toNumber(item['id']);
		if (!text || id === null) return [];
		return [{
			user: toText(user['name']) || toText(user['username']), text: text.replace(/\[\/?spoiler\]/gi, ''),
			// A part of the text is enough
			isSpoiler: item['spoiler'] === true || /\[spoiler\]/i.test(text), isReview: item['review'] === true, likes: toNumber(item['likes']) ?? 0,
			rating: toNumber(isObject(item['user_stats']) ? item['user_stats']['rating'] : item['user_rating']) || null, date: toText(item['created_at']).slice(0, 10), link: `https://trakt.tv/comments/${id}`,
		}];
	});
}

const idsOf = ({ title }: Outgoing) => ({ ids: { tmdb: title.tmdbId, ...(title.imdbId ? { imdb: title.imdbId } : {}) } });

export function historyBody(items: readonly Outgoing[]): Json {
	const movies = items.flatMap(item => [...item.days.map(day => ({ ...idsOf(item), watched_at: instantOf(day) })), ...(item.isUndated ? [{ ...idsOf(item), watched_at: 'unknown' }] : [])]);
	const shows = items.filter(({ episodes }) => episodes.length > 0).map(item => ({
		...idsOf(item), seasons: Array.from(new Set(item.episodes.map(({ season }) => season)), season => ({
			number: season, episodes: item.episodes.filter(episode => episode.season === season).map(({ number, date }) => ({ number, watched_at: date ? instantOf(date) : 'unknown' })),
		})),
	}));
	return { movies, shows };
}

const byType = (items: readonly Outgoing[], write: (item: Outgoing) => Json): Json => ({ movies: items.filter(({ title }) => title.type === 'Movie').map(write), shows: items.filter(({ title }) => title.type === 'Series').map(write) });

// The titles an answer says it does not know
export function unknownIn(json: unknown, items: readonly Outgoing[]): Set<Outgoing> {
	const answer = isObject(json) && isObject(json['not_found']) ? json['not_found'] : {};
	const missing = (name: string) => new Set(toObjects(answer[name]).map(item => isObject(item['ids']) ? toNumber(item['ids']['tmdb']) : null));
	const movies = missing('movies'), shows = missing('shows');
	return new Set(items.filter(({ title }) => (title.type === 'Movie' ? movies : shows).has(title.tmdbId)));
}

export class TraktClient extends AccountClient {
	readonly name = 'Trakt';
	readonly rules = { countsAgain: true, statuses: { Movie: ['Watchlist'], Series: ['Watchlist'] } };
	private readonly places = new Map<string, string>();

	protected headers(): Record<string, string> {
		return { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': this.store.clientId() };
	}

	private auth(path: string, body: Json): Promise<HttpResponse> {
		return this.raw({ url: `${AUTH}${path}`, method: 'POST', headers: { Accept: 'application/json' }, body: JSON.stringify({ client_id: this.store.clientId(), ...body }) });
	}

	async pair(): Promise<Pairing<Session>> {
		const answer = await this.auth('/oauth/device/code', {});
		// A number that Trakt does not know
		if ([401, 403, 404].includes(answer.status)) throw new PlayerError('refused', this.name);
		const info = isObject(answer.json) ? answer.json : {};
		const code = toText(info['user_code']), link = toText(info['verification_url']), device = toText(info['device_code']);
		if (!isOk(answer) || !code || !device || !isPageOf(link, 'trakt.tv')) throw new PlayerError('unavailable', this.name);
		const pairing: Pairing<Session> = {
			code, link, interval: Math.max(1, toNumber(info['interval']) ?? 5) * 1000,
			check: async () => {
				const state = await this.auth('/oauth/device/token', { code: device });
				if (state.status === 400) return null;
				if (state.status === 429) {
					pairing.interval += 1000;
					return null;
				}
				if (state.status === 418) throw new PlayerError('refused', this.name);
				if ([404, 409, 410].includes(state.status)) throw new PlayerError('code-expired', this.name);
				return this.toSession(state);
			},
		};
		return pairing;
	}

	protected renew({ refresh }: Session): Promise<HttpResponse> {
		return this.auth('/oauth/token', { refresh_token: refresh, grant_type: 'refresh_token' });
	}

	async disconnect(): Promise<void> {
		if (this.isConnected()) await this.auth('/oauth/revoke', { token: this.session().access }).catch(() => null);
	}

	async activity(): Promise<string> {
		const { json } = await this.call(`${API}/sync/last_activities`);
		return isObject(json) ? toText(json['all']) : '';
	}

	async library({ since = '', onProgress, isCancelled }: AccountReadingOptions = {}): Promise<AccountReading | null> {
		const newest = await this.activity();
		if (since && newest === since) return { titles: [], newest, isPart: true };
		const files: TextFile[] = [];
		let done = 0;
		for (const [path, name] of PARTS) {
			for (let page = 1, before = 0; ; page++) {
				if (isCancelled?.()) return null;
				const rows = toObjects((await this.call(`${API}/sync/${path}?page=${page}&limit=${PAGE}`)).json);
				if (rows.length > 0) files.push({ name: `${name}-${page}.json`, text: JSON.stringify(rows) });
				done += rows.length;
				onProgress?.(done, done);
				// It can give fewer than asked: only a shorter page than the one before is the last
				if (rows.length === 0 || rows.length < before || rows.length < 10) break;
				before = rows.length;
			}
		}
		return { titles: readImport(files).titles.map(title => ({ ...title, from: this.name })), newest, isPart: false };
	}

	// The seen ones first: Trakt takes them out of the watchlist by itself
	async send(items: Outgoing[], { onProgress, isCancelled, onSent }: SendingOptions = {}): Promise<void> {
		let count = 0;
		const full: PlayerError[] = [];
		for (const part of chunks(items, BATCH)) {
			if (isCancelled?.()) return;
			const unknown = new Set<Outgoing>();
			const post = async (path: string, body: Json) => {
				if (Object.values(body).every(list => Array.isArray(list) && list.length === 0)) return;
				const answer = await this.call(`${API}/sync/${path}`, { method: 'POST', body: JSON.stringify(body) });
				unknownIn(answer.json, part).forEach(item => unknown.add(item));
			};
			// Trakt adds the same viewing twice when it is sent twice: what is done is written down before the rest
			await post('history', historyBody(part));
			const sent = (): Sent => ({ done: part.filter(item => !unknown.has(item)), unknown: Array.from(unknown) });
			try {
				await post('ratings', byType(part.filter(({ rating }) => rating !== null), item => ({ ...idsOf(item), rating: item.rating })));
				const wanted = part.filter(({ status }) => status === 'Watchlist');
				if (full.length === 0) await post('watchlist', byType(wanted, idsOf)).catch((error: unknown) => {
					if (!(error instanceof PlayerError) || error.code !== 'full') throw error;
					full.push(error);
				});
				// No more room for them: what was seen still goes
				if (full.length > 0) wanted.forEach(item => unknown.add(item));
			} catch (error) {
				await onSent?.({ done: sent().done.map(item => ({ ...item, rating: null, status: '' })), unknown: [] });
				throw error;
			}
			await onSent?.(sent());
			count += part.length;
			onProgress?.(count, items.length);
		}
		if (full[0]) throw full[0];
	}

	hasComments(): boolean {
		return this.store.clientId() !== '';
	}

	// Public: only the number of the app is needed, no account
	async comments(type: MediaType, tmdbId: number, page: number): Promise<{ comments: TraktComment[]; total: number }> {
		const kind = type === 'Movie' ? 'movie' : 'show';
		const get = async (path: string) => {
			const answer = await this.raw({ url: `${API}${path}`, method: 'GET', headers: { ...this.headers(), Accept: 'application/json' } });
			if ([401, 403].includes(answer.status)) throw new PlayerError('refused', this.name);
			if (answer.status !== 404 && !isOk(answer)) throw new PlayerError(answer.status === 429 ? 'limit' : 'unavailable', this.name);
			return answer;
		};
		const key = `${kind}-${tmdbId}`;
		let place = this.places.get(key);
		if (place === undefined) {
			const [found] = toObjects((await get(`/search/tmdb/${tmdbId}?type=${kind}`)).json);
			const media = found && isObject(found[kind]) ? found[kind] : {};
			place = isObject(media['ids']) ? String(toNumber(media['ids']['trakt']) ?? '') : '';
			this.places.set(key, place);
		}
		if (!place) return { comments: [], total: 0 };
		const answer = await get(`/${kind}s/${place}/comments/likes?page=${page}&limit=10`);
		const total = Number(Object.entries(answer.headers).find(([name]) => name.toLowerCase() === 'x-pagination-item-count')?.[1] ?? 0);
		return { comments: readComments(answer.json), total };
	}
}
