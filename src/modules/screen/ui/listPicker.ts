import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import type { Media } from '../domain/media';
import { t } from '../i18n';
import type { TitleList } from '../services/lists';
import type { ScreenModule } from '../module';

// Creates a list, or renames one
export class ListNameModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly list: TitleList | null, private readonly onDone: (path: string) => void, private readonly titles: Media[] = []) {
		super(plugin);
	}

	onOpen(): void {
		const { list, plugin } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t(list ? 'renameList' : 'newList'));
		let name = list?.name ?? '';
		let isRanked = false;
		const save = () => void plugin.run(async () => {
			const path = list ? await plugin.lists.rename(list.path, name) : await plugin.lists.create(name, isRanked, this.titles);
			this.close();
			this.onDone(path);
		});
		new Setting(this.contentEl).setName(t('listName')).addText(text => {
			text.setValue(name).setPlaceholder(t('listExample')).onChange(value => name = value);
			text.inputEl.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) save(); });
			window.setTimeout(() => text.inputEl.focus());
		});
		if (!list) {
			new Setting(this.contentEl).setName(t('ranked')).setDesc(t('rankedDescription')).addToggle(toggle => toggle.onChange(value => isRanked = value));
		}
		new Setting(this.contentEl).addButton(button => button.setButtonText(t(list ? 'renameList' : 'createList')).setCta().onClick(save));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

// The lists that have a title, ticked
export class ListPicker extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly media: Media) {
		super(plugin);
	}

	onOpen(): void {
		const { media, plugin } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('addToList'));
		void plugin.lists.all().then(lists => {
			this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: media.title });
			for (const list of lists) {
				new Setting(this.contentEl).setName(list.name).setDesc(t('count', { count: list.entries.length })).addToggle(toggle => toggle
					.setValue(list.entries.some(entry => entry.media?.path === media.path))
					.onChange(value => void plugin.run(() => value ? plugin.lists.add(list.path, media) : plugin.lists.removeTitle(list.path, media))));
			}
			new Setting(this.contentEl).addButton(button => button.setButtonText(t('newList')).onClick(() => {
				this.close();
				new ListNameModal(plugin, null, () => {}, [media]).open();
			}));
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
