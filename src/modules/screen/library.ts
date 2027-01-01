import { isObject } from './domain/imports';
import { JsonFile, type Unreadable } from './services/jsonFile';
import { parseViewings, withCompany, type Viewing } from './domain/viewings';
import { Events, normalizePath, parseYaml, stringifyYaml, TFile, TFolder, type App } from 'obsidian';
import { countByDay, parseEpisodeDates } from './domain/episodeDates';
import { hasFeature } from './domain/features';
import { DEFAULT_TAG, parseMedia, type Media, type MediaType } from './domain/media';
import { toTags, toText, type Frontmatter } from './domain/frontmatter';
import { sanitizeFileName } from './domain/filename';
import { withShownNames } from './domain/names';
import { parseDate, toLocalDate } from './domain/dates';
import { putBlock, type BlockOptions, type Kept } from './domain/kept';
import { missingQuote, quoteBlock } from './domain/importPreview';
import { countEarlier } from './domain/runs';
import { episodesBlock, readEpisodes, type KnownEpisodes } from './domain/noteShow';
import { readNotedVotes, toldBySubject } from './domain/dogDie';
import { parseCriteria } from './domain/criteria';
import { ownProperties } from './domain/fields';
import { readWarnings } from './domain/warnings';
import { packEntry, unpackEntry } from './domain/history';
import { endStop } from './domain/stopped';
import { withEstimate } from './domain/watchDates';
import { PropertyMap, renameKeys, sortKeys } from './domain/propertyMap';
import { noteMap } from './domain/noteProperties';
import { DEFAULT_TAGS, fillFileName, fillTags, fillText, mergeTemplate, noteVariables, quoteVariables, safeProperties, splitTemplate, isTemplate, templateFor } from './domain/template';
import { defaultLanguage, t } from './i18n';
import type { SeenAndNotedSettings } from './settings';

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

// The notes are the only source of truth: everything here is read from Obsidian's own cache
export class Library extends Events {
	private items: Media[] | null = null;
	private readonly undoLog: JsonFile<UndoLog>;
	// What each note gave, to read again only the ones that changed
	private parsed = new Map<string, { properties: Frontmatter | undefined; mtime: number; media: Media | null }>();
	private timer: number | null = null;
	private readonly known = new WeakMap<TFile, Frontmatter | undefined>();

	constructor(private readonly app: App, private readonly settings: () => SeenAndNotedSettings, undoPath: string, report?: (found: Unreadable) => void) {
		super();
		this.undoLog = new JsonFile(app.vault.adapter, undoPath, value => isObject(value) && Array.isArray(value['entries']), report);
	}

	// One note changed: the others are not read again. Without it, the settings may have changed how to read them.
	invalidate(isNote = false): void {
		this.items = null;
		if (!isNote) this.parsed.clear();
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.trigger('changed');
		}, 150);
	}

	dispose(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
	}

	contains(path: string): boolean {
		const folder = normalizePath(this.settings().folder || '/');
		return path.endsWith('.md') && !isTemplate(this.settings(), path) && (folder === '/' || path.startsWith(`${folder}/`));
	}

	all(): Media[] {
		if (!this.items) {
			this.items = this.app.vault.getMarkdownFiles()
				.filter(file => this.contains(file.path))
				.map(file => this.parseOnce(file))
				.filter((media): media is Media => media !== null);
			// Notes that were renamed or removed
			const paths = new Set(this.items.map(({ path }) => path));
			for (const path of this.parsed.keys()) if (!paths.has(path)) this.parsed.delete(path);
		}
		return this.items;
	}

	private parseOnce(file: TFile): Media | null {
		const properties = this.raw(file);
		const { mtime } = file.stat;
		const known = this.parsed.get(file.path);
		if (known && known.properties === properties && known.mtime === mtime) return known.media;
		const media = this.parse(file);
		this.parsed.set(file.path, { properties, mtime, media });
		return media;
	}

	private parse(file: TFile): Media | null {
		const properties = this.read(file);
		const settings = this.settings();
		const found = parseMedia(file.path, properties);
		const parsed = found && withShownNames(found, settings, settings.language || defaultLanguage());
		const media = parsed && withCompany(parsed, properties ?? {});
		if (media?.type === 'Series') media.episodesBefore = countEarlier(properties ?? {});
		if (media?.type === 'Series' && hasFeature(settings.hiddenFeatures, 'episodeDates')) media.episodeDays = countByDay(parseEpisodeDates(properties?.['episode_dates']));
		// An empty list of dates means that the user does not remember
		if (media && !hasFeature(settings.hiddenFeatures, 'plan')) Object.assign(media, { planned: null, plannedAt: '' });
		if (media && !hasFeature(settings.hiddenFeatures, 'ratings')) media.rating = null;
		if (media && !hasFeature(settings.hiddenFeatures, 'heart')) media.isFavorite = false;
		if (media && !hasFeature(settings.hiddenFeatures, 'rewatch')) media.isRewatch = false;
		if (media) Object.assign(media, { own: ownProperties(properties ?? {}), criteria: hasFeature(settings.hiddenFeatures, 'ratings') ? parseCriteria(properties?.['rating_details']) : [] });
		if (media) media.warnings = settings.warnings ? readWarnings(media.warnings) : [];
		const noted = media && settings.warnings && settings.dogDieNotes ? readNotedVotes(properties ?? {}) : null;
		if (media && noted) media.reported = toldBySubject(noted, settings.warningSubjects, settings.dogDieTopics).filter(({ verdict }) => verdict === 'yes').map(({ subject }) => subject);
		return media && settings.useCreationDate && !('watched' in (properties ?? {})) ? withEstimate(media, this.createdAt(media) ?? 0) : media;
	}

	// The ratings of the viewings are hidden with the others. To write in a note, read it again instead.
	viewings(media: Media): Viewing[] {
		const viewings = parseViewings(this.frontmatter(media));
		return hasFeature(this.settings().hiddenFeatures, 'ratings') ? viewings : viewings.map(viewing => ({ ...viewing, rating: null }));
	}

	// The day written in the note: the dates of a file can change when a vault is copied.
	// A copied file is new, but keeps the date of its last change.
	createdAt(media: Pick<Media, 'path'>): number | null {
		const file = this.file(media);
		if (!file) return null;
		const made = Math.min(file.stat.ctime, file.stat.mtime);
		const added = parseDate(this.properties().value(this.raw(file) ?? {}, 'added'));
		// The file knows the hour too, when it is still the right one
		return added === null || added === toLocalDate(new Date(made)) ? made : Date.parse(`${added}T12:00:00`);
	}

	find(type: MediaType, tmdbId: number): Media | undefined {
		return this.all().find(media => media.type === type && media.tmdbId === tmdbId);
	}

	at(path: string): Media | undefined {
		return this.contains(path) ? this.all().find(media => media.path === path) : undefined;
	}

	file(media: Pick<Media, 'path'>): TFile | null {
		const file = this.app.vault.getAbstractFileByPath(media.path);
		return file instanceof TFile ? file : null;
	}

	properties(): PropertyMap {
		return noteMap(this.settings());
	}

	// Just after a change, Obsidian has not read the note again: it still has the properties it had
	raw(file: TFile): Frontmatter | undefined {
		const cache = this.app.metadataCache.getFileCache(file);
		if (cache) this.known.set(file, cache.frontmatter);
		return cache ? cache.frontmatter : this.known.get(file);
	}

	// The properties of a note, under the names of the plugin
	private read(file: TFile): Frontmatter | undefined {
		const raw = this.raw(file);
		return raw && this.properties().read(raw);
	}

	fileName(type: MediaType, tmdbId: number, properties: Frontmatter): string {
		return fillFileName(this.settings().fileName, noteVariables(properties, type, tmdbId, toLocalDate(new Date()), 'list'));
	}

	// A new note, not written yet. A template that cannot be used never prevents adding a title.
	async compose(type: MediaType, tmdbId: number | null, properties: Frontmatter): Promise<{ name: string; content: string; problem: string }> {
		const { tags, listFormat } = this.settings();
		const templatePath = templateFor(this.settings(), type);
		const safe: Frontmatter = { ...safeProperties(properties), added: parseDate(properties['added']) ?? toLocalDate(new Date()) };
		const variables = noteVariables(safe, type, tmdbId, toLocalDate(new Date()), listFormat);
		let result = this.properties().write({}, { ...safe, tags: fillTags(tags || DEFAULT_TAGS, variables) });
		let body = '';
		let problem = '';
		if (templatePath) {
			const file = this.app.vault.getAbstractFileByPath(templatePath);
			if (file instanceof TFile) {
				const template = splitTemplate(await this.app.vault.cachedRead(file));
				body = fillText(template.body, variables);
				try {
					const extra = parseYaml(quoteVariables(template.properties)) as unknown;
					if (extra && typeof extra === 'object') result = mergeTemplate(result, extra as Frontmatter, variables);
				} catch {
					problem = t('templateInvalid', { path: templatePath });
				}
			} else {
				problem = t('templateMissing', { path: templatePath });
			}
		}
		const order = this.properties().order(result);
		if (order) sortKeys(result, order);
		// Without a number, the tag says that the note is a title
		if (tmdbId === null && !toTags(result['tags']).includes(DEFAULT_TAG)) result['tags'] = [...toTags(result['tags']), DEFAULT_TAG];
		const name = tmdbId === null ? sanitizeFileName(variables['year'] ? `${toText(safe['Title'])} (${variables['year'] as number})` : toText(safe['Title'])) : this.fileName(type, tmdbId, safe);
		return { name, content: `---\n${stringifyYaml(result).trimEnd()}\n---\n${body}`, problem };
	}

	async create(type: MediaType, tmdbId: number | null, properties: Frontmatter, text = ''): Promise<{ file: TFile; problem: string }> {
		const folder = normalizePath(this.settings().folder || '/');
		await this.ensureFolder(folder);
		const { name, content, problem } = await this.compose(type, tmdbId, properties);
		const path = normalizePath(`${folder}/${name}.md`);
		const { adapter } = this.app.vault;
		// Two films can share a name when the number is not in it
		let free = path;
		if (tmdbId === null) for (let i = 2; await adapter.exists(free); i++) free = normalizePath(`${folder}/${name} ${i}.md`);
		else if (await adapter.exists(path)) free = normalizePath(`${folder}/${name} (TMDB-${type === 'Movie' ? 'M' : 'TV'}${tmdbId}).md`);
		// vault.create() refuses to overwrite an existing note
		return { file: await this.app.vault.create(free, text ? `${content.trimEnd()}\n\n${text}\n` : content), problem };
	}

	// Remembers the old name when notes use it, so nothing disappears
	renameProperty(name: string, value: string): void {
		const settings = this.settings();
		const old = settings.propertyNames[name];
		const { [name]: _, ...others } = settings.propertyNames;
		settings.propertyNames = value && value !== name ? { ...others, [name]: value } : others;
		if (!old || old === value) return;
		const isUsed = this.app.vault.getMarkdownFiles().some(file => this.contains(file.path) && old in (this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}));
		const former = (settings.formerNames[name] ?? []).filter(other => other !== value);
		if (isUsed) settings.formerNames = { ...settings.formerNames, [name]: Array.from(new Set([...former, old])) };
	}

	// Names and lists of an existing note become the ones of new notes
	async convert(media: Pick<Media, 'path'>): Promise<UndoEntry | null> {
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

	frontmatter(media: Pick<Media, 'path'>): Frontmatter {
		const file = this.file(media);
		return (file && this.read(file)) ?? {};
	}

	// Changes only the given properties. The text of the note is never touched.
	// skipUnchanged compares with Obsidian's cache, which is late after quick clicks: only for bulk changes.
	async update(media: Pick<Media, 'path'>, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), skipUnchanged = false): Promise<UndoEntry | null> {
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
	preview(media: Pick<Media, 'path'>, changes: (current: Frontmatter) => Frontmatter): { before: Frontmatter; after: Frontmatter } {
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
		return map.write(raw, { ...wanted, ...endStop(current, wanted) });
	}

	// Replaces exact links in the text of the note. Returns the ones that were there.
	async replaceLinks(path: string, links: [string, string][]): Promise<[string, string][]> {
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

	// At the end of the note, once. Returns what was added.
	async appendQuote(path: string, comment: string): Promise<string> {
		const file = this.file({ path });
		if (!file) return '';
		let added = '';
		await this.app.vault.process(file, content => {
			const missing = missingQuote(content, comment);
			if (!missing) return content;
			added = `${content.endsWith('\n') ? '' : '\n'}\n${quoteBlock(missing)}\n`;
			return content + added;
		});
		return added;
	}

	// Returns what restore() needs. Null when the note already had everything.
	async writeKept(path: string, kept: Kept, heading: string, options: BlockOptions): Promise<[string, string] | null> {
		const file = this.file({ path });
		if (!file) return null;
		let change: [string, string] | null = null;
		await this.app.vault.process(file, content => {
			const block = putBlock(content, kept, heading, options);
			if (!block) return content;
			const placed = placeBlock(content, block.before, block.after);
			change = placed.change;
			return placed.content;
		});
		return change;
	}

	// The names and dates of the episodes. null: what the note has goes away.
	async writeEpisodes(path: string, write: ((known: KnownEpisodes) => string) | null): Promise<[string, string] | null> {
		const file = this.file({ path });
		if (!file) return null;
		let change: [string, string] | null = null;
		await this.app.vault.process(file, content => {
			const before = episodesBlock(content);
			const after = write?.(readEpisodes(content)) ?? '';
			if (before.replace(/\r\n/g, '\n') === after) return content;
			const placed = placeBlock(content, before, after);
			change = placed.change;
			return placed.content;
		});
		return change;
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
	async rename(path: string, newPath: string): Promise<boolean> {
		const file = this.file({ path });
		if (!file || path === newPath || this.app.vault.getAbstractFileByPath(newPath)) return false;
		await this.app.fileManager.renameFile(file, newPath);
		return true;
	}

	async trash(media: Pick<Media, 'path'>): Promise<void> {
		const file = this.file(media);
		if (file) await this.app.fileManager.trashFile(file);
	}

	// Makes a deleted note again, with its text and its dates
	async bringBack(path: string, content: string, { ctime, mtime }: { ctime: number; mtime: number }): Promise<boolean> {
		if (this.app.vault.getAbstractFileByPath(path)) return false;
		const folder = path.split('/').slice(0, -1).join('/');
		if (folder) await this.ensureFolder(folder);
		await this.app.vault.create(path, content, { ctime, mtime });
		return true;
	}

	// isMore: the end of the previous change, undone with it
	// False: it could not be saved. The notes are changed all the same.
	async saveUndo(entries: UndoEntry[], created: CreatedNote[] = [], isMore = false): Promise<boolean> {
		if (entries.length + created.length === 0) return true;
		try {
			const before = isMore ? await this.undoLog.read() : null;
			const log: UndoLog = { date: new Date().toISOString(), entries: [...before?.entries ?? [], ...entries.map(packEntry)], created: [...before?.created ?? [], ...created] };
			return await this.undoLog.write(log);
		} catch (error) {
			console.warn('Seen & Noted: no way back is saved', error);
			return false;
		}
	}

	// Asked before changing many notes
	get undoFile(): JsonFile<unknown> {
		return this.undoLog;
	}

	// Puts back what one change replaced. Null: the note is gone. False: everything was changed again since then.
	async restore({ path, before, after, oldPath, links, names, order, added, block }: UndoEntry): Promise<boolean | null> {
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
		const log = await this.undoLog.read();
		const at = Date.parse(log?.date ?? '') || 0;
		if (!log || at === 0) return null;
		const { entries, created = [] } = log;
		return { at, paths: Array.from(new Set([...entries, ...created].map(({ path }) => path))) };
	}

	// What this writes in notes made by the last import is still its work: undoing it takes them away
	async asPartOfImport(action: () => Promise<void>): Promise<void> {
		const mtimeOf = (path: string) => this.file({ path })?.stat.mtime;
		const log = await this.undoLog.read();
		const intact = new Set((log?.created ?? []).filter(({ path, mtime }) => mtimeOf(path) === mtime).map(({ path }) => path));
		await action();
		if (!log || intact.size === 0) return;
		const created = (log.created ?? []).map(note => intact.has(note.path) ? { ...note, mtime: mtimeOf(note.path) ?? note.mtime } : note);
		await this.undoLog.write({ ...log, created });
	}

	// When the last bulk change was made. 0: there is none to undo.
	async bulkDate(): Promise<number> {
		return Date.parse((await this.undoLog.read())?.date ?? '') || 0;
	}

	// Stopped halfway, it can be started again: what is already restored is left alone
	async undo(update: (done: number, total: number) => void, isCancelled: () => boolean): Promise<number> {
		const log = await this.undoLog.read();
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
		await this.undoLog.remove();
		return count;
	}

	async ensureFolder(path: string): Promise<void> {
		if (path === '/' || this.app.vault.getAbstractFileByPath(path) instanceof TFolder) return;
		await this.app.vault.createFolder(path);
	}
}
