import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { FIELD_KINDS, foundFields, isFreeName, readField, renamedOptions, type FieldKind, type OwnField } from '../domain/fields';
import { fieldFor, type ImportedField } from '../domain/importedFields';
import type { MediaType } from '../domain/media';
import { normalize } from '../domain/text';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';

const PROPOSED = 12;
export const fieldLabel = ({ label, name }: Pick<OwnField, 'label' | 'name'>) => label || name;

// Which properties of the notes are on the sheet, in which order
export class FieldsModal extends ModuleModal {
	private imported: ImportedField[] | null = null;
	private isAllShown = false;
	// Obsidian reads the notes again a little later
	private readonly renamed = new Set<string>();

	constructor(private readonly plugin: ScreenModule, private readonly onDone: () => void = () => {}) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('fields'));
		this.render();
		void this.plugin.userFields.importedFields().then(found => {
			this.imported = found;
			if (this.contentEl.isConnected && found.length > 0) this.render((this.contentEl.doc.activeElement as HTMLElement | null)?.dataset['focus'] ?? '');
		}).catch(() => {});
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
		const edit = (field: OwnField, before: OwnField | null) => new FieldModal(plugin, field, before, (next, renames) => {
			if (!next) return this.save(fields.filter(other => other !== before));
			const put = () => this.save(before ? fields.map(other => other === before ? next : other) : [...fields, next]);
			if (!before || (before.name === next.name && renames.length === 0)) put();
			else void plugin.run(async () => {
				await plugin.userFields.changeField(before, next, renames);
				if (before.name !== next.name && settings.ownFields.some(({ name }) => name === next.name)) this.renamed.add(before.name);
				this.render(next.name);
			});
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
		const notes = library.all().map(media => library.notes.frontmatter(media));
		const found = foundFields(notes, settings.propertyNames, settings.formerNames).filter(({ name }) => !fields.some(field => field.name.toLowerCase() === name.toLowerCase()) && !this.renamed.has(name));
		if (found.length > 0) new Setting(contentEl).setHeading().setName(t('fieldsFound')).setDesc(t('fieldsFoundHelp'));
		for (const { name, count, kind, options } of found.slice(0, PROPOSED)) {
			new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name).setDesc(`${t(`fieldKind.${kind}`)} · ${t('count', { count })}`)
				.addButton(button => button.setButtonText(t('fieldShow')).onClick(() => this.save([...fields, { name, label: '', kind, options, type: '' }])));
		}
		this.renderImported(contentEl.createDiv(), found);
		if (focus) Array.from(contentEl.querySelectorAll<HTMLElement>('[data-focus]')).find(({ dataset }) => dataset['focus'] === focus)?.focus();
	}

	// What the imports kept in the folded block of the notes
	private renderImported(parent: HTMLElement, known: ReturnType<typeof foundFields>): void {
		const { plugin } = this;
		const { settings } = plugin;
		const all = (this.imported ?? []).map(found => ({ found, ...fieldFor(found, settings.ownFields, known, settings.propertyNames) }))
			.map(line => ({ ...line, count: plugin.userFields.fillable(line.field, line.found).length })).filter(({ count }) => count > 0);
		if (all.length === 0) return;
		new Setting(parent).setHeading().setName(t('fieldsImported')).setDesc(t('fieldsImportedHelp'));
		for (const { found, field, isNew, count } of all.slice(0, this.isAllShown ? all.length : PROPOSED)) {
			new Setting(parent).setClass('seen-and-noted-own-status').setName(found.name).setDesc([t(`fieldKind.${field.kind}`), t('count', { count }), found.from.join(', ')].join(' · '))
				.addButton(button => button.setButtonText(t(isNew ? 'fieldShow' : 'fieldFill')).onClick(async () => {
					button.setDisabled(true);
					await plugin.run(() => plugin.userFields.fillField(field, found, isNew));
					// Obsidian reads the notes again a little later
					if (settings.ownFields.some(({ name }) => name === field.name)) this.imported = (this.imported ?? []).filter(other => other !== found);
					this.render(field.name);
				}));
		}
		if (!this.isAllShown && all.length > PROPOSED) parent.createEl('button', { cls: 'seen-and-noted-link', text: t('fieldsAll', { count: all.length - PROPOSED }), attr: { type: 'button' } }).addEventListener('click', () => { this.isAllShown = true; this.render(); });
	}
}

class FieldModal extends ModuleModal {
	private readonly field: OwnField;
	private followsNotes = true;

	// onDone(null): taken off the sheet
	constructor(private readonly plugin: ScreenModule, field: OwnField, private readonly before: OwnField | null, private readonly onDone: (field: OwnField | null, renames: [string, string][]) => void) {
		super(plugin);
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

	// Only the ones some notes have
	private renames(): { pair: [string, string]; count: number }[] {
		const { before, field, plugin } = this;
		if (!before || before.kind !== 'choice' || field.kind !== 'choice') return [];
		return renamedOptions(before.options, field.options).map(pair => ({
			pair, count: plugin.library.all().filter(({ own }) => { const value = readField('choice', own?.[before.name]); return typeof value === 'string' && normalize(value) === normalize(pair[0]); }).length,
		})).filter(({ count }) => count > 0);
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
			name.setDesc(problem || t(before && typed !== before.name ? 'fieldRenamed' : 'fieldNameHelp'));
			if (save) save.disabled = typed === '' || problem !== '';
		};
		const submit = () => {
			if (save?.disabled) return;
			const renames = this.followsNotes ? this.renames().map(({ pair }) => pair) : [];
			this.onDone({ ...field, name: field.name.trim(), label: field.label.trim(), options: field.kind === 'choice' ? field.options : [] }, renames);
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
				showRenames();
			});
		});
		const options = new Setting(contentEl).setName(t('fieldOptions')).setDesc(t('fieldOptionsHelp')).addText(text => {
			text.setValue(field.options.join(', ')).setPlaceholder(t('fieldOptionsExample')).onChange(value => { field.options = Array.from(new Set(value.split(',').map(option => option.trim()).filter(Boolean))); showRenames(); });
			text.inputEl.setAttribute('aria-label', t('fieldOptions'));
			onEnter(text.inputEl);
		});
		options.settingEl.toggle(field.kind === 'choice');
		// A choice that was renamed is in the notes too
		const renamed = new Setting(contentEl).setName(t('fieldOptionsRenamed')).addToggle(toggle => toggle.setValue(this.followsNotes).onChange(value => { this.followsNotes = value; }));
		const showRenames = () => {
			const renames = this.renames();
			renamed.settingEl.toggle(renames.length > 0);
			renamed.setDesc(renames.map(({ pair, count }) => `${pair.join(' → ')} · ${t('count', { count })}`).join(' · '));
		};
		showRenames();
		new Setting(contentEl).setName(t('fieldFor')).addDropdown(dropdown => dropdown.addOption('', t('fieldForAll')).addOption('Movie', t('movies')).addOption('Series', t('shows'))
			.setValue(field.type).onChange(value => { field.type = value as MediaType | ''; }));
		const line = buttonLine(contentEl);
		if (before) line.addButton(button => button.setButtonText(t('fieldRemoveShort')).onClick(() => {
			this.onDone(null, []);
			this.close();
		}));
		line.addButton(button => {
			button.setButtonText(t('ownStatusSave')).setCta().onClick(submit);
			save = button.buttonEl;
		});
		update();
	}
}
