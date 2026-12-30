import { debounce, Platform, setIcon } from 'obsidian';
import { meaningOf, ownStatus, STATUSES, type Media } from '../domain/media';
import { isAnime } from '../domain/genres';
import { toRate } from '../domain/journal';
import { parseSearch } from '../domain/search';
import { toLocalDate } from '../domain/dates';
import { sagaName } from '../domain/names';
import { SORTS, sortMedia, type Sort } from '../domain/sort';
import { formatDate, formatRating, statusLabel, t } from '../i18n';
import { inScale } from '../domain/rating';
import type SeenAndNotedPlugin from '../main';
import { GROUPINGS, groupMedia, hasFilters, isSameView, NO_FILTERS, readFilters, readView, type Group, type Grouping, type LibraryFilters, type SavedView, type TypeFilter } from '../domain/libraryView';
import { iconButton, renderCard, renderRow } from './components';
import { NearbyPlaces } from './nearby';
import { ViewNameModal } from './viewNameModal';

// The ones of the user come right after the one they stand for
const rankOf = (status: string) => ((STATUSES as readonly string[]).indexOf(meaningOf(status)) + 1 || STATUSES.length + 1) + (ownStatus(status) ? 0.5 : 0);
// On this device: what is being looked at on a phone is not what is on the computer
const MEMORY = 'seen-and-noted-library';
const inOrder = (statuses: string[]) => statuses.sort((a, b) => rankOf(a) - rankOf(b));

const TYPE_NAMES = { Movie: 'movies', Series: 'shows', Anime: 'animes' } as const;

export class LibraryTab {
	private query = '';
	private type: TypeFilter = '';
	private status = '';
	private genre = '';
	private provider = '';
	private readonly grid: HTMLElement;
	private places: NearbyPlaces | null = null;
	// What is in the grid and where
	private arrangement = '';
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
	private rewatchButton!: HTMLElement;
	private onlyFavorites = false;
	private onlyRewatch = false;
	private clearButton!: HTMLElement;
	private viewBar!: HTMLElement;
	private sortSelect!: HTMLSelectElement;
	private groupSelect!: HTMLSelectElement;
	private directionButton!: HTMLElement;
	private layoutButton!: HTMLElement;
	private readonly page: HTMLElement | null;
	// Where the page was, until it is found again or the user moves
	private wantedTop = 0;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly parent: HTMLElement) {
		this.page = parent.closest<HTMLElement>('.seen-and-noted');
		this.renderToolbar();
		this.recall();
		const line = parent.createDiv({ cls: 'seen-and-noted-count' });
		this.counter = line.createSpan({ attr: { 'aria-live': 'polite' } });
		this.unrated = line.createEl('button', { cls: 'seen-and-noted-link', attr: { type: 'button' } });
		this.unrated.addEventListener('click', () => this.plugin.openRating());
		this.grid = parent.createDiv({ cls: 'seen-and-noted-grid' });
		this.refresh();
		const stop = () => { this.wantedTop = 0; };
		for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown']) this.page?.addEventListener(name, stop, { passive: true });
		this.page?.addEventListener('scroll', debounce(() => this.remember(), 400, true), { passive: true });
	}

	private filtersNow(): LibraryFilters {
		const { query, type, status, genre, provider, onlyFavorites, onlyRewatch } = this;
		return { query, type, status, genre, provider, favorites: onlyFavorites, rewatch: onlyRewatch };
	}

	private viewNow(): Omit<SavedView, 'name'> {
		const { sort, descending, libraryGroup } = this.plugin.settings;
		return { ...this.filtersNow(), sort, descending, group: libraryGroup };
	}

	private setFilters({ query, type, status, genre, provider, favorites, rewatch }: LibraryFilters): void {
		Object.assign(this, { query, type, status, genre, provider, onlyFavorites: favorites, onlyRewatch: rewatch });
		this.searchInput.value = query;
		this.typeSelect.value = type;
	}

	private recall(): void {
		if (!this.plugin.shows('rememberLibrary')) return;
		const saved = this.plugin.app.loadLocalStorage(MEMORY) as { top?: unknown } | null;
		if (!saved) return;
		this.setFilters(readFilters(saved));
		this.wantedTop = Number(saved.top) || 0;
	}

	private remember(): void {
		// Another tab scrolls the same page
		if (!this.parent.isShown() || this.wantedTop > 0) return;
		this.plugin.app.saveLocalStorage(MEMORY, this.plugin.shows('rememberLibrary') ? { ...this.filtersNow(), top: this.page?.scrollTop ?? 0 } : null);
	}

	private returnToTop(): void {
		const { page, wantedTop } = this;
		if (!page || wantedTop === 0) return;
		window.requestAnimationFrame(() => {
			if (this.wantedTop === 0 || !this.parent.isShown()) return;
			page.scrollTop = wantedTop;
			// The library can still be loading
			if (page.scrollTop >= wantedTop - 1) this.wantedTop = 0;
		});
	}

	private applyView(view: SavedView | null): void {
		const { settings } = this.plugin;
		this.setFilters(view ?? NO_FILTERS);
		if (view) {
			settings.sort = view.sort;
			settings.descending = view.descending;
		}
		settings.libraryGroup = view?.group ?? '';
		void this.plugin.keepSettings();
		this.refresh();
	}

	// The views of the user, and a way to keep the one on screen
	private renderViews(): void {
		const { plugin, viewBar } = this;
		const { settings } = plugin;
		viewBar.empty();
		const views = plugin.shows('savedViews') ? settings.views.map(readView) : [];
		const now = this.viewNow();
		const current = views.find(view => isSameView(view, now));
		for (const view of views) {
			const { name } = view;
			const button = viewBar.createEl('button', { cls: 'seen-and-noted-view', attr: { type: 'button', 'aria-pressed': String(view === current) } });
			setIcon(button.createSpan(), 'bookmark');
			button.createSpan({ text: name });
			button.toggleClass('is-active', view === current);
			button.addEventListener('click', () => {
				this.applyView(view === current ? null : view);
				this.viewBar.querySelectorAll<HTMLElement>('.seen-and-noted-view')[views.indexOf(view)]?.focus();
			});
		}
		// Only for the view in use: a cross on each would look like filters to take off
		if (current) {
			const { name } = current;
			iconButton(viewBar, 'trash-2', t('removeView', { name }), () => {
				const before = settings.views;
				const put = async (list: SavedView[]) => { settings.views = list; await plugin.saveSettings(); };
				void put(before.filter(other => other.name !== name));
				plugin.changes.record(t('viewRemoved', { name }), async () => {
					if (settings.views.some(other => other.name === name)) return false;
					const list = [...settings.views];
					list.splice(views.indexOf(current), 0, current);
					await put(list);
					return true;
				}, { always: true, name, undone: t('viewBack', { name }) });
			});
		}
		const canSave = plugin.shows('savedViews') && !current && (hasFilters(now) || now.group !== '');
		if (canSave) {
			const save = viewBar.createEl('button', { cls: 'seen-and-noted-link', attr: { type: 'button' } });
			setIcon(save.createSpan(), 'bookmark-plus');
			save.appendText(t('saveView'));
			save.addEventListener('click', () => new ViewNameModal(plugin, this.nameOf(now), views.map(({ name }) => name), name => {
				const view = { ...this.viewNow(), name };
				const others = settings.views;
				settings.views = others.some(other => other.name === name) ? others.map(other => other.name === name ? view : other) : [...others, view];
				void plugin.saveSettings();
			}).open());
		}
		viewBar.toggleClass('is-hidden', views.length === 0 && !canSave);
	}

	// A name to start from
	private nameOf({ query, type, status, genre, provider, favorites, rewatch }: LibraryFilters): string {
		return [type && t(type === 'Movie' ? 'movies' : 'shows'), genre, status && statusLabel(status), provider, favorites && t('favorites'), rewatch && t('toRewatch'), query.trim()].filter(Boolean).join(' · ');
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
		this.onlyFavorites = false; this.onlyRewatch = false;
		this.status = this.genre = this.provider = '';
		this.typeSelect.value = '';
		this.refresh();
	}

	private renderToolbar(): void {
		const { settings } = this.plugin;
		const toolbar = this.parent.createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-library-bar' });

		const search = toolbar.createEl('input', { type: 'search', cls: 'seen-and-noted-search', placeholder: t(Platform.isPhone ? 'searchShort' : 'search'), attr: { 'aria-label': t('search') } });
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

		this.viewBar = this.parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-views' });
		const select = (parent: HTMLElement, options: [string, string][], value: string, label: string, onChange: (value: string) => void) => {
			const element = parent.createEl('select', { cls: 'dropdown', attr: { 'aria-label': label } });
			options.forEach(([option, text]) => element.createEl('option', { value: option, text }));
			element.value = value;
			element.addEventListener('change', () => { onChange(element.value); this.renderGrid(); });
			return element;
		};
		this.typeSelect = select(this.filterPanel, [], '', t('allTypes'), value => this.type = value as TypeFilter);
		this.filters = {
			status: select(this.filterPanel, [], '', t('allStatuses'), value => this.status = value),
			genre: select(this.filterPanel, [], '', t('allGenres'), value => this.genre = value),
			provider: select(this.filterPanel, [], '', t('allProviders'), value => this.provider = value),
		};
		this.heartButton = this.filterPanel.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(this.heartButton.createSpan(), 'heart');
		this.heartButton.appendText(t('favorites'));
		this.heartButton.addEventListener('click', () => { this.onlyFavorites = !this.onlyFavorites; this.renderGrid(); });
		this.rewatchButton = this.filterPanel.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(this.rewatchButton.createSpan(), 'repeat');
		this.rewatchButton.appendText(t('toRewatch'));
		this.rewatchButton.addEventListener('click', () => { this.onlyRewatch = !this.onlyRewatch; this.renderGrid(); });
		this.sortSelect = select(toolbar, [], '', t('sort.watched'), value => {
			settings.sort = value as Sort;
			void this.plugin.saveSettings();
		});

		this.groupSelect = select(this.filterPanel, [], '', t('noGroup'), value => {
			settings.libraryGroup = value as Grouping;
			void this.plugin.keepSettings();
		});

		const button = (icon: string, label: string, onClick: () => void, cls = 'clickable-icon') => {
			const element = toolbar.createEl('button', { cls, attr: { 'aria-label': label } });
			setIcon(element, icon);
			element.addEventListener('click', onClick);
			return element;
		};
		this.directionButton = button('arrow-down-wide-narrow', t('reverse'), () => {
			settings.descending = !settings.descending;
			void this.plugin.saveSettings();
			this.renderGrid();
		});
		toolbar.append(this.filterButton);
		this.layoutButton = button('list', '', () => {
			settings.libraryLayout = settings.libraryLayout === 'list' ? 'grid' : 'list';
			void this.plugin.keepSettings();
			this.renderGrid();
		});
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
		const { settings } = this.plugin;
		this.sortSelect.value = this.canSort(settings.sort) ? settings.sort : 'watched';
		setIcon(this.directionButton, settings.descending ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide');
		this.groupSelect.toggle(this.plugin.shows('grouping'));
		this.groupSelect.value = this.grouping();
		const isList = settings.libraryLayout === 'list';
		this.layoutButton.toggle(this.plugin.shows('listLayout'));
		this.layoutButton.setAttribute('aria-label', t(isList ? 'showGrid' : 'showList'));
		setIcon(this.layoutButton, isList ? 'layout-grid' : 'list');
		this.renderViews();
		const active: { name: string; remove: () => void }[] = [];
		if (this.type) active.push({ name: t(TYPE_NAMES[this.type]), remove: () => { this.type = ''; this.typeSelect.value = ''; } });
		for (const name of ['status', 'genre', 'provider'] as const) {
			const value = this[name];
			if (value) active.push({ name: name === 'status' ? statusLabel(value) : value, remove: () => { this[name] = ''; this.filters[name].value = ''; } });
		}
		if (this.onlyFavorites) active.push({ name: t('favorites'), remove: () => { this.onlyFavorites = false; } });
		if (this.onlyRewatch) active.push({ name: t('toRewatch'), remove: () => { this.onlyRewatch = false; } });
		this.rewatchButton.toggle(this.plugin.shows('rewatch'));
		this.rewatchButton.toggleClass('is-active', this.onlyRewatch);
		this.rewatchButton.setAttribute('aria-pressed', String(this.onlyRewatch));
		this.heartButton.toggle(this.plugin.shows('heart'));
		this.heartButton.toggleClass('is-active', this.onlyFavorites);
		this.heartButton.setAttribute('aria-pressed', String(this.onlyFavorites));
		filterButton.empty();
		setIcon(filterButton.createSpan(), 'sliders-horizontal');
		const label = active.length > 0 ? t('filtersCount', { count: active.length }) : t('filters');
		filterButton.createSpan({ cls: 'seen-and-noted-filter-name', text: label });
		filterButton.setAttribute('aria-label', label);
		filterButton.toggleClass('has-filters', active.length > 0);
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
		if (!this.plugin.shows('rewatch')) this.onlyRewatch = false;
		if (!this.plugin.shows('animeFilter') && this.type === 'Anime') this.type = '';
		this.fillOrders();
		const items = this.plugin.library.all();
		// Only for those who watch some
		const hasAnime = this.type === 'Anime' || (this.plugin.shows('animeFilter') && items.some(isAnime));
		this.fillSelect(this.typeSelect, [['', t('allTypes')], ['Movie', t('movies')], ['Series', t('shows')], ...(hasAnime ? [['Anime', t('animes')] as [string, string]] : [])], this.type);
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
		fill('status', t('allStatuses'), inOrder(unique(items.map(media => media.statusText))), statusLabel);
		fill('genre', t('allGenres'), unique(items.flatMap(media => media.genres)));
		fill('provider', t('allProviders'), unique(items.flatMap(media => media.providers)));
		this.renderGrid();
	}

	private fillSelect(select: HTMLSelectElement, options: [string, string][], value: string): void {
		select.empty();
		options.forEach(([value, text]) => select.createEl('option', { value, text }));
		select.value = value;
	}

	// Some of them come and go with their feature
	private fillOrders(): void {
		const { sort } = this.plugin.settings;
		this.fillSelect(this.sortSelect, SORTS.filter(name => this.canSort(name)).map(name => [name, t(`sort.${name}`)]), this.canSort(sort) ? sort : 'watched');
		this.fillSelect(this.groupSelect, GROUPINGS.filter(name => name !== 'rating' || this.plugin.shows('ratings')).map(name => [name, t(name ? `group.${name}` : 'noGroup')]), this.grouping());
	}

	private renderGrid(): void {
		this.renderFilters();
		this.remember();
		const all = this.plugin.library.all();
		const matches = parseSearch(this.query);
		const { descending, posterWidth, folder } = this.plugin.settings;
		const sort = this.canSort(this.plugin.settings.sort) ? this.plugin.settings.sort : 'watched';
		const isByDate = sort === 'added';
		const addedAt = (media: Media) => this.plugin.library.createdAt(media);
		const items = sortMedia(all.filter(media =>
			(!this.onlyFavorites || media.isFavorite) &&
			(!this.onlyRewatch || media.isRewatch) &&
			(!this.type || (this.type === 'Anime' ? isAnime(media) : media.type === this.type)) &&
			(!this.status || media.statusText === this.status) &&
			(!this.genre || media.genres.includes(this.genre)) &&
			(!this.provider || media.providers.includes(this.provider)) &&
			matches(media)
		), sort, descending, addedAt);

		this.counter.setText(items.length === all.length ? t('count', { count: all.length }) : t('countFiltered', { count: items.length, total: all.length }));
		this.grid.style.setProperty('--seen-and-noted-poster-width', `${posterWidth}px`);
		if (items.length === 0) {
			this.clearGrid();
			const empty = this.grid.createDiv({ cls: 'seen-and-noted-empty' });
			empty.createEl('p', { text: all.length > 0 ? t('noResult') : t('emptyLibrary', { folder }) });
			if (all.length === 0) {
				const buttons = empty.createDiv({ cls: 'seen-and-noted-chips' });
				buttons.createEl('button', { text: t('welcomeAgain') }).addEventListener('click', () => { this.plugin.settings.hidesWelcome = false; void this.plugin.saveSettings(); });
				buttons.createEl('button', { text: t('openSettings') }).addEventListener('click', () => this.plugin.openSettings());
			}
			return;
		}
		const by = this.plugin.shows('grouping') ? this.grouping() : '';
		// Oldest first when the titles are sorted that way
		const isUp = !descending && (by === 'rating' ? sort === 'rating' : by === 'watched' ? sort === 'watched' : sort === 'release');
		const groups: Group[] = by ? groupMedia(items, by, isUp) : [{ value: null, items }];
		const around = groups.flatMap(group => group.items.map(({ path }) => path));
		const isList = this.plugin.shows('listLayout') && this.plugin.settings.libraryLayout === 'list';
		const draw = (media: Media) => (place: HTMLElement) => {
			const added = isByDate ? addedAt(media) : null;
			const date = added === null ? undefined : t('addedOn', { date: formatDate(toLocalDate(new Date(added))) });
			if (isList) renderRow(place, this.plugin, media, date, around);
			else renderCard(place, this.plugin, media, null, date, around);
		};
		const arrangement = JSON.stringify([by, isList, this.plugin.settings.cardInfo, groups.map(({ value, items }) => [value, items.map(({ path }) => path)])]);
		if (this.places && arrangement === this.arrangement) {
			this.places.redraw(groups.flatMap(group => group.items.map(draw)));
			return this.returnToTop();
		}
		this.clearGrid();
		this.arrangement = arrangement;
		this.grid.toggleClass('is-list', isList);
		const fragment = createFragment();
		const places = this.places = new NearbyPlaces(this.grid);
		for (const { value, items } of groups) {
			if (by) {
				const heading = fragment.createEl('h3', { cls: 'seen-and-noted-group', text: this.groupName(by, value) });
				heading.createSpan({ cls: 'seen-and-noted-muted', text: String(items.length) });
			}
			for (const media of items) {
				places.add(fragment, draw(media));
			}
		}
		this.grid.append(fragment);
		places.start();
		this.returnToTop();
	}

	private clearGrid(): void {
		this.places?.stop();
		this.places = null;
		this.grid.empty();
		this.grid.removeClass('is-list');
	}

	private canSort(sort: Sort): boolean {
		return sort === 'added' ? this.plugin.shows('sortAdded') : sort !== 'rating' || this.plugin.shows('ratings');
	}

	private grouping(): Grouping {
		const { libraryGroup } = this.plugin.settings;
		return libraryGroup === 'rating' && !this.plugin.shows('ratings') ? '' : libraryGroup;
	}

	private groupName(by: Exclude<Grouping, ''>, value: string | number | null): string {
		if (value === null) return t(`groupNone.${by === 'decade' ? 'release' : by}`);
		if (by === 'decade') return t('decadeOf', { year: value });
		if (by === 'rating') return formatRating(Number(value) / inScale(1));
		return by === 'status' ? statusLabel(String(value)) : by === 'saga' ? sagaName(String(value)) : String(value);
	}
}
