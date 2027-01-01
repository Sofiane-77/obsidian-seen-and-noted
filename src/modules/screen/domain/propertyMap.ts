import { toList, type Frontmatter } from './frontmatter';
import { inOrder } from './inOrder';

// The names a note gives to its properties and the way it writes lists, whatever the note is about

export interface Property {
	name: string;
	french: string;
	// Without it a feature stops working: it can be renamed, not removed
	isRequired?: boolean;
	list?: 'names' | 'people';
}

export interface PropertyTable {
	properties: Property[];
	// How a new note is written when the user did not choose
	usualOrder: string[];
}

// Obsidian gives these a meaning
const RESERVED = ['tags', 'aliases', 'cssclasses', 'position'];

export const LIST_FORMATS = ['text', 'list', 'links'] as const;
export type ListFormat = typeof LIST_FORMATS[number];

export type NameProblem = 'invalid' | 'taken';

export interface PropertyOptions {
	// Empty: the usual order
	propertyOrder: string[];
	propertyNames: Record<string, string>;
	// Names chosen before, still used by some notes
	formerNames: Record<string, string[]>;
	hiddenProperties: string[];
	listFormat: ListFormat;
}

export function formatList(value: unknown, format: ListFormat, kind?: Property['list']): unknown {
	const items = toList(value);
	if (format === 'text') return items.join(', ');
	return format === 'links' && kind === 'people' ? items.map(item => `[[${item}]]`) : items;
}

const isLink = (item: unknown) => typeof item === 'string' && item.startsWith('[[');

export function renameKeys(frontmatter: Frontmatter, names: [string, string][]): void {
	const renamed = new Map(names);
	const entries = Object.entries(frontmatter);
	// Written again one by one: the order of the properties stays the same
	for (const [name] of entries) delete frontmatter[name];
	for (const [name, value] of entries) frontmatter[renamed.get(name) ?? name] = value;
}

// Written again one by one, the ones that are not in the list at the end
export function sortKeys(frontmatter: Frontmatter, keys: readonly string[]): void {
	const entries = Object.entries(frontmatter);
	const place = (name: string) => { const i = keys.indexOf(name); return i < 0 ? keys.length : i; };
	for (const [name] of entries) delete frontmatter[name];
	for (const [name, value] of entries.sort(([a], [b]) => place(a) - place(b))) frontmatter[name] = value;
}

// The visible ones in their new order. The hidden ones keep their place.
export function withMoved(order: readonly string[], shown: readonly string[]): string[] {
	const left = [...shown];
	return order.map(name => shown.includes(name) ? left.shift() ?? name : name);
}

export class PropertyMap {
	private readonly byName: Map<string, Property>;

	constructor(private readonly options: PropertyOptions, private readonly table: PropertyTable) {
		this.byName = new Map(table.properties.map(property => [property.name, property]));
	}

	// The name for new notes
	name(name: string): string {
		return this.options.propertyNames[name] || name;
	}

	isHidden(name: string): boolean {
		return this.options.hiddenProperties.includes(name) && !this.byName.get(name)?.isRequired;
	}

	// The name in this note: the chosen one, else the one it was written with
	private keyIn(raw: Frontmatter, name: string): string | null {
		return [this.name(name), name, ...(this.options.formerNames[name] ?? [])].find(key => key in raw) ?? null;
	}

	// One property, without reading the others
	value(raw: Frontmatter, name: string): unknown {
		const key = this.keyIn(raw, name);
		return key === null ? undefined : raw[key];
	}

	read(raw: Frontmatter): Frontmatter {
		const result = { ...raw };
		for (const { name } of this.table.properties) {
			const key = this.keyIn(raw, name);
			if (key !== null) result[name] = raw[key];
		}
		return result;
	}

	// Only the names of the plugin, without the ones they have in the note
	readOnly(raw: Frontmatter): Frontmatter {
		const result = this.read(raw);
		for (const { name } of this.table.properties) {
			const key = this.keyIn(raw, name);
			if (key !== null && key !== name) delete result[key];
		}
		return result;
	}

	// A note keeps its own names and its own way to write lists
	write(raw: Frontmatter, changes: Frontmatter): Frontmatter {
		const result: Frontmatter = {};
		for (const [name, value] of Object.entries(changes)) {
			const key = this.keyIn(raw, name);
			if (key === null && this.isHidden(name)) continue;
			result[key ?? this.name(name)] = this.byName.get(name)?.list ? formatList(value, this.formatOf(key === null ? undefined : raw[key]), this.byName.get(name)?.list) : value;
		}
		return result;
	}

	private formatOf(value: unknown): ListFormat {
		if (Array.isArray(value) && value.length > 0) return value.some(isLink) ? 'links' : 'list';
		return typeof value === 'string' && value.trim() ? 'text' : this.options.listFormat;
	}

	// The properties of a note, in the order of the user. null: they are already, or no order was chosen.
	order(raw: Frontmatter): string[] | null {
		if (this.options.propertyOrder.length === 0) return null;
		const known = inOrder(this.table.usualOrder, this.options.propertyOrder).flatMap(name => (this.byName.has(name) ? this.keyIn(raw, name) : name in raw ? name : null) ?? []);
		const keys = [...known, ...Object.keys(raw).filter(name => !known.includes(name))];
		return Object.keys(raw).every((name, i) => name === keys[i]) ? null : keys;
	}

	// Gives an existing note the chosen names and lists
	convert(raw: Frontmatter): { names: [string, string][]; lists: Frontmatter } {
		const names: [string, string][] = [];
		const lists: Frontmatter = {};
		for (const { name, list } of this.table.properties) {
			const key = this.keyIn(raw, name);
			if (key === null) continue;
			if (key !== this.name(name)) names.push([key, this.name(name)]);
			if (!list || toList(raw[key]).length === 0) continue;
			const value = formatList(raw[key], this.options.listFormat, list);
			if (JSON.stringify(value) !== JSON.stringify(raw[key])) lists[this.name(name)] = value;
		}
		return { names, lists };
	}

	// Whether a property can take this name
	checkName(name: string, value: string): NameProblem | null {
		if (!value || value === name) return null;
		if (/[\n\r[\]{}#^|"\\]/.test(value) || value.length > 60) return 'invalid';
		const same = (other: string | undefined) => other?.toLowerCase() === value.toLowerCase();
		const isTaken = RESERVED.some(same) || this.table.properties.some(property => property.name !== name &&
			(same(property.name) || same(this.options.propertyNames[property.name]) || (this.options.formerNames[property.name] ?? []).some(same)));
		return isTaken ? 'taken' : null;
	}
}
