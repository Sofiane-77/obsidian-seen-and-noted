import { Menu, setIcon } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import type { JournalEntry } from '../domain/journal';
import type { MediaType } from '../domain/media';
import { canMove, MONTH_KINDS, monthItems, monthWeeks, shiftMonth, type MonthItem, type MonthKind } from '../domain/month';
import { plansOf } from '../domain/plan';
import type { Release } from '../domain/schedule';
import { formatDay, formatRating, monthName, t, weekdayName } from '../i18n';
import type { ScreenModule } from '../module';
import { iconButton, openMedia, openMediaMenu, renderPoster } from './components';
import { renderPlan, renderRow } from './upcoming';

const ICONS: Record<MonthKind, string> = { seen: 'check', planned: 'calendar', release: 'clapperboard' };
const SHOWN = 4;

// The month in posters: what was seen, what is planned and what comes out
export class MonthView {
	private month = toLocalDate(new Date()).slice(0, 7);
	private chosen = toLocalDate(new Date());
	private releases: Release[] = [];
	private failure = '';
	private request = 0;
	private dragged: MonthItem | null = null;
	private entries: JournalEntry[] = [];
	private type: MediaType | '' = '';

	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement, private readonly renderEntry: (parent: HTMLElement, entry: JournalEntry) => void) {}

	hide(): void {
		this.request++;
		this.parent.empty();
	}

	show(entries: JournalEntry[], type: MediaType | ''): void {
		this.entries = entries;
		this.type = type;
		this.render();
		void this.loadReleases();
	}

	private kinds(): MonthKind[] {
		const { plugin } = this;
		return MONTH_KINDS.filter(kind => kind === 'seen' || (kind === 'planned' ? plugin.shows('plan') : plugin.shows('upcoming') && plugin.settings.apiKey !== ''));
	}

	private hidden(): string[] {
		const kinds: readonly string[] = this.kinds();
		return MONTH_KINDS.filter(kind => !kinds.includes(kind) || this.plugin.settings.monthHidden.includes(kind));
	}

	// Only TMDB knows them. The rest of the month does not wait.
	private async loadReleases(): Promise<void> {
		const request = ++this.request;
		if (this.hidden().includes('release') || this.month < toLocalDate(new Date()).slice(0, 7)) return;
		const { releases, failed, error } = await this.plugin.schedule();
		if (request !== this.request) return;
		this.releases = releases;
		this.failure = failed > 0 ? t('partial', { count: failed, reason: this.plugin.describeError(error) }) : '';
		if (this.dragged === null) this.render();
	}

	private go(month: string): void {
		const today = toLocalDate(new Date());
		this.month = month;
		this.chosen = today.startsWith(month) ? today : '';
		this.render();
		void this.loadReleases();
	}

	private render(): void {
		const { parent, plugin, month } = this;
		const { settings, library } = plugin;
		const today = toLocalDate(new Date());
		const field = parent.contains(activeDocument.activeElement) ? (activeDocument.activeElement as HTMLElement).dataset['field'] : undefined;
		parent.empty();
		const planned = plansOf(library.all()).map(({ media }) => media).filter(({ type }) => !this.type || type === this.type);
		const releases = this.releases.filter(({ media }) => !this.type || media.type === this.type);
		const days = monthItems(month, this.entries, planned, releases, this.hidden());

		const head = parent.createDiv({ cls: 'seen-and-noted-month-head' });
		const arrow = (icon: string, label: string, step: number) => { iconButton(head, icon, label, () => this.go(shiftMonth(month, step))).dataset['field'] = `go${step}`; };
		arrow('chevron-left', t('monthBefore'), -1);
		head.createEl('h3', { text: `${monthName(Number(month.slice(5)) - 1, 'long')} ${month.slice(0, 4)}`, attr: { 'aria-live': 'polite' } });
		arrow('chevron-right', t('monthAfter'), 1);
		if (!today.startsWith(month)) head.createEl('button', { text: t('today'), attr: { type: 'button' } }).addEventListener('click', () => this.go(today.slice(0, 7)));
		const chips = head.createDiv({ cls: 'seen-and-noted-chips' });
		const kinds = this.kinds();
		if (kinds.length > 1) for (const kind of kinds) {
			const isOn = !settings.monthHidden.includes(kind);
			const chip = chips.createEl('button', { attr: { type: 'button', 'aria-pressed': String(isOn), 'data-field': kind } });
			setIcon(chip.createSpan(), ICONS[kind]);
			chip.appendText(t(`month.${kind}`));
			chip.toggleClass('is-active', isOn);
			chip.addEventListener('click', () => {
				settings.monthHidden = isOn ? [...settings.monthHidden, kind] : settings.monthHidden.filter(other => other !== kind);
				void plugin.keepSettings();
				this.render();
				if (kind === 'release') void this.loadReleases();
			});
		}

		const isSundayFirst = settings.weekStart === 'sunday';
		const grid = parent.createDiv({ cls: 'seen-and-noted-month' });
		for (let i = 0; i < 7; i++) grid.createDiv({ cls: 'seen-and-noted-month-name', text: weekdayName(isSundayFirst ? (i + 6) % 7 : i), attr: { 'aria-hidden': 'true' } });
		for (const date of monthWeeks(month, isSundayFirst).flat()) {
			if (date) this.renderDay(grid, date, days.get(date) ?? [], today);
			else grid.createDiv({ cls: 'seen-and-noted-month-day is-empty' });
		}
		if (this.failure && !this.hidden().includes('release')) parent.createEl('p', { cls: 'seen-and-noted-muted', text: this.failure });
		if (this.chosen.startsWith(month) && this.chosen) this.renderChosen(parent, this.chosen, days.get(this.chosen) ?? [], today);
		if (field) parent.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus({ preventScroll: true });
	}

	private choose(date: string): void {
		this.chosen = date;
		this.render();
	}

	private canAdd(date: string, today: string): boolean {
		return date <= today || this.plugin.shows('plan');
	}

	private renderDay(grid: HTMLElement, date: string, items: MonthItem[], today: string): void {
		const day = grid.createDiv({ cls: 'seen-and-noted-month-day' });
		day.toggleClass('is-today', date === today);
		day.toggleClass('is-chosen', date === this.chosen);
		const number = day.createEl('button', { cls: 'seen-and-noted-month-number', text: String(Number(date.slice(8))), attr: {
			type: 'button', 'aria-label': [formatDay(date), items.length > 0 ? t('titleCount', { count: items.length }) : ''].filter(Boolean).join(' · '),
			'aria-pressed': String(date === this.chosen), 'data-field': date,
		} });
		number.addEventListener('click', () => this.choose(date));
		day.addEventListener('click', event => { if (event.target === day || event.target === list) this.choose(date); });
		if (this.canAdd(date, today)) iconButton(day, 'plus', t('monthAdd', { date: formatDay(date) }), () => this.add(date, today, day)).addClass('seen-and-noted-month-add');
		const list = day.createDiv({ cls: 'seen-and-noted-month-items' });
		const shown = items.length > SHOWN ? items.slice(0, SHOWN - 1) : items;
		shown.forEach(item => this.renderItem(list, item));
		if (shown.length < items.length) list.createEl('button', { cls: 'seen-and-noted-month-more', text: `+${items.length - shown.length}`, attr: { type: 'button', 'aria-label': t('monthMore', { date: formatDay(date) }) } }).addEventListener('click', () => this.choose(date));
		// Too narrow for posters
		const dots = day.createDiv({ cls: 'seen-and-noted-month-dots', attr: { 'aria-hidden': 'true' } });
		for (const kind of new Set(items.map(item => item.kind))) dots.createSpan({ cls: `is-${kind}` });

		const isPossible = () => this.dragged !== null && this.dragged.date !== date && (this.dragged.kind === 'planned' ? date >= today : date <= today);
		day.addEventListener('dragover', event => {
			if (!isPossible()) return;
			event.preventDefault();
			day.addClass('is-over');
		});
		day.addEventListener('dragleave', event => { if (!(event.relatedTarget instanceof Node) || !day.contains(event.relatedTarget)) day.removeClass('is-over'); });
		day.addEventListener('drop', event => {
			if (!isPossible() || !this.dragged) return;
			event.preventDefault();
			const { kind, media, date: from } = this.dragged;
			this.dragged = null;
			day.removeClass('is-over');
			void this.plugin.run(() => kind === 'planned' ? this.plugin.titles.plan(media, date) : this.plugin.titles.moveViewing(media, from, date));
		});
	}

	private renderItem(parent: HTMLElement, item: MonthItem): void {
		const { plugin } = this;
		const { kind, media, entry, code } = item;
		const rating = entry?.rating ?? null;
		const label = [media.title, t(`month.${kind}.one`), code, entry && entry.episodes > 0 ? t('episodeTotal', { count: entry.episodes }) : '', rating === null ? '' : formatRating(rating),
			media.isDateEstimated && kind === 'seen' ? t('journalEstimated') : '', kind === 'planned' && plugin.shows('planPlace') ? media.plannedAt : ''].filter(Boolean).join(' · ');
		const button = parent.createEl('button', { cls: `seen-and-noted-month-item is-${kind}`, attr: { type: 'button', 'aria-label': label } });
		renderPoster(button, plugin.posters.source(media, 'w185'), media.title);
		if (kind !== 'seen') setIcon(button.createSpan({ cls: 'seen-and-noted-month-mark' }), ICONS[kind]);
		button.addEventListener('click', event => openMedia(plugin, media, event));
		button.addEventListener('contextmenu', event => openMediaMenu(plugin, media, event));
		if (!canMove(item)) return;
		button.draggable = true;
		button.addEventListener('dragstart', event => {
			this.dragged = item;
			button.addClass('is-dragged');
			event.dataTransfer?.setData('text/plain', media.title);
		});
		button.addEventListener('dragend', () => {
			this.dragged = null;
			button.removeClass('is-dragged');
		});
	}

	private renderChosen(parent: HTMLElement, date: string, items: MonthItem[], today: string): void {
		const { plugin } = this;
		const element = parent.createEl('section', { cls: 'seen-and-noted-section seen-and-noted-month-chosen' });
		element.createEl('h3', { text: formatDay(date) });
		for (const item of items) {
			if (item.kind === 'planned') renderPlan(element, plugin, item.media, date);
			else if (item.entry) this.renderEntry(element, item.entry);
			else renderRow(element, plugin, item.media, item.code ? `${item.code} ${item.name}`.trim() : t('release'));
		}
		if (items.length === 0) element.createEl('p', { cls: 'seen-and-noted-muted', text: t('monthNothing') });
		if (!this.canAdd(date, today)) return;
		const add = element.createEl('button', { attr: { type: 'button' } });
		setIcon(add.createSpan(), 'plus');
		add.addClass('seen-and-noted-pick');
		add.appendText(t(date > today ? 'monthPlan' : date === today && plugin.shows('plan') ? 'monthAddToday' : 'monthSeen'));
		add.addEventListener('click', () => this.add(date, today, add));
	}

	// Today can be both: seen or for this evening
	private add(date: string, today: string, anchor: HTMLElement): void {
		if (date !== today || !this.plugin.shows('plan')) return this.pick(date, date > today);
		const { left, bottom } = anchor.getBoundingClientRect();
		new Menu()
			.addItem(item => item.setTitle(t('monthSeen')).setIcon(ICONS.seen).onClick(() => this.pick(date, false)))
			.addItem(item => item.setTitle(t('monthPlan')).setIcon(ICONS.planned).onClick(() => this.pick(date, true)))
			.showAtPosition({ x: left, y: bottom }, anchor.doc);
	}

	private pick(date: string, isPlan: boolean): void {
		const { plugin } = this;
		plugin.pickTitle((id, { type }) => {
			this.chosen = date;
			void plugin.run(async () => {
				const media = plugin.library.find(type, id);
				if (media) return isPlan ? plugin.titles.plan(media, date) : plugin.titles.addViewing(media, date);
				await plugin.titles.addTitle(type, id, isPlan ? { status: 'Watchlist', rating: null, watched: [], planned: date }
					: { status: type === 'Movie' ? 'Watched' : 'In Progress', rating: null, watched: [date] });
			});
		});
	}
}
