import { ModuleModal } from '../../../core/modal';
import { debounce, Setting } from 'obsidian';
import { isSameStatus, NEEDED_STATUSES, STATUSES, STATUS_MEANINGS, type MediaType, type OwnStatus } from '../domain/media';
import { statusLabel, t, usualStatusLabel, type Key } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';

const HELP: Record<string, Key> = { 'In Progress': 'statusAutomatic', Complete: 'statusCompleteAutomatic', Paused: 'statusPausedHelp' };

export class StatusModal extends ModuleModal {
	private readonly save = debounce(() => void this.plugin.saveSettings(), 400, true);

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('statuses'));
		this.render();
	}

	private render(): void {
		const { contentEl, plugin: { settings } } = this;
		const { scrollTop } = this.modalEl;
		contentEl.empty();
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
			this.addSwitch(setting, status, name);
		}
		this.renderOwn();
		this.modalEl.scrollTop = scrollTop;
	}

	private addSwitch(setting: Setting, status: string, name: string): void {
		const { settings } = this.plugin;
		setting.addToggle(toggle => {
			toggle.setValue(!settings.hiddenStatuses.includes(status)).onChange(isShown => {
				const others = settings.hiddenStatuses.filter(hidden => hidden !== status);
				settings.hiddenStatuses = isShown ? others : [...others, status];
				this.save();
			});
			toggle.toggleEl.setAttribute('aria-label', t('statusShown', { name }));
		});
	}

	private renderOwn(): void {
		const { contentEl, plugin } = this;
		const edit = (status: OwnStatus | null, name = '') => new OwnStatusModal(plugin, status, name, () => this.render()).open();
		new Setting(contentEl).setHeading().setName(t('ownStatuses')).setDesc(t('ownStatusesHelp'));
		for (const status of plugin.settings.ownStatuses) {
			const { name, as, type } = status;
			const count = plugin.userFields.countStatus(name);
			const setting = new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name)
				.setDesc([t('ownStatusCountsAs', { name: statusLabel(as) }), type && t(type === 'Movie' ? 'movies' : 'shows'), count > 0 && t('count', { count })].filter(Boolean).join(' · '))
				.addExtraButton(button => button.setIcon('pencil').setTooltip(t('ownStatusEdit', { name })).onClick(() => edit(status)));
			this.addSwitch(setting, name, name);
		}
		new Setting(contentEl).setClass('seen-and-noted-own-status-add').addButton(button => button.setButtonText(t('ownStatusAdd')).onClick(() => edit(null)));
		const found = plugin.userFields.foundStatuses();
		if (found.size === 0) return;
		new Setting(contentEl).setHeading().setName(t('foundStatuses')).setDesc(t('foundStatusesHelp'));
		for (const [name, count] of found) {
			new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name).setDesc(t('count', { count }))
				.addButton(button => button.setButtonText(t('save')).onClick(() => edit(null, name)));
		}
	}

	onClose(): void {
		this.save.run();
		this.contentEl.empty();
	}
}

class OwnStatusModal extends ModuleModal {
	private readonly status: OwnStatus;

	constructor(private readonly plugin: ScreenModule, private readonly before: OwnStatus | null, name: string, private readonly onDone: () => void) {
		super(plugin);
		this.status = before ? { ...before } : { name, as: 'Watchlist', type: '' };
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.renderForm();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private isTaken(name: string): boolean {
		const { ownStatuses, statusNames } = this.plugin.settings;
		return [...STATUSES.flatMap(status => [status, usualStatusLabel(status), statusNames[status] ?? '']), ...ownStatuses.filter(status => status.name !== this.before?.name).map(status => status.name)]
			.some(other => isSameStatus(other, name));
	}

	private renderForm(): void {
		const { contentEl, plugin, before, status } = this;
		contentEl.empty();
		this.setTitle(before ? t('ownStatusEdit', { name: before.name }) : t('ownStatusAdd'));
		const count = before ? plugin.userFields.countStatus(before.name) : 0;
		let save: HTMLButtonElement | null = null;
		const typed = () => status.name.trim();
		const submit = () => {
			if (!typed() || this.isTaken(typed())) return;
			void this.finish({ ...status, name: typed() });
		};
		const name = new Setting(contentEl).setName(t('ownStatusName'));
		const update = () => {
			const isTaken = typed() !== '' && this.isTaken(typed());
			name.setDesc(isTaken ? t('ownStatusTaken') : before && count > 0 && typed() !== '' && typed() !== before.name ? t('ownStatusRenames', { count }) : '');
			if (save) save.disabled = isTaken || !typed();
		};
		name.addText(text => {
			text.setValue(status.name).setPlaceholder(t('ownStatusExample')).onChange(value => { status.name = value; update(); });
			text.inputEl.setAttribute('aria-label', t('ownStatusName'));
			text.inputEl.maxLength = 40;
			text.inputEl.addEventListener('keydown', event => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				submit();
			});
			window.setTimeout(() => { text.inputEl.focus(); });
		});
		const as = new Setting(contentEl).setName(t('ownStatusAs')).addDropdown(dropdown => {
			STATUS_MEANINGS.forEach(meaning => { dropdown.addOption(meaning, statusLabel(meaning)); });
			dropdown.setValue(status.as).onChange(value => { status.as = value; explain(); });
		});
		const explain = () => as.setDesc(t(`ownStatus.${status.as}` as Key));
		explain();
		new Setting(contentEl).setName(t('ownStatusFor')).addDropdown(dropdown => {
			dropdown.addOption('', t('allTypes')).addOption('Movie', t('movies')).addOption('Series', t('shows'))
				.setValue(status.type).onChange(value => { status.type = value as MediaType | ''; });
		});
		const buttons = buttonLine(contentEl);
		if (before) buttons.addButton(button => button.setButtonText(t('ownStatusRemove')).onClick(() => { if (count > 0) this.renderRemoval(before, count); else void this.finish(null); }));
		buttons.addButton(button => {
			button.setButtonText(t(before ? 'ownStatusSave' : 'save')).setCta().onClick(submit);
			save = button.buttonEl;
		});
		update();
	}

	// The status goes away, not the word written in the notes unless it is asked
	private renderRemoval(status: OwnStatus, count: number): void {
		const { contentEl } = this;
		contentEl.empty();
		this.setTitle(t('ownStatusRemoveTitle', { name: status.name }));
		contentEl.createEl('p', { text: t('ownStatusRemoveHelp', { count }) });
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('ownStatusLeaveHelp') });
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('back')).onClick(() => this.renderForm()))
			.addButton(button => button.setButtonText(t('ownStatusLeave')).onClick(() => void this.finish(null, false)))
			.addButton(button => button.setButtonText(t('ownStatusReplace', { name: statusLabel(status.as) })).setCta().onClick(() => void this.finish(null)));
	}

	private async finish(after: OwnStatus | null, isReplaced = true): Promise<void> {
		let isDone = false;
		await this.plugin.run(async () => { isDone = await this.plugin.userFields.saveOwnStatus(this.before, after, isReplaced); });
		if (!isDone) return;
		this.close();
		this.onDone();
	}
}
