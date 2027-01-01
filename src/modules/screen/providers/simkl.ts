import { AccountClient, APP_NAME, chunks, form, FORM, type AccountReading, type AccountReadingOptions, type AccountStore, type SendingOptions, type Session } from './account';
import { isObject, toObjects, type Json } from '../domain/json';
import { type ImportedTitle } from '../domain/importedTitle';
import { toNumber, toText } from '../domain/frontmatter';
import { instantOf, type Outgoing } from '../domain/remote';
import { readSimklJson } from '../domain/simkl';
import type { HttpSend } from './jellyfin';
import { isOk, isPageOf, PlayerError, type Pairing } from './pairing';
import type { HttpResponse } from './tmdb';
import { unknownIn } from './trakt';

const API = 'https://api.simkl.com';
const BATCH = 100;
const DETAILS = 'extended=full_seasons_tmdb&episode_watched_at=yes&include_all_episodes=original&memos=yes';
const STATUSES: Record<string, string> = { Watchlist: 'plantowatch', 'In Progress': 'watching', Paused: 'hold', Incomplete: 'dropped', Watched: 'completed' };

const idsOf = ({ title }: Outgoing) => ({ ids: { tmdb: String(title.tmdbId), ...(title.imdbId ? { imdb: title.imdbId } : {}) } });

export function simklHistory(items: readonly Outgoing[]): Json {
	return {
		movies: items.filter(({ days, isUndated }) => days.length > 0 || isUndated).map(item => ({ ...idsOf(item), status: 'completed', ...(item.days[0] ? { watched_at: instantOf(item.days[0]) } : {}) })),
		shows: items.filter(({ episodes }) => episodes.length > 0).map(item => ({
			...idsOf(item), use_tmdb_seasons: true, seasons: Array.from(new Set(item.episodes.map(({ season }) => season)), season => ({
				number: season, episodes: item.episodes.filter(episode => episode.season === season).map(({ number, date }) => ({ number, ...(date ? { watched_at: instantOf(date) } : {}) })),
			})),
		})),
	};
}

export class SimklClient extends AccountClient {
	readonly name = 'Simkl';
	readonly rules = { countsAgain: false, statuses: { Movie: ['Watchlist', 'Incomplete'], Series: ['Watchlist', 'In Progress', 'Paused', 'Incomplete', 'Watched'] } };

	constructor(http: HttpSend, store: AccountStore, private readonly version: string) {
		super(http, store);
	}

	protected headers(): Record<string, string> {
		return { 'User-Agent': `${APP_NAME}/${this.version}` };
	}

	private url(path: string): string {
		return `${API}${path}${path.includes('?') ? '&' : '?'}${form({ client_id: this.store.clientId(), 'app-name': APP_NAME, 'app-version': this.version })}`;
	}

	private auth(path: string, values: Record<string, string>): Promise<HttpResponse> {
		return this.raw({ url: this.url(`/oauth2/${path}`), method: 'POST', headers: { ...this.headers(), Accept: 'application/json' }, contentType: FORM, body: form({ client_id: this.store.clientId(), ...values }) });
	}

	async pair(): Promise<Pairing<Session>> {
		const answer = await this.auth('device', { scope: 'media:read media:write' });
		if ([400, 401, 403, 404, 412].includes(answer.status)) throw new PlayerError('refused', this.name);
		const info = isObject(answer.json) ? answer.json : {};
		const code = toText(info['user_code']), device = toText(info['device_code']), link = toText(info['verification_uri_complete']) || toText(info['verification_uri']);
		if (!isOk(answer) || !code || !device || !isPageOf(link, 'simkl.com')) throw new PlayerError('unavailable', this.name);
		// It never says that the code was refused: only its age ends the wait
		const end = Date.now() + (toNumber(info['expires_in']) ?? 900) * 1000;
		const pairing: Pairing<Session> = {
			code, link, interval: Math.max(1, toNumber(info['interval']) ?? 5) * 1000,
			check: async () => {
				if (Date.now() > end) throw new PlayerError('code-expired', this.name);
				const state = await this.auth('token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: device });
				const problem = isObject(state.json) ? toText(state.json['error']) : '';
				if (problem === 'slow_down') pairing.interval += 5000;
				if (problem === 'authorization_pending' || problem === 'slow_down') return null;
				if (problem === 'expired_token') throw new PlayerError('code-expired', this.name);
				if (problem === 'access_denied') throw new PlayerError('refused', this.name);
				return this.toSession(state);
			},
		};
		return pairing;
	}

	protected renew({ refresh }: Session): Promise<HttpResponse> {
		return this.auth('token', { grant_type: 'refresh_token', refresh_token: refresh });
	}

	async disconnect(): Promise<void> {
		if (this.isConnected()) await this.auth('revoke', { token: this.session().refresh }).catch(() => null);
	}

	async activity(): Promise<string> {
		const { json } = await this.call(this.url('/sync/activities'));
		return isObject(json) ? toText(json['all']) : '';
	}

	// Its rules: ask when something changed, then only for what did
	async library({ since = '', onProgress, isCancelled }: AccountReadingOptions = {}): Promise<AccountReading | null> {
		const newest = await this.activity();
		if (since && newest === since) return { titles: [], newest, isPart: true };
		const data: Json = {};
		const read = async (path: string) => {
			const { json } = await this.call(this.url(path));
			for (const name of ['shows', 'movies', 'anime']) if (isObject(json)) data[name] = [...toObjects(data[name]), ...toObjects(json[name])];
			const done = Object.values(data).reduce<number>((sum, list) => sum + toObjects(list).length, 0);
			onProgress?.(done, done);
		};
		if (since) await read(`/sync/all-items?date_from=${encodeURIComponent(since)}&${DETAILS}`);
		// One after the other, as it asks
		else for (const kind of ['shows', 'movies', 'anime']) {
			if (isCancelled?.()) return null;
			await read(`/sync/all-items/${kind}?${DETAILS}`);
		}
		if (isCancelled?.()) return null;
		return { titles: readSimklJson(data).map((title): ImportedTitle => ({ ...title, from: this.name })), newest, isPart: since !== '' };
	}

	async send(items: Outgoing[], { onProgress, isCancelled, onSent }: SendingOptions = {}): Promise<void> {
		let count = 0;
		for (const part of chunks(items, BATCH)) {
			if (isCancelled?.()) return;
			const unknown = new Set<Outgoing>();
			const post = async (path: string, wanted: Outgoing[], write: (item: Outgoing) => Json, whole?: Json) => {
				const body = whole ?? { movies: wanted.filter(({ title }) => title.type === 'Movie').map(write), shows: wanted.filter(({ title }) => title.type === 'Series').map(write) };
				if (Object.values(body).every(list => toObjects(list).length === 0)) return;
				const answer = await this.call(this.url(`/sync/${path}`), { method: 'POST', body: JSON.stringify(body) });
				unknownIn(answer.json, part).forEach(item => unknown.add(item));
			};
			await post('history', part, idsOf, simklHistory(part));
			// After the episodes: they can move a show to another status
			await post('add-to-list', part.filter(({ status }) => status), item => ({ ...idsOf(item), to: STATUSES[item.status] ?? 'plantowatch' }));
			await post('ratings', part.filter(({ rating }) => rating !== null), item => ({ ...idsOf(item), rating: item.rating }));
			await onSent?.({ done: part.filter(item => !unknown.has(item)), unknown: Array.from(unknown) });
			count += part.length;
			onProgress?.(count, items.length);
		}
	}
}
