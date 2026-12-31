import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

export class ViewNameModal extends ModuleModal {
	constructor(plugin: ScreenModule, private name: string, private readonly taken: string[], private readonly onDone: (name: string) => void) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('saveView'));
		const { contentEl } = this;
		const save = () => {
			const name = this.name.trim();
			if (!name) return;
			this.close();
			this.onDone(name);
		};
		const setting = new Setting(contentEl).setName(t('viewName'));
		const update = () => setting.setDesc(t(this.taken.includes(this.name.trim()) ? 'viewReplaced' : 'viewHelp'));
		setting.addText(text => {
			text.setValue(this.name).setPlaceholder(t('viewExample')).onChange(value => { this.name = value; update(); });
			text.inputEl.addEventListener('keydown', event => {
				if (event.key !== 'Enter' || event.isComposing) return;
				// The focus goes back to the button that opened this: the same key would press it again
				event.preventDefault();
				save();
			});
			window.setTimeout(() => { text.inputEl.focus(); text.inputEl.select(); });
		});
		update();
		new Setting(contentEl).addButton(button => button.setButtonText(t('keepView')).setCta().onClick(save));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
