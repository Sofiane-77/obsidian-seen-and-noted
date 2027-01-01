import { chunks, form, type AccountReading, type AccountReadingOptions, type SendingOptions, type Session } from './account';
import { AnimeAccountClient } from './animeAccount';
import { animeTitles, isListed, type AnimeStatus, type Entry } from '../domain/anime';
import { isObject, toObjects, type Json } from '../domain/json';
import { joinExtras, plainText, toRating } from '../domain/importedTitle';
import { malChanges, type MalChange, type MalEntry } from '../domain/malSend';
import { toNumber, toText } from '../domain/frontmatter';
import type { Outgoing } from '../domain/remote';
import { isOk, PlayerError, type Pairing } from './pairing';
import type { HttpResponse } from './tmdb';

const API = 'https://graphql.anilist.co';
// The page of AniList that shows the code to copy: no address of ours is needed
export const ANILIST_REDIRECT = 'https://anilist.co/api/v2/oauth/pin';
const YEAR = 365 * 86_400_000;
const ROWS = 500, SHORT = 50;

const LIST = `query ($user: Int, $chunk: Int) { MediaListCollection(userId: $user, type: ANIME, chunk: $chunk, perChunk: ${ROWS}) { hasNextChunk lists { entries { status progress repeat notes score(format: POINT_100) startedAt { year month day } completedAt { year month day } media { id format episodes title { romaji english } } } } } }`;
const NEWEST = 'query ($user: Int) { Page(perPage: 1) { mediaList(userId: $user, type: ANIME, sort: UPDATED_TIME_DESC) { updatedAt } } }';
const LENGTHS = `query ($ids: [Int]) { Page(perPage: ${SHORT}) { media(id_in: $ids, type: ANIME) { id episodes } } }`;
const SAVE = 'mutation ($mediaId: Int, $status: MediaListStatus, $progress: Int, $scoreRaw: Int, $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput) { SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress, scoreRaw: $scoreRaw, startedAt: $startedAt, completedAt: $completedAt) { id } }';

// Seen again: it was finished once
const STATUSES: Record<string, AnimeStatus> = { CURRENT: 'watching', REPEATING: 'completed', COMPLETED: 'completed', PAUSED: 'paused', DROPPED: 'dropped', PLANNING: 'planned' };
const NAMES: Record<string, string> = { watching: 'CURRENT', completed: 'COMPLETED', on_hold: 'PAUSED', dropped: 'DROPPED', plan_to_watch: 'PLANNING' };
const KNOWN: Record<AnimeStatus, string> = { watching: 'watching', completed: 'completed', paused: 'on_hold', dropped: 'dropped', planned: 'plan_to_watch' };

// Only a whole day: a month alone says nothing of the day
function dayOf(value: unknown): string | null {
	if (!isObject(value)) return null;
	const [year, month, day] = [toNumber(value['year']), toNumber(value['month']), toNumber(value['day'])];
	return year && month && day ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
}
const fuzzy = (day: string | null) => {
	const [year, month, date] = day?.split('-').map(Number) ?? [];
	return { year: year ?? null, month: month ?? null, day: date ?? null };
};

export function readAnilist(rows: readonly Json[]): Entry[] {
	const entries = new Map<number, Entry>();
	for (const row of rows) {
		const media = isObject(row['media']) ? row['media'] : {};
		const names = isObject(media['title']) ? media['title'] : {};
		const id = toNumber(media['id']);
		const title = toText(names['english']) || toText(names['romaji']);
		const kind = toText(media['format']);
		// The lists of the user repeat what is in the others
		if (id === null || !title || !isListed(kind) || entries.has(id)) continue;
		const status = STATUSES[toText(row['status'])] ?? 'planned';
		const total = toNumber(media['episodes']) ?? 0;
		const seen = toNumber(row['progress']) ?? 0;
		const again = toNumber(row['repeat']) ?? 0;
		entries.set(id, {
			id, title, kind, total, status, seen: status === 'completed' ? Math.max(seen, total) : seen,
			start: dayOf(row['startedAt']), end: status === 'completed' ? dayOf(row['completedAt']) : null, rating: toRating(row['score'], 100), comment: plainText(toText(row['notes'])),
			extras: joinExtras([{ name: 'timesSeen', value: again > 0 ? String(again + 1) : '' }]),
		});
	}
	return Array.from(entries.values());
}

// The code alone or the whole address of the page it comes from
export function readCode(text: string): { access: string; lasts: number } | null {
	const given = text.trim();
	const values = given.includes('access_token=') ? new URLSearchParams(given.slice(given.search(/[#?]/) + 1)) : null;
	const access = (values?.get('access_token') ?? given).replace(/\s+/g, '');
	const lasts = Number(values?.get('expires_in')) * 1000;
	return /^[\w.~+/=-]{20,}$/.test(access) ? { access, lasts: lasts > 0 ? lasts : YEAR } : null;
}

export class AnilistClient extends AnimeAccountClient {
	readonly name = 'AniList';
	// It takes 30 questions a minute
	protected override readonly rest = 2100;
	private user: { access: string; id: number } | null = null;

	protected headers(): Record<string, string> {
		return {};
	}

	// No secret to keep: AniList shows a code on its page and the user pastes it here
	pair(): Promise<Pairing<Session>> {
		let pasted: ReturnType<typeof readCode> = null;
		return Promise.resolve({
			code: '', interval: 1000,
			link: `https://anilist.co/api/v2/oauth/authorize?${form({ client_id: this.store.clientId(), response_type: 'token' })}`,
			paste: text => { pasted = readCode(text); return pasted !== null; },
			check: async () => {
				if (!pasted) return null;
				const { access, lasts } = pasted;
				pasted = null;
				const answer = await this.raw({ url: API, method: 'POST', headers: { Accept: 'application/json', Authorization: `Bearer ${access}` }, contentType: 'application/json', body: JSON.stringify({ query: '{ Viewer { id } }' }) });
				if (this.isLost(answer)) throw new PlayerError('refused', this.name);
				if (!isOk(answer)) throw new PlayerError(answer.status === 429 ? 'limit' : 'unavailable', this.name);
				// It cannot be renewed: after a year, the user connects again
				return { access, refresh: '-', expires: Date.now() + lasts };
			},
		});
	}

	protected renew(): Promise<HttpResponse> {
		return Promise.resolve({ status: 401, headers: {}, json: null });
	}

	// It has no address to give the access back: it is only forgotten here
	disconnect(): Promise<void> {
		this.user = null;
		return Promise.resolve();
	}

	protected override isLost({ status, json }: HttpResponse): boolean {
		return status === 401 || (status === 400 && isObject(json) && toObjects(json['errors']).some(({ message }) => /invalid token/i.test(toText(message))));
	}

	private async query(query: string, variables: Json = {}): Promise<Json> {
		const { json } = await this.call(API, { method: 'POST', contentType: 'application/json', body: JSON.stringify({ query, variables }) });
		const data = isObject(json) ? json['data'] : null;
		if (!isObject(data)) throw new PlayerError('unavailable', this.name);
		return data;
	}

	private async userId(): Promise<number> {
		const { access } = this.session();
		if (this.user?.access === access) return this.user.id;
		const { Viewer: viewer } = await this.query('{ Viewer { id } }');
		const id = isObject(viewer) ? toNumber(viewer['id']) : null;
		if (id === null) throw new PlayerError('unavailable', this.name);
		this.user = { access, id };
		return id;
	}

	async activity(): Promise<string> {
		const { Page: page } = await this.query(NEWEST, { user: await this.userId() });
		const [last] = toObjects(isObject(page) ? page['mediaList'] : null);
		return last ? String(toNumber(last['updatedAt']) ?? '') : '';
	}

	private async entries({ onProgress, isCancelled }: AccountReadingOptions = {}): Promise<Entry[] | null> {
		const user = await this.userId();
		const rows: Json[] = [];
		for (let chunk = 1; ; chunk++) {
			if (isCancelled?.()) return null;
			const { MediaListCollection: part } = await this.query(LIST, { user, chunk });
			const found = toObjects(isObject(part) ? part['lists'] : null).flatMap(({ entries }) => toObjects(entries));
			rows.push(...found);
			onProgress?.(rows.length, rows.length);
			if (found.length === 0 || !isObject(part) || part['hasNextChunk'] !== true) return readAnilist(rows);
		}
	}

	async library(options: AccountReadingOptions = {}): Promise<AccountReading | null> {
		const newest = await this.activity();
		if (options.since && newest === options.since) return { titles: [], newest, isPart: true };
		const list = await this.help.list();
		const entries = await this.entries(options);
		return entries && { titles: animeTitles(entries, list).titles.map(title => ({ ...title, from: this.name })), newest, isPart: false };
	}

	async send(items: Outgoing[], { onProgress, isCancelled, onSent }: SendingOptions = {}): Promise<void> {
		// What is there right now: the number of episodes must never go back
		const now = await this.entries({ isCancelled });
		if (!now) return;
		const entries = new Map(now.map(entry => [entry.id, entry]));
		const known = (id: number): MalEntry | undefined => {
			const entry = entries.get(id);
			return entry && { seen: entry.seen, status: KNOWN[entry.status], score: Math.round((entry.rating ?? 0) * 2) };
		};
		const all = await Promise.all(items.map(({ title }) => this.partsOf(title)));
		const lengths = await this.lengths(all.flat().map(({ id }) => id).filter(id => !entries.get(id)?.total), isCancelled);
		let count = 0;
		for (const item of items) {
			const { title } = item;
			const parts = (await this.partsOf(title)).map(({ id, ids }) => ({ id, ids, total: entries.get(id)?.total || lengths.get(id) || 0 }));
			if (isCancelled?.()) return;
			const changes = malChanges(title, item, parts, title.type === 'Series' ? await this.help.seasons(title.tmdbId) : [], known, season => this.help.seasonRating(title, season));
			let isKnown = parts.length > 0;
			for (const change of changes) if (!await this.save(change, entries.get(change.id))) isKnown = false;
			await onSent?.(isKnown ? { done: [item], unknown: [] } : { done: [], unknown: [item] });
			onProgress?.(++count, items.length);
		}
	}

	// False: this title is no longer there
	private async save({ id, seen, status, score, start, end }: MalChange, before: Entry | undefined): Promise<boolean> {
		// A day nobody knows is said to be unknown: it would be today otherwise. The one that is there stays.
		const days = seen === null ? {} : { ...(before?.start ? {} : { startedAt: fuzzy(start) }), ...(status === 'completed' && !before?.end ? { completedAt: fuzzy(end) } : {}) };
		try {
			await this.query(SAVE, { mediaId: id, ...(status ? { status: NAMES[status] } : {}), ...(seen !== null ? { progress: seen } : {}), ...(score !== null ? { scoreRaw: score * 10 } : {}), ...days });
			return true;
		} catch (error) {
			if (error instanceof PlayerError && error.code === 'missing') return false;
			throw error;
		}
	}

	// How many episodes these titles have, many at once
	private async lengths(ids: number[], isCancelled?: () => boolean): Promise<Map<number, number>> {
		const lengths = new Map<number, number>();
		for (const part of chunks(Array.from(new Set(ids)), SHORT)) {
			if (isCancelled?.()) break;
			const { Page: page } = await this.query(LENGTHS, { ids: part });
			for (const { id, episodes } of toObjects(isObject(page) ? page['media'] : null)) lengths.set(toNumber(id) ?? 0, toNumber(episodes) ?? 0);
		}
		return lengths;
	}
}
