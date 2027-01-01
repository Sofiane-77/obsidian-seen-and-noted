import { FileView, getLinkpath, Notice, TFile, type WorkspaceLeaf } from 'obsidian';
import { dayOfNote, readOptions, type DailyOptions } from './dailyNote';
import { dailyKey, isViewingKnown, missingFrom, newEpisodes, plainLine, readDailyLine, type DailyTitle } from '../domain/dailyRead';
import { dayBefore, toLocalDate } from '../domain/dates';
import type { Media } from '../domain/media';
import { notedTags, isNotedTag } from '../domain/noted';
import { parsePage } from '../domain/episodePages';
import { normalize } from '../domain/search';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { VIEW_TYPE } from '../viewTypes';

export interface DailyFound extends Omit<DailyTitle, 'index' | 'isSeen' | 'isDayBefore'> {
	key: string;
	date: string;
	path: string;
	media: Media;
	// The line, as it was typed
	line: string;
	// The viewing is there already, not all of it
	isRest: boolean;
	// What happens to the rating the title already has
	oldRating: 'kept' | 'lost' | null;
}
// A link that leads to no title: missing, or several with this name
export interface DailyUnknown { name: string; date: string; path: string; isUnclear: boolean }
export interface DailyResult { found: DailyFound[]; unknown: DailyUnknown[]; ignored: number; notes: number }

interface Line extends Omit<DailyTitle, 'index'> { target: string; text: string }
interface Target { media: Media | null; episode: DailyTitle['episodes'][number] | null; isTitle: boolean; isUnclear: boolean }

const CALM = 2000;
const NOTICE = 15_000;

// Reads the daily notes, never writes in them
export class DailyReader {
	private readonly listeners = new Set<() => void>();
	// Changed since they were opened
	private readonly touched = new Set<string>();
	private readonly told = new Set<string>();
	private options: Promise<DailyOptions> | null = null;
	private timer = 0;
	private leaving = 0;
	private notice: Notice | null = null;

	constructor(private readonly plugin: ScreenModule) {}

	onFound(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	stop(): void {
		window.clearTimeout(this.timer);
		window.clearTimeout(this.leaving);
		this.notice?.hide();
	}

	private changed(): void {
		for (const listener of this.listeners) listener();
	}

	// Once the user stops typing
	touch(path: string): void {
		if (!this.plugin.settings.dailyRead) return;
		this.touched.add(path);
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => this.changed(), CALM);
	}

	// From a daily note to something else
	leave(leaf: WorkspaceLeaf | null): void {
		const { settings } = this.plugin;
		if (!settings.dailyRead || this.touched.size === 0) return;
		const open = leaf?.view instanceof FileView ? leaf.view.file?.path : undefined;
		const paths = Array.from(this.touched).filter(path => path !== open);
		if (paths.length === 0) return;
		paths.forEach(path => this.touched.delete(path));
		// The library shows them itself
		if (!settings.dailyReadNotice || leaf?.view.getViewType() === VIEW_TYPE) return;
		window.clearTimeout(this.leaving);
		this.leaving = window.setTimeout(() => void this.tell(paths).catch(() => {}), 500);
	}

	private async tell(paths: string[]): Promise<void> {
		const { found } = await this.find(paths);
		const news = found.filter(({ key }) => !this.told.has(key));
		if (news.length === 0) return;
		news.forEach(({ key }) => this.told.add(key));
		this.notice?.hide();
		const notice = this.notice = new Notice(createFragment(fragment => {
			const row = fragment.createDiv({ cls: 'seen-and-noted-notice' });
			row.createSpan({ text: t('dailyReadFound', { count: found.length }) });
			row.createEl('button', { text: t('dailyReadLook'), attr: { type: 'button' } }).addEventListener('click', () => this.plugin.navigator.openDailyRead());
		}), NOTICE);
		notice.messageEl.addClass('seen-and-noted-message');
	}

	// only: these notes, whatever their date
	async find(only: string[] | null = null): Promise<DailyResult> {
		const { app, settings, library } = this.plugin;
		const result: DailyResult = { found: [], unknown: [], ignored: 0, notes: 0 };
		if (!settings.dailyRead) return result;
		const today = toLocalDate(new Date());
		const from = settings.dailyReadDays > 0 && !only ? toLocalDate(new Date(Date.now() - settings.dailyReadDays * 24 * 60 * 60 * 1000)) : '';
		// The settings of Obsidian can change at any time: read again, but not for each of these calls
		this.options ??= readOptions(app).finally(() => { this.options = null; });
		const options = await this.options;
		const files = app.vault.getMarkdownFiles().flatMap(file => {
			const date = only && !only.includes(file.path) ? null : dayOfNote(file.path, options);
			if (date !== null) result.notes++;
			return date !== null && date >= from && date <= today ? [{ file, date }] : [];
		}).sort((a, b) => b.date.localeCompare(a.date));
		const names = this.names();
		const keys = new Set<string>();
		const ignored = new Set(settings.dailyIgnored);
		for (const { file, date: day } of files) {
			const seen = new Set<string>();
			for (const line of await this.lines(file, names)) {
				const date = line.isDayBefore ? dayBefore(day) : day;
				const { media, episode, isUnclear } = this.target(line.target, file.path, names);
				const episodes = episode ? [episode] : line.episodes;
				if (!media) {
					if ((episodes.length > 0 || line.rating !== null) && !result.unknown.some(({ name }) => name === line.target)) result.unknown.push({ name: line.target, date, path: file.path, isUnclear });
					continue;
				}
				const current = library.notes.frontmatter(media);
				if (media.type === 'Movie' ? !line.isSeen : media.tmdbId === null) continue;
				const isKnown = media.type === 'Movie' && isViewingKnown(current, date);
				// The lines written by the plugin have their own words, which are not a comment
				const rest = isKnown && line.isSure ? missingFrom(current, date, { rating: this.plugin.shows('ratings') ? line.rating : null, comment: settings.dailyNote || !this.plugin.shows('viewingNotes') ? '' : line.comment }) : null;
				if (isKnown && !rest) continue;
				// Twice in the same note: only the first time
				const fresh = media.type === 'Movie' ? [] : newEpisodes(current, date, episodes, this.plugin.shows('episodeDates')).filter(({ season, number }) => !seen.has(`${media.path} ${season} ${number}`));
				if (media.type === 'Series' && fresh.length === 0) continue;
				fresh.forEach(({ season, number }) => seen.add(`${media.path} ${season} ${number}`));
				const key = `${dailyKey(date, media.type, media.tmdbId ?? media.path, fresh)}${rest ? ' +' : ''}`;
				// A rating for several episodes says nothing of each one
				const isAlone = media.type === 'Movie' || episodes.length === 1;
				if (keys.has(key)) continue;
				keys.add(key);
				const isRated = isAlone && media.type === 'Movie' && !rest && line.rating !== null && this.plugin.shows('ratings') && media.rating !== null && media.rating !== line.rating && media.watched.every(other => other < date);
				const oldRating = !isRated ? null : media.watched.length > 0 && this.plugin.shows('viewingNotes') ? 'kept' : 'lost';
				if (ignored.has(key)) result.ignored++;
				else result.found.push({ key, date, path: file.path, media, episodes: fresh, isSure: line.isSure && oldRating !== 'lost', oldRating, isRest: rest !== null, line: line.text, rating: isAlone ? (rest ?? line).rating : null, comment: isAlone ? (rest ?? line).comment : '' });
			}
		}
		return result;
	}

	private async lines(file: TFile, names: Map<string, Media[]>): Promise<Line[]> {
		const { app, settings } = this.plugin;
		// Obsidian leaves out the links in code
		const cache = app.metadataCache.getFileCache(file);
		const links = cache?.links ?? [];
		if (links.length === 0) return [];
		const text = (await app.vault.cachedRead(file)).split('\n');
		const waiting = notedTags(settings.notedTag);
		const planned = new Set((cache?.tags ?? []).filter(({ tag }) => isNotedTag(tag, waiting)).map(({ position }) => position.start.line));
		const byLine = new Map<number, { start: number; end: number; target: string }[]>();
		for (const { link, position: { start, end } } of links) {
			if (start.line !== end.line || planned.has(start.line) || !this.target(link, file.path, names).isTitle) continue;
			byLine.set(start.line, [...byLine.get(start.line) ?? [], { start: start.col, end: end.col, target: getLinkpath(link) }]);
		}
		return Array.from(byLine).flatMap(([number, titles]) => readDailyLine((text[number] ?? '').replace(/\r$/, ''), titles)
			.map(({ index, ...title }) => ({ ...title, target: titles[index]?.target ?? '', text: plainLine(text[number] ?? '') })));
	}

	// "[[Heat]]", when the note is named "Heat (TMDB-M949)"
	private names(): Map<string, Media[]> {
		const names = new Map<string, Media[]>();
		for (const media of this.plugin.library.all()) {
			for (const name of new Set([media.title, media.originalTitle, media.latinTitle, ...media.aliases].filter((name): name is string => Boolean(name)).map(normalize))) {
				for (const key of [name, `${name} ${media.year ?? ''}`]) names.set(key, [...names.get(key) ?? [], media]);
			}
		}
		return names;
	}

	private target(link: string, from: string, names: Map<string, Media[]>): Target {
		const { app, library } = this.plugin;
		const nothing: Target = { media: null, episode: null, isTitle: false, isUnclear: false };
		const file = app.metadataCache.getFirstLinkpathDest(getLinkpath(link), from);
		if (file) {
			const media = library.at(file.path);
			if (media) return { ...nothing, media, isTitle: true };
			// The note of an episode
			const page = parsePage(app.metadataCache.getFileCache(file)?.frontmatter);
			const show = page && page.number !== null ? library.find('Series', page.show) : undefined;
			return page && page.number !== null && show ? { ...nothing, media: show, episode: { season: page.season, number: page.number }, isTitle: true } : nothing;
		}
		const found = names.get(normalize(getLinkpath(link))) ?? [];
		return { ...nothing, media: found.length === 1 ? found[0] ?? null : null, isTitle: true, isUnclear: found.length > 1 };
	}

	async ignore(keys: string[]): Promise<void> {
		const { settings } = this.plugin;
		settings.dailyIgnored = Array.from(new Set([...settings.dailyIgnored, ...keys]));
		await this.plugin.keepSettings();
		this.changed();
		const gone = new Set(keys);
		this.plugin.changes.record(t('dailyReadIgnored', { count: keys.length }), async () => {
			settings.dailyIgnored = settings.dailyIgnored.filter(key => !gone.has(key));
			await this.plugin.keepSettings();
			this.changed();
			return true;
		});
	}

	async takeBack(): Promise<void> {
		this.plugin.settings.dailyIgnored = [];
		await this.plugin.keepSettings();
		this.changed();
	}
}

