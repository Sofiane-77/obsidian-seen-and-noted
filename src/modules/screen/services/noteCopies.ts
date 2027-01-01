import type { Vault } from 'obsidian';
import { isCutShort, type Before } from '../domain/cutShort';
import { Journal } from './journal';

interface Copy extends Before { id: number; path: string; at: number }
export interface CopyLine { copy?: Copy; done?: number }

// A journal that is written before each note anyway, with its line: the copy leaves with it
export interface Beside { journal: Journal; line: object }

// A note written long after its copy was made is someone else's work, even if it is empty
const WRITE_TIME = 60_000;
const REMOVED_AFTER = 1000;
// Obsidian writes one file at a time: one trip to the disk for the copies of several notes
const AT_ONCE = 20;

// The copies of the notes whose writing was not seen to its end
function unfinished(lines: CopyLine[] = []): Copy[] {
	const copies = new Map<number, Copy>();
	for (const { copy, done } of lines) {
		if (copy) copies.set(copy.id, copy);
		else if (done) copies.delete(done);
	}
	return Array.from(copies.values());
}

// Obsidian empties a note before it fills it: closed in between, even the usual way, it leaves the note empty. The text
// of each note is kept on the disk while the note is being written. Found at the next start, it goes back in its note.
export class NoteCopies {
	private readonly journal: Journal;
	private recovering: Promise<string[]> | null = null;
	// The file has copies: the next one is added to them
	private isOpen = false;
	// A note could not be repaired: its copy must stay
	private isHeld = false;
	private isStopped = false;
	private running = 0;
	private last = 0;
	private timer = 0;
	// Notes that are written soon, and the copies already made for them
	private soon: string[] = [];
	private readonly early = new Map<string, Copy>();

	// operation: the journal where an operation on several notes puts its copies
	// track: a write goes on after the one who asked for it has stopped
	constructor(private readonly vault: Vault, path: string, private readonly operation: Journal, private readonly track: <T>(work: Promise<T>) => Promise<T>) {
		this.journal = new Journal(vault.adapter, path);
	}

	// The properties of these notes are about to change, in this order
	foresee(paths: string[]): void {
		this.soon = paths;
	}

	async during<T>(path: string, before: Before, write: () => Promise<T>, beside?: Beside): Promise<T> {
		await this.recover();
		this.running++;
		window.clearTimeout(this.timer);
		const early = this.early.get(path);
		this.early.delete(path);
		const isReady = !beside && early !== undefined && before.next === undefined && early.text === before.text && Date.now() - early.at < WRITE_TIME / 2;
		// The note says something else now: that copy must not come back
		if (early && !isReady) this.journal.later({ done: early.id });
		const copy = isReady ? early : this.copyOf(path, before);
		const journal = beside?.journal ?? this.journal;
		try {
			// A disk that refuses the copy does not stop the user
			if (!isReady) await (beside ? journal.add({ ...beside.line, copy }) : this.keep(copy)).catch(error => console.warn('Seen & Noted: a note is written without a copy', error));
			const result = await write();
			journal.later({ done: copy.id });
			return result;
		} catch (error) {
			// A full disk empties a note too
			await this.repair(copy).then(() => journal.later({ done: copy.id }), () => this.hold(copy));
			throw error;
		} finally {
			this.running--;
			this.rest();
		}
	}

	// The notes that were cut when Obsidian closed. Once, before anything else is written.
	recover(): Promise<string[]> {
		return this.recovering ??= this.recoverNow();
	}

	// The module leaves: nothing waits any more
	stop(): void {
		this.isStopped = true;
		this.rest();
	}

	private copyOf(path: string, before: Before): Copy {
		return { id: ++this.last, path, at: Date.now(), ...before };
	}

	private async keep(copy: Copy): Promise<void> {
		const early = await this.copiesAfter(copy.path);
		const lines = [copy, ...early].map(copy => ({ copy }));
		if (this.isOpen) await this.journal.add(...lines);
		else {
			this.isOpen = true;
			try {
				await this.journal.start({ date: new Date(copy.at).toISOString(), isMore: false }, lines);
			} catch (error) {
				this.isOpen = false;
				throw error;
			}
		}
		// Only once they are on the disk
		for (const copy of early) this.early.set(copy.path, copy);
	}

	private async copiesAfter(path: string): Promise<Copy[]> {
		const place = this.soon.indexOf(path);
		if (place < 0) return [];
		const files = this.soon.slice(place + 1, place + AT_ONCE).filter(next => next !== path && !this.early.has(next)).map(next => this.vault.getFileByPath(next)).filter(file => file !== null);
		return Promise.all(files.map(async file => this.copyOf(file.path, { text: await this.vault.cachedRead(file) })));
	}

	// Its journal goes away with its operation, this file stays
	private async hold(copy: Copy): Promise<void> {
		await this.keep(copy).catch(error => console.warn('Seen & Noted: a note is not repaired and has no copy', error));
		this.isHeld = true;
	}

	private rest(): void {
		window.clearTimeout(this.timer);
		if (this.running > 0 || !this.isOpen) return;
		if (this.isStopped) this.close();
		else this.timer = window.setTimeout(() => this.close(), REMOVED_AFTER);
	}

	private close(): void {
		this.soon = [];
		for (const { id } of this.early.values()) this.journal.later({ done: id });
		this.early.clear();
		if (this.isHeld) return;
		this.isOpen = false;
		void this.track(this.journal.remove()).catch(error => console.warn('Seen & Noted: the copies of notes stay', error));
	}

	private async recoverNow(): Promise<string[]> {
		const back = new Set<string>();
		try {
			const own = await this.journal.read<CopyLine>();
			this.isOpen = own !== null;
			const copies = [...unfinished(own?.lines), ...unfinished((await this.operation.read<CopyLine>())?.lines)];
			this.last = Math.max(0, ...copies.map(({ id }) => id));
			// The last one of a note is the closest to what it was
			for (const copy of copies.sort((a, b) => b.id - a.id)) {
				try {
					if (await this.repair(copy)) back.add(copy.path);
				} catch (error) {
					console.warn('Seen & Noted: a note is not repaired yet', copy.path, error);
					await this.hold(copy);
				}
			}
			if (this.isOpen && !this.isHeld) {
				this.isOpen = false;
				await this.journal.remove();
			}
		} catch (error) {
			// Nothing may be written over what could not be read
			this.isOpen = this.isHeld = true;
			console.warn('Seen & Noted: the copies of notes cannot be used', error);
		}
		return Array.from(back);
	}

	// False: the note is whole, or is not the one that was being written any more
	private async repair(copy: Copy): Promise<boolean> {
		const file = this.vault.getFileByPath(copy.path);
		if (!file || file.stat.mtime > copy.at + WRITE_TIME || !isCutShort(await this.vault.read(file), copy)) return false;
		let isBack = false;
		await this.vault.process(file, now => {
			isBack = isCutShort(now, copy);
			return isBack ? copy.text : now;
		});
		return isBack;
	}
}
