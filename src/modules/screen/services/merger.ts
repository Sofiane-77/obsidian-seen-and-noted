import type { LinkCache, TFile } from 'obsidian';
import type { Media } from '../domain/media';
import type { Frontmatter } from '../domain/frontmatter';
import { packEntry, unpackEntry } from '../domain/history';
import { begun, inOne, waysBack, type Pending } from '../domain/pendingUndo';
import { mergeAll, needsSeasons, textsToAdd, weight, type Merged, type SeasonSize } from '../domain/merge';
import { t } from '../i18n';
import type { UndoEntry } from './noteStore';
import { notBack, takeBack } from './takeBack';
import type { ScreenModule } from '../module';

// All that a merge asks of the module
export type MergerNeeds = Pick<ScreenModule, 'app' | 'bulkRunner' | 'changes' | 'describeError' | 'library' | 'lists' | 'mergeLog' | 'tmdb'>;

// The last merge, to undo it even after Obsidian was closed. The files moved since are only known while it is open.
// after: empty until the step is over. since: when it began.
interface MergeStep { path: string; file?: TFile; since?: number; before: string; after: string; entries: UndoEntry[] }

// Obsidian closed in the middle of a step: a note written much later than it began is not the work of the merge
const STEP_TIME = 10_000;
export interface MergeLog extends Pending<MergeLog> {
	at: number;
	title: string;
	removed: { path: string; content: string; dates: { ctime: number; mtime: number } }[];
	// The kept note first
	changed: MergeStep[];
}

export interface MergePlan extends Merged {
	kept: Media;
	others: Media[];
	before: Frontmatter;
	texts: string[];
	// Notes with a link to the ones that go away
	linked: TFile[];
	seasons: SeasonSize[];
}

const properties = (plugin: MergerNeeds, media: Media): Frontmatter => plugin.library.properties().readOnly(plugin.library.notes.raw(fileOf(plugin, media)) ?? {});

function fileOf(plugin: MergerNeeds, media: Media): TFile {
	const file = plugin.library.notes.file(media);
	if (!file) throw new Error(`Note not found: ${media.path}`);
	return file;
}

export async function heaviest(plugin: MergerNeeds, group: Media[]): Promise<Media | undefined> {
	const all = await Promise.all(group.map(async media => ({ media, weight: weight(properties(plugin, media), await plugin.app.vault.cachedRead(fileOf(plugin, media))) })));
	return all.sort((a, b) => b.weight - a.weight)[0]?.media;
}

// What a merge would do. Nothing is written.
export async function planMerge(plugin: MergerNeeds, kept: Media, others: Media[]): Promise<MergePlan> {
	const { app: { vault, metadataCache }, tmdb } = plugin;
	const before = properties(plugin, kept);
	const notes = others.map(media => properties(plugin, media));
	const id = [kept, ...others].find(({ tmdbId }) => tmdbId !== null)?.tmdbId ?? null;
	const isNeeded = kept.type === 'Series' && id !== null && needsSeasons([before, ...notes]);
	const seasons = isNeeded ? ((await tmdb.details(kept.type, id)).seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })) : [];
	const [text = '', ...texts] = await Promise.all([kept, ...others].map(media => vault.read(fileOf(plugin, media))));
	const gone = new Set(others.map(({ path }) => path));
	const linked = Object.entries(metadataCache.resolvedLinks)
		.flatMap(([path, links]) => !gone.has(path) && Object.keys(links).some(link => gone.has(link)) ? vault.getFileByPath(path) ?? [] : []);
	return { ...mergeAll(before, notes, seasons), kept, others, before, texts: textsToAdd(text, texts), linked, seasons };
}

// Each link to a note that goes away, and the same one to the kept note
function newLinks({ app: { metadataCache, fileManager } }: MergerNeeds, file: TFile, kept: TFile, gone: ReadonlySet<string>): [string, string][] {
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

// at: an older one whose undo is not over
export async function readMerge({ mergeLog }: MergerNeeds, at?: number): Promise<MergeLog | null> {
	const logs = waysBack(await mergeLog.read());
	const log = at === undefined ? logs[0] : logs.find(log => log.at === at);
	try {
		return log ? { ...log, changed: log.changed.map(step => ({ ...step, entries: step.entries.map(unpackEntry) })) } : null;
	} catch {
		return null;
	}
}

// Changes one of the merges of the file, if it is still there. Null: it is over.
async function keepMerge({ mergeLog }: MergerNeeds, at: number, change: (log: MergeLog) => MergeLog | null): Promise<void> {
	const logs = waysBack(await mergeLog.read());
	if (!logs.some(log => log.at === at)) return;
	const left = inOne(logs.flatMap(log => (log.at === at ? change(log) : log) ?? []));
	if (left) await mergeLog.write(left);
	else await mergeLog.remove();
}

// False: the kept note is gone or was moved while Obsidian was closed. Then nothing is touched.
export async function undoMerge(plugin: MergerNeeds, log: MergeLog): Promise<boolean> {
	const { app: { vault }, library } = plugin;
	const steps = log.changed.map(step => ({ ...step, file: vault.getFileByPath(step.file?.path ?? step.path) }));
	if (!steps[0]?.file) return false;
	// Said first: Obsidian can be closed before the end
	await keepMerge(plugin, log.at, saved => ({ ...saved, isBegun: true })).catch(error => console.warn('Seen & Noted: the merge is undone without a trace', error));
	for (const { path, content, dates } of log.removed) await library.notes.bringBack(path, content, dates);
	const { failed } = await takeBack(steps, ({ path }) => [path], async ({ file, before, after, entries, since = 0 }) => {
		if (!file) return;
		// Nothing else was written there since then: exactly as it was
		let isSame = false;
		await library.notes.process(file, content => {
			isSame = content === after || (after === '' && file.stat.mtime - since < STEP_TIME);
			return isSame ? before : content;
		});
		if (!isSame) for (const entry of [...entries].reverse()) await library.notes.restore({ ...entry, path: file.path });
	});
	// The log stays: asked again, it finishes what is left
	if (failed.length > 0) throw notBack(failed, error => plugin.describeError(error));
	// An older merge undone from its message leaves the one of the last
	await keepMerge(plugin, log.at, () => null);
	return true;
}

// The kept note receives everything, the links follow and the other notes go to the trash. One change to undo, with
// its own way back: it is never part of an operation that is running meanwhile.
export async function applyMerge(plugin: MergerNeeds, { kept, others, seasons }: MergePlan): Promise<void> {
	const { app: { vault }, library, lists } = plugin;
	if (!await plugin.bulkRunner.canBeUndone(plugin.mergeLog)) return;
	// The notes can have changed while the window was open
	const { texts, linked } = await planMerge(plugin, kept, others);
	const target = fileOf(plugin, kept);
	const gone = others.map(media => ({ media, file: fileOf(plugin, media), properties: properties(plugin, media) }));
	const removed = await Promise.all(gone.map(async ({ file }) => ({ path: file.path, content: await vault.read(file), dates: { ctime: file.stat.ctime, mtime: file.stat.mtime } })));
	const paths = new Set(removed.map(({ path }) => path));
	const links = new Map(linked.map(file => [file, newLinks(plugin, file, target, paths)]));

	const log: MergeLog = { at: Date.now(), title: kept.title, removed, changed: [] };
	const previous = await plugin.mergeLog.read();
	// Written before each step and after it: Obsidian can be closed at any moment
	const save = () => plugin.mergeLog.write(inOne([{ ...log, changed: log.changed.map(({ file: _, ...step }) => ({ ...step, entries: step.entries.map(packEntry) })) }, ...begun(previous)]) ?? log)
		.catch(error => console.warn('Seen & Noted: the merge can only be undone until Obsidian closes', error));
	const change = async (file: TFile, action: () => Promise<UndoEntry[]>) => {
		const step: MergeStep = { path: file.path, file, since: Date.now(), before: await vault.read(file), after: '', entries: [] };
		log.changed.push(step);
		await save();
		step.entries = await action();
		step.after = await vault.read(file);
		await save();
	};

	try {
		await change(target, async () => {
			const map = library.properties();
			const entry = await library.notes.update(kept, current => mergeAll(map.readOnly(current), gone.map(({ properties }) => properties), seasons).changes, false, true);
			const added = texts.map(text => `\n\n${text}`).join('');
			if (added) await library.notes.process(target, content => `${content.trimEnd()}${added}\n`);
			return [...entry ? [entry] : [], ...added ? [{ path: target.path, before: {}, after: {}, added }] : []];
		});
		for (const [file, pairs] of links) {
			if (pairs.length === 0) continue;
			await change(file, async () => {
				const entry: UndoEntry = { path: file.path, before: {}, after: {}, links: await library.notes.replaceLinks(file.path, pairs, true) };
				await library.notes.processProperties(file, raw => {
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
		for (const { file } of gone) await library.notes.trash(file, true);
	} catch (error) {
		// Stopped halfway: better nothing than a half
		await undoMerge(plugin, log);
		// The one before can still be undone
		if (previous) await plugin.mergeLog.write(previous).catch(() => {});
		throw error;
	}
	plugin.changes.record(t('merged', { title: kept.title }), () => undoMerge(plugin, log), { always: true, name: kept.title, path: target.path, steps: [{ kind: 'merge', at: log.at }], undone: t('mergeUndone', { title: kept.title }) });
}
