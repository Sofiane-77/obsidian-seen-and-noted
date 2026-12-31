import { Modal, Platform, setIcon, type EventRef } from 'obsidian';
import type { Look } from '../domain/pictures';
import { computeRecap, countEstimated, countUndated, RECAP_PARTS, type Recap } from '../domain/recap';
import { viewingYears } from '../domain/stats';
import { AUTOMATIC, MAX_TITLE, OWN, type YearTitleChoice } from '../domain/yearTitle';
import { countryLabel, formatDuration, t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { CUSTOMIZE_ICON } from './components';
import { GuessDatesModal } from './bulkModals';
import { reachedGoal } from './goal';
import { copyPicture, describePicture, renderLooks, savePicture } from './picture';
import { drawRecap, hasSentences, postersOf, titleOf, yearTitleText } from './recapImage';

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

		const undated = countUndated(items);
		const estimated = countEstimated(items, year ?? null);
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

		const recap = computeRecap(items, year, media => plugin.library.viewings(media));
		// The picture first: its settings come when they are asked for
		const panel = contentEl.createDiv();
		const looks = panel.createDiv();
		const blocks = panel.createDiv({ cls: 'seen-and-noted-recap-blocks' });
		const canvas = contentEl.createEl('canvas', { cls: 'seen-and-noted-recap' });
		const buttons = ([['recapCopy', () => copyPicture(canvas)], ['recapSave', () => savePicture(this.app, canvas, t('recapFile', { year }))]] as const).map(([label, action], i) => {
			const button = toolbar.createEl('button', { cls: i === 0 ? 'mod-cta' : '', text: t(label), attr: { type: 'button' } });
			// Two short lines of buttons on a phone, then the picture
			if (Platform.isPhone && label === 'recapSave') {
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
		if (Platform.isPhone) select.after(customize);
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
			const title = titleOf(recap, plugin.settings.yearTitles[year]);
			drawRecap(canvas, recap, this.posters, palette, look, plugin.settings.hiddenRecapBlocks, title, reachedGoal(plugin, year));
			const isTitled = title && look.layout === 'detailed' && !plugin.settings.hiddenRecapBlocks.includes('title');
			describePicture(canvas, `${isTitled ? `${title}. ` : ''}${this.describe(recap)}`);
			blocks.toggleClass('is-hidden', look.layout !== 'detailed');
			const isReady = postersOf(recap, look).every(({ path }) => this.posters.has(path));
			buttons.forEach(button => { button.disabled = !isReady; });
			if (!isReady) void load(look);
		});
		this.renderBlocks(blocks, recap, () => redraw());
		redraw();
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
		const showMissing = () => missing.toggleClass('is-hidden', count === 0 || this.hasAskedCountries || !isShown('map') || plugin.library.properties().isHidden('origin_country'));
		const showTitle = () => title.toggleClass('is-hidden', !isShown('title'));
		for (const block of RECAP_PARTS) {
			if (block === 'weekdays' && recap.weekdays.length === 0 || block === 'shows' && recap.episodes.length === 0 || block === 'sentences' && !hasSentences(recap) || block === 'comparison' && !recap.comparison || block === 'goal' && !reachedGoal(plugin, recap.year)) continue;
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
		const choice = (): YearTitleChoice => settings.yearTitles[recap.year] ?? { pick: AUTOMATIC, own: '' };
		const save = (change: Partial<YearTitleChoice>) => {
			settings.yearTitles = { ...settings.yearTitles, [recap.year]: { ...choice(), ...change } };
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

	private describe(recap: Recap): string {
		return [
			`${t('recapTitle')} ${recap.year}`, `${recap.movies} ${t('recapFilms', { count: recap.movies })}`, formatDuration(recap.minutes),
			`${t('recapFavourites')} ${recap.favourites.map(({ media }) => media.title).join(', ')}`,
			...recap.countries.slice(0, 6).map(({ name, count }) => `${countryLabel(name)} ${count}`),
			...[recap.actor, recap.director, recap.genre].flatMap(item => item ? [item.name] : []),
		].join('. ');
	}
}
