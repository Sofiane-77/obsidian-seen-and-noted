import { Notice } from 'obsidian';
import { failedTitles } from '../domain/failures';
import { type Media } from '../domain/media';
import { type Frontmatter } from '../domain/frontmatter';
import { t } from '../i18n';
import { type UndoEntry } from './noteStore';
import { JsonFile } from './jsonFile';
import { runPool } from '../../../core/pool';
import { StoppedError } from '../../../core/http';
import type { ScreenModule } from '../module';

export interface Progress {
	update: (done: number, total: number) => void;
	isCancelled: () => boolean;
}

// The long changes of many titles: one at a time, stoppable, with their way back and their failures
export class BulkRunner {
	constructor(private readonly plugin: ScreenModule) {}

	private isWorking = false;

	isBusy(): boolean {
		return this.isWorking;
	}

	// Changes many notes, with progress and undo. Returns the number of changed notes.
	async bulk(items: Media[], size: number, changesFor: (media: Media) => Promise<Frontmatter | ((current: Frontmatter) => Frontmatter)>, onDone: (entries: UndoEntry[]) => void = () => {}): Promise<number | null> {
		return this.bulkEntries(items, size, async media => this.plugin.library.notes.update(media, await changesFor(media), true), onDone);
	}

	async bulkEntries(items: Media[], size: number, change: (media: Media) => Promise<UndoEntry | null>, onDone: (entries: UndoEntry[]) => void = () => {}): Promise<number | null> {
		return this.exclusive(async progress => {
			if (!await this.canBeUndone(this.plugin.library.notes.undoFile)) return null;
			return this.plugin.library.notes.journaled(() => this.changeEach(items, size, change, onDone, progress));
		});
	}

	private async changeEach(items: Media[], size: number, change: (media: Media) => Promise<UndoEntry | null>, onDone: (entries: UndoEntry[]) => void, progress: Progress): Promise<number> {
		const entries: UndoEntry[] = [];
		let done = 0;
		const { failed } = await runPool(items, size, async media => {
			try {
				const entry = await change(media);
				if (entry) entries.push(entry);
			} finally {
				progress.update(++done, items.length);
			}
		}, progress.isCancelled);
		if (!await this.plugin.library.notes.saveUndo(entries)) this.sayNoWayBack();
		this.reportFailures(failed);
		onDone(entries);
		return entries.length;
	}

	// By hand, on the titles chosen in the library: one button takes it all back
	async changeMany(items: Media[], label: (count: number) => string, change: (media: Media) => Promise<unknown>, after?: () => Promise<void>): Promise<void> {
		await this.exclusive(({ update, isCancelled }) => this.together(label, async () => {
			const failed: { item: Media; error: unknown }[] = [];
			let done = 0;
			for (const item of items) {
				if (isCancelled()) break;
				await change({ ...item, inBatch: true }).catch((error: unknown) => { failed.push({ item, error }); });
				update(++done, items.length);
			}
			await after?.();
			this.reportFailures(failed);
		}));
	}

	// Many changes made by hand, undone together. Noted ahead until the history has them.
	together(label: (count: number) => string, action: () => Promise<void>): Promise<void> {
		return this.plugin.library.notes.journaled(async () => {
			await this.plugin.changes.together(label, action);
			await this.plugin.history.flush();
		});
	}

	// A change of many notes is not started if its way back cannot be kept. Said each time it is asked.
	async canBeUndone(file: JsonFile<unknown>): Promise<boolean> {
		if (await file.canWrite()) return true;
		new Notice(t('noWayBack', { path: file.path }), 20_000);
		return false;
	}

	sayNoWayBack(): void {
		new Notice(t('undoNotSaved'), 20_000);
	}

	// Two bulk changes at once would mix up their undo
	exclusive<T>(task: (progress: Progress) => Promise<T>): Promise<T | null> {
		return this.plugin.track(this.alone(task));
	}

	private async alone<T>(task: (progress: Progress) => Promise<T>): Promise<T | null> {
		if (this.isWorking) {
			new Notice(t('busy'));
			return null;
		}
		this.isWorking = true;
		const notice = this.plugin.keep(new Notice('…', 0));
		let isStopped = false;
		const text = createSpan();
		const stop = createEl('button', { text: t('stop'), attr: { type: 'button' } });
		stop.addEventListener('click', () => { isStopped = true; stop.disabled = true; });
		try {
			return await task({
				update: (done, total) => {
					text.setText(t('progress', { done, total }));
					if (text.isConnected) return;
					notice.messageEl.addClass('seen-and-noted-message');
					notice.setMessage(createFragment(fragment => fragment.createDiv({ cls: 'seen-and-noted-notice' }).append(text, stop)));
				},
				isCancelled: () => isStopped || this.plugin.stopped.aborted,
			});
		} catch (error) {
			if (!(error instanceof StoppedError)) new Notice(this.plugin.describeError(error));
			return null;
		} finally {
			this.isWorking = false;
			notice.hide();
		}
	}

	reportFailures(all: { item: Media; error: unknown }[]): void {
		const failed = all.filter(({ error }) => !(error instanceof StoppedError));
		if (failed.length === 0) return;
		new Notice(t('failed', { count: failed.length, titles: failedTitles(failed.map(({ item, error }) => ({ title: item.title, reason: this.plugin.describeError(error) }))) }), 15000);
	}
}
