import { Platform, setIcon } from 'obsidian';
import { byMonth, firstMonths, journal, type JournalEntry } from '../domain/journal';
import type { MediaType } from '../domain/media';
import { formatDate, formatRating, monthName, t, weekdayOf } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { addDatesLink } from './bulkModals';
import { openMedia, openMediaMenu, renderPoster } from './components';
import { MonthView } from './monthView';
import { renderStars } from './stars';

const LINES = 60;
const ESTIMATED_ICON = 'file-clock';

// What was watched, day after day
export class JournalTab {
	private year = '';
	private type: MediaType | '' = '';
	private lines = LINES;
	private readonly list: HTMLElement;
	private readonly years: HTMLSelectElement;
	private readonly counter: HTMLElement;
	private readonly undated: HTMLElement;
	private readonly views: HTMLElement;
	private readonly month: MonthView;

	constructor(private readonly plugin: SeenAndNotedPlugin, parent: HTMLElement) {
		const toolbar = parent.createDiv({ cls: 'seen-and-noted-toolbar' });
		this.views = toolbar.createDiv({ cls: 'seen-and-noted-segments' });
		const select = (label: string, onChange: (value: string) => void) => {
			const element = toolbar.createEl('select', { cls: 'dropdown', attr: { 'aria-label': label } });
			element.addEventListener('change', () => {
				onChange(element.value);
				this.lines = LINES;
				this.refresh();
			});
			return element;
		};
		this.years = select(t('allYears'), value => this.year = value);
		const types = select(t('allTypes'), value => this.type = value as MediaType | '');
		([['', 'allTypes'], ['Movie', 'movies'], ['Series', 'shows']] as const).forEach(([value, name]) => types.createEl('option', { value, text: t(name) }));
		this.counter = parent.createDiv({ cls: 'seen-and-noted-count', attr: { 'aria-live': 'polite' } });
		this.undated = parent.createDiv({ cls: 'seen-and-noted-journal-undated seen-and-noted-muted' });
		this.list = parent.createDiv({ cls: 'seen-and-noted-journal' });
		this.month = new MonthView(plugin, parent.createDiv(), (row, entry) => this.renderEntry(row, entry));
		this.refresh();
	}

	destroy(): void {
		this.month.hide();
	}

	private renderViews(isMonth: boolean): void {
		const { settings } = this.plugin;
		const hadFocus = this.views.contains(activeDocument.activeElement);
		this.views.empty();
		const hasViews = this.plugin.shows('monthView');
		this.views.toggle(hasViews);
		// One line less before the first title
		if (Platform.isPhone) (hasViews ? this.views : this.views.parentElement)?.after(this.counter);
		for (const view of ['list', 'month'] as const) {
			const isOn = isMonth === (view === 'month');
			const button = this.views.createEl('button', { text: t(`journal.${view}`), attr: { type: 'button', 'aria-pressed': String(isOn) } });
			button.toggleClass('is-active', isOn);
			if (isOn && hadFocus) button.focus();
			button.addEventListener('click', () => {
				if (isOn) return;
				settings.journalView = view;
				void this.plugin.keepSettings();
				this.refresh();
			});
		}
	}

	refresh(): void {
		const { library, settings } = this.plugin;
		const isMonth = settings.journalView === 'month' && this.plugin.shows('monthView');
		this.renderViews(isMonth);
		// The calendar has its own way to go from one month to another
		this.years.toggle(!isMonth);
		this.counter.toggle(!isMonth);
		this.undated.empty();
		const all = journal(library.all(), media => library.viewings(media));
		if (isMonth) {
			this.list.empty();
			this.month.show(all.filter(({ media }) => !this.type || media.type === this.type), this.type);
			return;
		}
		this.month.hide();
		const years = Array.from(new Set(all.map(({ date }) => date.slice(0, 4))));
		if (!years.includes(this.year)) this.year = '';
		this.years.empty();
		this.years.createEl('option', { value: '', text: t('allYears') });
		years.forEach(year => this.years.createEl('option', { value: year, text: year }));
		this.years.value = this.year;

		const entries = all.filter(({ date, media }) => date.startsWith(this.year) && (!this.type || media.type === this.type));
		this.counter.setText(entries.length > 0 ? t('journalCount', { count: entries.length }) : '');
		// Said once, then a mark on each line
		const estimated = new Set(entries.filter(({ media }) => media.isDateEstimated).map(({ media }) => media.path)).size;
		if (estimated > 0) {
			setIcon(this.undated.createSpan(), ESTIMATED_ICON);
			addDatesLink(this.undated.createDiv({ text: t('estimated', { count: estimated }) }), this.plugin);
		}
		this.list.empty();
		if (entries.length === 0) {
			this.list.createDiv({ cls: 'seen-and-noted-empty', text: all.length > 0 ? t('noResult') : t('journalEmpty') });
			return;
		}
		const months = byMonth(entries);
		const shown = firstMonths(months, this.lines);
		for (const { month, days, count, average } of shown) {
			const section = this.list.createEl('section', { cls: 'seen-and-noted-section' });
			const heading = section.createEl('h3', { text: `${monthName(Number(month.slice(5)) - 1, 'long')} ${month.slice(0, 4)}` });
			heading.createSpan({ cls: 'seen-and-noted-muted', text: [t('journalCount', { count }), average === null ? '' : t('journalAverage', { rating: formatRating(average) })].filter(Boolean).join(' · ') });
			for (const { date, entries: seen } of days) {
				const day = section.createDiv({ cls: 'seen-and-noted-journal-day' });
				// Several titles or something to read: the whole line
				day.toggleClass('is-whole', seen.length > 1 || (this.plugin.shows('viewingNotes') && seen.some(({ comment }) => comment)));
				const name = day.createDiv({ cls: 'seen-and-noted-day-name', attr: { 'aria-label': formatDate(date) } });
				name.createDiv({ cls: 'seen-and-noted-day-number', text: String(Number(date.slice(8))) });
				name.createDiv({ cls: 'seen-and-noted-muted', text: weekdayOf(date) });
				const list = day.createDiv({ cls: 'seen-and-noted-journal-titles' });
				list.toggleClass('is-alone', seen.length === 1);
				seen.forEach(entry => this.renderEntry(list, entry, true));
			}
		}
		if (shown.length === months.length) return;
		this.list.createEl('button', { cls: 'seen-and-noted-more', text: t('earlierMonths'), attr: { type: 'button' } }).addEventListener('click', () => {
			this.lines += LINES;
			this.refresh();
			// The button moved further down: the keyboard goes on from the first new month
			const next = this.list.querySelectorAll<HTMLElement>('.seen-and-noted-section')[shown.length]?.querySelector<HTMLElement>('button');
			next?.focus({ preventScroll: true });
		});
	}

	private renderEntry(parent: HTMLElement, { media, rating, comment, people, place, started, episodes, isAgain }: JournalEntry, isExplained = false): void {
		const { plugin } = this;
		const row = parent.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
		renderPoster(row, plugin.posters.source(media, 'w185'), '');
		const text = row.createDiv({ cls: 'seen-and-noted-result-text' });
		const head = text.createDiv({ cls: 'seen-and-noted-journal-head' });
		head.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
		const hasNotes = plugin.shows('viewingNotes');
		const facts = head.createDiv({ cls: 'seen-and-noted-facts', text: [
			media.year ? String(media.year) : '', episodes > 0 ? t('episodeTotal', { count: episodes }) : '', isAgain ? t('seenAgain') : '',
			media.isDateEstimated && !isExplained ? t('journalEstimated') : '',
			started && plugin.shows('viewingStart') ? t('journalStarted', { date: formatDate(started) }) : '',
			...(plugin.shows('company') ? [people.length > 0 ? t('withPeople', { names: people.join(', ') }) : '', place] : []),
		].filter(Boolean).join(' · ') });
		if (media.isDateEstimated && isExplained) setIcon(facts.createSpan({ cls: 'seen-and-noted-journal-mark', attr: { role: 'img', 'aria-label': t('journalEstimated') } }), ESTIMATED_ICON);
		if (rating !== null) renderStars(facts, plugin, rating);
		if (comment && hasNotes) text.createDiv({ cls: 'seen-and-noted-journal-comment', text: comment });
		row.addEventListener('click', event => openMedia(plugin, media, event));
		row.addEventListener('contextmenu', event => openMediaMenu(plugin, media, event));
	}
}
