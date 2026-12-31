import type { Change } from './changes';
import { kept, markOf, readHistory, unpackEntry, withRenamed, type HistoryItem, type Step } from '../domain/history';
import { isRefused } from '../domain/refused';
import type { UndoEntry } from '../library';
import type { ScreenModule } from '../module';
import { readMerge, undoMerge } from './merger';

export type PastChange = HistoryItem<UndoEntry>;
export type PastStep = Step<UndoEntry>;

const SAVED_AFTER = 1000;

// Its memory is a file of the plugin, only while the feature is on
export class History {
	private items: PastChange[] | null = null;
	private loading: Promise<PastChange[]> | null = null;
	private timer = 0;

	constructor(private readonly plugin: ScreenModule, private readonly path: string) {}

	load(): Promise<PastChange[]> {
		if (this.items) return Promise.resolve(this.items);
		return this.loading ??= this.read().then(items => this.items = items).finally(() => { this.loading = null; });
	}

	private async read(): Promise<PastChange[]> {
		const { adapter } = this.plugin.app.vault;
		try {
			return await adapter.exists(this.path) ? readHistory<UndoEntry>(JSON.parse(await adapter.read(this.path)) as unknown) : [];
		} catch {
			// Unreadable: start again
			return [];
		}
	}

	async add({ id, at, label, name, undone, path, steps = [] }: Change): Promise<void> {
		if (!this.plugin.shows('history')) return;
		const items = await this.load();
		this.set([...items, { id, at, label, name, undone, path, steps }]);
	}

	// Another change can have been made while the file was read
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
		await this.plugin.app.vault.adapter.write(this.path, JSON.stringify({ version: 1, items: this.items ?? [] })).catch(error => console.warn('Seen & Noted: the history is not saved', error));
	}

	// Its size or one of its marks changed
	async trim(): Promise<void> {
		this.set(await this.load());
	}

	// Saves what was waiting
	async stop(): Promise<void> {
		if (!this.timer) return;
		window.clearTimeout(this.timer);
		await this.save();
	}

	async clear(): Promise<void> {
		window.clearTimeout(this.timer);
		this.timer = 0;
		this.items = [];
		const { adapter } = this.plugin.app.vault;
		if (await adapter.exists(this.path)) await adapter.remove(this.path);
		this.plugin.library.trigger('history');
	}

	async renamed(from: string, to: string): Promise<void> {
		if (!this.plugin.shows('history')) return;
		const next = withRenamed(await this.load(), from, to);
		if (next) this.set(next);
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
		for (const step of [...steps].reverse()) isDone = await this.undoStep(step) || isDone;
		return isDone;
	}

	private async restoreAll(entries: UndoEntry[] = []): Promise<void> {
		for (const entry of entries) await this.plugin.library.restore(unpackEntry(entry));
	}

	private async undoStep(step: PastStep): Promise<boolean> {
		const { plugin } = this;
		const { library, app: { vault } } = plugin;
		switch (step.kind) {
			case 'note': {
				const entry = unpackEntry(step.entry);
				const isDone = await library.restore(entry) === true;
				if (!isDone) return false;
				await this.restoreAll(step.daily);
				await plugin.settlePictures(entry);
				return true;
			}
			case 'added': {
				const file = vault.getFileByPath(step.path);
				if (!file || markOf(await vault.read(file)) !== step.mark) return false;
				await library.trash(file);
				await this.restoreAll(step.daily);
				return true;
			}
			case 'deleted': return library.bringBack(step.path, step.content, { ctime: step.ctime, mtime: step.mtime });
			case 'refused': {
				if (!isRefused(plugin.settings.refused, step.type, step.id)) return false;
				await plugin.takeBack(step.type, step.id);
				return true;
			}
			case 'setting': return plugin.settingBack(step);
			case 'merge': {
				const merge = await readMerge(plugin);
				return merge?.at === step.at && await undoMerge(plugin, merge);
			}
		}
	}

	// Without reading the files: the window shows it for each line
	canUndo({ steps, state }: PastChange): boolean {
		const { library, settings, app: { vault } } = this.plugin;
		return !state && steps.some(step => {
			switch (step.kind) {
				case 'note': return library.canRestore(unpackEntry(step.entry));
				case 'added': return vault.getFileByPath(step.path) !== null;
				case 'deleted': return vault.getAbstractFileByPath(step.path) === null;
				case 'refused': return isRefused(settings.refused, step.type, step.id);
				case 'setting': return (step.what === 'field' ? settings.ownFields.map(({ name }) => name) : settings.criteria).includes(step.to);
				case 'merge': return true;
			}
		});
	}
}
