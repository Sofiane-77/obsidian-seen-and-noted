import { moment, normalizePath, TFile, type App } from 'obsidian';
import { hasFeature } from '../domain/features';
import { outOf } from '../domain/rating';
import { dailyLine, insertedText, insertLine } from '../domain/dailyNote';
import { toLocalDate } from '../domain/dates';
import { ratingOf, type MediaType } from '../domain/media';
import { toText, type Frontmatter } from '../domain/frontmatter';
import { noteVariables, safeProperties } from '../domain/template';
import { ratingNumber, t } from '../i18n';
import type { Library } from '../library';
import type { UndoEntry } from './noteStore';
import type { SeenAndNotedSettings } from '../settings';

// Only what is used here: the types of moment are not found by every tool
const dateOf = moment as unknown as (date?: string, format?: string) => { format(pattern: string): string };
const strictDate = moment as unknown as (text: string, format: string, isStrict: true) => { isValid(): boolean; format(pattern: string): string };

export interface DailyOptions { folder: string; format: string; template: string }

async function readJson(app: App, path: string): Promise<unknown> {
	const { adapter } = app.vault;
	const file = `${app.vault.configDir}/${path}`;
	try {
		return await adapter.exists(file) ? JSON.parse(await adapter.read(file)) as unknown : null;
	} catch {
		return null;
	}
}

// The daily notes as the user set them: Periodic Notes when it handles them, or the core plugin
export async function readOptions(app: App): Promise<DailyOptions> {
	const plugins = await readJson(app, 'community-plugins.json');
	const periodic = Array.isArray(plugins) && plugins.includes('periodic-notes')
		? (await readJson(app, 'plugins/periodic-notes/data.json') as { daily?: Frontmatter } | null)?.daily : undefined;
	const options = periodic?.['enabled'] ? periodic : await readJson(app, 'daily-notes.json') as Frontmatter | null ?? {};
	return { folder: toText(options['folder']), format: toText(options['format']) || 'YYYY-MM-DD', template: toText(options['template']) };
}

// The day a note is about, or null when it is not a daily note
export function dayOfNote(path: string, { folder, format }: DailyOptions): string | null {
	const root = folder ? `${normalizePath(folder)}/`.replace(/^\/$/, '') : '';
	if (!path.endsWith('.md') || !path.startsWith(root)) return null;
	const date = strictDate(path.slice(root.length, -3), format, true);
	return date.isValid() ? date.format('YYYY-MM-DD') : null;
}

async function newContent(app: App, template: string, title: string): Promise<string> {
	if (!template) return '';
	const path = normalizePath(template);
	const file = app.vault.getAbstractFileByPath(path) ?? app.vault.getAbstractFileByPath(`${path}.md`);
	if (!(file instanceof TFile)) return '';
	const now = dateOf();
	return (await app.vault.cachedRead(file))
		.replace(/{{\s*(date|time)\s*(?::([^}]*))?}}/gi, (_, name: string, format?: string) => now.format(format?.trim() || (name.toLowerCase() === 'date' ? 'YYYY-MM-DD' : 'HH:mm')))
		.replace(/{{\s*title\s*}}/gi, () => title);
}

export interface SeenTitle {
	inBatch?: boolean;
	path: string;
	type: MediaType;
	tmdbId: number | null;
	title: string;
	properties: Frontmatter;
}

// Writes the title in the daily note of that day. Only the note of today is created when it is missing.
// Returns what was added, to undo it.
export async function writeInDailyNote(app: App, library: Library, settings: SeenAndNotedSettings, seen: SeenTitle, date: string): Promise<UndoEntry | null> {
	const file = library.notes.file(seen);
	if (!file) return null;
	const { folder, format, template } = await readOptions(app);
	const path = normalizePath(`${folder}/${dateOf(date, 'YYYY-MM-DD').format(format)}.md`);
	let note = app.vault.getAbstractFileByPath(path);
	if (!note) {
		if (date !== toLocalDate(new Date())) return null;
		const name = path.split('/').pop() ?? path;
		const parent = path.slice(0, -name.length - 1);
		if (parent) await library.notes.ensureFolder(parent);
		note = await app.vault.create(path, await newContent(app, template, name.replace(/\.md$/, '')));
	}
	if (!(note instanceof TFile)) return null;

	const link = app.fileManager.generateMarkdownLink(file, path, '', seen.title.replace(/[[\]|]/g, ''));
	const rating = hasFeature(settings.hiddenFeatures, 'ratings') ? ratingOf(seen.properties) ?? 0 : 0;
	const line = dailyLine(settings.dailyLine || t('dailyLineDefault'), {
		...noteVariables(safeProperties(seen.properties), seen.type, seen.tmdbId ?? 0, date, 'list'),
		link, lien: link, watched: date, rating: rating > 0 ? `${ratingNumber(rating)}/${outOf()}` : '',
	});
	// The same film is written once a day, even if the line was edited since
	const mark = line.includes(link) ? link : line;
	const back = await library.notes.edit(path, content => {
		if (!mark.trim() || content.includes(mark)) return null;
		const result = insertLine(content, line, settings.dailyHeading);
		return { content: result, back: { added: insertedText(content, result) } };
	}, !seen.inBatch);
	return back?.added ? { path, before: {}, after: {}, added: back.added } : null;
}
