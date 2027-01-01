import { toNumber, toText } from '../domain/frontmatter';
import { nuvioTitles, type NuvioAccount, type NuvioProfile } from '../domain/nuvio';
import type { PlayerTitle } from '../domain/player';
import type { HttpSend, ReadingOptions } from './jellyfin';
import { ask, isOk, isPageOf, isRecord, PlayerError, type Pairing } from './pairing';

const NAME = 'Nuvio';
const SITE = 'https://api.nuvio.tv';
const PAGE = 500;
const SOON = 60_000;

type Row = Record<string, unknown>;
type Server = Pick<NuvioAccount, 'url' | 'key'>;
// What gives access to the account. It changes every hour or so.
export interface NuvioSession { access: string; refresh: string; expires: number }

export function readSession(text: string): NuvioSession | null {
	try {
		const saved = JSON.parse(text) as unknown;
		if (!isRecord(saved) || !toText(saved['access']) || !toText(saved['refresh'])) return null;
		return { access: toText(saved['access']), refresh: toText(saved['refresh']), expires: toNumber(saved['expires']) ?? 0 };
	} catch {
		return null;
	}
}

export function sessionOf(answer: unknown, refresh = ''): NuvioSession | null {
	if (!isRecord(answer)) return null;
	const access = toText(answer['access_token']);
	const next = toText(answer['refresh_token']) || refresh;
	const at = toNumber(answer['expires_at']);
	return access && next ? { access, refresh: next, expires: at ? at * 1000 : Date.now() + (toNumber(answer['expires_in']) ?? 3600) * 1000 } : null;
}

const rowsOf = (value: unknown): Row[] => Array.isArray(value) ? value.filter(isRecord) : [];

export class NuvioClient {
	private renewing: Promise<string> | null = null;

	constructor(
		private readonly send: HttpSend,
		private readonly saved: () => { account: NuvioAccount; session: NuvioSession } | null,
		// A refresh can only be used once: the new one is kept at once
		private readonly keep: (session: NuvioSession) => Promise<void>,
	) {}

	isConnected(): boolean {
		return this.saved() !== null;
	}

	async pair(): Promise<Pairing<{ account: NuvioAccount; session: NuvioSession }>> {
		const found = await this.ask({ url: `${SITE}/.well-known/nuvio`, method: 'GET', headers: { Accept: 'application/json' } });
		const info = isRecord(found) ? found : {};
		const url = toText(info['backend_url']).replace(/\/+$/, ''), key = toText(info['publishable_key']);
		if (info['service'] !== 'nuvio' || !url.startsWith('https://') || !key) throw new PlayerError('unavailable', NAME);
		const server = { url, key };
		// The code is asked by nobody in particular, then linked to the account of who accepts it
		const nobody = sessionOf(await this.post(server, '/auth/v1/signup', key, { data: { tv_client: 'obsidian' } }), '-');
		if (!nobody) throw new PlayerError('unavailable', NAME);
		const nonce = crypto.randomUUID();
		const [challenge] = rowsOf(await this.post(server, '/rest/v1/rpc/start_tv_login_session', nobody.access, { p_device_nonce: nonce, p_device_name: 'Obsidian', p_redirect_base_url: 'https://nuvio.tv/tv-login' }));
		const code = toText(challenge?.['code']), link = toText(challenge?.['qr_content']) || toText(challenge?.['web_url']);
		if (!code || !isPageOf(link, 'nuvio.tv')) throw new PlayerError('unavailable', NAME);
		return {
			code, link, interval: Math.max(1, toNumber(challenge?.['poll_interval_seconds']) ?? 3) * 1000,
			check: async () => {
				const [state] = rowsOf(await this.post(server, '/rest/v1/rpc/poll_tv_login_session', nobody.access, { p_code: code, p_device_nonce: nonce }));
				const status = toText(state?.['status']).toLowerCase();
				if (['expired', 'cancelled'].includes(status)) throw new PlayerError('code-expired', NAME);
				if (!['approved', 'authenticated'].includes(status)) return null;
				const session = sessionOf(await this.post(server, '/functions/v1/tv-logins-exchange', nobody.access, { code, device_nonce: nonce }));
				if (!session) throw new PlayerError('unavailable', NAME);
				const profiles = rowsOf(await this.post(server, '/rest/v1/rpc/sync_pull_profiles', session.access, {}))
					.map((profile): NuvioProfile => ({ index: toNumber(profile['profile_index']) ?? -1, name: toText(profile['name']) })).filter(({ index }) => index >= 0);
				const [first] = profiles;
				if (!first) throw new PlayerError('empty', NAME);
				return { session, account: { ...server, profiles, profile: first.index } };
			},
		};
	}

	// This access is the one of Seen & Noted only: the other devices stay connected
	async disconnect(): Promise<void> {
		const saved = this.saved();
		if (saved) await this.post(saved.account, '/auth/v1/logout?scope=local', saved.session.access, {}).catch(() => null);
	}

	// Null: cancelled
	async library({ onProgress, isCancelled }: ReadingOptions = {}): Promise<PlayerTitle[] | null> {
		const saved = this.saved();
		if (!saved) throw new PlayerError('expired', NAME);
		const { account } = saved;
		let count = 0;
		const pull = async (name: string, page: (index: number, done: number) => Row, isPaged = true): Promise<Row[]> => {
			const rows: Row[] = [];
			for (let index = 0; !isCancelled?.(); index++) {
				const answer = await this.post(account, `/rest/v1/rpc/${name}`, await this.access(), { p_profile_id: account.profile, ...page(index, rows.length) });
				if (!Array.isArray(answer)) throw new PlayerError('unavailable', NAME);
				rows.push(...answer.filter(isRecord));
				count += answer.length;
				onProgress?.(count, count);
				if (!isPaged || answer.length < PAGE) break;
			}
			return rows;
		};
		const library = await pull('sync_pull_library', (_, done) => ({ p_limit: PAGE, p_offset: done }));
		const progress = await pull('sync_pull_watch_progress', () => ({}), false);
		const watched = await pull('sync_pull_watched_items', index => ({ p_page: index + 1, p_page_size: PAGE }));
		if (isCancelled?.()) return null;
		if (count === 0) throw new PlayerError('empty', NAME);
		return nuvioTitles({ library, progress, watched });
	}

	private access(): Promise<string> {
		const saved = this.saved();
		if (!saved) throw new PlayerError('expired', NAME);
		const { account, session } = saved;
		if (session.expires > Date.now() + SOON) return Promise.resolve(session.access);
		return this.renewing ??= (async () => {
			const next = sessionOf(await this.post(account, '/auth/v1/token?grant_type=refresh_token', account.key, { refresh_token: session.refresh }, true), session.refresh);
			if (!next) throw new PlayerError('unavailable', NAME);
			await this.keep(next);
			return next.access;
		})().finally(() => { this.renewing = null; });
	}

	private post({ url, key }: Server, path: string, access: string, body: Row, isRenewal = false): Promise<unknown> {
		return this.ask({ url: `${url}${path}`, method: 'POST', headers: { Accept: 'application/json', apikey: key, Authorization: `Bearer ${access}` }, body: JSON.stringify(body) }, isRenewal);
	}

	private async ask(request: Parameters<HttpSend>[0], isRenewal = false): Promise<unknown> {
		const answer = await ask(this.send, NAME, request);
		// An access that cannot be renewed was taken back
		if (answer.status === 401 || answer.status === 403 || (isRenewal && answer.status === 400)) throw new PlayerError('expired', NAME);
		if (!isOk(answer)) throw new PlayerError('unavailable', NAME);
		return answer.json;
	}
}
