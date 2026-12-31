
import { ModuleModal } from '../../../core/modal';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

export class AwardsModal extends ModuleModal {
	constructor(plugin: ScreenModule, private readonly title: string, private readonly awards: string[]) {
		super(plugin);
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
