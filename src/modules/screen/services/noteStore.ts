import { TFile, TFolder, type App } from 'obsidian';
import { isObject } from '../domain/imports';
import type { Frontmatter } from '../domain/frontmatter';
import { packEntry, unpackEntry } from '../domain/history';
import { renameKeys, sortKeys, type PropertyMap } from '../domain/propertyMap';
import { JsonFile, type Unreadable } from './jsonFile';

// All that is needed of a note to change it
export interface Note { path: string }

export interface UndoEntry {
	path: string;
	// Values before the change, and the ones written, to leave later edits alone
	before: Frontmatter;
	after: Frontmatter;
	// Name before the change, when the file was renamed
	oldPath?: string;
	// Links replaced in the text: [before, after]
	links?: [string, string][];
	// Properties renamed: [before, after]. "before" and "after" above use the new names.
	names?: [string, string][];
	// The properties were in this order
	order?: string[];
	// Added at the end of the text
	added?: string;
	// The folded block of an import: [before, after]. Empty before: it was added.
	block?: [string, string];
}

// Puts a folded block in a note, in the place of the one it had. The change is what restore() needs.
function placeBlock(content: string, before: string, after: string): { content: string; change: [string, string] } {
	const start = content.indexOf(before);
	if (before && !after) {
		// Undo finds its place again with the line that follows
		const [gap = ''] = /^\s*/.exec(content.slice(start + before.length)) ?? [];
		const rest = content.slice(start + before.length + gap.length);
		const [next = ''] = /^.*/.exec(rest) ?? [];
		return { content: content.slice(0, start) + rest, change: [before + gap + next, next] };
	}
	if (before) return { content: content.split(before).join(after), change: [before, after] };
	const added = `${content.endsWith('\n') ? '' : '\n'}\n${after}\n`;
	return { content: content + added, change: ['', added] };
}

// mtime tells whether a new note was changed since
export interface CreatedNote {
	path: string;
	mtime: number;
}

interface UndoLog {
	date: string;
	entries: UndoEntry[];
	created?: CreatedNote[];
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Every change of a note goes through here, with what is needed to take it back. It knows no kind of note.
export class NoteStore {
	private readonly undoLog: JsonFile<UndoLog>;
	private readonly known = new WeakMap<TFile, Frontmatter | undefined>();
	// Refused by the disk: the way back is kept here until Obsidian closes. The file has an older one.
	private unsaved: UndoLog | null = null;

	// complete: what goes along with a change. track: a write goes on after the one who asked for it has stopped.
	constructor(private readonly app: App, private readonly properties: () => PropertyMap, undoPath: string, report: ((found: Unreadable) => void) | undefined,
		private readonly complete: (current: Frontmatter, wanted: Frontmatter) => Frontmatter, private readonly track: <T>(work: Promise<T>) => Promise<T>) {
		this.undoLog = new JsonFile(app.vault.adapter, undoPath, value => isObject(value) && Array.isArray(value['entries']), report);
	}

	file(media: Note): TFile | null {
		const file = this.app.vault.getAbstractFileByPath(media.path);
		return file instanceof TFile ? file : null;
	}

	// Just after a change, Obsidian has not read the note again: it still has the properties it had
	raw(file: TFile): Frontmatter | undefined {
		const cache = this.app.metadataCache.getFileCache(file);
		if (cache) this.known.set(file, cache.frontmatter);
		return cache ? cache.frontmatter : this.known.get(file);
	}

	// The properties of a note, under the names of the plugin
	read(file: TFile): Frontmatter | undefined {
		const raw = this.raw(file);
		return raw && this.properties().read(raw);
	}

	// Names and lists of an existing note become the ones of new notes
	convert(media: Note): Promise<UndoEntry | null> {
		return this.track(this.convertNow(media));
	}

	private async convertNow(media: Note): Promise<UndoEntry | null> {
		const file = this.file(media);
		if (!file) return null;
		const map = this.properties();
		const { position: _, ...raw } = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
		const cached = map.convert(raw);
		if (cached.names.length === 0 && Object.keys(cached.lists).length === 0 && !map.order(raw)) return null;
		const entry: UndoEntry = { path: media.path, before: {}, after: {} };
		await this.app.fileManager.processFrontMatter(file, (frontmatter: Frontmatter) => {
			const { names, lists } = map.convert(frontmatter);
			renameKeys(frontmatter, names);
			entry.names = names;
			for (const [name, value] of Object.entries(lists)) {
				entry.before[name] = frontmatter[name];
				entry.after[name] = value;
				frontmatter[name] = value;
			}
			const order = map.order(frontmatter);
			if (!order) return;
			entry.order = Object.keys(frontmatter);
			sortKeys(frontmatter, order);
		});
		return entry;
	}

	frontmatter(media: Note): Frontmatter {
		const file = this.file(media);
		return (file && this.read(file)) ?? {};
	}

	// Changes only the given properties. The text of the note is never touched.
	// skipUnchanged compares with Obsidian's cache, which is late after quick clicks: only for bulk changes.
	update(media: Note, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), skipUnchanged = false): Promise<UndoEntry | null> {
		return this.track(this.updateNow(media, changes, skipUnchanged));
	}

	private async updateNow(media: Note, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), skipUnchanged = false): Promise<UndoEntry | null> {
		const file = this.file(media);
		if (!file) throw new Error(`Note not found: ${media.path}`);
		if (skipUnchanged) {
			const cached = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
			const preview = this.rawChanges(cached, changes);
			if (Object.entries(preview).every(([name, value]) => sameValue(cached[name], value))) return null;
		}

		const entry: UndoEntry = { path: media.path, before: {}, after: {} };
		await this.app.fileManager.processFrontMatter(file, (frontmatter: Frontmatter) => {
			for (const [name, value] of Object.entries(this.rawChanges(frontmatter, changes))) {
				if (sameValue(frontmatter[name], value)) continue;
				entry.before[name] = name in frontmatter ? frontmatter[name] : undefined;
				entry.after[name] = value;
				// Undefined: the property goes away
				if (value === undefined) delete frontmatter[name];
				else frontmatter[name] = value;
			}
		});
		return Object.keys(entry.after).length > 0 ? entry : null;
	}

	// What a change would write, without writing it
	preview(media: Note, changes: (current: Frontmatter) => Frontmatter): { before: Frontmatter; after: Frontmatter } {
		const file = this.file(media);
		const raw = file && this.raw(file) || {};
		const map = this.properties();
		const current = map.read(raw);
		const before: Frontmatter = {};
		const after: Frontmatter = {};
		for (const [name, value] of Object.entries(changes(current))) {
			if (Object.entries(map.write(raw, { [name]: value })).every(([key, written]) => sameValue(raw[key], written))) continue;
			before[name] = current[name];
			after[name] = value;
		}
		return { before, after };
	}

	private rawChanges(raw: Frontmatter, changes: Frontmatter | ((current: Frontmatter) => Frontmatter)): Frontmatter {
		const map = this.properties();
		const current = map.read(raw);
		const wanted = typeof changes === 'function' ? changes(current) : changes;
		return map.write(raw, { ...wanted, ...this.complete(current, wanted) });
	}

	// Replaces exact links in the text of the note. Returns the ones that were there.
	replaceLinks(path: string, links: [string, string][]): Promise<[string, string][]> {
		return this.track(this.replaceLinksNow(path, links));
	}

	private async replaceLinksNow(path: string, links: [string, string][]): Promise<[string, string][]> {
		const file = this.file({ path });
		if (!file || links.length === 0) return [];
		const found: [string, string][] = [];
		await this.app.vault.process(file, content => {
			const start = /^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/.exec(content)?.[0].length ?? 0;
			let text = content.slice(start);
			for (const [before, after] of links) {
				if (!text.includes(before)) continue;
				text = text.split(before).join(after);
				found.push([before, after]);
			}
			return found.length > 0 ? content.slice(0, start) + text : content;
		});
		return found;
	}

	private async removeText(path: string, text: string, before = ''): Promise<boolean> {
		const file = this.file({ path });
		if (!file) return false;
		let isFound = false;
		await this.app.vault.process(file, content => {
			const start = content.lastIndexOf(text);
			isFound = start >= 0;
			return isFound ? content.slice(0, start) + before + content.slice(start + text.length) : content;
		});
		return isFound;
	}

	// Through Obsidian, so the links to the note follow. Does nothing when the name is taken.
	rename(path: string, newPath: string): Promise<boolean> {
		return this.track(this.renameNow(path, newPath));
	}

	private async renameNow(path: string, newPath: string): Promise<boolean> {
		const file = this.file({ path });
		if (!file || path === newPath || this.app.vault.getAbstractFileByPath(newPath)) return false;
		await this.app.fileManager.renameFile(file, newPath);
		return true;
	}

	trash(media: Note): Promise<void> {
		return this.track(this.trashNow(media));
	}

	private async trashNow(media: Note): Promise<void> {
		const file = this.file(media);
		if (file) await this.app.fileManager.trashFile(file);
	}

	// Makes a deleted note again, with its text and its dates
	bringBack(path: string, content: string, { ctime, mtime }: { ctime: number; mtime: number }): Promise<boolean> {
		return this.track(this.bringBackNow(path, content, { ctime, mtime }));
	}

	private async bringBackNow(path: string, content: string, { ctime, mtime }: { ctime: number; mtime: number }): Promise<boolean> {
		if (this.app.vault.getAbstractFileByPath(path)) return false;
		const folder = path.split('/').slice(0, -1).join('/');
		if (folder) await this.ensureFolder(folder);
		await this.app.vault.create(path, content, { ctime, mtime });
		return true;
	}

	// isMore: the end of the previous change, undone with it
	// False: it could not be saved. The notes are changed all the same.
	saveUndo(entries: UndoEntry[], created: CreatedNote[] = [], isMore = false): Promise<boolean> {
		return this.track(this.saveUndoNow(entries, created, isMore));
	}

	private async saveUndoNow(entries: UndoEntry[], created: CreatedNote[] = [], isMore = false): Promise<boolean> {
		if (entries.length + created.length === 0) return true;
		const before = isMore ? await this.lastLog() : null;
		return this.keepLog({ date: new Date().toISOString(), entries: [...before?.entries ?? [], ...entries.map(packEntry)], created: [...before?.created ?? [], ...created] });
	}

	private async lastLog(): Promise<UndoLog | null> {
		return this.unsaved ?? this.undoLog.read();
	}

	private async keepLog(log: UndoLog): Promise<boolean> {
		let isSaved = false;
		try {
			isSaved = await this.undoLog.write(log);
		} catch (error) {
			console.warn('Seen & Noted: the way back is not saved', error);
		}
		this.unsaved = isSaved ? null : log;
		return isSaved;
	}

	// Asked before changing many notes
	get undoFile(): JsonFile<unknown> {
		return this.undoLog;
	}

	// Puts back what one change replaced. Null: the note is gone. False: everything was changed again since then.
	restore(entry: UndoEntry): Promise<boolean | null> {
		return this.track(this.restoreNow(entry));
	}

	private async restoreNow({ path, before, after, oldPath, links, names, order, added, block }: UndoEntry): Promise<boolean | null> {
		const file = this.file({ path });
		if (!file) return null;
		let isDone = false;
		if (block) isDone = await this.removeText(path, block[1], block[0]);
		if (added) isDone = await this.removeText(path, added) || isDone;
		if (Object.keys(after).length + (names ?? []).length + (order ?? []).length > 0) await this.app.fileManager.processFrontMatter(file, (frontmatter: Frontmatter) => {
			for (const [name, value] of Object.entries(after)) {
				// Changed again since then: keep the newer value
				if (!sameValue(frontmatter[name], value)) continue;
				isDone = true;
				if (name in before && before[name] !== undefined) frontmatter[name] = before[name];
				else delete frontmatter[name];
			}
			if (order) {
				sortKeys(frontmatter, order);
				isDone = true;
			}
			const back = (names ?? []).filter(([from, to]) => to in frontmatter && !(from in frontmatter)).map(([from, to]): [string, string] => [to, from]);
			if (back.length > 0) renameKeys(frontmatter, back);
		});
		await this.replaceLinks(path, (links ?? []).map(([from, to]) => [to, from]));
		if (oldPath) await this.rename(path, oldPath);
		return isDone;
	}

	// Whether one of its values is still there. From the cache of Obsidian: for a list on the screen
	canRestore({ path, after, oldPath, links, names, order, added, block }: UndoEntry): boolean {
		const file = this.file({ path });
		if (!file) return false;
		if (added || block || oldPath || [links, names, order].some(list => list && list.length > 0)) return true;
		const raw = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
		return Object.entries(after).some(([name, value]) => sameValue(raw[name], value));
	}

	// The last import or update of many notes
	async bulk(): Promise<{ at: number; paths: string[] } | null> {
		const log = await this.lastLog();
		const at = Date.parse(log?.date ?? '') || 0;
		if (!log || at === 0) return null;
		const { entries, created = [] } = log;
		return { at, paths: Array.from(new Set([...entries, ...created].map(({ path }) => path))) };
	}

	// What this writes in notes made by the last import is still its work: undoing it takes them away
	asPartOfImport(action: () => Promise<void>): Promise<void> {
		return this.track(this.asPartOfImportNow(action));
	}

	private async asPartOfImportNow(action: () => Promise<void>): Promise<void> {
		const mtimeOf = (path: string) => this.file({ path })?.stat.mtime;
		const log = await this.lastLog();
		const intact = new Set((log?.created ?? []).filter(({ path, mtime }) => mtimeOf(path) === mtime).map(({ path }) => path));
		await action();
		if (!log || intact.size === 0) return;
		const created = (log.created ?? []).map(note => intact.has(note.path) ? { ...note, mtime: mtimeOf(note.path) ?? note.mtime } : note);
		await this.keepLog({ ...log, created });
	}

	// When the last bulk change was made. 0: there is none to undo.
	async bulkDate(): Promise<number> {
		return Date.parse((await this.lastLog())?.date ?? '') || 0;
	}

	// Stopped halfway, it can be started again: what is already restored is left alone
	undo(update: (done: number, total: number) => void, isCancelled: () => boolean): Promise<number> {
		return this.track(this.undoNow(update, isCancelled));
	}

	private async undoNow(update: (done: number, total: number) => void, isCancelled: () => boolean): Promise<number> {
		const log = await this.lastLog();
		if (!log) return 0;
		const created = log.created ?? [];
		let count = 0;
		let done = 0;
		const next = () => update(++done, log.entries.length + created.length);
		// The last change first: a note can be there twice
		for (const entry of [...log.entries].reverse()) {
			if (isCancelled()) return count;
			next();
			if (await this.restore(unpackEntry(entry)) !== null) count++;
		}
		for (const { path, mtime } of created) {
			if (isCancelled()) return count;
			next();
			const file = this.file({ path });
			// Written in since then: it is no longer only the work of the import
			if (!file || file.stat.mtime !== mtime) continue;
			await this.app.fileManager.trashFile(file);
			count++;
		}
		// The disk can still refuse: what was only in memory is done with all the same
		const isUnsaved = this.unsaved !== null;
		this.unsaved = null;
		await this.undoLog.remove().catch(error => { if (!isUnsaved) throw error; });
		return count;
	}

	ensureFolder(path: string): Promise<void> {
		return this.track(this.ensureFolderNow(path));
	}

	private async ensureFolderNow(path: string): Promise<void> {
		if (path === '/' || this.app.vault.getAbstractFileByPath(path) instanceof TFolder) return;
		await this.app.vault.createFolder(path);
	}

	// A note that does not exist yet. The vault refuses to overwrite one.
	create(path: string, content: string): Promise<TFile> {
		return this.track(this.app.vault.create(path, content));
	}

	// The text of a note, changed by what knows it. Without a note, nothing is done.
	async rewrite(path: string, change: (content: string) => string): Promise<void> {
		const file = this.file({ path });
		if (file) await this.track(this.app.vault.process(file, change));
	}

	// A folded block, in the place of the one it had. null: there is nothing to write. The change is what restore() needs.
	async writeBlock(path: string, block: (content: string) => { before: string; after: string } | null): Promise<[string, string] | null> {
		let change: [string, string] | null = null;
		await this.rewrite(path, content => {
			const found = block(content);
			if (!found) return content;
			const placed = placeBlock(content, found.before, found.after);
			change = placed.change;
			return placed.content;
		});
		return change;
	}
}
