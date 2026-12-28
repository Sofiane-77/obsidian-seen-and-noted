import { debounce, setIcon } from 'obsidian';
import { STATUSES, type Media, type MediaType } from '../domain/media';
import { toRate } from '../domain/journal';
import { parseSearch } from '../domain/search';
import { toLocalDate } from '../domain/dates';
import { SORTS, sortMedia, type Sort } from '../domain/sort';
import { formatDate, statusLabel, t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { renderCard } from './components';

const rankOf = (status: string) => (STATUSES as readonly string[]).indexOf(status) + 1 || STATUSES.length + 1;
const inOrder = (statuses: string[]) => statuses.sort((a, b) => rankOf(a) - rankOf(b));

export class LibraryTab {
	private query = '';
	private type: MediaType | '' = '';
	private status = '';
	private genre = '';
	private provider = '';
	private readonly grid: HTMLElement;
	private readonly counter: HTMLElement;
	private readonly unrated: HTMLButtonElement;
	private filters!: Record<'status' | 'genre' | 'provider', HTMLSelectElement>;
	private typeSelect!: HTMLSelectElement;
	private searchInput!: HTMLInputElement;

	private healthButton!: HTMLElement;
	private filterButton!: HTMLElement;
	private filterPanel!: HTMLElement;
	private chips!: HTMLElement;
	private heartButton!: HTMLElement;
	private onlyFavorites = false;
	private clearButton!: HTMLElement;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly parent: HTMLElement) {
		this.renderToolbar();
		const line = parent.createDiv({ cls: 'seen-and-noted-count' });
		this.counter = line.createSpan({ attr: { 'aria-live': 'polite' } });
		this.unrated = line.createEl('button', { cls: 'seen-and-noted-link', attr: { type: 'button' } });
		this.unrated.addEventListener('click', () => this.plugin.openRating());
		this.grid = parent.createDiv({ cls: 'seen-and-noted-grid' });
		this.refresh();
	}

	focusSearch(): void {
		this.searchInput.focus();
		this.searchInput.select();
	}

	// From the statistics: nothing else may hide the results
	search(query: string): void {
		this.searchInput.value = query;
		this.query = query;
		this.clear();
	}

	private clear(): void {
		this.type = '';
		this.onlyFavorites = false;
		this.status = this.genre = this.provider = '';
		this.typeSelect.value = '';
		this.refresh();
	}

	private renderToolbar(): void {
		const { settings } = this.plugin;
		const toolbar = this.parent.createDiv({ cls: 'seen-and-noted-toolbar' });

		const search = toolbar.createEl('input', { type: 'search', cls: 'seen-and-noted-search', placeholder: t('search'), attr: { 'aria-label': t('search') } });
		const update = debounce(() => { this.query = search.value; this.renderGrid(); }, 120, true);
		search.addEventListener('input', update);
		this.searchInput = search;
		const add = toolbar.createEl('button', { cls: 'mod-cta seen-and-noted-pick', attr: { type: 'button', 'aria-label': t('add') } });
		setIcon(add.createSpan(), 'plus');
		add.appendText(t('addShort'));
		add.addEventListener('click', () => this.plugin.openAdd());

		this.filterButton = createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		this.filterPanel = createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-filters' });
		this.filterButton.addEventListener('click', () => {
			settings.filtersOpen = !settings.filtersOpen;
			void this.plugin.keepSettings();
			this.renderFilters();
		});

		const select = (parent: HTMLElement, options: [string, string][], value: string, label: string, onChange: (value: string) => void) => {
			const element = parent.createEl('select', { cls: 'dropdown', attr: { 'aria-label': label } });
			options.forEach(([option, text]) => element.createEl('option', { value: option, text }));
			element.value = value;
			element.addEventListener('change', () => { onChange(element.value); this.renderGrid(); });
			return element;
		};
		this.typeSelect = select(this.filterPanel, [['', t('allTypes')], ['Movie', t('movies')], ['Series', t('shows')]], '', t('allTypes'), value => this.type = value as MediaType | '');
		this.filters = {
			status: select(this.filterPanel, [], '', t('allStatuses'), value => this.status = value),
			genre: select(this.filterPanel, [], '', t('allGenres'), value => this.genre = value),
			provider: select(this.filterPanel, [], '', t('allProviders'), value => this.provider = value),
		};
		this.heartButton = this.filterPanel.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(this.heartButton.createSpan(), 'heart');
		this.heartButton.appendText(t('favorites'));
		this.heartButton.addEventListener('click', () => { this.onlyFavorites = !this.onlyFavorites; this.renderGrid(); });
		const sorts = SORTS.filter(sort => sort !== 'added' || this.plugin.shows('sortAdded'));
		select(toolbar, sorts.map(sort => [sort, t(`sort.${sort}`)]), sorts.includes(settings.sort) ? settings.sort : 'watched', t('sort.watched'), value => {
			settings.sort = value as Sort;
			void this.plugin.saveSettings();
		});

		const button = (icon: string, label: string, onClick: () => void, cls = 'clickable-icon') => {
			const element = toolbar.createEl('button', { cls, attr: { 'aria-label': label } });
			setIcon(element, icon);
			element.addEventListener('click', onClick);
			return element;
		};
		const direction = button(settings.descending ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide', t('reverse'), () => {
			settings.descending = !settings.descending;
			setIcon(direction, settings.descending ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide');
			void this.plugin.saveSettings();
			this.renderGrid();
		});
		toolbar.append(this.filterButton);
		this.healthButton = button('list-checks', t('health'), () => this.plugin.openHealth());
		this.chips = this.parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-filter-chips' });
		this.parent.append(this.filterPanel);
		this.clearButton = createEl('button', { cls: 'seen-and-noted-link', text: t('clearFilters'), attr: { type: 'button' } });
		this.clearButton.addEventListener('click', () => {
			this.clear();
			this.filterButton.focus();
		});
	}

	// Closed, the filters in use stay in sight: a title that seems to be missing has its reason
	private renderFilters(): void {
		const { filtersOpen } = this.plugin.settings;
		const { filterButton, chips } = this;
		const active: { name: string; remove: () => void }[] = [];
		if (this.type) active.push({ name: t(this.type === 'Movie' ? 'movies' : 'shows'), remove: () => { this.type = ''; this.typeSelect.value = ''; } });
		for (const name of ['status', 'genre', 'provider'] as const) {
			const value = this[name];
			if (value) active.push({ name: name === 'status' ? statusLabel(value) : value, remove: () => { this[name] = ''; this.filters[name].value = ''; } });
		}
		if (this.onlyFavorites) active.push({ name: t('favorites'), remove: () => { this.onlyFavorites = false; } });
		this.heartButton.toggle(this.plugin.shows('heart'));
		this.heartButton.toggleClass('is-active', this.onlyFavorites);
		this.heartButton.setAttribute('aria-pressed', String(this.onlyFavorites));
		filterButton.empty();
		setIcon(filterButton.createSpan(), 'sliders-horizontal');
		filterButton.appendText(active.length > 0 ? t('filtersCount', { count: active.length }) : t('filters'));
		filterButton.setAttribute('aria-expanded', String(filtersOpen));
		this.filterPanel.toggleClass('is-hidden', !filtersOpen);
		chips.empty();
		chips.toggleClass('is-hidden', active.length === 0 || filtersOpen);
		if (!filtersOpen) {
			for (const { name, remove } of active) {
				const chip = chips.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button', 'aria-label': t('removeFilter', { name }) } });
				chip.appendText(name);
				setIcon(chip.createSpan(), 'x');
				chip.addEventListener('click', () => {
					remove();
					this.renderGrid();
					filterButton.focus();
				});
			}
		}
		// After the choices, wherever they are
		(filtersOpen ? this.filterPanel : chips).append(this.clearButton);
		this.clearButton.toggleClass('is-hidden', active.length < 2);
	}

	refresh(): void {
		this.healthButton.toggle(this.plugin.shows('health'));
		if (!this.plugin.shows('heart')) this.onlyFavorites = false;
		const items = this.plugin.library.all();
		const count = this.plugin.shows('rateQueue') ? toRate(items).length : 0;
		this.unrated.toggle(count > 0);
		this.unrated.setText(t('toRate', { count }));
		const collator = new Intl.Collator();
		const unique = (values: string[]) => Array.from(new Set(values.filter(Boolean))).sort((a, b) => collator.compare(a, b));
		const fill = (name: 'status' | 'genre' | 'provider', all: string, values: string[], label = (value: string) => value) => {
			// Keep the current choice even when its last title is gone, so the filter stays visible
			const options = this[name] && !values.includes(this[name]) ? [...values, this[name]] : values;
			const select = this.filters[name];
			select.empty();
			select.createEl('option', { value: '', text: all });
			options.forEach(value => select.createEl('option', { value, text: label(value) }));
			select.value = this[name];
			select.toggleClass('is-hidden', options.length === 0);
		};
		fill('status', t('allStatuses'), inOrder(unique(items.map(media => media.status))), statusLabel);
		fill('genre', t('allGenres'), unique(items.flatMap(media => media.genres)));
		fill('provider', t('allProviders'), unique(items.flatMap(media => media.providers)));
		this.renderGrid();
	}

	private renderGrid(): void {
		this.renderFilters();
		const all = this.plugin.library.all();
		const matches = parseSearch(this.query);
		const { descending, posterWidth, folder } = this.plugin.settings;
		const isByDate = this.plugin.settings.sort === 'added' && this.plugin.shows('sortAdded');
		const sort = this.plugin.settings.sort === 'added' && !isByDate ? 'watched' : this.plugin.settings.sort;
		const addedAt = (media: Media) => this.plugin.library.createdAt(media);
		const items = sortMedia(all.filter(media =>
			(!this.onlyFavorites || media.isFavorite) &&
			(!this.type || media.type === this.type) &&
			(!this.status || media.status === this.status) &&
			(!this.genre || media.genres.includes(this.genre)) &&
			(!this.provider || media.providers.includes(this.provider)) &&
			matches(media)
		), sort, descending, addedAt);

		this.counter.setText(items.length === all.length ? t('count', { count: all.length }) : t('countFiltered', { count: items.length, total: all.length }));
		this.grid.empty();
		this.grid.style.setProperty('--seen-and-noted-poster-width', `${posterWidth}px`);
		if (items.length === 0) {
			const empty = this.grid.createDiv({ cls: 'seen-and-noted-empty' });
			empty.createEl('p', { text: all.length > 0 ? t('noResult') : t('emptyLibrary', { folder }) });
			if (all.length === 0) {
				empty.createEl('button', { text: t('openSettings') }).addEventListener('click', () => this.plugin.openSettings());
			}
			return;
		}
		const fragment = createFragment();
		items.forEach(media => {
			const date = isByDate ? addedAt(media) : null;
			renderCard(fragment, this.plugin, media, null, date === null ? undefined : t('addedOn', { date: formatDate(toLocalDate(new Date(date))) }));
		});
		this.grid.append(fragment);
	}
}
