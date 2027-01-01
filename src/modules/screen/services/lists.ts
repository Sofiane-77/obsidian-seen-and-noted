import { getFrontMatterInfo, normalizePath, parseYaml, TFile, type App } from 'obsidian';
import { sanitizeFileName } from '../domain/filename';
import { moveItem, parseItems, writeItems, type ListItem, type NewItem } from '../domain/lists';
import type { Media, MediaType } from '../domain/media';
import { linkedTitle, titleUrl, toPlainText, type SharedItem } from '../domain/shareList';
import { normalize } from '../domain/search';
import { t } from '../i18n';
import type { Library } from '../library';
import type { SeenAndNotedSettings } from '../settings';
import { UserError } from '../../../core/userError';

// The number is there even when the title is not in the library
export interface Entry extends ListItem { media: Media | null; number: { type: MediaType; id: number } | null }
export interface TitleList {
	path: string;
	name: string;
	isRanked: boolean;
	entries: Entry[];
}

const PROPERTY = 'seen-and-noted';

// From the text itself: Obsidian's cache is late after quick clicks
function isRanked(content: string): boolean {
	try {
		return (parseYaml(getFrontMatterInfo(content).frontmatter) as Record<string, unknown> | null)?.['ranked'] === true;
	} catch {
		return false;
	}
}

// Lists are notes with "seen-and-noted: list" in their properties, anywhere in the vault. The notes of the titles never change.
export class Lists {
	constructor(private readonly app: App, private readonly library: Library, private readonly settings: () => SeenAndNotedSettings) {}

	private properties(file: TFile): Record<string, unknown> {
		return this.library.notes.raw(file) ?? {};
	}

	isList(file: unknown): file is TFile {
		return file instanceof TFile && file.extension === 'md' && this.properties(file)[PROPERTY] === 'list';
	}

	async all(): Promise<TitleList[]> {
		const byPath = new Map(this.library.all().map(media => [media.path, media]));
		const files = this.app.vault.getMarkdownFiles().filter(file => this.isList(file));
		const lists = await Promise.all(files.map(file => this.read(file, byPath)));
		return lists.sort((a, b) => a.name.localeCompare(b.name));
	}

	private async read(file: TFile, byPath: Map<string, Media>): Promise<TitleList> {
		const entries = parseItems(await this.app.vault.cachedRead(file)).map(item => ({ ...item, media: byPath.get(this.target(item.link, file.path)) ?? null, number: linkedTitle(item.link) }));
		return { path: file.path, name: file.basename, isRanked: this.properties(file)['ranked'] === true, entries };
	}

	private target(link: string, from: string): string {
		const path = this.app.metadataCache.getFirstLinkpathDest(link, from)?.path;
		if (path) return path;
		const number = linkedTitle(link);
		return number ? this.library.find(number.type, number.id)?.path ?? '' : '';
	}

	private file(path: string): TFile {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) throw new UserError(t('listGone'));
		return file;
	}

	async find(name: string): Promise<TitleList | undefined> {
		return (await this.all()).find(list => normalize(list.name) === normalize(name.trim()));
	}

	private freePath(folder: string, name: string): string {
		if (!name.trim()) throw new UserError(t('listNameMissing'));
		const path = normalizePath(`${folder}/${sanitizeFileName(name)}.md`);
		if (this.app.vault.getAbstractFileByPath(path)) throw new UserError(t('listExists'));
		return path;
	}

	private folder(): string {
		return normalizePath(`${this.settings().folder || '/'}/${t('listFolder')}`);
	}

	// Throws when a list cannot have this name
	checkName(name: string): void {
		this.freePath(this.folder(), name);
	}

	async create(name: string, isRanked: boolean, titles: Pick<Media, 'path' | 'title'>[] = [], extra = ''): Promise<string> {
		return this.write(name, isRanked, path => titles.flatMap(media => this.newItem(media, path) ?? []), extra, true);
	}

	// A link to the note of each title, or to TMDB when there is none
	async createShared(name: string, isRanked: boolean, titles: (SharedItem & { media: Pick<Media, 'path' | 'title'> | null })[], isByHand = true): Promise<string> {
		return this.write(name, isRanked, path => titles.flatMap(({ media, type, id, title, year, comment }) => {
			const note = media && this.newItem(media, path)?.text;
			const label = toPlainText(title) || t('untitled');
			const text = note ?? (type && id !== null ? `[${year ? `${label} (${year})` : label}](${titleUrl(type, id)})` : '');
			return text ? [{ text: [text, toPlainText(comment)].filter(Boolean).join(' '), below: [] }] : [];
		}), '', isByHand);
	}

	private async write(name: string, isRanked: boolean, makeItems: (path: string) => NewItem[], extra: string, isByHand: boolean): Promise<string> {
		const folder = this.folder();
		const path = this.freePath(folder, name);
		await this.library.notes.ensureFolder(folder);
		const items = makeItems(path);
		await this.library.notes.create(path, writeItems(`---\n${PROPERTY}: list\nranked: ${isRanked}\n${extra}---\n`, items, isRanked), isByHand);
		return path;
	}

	// The ranking made with duels. It can be renamed and moved: a property tells it apart.
	async findDuel(type: MediaType): Promise<TitleList | undefined> {
		return (await this.all()).find(({ path }) => this.properties(this.file(path))['duel'] === type);
	}

	async createDuel(type: MediaType, titles: Media[]): Promise<string> {
		const name = t(type === 'Movie' ? 'duelMovies' : 'duelShows');
		let free = name;
		for (let i = 2; await this.find(free); i++) free = `${name} ${i}`;
		return this.create(free, true, titles, `duel: ${type}\n`);
	}

	async rename(path: string, name: string): Promise<string> {
		const file = this.file(path);
		if (sanitizeFileName(name) === file.basename) return path;
		const newPath = this.freePath(file.parent?.path ?? '/', name);
		await this.app.fileManager.renameFile(file, newPath);
		return newPath;
	}

	async trash(path: string): Promise<void> {
		await this.app.fileManager.trashFile(this.file(path));
	}

	private newItem(media: Pick<Media, 'path' | 'title'>, path: string): NewItem | null {
		const file = this.library.notes.file(media);
		return file && { text: this.app.fileManager.generateMarkdownLink(file, path, '', media.title.replace(/[[\]|]/g, '')), below: [] };
	}

	private async change(path: string, change: (items: ListItem[]) => NewItem[] | null): Promise<void> {
		await this.app.vault.process(this.file(path), content => {
			const items = change(parseItems(content));
			return items ? writeItems(content, items, isRanked(content)) : content;
		});
	}

	async add(path: string, media: Media): Promise<void> {
		const item = this.newItem(media, path);
		if (item) await this.change(path, items => items.some(({ link }) => this.target(link, path) === media.path) ? null : [...items, item]);
	}

	// Returns the ones that were not in it yet
	async addAll(path: string, titles: Media[]): Promise<Media[]> {
		let added: Media[] = [];
		await this.change(path, items => {
			const known = new Set(items.map(({ link }) => this.target(link, path)));
			added = titles.filter(media => !known.has(media.path));
			return added.length > 0 ? [...items, ...added.flatMap(media => this.newItem(media, path) ?? [])] : null;
		});
		return added;
	}

	async removeAll(path: string, titles: Media[]): Promise<void> {
		const paths = new Set(titles.map(media => media.path));
		await this.change(path, items => items.filter(({ link }) => !paths.has(this.target(link, path))));
	}

	// Before a title of the list, or at the end
	async insert(path: string, media: Media, before: Pick<Media, 'path'> | null): Promise<void> {
		const item = this.newItem(media, path);
		if (!item) return;
		await this.change(path, items => {
			if (items.some(({ link }) => this.target(link, path) === media.path)) return null;
			const place = before ? items.findIndex(({ link }) => this.target(link, path) === before.path) : -1;
			return place < 0 ? [...items, item] : [...items.slice(0, place), item, ...items.slice(place)];
		});
	}

	async removeTitle(path: string, media: Media): Promise<void> {
		await this.change(path, items => items.filter(({ link }) => this.target(link, path) !== media.path));
	}

	// Two lines about the same title after a merge: the second goes, unless something is written there
	async removeTwins(path: string, media: Pick<Media, 'path'>): Promise<void> {
		await this.change(path, items => {
			const twins = items.filter(({ link }) => this.target(link, path) === media.path);
			const left = items.filter(item => item === twins[0] || !twins.includes(item) || item.comment !== '' || item.below.length > 0);
			return left.length < items.length ? left : null;
		});
	}

	// The note can have changed since it was drawn: the line must still be the same
	async remove(path: string, index: number, text: string): Promise<void> {
		await this.change(path, items => items[index]?.text === text ? items.filter((_, i) => i !== index) : null);
	}

	async move(path: string, from: number, to: number, text: string): Promise<void> {
		await this.change(path, items => items[from]?.text === text ? moveItem(items, from, to) : null);
	}

	async setRanked(path: string, isRanked: boolean): Promise<void> {
		const file = this.file(path);
		await this.app.fileManager.processFrontMatter(file, (properties: Record<string, unknown>) => { properties['ranked'] = isRanked; });
		await this.app.vault.process(file, content => writeItems(content, parseItems(content), isRanked));
	}
}
