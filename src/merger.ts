import type { LinkCache, TFile } from 'obsidian';
import type { Frontmatter, Media } from './domain/media';
import { mergeAll, needsSeasons, textsToAdd, weight, type Merged, type SeasonSize } from './domain/merge';
import { t } from './i18n';
import type { UndoEntry } from './library';
import type SeenAndNotedPlugin from './main';

export interface MergePlan extends Merged {
	kept: Media;
	others: Media[];
	before: Frontmatter;
	texts: string[];
	// Notes with a link to the ones that go away
	linked: TFile[];
	seasons: SeasonSize[];
}

const properties = (plugin: SeenAndNotedPlugin, media: Media): Frontmatter => plugin.library.properties().readOnly(plugin.library.raw(fileOf(plugin, media)) ?? {});

function fileOf(plugin: SeenAndNotedPlugin, media: Media): TFile {
	const file = plugin.library.file(media);
	if (!file) throw new Error(`Note not found: ${media.path}`);
	return file;
}

export async function heaviest(plugin: SeenAndNotedPlugin, group: Media[]): Promise<Media | undefined> {
	const all = await Promise.all(group.map(async media => ({ media, weight: weight(properties(plugin, media), await plugin.app.vault.cachedRead(fileOf(plugin, media))) })));
	return all.sort((a, b) => b.weight - a.weight)[0]?.media;
}

// What a merge would do. Nothing is written.
export async function planMerge(plugin: SeenAndNotedPlugin, kept: Media, others: Media[]): Promise<MergePlan> {
	const { app: { vault, metadataCache }, tmdb } = plugin;
	const before = properties(plugin, kept);
	const notes = others.map(media => properties(plugin, media));
	const isNeeded = kept.type === 'Series' && kept.tmdbId !== null && needsSeasons([before, ...notes]);
	const seasons = isNeeded ? ((await tmdb.details(kept.type, kept.tmdbId ?? 0)).seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })) : [];
	const [text = '', ...texts] = await Promise.all([kept, ...others].map(media => vault.read(fileOf(plugin, media))));
	const gone = new Set(others.map(({ path }) => path));
	const linked = Object.entries(metadataCache.resolvedLinks)
		.flatMap(([path, links]) => !gone.has(path) && Object.keys(links).some(link => gone.has(link)) ? vault.getFileByPath(path) ?? [] : []);
	return { ...mergeAll(before, notes, seasons), kept, others, before, texts: textsToAdd(text, texts), linked, seasons };
}

// Each link to a note that goes away, and the same one to the kept note
function newLinks({ app: { metadataCache, fileManager } }: SeenAndNotedPlugin, file: TFile, kept: TFile, gone: ReadonlySet<string>): [string, string][] {
	const cache = metadataCache.getFileCache(file);
	const all: Pick<LinkCache, 'link' | 'original' | 'displayText'>[] = [...cache?.links ?? [], ...cache?.embeds ?? [], ...cache?.frontmatterLinks ?? []];
	const links = new Map<string, string>();
	for (const { link, original, displayText } of all) {
		const [path = '', ...rest] = link.split('#');
		if (!gone.has(metadataCache.getFirstLinkpathDest(path, file.path)?.path ?? '')) continue;
		const subpath = rest.length > 0 ? `#${rest.join('#')}` : '';
		const [, mark = '', alias = ''] = /^(!?)\[\[[^\]|]*(\|[^\]]*)?\]\]$/.exec(original) ?? [];
		const isWiki = /^!?\[\[/.test(original);
		links.set(original, isWiki ? `${mark}[[${metadataCache.fileToLinktext(kept, file.path)}${subpath}${alias}]]`
			: `${original.startsWith('!') ? '!' : ''}${fileManager.generateMarkdownLink(kept, file.path, subpath, displayText ?? '').replace(/^!/, '')}`);
	}
	return Array.from(links);
}

function replaceIn(value: unknown, links: [string, string][]): unknown {
	if (typeof value === 'string') return links.reduce((text, [from, to]) => text.split(from).join(to), value);
	return Array.isArray(value) ? value.map(item => replaceIn(item, links)) : value;
}

// The kept note receives everything, the links follow and the other notes go to the trash. One change to undo.
export async function applyMerge(plugin: SeenAndNotedPlugin, { kept, others, seasons }: MergePlan): Promise<void> {
	const { app: { vault, fileManager }, library, lists } = plugin;
	// The notes can have changed while the window was open
	const { texts, linked } = await planMerge(plugin, kept, others);
	const target = fileOf(plugin, kept);
	const gone = others.map(media => ({ media, file: fileOf(plugin, media), properties: properties(plugin, media) }));
	const removed = await Promise.all(gone.map(async ({ file }) => ({ path: file.path, content: await vault.read(file), dates: { ctime: file.stat.ctime, mtime: file.stat.mtime } })));
	const paths = new Set(removed.map(({ path }) => path));
	const links = new Map(linked.map(file => [file, newLinks(plugin, file, target, paths)]));

	const changed: { file: TFile; before: string; after: string; entries: UndoEntry[] }[] = [];
	const change = async (file: TFile, action: () => Promise<UndoEntry[]>) => {
		const step = { file, before: await vault.read(file), after: '', entries: [] as UndoEntry[] };
		changed.push(step);
		step.entries = await action();
		step.after = await vault.read(file);
	};
	const undo = async (): Promise<boolean> => {
		let isDone = false;
		for (const { path, content, dates } of removed) if (!vault.getAbstractFileByPath(path)) isDone = await library.bringBack(path, content, dates) || isDone;
		for (const { file, before, after, entries } of [...changed].reverse()) {
			if (vault.getAbstractFileByPath(file.path) !== file) continue;
			// Nothing else was written there since then: exactly as it was
			let isSame = false;
			await vault.process(file, content => {
				isSame = content === after || after === '';
				return isSame ? before : content;
			});
			if (!isSame) for (const entry of [...entries].reverse()) await library.restore({ ...entry, path: file.path });
		}
		return isDone;
	};

	try {
		await change(target, async () => {
			const map = library.properties();
			const entry = await library.update(kept, current => mergeAll(map.readOnly(current), gone.map(({ properties }) => properties), seasons).changes);
			const added = texts.map(text => `\n\n${text}`).join('');
			if (added) await vault.process(target, content => `${content.trimEnd()}${added}\n`);
			return [...entry ? [entry] : [], ...added ? [{ path: target.path, before: {}, after: {}, added }] : []];
		});
		for (const [file, pairs] of links) {
			if (pairs.length === 0) continue;
			await change(file, async () => {
				const entry: UndoEntry = { path: file.path, before: {}, after: {}, links: await library.replaceLinks(file.path, pairs) };
				await fileManager.processFrontMatter(file, (raw: Frontmatter) => {
					for (const [name, value] of Object.entries(raw)) {
						const next = replaceIn(value, pairs);
						if (JSON.stringify(next) === JSON.stringify(value)) continue;
						entry.before[name] = value;
						entry.after[name] = next;
						raw[name] = next;
					}
				});
				if (lists.isList(file)) await lists.removeTwins(file.path, kept);
				return [entry];
			});
		}
		for (const { file } of gone) await library.trash(file);
	} catch (error) {
		// Stopped halfway: better nothing than a half
		await undo();
		throw error;
	}
	plugin.changes.record(t('merged', { title: kept.title }), undo, { always: true });
}
