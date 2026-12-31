import { ModuleModal } from '../../../core/modal';
import { Notice, Setting } from 'obsidian';
import type { Media } from '../domain/media';
import { groupByCreation, type DayGroup } from '../domain/watchDates';
import { formatDate, t } from '../i18n';
import type { ScreenModule } from '../module';

// A day with a hundred titles must not hide the other days
const SHOWN = 8;

// Beside each place that says that dates are missing
export function addDatesLink(parent: HTMLElement, plugin: ScreenModule, label: 'recapCheck' | 'recapFill' = 'recapCheck'): void {
	parent.appendText(' ');
	parent.createEl('button', { cls: 'seen-and-noted-link', text: t(label), attr: { type: 'button' } }).addEventListener('click', () => new GuessDatesModal(plugin).open());
}

export class GuessDatesModal extends ModuleModal {
	private isNightOwl = false;

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('guessDates'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { library } = this.plugin;
		this.contentEl.empty();
		const groups = groupByCreation(library.all(), media => library.createdAt(media), this.isNightOwl ? 5 : 0);
		if (groups.length === 0) {
			this.contentEl.createEl('p', { text: t('nothingToGuess') });
			return;
		}
		this.contentEl.createEl('p', { text: t('guessDescription') });
		new Setting(this.contentEl).setName(t('nightOwl')).setDesc(t('nightOwlDescription'))
			.addToggle(toggle => toggle.setValue(this.isNightOwl).onChange(value => { this.isNightOwl = value; this.render(); }));

		const selected = new Set<DayGroup>(groups.filter(group => !group.isCatchUp));
		const list = this.contentEl.createDiv({ cls: 'seen-and-noted-days' });
		for (const group of groups) {
			const row = list.createEl('label', { cls: 'seen-and-noted-day' });
			const checkbox = row.createEl('input', { type: 'checkbox' });
			checkbox.checked = selected.has(group);
			checkbox.addEventListener('change', () => {
				if (checkbox.checked) selected.add(group);
				else selected.delete(group);
				updateButton();
			});
			const text = row.createDiv();
			text.createDiv({ cls: 'seen-and-noted-card-title', text: formatDate(group.date) + (group.isCatchUp ? ` — ${t('catchUp')}` : '') });
			const names = (items: Media[]) => items.map(media => media.title).join(', ');
			const isLong = group.items.length > SHOWN + 2;
			const titles = text.createDiv({ cls: 'seen-and-noted-facts', text: names(isLong ? group.items.slice(0, SHOWN) : group.items) });
			if (!isLong) continue;
			titles.appendText(' ');
			titles.createEl('button', { cls: 'seen-and-noted-link', text: t('dayMore', { count: group.items.length - SHOWN }), attr: { type: 'button' } }).addEventListener('click', event => {
				// The line is a label: only the box ticks the day
				event.preventDefault();
				titles.setText(names(group.items));
				checkbox.focus();
			});
		}

		const footer = new Setting(this.contentEl);
		let updateButton = () => {};
		footer.addButton(button => {
			updateButton = () => {
				const count = Array.from(selected).reduce((total, group) => total + group.items.length, 0);
				button.setButtonText(t('apply', { count })).setDisabled(count === 0);
			};
			button.setCta().onClick(() => {
				const dates = new Map(Array.from(selected).flatMap(group => group.items.map((media): [Media, string] => [media, group.date])));
				this.close();
				void this.plugin.bulkRunner.bulk(Array.from(dates.keys()), 4, async media => ({ watched: [dates.get(media)] }))
					.then(count => count !== null && new Notice(t('datesFilled', { count })));
			});
			updateButton();
		});
	}
}
