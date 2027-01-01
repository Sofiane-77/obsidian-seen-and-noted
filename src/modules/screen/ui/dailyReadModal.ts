import { ModuleModal } from '../../../core/modal';
import { Setting, type DropdownComponent } from 'obsidian';
import type { DailyFound, DailyResult } from '../services/dailyReader';
import { formatEpisodes } from '../domain/dailyRead';
import { formatDate, formatRating, t } from '../i18n';
import type { ScreenModule } from '../module';
import { iconButton, section } from './components';

const DAYS = [7, 30, 90, 365, 0];
const SHOWN = 100;

export function daysDropdown(dropdown: DropdownComponent, plugin: ScreenModule, onChange: () => void): void {
	for (const days of DAYS) dropdown.addOption(String(days), days === 0 ? t('dailyReadAll') : t('dailyReadLast', { count: days }));
	dropdown.setValue(String(plugin.settings.dailyReadDays)).onChange(value => {
		plugin.settings.dailyReadDays = Number(value);
		void plugin.saveSettings().then(onChange);
	});
}

// What was typed in the daily notes and is not in the library yet
export class DailyReadModal extends ModuleModal {
	private reading = 0;
	private stop = () => {};
	// What the user ticked or not. The others follow how clear the line is.
	private readonly answers = new Map<string, boolean>();

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClasses(['seen-and-noted-modal', 'seen-and-noted-daily-read']);
		this.setTitle(t('settings.daily'));
		this.stop = this.plugin.daily.onFound(() => void this.look());
		void this.look();
	}

	onClose(): void {
		this.stop();
		this.reading++;
		this.contentEl.empty();
	}

	private async look(): Promise<void> {
		const reading = ++this.reading;
		const result = await this.plugin.daily.find();
		if (reading === this.reading) this.render(result);
	}

	private render({ found, unknown, ignored, notes }: DailyResult): void {
		const { contentEl, plugin } = this;
		contentEl.empty();
		new Setting(contentEl).setName(t('dailyReadDays')).addDropdown(dropdown => daysDropdown(dropdown, plugin, () => void this.look()));
		if (found.length === 0) {
			contentEl.createEl('p', { text: t(notes === 0 ? 'dailyReadNoNotes' : 'dailyReadNone') });
			if (notes > 0) contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('dailyReadNoneHelp') });
		}

		let update = () => {};
		const days = new Map<string, DailyFound[]>();
		for (const item of found.slice(0, SHOWN)) days.set(item.date, [...days.get(item.date) ?? [], item]);
		for (const [date, items] of days) {
			const day = contentEl.createDiv({ cls: 'seen-and-noted-daily-day' });
			const path = items[0]?.path ?? '';
			day.createEl('button', { cls: 'seen-and-noted-link', text: formatDate(date), attr: { type: 'button', 'aria-label': t('dailyReadOpen', { date: formatDate(date) }) } }).addEventListener('click', () => this.openNote(path));
			for (const item of items) this.renderItem(day, item, () => update());
		}
		if (found.length > SHOWN) contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('sendMore', { count: found.length - SHOWN }) });

		if (unknown.length > 0) {
			const list = section(contentEl, t('dailyReadUnknown'), String(unknown.length));
			for (const { name, date, path, isUnclear } of unknown.slice(0, SHOWN)) {
				const row = new Setting(list).setName(name).setDesc(isUnclear ? `${t('dailyReadUnclear')} ${formatDate(date)}` : formatDate(date));
				row.addButton(button => button.setButtonText(t(isUnclear ? 'openNote' : 'dailyReadSearch')).onClick(() => {
					if (isUnclear) return this.openNote(path);
					this.close();
					plugin.navigator.openAdd(name);
				}));
			}
		}
		if (ignored > 0) contentEl.createEl('button', { cls: 'seen-and-noted-link', text: t('dailyReadTakeBack', { count: ignored }), attr: { type: 'button' } }).addEventListener('click', () => void plugin.daily.takeBack());
		if (found.length === 0) return;

		const footer = contentEl.createDiv({ cls: 'modal-button-container' });
		const skip = footer.createEl('button', { text: t('dailyReadIgnoreAll'), attr: { type: 'button' } });
		skip.addEventListener('click', () => void plugin.daily.ignore(found.map(({ key }) => key)));
		const add = footer.createEl('button', { cls: 'mod-cta', attr: { type: 'button' } });
		const chosen = () => found.filter(({ key, isSure }) => this.answers.get(key) ?? isSure);
		update = () => {
			const { length } = chosen();
			add.disabled = length === 0;
			add.setText(t('dailyReadAdd', { count: length }));
		};
		update();
		add.addEventListener('click', () => {
			const items = chosen();
			this.close();
			void plugin.run(() => plugin.titles.addFromDaily(items));
		});
	}

	private renderItem(parent: HTMLElement, item: DailyFound, onChange: () => void): void {
		const { plugin } = this;
		const holder = parent.createDiv({ cls: 'seen-and-noted-daily-item' });
		const row = holder.createEl('label', { cls: 'seen-and-noted-day' });
		const box = row.createEl('input', { type: 'checkbox' });
		box.checked = this.answers.get(item.key) ?? item.isSure;
		box.addEventListener('change', () => {
			this.answers.set(item.key, box.checked);
			onChange();
		});
		const text = row.createDiv();
		text.createDiv({ cls: 'seen-and-noted-card-title', text: [item.media.title, formatEpisodes(item.episodes)].filter(Boolean).join(' · ') });
		const facts = [item.rating !== null && plugin.shows('ratings') ? formatRating(item.rating) : '', item.comment].filter(Boolean).join(' · ');
		if (facts) text.createDiv({ cls: 'seen-and-noted-facts', text: facts });
		for (const hint of this.hints(item)) text.createDiv({ cls: 'seen-and-noted-facts', text: hint });
		if (!item.isSure) text.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-daily-line', text: item.line });
		iconButton(holder, 'x', t('dailyReadIgnore', { title: item.media.title }), () => void plugin.daily.ignore([item.key]));
	}

	// What a yes would change beside the viewing itself
	private hints({ media, date, isSure, isRest, oldRating }: DailyFound): string[] {
		const last = media.watched.filter(day => day !== date).sort().pop();
		return [
			isSure || oldRating === 'lost' ? '' : t('dailyReadUnsure'),
			isRest ? t('dailyReadRest') : media.type === 'Movie' && last ? t('dailyReadAgain', { date: formatDate(last) }) : '',
			oldRating && media.rating !== null ? t(oldRating === 'kept' ? 'dailyReadKeeps' : 'dailyReadReplaces', { rating: formatRating(media.rating) }) : '',
		].filter(Boolean);
	}

	private openNote(path: string): void {
		this.close();
		void this.plugin.app.workspace.openLinkText(path, '', 'tab');
	}
}

// One line above the library, while something waits
export class DailyOffer {
	private asked = 0;
	private drawn = '';

	constructor(private readonly plugin: ScreenModule, readonly element: HTMLElement) {}

	refresh(): void {
		const asked = ++this.asked;
		void this.plugin.daily.find().catch(() => null).then(result => {
			if (asked !== this.asked) return;
			const keys = result?.found.map(({ key }) => key) ?? [];
			if (keys.join('\n') === this.drawn) return;
			this.drawn = keys.join('\n');
			this.element.empty();
			if (keys.length === 0) return;
			const line = this.element.createDiv({ cls: 'seen-and-noted-offer' });
			line.createSpan({ text: t('dailyReadFound', { count: keys.length }) });
			line.createEl('button', { cls: 'seen-and-noted-link', text: t('dailyReadLook'), attr: { type: 'button' } }).addEventListener('click', () => this.plugin.navigator.openDailyRead());
			iconButton(line, 'x', t('dailyReadIgnoreAll'), () => void this.plugin.daily.ignore(keys));
		});
	}
}
