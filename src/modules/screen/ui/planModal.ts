import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import type { Media } from '../domain/media';
import { nextDay, nextSaturday } from '../domain/plan';
import { formatDay, t } from '../i18n';
import type { ScreenModule } from '../module';
import { planPlaceInput } from './nameSuggest';

// Picks the day to watch a title
export class PlanModal extends ModuleModal {
	private place: HTMLInputElement | null = null;
	private isChosen = false;

	constructor(private readonly plugin: ScreenModule, private readonly media: Media) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, media } = this;
		const now = new Date();
		const today = toLocalDate(now);
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('planTitle', { title: media.title }));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('planHelp') });

		if (this.plugin.shows('planPlace')) this.place = planPlaceInput(new Setting(contentEl).setName(t('planPlace')).setDesc(t('planPlaceHelp')).controlEl, this.plugin, media);

		const quick = new Map([[today, t('tonight.day')], [nextDay(now), t('tomorrow')]]);
		const saturday = nextSaturday(now);
		if (!quick.has(saturday)) quick.set(saturday, formatDay(saturday));
		const chips = contentEl.createDiv({ cls: 'seen-and-noted-chips' });
		for (const [date, text] of quick) {
			const chip = chips.createEl('button', { text, attr: { type: 'button', 'aria-pressed': String(media.planned === date) } });
			chip.toggleClass('is-active', media.planned === date);
			chip.addEventListener('click', () => this.choose(date));
		}

		const other = new Setting(contentEl).setName(t('otherDay'));
		const input = other.controlEl.createEl('input', { type: 'date', value: media.planned && media.planned >= today ? media.planned : '', attr: { min: today, 'aria-label': t('otherDay') } });
		other.addButton(button => button.setButtonText(t('planIt')).setCta().onClick(() => { if (input.value) this.choose(input.value); else input.focus(); }));
		if (media.planned) new Setting(contentEl).addButton(button => button.setButtonText(t('unplan')).onClick(() => this.choose(null)));
	}

	onClose(): void {
		// The same day somewhere else: closing is enough
		const place = this.place?.value.trim() ?? '';
		if (!this.isChosen && this.place && this.media.planned && place !== this.media.plannedAt) void this.plugin.run(() => this.plugin.titles.planPlace(this.media, place));
		this.contentEl.empty();
	}

	private choose(date: string | null): void {
		void this.plugin.run(() => this.plugin.titles.plan(this.media, date, this.place?.value.trim() ?? null)).then(isDone => {
			if (!isDone) return;
			this.isChosen = true;
			this.close();
		});
	}
}
