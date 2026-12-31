import { debounce, Menu, Platform, setIcon } from 'obsidian';
import { meaningOf, ownStatus, STATUSES, type Media } from '../domain/media';
import { isAnime } from '../domain/genres';
import { toRate } from '../domain/journal';
import { canGroup, fieldKey, fieldOf, isFieldKey, readField, startsDown, type OwnField } from '../domain/fields';
import { fieldLabel } from './fieldsModal';
import { normalize, parseSearch, plainWords, withWord, wordIn } from '../domain/search';
import { toLocalDate } from '../domain/dates';
import { sagaName } from '../domain/names';
import { SORTS, sortMedia, type Sort } from '../domain/sort';
import { formatDate, formatDuration, formatNumber, formatRating, statusLabel, t } from '../i18n';
import { inScale } from '../domain/rating';
import type { ScreenModule } from '../module';
import { GROUPINGS, groupMedia, hasFilters, isSameView, matchesFilters, MORE_FILTERS, NO_FILTERS, RATINGS, RUNTIMES, readFilters, readView, type Group, type Grouping, type LibraryFilters, type SavedView, type TypeFilter } from '../domain/libraryView';
import { indexNames, searchIdeas, type SearchIndex } from '../domain/searchIdeas';
import { GRID_KEYS, moveInGrid } from './gridKeys';
import { HelpModal } from './helpModal';
import { CUSTOMIZE_ICON, iconButton, openMediaMenu, renderCard, renderRow } from './components';
import { CardModal } from './cardModal';
import { ResumeRow } from './resumeRow';
import { SelectionBar } from './selectionBar';
import { NearbyPlaces } from './nearby';
import { ViewNameModal } from './viewNameModal';

// The ones of the user come right after the one they stand for
const rankOf = (status: string) => ((STATUSES as readonly string[]).indexOf(meaningOf(status)) + 1 || STATUSES.length + 1) + (ownStatus(status) ? 0.5 : 0);
// On this device: what is being looked at on a phone is not what is on the computer
const MEMORY = 'seen-and-noted-library';
const inOrder = (statuses: string[]) => statuses.sort((a, b) => rankOf(a) - rankOf(b));

const SELECTS = ['status', 'genre', 'provider', ...MORE_FILTERS] as const;
type SelectName = typeof SELECTS[number];
const ALL_NAMES = { status: 'allStatuses', genre: 'allGenres', provider: 'allProviders', year: 'allYears', runtime: 'anyLength', rating: 'allRatings', person: 'withAnyone' } as const;
// How a filter reads, in its list and once it is chosen
function filterLabel(name: SelectName, value: string): string {
	switch (name) {
		case 'status': return statusLabel(value);
		case 'year': return value.endsWith('s') ? t('decadeOf', { year: value.slice(0, -1) }) : value;
		case 'runtime': return t(value.startsWith('<') ? 'lessThan' : 'moreThan', { time: formatDuration(Number(value.slice(1))) });
		case 'rating': return value === 'none' ? t('groupNone.rating') : value.startsWith('<') ? t('lessThan', { time: formatRating(Number(value.slice(1))) }) : value === '5' ? formatRating(5) : t('orMore', { value: formatRating(Number(value)) });
		case 'person': return t('watchedWith', { name: value });
		default: return value;
	}
}

const TYPE_NAMES = { Movie: 'movies', Series: 'shows', Anime: 'animes' } as const;

export class LibraryTab {
	private query = '';
	private type: TypeFilter = '';
	private status = '';
	private genre = '';
	private provider = '';
	private year = '';
	private runtime = '';
	private rating = '';
	private person = '';
	private readonly resume: ResumeRow;
	private readonly selection: SelectionBar;
	// The titles shown, in their order
	private around: string[] = [];
	private ideas!: HTMLElement;
	private index: { items: Media[]; names: SearchIndex } | null = null;
	private selectButton!: HTMLElement;
	private readonly grid: HTMLElement;
	private places: NearbyPlaces | null = null;
	// What is in the grid and where
	private arrangement = '';
	private readonly counter: HTMLElement;
	private readonly customize: HTMLElement;
	private readonly unrated: HTMLButtonElement;
	private filters!: Record<SelectName, HTMLSelectElement>;
	private typeSelect!: HTMLSelectElement;
	private searchInput!: HTMLInputElement;

	private healthButton!: HTMLElement;
	private filterButton!: HTMLElement;
	private filterPanel!: HTMLElement;
	// On a phone, the filters used less often wait behind a button
	private helpLink: HTMLElement | null = null;
	private moreButton: HTMLButtonElement | null = null;
	private isMoreShown = false;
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
	private fieldFilters!: HTMLElement;
	private layoutButton!: HTMLElement;
	private readonly page: HTMLElement | null;
	// Where the page was, until it is found again or the user moves
	private wantedTop = 0;

	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement) {
		this.page = parent.closest<HTMLElement>('.seen-and-noted');
		this.renderToolbar();
		this.recall();
		this.resume = new ResumeRow(plugin, parent.createDiv({ cls: 'seen-and-noted-resume-holder' }));
		const selection = parent.createDiv();
		const line = parent.createDiv({ cls: 'seen-and-noted-count' });
		this.counter = line.createSpan({ attr: { 'aria-live': 'polite' } });
		this.customize = iconButton(line, CUSTOMIZE_ICON, t('cardInfo'), () => new CardModal(this.plugin).open());
		this.unrated = line.createEl('button', { cls: 'seen-and-noted-link', attr: { type: 'button' } });
		this.unrated.addEventListener('click', () => this.plugin.navigator.openRating());
		this.grid = parent.createDiv({ cls: 'seen-and-noted-grid' });
		this.selection = new SelectionBar(plugin, selection, () => this.around, () => this.paintSelected());
		// Before the title itself: while some are being chosen, a click is not a visit
		this.grid.addEventListener('click', event => {
			const path = this.selection.isOn ? this.pathAt(event) : null;
			if (path === null) return;
			event.preventDefault();
			event.stopPropagation();
			this.selection.toggle(path, event.shiftKey);
		}, { capture: true });
		this.grid.addEventListener('contextmenu', event => {
			const media = this.plugin.shows('selectMany') ? this.plugin.library.at(this.pathAt(event) ?? '') : undefined;
			if (!media) return;
			event.preventDefault();
			event.stopPropagation();
			if (this.selection.isOn) this.selection.toggle(media.path, false);
			else openMediaMenu(this.plugin, media, event, () => this.selection.start(media.path));
		}, { capture: true });
		parent.addEventListener('keydown', event => {
			if (event.key !== 'Escape' || !this.selection.isOn) return;
			event.stopPropagation();
			this.selection.stop();
			this.selectButton.focus({ preventScroll: true });
		});
		this.grid.addEventListener('keydown', event => {
			if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !GRID_KEYS.includes(event.key)) return;
			event.preventDefault();
			// Up from the first row: back to the search
			if (!this.moveTo(event.key) && event.key === 'ArrowUp') this.searchInput.focus();
		});
		this.searchInput.addEventListener('keydown', event => {
			if (event.key === 'ArrowDown' && this.moveTo(event.key)) event.preventDefault();
		});
		this.refresh();
		const stop = () => { this.wantedTop = 0; };
		for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown']) this.page?.addEventListener(name, stop, { passive: true });
		this.page?.addEventListener('scroll', debounce(() => this.remember(), 400, true), { passive: true });
	}

	destroy(): void {
		this.resume.destroy();
	}

	private moveTo(key: string): boolean {
		return moveInGrid(this.grid, key, place => this.places?.draw(place)) !== null;
	}

	private pathAt({ target }: MouseEvent): string | null {
		return (target as Element | null)?.closest<HTMLElement>('[data-path]')?.dataset['path'] ?? null;
	}

	private paintSelected(place: HTMLElement = this.grid): void {
		const { isOn } = this.selection;
		this.grid.toggleClass('is-selecting', isOn);
		this.selectButton.toggleClass('is-active', isOn);
		this.selectButton.setAttribute('aria-pressed', String(isOn));
		for (const card of Array.from(place.querySelectorAll<HTMLElement>('[data-path]'))) {
			const isSelected = this.selection.has(card.dataset['path'] ?? '');
			card.toggleClass('is-selected', isSelected);
			if (isOn) card.setAttribute('aria-pressed', String(isSelected));
			else card.removeAttribute('aria-pressed');
		}
	}

	private filtersNow(): LibraryFilters {
		const { query, type, status, genre, provider, onlyFavorites, onlyRewatch, year, runtime, rating, person } = this;
		return { query, type, status, genre, provider, year, runtime, rating, person, favorites: onlyFavorites, rewatch: onlyRewatch };
	}

	private viewNow(): Omit<SavedView, 'name'> {
		const { sort, descending, libraryGroup } = this.plugin.settings;
		return { ...this.filtersNow(), sort, descending, group: libraryGroup };
	}

	private setFilters({ favorites, rewatch, ...others }: LibraryFilters): void {
		const { query, type } = others;
		Object.assign(this, { ...others, onlyFavorites: favorites, onlyRewatch: rewatch });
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

	openSaved(name: string): void {
		const view = this.plugin.settings.views.find(other => other.name === name);
		if (view) this.applyView(readView(view));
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
	private nameOf(filters: LibraryFilters): string {
		const { query, type, genre, favorites, rewatch } = filters;
		return [type && t(TYPE_NAMES[type]), genre, ...SELECTS.filter(name => name !== 'genre' && filters[name]).map(name => filterLabel(name, filters[name])), favorites && t('favorites'), rewatch && t('toRewatch'), query.trim()].filter(Boolean).join(' · ');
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
		for (const name of SELECTS) this[name] = '';
		this.typeSelect.value = '';
		this.refresh();
	}

	private renderToolbar(): void {
		const { settings } = this.plugin;
		const toolbar = this.parent.createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-library-bar' });

		const search = toolbar.createEl('input', { type: 'search', cls: 'seen-and-noted-search', placeholder: t('search'), attr: { 'aria-label': t('search') } });
		const update = debounce(() => { this.query = search.value; this.renderFieldFilters(); this.renderGrid(); this.renderSearchIdeas(); }, 120, true);
		search.addEventListener('input', update);
		this.searchInput = search;
		const add = toolbar.createEl('button', { cls: 'mod-cta seen-and-noted-pick', attr: { type: 'button', 'aria-label': t('add') } });
		setIcon(add.createSpan(), 'plus');
		add.appendText(t('addShort'));
		add.addEventListener('click', () => this.plugin.navigator.openAdd());

		this.filterButton = createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		this.filterPanel = createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-filters' });
		this.filterButton.addEventListener('click', () => {
			settings.filtersOpen = !settings.filtersOpen;
			void this.plugin.keepSettings();
			this.renderFilters();
		});

		this.ideas = this.parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-search-ideas is-hidden' });
		this.viewBar = this.parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-views' });
		const select = (parent: HTMLElement, options: [string, string][], value: string, label: string, onChange: (value: string) => void) => {
			const element = parent.createEl('select', { cls: 'dropdown', attr: { 'aria-label': label } });
			options.forEach(([option, text]) => element.createEl('option', { value: option, text }));
			element.value = value;
			element.addEventListener('change', () => { onChange(element.value); this.renderGrid(); });
			return element;
		};
		this.typeSelect = select(this.filterPanel, [], '', t('allTypes'), value => this.type = value as TypeFilter);
		this.filters = Object.fromEntries(SELECTS.map(name => [name, select(this.filterPanel, [], '', t(ALL_NAMES[name]), value => this[name] = value)])) as typeof this.filters;
		this.heartButton = this.filterPanel.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(this.heartButton.createSpan(), 'heart');
		this.heartButton.appendText(t('favorites'));
		this.heartButton.addEventListener('click', () => { this.onlyFavorites = !this.onlyFavorites; this.renderGrid(); });
		this.rewatchButton = this.filterPanel.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(this.rewatchButton.createSpan(), 'repeat');
		this.rewatchButton.appendText(t('toRewatch'));
		this.rewatchButton.addEventListener('click', () => { this.onlyRewatch = !this.onlyRewatch; this.renderGrid(); });
		this.fieldFilters = this.filterPanel.createDiv({ cls: 'seen-and-noted-field-filters' });
		this.sortSelect = select(toolbar, [], '', t('sort.watched'), value => {
			settings.sort = value as Sort;
			const field = this.fieldIn(value);
			if (field) settings.descending = startsDown(field);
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
		this.selectButton = button('copy-check', t('selectMany'), () => this.selection.isOn ? this.selection.stop() : this.selection.start());
		this.healthButton = button('list-checks', t('health'), () => this.plugin.navigator.openHealth());
		if (Platform.isMobile) this.gather(toolbar);
		if (Platform.isPhone) {
			this.moreButton = this.filterPanel.createEl('button', { cls: 'seen-and-noted-link', attr: { type: 'button' } });
			this.moreButton.addEventListener('click', () => { this.isMoreShown = !this.isMoreShown; this.renderFilters(); });
		}
		this.chips = this.parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-filter-chips' });
		this.parent.append(this.filterPanel);
		// On a phone and a tablet it is in the menu
		if (!Platform.isMobile) {
			this.helpLink = createEl('button', { cls: 'seen-and-noted-link seen-and-noted-search-help', text: t('searchExamples'), attr: { type: 'button' } });
			this.helpLink.addEventListener('click', () => new HelpModal(this.plugin).open());
		}
		this.clearButton = createEl('button', { cls: 'seen-and-noted-link', text: t('clearFilters'), attr: { type: 'button' } });
		this.clearButton.addEventListener('click', () => {
			this.clear();
			this.filterButton.focus();
		});
	}

	// On a phone and a tablet the search, the sorting and the filters stay in sight, the rest is one touch away
	private gather(toolbar: HTMLElement): void {
		const buttons = [this.directionButton, this.layoutButton, this.selectButton, this.healthButton];
		const icons = () => [this.plugin.settings.descending ? 'arrow-up-narrow-wide' : 'arrow-down-wide-narrow', this.plugin.settings.libraryLayout === 'list' ? 'layout-grid' : 'list', 'copy-check', 'list-checks'];
		createDiv().append(...buttons);
		const more = iconButton(toolbar, 'more-horizontal', t('moreActions'), () => {
			const menu = new Menu();
			buttons.forEach((button, i) => {
				// Each one follows its feature
				if (button.style.display === 'none') return;
				menu.addItem(item => item.setTitle(button.getAttribute('aria-label') ?? '').setIcon(icons()[i] ?? '').onClick(() => button.click()));
			});
			menu.addItem(item => item.setTitle(t('searchExamples')).setIcon('help-circle').onClick(() => new HelpModal(this.plugin).open()));
			const { right, bottom } = more.getBoundingClientRect();
			menu.showAtPosition({ x: right, y: bottom }, more.doc);
		});
		more.setAttribute('aria-haspopup', 'menu');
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
		for (const name of SELECTS) {
			const value = this[name];
			if (value) active.push({ name: filterLabel(name, value), remove: () => { this[name] = ''; this.filters[name].value = ''; } });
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
		this.foldFilters();
		(filtersOpen ? this.filterPanel : chips).append(this.clearButton);
		this.clearButton.toggleClass('is-hidden', active.length < 2);
		if (this.helpLink) this.filterPanel.append(this.helpLink);
	}

	// The ones in use are never hidden
	private foldFilters(): void {
		const { moreButton } = this;
		if (!moreButton) return;
		const rest: [HTMLElement, boolean][] = [...MORE_FILTERS.map(name => [this.filters[name], this[name] !== ''] as [HTMLElement, boolean]), [this.heartButton, this.onlyFavorites], [this.rewatchButton, this.onlyRewatch], [this.groupSelect, this.grouping() !== ''], [this.fieldFilters, Array.from(this.fieldFilters.querySelectorAll('select')).some(({ value }) => value !== '')]];
		rest.forEach(([element, isUsed]) => element.toggleClass('is-hidden', !isUsed && !this.isMoreShown));
		// Turned off with their feature, they are not worth a button
		moreButton.toggle(rest.some(([element, isUsed]) => !isUsed && element.style.display !== 'none'));
		moreButton.setText(t(this.isMoreShown ? 'fewerFilters' : 'moreFilters'));
		moreButton.setAttribute('aria-expanded', String(this.isMoreShown));
	}

	refresh(): void {
		this.healthButton.toggle(this.plugin.shows('health'));
		this.selectButton.toggle(this.plugin.shows('selectMany'));
		if (!this.plugin.shows('moreFilters')) for (const name of MORE_FILTERS) this[name] = '';
		if (!this.plugin.shows('ratings')) this.rating = '';
		if (!this.plugin.shows('company')) this.person = '';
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
		const fill = (name: SelectName, values: readonly string[]) => {
			// Keep the current choice even when its last title is gone, so the filter stays visible
			const options = this[name] && !values.includes(this[name]) ? [...values, this[name]] : values;
			const select = this.filters[name];
			select.empty();
			select.createEl('option', { value: '', text: t(ALL_NAMES[name]) });
			options.forEach(value => select.createEl('option', { value, text: filterLabel(name, value) }));
			select.value = this[name];
			select.toggle(options.length > 0);
		};
		fill('status', inOrder(unique(items.map(media => media.statusText))));
		fill('genre', unique(items.flatMap(media => media.genres)));
		fill('provider', unique(items.flatMap(media => media.providers)));
		const hasMore = this.plugin.shows('moreFilters');
		const years = hasMore ? Array.from(new Set(items.flatMap(({ year }) => year ?? []))).sort((a, b) => b - a) : [];
		fill('year', [...new Set(years.map(year => `${Math.floor(year / 10) * 10}s`)), ...years.map(String)]);
		fill('runtime', hasMore ? RUNTIMES.filter(runtime => items.some(media => matchesFilters(media, { ...NO_FILTERS, runtime }))) : []);
		fill('rating', hasMore && this.plugin.shows('ratings') ? RATINGS : []);
		fill('person', hasMore && this.plugin.shows('company') ? unique(items.flatMap(({ company }) => company.flatMap(({ people }) => people))) : []);
		this.renderFieldFilters();
		this.renderGrid();
		this.renderSearchIdeas();
	}

	// The choices of the user. They are written in the search: saved views and widgets know them too.
	private renderFieldFilters(): void {
		const { fieldFilters: parent, plugin } = this;
		parent.empty();
		const items = plugin.library.all();
		const fields = plugin.shows('ownFields') && plugin.shows('moreFilters') ? plugin.settings.ownFields.filter(({ kind, name }) => (kind === 'choice' || kind === 'yes') && items.some(({ own }) => own?.[name] !== undefined && own[name] !== null)) : [];
		parent.toggle(fields.length > 0);
		for (const field of fields) {
			const name = fieldLabel(field);
			const select = parent.createEl('select', { cls: 'dropdown', attr: { 'aria-label': name } });
			const options = field.kind === 'yes' ? [['yes', `${name} · ${t('yes')}`], ['no', `${name} · ${t('no')}`]] : Array.from(new Set([...field.options, ...items.flatMap(({ own }) => { const value = readField('choice', own?.[field.name]); return typeof value === 'string' ? value : []; })])).map(value => [value, value]);
			this.fillSelect(select, [['', name], ...options as [string, string][]], '');
			const names = [name, field.name, ...field.was ?? []];
			const word = names.map(other => wordIn(this.query, other)).find(Boolean) ?? '';
			select.value = options.find(([value = '']) => normalize(value) === normalize(word))?.[0] ?? '';
			select.addEventListener('change', () => {
				this.query = this.searchInput.value = withWord(names.reduce((query, other) => withWord(query, other, ''), this.query), name, select.value);
				this.renderGrid();
				this.renderSearchIdeas();
			});
		}
	}

	// What is being typed can be a person, a genre or a saga: no need to know the words of the search
	private renderSearchIdeas(): void {
		const { ideas: parent, plugin, query } = this;
		let found: ReturnType<typeof searchIdeas> = [];
		if (query.trim() && plugin.shows('searchIdeas')) {
			const items = plugin.library.all();
			if (this.index?.items !== items) this.index = { items, names: indexNames(items) };
			found = searchIdeas(query, this.index.names, field => t(`searchWord.${field}`));
		}
		parent.empty();
		parent.toggleClass('is-hidden', found.length === 0);
		for (const { field, name, count, query: wanted } of found) {
			const button = parent.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
			button.createSpan({ text: t(`searchIdea.${field}`, { name: field === 'saga' ? sagaName(name) : name }) });
			button.createSpan({ cls: 'seen-and-noted-muted', text: String(count) });
			button.addEventListener('click', () => {
				this.query = this.searchInput.value = wanted;
				this.renderGrid();
				this.renderSearchIdeas();
				if (!Platform.isMobile) this.searchInput.focus();
			});
		}
	}

	private fillSelect(select: HTMLSelectElement, options: [string, string][], value: string): void {
		select.empty();
		options.forEach(([value, text]) => select.createEl('option', { value, text }));
		select.value = value;
	}

	// Some of them come and go with their feature
	private fillOrders(): void {
		const { sort } = this.plugin.settings;
		this.fillSelect(this.sortSelect, [...SORTS.filter(name => this.canSort(name)).map((name): [string, string] => [name, t(`sort.${name}`)]), ...this.ownFields().map((field): [string, string] => [fieldKey(field.name), fieldLabel(field)])], this.canSort(sort) ? sort : 'watched');
		this.fillSelect(this.groupSelect, GROUPINGS.filter(name => name !== 'rating' || this.plugin.shows('ratings')).map((name): [string, string] => [name, t(name ? `group.${name}` : 'noGroup')]).concat(this.ownFields().filter(canGroup).map(field => [fieldKey(field.name), t('groupField', { name: fieldLabel(field) })])), this.grouping());
	}

	private renderGrid(): void {
		this.renderFilters();
		this.remember();
		const all = this.plugin.library.all();
		const matches = parseSearch(this.query);
		const filters = this.filtersNow();
		// Looking for something else: the results come first
		void this.resume.refresh(!hasFilters(filters));
		const { descending, posterWidth, folder } = this.plugin.settings;
		const sort = this.canSort(this.plugin.settings.sort) ? this.plugin.settings.sort : 'watched';
		const isByDate = sort === 'added';
		const addedAt = (media: Media) => this.plugin.library.createdAt(media);
		const items = sortMedia(all.filter(media =>
			matchesFilters(media, filters) && matches(media)
		), sort, descending, addedAt, this.plugin.settings.ownFields);

		this.counter.setText(items.length === all.length ? t('count', { count: all.length }) : t('countFiltered', { count: items.length, total: all.length }));
		this.customize.toggle(all.length > 0);
		this.grid.style.setProperty('--seen-and-noted-poster-width', `${posterWidth}px`);
		if (items.length === 0) {
			this.around = [];
			this.selection.refresh();
			this.clearGrid();
			const empty = this.grid.createDiv({ cls: 'seen-and-noted-empty' });
			empty.createEl('p', { text: all.length > 0 ? t('noResult') : t('emptyLibrary', { folder }) });
			if (all.length > 0) this.offerMore(empty, all.filter(matches).length);
			if (all.length === 0) {
				const buttons = empty.createDiv({ cls: 'seen-and-noted-chips' });
				buttons.createEl('button', { text: t('welcomeAgain') }).addEventListener('click', () => { this.plugin.settings.hidesWelcome = false; void this.plugin.saveSettings(); });
				buttons.createEl('button', { text: t('openSettings') }).addEventListener('click', () => this.plugin.navigator.openSettings());
			}
			return;
		}
		const by = this.plugin.shows('grouping') ? this.grouping() : '';
		// Oldest first when the titles are sorted that way
		const isUp = !descending && (isFieldKey(by) ? sort === by : by === 'rating' ? sort === 'rating' : by === 'watched' ? sort === 'watched' : sort === 'release');
		const field = this.fieldIn(by);
		const groups: Group[] = by ? groupMedia(items, by, isUp, field && { field, isReversed: descending && sort === by }) : [{ value: null, items }];
		const around = this.around = groups.flatMap(group => group.items.map(({ path }) => path));
		this.selection.refresh();
		const isList = this.plugin.shows('listLayout') && this.plugin.settings.libraryLayout === 'list';
		const draw = (media: Media) => (place: HTMLElement) => {
			const added = isByDate ? addedAt(media) : null;
			const date = added === null ? undefined : t('addedOn', { date: formatDate(toLocalDate(new Date(added))) });
			if (isList) renderRow(place, this.plugin, media, date, around);
			else renderCard(place, this.plugin, media, null, date, around);
			if (this.selection.isOn) this.paintSelected(place);
		};
		const arrangement = JSON.stringify([by, isList, isList ? this.plugin.settings.listInfo : this.plugin.settings.cardInfo, groups.map(({ value, items }) => [value, items.map(({ path }) => path)])]);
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

	// Hidden by a filter, or not in the library yet
	private offerMore(parent: HTMLElement, hidden: number): void {
		const words = plainWords(this.query);
		const button = (text: string, icon: string, onClick: () => void) => {
			const element = parent.createEl('button', { cls: 'mod-cta seen-and-noted-pick', attr: { type: 'button' } });
			setIcon(element.createSpan(), icon);
			element.appendText(text);
			element.addEventListener('click', onClick);
		};
		if (hidden > 0) button(t('showHidden', { count: hidden }), 'filter-x', () => { this.clear(); this.searchInput.focus({ preventScroll: true }); });
		else if (words.length > 1 && this.plugin.shows('searchIdeas')) button(t('addThis', { title: words }), 'plus', () => this.plugin.navigator.openAdd(words));
	}

	private clearGrid(): void {
		this.places?.stop();
		this.places = null;
		this.grid.empty();
		this.grid.removeClass('is-list');
	}

	private ownFields(): OwnField[] {
		return this.plugin.shows('ownFields') ? this.plugin.settings.ownFields : [];
	}

	private fieldIn(key: string): OwnField | undefined {
		return isFieldKey(key) ? fieldOf(key, this.ownFields()) : undefined;
	}

	private canSort(sort: Sort): boolean {
		if (isFieldKey(sort)) return this.fieldIn(sort) !== undefined;
		return sort === 'added' ? this.plugin.shows('sortAdded') : sort !== 'rating' || this.plugin.shows('ratings');
	}

	private grouping(): Grouping {
		const { libraryGroup } = this.plugin.settings;
		if (isFieldKey(libraryGroup)) { const field = this.fieldIn(libraryGroup); return field && canGroup(field) ? libraryGroup : ''; }
		return libraryGroup === 'rating' && !this.plugin.shows('ratings') ? '' : libraryGroup;
	}

	private groupName(by: Exclude<Grouping, ''>, value: string | number | null): string {
		const field = this.fieldIn(by);
		if (field) {
			const name = fieldLabel(field);
			if (value === null) return t('groupNone.field', { name });
			return field.kind === 'choice' || field.kind === 'text' ? String(value) : `${name} · ${field.kind === 'yes' ? t(value === 'yes' ? 'yes' : 'no') : typeof value === 'number' && field.kind === 'number' ? formatNumber(value) : value}`;
		}
		if (isFieldKey(by)) return '';
		if (value === null) return t(`groupNone.${by === 'decade' ? 'release' : by}`);
		if (by === 'decade') return t('decadeOf', { year: value });
		if (by === 'rating') return formatRating(Number(value) / inScale(1));
		return by === 'status' ? statusLabel(String(value)) : by === 'saga' ? sagaName(String(value)) : String(value);
	}
}
