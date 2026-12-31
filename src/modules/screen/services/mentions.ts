import type { TFile } from 'obsidian';
import { mentionsIn } from '../domain/mentions';
import { parsePage } from '../domain/episodePages';
import type { Media } from '../domain/media';
import type SeenAndNotedPlugin from '../../../main';

export interface NoteMention { file: TFile; line: number; text: string }
const MOST_NOTES = 40;

// What the user wrote about a title in their other notes, the last changed first
export async function findMentions(plugin: SeenAndNotedPlugin, media: Pick<Media, 'path'>): Promise<NoteMention[]> {
	const { app: { metadataCache, vault }, library, lists } = plugin;
	const isOther = (file: TFile): boolean => lists.isList(file) || parsePage(library.raw(file)) !== null;
	const titles = new Set(library.all().map(({ path }) => path));
	const files = Object.entries(metadataCache.resolvedLinks).flatMap(([path, links]) => {
		if (!links[media.path] || titles.has(path)) return [];
		const file: TFile | null = vault.getFileByPath(path);
		return file && !isOther(file) ? [file] : [];
	}).sort((a, b) => b.stat.mtime - a.stat.mtime).slice(0, MOST_NOTES);
	const found = await Promise.all(files.map(async file => {
		const cache = metadataCache.getFileCache(file);
		const links = (cache?.links ?? []).filter(({ link }) => metadataCache.getFirstLinkpathDest(link.split('#')[0] ?? '', file.path)?.path === media.path);
		return mentionsIn(await vault.cachedRead(file), links.map(({ position }) => ({ line: position.start.line })),
			(cache?.headings ?? []).map(({ position, level }) => ({ line: position.start.line, level })),
			(cache?.sections ?? []).map(({ position }) => ({ start: position.start.line, end: position.end.line })),
		).map(mention => ({ file, ...mention }));
	}));
	return found.flat();
}
