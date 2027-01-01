import { setIcon } from 'obsidian';
import { addDatesLink } from './bulkModals';
import type { Media } from '../domain/media';
import { closestRating, inScale, outOf } from '../domain/rating';
import { toLocalDate } from '../domain/dates';
import { searchName } from '../domain/search';
import { memories } from '../domain/memories';
import { countEstimated } from '../domain/recap';
import { computeStats, viewingYears, type Ranked } from '../domain/stats';
import { countryLabel, formatDollars, formatDuration, formatNumber, formatRating, type Key, monthName, ratingNumber, t } from '../i18n';
import type { ScreenModule } from '../module';
import { STATS_BLOCKS, type StatsBlock } from '../domain/order';
import { inOrder } from '../domain/inOrder';
import { isStatsBlockShown } from '../domain/features';
import { CUSTOMIZE_ICON, openMedia, renderFigure, renderPoster, section } from './components';
import { renderDayGrid } from './dayGrid';
import { FeaturesModal } from './featuresModal';
import { renderGoal, renderPastGoal } from './goal';
import { renderLittleFacts, renderWatchlistTime } from './littleFacts';
import { renderMemories } from './memories';

export class StatsTab {
	private year: number | null = null;
	// The day opened in the grid
	private day = '';
	// The parts on screen, which can be folded
	private parts: string[] = [];

	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement) {
		this.refresh();
	}

	refresh(): void {
		const { parent, plugin } = this;
		const items = plugin.library.all();
		const years = viewingYears(items);
		if (this.year !== null && !years.includes(this.year)) this.year = null;
		const stats = computeStats(items, this.year, plugin.settings.usesCriteria ? plugin.settings.criteria : []);
		parent.empty();
		this.parts = [];

		const toolbar = parent.createDiv({ cls: 'seen-and-noted-toolbar' });
		if (years.length > 0) {
			const select = toolbar.createEl('select', { cls: 'dropdown', attr: { 'aria-label': t('allYears') } });
			select.createEl('option', { value: '', text: t('allYears') });
			years.forEach(year => select.createEl('option', { value: String(year), text: String(year) }));
			select.value = this.year === null ? '' : String(this.year);
			select.addEventListener('change', () => { this.year = select.value ? Number(select.value) : null; this.day = ''; this.refresh(); });
		}
		if (plugin.shows('recap')) toolbar.createEl('button', { text: t('recap'), attr: { type: 'button' } }).addEventListener('click', () => plugin.navigator.openRecap(this.year));
		if (stats.movies + stats.shows === 0) {
			parent.createDiv({ cls: 'seen-and-noted-empty', text: t('noStats') });
			return;
		}

		const tiles = parent.createDiv({ cls: 'seen-and-noted-figures' });
		const figure = (value: string, label: Key) => renderFigure(tiles, value, t(label));
		figure(formatNumber(stats.movies), 'movies');
		if (stats.shows > 0) figure(formatNumber(stats.shows), 'shows');
		if (stats.viewings > 0) figure(formatNumber(stats.viewings), 'viewings');
		figure(formatDuration(stats.minutes), 'timeWatched');
		if (stats.average !== null) figure(`${ratingNumber(stats.average, 2)} / ${outOf()}`, 'averageRating');

		const past = this.year === null ? memories(items, toLocalDate(new Date())) : [];
		const ranking = (title: Key, ranked: Ranked[], query: (name: string) => string, label?: (name: string) => string, unit?: 'episodeTotal') =>
			({ place: 'charts', draw: (parent: HTMLElement) => this.renderRanking(parent, title, ranked, query, label, unit) }) as const;
		const blocks: Record<StatsBlock, { place: 'pair' | 'charts' | null; draw: (parent: HTMLElement) => void }> = {
			goal: { place: 'pair', draw: parent => {
				if (this.year === null || this.year === new Date().getFullYear()) renderGoal(parent, plugin, true);
				else renderPastGoal(parent, plugin, this.year);
			} },
			watchlistTime: { place: 'pair', draw: parent => { if (this.year === null) renderWatchlistTime(parent, plugin, items); } },
			memories: { place: null, draw: parent => { if (past.length > 0) renderMemories(section(parent, t('onThisDay')), plugin, past); } },
			dayGrid: { place: null, draw: parent => renderDayGrid(parent, plugin, items, this.year, this.day, date => this.day = date) },
			months: { place: 'charts', draw: parent => {
				const months = section(parent, t('viewingsByMonth'));
				if (stats.viewings > 0) {
					columns(months, stats.months.map((count, month) => ({ label: monthName(month, 'short').replace('.', ''), name: monthName(month, 'long'), count })));
					const estimated = countEstimated(items, this.year);
					if (estimated > 0) addDatesLink(months.createDiv({ cls: 'seen-and-noted-muted', text: t('estimated', { count: estimated }) }), plugin);
				} else {
					addDatesLink(months.createDiv({ cls: 'seen-and-noted-muted', text: t('noDates') }), plugin, 'recapFill');
				}
			} },
			ratings: { place: 'charts', draw: parent => columns(section(parent, t('yourRatings')), stats.ratings.map(({ rating, count }) => ({ label: ratingNumber(rating), name: t('stars', { rating: ratingNumber(rating) }), count })),
				i => ratingQuery(stats.ratings[i]?.rating ?? 0, items), plugin) },
			criteria: { place: 'charts', draw: parent => this.renderCriteria(parent, stats.criteria) },
			genres: ranking('genres', stats.genres, name => `genre:"${name}"`),
			directors: ranking('directors', stats.directors, name => `real:"${name}"`),
			writers: ranking('writers', stats.writers, name => `scenariste:"${name}"`),
			actors: ranking('actors', stats.actors, name => `acteur:"${name}"`),
			countries: ranking('countries', stats.countries, name => `pays:"${countryLabel(name)}"`, countryLabel),
			sagas: ranking('sagas', stats.sagas, name => `saga:"${name}"`),
			studios: ranking('studios', stats.studios, name => `studio:"${name}"`),
			boxOfficeHits: { place: 'charts', draw: parent => this.renderBoxOffice(parent, stats.boxOffice) },
			networks: ranking('networks', stats.networks, name => `chaine:"${name}"`),
			episodesByShow: ranking('episodesByShow', stats.episodes, name => `titre:"${name}"`, undefined, 'episodeTotal'),
			companions: ranking('companions', stats.companions, name => `avec:"${name}"`),
			places: ranking('places', stats.places, name => `lieu:"${name}"`),
			decades: ranking('decades', stats.decades, name => `year:>=${name} year:<${Number(name) + 10}`),
			littleFacts: { place: null, draw: parent => renderLittleFacts(parent, plugin, items, this.year) },
			surprises: { place: null, draw: parent => this.renderSurprises(parent, stats.surprises) },
		};
		// Neighbours of the same width share their lines
		let holder = null as { place: 'pair' | 'charts'; element: HTMLElement } | null;
		for (const name of inOrder(STATS_BLOCKS, plugin.settings.statsOrder)) {
			if (!isStatsBlockShown(name, feature => plugin.shows(feature))) continue;
			const { place, draw } = blocks[name];
			const drawn = createDiv();
			draw(drawn);
			if (!drawn.hasChildNodes()) continue;
			if (place === null) holder = null;
			else if (holder?.place !== place) holder = { place, element: parent.createDiv({ cls: `seen-and-noted-${place}` }) };
			const parts = Array.from(drawn.children);
			(holder?.element ?? parent).append(...parts);
			for (const part of parts) if (part.hasClass('seen-and-noted-section')) this.makeFoldable(part, name);
		}
		this.renderFoldAll(toolbar);
		const customize = toolbar.createEl('button', { cls: 'seen-and-noted-link seen-and-noted-customize', attr: { type: 'button' } });
		setIcon(customize.createSpan(), CUSTOMIZE_ICON);
		customize.appendText(t('customize'));
		// Drawn again meanwhile
		customize.addEventListener('click', () => new FeaturesModal(plugin, () => parent.querySelector<HTMLElement>('.seen-and-noted-customize')?.focus({ preventScroll: true }), 'figures').open());
	}

	private renderSurprises(parent: HTMLElement, surprises: { media: Media }[]): void {
		if (surprises.length === 0) return;
		const list = section(parent, t('surprises')).createDiv({ cls: 'seen-and-noted-strip' });
		for (const { media } of surprises) {
			const tile = list.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
			renderPoster(tile, this.plugin.posters.source(media, 'w185'), media.title);
			tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
			// Each rating stays in one piece: the line may only break between the two
			tile.createDiv({ cls: 'seen-and-noted-card-line is-whole', text: t('surpriseLine', { mine: formatRating(media.rating ?? 0), theirs: formatRating((media.average ?? 0) / 2) }).split(' · ').map(rating => rating.replace(/ /g, '\u00a0')).join(' · ') });
			tile.addEventListener('click', event => openMedia(this.plugin, media, event, surprises.map(({ media }) => media.path)));
		}
	}

	private makeFoldable(element: Element, name: string): void {
		const heading = element.querySelector('h3');
		if (!heading) return;
		this.parts.push(name);
		const isFolded = this.plugin.settings.foldedStats.includes(name);
		const button = createEl('button', { cls: 'seen-and-noted-fold', attr: { type: 'button', 'aria-expanded': String(!isFolded), 'data-part': name } });
		const [title, ...details] = Array.from(heading.childNodes);
		if (title) button.createSpan().append(title);
		button.append(...details);
		setIcon(button.createSpan({ cls: 'seen-and-noted-fold-icon' }), 'chevron-down');
		heading.append(button);
		element.toggleClass('is-folded', isFolded);
		button.addEventListener('click', () => {
			const others = this.plugin.settings.foldedStats.filter(other => other !== name);
			this.fold(isFolded ? others : [...others, name], `[data-part="${name}"]`);
		});
	}

	private renderFoldAll(toolbar: HTMLElement): void {
		const { foldedStats } = this.plugin.settings;
		const isAllFolded = this.parts.every(name => foldedStats.includes(name));
		const button = toolbar.createEl('button', { cls: 'seen-and-noted-link seen-and-noted-fold-all', text: t(isAllFolded ? 'unfoldAll' : 'foldAll'), attr: { type: 'button' } });
		button.addEventListener('click', () => {
			const others = foldedStats.filter(name => !this.parts.includes(name));
			this.fold(isAllFolded ? others : [...others, ...this.parts], '.seen-and-noted-fold-all');
		});
	}

	// Drawn again: a chart needs its place on screen to be right
	private fold(names: string[], focus: string): void {
		const { parent, plugin } = this;
		plugin.settings.foldedStats = names;
		void plugin.keepSettings();
		const page = parent.closest('.seen-and-noted');
		const top = page?.scrollTop ?? 0;
		this.refresh();
		if (page) page.scrollTop = top;
		parent.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
	}

	private renderBoxOffice(parent: HTMLElement, items: { media: Media; revenue: number }[]): void {
		if (items.length === 0) return;
		const list = section(parent, t('boxOfficeHits')).createDiv({ cls: 'seen-and-noted-ranking' });
		const most = items[0]?.revenue ?? 1;
		for (const { media, revenue } of items) {
			const row = list.createEl('button', { cls: 'is-amount', attr: { type: 'button', 'aria-label': `${media.title}: ${formatDollars(revenue)}` } });
			row.createSpan({ cls: 'seen-and-noted-ranking-name', text: media.title });
			row.createSpan({ cls: 'seen-and-noted-bar' }).style.setProperty('--size', String(revenue / most));
			row.createSpan({ cls: 'seen-and-noted-ranking-value', text: formatDollars(revenue) });
			row.addEventListener('click', event => openMedia(this.plugin, media, event, items.map(({ media }) => media.path)));
		}
	}

	// The bar is the average, not the number of titles
	private renderCriteria(parent: HTMLElement, items: Ranked[]): void {
		if (items.length === 0) return;
		const list = section(parent, t('criteriaTitle')).createDiv({ cls: 'seen-and-noted-ranking' });
		for (const { name, count, average } of items) {
			const rating = average ?? 0;
			const row = list.createEl('button', { attr: { type: 'button', 'aria-label': `${name}: ${t('stars', { rating: ratingNumber(rating) })}, ${t('titleCount', { count })}` } });
			row.createSpan({ cls: 'seen-and-noted-ranking-name', text: name });
			row.createSpan({ cls: 'seen-and-noted-bar' }).style.setProperty('--size', String(rating / 5));
			row.createSpan({ cls: 'seen-and-noted-ranking-value', text: String(count) });
			row.createSpan({ cls: 'seen-and-noted-muted', text: formatRating(rating) });
			row.addEventListener('click', () => void this.plugin.navigator.searchLibrary(`${searchName(name)}:>0`));
		}
	}

	private renderRanking(parent: HTMLElement, title: Key, items: Ranked[], query: (name: string) => string, label = (name: string) => name, unit: 'titleCount' | 'episodeTotal' = 'titleCount'): void {
		if (items.length === 0) return;
		const list = section(parent, t(title)).createDiv({ cls: 'seen-and-noted-ranking' });
		const most = Math.max(...items.map(({ count }) => count));
		for (const { name, count, average } of items) {
			const row = list.createEl('button', { attr: { type: 'button', 'aria-label': `${label(name)}: ${t(unit, { count })}${average === null ? '' : `, ${t('stars', { rating: ratingNumber(average) })}`}` } });
			row.createSpan({ cls: 'seen-and-noted-ranking-name', text: label(name) });
			row.createSpan({ cls: 'seen-and-noted-bar' }).style.setProperty('--size', String(count / most));
			row.createSpan({ cls: 'seen-and-noted-ranking-value', text: String(count) });
			row.createSpan({ cls: 'seen-and-noted-muted', text: average === null ? '' : formatRating(average) });
			row.addEventListener('click', () => void this.plugin.navigator.searchLibrary(query(name)));
		}
	}
}

// The same titles as the bar. 8.7 is in the one of 9 out of 10.
function ratingQuery(value: number, items: Media[]): string {
	const isExact = items.every(({ rating }) => rating === null || rating === closestRating(rating));
	if (isExact) return `note:${inScale(value)}`;
	return [value > 0.5 ? `note:>=${inScale(value - 0.25)}` : 'note:>0', value < 5 ? `note:<${inScale(value + 0.25)}` : ''].filter(Boolean).join(' ');
}

function columns(parent: HTMLElement, items: { label: string; name: string; count: number }[], query?: (index: number) => string, plugin?: ScreenModule): void {
	const chart = parent.createDiv({ cls: 'seen-and-noted-columns' });
	const most = Math.max(1, ...items.map(({ count }) => count));
	items.forEach(({ label, name, count }, i) => {
		const column = chart.createEl(query ? 'button' : 'div', { cls: 'seen-and-noted-column', attr: { 'aria-label': `${name}: ${count}`, ...(query ? { type: 'button' } : { role: 'img' }) } });
		column.toggleClass('is-most', count === most);
		column.createDiv({ cls: 'seen-and-noted-column-value', text: count > 0 ? String(count) : '' });
		column.createDiv({ cls: 'seen-and-noted-column-bar' }).style.setProperty('--size', String(count / most));
		column.createDiv({ cls: 'seen-and-noted-column-label', text: label });
		if (query && plugin) column.addEventListener('click', () => void plugin.navigator.searchLibrary(query(i)));
	});
}
