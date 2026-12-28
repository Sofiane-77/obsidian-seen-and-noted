import { Modal, Notice, Setting } from 'obsidian';
import type { Media } from '../domain/media';
import { groupByCreation, type DayGroup } from '../domain/watchDates';
import { formatDate, t } from '../i18n';
import type SeenAndNotedPlugin from '../main';

export class GuessDatesModal extends Modal {
	private isNightOwl = false;

	constructor(private readonly plugin: SeenAndNotedPlugin) {
		super(plugin.app);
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
			text.createDiv({ cls: 'seen-and-noted-facts', text: group.items.map(media => media.title).join(', ') });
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
				void this.plugin.bulk(Array.from(dates.keys()), 4, async media => ({ watched: [dates.get(media)] }))
					.then(count => count !== null && new Notice(t('datesFilled', { count })));
			});
			updateButton();
		});
	}
}
