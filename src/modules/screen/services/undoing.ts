import { Notice } from 'obsidian';
import { t } from '../i18n';
import { readMerge, undoMerge } from './merger';
import { notBack } from './takeBack';
import type { ScreenModule } from '../module';

// Takes back the last thing done, wherever its way back is kept
export class Undoing {
	constructor(private readonly plugin: ScreenModule) {}

	async undo(): Promise<void> {
		const last = this.plugin.changes.last() ?? await this.plugin.history.last();
		const bulk = await this.plugin.library.notes.bulkDate();
		// Kept in a file: still there after Obsidian was closed
		const merge = await readMerge(this.plugin);
		if (last && last.at > bulk && last.at >= (merge?.at ?? 0)) return this.plugin.changes.undo(last);
		if (merge && merge.at > bulk) {
			await this.plugin.run(async () => {
				const isDone = await undoMerge(this.plugin, merge);
				new Notice(isDone ? t('mergeUndone', { title: merge.title }) : t('undoTooLate', { name: merge.title }));
			});
			return;
		}
		await this.undoBulk();
	}

	// The last import or update of many notes. at: an older one whose undo is not over.
	async undoBulk(at?: number): Promise<void> {
		let hasFailed = false;
		const count = await this.plugin.bulkRunner.exclusive(({ update, isCancelled }) => this.plugin.library.notes.undo(update, isCancelled, failed => {
			hasFailed = true;
			new Notice(notBack(failed, error => this.plugin.describeError(error)).message, 15_000);
		}, at));
		if (count !== null && (count > 0 || !hasFailed)) new Notice(count > 0 ? t('undone', { count }) : t('nothingToUndo'));
	}
}
