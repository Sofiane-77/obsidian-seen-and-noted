import { parseDate } from './dates';
import { isYes, toList, toNumber, toText, type Frontmatter, type MediaType } from './media';
import { PROPERTIES } from './propertyMap';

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
}

const RESERVED = ['position', 'cssclasses', 'aliases', 'tags', 'seen-and-noted'];
const OURS = new Set(PROPERTIES.map(({ name }) => name.toLowerCase()));

// Ours have their own place on the sheet, and a word the user chose for one of them is ours too
export function isFreeName(name: string, renamed: Record<string, string> = {}): boolean {
	const wanted = name.trim().toLowerCase();
	return wanted !== '' && !OURS.has(wanted) && !RESERVED.includes(wanted) && !Object.values(renamed).some(other => other.toLowerCase() === wanted);
}

export function cleanFields(saved: unknown): OwnField[] {
	if (!Array.isArray(saved)) return [];
	return saved.flatMap(value => {
		const { name, label, kind, options, type } = (value ?? {}) as Partial<Record<keyof OwnField, unknown>>;
		if (typeof name !== 'string' || !isFreeName(name)) return [];
		return [{
			name, label: typeof label === 'string' ? label : '', kind: FIELD_KINDS.find(one => one === kind) ?? 'text',
			options: Array.isArray(options) ? options.filter((item): item is string => typeof item === 'string') : [], type: type === 'Movie' || type === 'Series' ? type : '',
		}];
	});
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
