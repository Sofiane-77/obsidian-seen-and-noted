import type { Change } from './changes';
import { kept, markOf, readHistory, unpackEntry, withRenamed, type HistoryItem, type Step } from '../domain/history';
import { isRefused } from '../domain/refused';
import type { JsonFile } from './jsonFile';
import type { UndoEntry } from './noteStore';
import type { ScreenModule } from '../module';
import { readMerge, undoMerge, type MergerNeeds } from './merger';
import { notBack, takeBack } from './takeBack';

type HistoryNeeds = MergerNeeds & Pick<ScreenModule, 'pictures' | 'settings' | 'shows' | 'stopped' | 'titles' | 'track' | 'userFields'>;

export type PastChange = HistoryItem<UndoEntry>;
export type PastStep = Step<UndoEntry>;

const SAVED_AFTER = 1000;

// The notes that a step writes in
function pathsOf(step: PastStep): (string | undefined)[] {
	if (step.kind === 'note') return [step.entry.path, step.entry.oldPath];
	return step.kind === 'added' || step.kind === 'deleted' ? [step.path] : [];
}

// Its memory is a file of the plugin, only while the feature is on
export class History {
	private items: PastChange[] | null = null;
	private queue: Promise<unknown> = Promise.resolve();
	private timer = 0;
	// Their note is back but not yet the lines written in the daily note
	private readonly halfway = new WeakSet<PastStep>();

	constructor(private readonly plugin: HistoryNeeds, private readonly file: JsonFile<unknown>) {}

	// Changes asked while the file is read are in it
	load(): Promise<PastChange[]> {
		return this.inTurn(items => items);
	}

	// One after the other, in the order they were asked
	private inTurn<T>(task: (items: PastChange[]) => T | Promise<T>): Promise<T> {
		const result = this.queue.then(async () => task(this.items ??= await this.read()));
		this.queue = result.catch(() => {});
		return result;
	}

	// Null: nothing changes
	private change(next: (items: PastChange[]) => PastChange[] | null): Promise<void> {
		return this.inTurn(items => {
			const changed = next(items);
			if (changed) this.set(changed);
		});
	}

	private async read(): Promise<PastChange[]> {
		// Unreadable: start again, a copy was kept
		return readHistory<UndoEntry>(await this.file.read());
	}

	add({ id, at, label, name, undone, path, steps = [] }: Change): Promise<void> {
		if (!this.plugin.shows('history')) return Promise.resolve();
		return this.change(items => [...items, { id, at, label, name, undone, path, steps }]);
	}

	private set(items: PastChange[]): void {
		this.items = kept(items, this.plugin.settings.historySize);
		window.clearTimeout(this.timer);
		// After a stop, written at once: the next module reads this file when this is done
		if (this.plugin.stopped.aborted) void this.plugin.track(this.save());
		else this.timer = window.setTimeout(() => void this.save(), SAVED_AFTER);
		this.plugin.library.trigger('history');
	}

	private async save(): Promise<void> {
		this.timer = 0;
		await this.file.write({ version: 1, items: this.items ?? [] }).catch(error => console.warn('Seen & Noted: the history is not saved', error));
	}

	// Its size or one of its marks changed
	trim(): Promise<void> {
		return this.change(items => items);
	}

	// Saves what was asked until now, without waiting
	async flush(): Promise<void> {
		await this.queue;
		await this.stop();
	}

	// Saves what was waiting
	async stop(): Promise<void> {
		if (!this.timer) return;
		window.clearTimeout(this.timer);
		await this.save();
	}

	clear(): Promise<void> {
		return this.inTurn(async () => {
			window.clearTimeout(this.timer);
			this.timer = 0;
			this.items = [];
			await this.file.remove();
			this.plugin.library.trigger('history');
		});
	}

	renamed(from: string, to: string): Promise<void> {
		if (!this.plugin.shows('history')) return Promise.resolve();
		return this.change(items => withRenamed(items, from, to));
	}

	mark(id: string, state: NonNullable<PastChange['state']>): void {
		if (this.items?.some(item => item.id === id)) this.set(this.items.map(item => item.id === id ? { ...item, state } : item));
	}

	// Not undone yet
	isWaiting(id: string): boolean {
		return this.items?.some(item => item.id === id && !item.state) ?? false;
	}

	// As if it had just been made
	changeOf(item: PastChange): Change {
		return { ...item, undo: () => this.undoSteps(item) };
	}

	// The last one with a way back, for the command after Obsidian was closed
	async last(): Promise<Change | undefined> {
		if (!this.plugin.shows('history')) return undefined;
		const item = [...await this.load()].reverse().find(({ state, steps }) => !state && steps.length > 0);
		return item && this.changeOf(item);
	}

	private async undoSteps({ steps }: PastChange): Promise<boolean> {
		let isDone = false;
		this.plugin.library.notes.foresee(steps.flatMap(pathsOf).filter(path => path !== undefined).reverse());
		const { failed } = await takeBack(steps, pathsOf, async step => { isDone = await this.undoStep(step) || isDone; });
		// Not marked as undone: it can be asked again
		if (failed.length > 0) throw notBack(failed, error => this.plugin.describeError(error));
		return isDone;
	}

	private async restoreDaily(step: PastStep & { daily?: UndoEntry[] }): Promise<void> {
		this.halfway.add(step);
		for (const entry of step.daily ?? []) await this.plugin.library.notes.restore(unpackEntry(entry));
		this.halfway.delete(step);
	}

	private async undoStep(step: PastStep): Promise<boolean> {
		const { plugin } = this;
		const { library, app: { vault } } = plugin;
		switch (step.kind) {
			case 'note': {
				const entry = unpackEntry(step.entry);
				if (!this.halfway.has(step) && await library.notes.restore(entry) !== true) return false;
				await this.restoreDaily(step);
				await plugin.pictures.settlePictures(entry);
				return true;
			}
			case 'added': {
				if (!this.halfway.has(step)) {
					const file = vault.getFileByPath(step.path);
					if (!file || markOf(await vault.read(file)) !== step.mark) return false;
					await library.notes.trash(file, true);
				}
				await this.restoreDaily(step);
				return true;
			}
			case 'deleted': return library.notes.bringBack(step.path, step.content, { ctime: step.ctime, mtime: step.mtime });
			case 'refused': {
				if (!isRefused(plugin.settings.refused, step.type, step.id)) return false;
				await plugin.titles.takeBack(step.type, step.id);
				return true;
			}
			case 'setting': return plugin.userFields.settingBack(step);
			case 'merge': {
				const merge = await readMerge(plugin, step.at);
				return merge !== null && await undoMerge(plugin, merge);
			}
		}
	}

	// Without reading the files: the window shows it for each line
	canUndo({ steps, state }: PastChange): boolean {
		const { library, settings, app: { vault } } = this.plugin;
		return !state && steps.some(step => {
			switch (step.kind) {
				case 'note': return library.notes.canRestore(unpackEntry(step.entry));
				case 'added': return vault.getFileByPath(step.path) !== null;
				case 'deleted': return vault.getAbstractFileByPath(step.path) === null;
				case 'refused': return isRefused(settings.refused, step.type, step.id);
				case 'setting': return (step.what === 'field' ? settings.ownFields.map(({ name }) => name) : settings.criteria).includes(step.to);
				case 'merge': return true;
			}
		});
	}
}
