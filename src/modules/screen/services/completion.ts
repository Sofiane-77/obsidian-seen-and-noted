import { markOf } from '../domain/history';
import type { Media } from '../domain/media';
import { StoppedError } from '../../../core/http';
import type { ScreenModule } from '../module';

// What the plugin completes by itself in a note that was just added is not a change of the user: the addition can still be undone.
export class Completion {
	// The notes added since Obsidian is open, and what they contained
	private readonly addedNotes = new Map<string, { mark: string }>();
	private writing: Promise<unknown> = Promise.resolve();

	constructor(private readonly plugin: ScreenModule) {}

	// A note that was just made. Its mark changes with what is completed in it.
	added(path: string, step: { mark: string }): void {
		this.addedNotes.set(path, step);
	}

	write<T>({ path }: Pick<Media, 'path'>, write: () => Promise<T>): Promise<T> {
		const { plugin } = this;
		if (plugin.stopped.aborted) return Promise.reject(new StoppedError());
		const read = async () => {
			const file = plugin.library.notes.file({ path });
			return file ? markOf(await plugin.app.vault.read(file)) : '';
		};
		const next = plugin.track(this.writing.then(async () => {
			// Its turn comes after the stop
			plugin.dropIfStopped();
			const step = this.addedNotes.get(path);
			const isUntouched = step !== undefined && await read() === step.mark;
			const result = await write();
			if (isUntouched) {
				step.mark = await read();
				if (plugin.shows('history')) await plugin.history.trim();
			}
			return result;
		}));
		this.writing = next.catch(() => {});
		return next;
	}
}
