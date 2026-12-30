import { debounce, Modal, Setting } from 'obsidian';
import type { Media } from '../domain/media';
import { joinWarnings, TONIGHT_WARNINGS, WARNING_SUBJECTS, warningName } from '../domain/warnings';
import { t, warningLabel } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { buttonLine } from './components';

const LONGEST = 40;

// A subject in the words of the user. "take" gives back what is typed and not added yet.
function ownSubject(parent: HTMLElement, onAdd: (name: string) => void): () => string {
	let typed = '';
	const add = () => {
		const name = warningName(typed);
		if (name) onAdd(name);
	};
	const setting = new Setting(parent).setClass('seen-and-noted-own-warning').setName(t('warningOwn')).addText(text => {
		text.setPlaceholder(t('warningOwnExample')).onChange(value => { typed = value; });
		text.inputEl.maxLength = LONGEST;
		text.inputEl.setAttribute('aria-label', t('warningOwn'));
		text.inputEl.addEventListener('keydown', event => {
			if (event.key !== 'Enter' || event.isComposing) return;
			event.preventDefault();
			add();
		});
	});
	setting.addButton(button => button.setButtonText(t('addShort')).onClick(add));
	return () => warningName(typed);
}

// What was just added is where the user looks next
function focusOwn(parent: HTMLElement): void {
	parent.querySelector<HTMLElement>('.seen-and-noted-own-warning input')?.focus();
}

// Whether the content warnings are used, which ones and where
export class WarningSettingsModal extends Modal {
	private readonly save = debounce(() => void this.plugin.saveSettings(), 400, true);

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly onDone: () => void = () => {}) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('warnings'));
		this.render();
	}

	onClose(): void {
		this.save.run();
		this.contentEl.empty();
		this.onDone();
	}

	private render(): void {
		const { contentEl, plugin: { settings } } = this;
		const { scrollTop } = this.modalEl;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('warningsHelp') });
		new Setting(contentEl).setName(t('warningsUse')).setDesc(t('warningsUseHelp')).addToggle(toggle => toggle.setValue(settings.warnings).onChange(value => {
			settings.warnings = value;
			this.save();
			this.render();
			contentEl.querySelector<HTMLElement>('.checkbox-container')?.focus();
		}));
		if (!settings.warnings) return;
		new Setting(contentEl).setName(t('warningsOpen')).setDesc(t('warningsOpenHelp')).addToggle(toggle => toggle.setValue(settings.warningsOpen).onChange(value => {
			settings.warningsOpen = value;
			this.save();
		}));
		new Setting(contentEl).setName(t('warningsTonight')).setDesc(t('warningsTonightHelp')).addDropdown(dropdown => {
			TONIGHT_WARNINGS.forEach(choice => { dropdown.addOption(choice, t(`warningsTonight.${choice}`)); });
			dropdown.setValue(settings.warningsTonight).onChange(value => {
				settings.warningsTonight = TONIGHT_WARNINGS.find(choice => choice === value) ?? 'mark';
				this.save();
			});
		});
		new Setting(contentEl).setHeading().setName(t('warningSubjects')).setDesc(t('warningSubjectsHelp'));
		const chosen = settings.warningSubjects;
		const names = joinWarnings(chosen.filter(name => !WARNING_SUBJECTS.includes(name)), WARNING_SUBJECTS);
		ownSubject(contentEl, name => {
			settings.warningSubjects = joinWarnings(settings.warningSubjects, [name]);
			this.save();
			this.render();
			focusOwn(contentEl);
		});
		for (const name of names) {
			const label = warningLabel(name);
			new Setting(contentEl).setClass('seen-and-noted-warning-row').setName(label).addToggle(toggle => {
				toggle.setValue(chosen.includes(name)).onChange(isOn => {
					const others = settings.warningSubjects.filter(other => other !== name);
					settings.warningSubjects = isOn ? [...others, name] : others;
					this.save();
				});
				toggle.toggleEl.setAttribute('aria-label', label);
			});
		}
		this.modalEl.scrollTop = scrollTop;
	}
}

// The ones of a title. Nothing is written before "Save".
export class WarningsModal extends Modal {
	private chosen: string[];
	private names: string[];
	private hasAll: boolean;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly media: Media) {
		super(plugin.app);
		const { warningSubjects } = plugin.settings;
		this.chosen = [...media.warnings];
		this.names = joinWarnings(warningSubjects, media.warnings);
		this.hasAll = warningSubjects.length === 0;
		if (this.hasAll) this.showAll();
	}

	private showAll(): void {
		this.names = joinWarnings(this.names, WARNING_SUBJECTS);
		this.hasAll = true;
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('warningsOf', { title: this.media.title }));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin, media } = this;
		const { scrollTop } = contentEl;
		contentEl.empty();
		const list = contentEl.createDiv();
		for (const name of this.names) {
			const label = warningLabel(name);
			new Setting(list).setClass('seen-and-noted-warning-row').setName(label).addToggle(toggle => {
				toggle.setValue(this.chosen.includes(name)).onChange(isOn => { this.chosen = isOn ? joinWarnings(this.chosen, [name]) : this.chosen.filter(other => other !== name); });
				toggle.toggleEl.setAttribute('aria-label', label);
			});
		}
		if (!this.hasAll) {
			contentEl.createEl('button', { cls: 'seen-and-noted-link seen-and-noted-warnings-all', text: t('warningsAll'), attr: { type: 'button' } }).addEventListener('click', () => {
				const first = this.names.length;
				this.showAll();
				this.render();
				contentEl.querySelectorAll<HTMLElement>('.checkbox-container')[first]?.focus();
			});
		}
		const typed = ownSubject(contentEl, name => {
			this.names = joinWarnings(this.names, [name]);
			this.chosen = joinWarnings(this.chosen, [name]);
			this.render();
			focusOwn(contentEl);
		});
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('ownStatusSave')).setCta().onClick(async () => {
				button.setDisabled(true);
				// Typed and not added: it was meant to be
				const isDone = await plugin.run(() => plugin.setWarnings(media, joinWarnings(this.chosen, [typed()])));
				if (isDone) this.close();
				else button.setDisabled(false);
			}));
		contentEl.scrollTop = scrollTop;
	}
}
