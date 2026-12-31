import { Modal, Platform, setIcon, type EventRef } from 'obsidian';
import type { Look } from '../domain/pictures';
import { computeRecap, countEstimated, countUndated, countUndatedEpisodes, RECAP_KINDS, RECAP_PARTS, recapTypes, type Recap, type RecapKind } from '../domain/recap';
import { viewingYears } from '../domain/stats';
import { AUTOMATIC, MAX_TITLE, OWN, type YearTitleChoice } from '../domain/yearTitle';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { CUSTOMIZE_ICON } from './components';
import { GuessDatesModal } from './bulkModals';
import { reachedGoal } from './goal';
import { copyPicture, describePicture, renderLooks, savePicture } from './picture';
import { drawRecap, hasMap, hasSentences, postersOf, recapInWords, titleOf, yearTitleText } from './recapImage';

const NAMES = { '': 'recapEverything', Movie: 'movies', Series: 'shows' } as const;
const FILES = { '': 'recapFileAll', Movie: 'recapFile', Series: 'recapFileShows' } as const;

export class RecapModal extends Modal {
	private event: EventRef | null = null;
	private drawing = 0;
	private hasAskedCountries = false;
	private isPanelOpen = false;
	private readonly posters = new Map<string, ImageBitmap | null>();

	constructor(private readonly plugin: SeenAndNotedPlugin, private year: number | null = null) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('recap'));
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
		contentEl.empty();
		this.freePosters();

		// The choice stays for the years that have both
		const isMixed = year !== undefined && recapTypes(items, year).length > 1;
		const kind: RecapKind = isMixed ? plugin.settings.recapKind : '';
		const wanted = kind ? items.filter(({ type }) => type === kind) : items;
		const undated = countUndated(wanted);
		const estimated = countEstimated(wanted, year ?? null);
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
		select.addEventListener('change', () => { this.year = Number(select.value); this.render(); });

		if (isMixed) this.renderKinds(toolbar, kind);

		const recap = computeRecap(items, year, media => plugin.library.viewings(media), undefined, kind);
		const lost = recap.kind === 'Series' ? countUndatedEpisodes(items.filter(({ type }) => type === 'Series')) : 0;
		if (lost > 0) contentEl.createDiv({ cls: 'seen-and-noted-recap-lost seen-and-noted-muted', text: t('recapLostEpisodes', { count: lost }) });
		// The picture first: its settings come when they are asked for
		const panel = contentEl.createDiv();
		const looks = panel.createDiv();
		const blocks = panel.createDiv({ cls: 'seen-and-noted-recap-blocks' });
		const canvas = contentEl.createEl('canvas', { cls: 'seen-and-noted-recap' });
		const actions = toolbar.createDiv({ cls: 'seen-and-noted-recap-actions' });
		const buttons = ([['recapCopy', () => copyPicture(canvas)], ['recapSave', () => savePicture(this.app, canvas, t(FILES[recap.kind], { year }))]] as const).map(([label, action], i) => {
			const button = actions.createEl('button', { cls: i === 0 ? 'mod-cta' : '', text: t(label), attr: { type: 'button' } });
			// Short lines of buttons on a phone and a tablet, then the picture
			if (Platform.isMobile && label === 'recapSave') {
				button.setText(t('ownStatusSave'));
				button.setAttribute('aria-label', t(label));
			}
			button.disabled = true;
			button.addEventListener('click', () => void plugin.run(action));
			return button;
		});
		const customize = createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
		setIcon(customize.createSpan(), CUSTOMIZE_ICON);
		customize.appendText(t('customize'));
		if (Platform.isMobile) select.after(customize);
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
		const redraw = renderLooks(looks, plugin, 'recap', look => {
			const title = titleOf(recap, plugin.settings.yearTitles[this.titleKey(year)]);
			drawRecap(canvas, recap, this.posters, palette, look, plugin.settings.hiddenRecapBlocks, title, recap.kind === 'Series' ? '' : reachedGoal(plugin, year));
			const isTitled = title && look.layout === 'detailed' && !plugin.settings.hiddenRecapBlocks.includes('title');
			describePicture(canvas, `${isTitled ? `${title}. ` : ''}${recapInWords(recap)}`);
			blocks.toggleClass('is-hidden', look.layout !== 'detailed');
			const isReady = postersOf(recap, look).every(({ path }) => this.posters.has(path));
			buttons.forEach(button => { button.disabled = !isReady; });
			if (!isReady) void load(look);
		});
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
				void plugin.keepSettings();
				this.render();
				this.contentEl.querySelector<HTMLElement>('.seen-and-noted-recap-kinds .is-active')?.focus({ preventScroll: true });
			});
		}
	}

	// Each picture of a year has its own title
	private titleKey(year: number): string {
		const { recapKind: kind } = this.plugin.settings;
		return kind && recapTypes(this.plugin.library.all(), year).length > 1 ? `${year}-${kind}` : String(year);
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
		const showTitle = () => title.toggleClass('is-hidden', !isShown('title'));
		for (const block of RECAP_PARTS) {
			if (block === 'weekdays' && recap.weekdays.length === 0 || block === 'map' && recap.kind === 'Series' && !hasMap(recap) || block === 'shows' && recap.episodes.length === 0 || block === 'sentences' && !hasSentences(recap) || block === 'comparison' && !recap.comparison || block === 'goal' && (recap.kind === 'Series' || !reachedGoal(plugin, recap.year))) continue;
			const chip = chips.createEl('button', { text: t(`recapBlock.${block}`), attr: { type: 'button' } });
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
			const added = await plugin.fillCountries(recap.withoutCountry);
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
		const key = this.titleKey(recap.year);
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
