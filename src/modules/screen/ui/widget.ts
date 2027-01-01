import { ModuleFuzzyModal, ModuleSuggestModal } from '../../../core/modal';
import { MarkdownRenderChild, type Editor } from 'obsidian';
import { inScale, outOf } from '../domain/rating';
import { toLocalDate } from '../domain/dates';
import { dayOfNote, memories } from '../domain/memories';
import type { Feature } from '../domain/features';
import { watchlistTime } from '../domain/littleFacts';
import type { Media } from '../domain/media';
import { normalize, parseSearch } from '../domain/search';
import { sortMedia } from '../domain/sort';
import { computeStats } from '../domain/stats';
import { FIGURES, parseWidget, WIDGETS, type Figure, type WidgetKind, type WidgetOptions } from '../domain/widget';
import { formatDuration, formatNumber, ratingNumber, t } from '../i18n';
import type { ScreenModule } from '../module';
import { lastEvent, openMedia, renderCard, renderFigure, renderPoster } from './components';
import { EpisodesSection } from './episodes';
import { renderGoal } from './goal';
import { renderMemories, renderQuote } from './memories';
import { renderStars } from './stars';
import { ScheduleLoader } from './upcoming';

// ```seen-and-noted blocks in any note
export class Widget extends MarkdownRenderChild {
	private readonly options: WidgetOptions;
	private loader: ScheduleLoader | null = null;
	private request = 0;
	// The show whose episodes are ticked here. section: null until TMDB answered
	private show: { media: Media; section: EpisodesSection | null } | null = null;

	constructor(element: HTMLElement, private readonly plugin: ScreenModule, source: string, private readonly sourcePath: string) {
		super(element);
		this.options = parseWidget(source, undefined, plugin.settings.ownFields);
	}

	onload(): void {
		this.containerEl.addClass('seen-and-noted', 'seen-and-noted-widget');
		this.registerEvent(this.plugin.library.on('changed', () => this.render()));
		this.render();
	}

	onunload(): void {
		this.request++;
		this.loader?.destroy();
	}

	private render(): void {
		const { containerEl, options, plugin } = this;
		if (this.loader) return void this.loader.refresh();
		if (this.show && this.updateEpisodes(this.show)) return;
		containerEl.empty();
		if (options.unknown.length > 0) containerEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('widgetUnknown', { line: options.unknown.join(', ') }) });

		// Without options, a block in the note of a film is about that film
		const own = plugin.library.all().find(({ path }) => path === this.sourcePath);
		const show = options.show ?? (options.title || (own && !options.search && !options.list) ? 'card' : 'posters');
		if (show === 'goal') return renderGoal(containerEl, plugin);
		if (show === 'stats') return this.renderStats();
		if (show === 'memories') {
			// In a daily note, the day of the note
			const past = memories(plugin.library.all().filter(parseSearch(options.search)), dayOfNote(this.sourcePath) ?? toLocalDate(new Date()));
			if (past.length > 0) renderMemories(containerEl, plugin, past.slice(0, options.limit));
			else containerEl.createDiv({ cls: 'seen-and-noted-muted', text: t('noMemory') });
			return;
		}
		if (show === 'quote') {
			const media = options.title ? this.findTitle(options.title) : undefined;
			return renderQuote(containerEl.createDiv(), plugin, options.title ? media ? [media] : [] : plugin.library.all().filter(parseSearch(options.search)));
		}
		if (show === 'upcoming') {
			this.loader = new ScheduleLoader(plugin, containerEl.createDiv(), options.limit);
			return void this.loader.refresh();
		}
		if (show === 'episodes' || show === 'grid') return this.renderEpisodes(options.title ? this.findTitle(options.title, true) : own);
		if (options.list) return void this.renderTitles(show);
		if (show === 'card') {
			const media = options.title ? this.findTitle(options.title) : own;
			if (media) this.renderSummary(media);
			else containerEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('widgetNoTitle', { title: options.title }) });
			return;
		}

		this.renderItems(show, sortMedia(plugin.library.all().filter(parseSearch(options.search)), options.sort, options.descending, media => plugin.library.createdAt(media), plugin.settings.ownFields), false);
	}

	private renderStats(): void {
		const { containerEl, options, plugin } = this;
		const items = plugin.library.all().filter(parseSearch(options.search));
		const stats = computeStats(items, options.year);
		// What waits has no year
		const wantsLeft = options.figures.includes('left') || (options.figures.length === 0 && options.year === null && plugin.shows('watchlistTime'));
		const left = wantsLeft ? watchlistTime(items, toLocalDate(new Date()))?.minutes ?? 0 : 0;
		const values: Record<Figure, [string, string] | null> = {
			films: [formatNumber(stats.movies), t('movies')],
			shows: [formatNumber(stats.shows), t('shows')],
			viewings: [formatNumber(stats.viewings), t('viewings')],
			time: [formatDuration(stats.minutes), t('timeWatched')],
			average: stats.average === null ? null : [`${ratingNumber(stats.average, 2)} / ${outOf()}`, t('averageRating')],
			left: wantsLeft ? [formatDuration(left), t('timeLeft')] : null,
		};
		const tiles = containerEl.createDiv({ cls: 'seen-and-noted-figures' });
		for (const name of options.figures.length > 0 ? options.figures : FIGURES) {
			const figure = values[name];
			if (figure) renderFigure(tiles, ...figure);
		}
	}

	// Only what changed is drawn again: the seasons stay open
	private updateEpisodes(show: { media: Media; section: EpisodesSection | null }): boolean {
		const media = this.plugin.library.all().find(({ path }) => path === show.media.path);
		if (!media || media.tmdbId !== show.media.tmdbId) {
			this.show = null;
			return false;
		}
		show.media = media;
		show.section?.update(media);
		return true;
	}

	private renderEpisodes(media: Media | undefined): void {
		const { containerEl, options, plugin, sourcePath } = this;
		if (!media || media.type !== 'Series' || (media.tmdbId === null && !media.foundOn)) {
			const title = media?.title ?? options.title;
			containerEl.createEl('p', { cls: 'seen-and-noted-muted', text: media ? t('widgetNoEpisodes', { title }) : title ? t('widgetNoTitle', { title }) : t('widgetWhichShow') });
			return;
		}
		const show = this.show = { media, section: null as EpisodesSection | null };
		const place = containerEl.createDiv();
		const load = async () => {
			place.setText(t('loading'));
			try {
				const details = await plugin.details.showDetails(show.media, { isFull: true });
				if (this.show !== show || !place.isConnected) return;
				place.empty();
				// In the note of the show, its name is already above
				const name = media.path === sourcePath ? t('episodes') : media.title;
				show.section = new EpisodesSection(place, plugin, show.media, details, () => {}, { name, open: event => openMedia(plugin, show.media, event), isGrid: options.show === 'grid' });
			} catch (error) {
				place.setText(plugin.describeError(error));
				place.createEl('button', { cls: 'seen-and-noted-stop', text: t('tryAgain'), attr: { type: 'button' } }).addEventListener('click', () => void load());
			}
		};
		void load();
	}

	private async renderTitles(show: WidgetKind): Promise<void> {
		const { containerEl, options, plugin } = this;
		const request = ++this.request;
		const list = await plugin.lists.find(options.list.split('/').pop() ?? '');
		if (request !== this.request) return;
		if (!list) return void containerEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('widgetNoList', { name: options.list }) });
		const items = list.entries.flatMap(({ media }) => media ?? []).filter(parseSearch(options.search));
		this.renderItems(show, options.isSorted ? sortMedia(items, options.sort, options.descending, media => plugin.library.createdAt(media), plugin.settings.ownFields) : items, list.isRanked && !options.isSorted && !options.search);
	}

	private renderItems(show: WidgetKind, all: Media[], isRanked: boolean): void {
		const { containerEl, options, plugin } = this;
		const items = all.slice(0, options.limit);
		if (items.length === 0) containerEl.createDiv({ cls: 'seen-and-noted-muted', text: t('noResult') });
		else if (show !== 'list') {
			const grid = containerEl.createDiv({ cls: 'seen-and-noted-grid' });
			grid.setCssProps({ '--seen-and-noted-poster-width': '110px' });
			const around = items.map(({ path }) => path);
			items.forEach((media, i) => renderCard(grid, plugin, media, isRanked ? i + 1 : null, undefined, around));
		} else {
			const list = containerEl.createDiv({ cls: 'seen-and-noted-list' });
			items.forEach((media, i) => this.renderLine(list, media, isRanked ? `${i + 1}. ` : ''));
		}
	}

	// A film can have the name of a show
	private findTitle(title: string, prefersShow = false): Media | undefined {
		const expected = normalize(title);
		const fileName = (path: string) => normalize(path.replace(/\.md$/, ''));
		const all = this.plugin.library.all();
		const items = prefersShow ? [...all].sort((a, b) => Number(b.type === 'Series') - Number(a.type === 'Series')) : all;
		return items.find(({ path }) => fileName(path) === expected || fileName(path.split('/').pop() ?? '') === expected)
			?? items.find(media => [media.title, media.originalTitle, ...media.aliases].some(name => normalize(name) === expected));
	}

	private renderLine(parent: HTMLElement, media: Media, rank: string): void {
		const row = parent.createEl('button', { attr: { type: 'button' } });
		row.createSpan({ cls: 'seen-and-noted-ranking-name', text: rank + media.title });
		row.createSpan({ cls: 'seen-and-noted-muted', text: media.year ? String(media.year) : '' });
		const stars = row.createSpan();
		if (media.rating !== null) renderStars(stars, this.plugin, media.rating);
		row.createSpan({ cls: 'seen-and-noted-muted', text: lastEvent(media) });
		row.addEventListener('click', event => openMedia(this.plugin, media, event));
	}

	private renderSummary(media: Media): void {
		const card = this.containerEl.createEl('button', { cls: 'seen-and-noted-idea', attr: { type: 'button' } });
		renderPoster(card, this.plugin.posters.source(media, 'w342'), media.title);
		const text = card.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
		text.createDiv({ cls: 'seen-and-noted-facts', text: [media.year, media.runtime ? formatDuration(media.runtime) : '', media.genres.join(', '), media.average ? `TMDB ${formatNumber(media.average)}` : ''].filter(Boolean).join(' · ') });
		if (media.directors.length > 0) text.createDiv({ cls: 'seen-and-noted-facts', text: media.directors.join(', ') });
		if (media.rating !== null) renderStars(text, this.plugin, media.rating);
		text.createDiv({ cls: 'seen-and-noted-facts', text: lastEvent(media) });
		card.addEventListener('click', event => openMedia(this.plugin, media, event));
	}
}

const TEMPLATES: Record<WidgetKind, string> = {
	posters: 'show: posters\nsort: watched\nlimit: 6',
	list: 'show: list\nsearch: rating:>=4\nsort: rating\nlimit: 10',
	card: 'show: card\ntitle: ',
	episodes: 'show: episodes',
	grid: 'show: grid',
	upcoming: 'show: upcoming\nlimit: 5',
	goal: 'show: goal',
	memories: 'show: memories',
	quote: 'show: quote',
	stats: 'show: stats\nfigures: films, shows, time, average, left',
};

// “4 or more” on the scale of the user
const template = (kind: WidgetKind, hasRatings: boolean) => hasRatings ? TEMPLATES[kind].replace('>=4', `>=${inScale(4)}`) : TEMPLATES[kind].replace('search: rating:>=4\nsort: rating', 'sort: watched').replace(', average', '');

// A block already in a note keeps working: someone wrote it on purpose
const FEATURE_OF: Partial<Record<WidgetKind, Feature>> = { grid: 'episodeGrid', upcoming: 'upcoming', goal: 'goal', memories: 'memories', quote: 'quotes', stats: 'statistics' };

// Which show, when the note is not the one of a show
class ShowPicker extends ModuleFuzzyModal<Media> {
	constructor(private readonly plugin: ScreenModule, private readonly onPick: (title: string) => void) {
		super(plugin);
		this.setPlaceholder(t('pickShow'));
		this.emptyStateText = t('noShow');
	}

	getItems(): Media[] {
		return this.plugin.library.all().filter(({ type, tmdbId, foundOn }) => type === 'Series' && (tmdbId !== null || foundOn !== '')).sort((a, b) => a.title.localeCompare(b.title));
	}

	getItemText({ title, year }: Media): string {
		return year ? `${title} (${year})` : title;
	}

	onChooseItem(media: Media): void {
		const isAlone = this.getItems().filter(({ title }) => normalize(title) === normalize(media.title)).length === 1;
		this.onPick(isAlone ? media.title : (media.path.split('/').pop() ?? '').replace(/\.md$/, ''));
	}
}

export class WidgetPicker extends ModuleSuggestModal<WidgetKind> {
	constructor(private readonly plugin: ScreenModule, private readonly editor: Editor, private readonly sourcePath: string) {
		super(plugin);
		this.setPlaceholder(t('insertWidget'));
	}

	getSuggestions(query: string): WidgetKind[] {
		const isShown = (kind: WidgetKind) => { const feature = FEATURE_OF[kind]; return !feature || this.plugin.shows(feature); };
		return WIDGETS.filter(kind => isShown(kind) && normalize(t(`widget.${kind}`)).includes(normalize(query)));
	}

	renderSuggestion(kind: WidgetKind, element: HTMLElement): void {
		element.setText(t(`widget.${kind}`));
	}

	onChooseSuggestion(kind: WidgetKind): void {
		if ((kind !== 'episodes' && kind !== 'grid') || this.plugin.library.at(this.sourcePath)?.type === 'Series') return this.insert(template(kind, this.plugin.shows('ratings')));
		new ShowPicker(this.plugin, title => this.insert(`${template(kind, true)}\ntitle: ${title}`)).open();
	}

	private insert(text: string): void {
		const { line, ch } = this.editor.getCursor();
		// A block of code must start on its own line
		const start = this.editor.getLine(line).slice(0, ch).trim() ? '\n' : '';
		this.editor.replaceSelection(`${start}\`\`\`seen-and-noted\n${text}\n\`\`\`\n`);
	}
}
