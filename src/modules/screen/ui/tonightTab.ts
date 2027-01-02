import { readKept } from '../domain/keptDetails';
import { pictureUrl, posterUrl } from '../domain/poster';
import { addDogDie, addJustWatch } from './credits';
import { Menu, Platform, setIcon } from 'obsidian';
import { findAlike } from '../services/alike';
import { ALIKE_WISHES, isEmptySearch, NO_ALIKE, withoutWish } from '../domain/alike';
import { isForAge } from '../domain/ageRating';
import { itemOf } from '../domain/jellyfin';
import type { Media } from '../domain/media';
import { allMoods, matchesMoods, type Mood } from '../domain/moods';
import { dailyPicks, libraryIdeas } from '../services/evening';
import { ageLabel, formatDate, formatDuration, formatRating, type Key, moodName, ratingNumber, t } from '../i18n';
import type { ScreenModule } from '../module';
import { hasTaste, type Idea } from '../services/suggestions';
import { AlikeBar } from './alikeBar';
import { iconButton, quickAddButton, renderPoster, renderWarned, renderWarningsCount, section } from './components';
import { renderKeyForm } from './keyForm';
import { MomentLists } from './momentLists';
import { findTogether, type SharedIdea, type TogetherIdeas } from '../services/together';
import { MoodsModal } from './moodModals';
import { RefreshModal } from './refreshModal';
import { RefusedModal } from './refusedModal';
import { openWheel } from './games/games';
import { TimeModal } from './timeModal';

export type Source = 'watchlist' | 'rewatch' | 'discover' | 'alike' | 'moment';
const SOURCES = { watchlist: 'fromWatchlist', rewatch: 'toRewatch', discover: 'discover', alike: 'alike', moment: 'moment' } as const satisfies Record<Source, Key>;
// Lists that only TMDB can give. The others are made from the library.
const FROM_TMDB: readonly Source[] = ['discover', 'alike', 'moment'];
const SHOWN = 12;
const AGES = [0, 6, 8, 10, 12, 14, 16];

const isWantedByAll = (idea: Idea) => 'isWantedByAll' in idea && idea.isWantedByAll === true;

export class TonightTab {
	private source: Source;
	private maxRuntime = 0;
	// null: no limit
	private maxAge: number | null = null;
	private request = 0;
	// Left out for their warnings, and asked for this time
	private showsWarned = false;
	private shown: Media[] = [];
	private pickButton: HTMLButtonElement | null = null;
	private readonly toolbar: HTMLElement;
	private readonly alikeBar: AlikeBar;
	// Titles added meanwhile draw the screen again: that is no reason to ask TMDB again
	private alikeFound: { key: string; ideas: Idea[] } | null = null;
	private readonly platforms: HTMLElement;
	// Who is there tonight
	private readonly people: HTMLElement;
	// On a phone the filters are behind a button. The ones in use stay in sight.
	private readonly panel: HTMLElement;
	private readonly chips: HTMLElement;
	// What one feels like tonight
	private readonly moodLine: HTMLElement;
	private readonly moods = new Set<string>();
	private filterButton: HTMLButtonElement | null = null;
	private isPanelOpen = false;
	private readonly list: HTMLElement;
	// The list whose key is asked for, on the screen
	private keyAskedFor: Source | null = null;
	private readonly moment: MomentLists;

	constructor(private readonly plugin: ScreenModule, parent: HTMLElement) {
		this.source = this.usualSource();
		this.toolbar = parent.createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-tonight-bar' });
		const alike = createDiv({ cls: 'seen-and-noted-alike' });
		this.platforms = createDiv({ cls: 'seen-and-noted-chips' });
		this.people = parent.createDiv({ cls: 'seen-and-noted-chips' });
		// The titles stay in sight: the choices come when they are asked for
		this.panel = parent.createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-filters' });
		this.chips = createDiv({ cls: 'seen-and-noted-chips seen-and-noted-filter-chips' });
		this.moodLine = createDiv({ cls: 'seen-and-noted-chips seen-and-noted-moods' });
		parent.append(this.moodLine, this.people, this.panel, this.platforms, this.chips, alike);
		this.alikeBar = new AlikeBar(plugin, alike, () => void this.renderIdeas());
		this.list = parent.createDiv();
		this.moment = new MomentLists(plugin, this.list);
		this.refresh();
	}

	destroy(): void {
		this.request++;
		this.moment.stop();
	}

	refresh(): void {
		if ((this.source === 'moment' || this.source === 'alike') && !this.plugin.shows(this.source)) this.source = this.usualSource();
		if (this.source === 'rewatch' && this.rewatch().length === 0) this.source = this.usualSource();
		this.renderToolbar();
		this.renderMoods();
		void this.renderPeople();
		void this.renderIdeas();
	}

	open(source: Source): void {
		this.source = source;
		this.refresh();
	}

	private usualSource(): Source {
		// Without a key, it is the one that works
		if (this.watchlist().length > 0 || !this.plugin.settings.apiKey) return 'watchlist';
		// New ideas come from the ratings: without any, there is nothing to show there
		return this.plugin.shows('moment') && !hasTaste(this.plugin) ? 'moment' : 'discover';
	}

	private missesKey(source: Source): boolean {
		return !this.plugin.settings.apiKey && FROM_TMDB.includes(source);
	}

	private show(source: Source): void {
		if (source === this.source) return;
		this.source = source;
		this.refresh();
		this.toolbar.querySelector<HTMLElement>('.seen-and-noted-segments .is-active')?.focus();
	}

	private watchlist(): Media[] {
		return this.plugin.library.all().filter(({ status }) => status === 'Watchlist');
	}

	private rewatch(): Media[] {
		return this.plugin.library.all().filter(({ isRewatch }) => isRewatch);
	}

	private renderToolbar(): void {
		const { settings, library } = this.plugin;
		this.toolbar.empty();
		const tabs = this.toolbar.createDiv({ cls: 'seen-and-noted-segments' });
		for (const source of Object.keys(SOURCES) as Source[]) {
			if ((source === 'moment' || source === 'alike') && !this.plugin.shows(source)) continue;
			if (source === 'rewatch' && this.rewatch().length === 0) continue;
			const button = tabs.createEl('button', { text: t(SOURCES[source]), attr: { type: 'button', 'aria-pressed': String(this.source === source) } });
			button.toggleClass('is-active', this.source === source);
			if (this.missesKey(source)) {
				setIcon(button.createSpan(), 'key-round');
				button.setAttribute('aria-label', t('withKey', { name: t(SOURCES[source]) }));
			}
			// A second click goes back to the first screen
			button.addEventListener('click', () => this.show(this.source === source ? this.usualSource() : source));
		}
		tabs.toggleClass('is-four', tabs.childElementCount === 4);
		this.platforms.empty();
		this.panel.empty();
		this.filterButton = null;
		this.renderFilters();
		this.pickButton = null;
		const isMissing = this.missesKey(this.source);
		if (this.source === 'alike' && !isMissing) this.alikeBar.render();
		else this.alikeBar.hide();
		// Nothing to sort out before there are titles
		if (isMissing) return;
		// Lists of TMDB: the length and the platforms are not in them
		if (this.source === 'moment') {
			if (library.all().length === 0) return;
			const seen = this.toolbar.createEl('button', { text: t('hideSeenMoment'), attr: { type: 'button', 'aria-pressed': String(settings.hideSeenMoment) } });
			seen.toggleClass('mod-cta', settings.hideSeenMoment);
			seen.addEventListener('click', () => {
				settings.hideSeenMoment = !settings.hideSeenMoment;
				seen.toggleClass('mod-cta', settings.hideSeenMoment);
				seen.setAttribute('aria-pressed', String(settings.hideSeenMoment));
				void this.plugin.keepSettings();
				void this.renderIdeas();
			});
			return;
		}
		// "Something like…" has its own, among the other wishes
		const filters = this.panel;
		if (this.source !== 'alike') {
			const select = filters.createEl('select', { cls: 'dropdown', attr: { 'aria-label': t('sort.runtime') } });
			[0, 90, 120, 150].forEach(minutes => select.createEl('option', { value: String(minutes), text: minutes === 0 ? t('anyLength') : t('lessThan', { time: formatDuration(minutes) }) }));
			select.value = String(this.maxRuntime);
			select.addEventListener('change', () => { this.maxRuntime = Number(select.value); this.renderFilters(); void this.renderIdeas(); });
		}

		if (this.plugin.shows('ageRating')) {
			const ages = filters.createEl('select', { cls: 'dropdown', attr: { 'aria-label': t('feature.ageRating') } });
			ages.createEl('option', { value: '', text: t('anyAge') });
			AGES.forEach(age => ages.createEl('option', { value: String(age), text: ageLabel(age) }));
			ages.value = this.maxAge === null ? '' : String(this.maxAge);
			ages.addEventListener('change', () => { this.maxAge = ages.value === '' ? null : Number(ages.value); this.renderFilters(); void this.renderIdeas(); });
		} else this.maxAge = null;

		// Two ways to let chance decide, together and apart from the filters
		const actions = this.toolbar.createDiv({ cls: 'seen-and-noted-tonight-actions' });
		this.filterButton = actions.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		this.filterButton.addEventListener('click', () => {
			this.isPanelOpen = !this.isPanelOpen;
			this.renderFilters();
		});
		const pick = actions.createEl('button', { cls: 'mod-cta seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(pick.createSpan(), 'dices');
		pick.appendText(t('pickForMe'));
		pick.addEventListener('click', () => this.pick());
		this.pickButton = pick;
		if (this.source === 'discover') {
			actions.createEl('button', { text: t('otherIdeas'), attr: { type: 'button' } }).addEventListener('click', () => { this.plugin.suggestions.renew(); void this.renderIdeas(); });
			const { length: count } = settings.refused;
			if (count > 0 && this.plugin.shows('refuse')) actions.createEl('button', { cls: 'seen-and-noted-link', text: t('refusedCount', { count }), attr: { type: 'button' } }).addEventListener('click', () => new RefusedModal(this.plugin).open());
		}

		if (this.plugin.shows('timeTonight') || this.plugin.shows('wheel') || this.plugin.shows('together')) {
			// On a phone there is no room for its name
			const others = createEl('button', { cls: 'seen-and-noted-pick seen-and-noted-other-ways', attr: { type: 'button', 'aria-haspopup': 'menu' } });
			if (Platform.isPhone) others.setAttribute('aria-label', t('otherWays'));
			else others.appendText(t('otherWays'));
			setIcon(others.createSpan(), Platform.isPhone ? 'more-horizontal' : 'chevron-down');
			pick.after(others);
			others.addEventListener('click', () => this.openOtherWays(others));
		}
		this.setShown([]);

		const counts = new Map<string, number>();
		library.all().forEach(({ providers }) => providers.forEach(name => counts.set(name, (counts.get(name) ?? 0) + 1)));
		const mine = this.plugin.myPlatforms();
		mine.forEach(name => counts.set(name, counts.get(name) ?? 0));
		const hasHome = this.plugin.accounts.usesJellyfin();
		// The platforms of a title come from TMDB
		const canChoose = this.plugin.settings.apiKey !== '';
		if (canChoose || hasHome || counts.size > 0) this.platforms.createSpan({ cls: 'seen-and-noted-muted', text: t('myPlatforms') });
		for (const name of Array.from(counts.keys()).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0)).slice(0, 12)) {
			const isOn = mine.includes(name);
			const chip = this.platforms.createEl('button', { text: name, attr: { type: 'button', 'aria-pressed': String(isOn) } });
			chip.toggleClass('is-active', isOn);
			chip.addEventListener('click', () => this.togglePlatform(name));
		}
		// The ones no title of the library is on yet
		if (canChoose) this.platforms.createEl('button', { cls: 'seen-and-noted-link', text: t(counts.size > 0 ? 'otherPlatforms' : 'choosePlatforms'), attr: { type: 'button' } })
			.addEventListener('click', () => this.plugin.navigator.choosePlatforms(() => this.refresh()));
		this.renderFilters();
		if (!hasHome) return;
		const isOn = settings.jellyfinTonight;
		const chip = this.platforms.createEl('button', { text: 'Jellyfin', attr: { type: 'button', 'aria-pressed': String(isOn) } });
		chip.toggleClass('is-active', isOn);
		chip.addEventListener('click', () => this.toggleHome());
	}

	private async renderPeople(): Promise<void> {
		const { plugin, people } = this;
		const isShown = plugin.shows('together') && this.source !== 'moment' && !this.missesKey(this.source);
		const friends = isShown ? await plugin.friends.all() : [];
		const focused = people.contains(people.doc.activeElement) ? (people.doc.activeElement as HTMLElement).dataset['path'] : undefined;
		people.empty();
		people.toggleClass('is-hidden', friends.length === 0);
		if (friends.length === 0) return;
		people.createSpan({ cls: 'seen-and-noted-muted', text: t('watchWith') });
		for (const { path, name } of friends) {
			const isOn = plugin.company.isWith(path);
			const chip = people.createEl('button', { cls: isOn ? 'is-active' : '', text: name, attr: { type: 'button', 'aria-pressed': String(isOn), 'data-path': path } });
			chip.addEventListener('click', () => {
				plugin.company.watchWith(path, !isOn);
				this.refresh();
			});
			if (path === focused) chip.focus({ preventScroll: true });
		}
		const more = people.createEl('button', { cls: 'seen-and-noted-link', text: t('watchWithOthers'), attr: { type: 'button' } });
		more.addEventListener('click', () => plugin.navigator.openFriends(() => this.refresh()));
	}

	// “Something like…” has its own wishes and the lists of the moment do not say enough
	private chosenMoods(): Mood[] {
		if (!this.plugin.shows('moods') || this.source === 'alike' || this.source === 'moment') return [];
		return allMoods(this.plugin.settings.moods).filter(({ id, isShown }) => isShown && this.moods.has(id));
	}

	private renderMoods(): void {
		const { plugin, moodLine: line } = this;
		const isUsed = plugin.shows('moods') && this.source !== 'alike' && this.source !== 'moment' && !this.missesKey(this.source) && plugin.library.all().length > 0;
		const shown = isUsed ? allMoods(plugin.settings.moods).filter(({ isShown }) => isShown) : [];
		const focused = line.contains(line.doc.activeElement) ? (line.doc.activeElement as HTMLElement).dataset['mood'] : undefined;
		const scrolled = line.scrollLeft;
		line.empty();
		line.toggleClass('is-hidden', !isUsed);
		if (!isUsed) return;
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('moodLabel') });
		for (const mood of shown) {
			const isOn = this.moods.has(mood.id);
			const chip = line.createEl('button', { cls: isOn ? 'is-active' : '', text: moodName(mood), attr: { type: 'button', 'aria-pressed': String(isOn), 'data-mood': mood.id } });
			chip.addEventListener('click', () => {
				if (!this.moods.delete(mood.id)) this.moods.add(mood.id);
				this.renderMoods();
				void this.renderIdeas();
			});
			if (mood.id === focused) chip.focus({ preventScroll: true });
		}
		line.createEl('button', { cls: 'seen-and-noted-link', text: t('moodsOthers'), attr: { type: 'button' } }).addEventListener('click', () => new MoodsModal(plugin, () => this.refresh()).open());
		line.scrollLeft = scrolled;
	}

	private togglePlatform(name: string): void {
		this.plugin.togglePlatform(name);
		this.refresh();
	}

	private toggleHome(): void {
		const { settings } = this.plugin;
		settings.jellyfinTonight = !settings.jellyfinTonight;
		void this.plugin.keepSettings();
		this.refresh();
	}

	private renderFilters(): void {
		const { panel, chips, filterButton, isPanelOpen: isOpen } = this;
		chips.empty();
		const hasFilters = filterButton !== null && (panel.hasChildNodes() || this.platforms.hasChildNodes());
		filterButton?.toggle(hasFilters);
		panel.toggleClass('is-hidden', !hasFilters || !isOpen);
		this.platforms.toggleClass('is-hidden', !hasFilters || !isOpen);
		const active: { name: string; remove: () => void }[] = [];
		if (this.source !== 'alike' && this.maxRuntime > 0) active.push({ name: t('lessThan', { time: formatDuration(this.maxRuntime) }), remove: () => { this.maxRuntime = 0; this.refresh(); } });
		if (this.maxAge !== null) active.push({ name: ageLabel(this.maxAge), remove: () => { this.maxAge = null; this.refresh(); } });
		this.plugin.myPlatforms().forEach(name => active.push({ name, remove: () => this.togglePlatform(name) }));
		if (this.plugin.accounts.usesJellyfin() && this.plugin.settings.jellyfinTonight) active.push({ name: 'Jellyfin', remove: () => this.toggleHome() });
		chips.toggleClass('is-hidden', !hasFilters || isOpen || active.length === 0);
		if (!filterButton) return;
		filterButton.empty();
		setIcon(filterButton.createSpan(), 'sliders-horizontal');
		filterButton.appendText(active.length > 0 ? t('filtersCount', { count: active.length }) : t('filters'));
		filterButton.toggleClass('has-filters', active.length > 0);
		filterButton.setAttribute('aria-expanded', String(isOpen));
		if (isOpen) return;
		for (const { name, remove } of active) {
			const chip = chips.createEl('button', { cls: 'seen-and-noted-pick', text: name, attr: { type: 'button', 'aria-label': t('removeFilter', { name }) } });
			setIcon(chip.createSpan(), 'x');
			chip.addEventListener('click', () => {
				remove();
				this.filterButton?.focus();
			});
		}
	}

	// What is used now and then: the first title stays in sight
	private openOtherWays(button: HTMLElement): void {
		const { plugin } = this;
		const menu = new Menu();
		if (plugin.shows('timeTonight')) menu.addItem(item => { item.setTitle(t('timeOpen')).setIcon('hourglass').onClick(() => void this.openTime()); });
		// It turns with what is on the screen and needs two titles
		if (plugin.shows('wheel')) menu.addItem(item => { item.setTitle(t('wheelWithThese')).setIcon('loader-pinwheel').setDisabled(this.shown.length < 2).onClick(() => openWheel(plugin, this.shown)); });
		if (plugin.shows('together')) menu.addItem(item => { item.setTitle(t('together')).setIcon('users').onClick(() => plugin.navigator.openFriends(() => this.refresh())); });
		const { left, bottom } = button.getBoundingClientRect();
		menu.showAtPosition({ x: left, y: bottom }, button.doc);
	}

	// The movies to watch that suit the platforms, the age and the warnings, whatever list is on screen
	private async openTime(): Promise<void> {
		const { plugin, maxAge } = this;
		await plugin.run(async () => {
			const mine = plugin.myPlatforms();
			const home = plugin.accounts.usesJellyfin() && plugin.settings.jellyfinTonight ? await plugin.jellyfin.titles().catch(() => null) : null;
			if (plugin.warningVotes.usesDogDie()) await plugin.dogDie.load();
			const films = await libraryIdeas(plugin, this.watchlist().filter(({ type }) => type === 'Movie'));
			new TimeModal(plugin, films.filter(idea => (maxAge === null || isForAge(idea.media?.age, maxAge))
				&& (mine.length === 0 || idea.providers.some(name => mine.includes(name)) || (home !== null && idea.media && itemOf(home, idea.media) !== undefined))
				&& (plugin.settings.warningsTonight !== 'hide' || this.warningsOf(idea).count === 0))).open();
		});
	}

	private setShown(titles: Media[]): void {
		this.shown = titles;
		if (this.pickButton) this.pickButton.disabled = titles.length === 0;
	}

	// What the list would bring, and the key right there. Nothing is broken: the rest works without it.
	private renderKeyNeeded(source: Source): void {
		this.moment.stop();
		// A key being typed stays
		if (this.keyAskedFor === source || source === 'watchlist' || source === 'rewatch') return;
		this.keyAskedFor = source;
		this.list.empty();
		const box = this.list.createDiv({ cls: 'seen-and-noted-key-needed' });
		box.createEl('p', { text: t(`keyFor.${source}`) });
		box.createEl('p', { cls: 'seen-and-noted-muted', text: t('keyForHelp') });
		renderKeyForm(box, this.plugin, true);
	}

	private async renderIdeas(): Promise<void> {
		const request = ++this.request;
		this.setShown([]);
		if (this.missesKey(this.source)) return this.renderKeyNeeded(this.source);
		this.keyAskedFor = null;
		if (this.source === 'moment') return this.moment.refresh();
		this.moment.stop();
		const mine = this.plugin.myPlatforms();
		let ideas: Idea[];
		let shared: TogetherIdeas | null = null;
		let home: Map<string, string> | null = null;
		let homeProblem = '';
		const search = this.alikeBar.search;
		if (this.source === 'alike' && isEmptySearch(search)) {
			this.list.empty();
			this.list.createDiv({ cls: 'seen-and-noted-empty', text: t('alikeStart') });
			return;
		}
		if (this.plugin.accounts.usesJellyfin() && this.plugin.settings.jellyfinTonight) {
			if (this.list.childElementCount === 0) this.list.setText(t('loading'));
			try {
				home = await this.plugin.jellyfin.titles();
			} catch (error) {
				homeProblem = this.plugin.describeError(error);
			}
			if (request !== this.request) return;
		}
		const isHome = ({ page, media }: Idea) => home !== null && (media ? itemOf(home, media) : page.kind === 'title' ? itemOf(home, { type: page.type, tmdbId: page.id }) : undefined) !== undefined;
		const maxRuntime = this.source === 'alike' ? 0 : this.maxRuntime;
		const moods = this.chosenMoods();
		const keyOf = moods.length > 0 ? await this.plugin.suggestions.genreKey() : undefined;
		if (request !== this.request) return;
		const accepts = (idea: Idea) =>
			(moods.length === 0 || matchesMoods(moods, idea.media ?? { genres: [], runtime: idea.runtime, moods: null }, keyOf)) &&
			(maxRuntime === 0 || (idea.runtime !== null && idea.runtime < maxRuntime)) &&
			(this.maxAge === null || isForAge(idea.media?.age, this.maxAge)) &&
			((mine.length === 0 && home === null && !homeProblem) || idea.providers.some(name => mine.includes(name)) || isHome(idea));
		try {
			if (this.source === 'watchlist') {
				ideas = await libraryIdeas(this.plugin, this.watchlist());
			} else if (this.source === 'rewatch') {
				ideas = await libraryIdeas(this.plugin, this.rewatch());
			} else if (this.source === 'alike') {
				const key = JSON.stringify([search, mine, this.maxAge, home !== null, homeProblem]);
				if (this.alikeFound?.key !== key) {
					this.setShown([]);
					this.list.setText(t('alikeSearching'));
					const found = await findAlike(this.plugin, search, accepts, () => request !== this.request);
					if (request !== this.request) return;
					this.alikeFound = { key, ideas: found };
				}
				ideas = this.alikeFound.ideas;
			} else {
				if (!this.plugin.suggestions.isReady()) this.list.setText(t('loading'));
				ideas = await this.plugin.suggestions.get();
			}
			const friends = this.plugin.shows('together') ? (await this.plugin.friends.all()).filter(({ path }) => this.plugin.company.isWith(path)) : [];
			if (request !== this.request) return;
			this.plugin.company.setCompany(friends.map(({ name }) => name));
			if (friends.length > 0) {
				if (this.list.childElementCount === 0) this.list.setText(t('loading'));
				shared = await findTogether(this.plugin, friends, ideas, this.source, () => request !== this.request);
				ideas = shared.ideas;
			}
		} catch (error) {
			if (request === this.request) this.list.setText(this.plugin.describeError(error));
			return;
		}
		if (request !== this.request) return;

		// A title added from the sheet is no longer a new idea. Something close can already be in the watchlist.
		const isNew = ({ page }: Idea) => {
			if (page.kind !== 'title') return true;
			const media = this.plugin.library.find(page.type, page.id);
			return (!media || (this.source === 'alike' && media.status === 'Watchlist')) && !this.plugin.suggestions.isRefused(page.type, page.id);
		};
		const found = (this.source === 'watchlist' ? ideas : ideas.filter(isNew)).filter(accepts).map(idea => isHome(idea) ? { ...idea, providers: ['Jellyfin', ...idea.providers] } : idea);
		const { warningsTonight } = this.plugin.settings;
		if (this.plugin.warningVotes.usesDogDie()) await this.plugin.dogDie.load();
		if (request !== this.request) return;
		const warnings = new Map(warningsTonight === 'nothing' ? [] : found.map(idea => [idea, this.warningsOf(idea)]));
		const isWarned = (idea: Idea) => (warnings.get(idea)?.count ?? 0) > 0;
		const warned = warningsTonight === 'hide' ? found.filter(isWarned).length : 0;
		const all = warned > 0 && !this.showsWarned ? found.filter(idea => !isWarned(idea)) : found;
		const picks = !shared && this.source === 'watchlist' && this.plugin.shows('dailyPicks') ? dailyPicks(this.plugin, all, this.maxRuntime === 0 && this.maxAge === null && moods.length === 0) : [];
		const wanted = shared ? all.filter(isWantedByAll).slice(0, SHOWN) : [];
		const matching = [...picks, ...wanted, ...all.filter(idea => !isWantedByAll(idea) && !picks.some(({ media }) => media === idea.media)).slice(0, SHOWN - picks.length)];

		this.list.empty();
		if (homeProblem) this.list.createEl('p', { cls: 'seen-and-noted-muted', text: homeProblem });
		if (shared?.problem) this.list.createEl('p', { cls: 'seen-and-noted-muted', text: `${t('togetherOffline')} ${this.plugin.describeError(shared.problem)}` });
		if (shared && shared.seenCount > 0) this.list.createEl('p', { cls: 'seen-and-noted-muted', text: t('togetherSeen', { count: shared.seenCount }) });
		if (warned > 0) {
			renderWarned(this.list, warned, this.showsWarned, () => {
				this.showsWarned = !this.showsWarned;
				void this.renderIdeas().then(() => this.list.querySelector<HTMLElement>('.seen-and-noted-warned button')?.focus());
			});
		}
		// Theirs, for the titles shown and for the ones left out
		if (warned > 0 && Array.from(warnings.values()).some(({ isFromSite }) => isFromSite)) addDogDie(this.list);
		if (matching.length === 0) {
			// They are all left out, and it is said above
			if (warned > 0) return;
			// Notes made before this property do not have it
			const lacksAges = this.maxAge !== null && ideas.length > 0 && ideas.every(({ media }) => (media?.age ?? null) === null);
			if (homeProblem && mine.length === 0) return;
			const text = lacksAges ? t('noAges') : this.source === 'alike' ? t('alikeNothing') : ideas.length > 0 ? t('nothingTonight') : t(this.source === 'watchlist' ? 'emptyWatchlist' : this.plugin.shows('ratings') ? 'needRatings' : 'needSeen');
			const empty = this.list.createDiv({ cls: 'seen-and-noted-empty' });
			empty.createEl('p', { text });
			if (this.source === 'alike') {
				const chips = empty.createDiv({ cls: 'seen-and-noted-chips' });
				ALIKE_WISHES.filter(wish => search[wish] !== NO_ALIKE[wish]).forEach(wish => chips.createEl('button', { text: t('alikeDrop', { wish: this.alikeBar.wishLabel(search, wish) }), attr: { type: 'button' } })
					.addEventListener('click', () => this.alikeBar.set(withoutWish(search, wish))));
			}
			if (moods.length > 0 && ideas.length > 0) empty.createEl('button', { text: t('moodsNone'), attr: { type: 'button' } }).addEventListener('click', () => {
				this.moods.clear();
				this.renderMoods();
				void this.renderIdeas();
			});
			if (lacksAges && this.plugin.settings.apiKey) empty.createEl('button', { text: t('refresh'), attr: { type: 'button' } }).addEventListener('click', () => new RefreshModal(this.plugin).open());
			if (this.source === 'watchlist' && ideas.length === 0) {
				const chips = empty.createDiv({ cls: 'seen-and-noted-chips' });
				chips.createEl('button', { text: t('add'), attr: { type: 'button' } }).addEventListener('click', () => this.plugin.navigator.openAdd());
				// Without a key, they would only ask for one
				if (!this.missesKey('discover')) chips.createEl('button', { text: t('seeNewIdeas'), attr: { type: 'button' } }).addEventListener('click', () => this.show('discover'));
			}
			if (this.source === 'discover' && ideas.length === 0 && this.plugin.shows('moment')) {
				empty.createEl('button', { text: t('seeMoment'), attr: { type: 'button' } }).addEventListener('click', () => this.show('moment'));
			}
			return;
		}
		this.setShown(matching.flatMap(({ media }) => media ?? []));
		if (picks.length > 0) {
			const tonight = section(this.list, t('picksTonight'), t('picksHelp')).createDiv({ cls: 'seen-and-noted-ideas is-tonight' });
			for (const idea of picks) void this.addBackdrop(this.renderIdea(tonight, idea), idea);
		}
		if (wanted.length > 0) {
			const grid = section(this.list, t('togetherWanted')).createDiv({ cls: 'seen-and-noted-ideas' });
			wanted.forEach(idea => this.renderIdea(grid, idea));
		}
		const rest = matching.slice(picks.length + wanted.length);
		if (rest.length > 0) {
			const grid = (picks.length > 0 ? section(this.list, t('picksRest')) : shared ? section(this.list, t('togetherLiked')) : this.list).createDiv({ cls: 'seen-and-noted-ideas' });
			rest.forEach(idea => this.renderIdea(grid, idea));
		}
		if (matching.some(({ providers }) => providers.length > 0)) addJustWatch(this.list.createEl('p'));
		if (warned === 0 && matching.some(idea => warningsTonight !== 'nothing' && this.warningsOf(idea).isFromSite)) addDogDie(this.list);
	}

	private warningsOf({ page, media }: Idea): { count: number; isFromSite: boolean } {
		const known = media ?? (page.kind === 'title' ? this.plugin.library.find(page.type, page.id) : undefined);
		const title = known ?? (page.kind === 'title' ? { type: page.type, tmdbId: page.id } : null);
		return title ? this.plugin.warningVotes.warningsOf(known, title) : { count: 0, isFromSite: false };
	}

	// The scene behind the three of the evening. Offline, the poster is enough.
	private async addBackdrop(card: HTMLElement, { media }: Idea): Promise<void> {
		if (!media || !this.plugin.shows('backdrop')) return;
		let banner = this.plugin.posters.banner(media, 'w780');
		const kept = banner ? '' : readKept(this.plugin.library.notes.frontmatter(media)).banner;
		if (kept) banner = posterUrl(kept, 'w780');
		if (!banner && media.tmdbId !== null) {
			const details = await this.plugin.tmdb.details(media.type, media.tmdbId, false, true).catch(() => null);
			if (details?.backdrop_path) banner = pictureUrl(details.backdrop_path, 'w780');
			if (!card.isConnected) return;
		}
		if (!banner) return;
		const image = createEl('img', { attr: { alt: '', decoding: 'async' } });
		image.addEventListener('load', () => {
			const holder = createDiv({ cls: 'seen-and-noted-idea-backdrop' });
			if (media.bannerPosition !== null) image.style.objectPosition = `center ${media.bannerPosition}%`;
			holder.append(image);
			card.prepend(holder);
			card.addClass('has-backdrop');
		}, { once: true });
		image.src = banner;
	}

	private renderIdea(parent: HTMLElement, idea: Idea): HTMLElement {
		const { page } = idea;
		const holder = parent.createDiv({ cls: 'seen-and-noted-idea-holder' });
		const card = holder.createEl('button', { cls: 'seen-and-noted-idea', attr: { type: 'button' } });
		renderPoster(card, idea.poster, idea.title);
		const text = card.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: idea.title });
		text.createDiv({ cls: 'seen-and-noted-facts', text: [idea.year, idea.runtime ? formatDuration(idea.runtime) : ''].filter(Boolean).join(' · ') });
		if (this.plugin.shows('ratings')) text.createDiv({ cls: 'seen-and-noted-score', text: `≈ ${formatRating(idea.score)}`, attr: { 'aria-label': t('predicted', { rating: ratingNumber(idea.score) }) } });
		if ('friends' in idea) {
			const { mine, friends } = idea as SharedIdea;
			if (this.plugin.shows('ratings')) text.createDiv({ cls: 'seen-and-noted-facts', text: [`${t('togetherYou')} ${formatRating(mine)}`, ...friends.flatMap(({ name, score }) => score === null ? [] : `${name} ${formatRating(score)}`)].join(' · ') });
			const fans = friends.filter(({ wants }) => wants).map(({ name }) => name);
			if (fans.length > 0 && !isWantedByAll(idea)) text.createDiv({ cls: 'seen-and-noted-reason', text: t('togetherWants', { count: fans.length, names: fans.join(', ') }) });
		}
		if (idea.reasons.length > 0) text.createDiv({ cls: 'seen-and-noted-reason', text: idea.reasons.map(({ kind, name }) => t(kind === 'similar' && !this.plugin.shows('ratings') ? 'reason.seen' : `reason.${kind}`, { name })).join(', ') });
		if (idea.media?.planned) text.createDiv({ cls: 'seen-and-noted-reason', text: t('plannedFor', { date: formatDate(idea.media.planned) }) });
		if (idea.providers.length > 0) text.createDiv({ cls: 'seen-and-noted-facts', text: idea.providers.slice(0, 3).join(', ') });
		const { count } = this.plugin.settings.warningsTonight === 'nothing' ? { count: 0 } : this.warningsOf(idea);
		if (count > 0) renderWarningsCount(text, count);
		card.addEventListener('click', () => this.plugin.navigator.openSheet(page));
		if (page.kind !== 'title') return card;
		if (this.plugin.library.find(page.type, page.id)) {
			text.createDiv({ cls: 'seen-and-noted-facts', text: t('alikeWaiting') });
			return card;
		}
		if (this.plugin.shows('quickAdd')) {
			holder.addClass('can-add');
			quickAddButton(holder, this.plugin, { type: page.type, id: page.id, title: idea.title });
		}
		if (!this.plugin.shows('refuse')) return card;
		holder.addClass('can-refuse');
		iconButton(holder, 'x', t('refuseTitle', { title: idea.title }), () => void this.plugin.run(() => this.plugin.titles.refuse({ type: page.type, id: page.id, title: idea.title })));
		return card;
	}

	private pick(): void {
		const cards = Array.from(this.list.querySelectorAll<HTMLElement>('.seen-and-noted-idea'));
		const card = cards[Math.floor(Math.random() * cards.length)];
		cards.forEach(other => other.toggleClass('is-picked', other === card));
		card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
		card?.focus({ preventScroll: true });
	}
}
