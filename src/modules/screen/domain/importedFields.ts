import { guessKind, isFreeName, readField, type FieldKind, type FieldValue, type OwnField } from './fields';
import type { Kept } from './kept';
import { normalize } from './text';

// What an import left in the folded blocks, field by field, to put it on the sheet.
export interface ImportedField {
	name: string;
	from: string[];
	kind: FieldKind;
	options: string[];
	// By path of the note
	values: Map<string, string>;
}

const keyOf = (name: string) => normalize(name).trim();
const NUMBER = /^-?\d+(?:[.,]\d+)?$/;

function kindOf(texts: string[], isList: boolean): { kind: FieldKind; options: string[] } {
	if (isList) return { kind: 'list', options: [] };
	if (texts.every(text => text === '✓')) return { kind: 'yes', options: [] };
	if (texts.every(text => NUMBER.test(text))) return { kind: 'number', options: [] };
	return guessKind(texts);
}

// isList: tags. Elsewhere a comma can be part of a sentence.
export function importedFields(notes: readonly { path: string; blocks: readonly Pick<Kept, 'from' | 'fields'>[] }[], isList: (name: string) => boolean): ImportedField[] {
	const found = new Map<string, { name: string; from: Set<string>; values: Map<string, string> }>();
	for (const { path, blocks } of notes) for (const { from, fields } of blocks) for (const [name, value] of fields) {
		if (!value.trim()) continue;
		const key = keyOf(name);
		const field = found.get(key) ?? { name, from: new Set<string>(), values: new Map<string, string>() };
		field.from.add(from);
		// Two sources: the first one said it
		if (!field.values.has(path)) field.values.set(path, value.trim());
		found.set(key, field);
	}
	return Array.from(found.values(), ({ name, from, values }) => ({ name, from: Array.from(from), values, ...kindOf(Array.from(values.values()), isList(name)) }))
		.sort((a, b) => b.values.size - a.values.size || a.name.localeCompare(b.name));
}

// Undefined: this field cannot hold it
export function importedValue(kind: FieldKind, text: string): FieldValue | undefined {
	return readField(kind, kind === 'yes' && text === '✓' ? true : text);
}

// The property it goes in: the one of the user when there is one with this name, else a new one
export function fieldFor(found: ImportedField, own: readonly OwnField[], known: readonly { name: string; kind: FieldKind; options: string[] }[], renamed: Record<string, string>): { field: OwnField; isNew: boolean } {
	const key = keyOf(found.name);
	const mine = own.find(({ name, label }) => keyOf(name) === key || keyOf(label) === key) ?? own.find(({ was = [] }) => was.some(name => keyOf(name) === key));
	if (mine) return { field: mine, isNew: false };
	const same = known.find(({ name }) => keyOf(name) === key);
	if (same) return { field: { name: same.name, label: '', kind: same.kind, options: same.options, type: '' }, isNew: true };
	// "tags" belongs to Obsidian
	const name = isFreeName(found.name, renamed) ? found.name : `${found.name} (${found.from[0] ?? ''})`;
	const kept = own.find(other => keyOf(other.name) === keyOf(name));
	if (kept) return { field: kept, isNew: false };
	return { field: { name, label: '', kind: found.kind, options: found.options, type: '' }, isNew: true };
}
