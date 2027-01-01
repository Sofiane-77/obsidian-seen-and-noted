import { ModuleModal } from '../../../core/modal';
import { debounce, Notice, Setting } from 'obsidian';
import type { Media } from '../domain/media';
import { isAbout, type Topic } from '../domain/dogDie';
import { toLocalDate } from '../domain/dates';
import { joinWarnings, TONIGHT_WARNINGS, WARNING_SUBJECTS, warningName } from '../domain/warnings';
import { t, warningLabel } from '../i18n';
import type { ScreenModule } from '../module';
import { DOG_DIE } from '../providers/dogDie';
import { buttonLine } from './components';
import { TopicPicker } from './warningPanel';

const LONGEST = 40;
const TOPICS = 6;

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
export class WarningSettingsModal extends ModuleModal {
	private readonly save = debounce(() => void this.plugin.saveSettings(), 400, true);
	// Their subjects, once read
	private topics: Topic[] | null = null;

	constructor(private readonly plugin: ScreenModule, private readonly onDone: () => void = () => {}) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('warnings'));
		this.render();
		void this.readTopics();
	}

	// To tell which of their subjects go with each one. Without them the window works all the same.
	private async readTopics(isAsked = false): Promise<void> {
		if (!this.plugin.warningVotes.usesDogDie()) return;
		const read = async () => { this.topics = await this.plugin.dogDie.topics(); };
		if (isAsked ? !await this.plugin.run(read) : !await read().then(() => true, () => false)) return;
		// Not under the fingers of someone who is typing
		if (this.contentEl.isShown() && !this.contentEl.querySelector('input:focus')) this.render();
	}

	onClose(): void {
		this.save.run();
		const { plugin } = this;
		// Not used any more: nothing of theirs is kept
		if (!plugin.warningVotes.usesDogDie()) void plugin.dogDie.forget();
		this.contentEl.empty();
		this.onDone();
	}

	// The notes read before lack the new subjects
	private saveSubjects(): void {
		this.plugin.settings.dogDieSubjectsOn = toLocalDate(new Date());
		this.save();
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
		this.renderDogDie();
		new Setting(contentEl).setHeading().setName(t('warningSubjects')).setDesc(t('warningSubjectsHelp'));
		const chosen = settings.warningSubjects;
		const names = joinWarnings(chosen.filter(name => !WARNING_SUBJECTS.includes(name)), WARNING_SUBJECTS);
		ownSubject(contentEl, name => {
			settings.warningSubjects = joinWarnings(settings.warningSubjects, [name]);
			this.saveSubjects();
			this.render();
			focusOwn(contentEl);
		});
		for (const name of names) {
			const label = warningLabel(name);
			new Setting(contentEl).setClass('seen-and-noted-warning-row').setName(label).setDesc(this.topicsOf(name)).addToggle(toggle => {
				toggle.setValue(chosen.includes(name)).onChange(isOn => {
					const others = settings.warningSubjects.filter(other => other !== name);
					settings.warningSubjects = isOn ? [...others, name] : others;
					this.saveSubjects();
				});
				toggle.toggleEl.setAttribute('aria-label', label);
			});
		}
		this.modalEl.scrollTop = scrollTop;
	}

	private topicsOf(subject: string): string {
		if (!this.topics) return '';
		const names = this.topics.filter(({ name }) => isAbout(subject, name)).map(({ name }) => name);
		return names.length === 0 ? t('dogDieNoTopic') : `DoesTheDogDie · ${names.slice(0, TOPICS).join(', ')}${names.length > TOPICS ? '…' : ''}`;
	}

	private renderDogDie(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		new Setting(contentEl).setHeading().setName('DoesTheDogDie').setDesc(t('dogDieHelp'));
		const key = new Setting(contentEl).setName(t('dogDieKey')).addText(text => {
			text.inputEl.type = 'password';
			text.inputEl.setAttribute('aria-label', t('dogDieKey'));
			text.setValue(settings.dogDieKey).onChange(value => {
				settings.dogDieKey = value.trim();
				this.save();
			});
		}).addButton(button => button.setButtonText(t('checkKey')).onClick(() => void plugin.run(async () => {
			await plugin.dogDie.checkKey();
			new Notice(t('keyWorks'));
			this.render();
			await this.readTopics();
		})));
		key.descEl.appendText(`${t('dogDieKeyHelp')} `);
		key.descEl.createEl('a', { text: t('dogDieGetKey'), href: `${DOG_DIE}/profile` });
		key.descEl.appendText(' · ');
		key.descEl.createEl('a', { text: t('dogDieTerms'), href: `${DOG_DIE}/api/terms` });
		const count = plugin.warningVotes.notesWithVotes().length;
		if (plugin.warningVotes.showsDogDie() || count > 0) {
			new Setting(contentEl).setName(t('dogDieNotes')).setDesc(t('dogDieNotesHelp')).addToggle(toggle => toggle.setValue(settings.dogDieNotes).onChange(value => {
				settings.dogDieNotes = value;
				this.save();
			}));
			if (count > 0) new Setting(contentEl).setName(t('dogDieNotesKept', { count })).setDesc(t('dogDieNotesKeptHelp')).addButton(button => button.setButtonText(t('dogDieNotesRemove')).onClick(async () => {
				button.setDisabled(true);
				settings.dogDieNotes = false;
				await plugin.run(async () => {
					await plugin.saveSettings();
					await plugin.warningVotes.removeVotes();
				});
				this.render();
			}));
		}
		if (!plugin.warningVotes.usesDogDie()) return;
		const drop = (id: number) => {
			settings.dogDieTopics = settings.dogDieTopics.filter(topic => topic.id !== id);
			this.saveSubjects();
			this.render();
		};
		new Setting(contentEl).setName(t('dogDieTopics')).setDesc(t('dogDieTopicsHelp')).addButton(button => button.setButtonText(t('dogDieTopicAdd')).onClick(async () => {
			if (!this.topics) await this.readTopics(true);
			if (!this.topics) return;
			new TopicPicker(plugin, this.topics.filter(({ id }) => !settings.dogDieTopics.some(topic => topic.id === id)), topic => {
				settings.dogDieTopics = [...settings.dogDieTopics, topic];
				this.saveSubjects();
				this.render();
			}).open();
		}));
		for (const { id, name } of settings.dogDieTopics) {
			new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name)
				.addExtraButton(button => button.setIcon('x').setTooltip(t('dogDieTopicRemove', { name })).onClick(() => drop(id)));
		}
	}
}

// The ones of a title. Nothing is written before "Save".
export class WarningsModal extends ModuleModal {
	private chosen: string[];
	private names: string[];
	private hasAll: boolean;

	constructor(private readonly plugin: ScreenModule, private readonly media: Media) {
		super(plugin);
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
				const isDone = await plugin.run(() => plugin.titles.setWarnings(media, joinWarnings(this.chosen, [typed()])));
				if (isDone) this.close();
				else button.setDisabled(false);
			}));
		contentEl.scrollTop = scrollTop;
	}
}
