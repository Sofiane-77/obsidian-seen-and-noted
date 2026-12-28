import { setIcon } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { memories } from '../domain/memories';
import { countEstimated } from '../domain/recap';
import { computeStats, viewingYears, type Ranked } from '../domain/stats';
import { countryLabel, formatDuration, formatNumber, monthName, t, type Key } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { renderFigure, renderPoster, section } from './components';
import { renderDayGrid } from './dayGrid';
import { renderGoal, renderPastGoal } from './goal';
import { renderLittleFacts, renderWatchlistTime } from './littleFacts';
import { renderMemories } from './memories';

export class StatsTab {
	private year: number | null = null;
	// The day opened in the grid
	private day = '';
	// The parts on screen, which can be folded
	private parts: string[] = [];

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly parent: HTMLElement) {
		this.refresh();
	}

	refresh(): void {
		const { parent, plugin } = this;
		const items = plugin.library.all();
		const years = viewingYears(items);
		if (this.year !== null && !years.includes(this.year)) this.year = null;
		const stats = computeStats(items, this.year);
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
		if (plugin.shows('recap')) toolbar.createEl('button', { text: t('recap'), attr: { type: 'button' } }).addEventListener('click', () => plugin.openRecap(this.year));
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
		if (stats.average !== null) figure(`${formatNumber(stats.average, 2)} / 5`, 'averageRating');

		const pair = parent.createDiv({ cls: 'seen-and-noted-pair' });
		if (plugin.shows('goal')) this.part(pair, 'goal', () => {
			if (this.year === null || this.year === new Date().getFullYear()) renderGoal(pair, plugin, true);
			else renderPastGoal(pair, plugin, this.year);
		});
		if (plugin.shows('watchlistTime') && this.year === null) this.part(pair, 'watchlistTime', () => renderWatchlistTime(pair, plugin, items));
		if (!pair.hasChildNodes()) pair.remove();
		const past = this.year === null && plugin.shows('memories') ? memories(items, toLocalDate(new Date())) : [];
		if (past.length > 0) this.part(parent, 'memories', () => renderMemories(section(parent, t('onThisDay')), plugin, past));

		if (plugin.shows('dayGrid')) this.part(parent, 'dayGrid', () => renderDayGrid(parent, plugin, items, this.year, this.day, date => this.day = date));
		const charts = parent.createDiv({ cls: 'seen-and-noted-charts' });
		this.part(charts, 'months', () => {
			const months = section(charts, t('viewingsByMonth'));
			if (stats.viewings > 0) {
				columns(months, stats.months.map((count, month) => ({ label: monthName(month, 'short').replace('.', ''), name: monthName(month, 'long'), count })));
				const estimated = countEstimated(items, this.year);
				if (estimated > 0) months.createDiv({ cls: 'seen-and-noted-muted', text: t('estimated', { count: estimated }) });
			} else {
				months.createDiv({ cls: 'seen-and-noted-muted', text: t('noDates', { command: t('guessDates') }) });
			}
		});
		this.part(charts, 'ratings', () => {
			columns(section(charts, t('yourRatings')), stats.ratings.map(({ rating, count }) => ({ label: formatNumber(rating), name: t('stars', { rating: formatNumber(rating) }), count })),
				i => `note:${stats.ratings[i]?.rating}`, plugin);
		});

		const hasRankings = plugin.shows('rankings');
		if (hasRankings) {
			this.renderRanking(charts, 'genres', stats.genres, name => `genre:"${name}"`);
			this.renderRanking(charts, 'directors', stats.directors, name => `real:"${name}"`);
			if (plugin.shows('writers')) this.renderRanking(charts, 'writers', stats.writers, name => `scenariste:"${name}"`);
			this.renderRanking(charts, 'actors', stats.actors, name => `acteur:"${name}"`);
			this.renderRanking(charts, 'countries', stats.countries, name => `pays:"${countryLabel(name)}"`, countryLabel);
			this.renderRanking(charts, 'sagas', stats.sagas, name => `saga:"${name}"`);
			if (plugin.shows('networks')) this.renderRanking(charts, 'networks', stats.networks, name => `chaine:"${name}"`);
			this.renderRanking(charts, 'episodesByShow', stats.episodes, name => `titre:"${name}"`, undefined, 'episodeTotal');
		}
		if (plugin.shows('company')) {
			this.renderRanking(charts, 'companions', stats.companions, name => `avec:"${name}"`);
			this.renderRanking(charts, 'places', stats.places, name => `lieu:"${name}"`);
		}
		if (hasRankings) this.renderRanking(charts, 'decades', stats.decades, name => `year:>=${name} year:<${Number(name) + 10}`);

		if (plugin.shows('littleFacts')) this.part(parent, 'littleFacts', () => renderLittleFacts(parent, plugin, items, this.year));
		if (stats.surprises.length > 0 && plugin.shows('surprises')) this.part(parent, 'surprises', () => {
			const list = section(parent, t('surprises')).createDiv({ cls: 'seen-and-noted-strip' });
			for (const { media } of stats.surprises) {
				const tile = list.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
				renderPoster(tile, plugin.posters.source(media, 'w185'), media.title);
				tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
				tile.createDiv({ cls: 'seen-and-noted-card-line', text: t('surpriseLine', { mine: formatNumber(media.rating ?? 0), theirs: formatNumber((media.average ?? 0) / 2) }) });
				tile.addEventListener('click', () => plugin.openSheet({ kind: 'media', path: media.path }));
			}
		});
		this.renderFoldAll(toolbar);
	}

	private part(parent: HTMLElement, name: string, draw: () => void): void {
		const before = parent.children.length;
		draw();
		for (const element of Array.from(parent.children).slice(before)) if (element.hasClass('seen-and-noted-section')) this.makeFoldable(element, name);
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

	private renderRanking(parent: HTMLElement, title: Key, items: Ranked[], query: (name: string) => string, label = (name: string) => name, unit: 'titleCount' | 'episodeTotal' = 'titleCount'): void {
		if (items.length === 0) return;
		const element = section(parent, t(title));
		this.makeFoldable(element, title);
		const list = element.createDiv({ cls: 'seen-and-noted-ranking' });
		const most = Math.max(...items.map(({ count }) => count));
		for (const { name, count, average } of items) {
			const row = list.createEl('button', { attr: { type: 'button', 'aria-label': `${label(name)}: ${t(unit, { count })}${average === null ? '' : `, ${t('stars', { rating: formatNumber(average) })}`}` } });
			row.createSpan({ cls: 'seen-and-noted-ranking-name', text: label(name) });
			row.createSpan({ cls: 'seen-and-noted-bar' }).style.setProperty('--size', String(count / most));
			row.createSpan({ cls: 'seen-and-noted-ranking-value', text: String(count) });
			row.createSpan({ cls: 'seen-and-noted-muted', text: average === null ? '' : `${formatNumber(average)} ★` });
			row.addEventListener('click', () => void this.plugin.searchLibrary(query(name)));
		}
	}
}

function columns(parent: HTMLElement, items: { label: string; name: string; count: number }[], query?: (index: number) => string, plugin?: SeenAndNotedPlugin): void {
	const chart = parent.createDiv({ cls: 'seen-and-noted-columns' });
	const most = Math.max(1, ...items.map(({ count }) => count));
	items.forEach(({ label, name, count }, i) => {
		const column = chart.createEl(query ? 'button' : 'div', { cls: 'seen-and-noted-column', attr: { 'aria-label': `${name}: ${count}`, ...(query ? { type: 'button' } : { role: 'img' }) } });
		column.toggleClass('is-most', count === most);
		column.createDiv({ cls: 'seen-and-noted-column-value', text: count > 0 ? String(count) : '' });
		column.createDiv({ cls: 'seen-and-noted-column-bar' }).style.setProperty('--size', String(count / most));
		column.createDiv({ cls: 'seen-and-noted-column-label', text: label });
		if (query && plugin) column.addEventListener('click', () => void plugin.searchLibrary(query(i)));
	});
}
