import { AccountClient, form, FORM, type AccountReading, type AccountReadingOptions, type AccountStore, type SendingOptions, type Session } from './account';
import { animeTitles, isListed, type AnimeList, type AnimeStatus, type Entry } from './domain/anime';
import { parseDate } from './domain/dates';
import { isObject, toObjects, toRating, type Json } from './domain/imports';
import { malChanges, malIndex, type MalEntry } from './domain/malSend';
import { toNumber, toText } from './domain/media';
import { remoteKey, type LocalTitle, type Outgoing } from './domain/remote';
import type { HttpSend } from './jellyfin';
import { PlayerError, type Pairing } from './pairing';
import type { HttpResponse } from './tmdb';

const AUTH = 'https://myanimelist.net/v1/oauth2';
const API = 'https://api.myanimelist.net/v2';
export const MAL_PROTOCOL = 'seen-and-noted-mal';
export const MAL_REDIRECT = `obsidian://${MAL_PROTOCOL}`;
const WAIT = 10 * 60_000;

const STATUSES: Record<string, AnimeStatus> = { watching: 'watching', completed: 'completed', on_hold: 'paused', dropped: 'dropped', plan_to_watch: 'planned' };

export function readMalList(rows: readonly Json[]): Entry[] {
	return rows.flatMap((row): Entry[] => {
		const node = isObject(row['node']) ? row['node'] : {};
		const mine = isObject(row['list_status']) ? row['list_status'] : isObject(node['my_list_status']) ? node['my_list_status'] : {};
		const id = toNumber(node['id']);
		const title = toText(node['title']);
		const kind = toText(node['media_type']);
		if (id === null || !title || !isListed(kind)) return [];
		const status = STATUSES[toText(mine['status'])] ?? 'planned';
		const total = toNumber(node['num_episodes']) ?? 0;
		const seen = toNumber(mine['num_episodes_watched']) ?? 0;
		return [{
			id, title, kind, total, status, seen: status === 'completed' ? Math.max(seen, total) : seen,
			start: parseDate(mine['start_date']), end: status === 'completed' ? parseDate(mine['finish_date']) : null, rating: toRating(mine['score'], 10), comment: '', extras: [],
		}];
	});
}

export interface MalHelp {
	list(): Promise<AnimeList>;
	seasons(tmdbId: number): Promise<{ season: number; episodes: number }[]>;
	seasonRating(title: LocalTitle, season: number): number | null;
}

const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(48)), byte => byte.toString(16).padStart(2, '0')).join('');

export class MalClient extends AccountClient {
	readonly name = 'MyAnimeList';
	readonly rules = { countsAgain: false, statuses: { Movie: ['Watchlist', 'Incomplete'], Series: ['Watchlist', 'In Progress', 'Paused', 'Incomplete', 'Watched'] } };
	private index: Map<string, unknown> | null = null;
	private waiting: { state: string; answer: { code: string } | { isRefused: true } | null } | null = null;

	constructor(http: HttpSend, store: AccountStore, private readonly help: MalHelp) {
		super(http, store);
	}

	protected headers(): Record<string, string> {
		return {};
	}

	private token(values: Record<string, string>): Promise<HttpResponse> {
		return this.raw({ url: `${AUTH}/token`, method: 'POST', headers: { Accept: 'application/json' }, contentType: FORM, body: form({ client_id: this.store.clientId(), ...values }) });
	}

	// No code to copy: the site opens Obsidian once the user has accepted
	pair(): Promise<Pairing<Session>> {
		const state = secret(), verifier = secret();
		const waiting: NonNullable<MalClient['waiting']> = this.waiting = { state, answer: null };
		const end = Date.now() + WAIT;
		return Promise.resolve({
			code: '', interval: 1000,
			link: `${AUTH}/authorize?${form({ response_type: 'code', client_id: this.store.clientId(), state, redirect_uri: MAL_REDIRECT, code_challenge: verifier, code_challenge_method: 'plain' })}`,
			check: async () => {
				if (Date.now() > end) throw new PlayerError('code-expired', this.name);
				const { answer } = waiting;
				if (!answer) return null;
				if ('isRefused' in answer) throw new PlayerError('refused', this.name);
				waiting.answer = null;
				return this.toSession(await this.token({ grant_type: 'authorization_code', code: answer.code, code_verifier: verifier, redirect_uri: MAL_REDIRECT }));
			},
		});
	}

	// obsidian://seen-and-noted-mal?code=…&state=… Anything can open such a link: only the one that was asked for counts.
	receive({ code = '', state = '' }: Record<string, string>): boolean {
		if (!this.waiting || state !== this.waiting.state) return false;
		this.waiting.answer = code ? { code } : { isRefused: true };
		return true;
	}

	protected renew({ refresh }: Session): Promise<HttpResponse> {
		return this.token({ grant_type: 'refresh_token', refresh_token: refresh });
	}

	// It has no address to give the access back: it is only forgotten here
	disconnect(): Promise<void> {
		return Promise.resolve();
	}

	// It does not say when something changed
	activity(): Promise<string> {
		return Promise.resolve('');
	}

	private async entries({ onProgress, isCancelled }: AccountReadingOptions = {}): Promise<Entry[] | null> {
		const rows: Json[] = [];
		let url = `${API}/users/@me/animelist?fields=list_status,num_episodes,media_type&limit=1000&nsfw=true`;
		while (url) {
			if (isCancelled?.()) return null;
			const { json } = await this.call(url);
			rows.push(...toObjects(isObject(json) ? json['data'] : null));
			onProgress?.(rows.length, rows.length);
			const next = isObject(json) && isObject(json['paging']) ? toText(json['paging']['next']) : '';
			// The access goes with the request: only to the same place
			url = next.startsWith(`${API}/`) && next !== url ? next : '';
		}
		return readMalList(rows);
	}

	async library(options: AccountReadingOptions = {}): Promise<AccountReading | null> {
		const list = await this.help.list();
		const entries = await this.entries(options);
		return entries && { titles: animeTitles(entries, list).titles.map(title => ({ ...title, from: this.name })), newest: '', isPart: false };
	}

	// Only the anime it has
	async knows(title: LocalTitle): Promise<boolean> {
		this.index ??= malIndex(await this.help.list());
		return this.index.has(remoteKey(title));
	}

	async send(items: Outgoing[], { onProgress, isCancelled, onSent }: SendingOptions = {}): Promise<void> {
		const index = malIndex(await this.help.list());
		// What is there right now: the number of episodes must never go back
		const entries = new Map((await this.entries({ isCancelled }) ?? []).map(entry => [entry.id, entry]));
		const names: Record<AnimeStatus, string> = { watching: 'watching', completed: 'completed', paused: 'on_hold', dropped: 'dropped', planned: 'plan_to_watch' };
		const known = (id: number): MalEntry | undefined => {
			const entry = entries.get(id);
			return entry && { seen: entry.seen, status: names[entry.status], score: Math.round((entry.rating ?? 0) * 2) };
		};
		let count = 0;
		for (const item of items) {
			if (isCancelled?.()) return;
			const { title } = item;
			const parts = await Promise.all((index.get(remoteKey(title)) ?? []).map(async ({ id, ids }) => ({ id, ids, total: entries.get(id)?.total || await this.length(id) })));
			const changes = malChanges(title, item, parts, title.type === 'Series' ? await this.help.seasons(title.tmdbId) : [], known, season => this.help.seasonRating(title, season));
			for (const { id, seen, status, score } of changes) {
				await this.call(`${API}/anime/${id}/my_list_status`, { method: 'PATCH', contentType: FORM, body: form({ ...(status ? { status } : {}), ...(seen !== null ? { num_watched_episodes: String(seen) } : {}), ...(score !== null ? { score: String(score) } : {}) }) });
			}
			await onSent?.(parts.length > 0 ? { done: [item], unknown: [] } : { done: [], unknown: [item] });
			onProgress?.(++count, items.length);
		}
	}

	private readonly lengths = new Map<number, number>();

	private async length(id: number): Promise<number> {
		const kept = this.lengths.get(id);
		if (kept !== undefined) return kept;
		const { json } = await this.call(`${API}/anime/${id}?fields=num_episodes`);
		const total = isObject(json) ? toNumber(json['num_episodes']) ?? 0 : 0;
		this.lengths.set(id, total);
		return total;
	}
}
