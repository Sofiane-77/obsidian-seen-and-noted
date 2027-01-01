import type { WatchedEpisode } from '../domain/episodeDates';
import { toText } from '../domain/frontmatter';
import type { PlayerTitle } from '../domain/player';
import { hasEpisodes, readEpisodes, stremioTitles, timeOf, type DecodeBase64, type StremioVideo } from '../domain/stremio';
import type { HttpSend, ReadingOptions } from './jellyfin';
import { ask, isOk, isPageOf, isRecord, PlayerError, type Pairing } from './pairing';
import { runPool } from '../../../core/pool';

const NAME = 'Stremio';
const LINK = 'https://link.stremio.com/api';
const API = 'https://api.strem.io/api';
// Where Stremio itself reads the episodes of a show
const CINEMETA = 'https://v3-cinemeta.strem.io/meta/series';
const CODE_LASTS = 5 * 60_000;

export interface StremioReading {
	titles: PlayerTitle[];
	// Date of the last change: what is older has already been read
	newest: number;
}

export class StremioClient {
	constructor(private readonly send: HttpSend, private readonly token: () => string, private readonly decode: DecodeBase64) {}

	isConnected(): boolean {
		return this.token() !== '';
	}

	async pair(): Promise<Pairing<string>> {
		const answer = await this.get(`${LINK}/create`);
		const result = isRecord(answer) && isRecord(answer['result']) ? answer['result'] : isRecord(answer) ? answer : {};
		const code = toText(result['code']), link = toText(result['link']);
		if (!code || !isPageOf(link, 'stremio.com')) throw new PlayerError('unavailable', NAME);
		const end = Date.now() + CODE_LASTS;
		return {
			code, link, interval: 2000,
			// Stremio answers the same thing to a code that waits and to one that is too old
			check: async () => {
				const answer = await this.get(`${LINK}/read?code=${encodeURIComponent(code)}`);
				const result = isRecord(answer) && isRecord(answer['result']) ? answer['result'] : {};
				const key = toText(result['authKey']);
				if (!key && Date.now() > end) throw new PlayerError('code-expired', NAME);
				return key || null;
			},
		};
	}

	// Null: cancelled. since: only what changed after that moment
	async library({ onProgress, isCancelled, since = 0 }: ReadingOptions & { since?: number } = {}): Promise<StremioReading | null> {
		// A short list first, to ask for nothing more when nothing changed
		if (since > 0) {
			const changes = await this.post('datastoreMeta', { collection: 'libraryItem' });
			const newest = Array.isArray(changes) ? Math.max(0, ...changes.map(change => timeOf(Array.isArray(change) ? change[1] : null) ?? 0)) : 0;
			if (newest > 0 && newest <= since) return { titles: [], newest: since };
		}
		const result = await this.post('datastoreGet', { collection: 'libraryItem', all: true });
		if (isCancelled?.()) return null;
		if (!Array.isArray(result)) throw new PlayerError('unavailable', NAME);
		const all = result.filter(isRecord);
		if (all.length === 0 && since === 0) throw new PlayerError('empty', NAME);
		const items = all.filter(({ _mtime }) => since === 0 || (timeOf(_mtime) ?? Infinity) > since);
		const shows = items.filter(hasEpisodes);
		const seen = new Map<string, WatchedEpisode[] | null>();
		let done = 0;
		const { failed } = await runPool(shows, 4, async ({ _id, state }) => {
			const id = toText(_id);
			const videos = /^tt\d+$/.test(id) ? await this.videos(id) : null;
			seen.set(id, videos && await readEpisodes(state ?? {}, videos, this.decode));
			onProgress?.(++done, shows.length);
		}, isCancelled);
		if (isCancelled?.()) return null;
		// Without a connection every show would look unreadable
		const [first] = failed;
		if (first) throw first.error;
		return { titles: stremioTitles(items, seen), newest: Math.max(since, ...all.map(({ _mtime }) => timeOf(_mtime) ?? 0)) };
	}

	// Null: Stremio has no list for this show
	private async videos(id: string): Promise<StremioVideo[] | null> {
		const answer = await ask(this.send, NAME, { url: `${CINEMETA}/${id}.json`, method: 'GET', headers: { Accept: 'application/json' } });
		if (!isOk(answer)) return null;
		const meta = isRecord(answer.json) && isRecord(answer.json['meta']) ? answer.json['meta'] : {};
		return Array.isArray(meta['videos']) ? (meta['videos'] as unknown[]).filter(isRecord) : null;
	}

	private async get(url: string): Promise<unknown> {
		const answer = await ask(this.send, NAME, { url, method: 'GET', headers: { Accept: 'application/json' } });
		if (!isOk(answer)) throw new PlayerError('unavailable', NAME);
		return answer.json;
	}

	private async post(name: string, body: Record<string, unknown>): Promise<unknown> {
		const authKey = this.token();
		if (!authKey) throw new PlayerError('expired', NAME);
		const answer = await ask(this.send, NAME, { url: `${API}/${name}`, method: 'POST', headers: { Accept: 'application/json' }, body: JSON.stringify({ authKey, ...body }) });
		if (answer.status === 401 || answer.status === 403) throw new PlayerError('expired', NAME);
		if (!isOk(answer) || !isRecord(answer.json)) throw new PlayerError('unavailable', NAME);
		// An access taken back is not an HTTP error for Stremio
		const { error } = answer.json;
		if (error) throw new PlayerError(/session|auth|user not found|login/i.test(isRecord(error) ? toText(error['message']) : toText(error)) ? 'expired' : 'unavailable', NAME);
		return answer.json['result'];
	}
}
