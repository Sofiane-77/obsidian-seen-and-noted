import { normalize } from './text';
import { parseDate } from './dates';
import { isYes, type MediaType } from './media';
import { toList, toNumber, toText, type Frontmatter } from './frontmatter';
import { PROPERTIES } from './noteProperties';

// Properties of the user, shown on the sheet. The note stays the only place where they are written.
export const FIELD_KINDS = ['text', 'number', 'yes', 'choice', 'list', 'date'] as const;
export type FieldKind = typeof FIELD_KINDS[number];
export interface OwnField {
	// The property, as it is in the notes
	name: string;
	// What the sheet says. Empty: the name of the property
	label: string;
	kind: FieldKind;
	// Of a choice
	options: string[];
	type: MediaType | '';
	// Its earlier names: what an import calls that way is still this field
	was?: string[];
}

const RESERVED = ['position', 'cssclasses', 'aliases', 'tags', 'seen-and-noted'];
const OURS = new Set(PROPERTIES.map(({ name }) => name.toLowerCase()));

// Ours have their own place on the sheet, and a word the user chose for one of them is ours too
export function isFreeName(name: string, renamed: Record<string, string> = {}): boolean {
	const wanted = name.trim().toLowerCase();
	return wanted !== '' && !OURS.has(wanted) && !RESERVED.includes(wanted) && !Object.values(renamed).some(other => other.toLowerCase() === wanted);
}

export const ownProperties = (properties: Frontmatter): Frontmatter => Object.fromEntries(Object.entries(properties).filter(([name]) => isFreeName(name)));

export function cleanFields(saved: unknown): OwnField[] {
	if (!Array.isArray(saved)) return [];
	return saved.flatMap(value => {
		const { name, label, kind, options, type, was } = (value ?? {}) as Partial<Record<keyof OwnField, unknown>>;
		if (typeof name !== 'string' || !isFreeName(name)) return [];
		const earlier = Array.isArray(was) ? was.filter((item): item is string => typeof item === 'string') : [];
		return [{
			name, label: typeof label === 'string' ? label : '', kind: FIELD_KINDS.find(one => one === kind) ?? 'text',
			options: Array.isArray(options) ? options.filter((item): item is string => typeof item === 'string') : [], type: type === 'Movie' || type === 'Series' ? type : '',
			...(earlier.length > 0 && { was: earlier }),
		}];
	});
}

export const fieldRenamed = (before: OwnField, next: OwnField): OwnField => ({ ...next, was: Array.from(new Set([...before.was ?? [], before.name])).filter(name => name !== next.name) });

// The parts of a field that were changed, as they were. One changed again since then keeps its newer value.
export function fieldTakenBack(field: OwnField, before: OwnField, after: OwnField): OwnField {
	const same = (key: 'label' | 'kind' | 'options' | 'type') => JSON.stringify(field[key]) === JSON.stringify(after[key]);
	return { ...field, ...(same('label') && { label: before.label }), ...(same('kind') && { kind: before.kind }), ...(same('options') && { options: before.options }), ...(same('type') && { type: before.type }) };
}

export function fieldRenamedBack({ was = [], ...field }: OwnField, name: string): OwnField {
	const earlier = was.filter(other => other !== name);
	return { ...field, name, ...(earlier.length > 0 && { was: earlier }) };
}

export type FieldValue = string | number | boolean | string[] | null;

// What the note says, in the shape of the field. Undefined: it says something the field cannot hold, better left alone.
export function readField(kind: FieldKind, value: unknown): FieldValue | undefined {
	if (value === undefined || value === null || value === '') return kind === 'list' ? [] : null;
	if (typeof value === 'object' && !Array.isArray(value)) return undefined;
	const isList = Array.isArray(value);
	if (isList && value.some(item => typeof item === 'object')) return undefined;
	switch (kind) {
		case 'list': return toList(value);
		case 'yes': return typeof value === 'boolean' ? value : isYes(value) ? true : /^(?:false|no|non|0)$/i.test(toText(value)) ? false : undefined;
		case 'number': return typeof value === 'number' ? value : isList || !/^\s*-?\d+(?:[.,]\d+)?\s*$/.test(toText(value)) ? undefined : toNumber(value) ?? undefined;
		case 'date': return isList ? undefined : parseDate(value) ?? undefined;
		default: return isList ? value.length <= 1 ? toText(value[0]) || null : undefined : toText(value) || null;
	}
}

// Undefined takes the property away: an empty one says nothing
export function writeField(value: FieldValue): unknown {
	if (value === null || value === '' || (Array.isArray(value) && value.length === 0)) return undefined;
	return value;
}

export function guessKind(values: readonly unknown[]): { kind: FieldKind; options: string[] } {
	const known = values.filter(value => value !== null && value !== undefined && value !== '');
	const all = (test: (value: unknown) => boolean) => known.length > 0 && known.every(test);
	if (all(value => typeof value === 'boolean')) return { kind: 'yes', options: [] };
	if (all(value => typeof value === 'number')) return { kind: 'number', options: [] };
	if (all(Array.isArray)) return { kind: 'list', options: [] };
	if (all(value => typeof value === 'string' && parseDate(value) !== null)) return { kind: 'date', options: [] };
	const texts = known.map(toText);
	const different = Array.from(new Set(texts));
	// Few words used again and again
	return known.length >= 4 && different.length <= 8 && different.length * 2 <= known.length && different.every(text => text !== '' && text.length <= 30)
		? { kind: 'choice', options: different.sort((a, b) => a.localeCompare(b)) } : { kind: 'text', options: [] };
}

// The properties these notes have and that are not ours, the most used first
export function foundFields(notes: readonly Frontmatter[], renamed: Record<string, string>, former: Record<string, string[]>): { name: string; count: number; kind: FieldKind; options: string[] }[] {
	const values = new Map<string, unknown[]>();
	const old = new Set(Object.values(former).flat().map(name => name.toLowerCase()));
	for (const note of notes) for (const [name, value] of Object.entries(note)) {
		if (!isFreeName(name, renamed) || old.has(name.toLowerCase()) || (typeof value === 'object' && value !== null && !Array.isArray(value))) continue;
		values.set(name, [...values.get(name) ?? [], value]);
	}
	return Array.from(values, ([name, all]) => ({ name, count: all.length, ...guessKind(all) })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// A sort or a grouping by a field: "field:priority"
export type FieldKey = `field:${string}`;
export const fieldKey = (name: string): FieldKey => `field:${name}`;
export const isFieldKey = (value: unknown): value is FieldKey => typeof value === 'string' && value.startsWith('field:');
export function fieldOf(key: string, fields: readonly OwnField[]): OwnField | undefined {
	const name = key.slice('field:'.length);
	return fields.find(field => field.name === name) ?? fields.find(({ was = [] }) => was.includes(name));
}
// The biggest number and the latest day first, the first choice first
export const startsDown = ({ kind }: OwnField) => kind === 'number' || kind === 'date';
const sameText = (a: string, b: string) => normalize(a).trim() === normalize(b).trim();
const placeOf = ({ options }: OwnField, value: string) => { const i = options.findIndex(option => sameText(option, value)); return i < 0 ? options.length : i; };

export function sortValue(field: OwnField, own: Frontmatter = {}): string | number | null {
	const value = readField(field.kind, own[field.name]);
	if (field.kind === 'yes') return value === true ? 0 : 1;
	if (value === undefined || value === null || typeof value === 'boolean') return null;
	if (Array.isArray(value)) return value.length > 0 ? normalize(value.join(' ')) : null;
	return typeof value === 'number' ? value : field.kind === 'choice' ? placeOf(field, value) : normalize(value);
}

// A list has no group of its own: a title would be in several
export const canGroup = ({ kind }: OwnField) => kind !== 'list';
export function groupValue(field: OwnField, own: Frontmatter = {}): string | number | null {
	const value = readField(field.kind, own[field.name]);
	if (field.kind === 'yes') return value === true ? 'yes' : 'no';
	if (value === undefined || value === null || typeof value === 'boolean' || Array.isArray(value)) return null;
	if (typeof value === 'number') return value;
	if (field.kind === 'date') return Number(value.slice(0, 4));
	return field.options.find(option => field.kind === 'choice' && sameText(option, value)) ?? value;
}
export function compareGroups(field: OwnField, a: string, b: string): number {
	if (field.kind === 'yes') return a === b ? 0 : a === 'yes' ? -1 : 1;
	return (field.kind === 'choice' ? placeOf(field, a) - placeOf(field, b) : 0) || a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

// Same number of choices and a new word where another one was: it was renamed
export function renamedOptions(before: readonly string[], after: readonly string[]): [string, string][] {
	if (before.length !== after.length) return [];
	return before.flatMap((old, i): [string, string][] => { const next = after[i] ?? ''; return !next || after.includes(old) || before.includes(next) ? [] : [[old, next]]; });
}

export function withRenamedOptions(value: unknown, renames: readonly (readonly [string, string])[]): unknown {
	if (Array.isArray(value)) return value.map(item => withRenamedOptions(item, renames));
	if (typeof value !== 'string' && typeof value !== 'number') return value;
	return renames.find(([from]) => sameText(from, String(value)))?.[1] ?? value;
}
