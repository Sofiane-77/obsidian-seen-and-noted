import { isNamed, readEpisodes, readItems, readTopics, readVotes, type Item, type Topic, type Vote, type NotedVotes, type ToldEpisode } from '../domain/dogDie';
import { mediaKey, type Media, type MediaType } from '../domain/media';
import { isImdbId } from './omdb';
import type { HttpGet, HttpResponse } from './tmdb';

// Their API: https://www.doesthedogdie.com/api/3.0. Each user has a key of their own, nothing is shared.
const BASE_URL = 'https://www.doesthedogdie.com/api/v3';
export const DOG_DIE = 'https://www.doesthedogdie.com';
const DAY = 24 * 60 * 60 * 1000;
// Asked again after two weeks. Their terms do not allow more than thirty days, even without a connection.
const FRESH = 14 * DAY;
const KEPT = 30 * DAY;
// Titles are added to the site all the time
const ABSENT = 3 * DAY;
const TITLES = 200;
// Several records can be about one title, some of them empty
const RECORDS = 3;
// Subjects of theirs asked for one of ours: each one is a request
const TOPICS = 3;

export type DogDieErrorCode = 'missing-key' | 'invalid-key' | 'refused' | 'limit' | 'offline' | 'unavailable';
export class DogDieError extends Error {
	constructor(readonly code: DogDieErrorCode) {
		super(`DoesTheDogDie: ${code}`);
	}
}

export interface WantedTitle { type: MediaType; tmdbId: number | null; imdbId: string; titles: string[]; year: number | null }
// told: read in a note, which has the subjects and not the votes
export interface TitleVotes { id: number; name: string; year: number | null; votes: Vote[]; checkedOn: number; told?: NotedVotes['told'] }

// [topic, yes, no]: the names are written once for all the titles
interface SavedTitle { at: number; id: number; name: string; year: number | null; votes: [number, number, number][] }
interface Saved { titles: Record<string, SavedTitle>; names: Record<string, string>; topics: { at: number; list: Topic[] } | null }
export interface DogDieStore { read: () => Promise<unknown>; write: (data: unknown) => Promise<unknown>; remove: () => Promise<void> }

const nothing = (): Saved => ({ titles: {}, names: {}, topics: null });
function readSaved(value: unknown): Saved {
	const data = (typeof value === 'object' && value !== null ? value : {}) as Partial<Saved>;
	const isWell = typeof data.titles === 'object' && data.titles !== null && typeof data.names === 'object' && data.names !== null;
	return isWell ? { titles: { ...data.titles }, names: { ...data.names }, topics: Array.isArray(data.topics?.list) ? data.topics : null } : nothing();
}

// Their names are mostly English or original ones: the title of the user comes last
export const wantedTitle = ({ type, tmdbId, imdbId, title, originalTitle, latinTitle, aliases, year }: Media): WantedTitle =>
	({ type, tmdbId, imdbId, year, titles: Array.from(new Set([latinTitle, originalTitle, ...aliases, title])).filter(Boolean) });

export const dogDieKey = ({ type, tmdbId, titles, year }: WantedTitle) => tmdbId !== null ? mediaKey(type, tmdbId) : `${type}-${titles[0] ?? ''}-${year ?? ''}`;

export class DogDieClient {
	private saved: Saved = nothing();
	private isLoaded: Promise<void> | null = null;
	private readonly asked = new Map<string, Promise<TitleVotes | null>>();
	private restsUntil = 0;
	// Until Obsidian is closed
	private readonly told = new Map<string, unknown>();

	constructor(private readonly get: HttpGet, private readonly store: DogDieStore, private readonly key: () => string, private readonly chosen: () => Record<string, number>, private readonly now = () => Date.now()) {}

	load(): Promise<void> {
		return this.isLoaded ??= this.store.read().catch(() => null).then(value => {
			this.saved = readSaved(value);
			const before = Object.keys(this.saved.titles).length;
			this.clean();
			// Too old to be kept, on the disk too
			if (Object.keys(this.saved.titles).length < before) void this.save();
		});
	}

	private clean(): void {
		const { titles, topics } = this.saved;
		const now = this.now();
		const kept = Object.entries(titles).filter(([, title]) => Array.isArray(title?.votes) && title.at <= now && now - title.at < KEPT).sort(([, a], [, b]) => b.at - a.at).slice(0, TITLES);
		this.saved.titles = Object.fromEntries(kept);
		const used = new Set(kept.flatMap(([, title]) => title.votes.map(([id]) => String(id))));
		this.saved.names = Object.fromEntries(Object.entries(this.saved.names).filter(([id]) => used.has(id)));
		if (topics && !(topics.at <= now && now - topics.at < KEPT)) this.saved.topics = null;
	}

	private async save(): Promise<void> {
		this.clean();
		// Without the file, the same is asked again the next time
		await this.store.write(this.saved).catch(() => false);
	}

	async forget(): Promise<void> {
		this.saved = nothing();
		this.asked.clear();
		this.told.clear();
		this.restsUntil = 0;
		await this.store.remove().catch(() => {});
	}

	private recall(key: string): TitleVotes | null | undefined {
		const title = this.saved.titles[key];
		if (!title || this.now() - title.at >= KEPT) return undefined;
		// Another page was chosen since
		const chosen = this.chosen()[key];
		if (chosen !== undefined && chosen !== title.id) return undefined;
		if (title.id === 0) return null;
		return { id: title.id, name: title.name, year: title.year, checkedOn: title.at, votes: title.votes.map(([id, yes, no]) => ({ id, name: this.saved.names[id] ?? '', yes, no })) };
	}

	// What is known already, without asking anything
	known(title: WantedTitle): TitleVotes | null {
		return this.recall(dogDieKey(title)) ?? null;
	}

	// null: they do not have it, or nobody voted
	async votes(title: WantedTitle, isAgain = false): Promise<TitleVotes | null> {
		if (!this.key().trim()) throw new DogDieError('missing-key');
		await this.load();
		const key = dogDieKey(title);
		const known = this.recall(key);
		const age = this.now() - (this.saved.titles[key]?.at ?? 0);
		if (!isAgain && known !== undefined && age < (known === null ? ABSENT : FRESH)) return known;
		const asked = this.asked.get(key) ?? this.find(title, key).finally(() => this.asked.delete(key));
		this.asked.set(key, asked);
		try {
			return await asked;
		} catch (error) {
			// Old votes with their date say more than an error
			if (!isAgain && known) return known;
			throw error;
		}
	}

	private async find(title: WantedTitle, key: string): Promise<TitleVotes | null> {
		const chosen = this.chosen()[key];
		const found = chosen === 0 ? null : chosen !== undefined ? await this.record(chosen) : await this.search(title);
		const at = this.now();
		if (this.key().trim()) {
			this.saved.titles[key] = found ? { at, id: found.item.id, name: found.item.name, year: found.item.year, votes: found.votes.map(({ id, yes, no }) => [id, yes, no]) } : { at, id: 0, name: '', year: null, votes: [] };
			found?.votes.forEach(({ id, name }) => { this.saved.names[id] = name; });
			await this.save();
		}
		return found && { id: found.item.id, name: found.item.name, year: found.item.year, votes: found.votes, checkedOn: at };
	}

	// The IMDb number names one title. A film and a show can share the one of TMDB, and a name can be anything.
	private async search(title: WantedTitle): Promise<{ item: Item; votes: Vote[] } | null> {
		const { type, tmdbId, imdbId, titles, year } = title;
		const isType = (item: Item) => item.type === type;
		const isNear = (item: Item) => item.year === null || year === null || Math.abs(item.year - year) <= 1;
		const names = Array.from(new Set(titles.filter(Boolean)));
		const ways: [URLSearchParams, (item: Item) => boolean][] = [
			...(isImdbId(imdbId) ? [[new URLSearchParams({ imdb: imdbId }), (item: Item) => item.imdbId === imdbId && (item.type === null || isType(item))] as [URLSearchParams, (item: Item) => boolean]] : []),
			...(names[0] && year !== null ? [[new URLSearchParams({ q: names[0] }), (item: Item) => (item.tmdbId !== null && tmdbId !== null ? item.tmdbId === tmdbId && isType(item) && isNear(item) : isNamed(item, { type, year, titles: names })) && (!item.imdbId || !imdbId || item.imdbId === imdbId)] as [URLSearchParams, (item: Item) => boolean]] : []),
			// The right one, but it takes them four seconds
			...(tmdbId !== null ? [[new URLSearchParams({ tmdb: String(tmdbId) }), (item: Item) => isType(item) && isNear(item) && (!item.imdbId || !imdbId || item.imdbId === imdbId)] as [URLSearchParams, (item: Item) => boolean]] : []),
		];
		const seen = new Set<number>();
		for (const [query, accepts] of ways) {
			const items = readItems(await this.request(`/items?${query}`)).filter(item => accepts(item) && !seen.has(item.id)).slice(0, RECORDS);
			const records: { item: Item; votes: Vote[] }[] = [];
			for (const item of items) {
				seen.add(item.id);
				const record = await this.record(item.id);
				if (record && record.votes.length > 0) records.push(record);
			}
			const best = records.sort((a, b) => b.votes.length - a.votes.length)[0];
			if (best) return best;
		}
		return null;
	}

	private async record(id: number): Promise<{ item: Item; votes: Vote[] } | null> {
		const json = await this.request(`/items/${id}`);
		if (json === null) return null;
		const votes = readVotes(json);
		const item = readItems([json])[0];
		if (!votes || !item) throw new DogDieError('unavailable');
		return { item, votes };
	}

	// Where in a show. Only when it is asked for: the votes of a title come without it.
	async episodes(id: number, topics: readonly number[]): Promise<ToldEpisode[]> {
		const answers = await Promise.all(topics.slice(0, TOPICS).map(async topic => {
			const path = `/items/${id}/ratings?topicId=${topic}`;
			const answer = this.told.get(path) ?? await this.request(path) ?? [];
			this.told.set(path, answer);
			return answer;
		}));
		return readEpisodes(answers.flat());
	}

	// All their subjects, to choose from
	async topics(): Promise<Topic[]> {
		await this.load();
		if (this.saved.topics && this.now() - this.saved.topics.at < KEPT) return this.saved.topics.list;
		const list = readTopics(await this.request('/topics'));
		if (list.length === 0) throw new DogDieError('unavailable');
		this.saved.topics = { at: this.now(), list };
		await this.save();
		return list;
	}

	async checkKey(): Promise<void> {
		this.restsUntil = 0;
		await this.request('/itemtypes');
	}

	// The key goes in a header and errors never carry it. null: no such thing.
	private async request(path: string): Promise<unknown> {
		const key = this.key().trim();
		if (!key) throw new DogDieError('missing-key');
		if (this.now() < this.restsUntil) throw new DogDieError('limit');
		let response: HttpResponse;
		try {
			response = await this.get(`${BASE_URL}${path}`, { 'X-API-KEY': key, Accept: 'application/json' });
		} catch {
			throw new DogDieError('offline');
		}
		const headers = new Map(Object.entries(response.headers ?? {}).map(([name, value]) => [name.toLowerCase(), Number(value)]));
		const { status } = response;
		if (status === 429) {
			this.restsUntil = this.now() + Math.max(1, headers.get('retry-after') || 60) * 1000;
			throw new DogDieError('limit');
		}
		// The last one of this minute was just used
		if (headers.get('x-ratelimit-remaining-minute') === 0) this.restsUntil = this.now() + 60_000;
		if (status === 401) throw new DogDieError('invalid-key');
		if (status === 403) throw new DogDieError('refused');
		if (status === 404) return null;
		if (status < 200 || status >= 300 || typeof response.json !== 'object' || response.json === null) throw new DogDieError('unavailable');
		return response.json;
	}
}
