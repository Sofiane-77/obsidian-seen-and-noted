import { getFrontMatterInfo, parseYaml, TFile, TFolder, type App } from 'obsidian';
import { isObject } from '../domain/json';
import type { Frontmatter } from '../domain/frontmatter';
import { markOf, packEntry, unpackEntry } from '../domain/history';
import { begun, inOne, waysBack, type Pending } from '../domain/pendingUndo';
import { renameKeys, sortKeys, type PropertyMap } from '../domain/propertyMap';
import { Journal } from './journal';
import { JsonFile, type Unreadable } from './jsonFile';
import { NoteCopies, type Beside } from './noteCopies';
import { takeBack, type Failure } from './takeBack';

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
	// The note was deleted: what it was
	deleted?: { content: string; ctime: number; mtime: number };
}

// A change of the text of a note, with what takes it back
export interface TextChange {
	content: string;
	back: Pick<UndoEntry, 'added' | 'links' | 'block'>;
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

// mtime tells whether a new note was changed since. mark: its text, when the time was not known yet.
export interface CreatedNote {
	path: string;
	mtime: number;
	mark?: string;
}

interface UndoLog extends Pending<UndoLog> {
	date: string;
	entries: UndoEntry[];
	created?: CreatedNote[];
}

const dateOf = ({ date }: UndoLog) => Date.parse(date) || 0;
const pathsIn = ({ entries, created = [] }: UndoLog) => Array.from(new Set([...entries, ...created].map(({ path }) => path)));

// The way back of an operation takes the place of the last one, or goes on with it
function following(last: UndoLog | null, isMore: boolean, { date, entries, created = [] }: UndoLog): UndoLog {
	const [before, ...waiting] = isMore ? waysBack(last) : [];
	const log = { ...before, date, entries: [...before?.entries ?? [], ...entries], created: [...before?.created ?? [], ...created] };
	return inOne([log, ...isMore ? waiting : begun(last)]) ?? log;
}

// Written ahead, the block may never have been put or taken out: the note then still has what would be put back
const isStillThere = (content: string, [before, after]: [string, string]) => before !== '' && content.includes(before) && (before.includes(after) || !content.includes(after));

const isChanged = ({ after, names, order }: UndoEntry) => Object.keys(after).length + (names?.length ?? 0) > 0 || order !== undefined;

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Every change of a note goes through here, with what is needed to take it back. It knows no kind of note.
export class NoteStore {
	private readonly undoLog: JsonFile<UndoLog>;
	private readonly known = new WeakMap<TFile, Frontmatter | undefined>();
	// Refused by the disk: the way back is kept here until Obsidian closes. The file has an older one.
	private unsaved: UndoLog | null = null;
	private readonly journal: Journal;
	private readonly copies: NoteCopies;
	// The operation whose writes are noted ahead. isKept: its journal is still the only way back.
	private session: { date: string; isKept: boolean } | null = null;
	private turn: Promise<unknown> = Promise.resolve();
	private adopting: Promise<unknown> = Promise.resolve();
	private operations = 0;

	// complete: what goes along with a change. track: a write goes on after the one who asked for it has stopped.
	constructor(private readonly app: App, private readonly properties: () => PropertyMap, undoPath: string, report: ((found: Unreadable) => void) | undefined,
		private readonly complete: (current: Frontmatter, wanted: Frontmatter) => Frontmatter, private readonly track: <T>(work: Promise<T>) => Promise<T>) {
		this.undoLog = new JsonFile<UndoLog>(app.vault.adapter, undoPath, value => isObject(value) && Array.isArray(value['entries']), report).withSpare();
		this.journal = new Journal(app.vault.adapter, undoPath.replace(/\.json$/, '-journal.jsonl'));
		this.copies = new NoteCopies(app.vault, undoPath.replace(/\.json$/, '-copies.jsonl'), this.journal, track);
	}

	// The notes that Obsidian was writing when it closed are whole again. Returns their paths.
	async recover(): Promise<string[]> {
		const paths = await this.copies.recover();
		await this.adopt();
		return paths;
	}

	stop(): void {
		this.copies.stop();
	}

	// An existing note is only written by these two: a copy of its text is kept meanwhile
	process(file: TFile, change: (content: string) => string): Promise<void> {
		return this.track(this.processNow(file, change));
	}

	private async processNow(file: TFile, change: (content: string) => string, beside?: Beside): Promise<void> {
		const { vault } = this.app;
		const text = await vault.cachedRead(file);
		await this.copies.during(file.path, { text, next: change(text) }, () => vault.process(file, change), beside);
	}

	processProperties(file: TFile, change: (properties: Frontmatter) => void): Promise<void> {
		return this.track(this.processPropertiesNow(file, change));
	}

	private async processPropertiesNow(file: TFile, change: (properties: Frontmatter) => void, beside?: Beside): Promise<void> {
		const text = await this.app.vault.cachedRead(file);
		await this.copies.during(file.path, { text }, () => this.app.fileManager.processFrontMatter(file, change), beside);
	}

	// Their properties are about to change one after the other, such as when they are taken back: it is faster when known
	foresee(paths: string[]): void {
		this.copies.foresee(paths);
	}

	// An operation on several notes: the way back of each write is noted before it. Obsidian closed in the middle,
	// what was noted becomes the last change of many notes. Once over, the caller has kept the way back itself.
	// ifFree: a small operation does not wait for a long one.
	journaled<T>(action: (isByHand: boolean) => Promise<T>, { isMore = false, ifFree = false } = {}): Promise<T> {
		// Another operation is running: this one is not noted in its journal
		if (ifFree && this.operations > 0) return action(true);
		this.operations++;
		const result = this.turn.then(() => this.journaledNow(() => action(false), isMore)).finally(() => this.operations--);
		this.turn = result.catch(() => {});
		return this.track(result);
	}

	private async journaledNow<T>(action: () => Promise<T>, isMore: boolean): Promise<T> {
		// A way back that the disk refused: saved before the journal is written over
		if (this.unsaved) await this.keepLog(this.unsaved);
		await this.adopt();
		const session = { date: new Date().toISOString(), isKept: false };
		try {
			// Before it is written: a journal being opened must not be taken for one left behind
			this.session = session;
			await this.journal.start({ date: session.date, isMore });
		} catch (error) {
			this.session = null;
			console.warn('Seen & Noted: the way back is not noted ahead', error);
		}
		let isOver = false;
		try {
			const result = await action();
			isOver = true;
			return result;
		} finally {
			this.session = null;
			if (isOver && !session.isKept) await this.journal.remove().catch(error => console.warn('Seen & Noted: the journal stays', error));
		}
	}

	// A journal left behind: its operation never ended. One at a time: none may remove the journal of the next operation.
	private adopt(): Promise<void> {
		const result = this.adopting.then(() => this.adoptNow());
		this.adopting = result.catch(() => {});
		return result;
	}

	private async adoptNow(): Promise<void> {
		if (this.session || this.unsaved) return;
		// Before the journal goes away
		await this.copies.recover();
		const found = await this.journal.read<{ entry?: UndoEntry; created?: CreatedNote }>();
		if (!found) return;
		const { opening: { date, isMore }, lines } = found;
		const known = await this.undoLog.read();
		// Saved already, and closed before the journal was removed
		const entries = lines.flatMap(({ entry }) => entry ?? []);
		const created = lines.flatMap(({ created }) => created ?? []);
		if (known?.date !== date && entries.length + created.length > 0) {
			if (!await this.keepLog(following(known, isMore, { date, entries, created }))) return;
		}
		await this.journal.remove();
	}

	// The line of a write that has a copy to keep: both leave together. Nothing when it is not a write of the operation.
	private beside(line: { entry: UndoEntry } | { created: CreatedNote }, isByHand: boolean): Beside | undefined {
		return this.session && !isByHand ? { journal: this.journal, line } : undefined;
	}

	// Before the write it takes back. isByHand: not a write of the operation, « Undo » of it leaves it alone.
	private async ahead(line: { entry: UndoEntry }, isByHand: boolean): Promise<void> {
		if (!this.session || isByHand) return;
		await this.journal.add(line).catch(error => console.warn('Seen & Noted: the way back is not noted ahead', error));
	}

	// change: fills the entry with what it does to the properties. It runs a first time on a copy, to note it ahead.
	private async changeProperties(file: TFile, path: string, change: (frontmatter: Frontmatter, entry: UndoEntry) => void, isByHand = false): Promise<UndoEntry> {
		let beside: Beside | undefined;
		if (this.session && !isByHand) {
			const draft: UndoEntry = { path, before: {}, after: {} };
			const { exists, frontmatter } = getFrontMatterInfo(await this.app.vault.cachedRead(file));
			change((exists ? parseYaml(frontmatter) as Frontmatter | null : null) ?? {}, draft);
			if (isChanged(draft)) beside = this.beside({ entry: packEntry(draft) }, isByHand);
		}
		const entry: UndoEntry = { path, before: {}, after: {} };
		await this.processPropertiesNow(file, frontmatter => change(frontmatter, entry), beside);
		return entry;
	}

	private async changeText(file: TFile, change: (content: string) => TextChange | null, isByHand = false): Promise<TextChange | null> {
		let beside: Beside | undefined;
		if (this.session && !isByHand) {
			const draft = change(await this.app.vault.cachedRead(file));
			if (draft) beside = this.beside({ entry: { path: file.path, before: {}, after: {}, ...draft.back } }, isByHand);
		}
		let made = null as TextChange | null;
		await this.processNow(file, content => {
			made = change(content);
			return made?.content ?? content;
		}, beside);
		return made;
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
		return this.changeProperties(file, media.path, (frontmatter, entry) => {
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
	}

	frontmatter(media: Note): Frontmatter {
		const file = this.file(media);
		return (file && this.read(file)) ?? {};
	}

	// Changes only the given properties. The text of the note is never touched.
	// skipUnchanged compares with Obsidian's cache, which is late after quick clicks: only for bulk changes.
	update(media: Note, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), skipUnchanged = false, isByHand = false): Promise<UndoEntry | null> {
		return this.track(this.updateNow(media, changes, skipUnchanged, isByHand));
	}

	private async updateNow(media: Note, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), skipUnchanged: boolean, isByHand: boolean): Promise<UndoEntry | null> {
		const file = this.file(media);
		if (!file) throw new Error(`Note not found: ${media.path}`);
		if (skipUnchanged) {
			const cached = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
			const preview = this.rawChanges(cached, changes);
			if (Object.entries(preview).every(([name, value]) => sameValue(cached[name], value))) return null;
		}

		const entry = await this.changeProperties(file, media.path, (frontmatter, entry) => {
			for (const [name, value] of Object.entries(this.rawChanges(frontmatter, changes))) {
				if (sameValue(frontmatter[name], value)) continue;
				entry.before[name] = name in frontmatter ? frontmatter[name] : undefined;
				entry.after[name] = value;
				// Undefined: the property goes away
				if (value === undefined) delete frontmatter[name];
				else frontmatter[name] = value;
			}
		}, isByHand);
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
	replaceLinks(path: string, links: [string, string][], isByHand = false): Promise<[string, string][]> {
		return this.track(this.replaceLinksNow(path, links, isByHand));
	}

	private async replaceLinksNow(path: string, links: [string, string][], isByHand: boolean): Promise<[string, string][]> {
		const file = this.file({ path });
		if (!file || links.length === 0) return [];
		const made = await this.changeText(file, content => {
			const start = /^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/.exec(content)?.[0].length ?? 0;
			let text = content.slice(start);
			const found: [string, string][] = [];
			for (const [before, after] of links) {
				if (!text.includes(before)) continue;
				text = text.split(before).join(after);
				found.push([before, after]);
			}
			return found.length > 0 ? { content: content.slice(0, start) + text, back: { links: found } } : null;
		}, isByHand);
		return made?.back.links ?? [];
	}

	private async removeText(path: string, text: string, before = ''): Promise<boolean> {
		const file = this.file({ path });
		if (!file) return false;
		let isFound = false;
		await this.processNow(file, content => {
			const start = content.lastIndexOf(text);
			isFound = start >= 0;
			return isFound ? content.slice(0, start) + before + content.slice(start + text.length) : content;
		});
		return isFound;
	}

	// Through Obsidian, so the links to the note follow. Does nothing when the name is taken.
	rename(path: string, newPath: string, isByHand = false): Promise<boolean> {
		return this.track(this.renameNow(path, newPath, isByHand));
	}

	private async renameNow(path: string, newPath: string, isByHand: boolean): Promise<boolean> {
		const file = this.file({ path });
		if (!file || path === newPath || this.app.vault.getAbstractFileByPath(newPath)) return false;
		await this.ahead({ entry: { path: newPath, oldPath: path, before: {}, after: {} } }, isByHand);
		await this.app.fileManager.renameFile(file, newPath);
		return true;
	}

	trash(media: Note, isByHand = false): Promise<void> {
		return this.track(this.trashNow(media, isByHand));
	}

	private async trashNow(media: Note, isByHand: boolean): Promise<void> {
		const file = this.file(media);
		if (!file) return;
		if (this.session && !isByHand) {
			const { path, stat: { ctime, mtime } } = file;
			await this.ahead({ entry: { path, before: {}, after: {}, deleted: { content: await this.app.vault.read(file), ctime, mtime } } }, isByHand);
		}
		await this.app.fileManager.trashFile(file);
	}

	// Makes a deleted note again, with its text and its dates
	bringBack(path: string, content: string, { ctime, mtime }: { ctime: number; mtime: number }): Promise<boolean> {
		return this.track(this.bringBackNow(path, content, { ctime, mtime }));
	}

	private async bringBackNow(path: string, content: string, { ctime, mtime }: { ctime: number; mtime: number }): Promise<boolean> {
		if (this.app.vault.getAbstractFileByPath(path)) return false;
		const folder = path.split('/').slice(0, -1).join('/');
		if (folder) await this.ensureFolder(folder);
		await this.copies.during(path, { text: content, next: content }, () => this.app.vault.create(path, content, { ctime, mtime }));
		return true;
	}

	// isMore: the end of the previous change, undone with it
	// False: it could not be saved. The notes are changed all the same.
	saveUndo(entries: UndoEntry[], created: CreatedNote[] = [], isMore = false): Promise<boolean> {
		return this.track(this.saveUndoNow(entries, created, isMore));
	}

	private async saveUndoNow(entries: UndoEntry[], created: CreatedNote[] = [], isMore = false): Promise<boolean> {
		if (entries.length + created.length === 0) return true;
		const { session } = this;
		const isSaved = await this.keepLog(following(await this.lastLog(), isMore, { date: session?.date ?? new Date().toISOString(), entries: entries.map(packEntry), created }));
		if (session && !isSaved) session.isKept = true;
		return isSaved;
	}

	private async lastLog(): Promise<UndoLog | null> {
		await this.copies.recover();
		await this.adopt();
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

	private async restoreNow({ path, before, after, oldPath, links, names, order, added, block, deleted }: UndoEntry): Promise<boolean | null> {
		if (deleted) return this.bringBack(path, deleted.content, deleted);
		const file = this.file({ path });
		if (!file) return null;
		let isDone = false;
		if (block && !isStillThere(await this.app.vault.read(file), block)) isDone = await this.removeText(path, block[1], block[0]);
		if (added) isDone = await this.removeText(path, added) || isDone;
		if (Object.keys(after).length + (names ?? []).length + (order ?? []).length > 0) await this.processPropertiesNow(file, frontmatter => {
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
		await this.replaceLinks(path, (links ?? []).map(([from, to]) => [to, from]), true);
		if (oldPath) await this.rename(path, oldPath, true);
		return isDone;
	}

	// Whether one of its values is still there. From the cache of Obsidian: for a list on the screen
	canRestore({ path, after, oldPath, links, names, order, added, block, deleted }: UndoEntry): boolean {
		if (deleted) return this.app.vault.getAbstractFileByPath(path) === null;
		const file = this.file({ path });
		if (!file) return false;
		if (added || block || oldPath || [links, names, order].some(list => list && list.length > 0)) return true;
		const raw = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
		return Object.entries(after).some(([name, value]) => sameValue(raw[name], value));
	}

	// The last import or update of many notes, then the older ones whose undo is not over
	async bulks(): Promise<{ at: number; paths: string[] }[]> {
		return waysBack(await this.lastLog()).map(log => ({ at: dateOf(log), paths: pathsIn(log) })).filter(({ at }) => at > 0);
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
		const log = await this.lastLog();
		return log ? dateOf(log) : 0;
	}

	// Stopped halfway, it can be started again: what is already restored is left alone.
	// onFailed: the ones that could not be. They stay in the log, to be asked again.
	// at: an older one whose undo is not over
	undo(update: (done: number, total: number) => void, isCancelled: () => boolean, onFailed: (failed: Failure[]) => void = () => {}, at?: number): Promise<number> {
		return this.track(this.undoNow(update, isCancelled, onFailed, at));
	}

	private async undoNow(update: (done: number, total: number) => void, isCancelled: () => boolean, onFailed: (failed: Failure[]) => void, at?: number): Promise<number> {
		const logs = waysBack(await this.lastLog());
		const log = at === undefined ? logs[0] : logs.find(log => dateOf(log) === at);
		if (!log) return 0;
		const keep = async (left: UndoLog[]) => {
			const all = inOne(logs.flatMap(other => other === log ? left : [other]));
			if (all) await this.keepLog(all);
			return all !== null;
		};
		// Said first: Obsidian can be closed before the end
		if (!log.isBegun) await keep([{ ...log, isBegun: true }]);
		const created = log.created ?? [];
		let count = 0;
		let done = 0;
		const next = () => update(++done, log.entries.length + created.length);
		this.foresee(log.entries.map(({ path }) => path).reverse());
		// The last change first: a note can be there twice
		const changes = await takeBack(log.entries, ({ path, oldPath }) => [path, oldPath], async entry => {
			next();
			if (await this.restore(unpackEntry(entry)) !== null) count++;
		}, isCancelled);
		const notes = await takeBack(created, ({ path }) => [path], async ({ path, mtime, mark }) => {
			next();
			const file = this.file({ path });
			// Written in since then: it is no longer only the work of the import
			if (!file || (file.stat.mtime !== mtime && (mark === undefined || markOf(await this.app.vault.read(file)) !== mark))) return;
			await this.app.fileManager.trashFile(file);
			count++;
		}, isCancelled);
		const failed = [...changes.failed, ...notes.failed];
		if (failed.length > 0) onFailed(failed);
		const isOver = changes.left.length + notes.left.length === 0;
		if (await keep(isOver ? [] : [{ ...log, isBegun: true, entries: changes.left, created: notes.left }])) return count;
		// The disk can still refuse: what was only in memory is done with all the same
		const isUnsaved = this.unsaved !== null;
		this.unsaved = null;
		await this.undoLog.remove().catch(error => { if (!isUnsaved) throw error; });
		// Kept for a way back that the disk refused: it has been used
		await this.journal.remove().catch(error => { if (!isUnsaved) throw error; });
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
	create(path: string, content: string, isByHand = false): Promise<TFile> {
		return this.track(this.createNow(path, content, isByHand));
	}

	private async createNow(path: string, content: string, isByHand: boolean): Promise<TFile> {
		const write = () => this.app.vault.create(path, content);
		// Refused by the vault: the note there is not this one
		if (this.app.vault.getAbstractFileByPath(path)) return write();
		return this.copies.during(path, { text: content, next: content }, write, this.beside({ created: { path, mtime: 0, mark: markOf(content) } }, isByHand));
	}

	// The text of a note, changed by what knows it. Without a note, or when null is given back, nothing is done.
	edit(path: string, change: (content: string) => TextChange | null, isByHand = false): Promise<TextChange['back'] | null> {
		const file = this.file({ path });
		if (!file) return Promise.resolve(null);
		return this.track(this.changeText(file, change, isByHand).then(made => made?.back ?? null));
	}

	// A folded block, in the place of the one it had. null: there is nothing to write. The change is what restore() needs.
	async writeBlock(path: string, block: (content: string) => { before: string; after: string } | null, isByHand = false): Promise<[string, string] | null> {
		const back = await this.edit(path, content => {
			const found = block(content);
			if (!found) return null;
			const placed = placeBlock(content, found.before, found.after);
			return { content: placed.content, back: { block: placed.change } };
		}, isByHand);
		return back?.block ?? null;
	}
}
