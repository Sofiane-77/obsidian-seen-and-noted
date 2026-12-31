import { Modal } from 'obsidian';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';

export class AwardsModal extends Modal {
	constructor(plugin: SeenAndNotedPlugin, private readonly title: string, private readonly awards: string[]) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('awards'));
		this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: this.title });
		const list = this.contentEl.createEl('ul', { cls: 'seen-and-noted-awards-list' });
		for (const award of this.awards) list.createEl('li', { text: award });
		this.contentEl.createEl('p', { cls: 'seen-and-noted-facts', text: t('awardsSource') });
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
