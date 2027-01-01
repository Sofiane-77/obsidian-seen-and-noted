import type { DataAdapter } from 'obsidian';
import { isObject } from '../domain/json';

export interface Opening {
	// When the operation began: its way back is saved under the same date
	date: string;
	// It goes on with the one before
	isMore: boolean;
}

// The way back of the operation that is running, one line added before each write. Obsidian can be closed at any
// moment: a line cut in the middle is the one of a write that never happened. Each line starts on a new one, so that
// what a full disk left of a line does not take the next one with it.
export class Journal {
	private queue: Promise<unknown> = Promise.resolve();
	private waiting: string[] = [];
	private next: Promise<void> | null = null;

	constructor(private readonly adapter: DataAdapter, readonly path: string) {}

	start(opening: Opening, lines: object[] = []): Promise<void> {
		return this.inTurn(() => this.adapter.write(this.path, [opening, ...lines].map(line => JSON.stringify(line)).join('\n')));
	}

	// Several notes are written at once: the lines asked while one is being added leave together
	add(...lines: object[]): Promise<void> {
		lines.forEach(line => this.later(line));
		return this.next ??= this.inTurn(() => {
			this.next = null;
			return this.adapter.append(this.path, this.waiting.splice(0).join(''));
		});
	}

	// Leaves with the next line: nothing is written for it alone
	later(line: object): void {
		this.waiting.push(`\n${JSON.stringify(line)}`);
	}

	// Null: there is none, or nothing of it can be used
	read<T>(): Promise<{ opening: Opening; lines: T[] } | null> {
		return this.inTurn(async () => {
			if (!await this.adapter.exists(this.path)) return null;
			const [opening, ...lines]: unknown[] = (await this.adapter.read(this.path)).split('\n').flatMap(line => {
				try {
					const value: unknown = JSON.parse(line);
					return isObject(value) ? [value] : [];
				} catch {
					return [];
				}
			});
			return typeof (opening as Partial<Opening> | undefined)?.date === 'string' ? { opening: opening as Opening, lines: lines as T[] } : null;
		});
	}

	remove(): Promise<void> {
		return this.inTurn(async () => {
			if (await this.adapter.exists(this.path)) await this.adapter.remove(this.path);
		});
	}

	// One at a time: lines must not mix
	private inTurn<T>(task: () => Promise<T>): Promise<T> {
		const result = this.queue.then(task);
		this.queue = result.catch(() => {});
		return result;
	}
}
