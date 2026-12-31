import { isTooOld, toForget, type Kept } from '../domain/offline';

// The sheets already opened, kept on this device and out of the vault: nothing to sync, nothing among the notes.
const NAME = 'seen-and-noted-offline';
const STORE = 'answers';

interface Saved extends Kept { data: unknown }

export interface Keeper {
	isOn: () => boolean;
	has: (key: string) => Promise<boolean>;
	get: (key: string) => Promise<{ at: number; data: unknown } | null>;
	put: (key: string, data: unknown, isMain: boolean) => Promise<void>;
}

const ended = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
	request.addEventListener('success', () => resolve(request.result));
	request.addEventListener('error', () => reject(request.error ?? new Error('IndexedDB')));
});

export class OfflineSheets implements Keeper {
	private opening: Promise<IDBDatabase> | null = null;
	private known: Map<string, Kept> | null = null;

	constructor(readonly isOn: () => boolean, private readonly size: () => number) {}

	private open(): Promise<IDBDatabase> {
		if (this.opening) return this.opening;
		const request = window.indexedDB.open(NAME, 1);
		request.addEventListener('upgradeneeded', () => { request.result.createObjectStore(STORE, { keyPath: 'key' }); });
		const opening = ended(request);
		this.opening = opening;
		// It can work the next time
		opening.catch(() => { if (this.opening === opening) this.opening = null; });
		return opening;
	}

	private async run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
		return ended(action((await this.open()).transaction(STORE, mode).objectStore(STORE)));
	}

	private async index(): Promise<Map<string, Kept>> {
		if (this.known) return this.known;
		const all = await this.run('readonly', store => store.getAll() as IDBRequest<Saved[]>);
		return this.known ??= new Map(all.map(({ key, at, isMain }) => [key, { key, at, isMain }]));
	}

	async has(key: string): Promise<boolean> {
		try {
			const kept = this.isOn() ? (await this.index()).get(key) : undefined;
			return kept !== undefined && !isTooOld(kept.at, Date.now());
		} catch {
			return false;
		}
	}

	async get(key: string): Promise<{ at: number; data: unknown } | null> {
		if (!await this.has(key)) return null;
		try {
			const saved = await this.run('readonly', store => store.get(key) as IDBRequest<Saved | undefined>);
			return saved ? { at: saved.at, data: saved.data } : null;
		} catch {
			return null;
		}
	}

	// A full disk or a private window: the sheet works all the same
	async put(key: string, data: unknown, isMain: boolean): Promise<void> {
		if (!this.isOn()) return;
		try {
			const known = await this.index();
			const at = Date.now();
			await this.run('readwrite', store => store.put({ key, at, isMain, data } satisfies Saved));
			known.set(key, { key, at, isMain });
			await this.trim();
		} catch (error) {
			console.warn('Seen & Noted: this sheet is not kept for later', error);
		}
	}

	async trim(): Promise<void> {
		const known = await this.index();
		for (const key of toForget(Array.from(known.values()), this.size(), Date.now())) {
			await this.run('readwrite', store => store.delete(key));
			known.delete(key);
		}
	}

	async count(): Promise<number> {
		return Array.from((await this.index()).values()).filter(({ isMain }) => isMain).length;
	}

	async clear(): Promise<void> {
		await this.run('readwrite', store => store.clear());
		this.known = new Map();
	}

	close(): void {
		void this.opening?.then(database => database.close(), () => {});
	}
}
