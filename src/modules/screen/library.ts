import type { Unreadable } from './services/jsonFile';
import { NoteStore } from './services/noteStore';
import { parseViewings, withCompany, type Viewing } from './domain/viewings';
import { Events, normalizePath, parseYaml, stringifyYaml, TFile, type App } from 'obsidian';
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
import { endStop } from './domain/stopped';
import { withEstimate } from './domain/watchDates';
import { PropertyMap, sortKeys } from './domain/propertyMap';
import { noteMap } from './domain/noteProperties';
import { DEFAULT_TAGS, fillFileName, fillTags, fillText, mergeTemplate, noteVariables, quoteVariables, safeProperties, splitTemplate, isTemplate, templateFor } from './domain/template';
import { defaultLanguage, t } from './i18n';
import type { SeenAndNotedSettings } from './settings';

// They only say how the titles are shown. Any other setting, known or not, may change what the notes say.
const SHOWN_ONLY = new Set<string>(['sort', 'descending', 'libraryGroup', 'libraryLayout', 'posterWidth', 'filtersOpen', 'views', 'cardInfo', 'listInfo', 'tabOrder'] satisfies (keyof SeenAndNotedSettings)[]);
const readingOf = (settings: SeenAndNotedSettings) => JSON.stringify(settings, (key, value: unknown) => SHOWN_ONLY.has(key) ? undefined : value);

// The notes are the only source of truth: everything here is read from Obsidian's own cache
export class Library extends Events {
	private items: Media[] | null = null;
	readonly notes: NoteStore;
	// What each note gave, to read again only the ones that changed
	private parsed = new Map<string, { properties: Frontmatter | undefined; mtime: number; media: Media | null }>();
	// The settings under which they were read
	private readWith = '';
	private timer: number | null = null;

	constructor(private readonly app: App, private readonly settings: () => SeenAndNotedSettings, undoPath: string, report?: (found: Unreadable) => void, track: <T>(work: Promise<T>) => Promise<T> = work => work) {
		super();
		this.notes = new NoteStore(app, () => this.properties(), undoPath, report, endStop, track);
	}

	// A note or a setting changed: the next one who asks gets them read again
	invalidate(): void {
		this.items = null;
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.trigger('changed');
		}, 150);
	}

	dispose(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.notes.stop();
	}

	contains(path: string): boolean {
		const folder = normalizePath(this.settings().folder || '/');
		return path.endsWith('.md') && !isTemplate(this.settings(), path) && (folder === '/' || path.startsWith(`${folder}/`));
	}

	all(): Media[] {
		if (!this.items) {
			const reading = readingOf(this.settings());
			if (reading !== this.readWith) this.parsed.clear();
			this.readWith = reading;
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
		const properties = this.notes.raw(file);
		const { mtime } = file.stat;
		const known = this.parsed.get(file.path);
		if (known && known.properties === properties && known.mtime === mtime) return known.media;
		const media = this.parse(file);
		this.parsed.set(file.path, { properties, mtime, media });
		return media;
	}

	private parse(file: TFile): Media | null {
		const properties = this.notes.read(file);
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
		const viewings = parseViewings(this.notes.frontmatter(media));
		return hasFeature(this.settings().hiddenFeatures, 'ratings') ? viewings : viewings.map(viewing => ({ ...viewing, rating: null }));
	}

	// The day written in the note: the dates of a file can change when a vault is copied.
	// A copied file is new, but keeps the date of its last change.
	createdAt(media: Pick<Media, 'path'>): number | null {
		const file = this.notes.file(media);
		if (!file) return null;
		const made = Math.min(file.stat.ctime, file.stat.mtime);
		const added = parseDate(this.properties().value(this.notes.raw(file) ?? {}, 'added'));
		// The file knows the hour too, when it is still the right one
		return added === null || added === toLocalDate(new Date(made)) ? made : Date.parse(`${added}T12:00:00`);
	}

	find(type: MediaType, tmdbId: number): Media | undefined {
		return this.all().find(media => media.type === type && media.tmdbId === tmdbId);
	}

	at(path: string): Media | undefined {
		return this.contains(path) ? this.all().find(media => media.path === path) : undefined;
	}

	properties(): PropertyMap {
		return noteMap(this.settings());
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

	async create(type: MediaType, tmdbId: number | null, properties: Frontmatter, text = '', isByHand = false): Promise<{ file: TFile; problem: string }> {
		const folder = normalizePath(this.settings().folder || '/');
		await this.notes.ensureFolder(folder);
		const { name, content, problem } = await this.compose(type, tmdbId, properties);
		const path = normalizePath(`${folder}/${name}.md`);
		const { adapter } = this.app.vault;
		// Two films can share a name when the number is not in it
		let free = path;
		if (tmdbId === null) for (let i = 2; await adapter.exists(free); i++) free = normalizePath(`${folder}/${name} ${i}.md`);
		else if (await adapter.exists(path)) free = normalizePath(`${folder}/${name} (TMDB-${type === 'Movie' ? 'M' : 'TV'}${tmdbId}).md`);
				return { file: await this.notes.create(free, text ? `${content.trimEnd()}\n\n${text}\n` : content, isByHand), problem };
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

	// At the end of the note, once. Returns what was added.
	async appendQuote(path: string, comment: string): Promise<string> {
		const back = await this.notes.edit(path, content => {
			const missing = missingQuote(content, comment);
			if (!missing) return null;
			const added = `${content.endsWith('\n') ? '' : '\n'}\n${quoteBlock(missing)}\n`;
			return { content: content + added, back: { added } };
		});
		return back?.added ?? '';
	}

	// Returns what restore() needs. Null when the note already had everything.
	async writeKept(path: string, kept: Kept, heading: string, options: BlockOptions): Promise<[string, string] | null> {
		return this.notes.writeBlock(path, content => putBlock(content, kept, heading, options));
	}

	// The names and dates of the episodes. null: what the note has goes away.
	async writeEpisodes(path: string, write: ((known: KnownEpisodes) => string) | null, isByHand = false): Promise<[string, string] | null> {
		return this.notes.writeBlock(path, content => {
			const before = episodesBlock(content);
			const after = write?.(readEpisodes(content)) ?? '';
			return before.replace(/\r\n/g, '\n') === after ? null : { before, after };
		}, isByHand);
	}

}
