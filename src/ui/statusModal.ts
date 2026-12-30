import { debounce, Modal, Setting } from 'obsidian';
import { NEEDED_STATUSES, STATUSES } from '../domain/media';
import { t, usualStatusLabel, type Key } from '../i18n';
import type SeenAndNotedPlugin from '../main';

const HELP: Record<string, Key> = { 'In Progress': 'statusAutomatic', Complete: 'statusCompleteAutomatic', Paused: 'statusPausedHelp' };

export class StatusModal extends Modal {
	private readonly save = debounce(() => void this.plugin.saveSettings(), 400, true);

	constructor(private readonly plugin: SeenAndNotedPlugin) {
		super(plugin.app);
	}

	onOpen(): void {
		const { contentEl, plugin: { settings } } = this;
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('statuses'));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('statusesHelp') });
		for (const status of STATUSES) {
			const name = usualStatusLabel(status);
			const setting = new Setting(contentEl).setClass('seen-and-noted-status-row').setName(name).addText(text => {
				text.setPlaceholder(name).setValue(settings.statusNames[status] ?? '').onChange(value => {
					const { [status]: _, ...others } = settings.statusNames;
					settings.statusNames = value.trim() ? { ...others, [status]: value.trim() } : others;
					this.save();
				});
				text.inputEl.setAttribute('aria-label', t('statusName', { name }));
			});
			const help = HELP[status];
			if (help) setting.setDesc(t(help));
			if (NEEDED_STATUSES.includes(status)) {
				setting.setClass('is-needed');
				continue;
			}
			setting.addToggle(toggle => {
				toggle.setValue(!settings.hiddenStatuses.includes(status)).onChange(isShown => {
					const others = settings.hiddenStatuses.filter(hidden => hidden !== status);
					settings.hiddenStatuses = isShown ? others : [...others, status];
					this.save();
				});
				toggle.toggleEl.setAttribute('aria-label', t('statusShown', { name }));
			});
		}
	}

	onClose(): void {
		this.save.run();
		this.contentEl.empty();
	}
}
