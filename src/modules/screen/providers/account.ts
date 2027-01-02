import type { ImportedTitle } from '../domain/importedTitle';
import type { Outgoing, SiteRules } from '../domain/remote';
import type { Plays } from '../domain/plays';
import type { HttpRequest, HttpSend, ReadingOptions } from './jellyfin';
import { readSession, sessionOf, type NuvioSession } from './nuvio';
import { ask, isOk, PlayerError, type Pairing } from './pairing';
import type { HttpResponse } from './tmdb';

export type AccountId = 'trakt' | 'simkl' | 'mal' | 'anilist';
export const ACCOUNT_IDS = ['trakt', 'simkl', 'mal', 'anilist'] as const satisfies readonly AccountId[];

// Each app has its own number on these sites. It is public: it opens nothing without the code the user accepts.
// Empty: the user creates one on the site and pastes it.
export const CLIENT_IDS: Record<AccountId, string> = { trakt: '', simkl: '', mal: '', anilist: '' };
export const APP_PAGES: Record<AccountId, string> = { trakt: 'https://app.trakt.tv/settings/apps', simkl: 'https://simkl.com/settings/developer/', mal: 'https://myanimelist.net/apiconfig', anilist: 'https://anilist.co/settings/developer' };
export const APP_NAME = 'seen-and-noted';

export type Session = NuvioSession;
export interface AccountStore {
	clientId(): string;
	token(): string;
	// The refresh of some sites can only be used once: the new one is kept at once
	keep(token: string): Promise<void>;
}
// newest: when something last changed there. Given back the next time, it saves reading it all again.
// plays: the day of every viewing, by title, for a site that keeps them
export interface AccountReading { titles: ImportedTitle[]; newest: string; isPart: boolean; plays?: Record<string, Plays> }
export interface AccountReadingOptions extends ReadingOptions { since?: string }
// What the site did not know
export interface Sent { done: Outgoing[]; unknown: Outgoing[] }
export interface SendingOptions extends ReadingOptions { onSent?: (sent: Sent) => Promise<void> }

const SOON = 60_000;
export const pause = (time: number) => new Promise<void>(resolve => { window.setTimeout(resolve, time); });
export const form = (values: Record<string, string>) => new URLSearchParams(values).toString();
export const FORM = 'application/x-www-form-urlencoded';

export function chunks<T>(items: readonly T[], size: number): T[][] {
	return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

export abstract class AccountClient {
	abstract readonly name: string;
	abstract readonly rules: SiteRules;
	// Between two writings
	protected readonly rest: number = 1100;
	private renewing: Promise<string> | null = null;
	private lastWrite = 0;

	constructor(private readonly http: HttpSend, protected readonly store: AccountStore) {}

	abstract pair(): Promise<Pairing<Session>>;
	// When something last changed there. Empty: not said
	abstract activity(): Promise<string>;
	abstract library(options?: AccountReadingOptions): Promise<AccountReading | null>;
	abstract send(items: Outgoing[], options?: SendingOptions): Promise<void>;
	protected abstract renew(session: Session): Promise<HttpResponse>;
	protected abstract headers(): Record<string, string>;
	abstract disconnect(): Promise<void>;

	isConnected(): boolean {
		return this.store.clientId() !== '' && readSession(this.store.token()) !== null;
	}

	protected session(): Session {
		const session = readSession(this.store.token());
		if (!session || !this.store.clientId()) throw new PlayerError('expired', this.name);
		return session;
	}

	protected toSession(answer: HttpResponse, refresh = ''): Session {
		const session = sessionOf(answer.json, refresh);
		if (!isOk(answer) || !session) throw new PlayerError('unavailable', this.name);
		return session;
	}

	private access(): Promise<string> {
		const session = this.session();
		if (session.expires > Date.now() + SOON) return Promise.resolve(session.access);
		return this.renewing ??= (async () => {
			const answer = await this.renew(session);
			// An access that cannot be renewed was taken back
			if ([400, 401, 403].includes(answer.status)) throw new PlayerError('expired', this.name);
			const next = this.toSession(answer, session.refresh);
			await this.store.keep(JSON.stringify(next));
			return next.access;
		})().finally(() => { this.renewing = null; });
	}

	// The user has taken the access back
	protected isLost({ status }: HttpResponse): boolean {
		return status === 401;
	}

	protected raw(request: HttpRequest): Promise<HttpResponse> {
		return ask(this.http, this.name, request);
	}

	// With the access of the user. A site that is out of breath says how long to wait.
	protected async call(url: string, { method = 'GET', body, contentType }: Partial<HttpRequest> = {}): Promise<HttpResponse> {
		for (let attempt = 0; ; attempt++) {
			const headers = { ...this.headers(), Accept: 'application/json', Authorization: `Bearer ${await this.access()}` };
			if (method !== 'GET') {
				await pause(Math.max(0, this.lastWrite + this.rest - Date.now()));
				this.lastWrite = Date.now();
			}
			const answer = await this.raw({ url, method, headers, ...(body === undefined ? {} : { body, contentType }) });
			if (isOk(answer)) return answer;
			if (this.isLost(answer)) throw new PlayerError('expired', this.name);
			if (answer.status === 404) throw new PlayerError('missing', this.name);
			// 420: Trakt has no more room on this account
			if (answer.status === 420) throw new PlayerError('full', this.name);
			if (answer.status !== 429 || attempt >= 2) throw new PlayerError(answer.status === 429 ? 'limit' : 'unavailable', this.name);
			const wait = Number(Object.entries(answer.headers).find(([name]) => name.toLowerCase() === 'retry-after')?.[1]);
			if (wait > 60) throw new PlayerError('limit', this.name);
			await pause((wait > 0 ? wait : 5) * 1000);
		}
	}
}

