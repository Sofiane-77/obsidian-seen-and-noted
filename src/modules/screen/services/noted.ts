import { isTemplate } from '../domain/template';
import { isInLibrary, isNotedTag, notedKey, notedTags, readNoted } from '../domain/noted';
import { mediaKey } from '../domain/media';
import type { SharedItem } from '../domain/shareList';
import type SeenAndNotedPlugin from '../../../main';

export interface NotedTitle { key: string; item: SharedItem; path: string }

// Reads the notes, never writes in them
export class NotedTitles {
	// The ones shown last
	private readonly shown = new Set<string>();

	constructor(private readonly plugin: SeenAndNotedPlugin) {}

	async find(): Promise<NotedTitle[]> {
		const { app, library, settings } = this.plugin;
		if (!this.plugin.shows('noted')) return [];
		const tags = notedTags(settings.notedTag);
		const files = app.vault.getMarkdownFiles().filter(({ path }) => !isTemplate(settings, path)).sort((a, b) => b.stat.mtime - a.stat.mtime);
		const items = library.all();
		const known = new Set(items.flatMap(({ type, tmdbId }) => tmdbId === null ? [] : mediaKey(type, tmdbId)));
		const found = new Map<string, NotedTitle>();
		for (const file of files) {
			// Obsidian already knows the tags, and leaves out the ones in code
			const places = (app.metadataCache.getFileCache(file)?.tags ?? []).filter(({ tag }) => isNotedTag(tag, tags));
			if (places.length === 0) continue;
			const lines = (await app.vault.cachedRead(file)).split(/\r?\n/);
			for (const number of new Set(places.map(({ position }) => position.start.line))) {
				for (const item of readNoted(lines[number] ?? '', tags)) {
					const key = notedKey(item);
					if (!found.has(key) && !this.isSettled(key, known) && !isInLibrary(item, items)) found.set(key, { key, item, path: file.path });
				}
			}
		}
		for (const key of found.keys()) this.shown.add(key);
		return Array.from(found.values());
	}

	// Ignored, or added under another name. Comes back when the title leaves the library.
	private isSettled(key: string, known: Set<string>): boolean {
		const settled = this.plugin.settings.notedAs[key];
		return settled === '' || (settled !== undefined && known.has(settled));
	}

	ignored(): number {
		return Object.values(this.plugin.settings.notedAs).filter(title => title === '').length;
	}

	// title: the one it was, as movie-949. Empty: not wanted.
	async settle(key: string, title: string): Promise<void> {
		if (!this.shown.has(key)) return;
		this.plugin.settings.notedAs = { ...this.plugin.settings.notedAs, [key]: title };
		await this.plugin.keepSettings();
	}

	async takeBack(key: string | null = null): Promise<void> {
		const { settings } = this.plugin;
		settings.notedAs = Object.fromEntries(Object.entries(settings.notedAs).filter(([name, title]) => key === null ? title !== '' : name !== key));
		await this.plugin.keepSettings();
	}
}
