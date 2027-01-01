import { cleanAddress, indexOf, type JellyfinAccount, type JellyfinItem, type JellyfinLibrary } from '../domain/jellyfin';
import { toText } from '../domain/frontmatter';
import type { HttpResponse } from './tmdb';

const PAGE = 500;
const HOME_LASTS = 30 * 60 * 1000;
const FAILURE_LASTS = 60 * 1000;

export type JellyfinErrorCode = 'bad-address' | 'wrong-login' | 'expired' | 'not-jellyfin' | 'offline' | 'unavailable' | 'empty';

export class JellyfinError extends Error {
	constructor(readonly code: JellyfinErrorCode) {
		super(`Jellyfin: ${code}`);
	}
}

export interface HttpRequest { url: string; method: 'GET' | 'POST' | 'PATCH'; headers: Record<string, string>; body?: string; contentType?: string }
export type HttpSend = (request: HttpRequest) => Promise<HttpResponse>;
type Session = { account: JellyfinAccount; token: string };

export interface ReadingOptions {
	onProgress?: (done: number, total: number) => void;
	isCancelled?: () => boolean;
}

// The server decodes the values
const header = (values: Record<string, string>) => ({
	Accept: 'application/json', Authorization: `MediaBrowser ${Object.entries(values).map(([name, value]) => `${name}="${encodeURIComponent(value)}"`).join(', ')}`,
});
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export class JellyfinClient {
	private home: { index: Promise<Map<string, string>>; expires: number } | null = null;

	constructor(
		private readonly send: HttpSend,
		private readonly session: () => Session | null,
		private readonly version: string,
	) {}

	isConnected(): boolean {
		return this.session() !== null;
	}

	forget(): void {
		this.home = null;
	}

	// The password is used once: what is kept is the token the server gives back
	async connect(address: string, name: string, password: string): Promise<Session> {
		const url = cleanAddress(address);
		if (!url) throw new JellyfinError('bad-address');
		const info = await this.request({ url: `${url}/System/Info/Public`, method: 'GET', headers: { Accept: 'application/json' } });
		if (!isRecord(info.json) || !toText(info.json['Version'])) throw new JellyfinError('not-jellyfin');
		const [major = 0, minor = 0] = toText(info.json['Version']).split('.').map(Number);
		// The server closes the other session of the same device: each connection has its own name
		const device = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join('');
		const answer = await this.request({
			url: `${url}/Users/AuthenticateByName`, method: 'POST', body: JSON.stringify({ Username: name, Pw: password }),
			headers: header({ Client: 'Seen & Noted', Device: 'Obsidian', DeviceId: device, Version: this.version }),
		});
		if (answer.status === 401 || answer.status === 403) throw new JellyfinError('wrong-login');
		const user = isRecord(answer.json) && isRecord(answer.json['User']) ? answer.json['User'] : {};
		const token = isRecord(answer.json) ? toText(answer.json['AccessToken']) : '';
		if (!isOk(answer) || !token || !toText(user['Id'])) throw new JellyfinError('unavailable');
		return {
			token,
			account: {
				url, user: toText(user['Id']), userName: toText(user['Name']) || name, serverId: toText(info.json['Id']), serverName: toText(info.json['ServerName']) || new URL(url).host,
				isOld: major === 10 && minor < 9,
			},
		};
	}

	// The server forgets the token too. Away from home it cannot be told: the user is disconnected all the same.
	async disconnect(): Promise<void> {
		const session = this.session();
		this.forget();
		if (session) await this.request({ url: `${session.account.url}/Sessions/Logout`, method: 'POST', headers: header({ Token: session.token }) }).catch(() => null);
	}

	// Films, shows and the episodes seen. Null: cancelled.
	async library(options: ReadingOptions = {}): Promise<JellyfinLibrary | null> {
		const titles = await this.items({ includeItemTypes: 'Movie,Series', fields: 'ProviderIds,OriginalTitle' }, options);
		if (!titles) return null;
		if (titles.length === 0) throw new JellyfinError('empty');
		this.keep(titles);
		const episodes = await this.items({ includeItemTypes: 'Episode', isPlayed: 'true' }, options);
		return episodes && { titles, episodes };
	}

	private keep(titles: JellyfinItem[]): void {
		this.home = { index: Promise.resolve(indexOf(titles)), expires: Date.now() + HOME_LASTS };
	}

	// What is on the server, asked again from time to time. A server that does not answer is left alone for a minute.
	titles(): Promise<Map<string, string>> {
		if (this.home && this.home.expires > Date.now()) return this.home.index;
		const index = this.items({ includeItemTypes: 'Movie,Series', fields: 'ProviderIds', enableUserData: 'false' }, {}).then(items => indexOf(items ?? []));
		const home = this.home = { index, expires: Date.now() + HOME_LASTS };
		index.catch(() => { home.expires = Date.now() + FAILURE_LASTS; });
		return index;
	}

	private async items(params: Record<string, string>, { onProgress, isCancelled }: ReadingOptions): Promise<JellyfinItem[] | null> {
		const session = this.session();
		if (!session) throw new JellyfinError('expired');
		const { account, token } = session;
		const items: JellyfinItem[] = [];
		for (;;) {
			const query = new URLSearchParams({ userId: account.user, recursive: 'true', enableImages: 'false', sortBy: 'SortName', ...params, startIndex: String(items.length), limit: String(PAGE) });
			const answer = await this.request({ url: `${account.url}/Items?${query}`, method: 'GET', headers: header({ Token: token }) });
			if (isCancelled?.()) return null;
			if (answer.status === 401 || answer.status === 403) throw new JellyfinError('expired');
			const page = isRecord(answer.json) ? answer.json : {};
			if (!isOk(answer) || !Array.isArray(page['Items'])) throw new JellyfinError('unavailable');
			const found = (page['Items'] as unknown[]).filter(isRecord) as JellyfinItem[];
			items.push(...found);
			const total = Number(page['TotalRecordCount']) || 0;
			onProgress?.(Math.min(items.length, total), total);
			if (found.length === 0 || items.length >= total) return items;
		}
	}

	private async request(request: HttpRequest): Promise<HttpResponse> {
		try {
			return await this.send(request);
		} catch {
			throw new JellyfinError('offline');
		}
	}
}

const isOk = ({ status }: HttpResponse) => status >= 200 && status < 300;
