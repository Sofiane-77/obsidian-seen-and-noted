import { Modal, Setting } from 'obsidian';
import { FIELD_KINDS, foundFields, isFreeName, type FieldKind, type OwnField } from '../domain/fields';
import type { MediaType } from '../domain/media';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { buttonLine } from './components';

const PROPOSED = 12;
export const fieldLabel = ({ label, name }: Pick<OwnField, 'label' | 'name'>) => label || name;

// Which properties of the notes are on the sheet, in which order
export class FieldsModal extends Modal {
	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly onDone: () => void = () => {}) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('fields'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone();
	}

	private save(fields: OwnField[], focus = ''): void {
		this.plugin.settings.ownFields = fields;
		void this.plugin.saveSettings();
		this.render(focus);
	}

	private render(focus = ''): void {
		const { contentEl, plugin } = this;
		const { settings, library } = plugin;
		const fields = settings.ownFields;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('fieldsHelp') });
		const edit = (field: OwnField, before: OwnField | null) => new FieldModal(plugin, field, before, next => {
			if (!next) this.save(fields.filter(other => other !== before));
			else this.save(before ? fields.map(other => other === before ? next : other) : [...fields, next]);
		}).open();
		fields.forEach((field, i) => {
			const name = fieldLabel(field);
			const row = new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name)
				.setDesc([field.label && field.label !== field.name ? field.name : '', t(`fieldKind.${field.kind}`), field.type && t(field.type === 'Movie' ? 'movies' : 'shows')].filter(Boolean).join(' · '));
			row.addExtraButton(button => {
				button.setIcon('arrow-up').setTooltip(t('moveUp', { title: name })).setDisabled(i === 0).onClick(() => {
					const next = fields.filter(other => other !== field);
					next.splice(i - 1, 0, field);
					this.save(next, field.name);
				});
				button.extraSettingsEl.dataset['focus'] = field.name;
			});
			row.addExtraButton(button => button.setIcon('pencil').setTooltip(t('moodEdit', { name })).onClick(() => edit(field, field)));
			row.addExtraButton(button => button.setIcon('x').setTooltip(t('fieldRemove', { name })).onClick(() => this.save(fields.filter(other => other !== field))));
		});
		new Setting(contentEl).setClass('seen-and-noted-own-status-add').addButton(button => button.setButtonText(t('fieldAdd')).onClick(() => edit({ name: '', label: '', kind: 'text', options: [], type: '' }, null)));
		const notes = library.all().map(media => library.frontmatter(media));
		const found = foundFields(notes, settings.propertyNames, settings.formerNames).filter(({ name }) => !fields.some(field => field.name.toLowerCase() === name.toLowerCase()));
		if (found.length > 0) new Setting(contentEl).setHeading().setName(t('fieldsFound')).setDesc(t('fieldsFoundHelp'));
		for (const { name, count, kind, options } of found.slice(0, PROPOSED)) {
			new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name).setDesc(`${t(`fieldKind.${kind}`)} · ${t('count', { count })}`)
				.addButton(button => button.setButtonText(t('fieldShow')).onClick(() => this.save([...fields, { name, label: '', kind, options, type: '' }])));
		}
		if (focus) Array.from(contentEl.querySelectorAll<HTMLElement>('[data-focus]')).find(({ dataset }) => dataset['focus'] === focus)?.focus();
	}
}

class FieldModal extends Modal {
	private readonly field: OwnField;

	// onDone(null): taken off the sheet
	constructor(private readonly plugin: SeenAndNotedPlugin, field: OwnField, private readonly before: OwnField | null, private readonly onDone: (field: OwnField | null) => void) {
		super(plugin.app);
		this.field = { ...field, options: [...field.options] };
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(this.before ? t('moodEdit', { name: fieldLabel(this.before) }) : t('fieldAdd'));
		this.render();
		if (!this.before) window.setTimeout(() => this.contentEl.querySelector('input')?.focus());
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin, field, before } = this;
		const { settings } = plugin;
		contentEl.empty();
		let save: HTMLButtonElement | null = null;
		const isTaken = () => settings.ownFields.some(other => other !== before && other.name.toLowerCase() === field.name.trim().toLowerCase());
		const name = new Setting(contentEl).setName(t('fieldName'));
		const update = () => {
			const typed = field.name.trim();
			const problem = typed === '' ? '' : isTaken() ? t('moodTaken') : isFreeName(typed, settings.propertyNames) ? '' : t('fieldOurs');
			name.setDesc(problem || t('fieldNameHelp'));
			if (save) save.disabled = typed === '' || problem !== '';
		};
		const submit = () => {
			if (save?.disabled) return;
			this.onDone({ ...field, name: field.name.trim(), label: field.label.trim(), options: field.kind === 'choice' ? field.options : [] });
			this.close();
		};
		const onEnter = (input: HTMLInputElement) => input.addEventListener('keydown', event => {
			if (event.key !== 'Enter' || event.isComposing) return;
			event.preventDefault();
			submit();
		});
		name.addText(text => {
			text.setValue(field.name).setPlaceholder(t('fieldExample')).onChange(value => { field.name = value; update(); });
			text.inputEl.setAttribute('aria-label', t('fieldName'));
			onEnter(text.inputEl);
		});
		new Setting(contentEl).setName(t('fieldLabel')).setDesc(t('fieldLabelHelp')).addText(text => {
			text.setValue(field.label).onChange(value => { field.label = value; });
			text.inputEl.setAttribute('aria-label', t('fieldLabel'));
			onEnter(text.inputEl);
		});
		new Setting(contentEl).setName(t('fieldKind')).addDropdown(dropdown => {
			FIELD_KINDS.forEach(kind => { dropdown.addOption(kind, t(`fieldKind.${kind}`)); });
			dropdown.setValue(field.kind).onChange(value => {
				field.kind = value as FieldKind;
				options.settingEl.toggle(field.kind === 'choice');
			});
		});
		const options = new Setting(contentEl).setName(t('fieldOptions')).setDesc(t('fieldOptionsHelp')).addText(text => {
			text.setValue(field.options.join(', ')).setPlaceholder(t('fieldOptionsExample')).onChange(value => { field.options = Array.from(new Set(value.split(',').map(option => option.trim()).filter(Boolean))); });
			text.inputEl.setAttribute('aria-label', t('fieldOptions'));
			onEnter(text.inputEl);
		});
		options.settingEl.toggle(field.kind === 'choice');
		new Setting(contentEl).setName(t('fieldFor')).addDropdown(dropdown => dropdown.addOption('', t('fieldForAll')).addOption('Movie', t('movies')).addOption('Series', t('shows'))
			.setValue(field.type).onChange(value => { field.type = value as MediaType | ''; }));
		const line = buttonLine(contentEl);
		if (before) line.addButton(button => button.setButtonText(t('fieldRemoveShort')).onClick(() => {
			this.onDone(null);
			this.close();
		}));
		line.addButton(button => {
			button.setButtonText(t('ownStatusSave')).setCta().onClick(submit);
			save = button.buttonEl;
		});
		update();
	}
}
