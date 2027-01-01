import { getFrontMatterInfo, normalizePath, parseYaml, TFile, type App } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { sanitizeFileName } from '../domain/filename';
import type { Media } from '../domain/media';
import { newTitle } from '../domain/importedTitle';
import { tasteOf } from '../domain/taste';
import { readFriend, writeFriend, type FriendList } from '../domain/together';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { findOnTmdb } from './importer';
import { runPool } from '../../../core/pool';
import { UserError } from '../../../core/userError';

export interface Friend extends FriendList { path: string }
export interface Shared { name: string; hasSeen: boolean; hasRatings: boolean }

// Each one is a search
const IDENTIFIED = 300;
const PROPERTY = 'seen-and-noted';

export function readText(text: string): FriendList {
	let properties: unknown = null;
	try {
		properties = parseYaml(getFrontMatterInfo(text).frontmatter);
	} catch {
		// Their titles can still be read
	}
	return readFriend(text, typeof properties === 'object' && properties !== null ? properties as Record<string, unknown> : {});
}

// People to watch with. Each one is a note with "seen-and-noted: friend", anywhere in the vault: in a shared folder it is always the latest one.
export class Friends {
	constructor(private readonly app: App, private readonly plugin: ScreenModule) {}

	async all(): Promise<Friend[]> {
		const files = this.app.vault.getMarkdownFiles().filter(file => this.isFriend(file));
		const friends = await Promise.all(files.map(async file => {
			const friend = readText(await this.app.vault.cachedRead(file));
			return { ...friend, name: friend.name || file.basename, path: file.path };
		}));
		return friends.sort((a, b) => a.name.localeCompare(b.name));
	}

	private isFriend(file: TFile): boolean {
		return this.plugin.library.notes.raw(file)?.[PROPERTY] === 'friend';
	}

	// A list from elsewhere has names only. One without a sure match stays by its name: it is still known in the library.
	async identify({ watchlist, seen }: FriendList, onProgress: (done: number, total: number) => void, isStopped: () => boolean): Promise<void> {
		const unknown = [...watchlist, ...seen].filter(({ id }) => id === null).slice(0, IDENTIFIED);
		if (unknown.length === 0 || !this.plugin.settings.apiKey) return;
		let done = 0;
		await runPool(unknown, 4, async item => {
			const title = newTitle({ title: item.title, year: Number(item.year) || null });
			const found = await findOnTmdb(this.plugin, { ...title, language: this.plugin.language() }) ?? await findOnTmdb(this.plugin, title);
			if (found) Object.assign(item, { type: found.type, id: found.id });
			onProgress(++done, unknown.length);
		}, isStopped);
	}

	// Written again from what was understood: nothing else of the text comes in
	async save(friend: FriendList, replaced: string | null): Promise<string> {
		const { vault } = this.app;
		const text = writeFriend({ ...friend, updated: friend.updated || toLocalDate(new Date()) }, { watchlist: t('watchlistOf'), seen: t('seenOf') });
		const known = replaced ? vault.getAbstractFileByPath(replaced) : null;
		if (known instanceof TFile) {
			await this.plugin.library.notes.process(known, () => text);
			return known.path;
		}
		if (!sanitizeFileName(friend.name).trim()) throw new UserError(t('friendNameMissing'));
		const folder = normalizePath(`${this.plugin.settings.folder || '/'}/${t('friendFolder')}`);
		await this.plugin.library.notes.ensureFolder(folder);
		let path = '';
		for (let i = 1; !path || vault.getAbstractFileByPath(path); i++) path = normalizePath(`${folder}/${sanitizeFileName(friend.name)}${i > 1 ? ` ${i}` : ''}.md`);
		return (await vault.create(path, text)).path;
	}

	async remove(path: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (file instanceof TFile) await this.app.fileManager.trashFile(file);
	}

	// The one of the user, to send. Nothing leaves the vault here.
	async mine({ name, hasSeen, hasRatings }: Shared): Promise<string> {
		const { library, suggestions } = this.plugin;
		const all = library.all();
		const newest = (a: Media, b: Media) => (library.createdAt(b) ?? 0) - (library.createdAt(a) ?? 0);
		const line = ({ title, year, type, tmdbId, rating }: Media) => ({ title, year: String(year ?? ''), type, id: tmdbId, rating: hasRatings ? rating : null });
		const isWaiting = ({ status }: Media) => status === 'Watchlist';
		return writeFriend({
			name: name.trim(), updated: toLocalDate(new Date()),
			watchlist: all.filter(isWaiting).sort(newest).map(line), seen: hasSeen ? all.filter(media => !isWaiting(media)).sort(newest).map(line) : [],
			taste: hasSeen && hasRatings && all.some(({ rating }) => rating !== null) ? tasteOf(all, await suggestions.genreKey()) : null,
		}, { watchlist: t('watchlistOf'), seen: t('seenOf') });
	}
}
