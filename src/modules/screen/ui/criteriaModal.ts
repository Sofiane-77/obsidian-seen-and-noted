import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { CRITERIA_AVERAGE, criterionName, isSameCriterion, MOST_CRITERIA, type CriteriaAverage } from '../domain/criteria';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

const LONGEST = 40;
const usualCriteria = () => [t('criterion.script'), t('criterion.acting'), t('criterion.picture'), t('criterion.music')];

// Whether a title is also rated piece by piece, on what and what becomes of the average
export class CriteriaModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly onDone: () => void = () => {}) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('criteria'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone();
	}

	private render(focus = ''): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		const save = (names: string[] = settings.criteria, next = '') => {
			settings.criteria = names;
			void plugin.saveSettings();
			this.render(next);
		};
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('criteriaHelp') });
		new Setting(contentEl).setName(t('criteriaUse')).addToggle(toggle => {
			toggle.setValue(settings.usesCriteria).onChange(value => {
				settings.usesCriteria = value;
				save(value && settings.criteria.length === 0 ? usualCriteria() : settings.criteria, 'use');
			});
			toggle.toggleEl.dataset['focus'] = 'use';
		});
		if (settings.usesCriteria) {
			new Setting(contentEl).setName(t('criteriaAverage')).setDesc(t('criteriaAverageHelp')).addDropdown(dropdown => {
				CRITERIA_AVERAGE.forEach(choice => { dropdown.addOption(choice, t(`criteriaAverage.${choice}`)); });
				dropdown.setValue(settings.criteriaAverage).onChange(value => {
					settings.criteriaAverage = value as CriteriaAverage;
					void plugin.saveSettings();
				});
			});
			new Setting(contentEl).setHeading().setName(t('criteriaList'));
			settings.criteria.forEach((name, i) => {
				const row = new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name);
				row.addExtraButton(button => {
					button.setIcon('arrow-up').setTooltip(t('moveUp', { title: name })).setDisabled(i === 0).onClick(() => {
						const next = settings.criteria.filter(other => other !== name);
						next.splice(i - 1, 0, name);
						save(next, name);
					});
					button.extraSettingsEl.dataset['focus'] = name;
				});
				row.addExtraButton(button => button.setIcon('pencil').setTooltip(t('criterionRename', { name })).onClick(() => new CriterionModal(plugin, name, async next => {
					await plugin.userFields.renameCriterion(name, next);
					this.render(next);
				}).open()));
				row.addExtraButton(button => button.setIcon('x').setTooltip(t('criterionRemove', { name })).onClick(() => save(settings.criteria.filter(other => other !== name), 'add')));
			});
			if (settings.criteria.length < MOST_CRITERIA) this.renderAdd(name => save([...settings.criteria, name], 'add'));
		}
		if (focus) Array.from(contentEl.querySelectorAll<HTMLElement>('[data-focus]')).find(({ dataset }) => dataset['focus'] === focus)?.focus();
	}

	private renderAdd(onAdd: (name: string) => void): void {
		const { settings } = this.plugin;
		let typed = '';
		const add = () => {
			const name = criterionName(typed);
			if (name && !settings.criteria.some(other => isSameCriterion(other, name))) onAdd(name);
		};
		new Setting(this.contentEl).setClass('seen-and-noted-own-warning').setName(t('criterionAdd')).addText(text => {
			text.setPlaceholder(t('criterionExample')).onChange(value => { typed = value; });
			text.inputEl.maxLength = LONGEST;
			text.inputEl.dataset['focus'] = 'add';
			text.inputEl.setAttribute('aria-label', t('criterionAdd'));
			text.inputEl.addEventListener('keydown', event => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				add();
			});
		}).addButton(button => button.setButtonText(t('addShort')).onClick(add));
	}
}

class CriterionModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly name: string, private readonly onDone: (name: string) => Promise<void>) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, plugin, name } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('criterionRename', { name }));
		let typed = name;
		const save = () => {
			const next = criterionName(typed);
			if (!next || plugin.settings.criteria.some(other => other !== name && isSameCriterion(other, next))) return;
			this.close();
			if (next !== name) void plugin.run(() => this.onDone(next));
		};
		new Setting(contentEl).setName(t('ownStatusName')).setDesc(t('criterionRenameHelp')).addText(text => {
			text.setValue(name).onChange(value => { typed = value; });
			text.inputEl.maxLength = LONGEST;
			text.inputEl.setAttribute('aria-label', t('ownStatusName'));
			text.inputEl.addEventListener('keydown', event => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				save();
			});
			window.setTimeout(() => { text.inputEl.focus(); text.inputEl.select(); });
		});
		new Setting(contentEl).addButton(button => button.setButtonText(t('ownStatusSave')).setCta().onClick(save));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
