import { ModuleModal } from '../../../core/modal';
import { Platform, setIcon, type EventRef } from 'obsidian';
import type { Look } from '../domain/pictures';
import { computeRecap, countEstimated, countUndated, countUndatedEpisodes, periodOf, pickId, RECAP_KINDS, RECAP_PARTS, recapMonths, recapTypes, type Recap, type RecapKind } from '../domain/recap';
import { viewingYears } from '../domain/stats';
import { AUTOMATIC, MAX_TITLE, OWN, type YearTitleChoice } from '../domain/yearTitle';
import { monthName, t } from '../i18n';
import type { ScreenModule } from '../module';
import { CUSTOMIZE_ICON, iconButton } from './components';
import { EpisodeDaysModal, undatedShows } from './episodeDaysModal';
import { GuessDatesModal } from './bulkModals';
import { reachedGoal } from './goal';
import { canShare, copyPicture, describePicture, renderLooks, savePictures, sharePictures } from './picture';
import { drawRecap, hasMap, hasSentences, postersOf, recapInWords, titleOf, yearTitleText } from './recapImage';
import { RecapPicksModal } from './recapPicksModal';

const NAMES = { '': 'recapEverything', Movie: 'movies', Series: 'shows' } as const;
const FILES = { '': 'recapFileAll', Movie: 'recapFile', Series: 'recapFileShows' } as const;
const MONTH_PARTS: Partial<Record<typeof RECAP_PARTS[number], 'recapMonthDays' | 'recapMonthBefore'>> = { months: 'recapMonthDays', comparison: 'recapMonthBefore' };

export class RecapModal extends ModuleModal {
	private event: EventRef | null = null;
	private drawing = 0;
	private hasAskedCountries = false;
	private isPanelOpen = false;
	// The page of a story, from 0
	private page = 0;
	// Under which name the choices of this picture are kept
	private key = '';
	private readonly posters = new Map<string, ImageBitmap | null>();

	constructor(private readonly plugin: ScreenModule, private year: number | null = null, private month: number | null = null) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.event = this.plugin.library.on('changed', () => this.render());
		this.render();
	}

	onClose(): void {
		this.drawing++;
		this.freePosters();
		if (this.event) this.plugin.library.offref(this.event);
		this.contentEl.empty();
	}

	private freePosters(): void {
		this.posters.forEach(poster => poster?.close());
		this.posters.clear();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const drawing = ++this.drawing;
		const items = plugin.library.all();
		const years = viewingYears(items);
		const year = this.year !== null && years.includes(this.year) ? this.year : years[0];
		const months = year === undefined ? [] : recapMonths(items, year);
		// A month without anything: the last one that has something
		const month = this.month === null || months.includes(this.month) ? this.month : months[0] ?? null;
		const period = year === undefined ? null : periodOf(year, month);
		this.setTitle(t(month === null ? 'recap' : 'recapOfMonth'));
		contentEl.empty();
		this.freePosters();

		// The choice stays for the years that have both
		const isMixed = period !== null && recapTypes(items, period).length > 1;
		const kind: RecapKind = isMixed ? plugin.settings.recapKind : '';
		const wanted = kind ? items.filter(({ type }) => type === kind) : items;
		const undated = countUndated(wanted);
		const estimated = countEstimated(wanted, period);
		if (undated + estimated > 0) {
			const warning = contentEl.createDiv({ cls: 'seen-and-noted-recap-undated' });
			const text = warning.createDiv();
			if (estimated > 0) text.createDiv({ text: t('estimated', { count: estimated }) });
			if (undated > 0) text.createDiv({ text: t('recapUndated', { count: undated }) });
			warning.createEl('button', { text: t(estimated > 0 ? 'recapCheck' : 'recapFill'), attr: { type: 'button' } }).addEventListener('click', () => new GuessDatesModal(plugin).open());
		}
		if (year === undefined) {
			contentEl.createDiv({ cls: 'seen-and-noted-empty', text: t('recapEmpty') });
			return;
		}

		const toolbar = contentEl.createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-recap-bar' });
		const select = toolbar.createEl('select', { cls: 'dropdown', attr: { 'aria-label': t('recapYear') } });
		years.forEach(value => select.createEl('option', { value: String(value), text: String(value) }));
		select.value = String(year);
		select.addEventListener('change', () => { this.year = Number(select.value); this.page = 0; this.render(); });
		const monthSelect = toolbar.createEl('select', { cls: 'dropdown', attr: { 'aria-label': t('recapMonthChoice') } });
		monthSelect.createEl('option', { value: '', text: t('recapWholeYear') });
		months.forEach(value => monthSelect.createEl('option', { value: String(value), text: monthName(value, 'long') }));
		monthSelect.value = month === null ? '' : String(month);
		monthSelect.addEventListener('change', () => {
			this.month = monthSelect.value === '' ? null : Number(monthSelect.value);
			this.page = 0;
			this.render();
			this.contentEl.querySelector<HTMLElement>('.seen-and-noted-recap-bar .dropdown ~ .dropdown')?.focus({ preventScroll: true });
		});

		if (isMixed) this.renderKinds(toolbar, kind);

		this.key = `${periodOf(year, month)}${kind ? `-${kind}` : ''}`;
		const { key } = this;
		const compute = (): Recap => {
			const found = computeRecap(items, year, media => plugin.library.viewings(media), undefined, kind, { month, picks: plugin.settings.recapPicks[key] ?? [], isOneBySaga: plugin.settings.recapOneBySaga, hasHearts: plugin.shows('heart') });
			return plugin.shows('networks') ? found : { ...found, network: null };
		};
		let recap = compute();
		const lost = recap.kind === 'Series' ? countUndatedEpisodes(items.filter(({ type }) => type === 'Series')) : 0;
		if (lost > 0) {
			const line = contentEl.createDiv({ cls: 'seen-and-noted-recap-lost seen-and-noted-muted', text: t('recapLostEpisodes', { count: lost }) });
			if (plugin.shows('episodeDates') && undatedShows(plugin).length > 0) {
				line.appendText(' ');
				line.createEl('button', { cls: 'seen-and-noted-link', text: t('episodeDaysOpen'), attr: { type: 'button' } }).addEventListener('click', () => new EpisodeDaysModal(plugin).open());
			}
		}
		// The picture first: its settings come when they are asked for
		const panel = contentEl.createDiv();
		const looks = panel.createDiv();
		const favourites = panel.createDiv({ cls: 'seen-and-noted-recap-favourites' });
		const blocks = panel.createDiv({ cls: 'seen-and-noted-recap-blocks' });
		const pager = contentEl.createDiv({ cls: 'seen-and-noted-recap-pager is-hidden' });
		const canvas = contentEl.createEl('canvas', { cls: 'seen-and-noted-recap' });
		const actions = toolbar.createDiv({ cls: 'seen-and-noted-recap-actions' });
		const file = t(FILES[recap.kind], { year: periodOf(year, month) });
		let pages = 1;
		const act = (cls: string, action: () => Promise<void>) => {
			const button = actions.createEl('button', { cls, attr: { type: 'button' } });
			button.disabled = true;
			button.addEventListener('click', () => void plugin.run(action));
			return button;
		};
		const isSharing = canShare();
		const send = act('mod-cta', () => isSharing ? sharePictures(allPages(), file) : copyPicture(canvas));
		const save = act('', () => savePictures(this.app, allPages(), file));
		const buttons = [send, save];
		const nameButtons = () => {
			const copy = t(pages > 1 ? 'recapCopyPage' : 'recapCopy');
			send.setText(isSharing ? t('recapShare') : Platform.isPhone ? t('copyList') : copy);
			if (!isSharing && Platform.isPhone) send.setAttribute('aria-label', copy);
			const label = pages > 1 ? t('recapSavePages', { count: pages }) : t('recapSave');
			// Short lines of buttons on a phone and a tablet, then the picture
			save.setText(Platform.isMobile ? t(pages > 1 ? 'recapSaveAll' : 'ownStatusSave') : label);
			if (Platform.isMobile) save.setAttribute('aria-label', label);
		};
		const customize = createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(customize.createSpan(), CUSTOMIZE_ICON);
		// On a phone, the year, the month and the gear are on one line
		if (Platform.isPhone) customize.setAttribute('aria-label', t('customize'));
		else customize.appendText(t('customize'));
		if (Platform.isMobile) monthSelect.after(customize);
		else toolbar.append(customize);
		const showPanel = () => {
			panel.toggleClass('is-hidden', !this.isPanelOpen);
			customize.setAttribute('aria-expanded', String(this.isPanelOpen));
		};
		customize.addEventListener('click', () => { this.isPanelOpen = !this.isPanelOpen; showPanel(); });
		showPanel();
		const palette = plugin.themes.palette(contentEl.ownerDocument);
		// A wall needs more posters than the others: they are loaded once
		const load = async (look: Look<'recap'>) => {
			const missing = postersOf(recap, look).filter(({ path }) => !this.posters.has(path));
			if (missing.length === 0) return;
			buttons.forEach(button => { button.disabled = true; });
			const found = await Promise.all(missing.map(async media => [media.path, await plugin.posters.bitmap(media)] as const));
			for (const [path, poster] of found) {
				// Closed, or loaded twice
				if (drawing !== this.drawing || this.posters.has(path)) poster?.close();
				else this.posters.set(path, poster);
			}
			if (drawing === this.drawing) redraw();
		};
		let look: Look<'recap'> | null = null;
		const draw = (target: HTMLCanvasElement, page: number) => look === null ? 1 : drawRecap(target, recap, this.posters, palette, look, {
			hiddenBlocks: plugin.settings.hiddenRecapBlocks, title: titleOf(recap, plugin.settings.yearTitles[key]), goal: month !== null || recap.kind === 'Series' ? '' : reachedGoal(plugin, year), page,
		});
		const allPages = () => pages === 1 ? [canvas] : Array.from({ length: pages }, (_, page) => {
			const target = createEl('canvas');
			draw(target, page);
			return target;
		});
		const redraw = renderLooks(looks, plugin, 'recap', wanted => {
			look = wanted;
			pages = draw(canvas, this.page);
			this.page = Math.min(this.page, pages - 1);
			this.renderPager(pager, pages, () => redraw());
			nameButtons();
			const title = titleOf(recap, plugin.settings.yearTitles[key]);
			const isTitled = title && wanted.layout === 'detailed' && !plugin.settings.hiddenRecapBlocks.includes('title');
			describePicture(canvas, `${pages > 1 ? `${t('recapPage', { page: this.page + 1, pages })}. ` : ''}${isTitled ? `${title}. ` : ''}${recapInWords(recap)}`);
			blocks.toggleClass('is-hidden', wanted.layout !== 'detailed');
			favourites.toggleClass('is-hidden', wanted.layout === 'wall' || wanted.layout === 'numbers' || wanted.layout === 'detailed' && plugin.settings.hiddenRecapBlocks.includes('favourites'));
			const isReady = postersOf(recap, wanted).every(({ path }) => this.posters.has(path));
			buttons.forEach(button => { button.disabled = !isReady; });
			if (!isReady) void load(wanted);
		});
		this.renderFavourites(favourites, () => recap, () => { recap = compute(); redraw(); });
		this.renderBlocks(blocks, recap, () => redraw());
		redraw();
	}

	private renderKinds(toolbar: HTMLElement, kind: RecapKind): void {
		const { plugin } = this;
		const group = createDiv({ cls: 'seen-and-noted-segments seen-and-noted-recap-kinds', attr: { role: 'group', 'aria-label': t('recapKinds') } });
		toolbar.prepend(group);
		for (const name of RECAP_KINDS) {
			const button = group.createEl('button', { cls: name === kind ? 'is-active' : '', text: t(NAMES[name]), attr: { type: 'button', 'aria-pressed': String(name === kind) } });
			button.addEventListener('click', () => {
				if (name === kind) return;
				plugin.settings.recapKind = name;
				this.page = 0;
				void plugin.keepSettings();
				this.render();
				this.contentEl.querySelector<HTMLElement>('.seen-and-noted-recap-kinds .is-active')?.focus({ preventScroll: true });
			});
		}
	}

	private renderPager(parent: HTMLElement, pages: number, redraw: () => void): void {
		const active = parent.contains(parent.doc.activeElement) ? parent.doc.activeElement?.getAttribute('data-step') : null;
		parent.empty();
		parent.toggleClass('is-hidden', pages === 1);
		if (pages === 1) return;
		const turn = (step: number) => () => { this.page += step; redraw(); };
		const before = iconButton(parent, 'chevron-left', t('recapPageBefore'), turn(-1));
		parent.createSpan({ text: t('recapPage', { page: this.page + 1, pages }), attr: { 'aria-live': 'polite' } });
		const after = iconButton(parent, 'chevron-right', t('recapPageAfter'), turn(1));
		before.dataset['step'] = 'before';
		after.dataset['step'] = 'after';
		before.disabled = this.page === 0;
		after.disabled = this.page === pages - 1;
		if (active) (active === 'before' && !before.disabled || after.disabled ? before : after).focus({ preventScroll: true });
	}

	// Which posters are the favourites of this picture
	private renderFavourites(parent: HTMLElement, current: () => Recap, redraw: () => void): void {
		const { plugin } = this;
		const { key } = this;
		const chips = parent.createDiv({ cls: 'seen-and-noted-chips' });
		const choose = chips.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(choose.createSpan(), 'images');
		const label = choose.createSpan();
		const showCount = () => {
			const count = current().favourites.filter(({ media }) => (plugin.settings.recapPicks[key] ?? []).includes(pickId(media))).length;
			label.setText(count > 0 ? t('recapPicksCount', { count }) : t('recapPicksOpen'));
		};
		showCount();
		choose.addEventListener('click', () => new RecapPicksModal(plugin, current().seen, plugin.settings.recapPicks[key] ?? [], picks => {
			const { [key]: _, ...others } = plugin.settings.recapPicks;
			plugin.settings.recapPicks = picks.length > 0 ? { ...others, [key]: picks } : others;
			void plugin.keepSettings();
			redraw();
			showCount();
		}).open());
		if (!current().hasSagas) return;
		const saga = chips.createEl('button', { text: t('recapOneBySaga'), attr: { type: 'button' } });
		const update = () => { saga.toggleClass('is-active', plugin.settings.recapOneBySaga); saga.setAttribute('aria-pressed', String(plugin.settings.recapOneBySaga)); };
		saga.addEventListener('click', () => {
			plugin.settings.recapOneBySaga = !plugin.settings.recapOneBySaga;
			void plugin.keepSettings();
			update();
			redraw();
		});
		update();
	}

	// What goes in the long picture
	private renderBlocks(parent: HTMLElement, recap: Recap, redraw: () => void): void {
		const { plugin } = this;
		const chips = parent.createDiv({ cls: 'seen-and-noted-chips', attr: { role: 'group', 'aria-label': t('recapBlocks') } });
		const title = parent.createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-recap-title' });
		this.renderTitle(title, recap, redraw);
		const missing = parent.createDiv({ cls: 'seen-and-noted-recap-undated' });
		const isShown = (block: typeof RECAP_PARTS[number]) => !plugin.settings.hiddenRecapBlocks.includes(block);
		const count = recap.withoutCountry.length;
		const showMissing = () => missing.toggleClass('is-hidden', count === 0 || this.hasAskedCountries || !isShown('map') || recap.kind === 'Series' || plugin.library.properties().isHidden('origin_country'));
		const showTitle = () => title.toggleClass('is-hidden', recap.month !== null || !isShown('title'));
		for (const block of RECAP_PARTS) {
			if (block === 'title' && recap.month !== null || block === 'weekdays' && recap.weekdays.length === 0 || block === 'map' && recap.kind === 'Series' && !hasMap(recap) || block === 'shows' && recap.episodes.length === 0 || block === 'sentences' && !hasSentences(recap) || block === 'comparison' && !recap.comparison || block === 'goal' && (recap.month !== null || recap.kind === 'Series' || !reachedGoal(plugin, recap.year))) continue;
			const chip = chips.createEl('button', { text: t(recap.month !== null && MONTH_PARTS[block] || `recapBlock.${block}`), attr: { type: 'button' } });
			const update = () => { chip.toggleClass('is-active', isShown(block)); chip.setAttribute('aria-pressed', String(isShown(block))); };
			chip.addEventListener('click', () => {
				const { hiddenRecapBlocks: hidden } = plugin.settings;
				plugin.settings.hiddenRecapBlocks = isShown(block) ? [...hidden, block] : hidden.filter(name => name !== block);
				void plugin.keepSettings();
				update();
				showMissing();
				showTitle();
				redraw();
			});
			update();
		}
		missing.createDiv({ text: t('recapNoCountry', { count }) });
		const button = missing.createEl('button', { text: t('recapAddCountries'), attr: { type: 'button' } });
		button.addEventListener('click', () => void plugin.run(async () => {
			button.disabled = true;
			const added = await plugin.updates.fillCountries(recap.withoutCountry);
			button.disabled = false;
			// TMDB does not know the others
			if (added !== null) { this.hasAskedCountries = true; showMissing(); }
		}));
		showMissing();
		showTitle();
	}

	// One of the titles that are true for this year, or their own words
	private renderTitle(parent: HTMLElement, recap: Recap, redraw: () => void): void {
		const { settings } = this.plugin;
		const { key } = this;
		const choice = (): YearTitleChoice => settings.yearTitles[key] ?? { pick: AUTOMATIC, own: '' };
		const save = (change: Partial<YearTitleChoice>) => {
			settings.yearTitles = { ...settings.yearTitles, [key]: { ...choice(), ...change } };
			void this.plugin.keepSettings();
			redraw();
		};
		const select = parent.createEl('select', { cls: 'dropdown', attr: { 'aria-label': t('recapBlock.title') } });
		const automatic = titleOf(recap, undefined);
		select.createEl('option', { value: AUTOMATIC, text: automatic ? t('yearTitleAutomatic', { title: automatic }) : t('yearTitleNone') });
		recap.yearTitles.forEach(title => select.createEl('option', { value: title.name, text: yearTitleText(title) }));
		select.createEl('option', { value: OWN, text: t('yearTitleOwn') });
		const { pick, own } = choice();
		select.value = pick === OWN || recap.yearTitles.some(({ name }) => name === pick) ? pick : AUTOMATIC;
		const input = parent.createEl('input', { type: 'text', value: own, placeholder: t('yearTitlePlaceholder'), attr: { 'aria-label': t('yearTitleOwn'), maxlength: String(MAX_TITLE) } });
		const showInput = () => input.toggleClass('is-hidden', select.value !== OWN);
		select.addEventListener('change', () => {
			save({ pick: select.value });
			showInput();
			if (select.value === OWN) input.focus();
		});
		input.addEventListener('input', () => save({ own: input.value }));
		showInput();
	}
}
