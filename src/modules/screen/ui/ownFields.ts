import { Setting } from 'obsidian';
import { readField, writeField, type FieldValue, type OwnField } from '../domain/fields';
import { type Media } from '../domain/media';
import { toList, toText } from '../domain/frontmatter';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { section } from './components';
import { fieldLabel } from './fieldsModal';

export const fieldsOf = (plugin: ScreenModule, media: Media): OwnField[] =>
	plugin.shows('ownFields') ? plugin.settings.ownFields.filter(({ type }) => type === '' || type === media.type) : [];

// The properties the user chose, seen and changed like the rest of the sheet
export function renderOwnFields(parent: HTMLElement, plugin: ScreenModule, media: Media): void {
	const active = parent.contains(activeDocument.activeElement) ? activeDocument.activeElement as HTMLElement : null;
	const focus = active?.dataset['field'];
	const typed = active?.instanceOf(HTMLInputElement) && active.type !== 'checkbox' ? active.value : null;
	parent.empty();
	const fields = fieldsOf(plugin, media);
	if (fields.length === 0) return;
	const properties = plugin.library.notes.frontmatter(media);
	const element = section(parent, t('block.fields'));
	element.addClass('seen-and-noted-fields');
	const rows = element.createDiv({ cls: 'seen-and-noted-columns-2' });
	for (const field of fields) {
		const setting = new Setting(rows).setName(fieldLabel(field));
		const value = readField(field.kind, properties[field.name]);
		if (value === undefined) {
			const raw = properties[field.name];
			setting.setDesc(t('fieldOther')).controlEl.createSpan({ text: typeof raw === 'object' ? JSON.stringify(raw) : toText(raw) });
			continue;
		}
		const save = (next: FieldValue) => void plugin.run(() => plugin.userFields.setField(media, field, writeField(next)));
		renderControl(setting, field, value, save);
	}
	if (!focus) return;
	const same = Array.from(parent.querySelectorAll<HTMLElement>('[data-field]')).find(({ dataset }) => dataset['field'] === focus);
	if (same?.instanceOf(HTMLInputElement) && typed !== null && same.type !== 'checkbox') same.value = typed;
	same?.focus();
}

// A value for one title, or for several
export function renderControl(setting: Setting, field: OwnField, value: FieldValue, save: (value: FieldValue) => void): void {
	const { kind, name, options } = field;
	const key = `own-${name}`;
	const label = fieldLabel(field);
	if (kind === 'yes') {
		setting.addToggle(toggle => {
			toggle.setValue(value === true).onChange(isOn => save(isOn));
			toggle.toggleEl.setAttribute('aria-label', label);
		});
		return;
	}
	if (kind === 'choice') {
		setting.addDropdown(dropdown => {
			const current = toText(value);
			dropdown.addOption('', '—');
			// The note keeps a word that is no longer proposed
			Array.from(new Set([...options, ...(current ? [current] : [])])).forEach(option => { dropdown.addOption(option, option); });
			dropdown.setValue(current).onChange(next => save(next));
			dropdown.selectEl.dataset['field'] = key;
			dropdown.selectEl.setAttribute('aria-label', label);
		});
		return;
	}
	const shown = Array.isArray(value) ? value.join(', ') : value === null ? '' : String(value);
	const input = setting.controlEl.createEl('input', { type: kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text', value: shown, attr: { 'aria-label': label, 'data-field': key, ...(kind === 'number' ? { step: 'any' } : {}), ...(kind === 'list' ? { placeholder: t('fieldListExample') } : {}) } });
	const store = () => {
		// Half a date or a number that is not one
		if (input.validity.badInput || input.value === shown) return;
		const text = input.value.trim();
		save(kind === 'list' ? toList(text) : text === '' ? null : kind === 'number' ? Number(text) : text);
	};
	// A date typed by hand is not whole before the user leaves it
	if (kind !== 'date') input.addEventListener('change', store);
	else input.addEventListener('blur', () => { if (input.isConnected) store(); });
	input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) input.blur(); });
}
