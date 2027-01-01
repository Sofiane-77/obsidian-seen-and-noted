import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

// The ideas the user does not want any more, to change their mind
export class RefusedModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('refusedList'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t(plugin.settings.refused.length > 0 ? 'refusedHelp' : 'refusedNone') });
		for (const { type, id, title } of plugin.settings.refused) {
			new Setting(contentEl).setName(title).setDesc(t(type === 'Movie' ? 'movie' : 'show'))
				.addButton(button => button.setButtonText(t('takeBack')).onClick(() => void plugin.run(() => plugin.titles.takeBack(type, id)).then(() => this.render())));
		}
	}
}
