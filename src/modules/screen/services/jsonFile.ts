import type { DataAdapter } from 'obsidian';
import { keepCopy } from '../../../core/damagedCopy';

// A file that could not be read. copy: where it was kept. Null: it could not be, so the file is left as it is.
export interface Unreadable { name: string; copy: string | null }

interface Found<T> {
	value: T | null;
	// Unreadable and without a copy: nothing may be written over it
	isHeld?: boolean;
}

// One of the files of the plugin. What cannot be read is copied next to it before anything is written over it.
export class JsonFile<T> {
	private queue: Promise<unknown> = Promise.resolve();
	private isTold = false;
	private spare: string | null = null;

	// isValid: what it must hold. Anything else is as unreadable as a half written file.
	// track: a write goes on after the one who asked for it has stopped.
	constructor(private readonly adapter: DataAdapter, readonly path: string, private readonly isValid: (value: unknown) => boolean, private readonly report: (found: Unreadable) => void = () => {},
		private readonly track: <R>(work: Promise<R>) => Promise<R> = work => work) {}

	// For a file whose loss would be felt: a copy is written first. Obsidian closed while the file is being written
	// leaves one of the two whole.
	withSpare(): this {
		this.spare = this.path.replace(/\.json$/, '-next.json');
		return this;
	}

	// Null: there is no file or it cannot be used
	read(): Promise<T | null> {
		return this.inTurn(async () => (await this.inspect()).value);
	}

	// False: the file cannot be read nor copied, so nothing would be written
	canWrite(): Promise<boolean> {
		return this.inTurn(async () => !(await this.inspect()).isHeld);
	}

	// False: nothing was written, to keep a file that cannot be read
	write(value: T): Promise<boolean> {
		return this.track(this.inTurn(async () => {
			if ((await this.inspect()).isHeld) return false;
			const text = JSON.stringify(value);
			if (this.spare) await this.adapter.write(this.spare, text);
			await this.adapter.write(this.path, text);
			await this.removeSpare();
			return true;
		}));
	}

	// Asked by the user or once its content was used
	remove(): Promise<void> {
		return this.track(this.inTurn(async () => {
			// First: it must not bring back what was just removed
			await this.removeSpare();
			if (await this.adapter.exists(this.path)) await this.adapter.remove(this.path);
		}));
	}

	// One at a time: a file being written must not look damaged
	private inTurn<R>(task: () => Promise<R>): Promise<R> {
		const result = this.queue.then(task);
		this.queue = result.catch(() => {});
		return result;
	}

	private async inspect(): Promise<Found<T>> {
		if (!await this.adapter.exists(this.path)) return { value: null };
		let data: ArrayBuffer;
		try {
			data = await this.adapter.readBinary(this.path);
		} catch {
			return this.hold();
		}
		const text = new TextDecoder().decode(data).trim();
		// Nothing to lose. An older copy is worth more.
		if (!text) return this.recover();
		const value = this.parse(text);
		if (value !== null) {
			this.isTold = false;
			return { value };
		}
		return await this.keep(data) ? this.recover() : this.hold();
	}

	// Null: not what the file must hold
	private parse(text: string): T | null {
		try {
			const value: unknown = JSON.parse(text);
			return this.isValid(value) ? value as T : null;
		} catch {
			return null;
		}
	}

	// The writing of the file was cut: the spare holds what was being written
	private async recover(): Promise<Found<T>> {
		if (!this.spare || !await this.adapter.exists(this.spare)) return { value: null };
		const text = await this.adapter.read(this.spare);
		const value = this.parse(text);
		if (value !== null) await this.adapter.write(this.path, text);
		return { value };
	}

	private async removeSpare(): Promise<void> {
		if (this.spare && await this.adapter.exists(this.spare)) await this.adapter.remove(this.spare);
	}

	// True once it is kept next to the file
	private async keep(data: ArrayBuffer): Promise<boolean> {
		const kept = await keepCopy(this.adapter, this.path, data);
		if (kept?.isNew) this.tell(kept.copy);
		return kept !== null;
	}

	private hold(): Found<T> {
		if (!this.isTold) this.tell(null);
		this.isTold = true;
		return { value: null, isHeld: true };
	}

	private tell(copy: string | null): void {
		this.report({ name: this.path.split('/').pop() ?? this.path, copy });
	}
}
