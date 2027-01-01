import { parseDate } from './dates';

// What a property of a note can hold, typed by hand or by a plugin, and how it is read
export type Frontmatter = Record<string, unknown>;

export function toText(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	return typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

export function toNumber(value: unknown): number | null {
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	if (typeof value !== 'string') return null;
	const match = /^\s*(-?\d+(?:[.,]\d+)?)/.exec(value);
	return match?.[1] ? Number(match[1].replace(',', '.')) : null;
}

// "[[Al Pacino]]" and "[[People/Al Pacino|Al Pacino]]" are Al Pacino
const unlink = (item: string) => item.trim().replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, '$1').trim();

// Accepts both real lists and "a, b, c"
export function toList(value: unknown): string[] {
	const items = Array.isArray(value) ? value.map(toText) : toText(value).split(',');
	return Array.from(new Set(items.map(unlink).filter(Boolean)));
}

export function toDates(value: unknown): string[] {
	const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [value];
	const dates = items.map(parseDate).filter((date): date is string => date !== null);
	return Array.from(new Set(dates)).sort();
}

export function toTags(value: unknown): string[] {
	const items = Array.isArray(value) ? value.map(toText) : toText(value).split(/[,\s]+/);
	return items.map(tag => tag.trim().replace(/^#/, '')).filter(Boolean);
}
