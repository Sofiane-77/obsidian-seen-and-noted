import type { Frontmatter } from './frontmatter';
import { normalize } from './text';

// Lines of "rating_details", one per criterion, in the words of the user:
// Screenplay · 4/5
export interface Criterion { name: string; rating: number }
export const CRITERIA_AVERAGE = ['suggest', 'auto', 'none'] as const;
export type CriteriaAverage = typeof CRITERIA_AVERAGE[number];
export const MOST_CRITERIA = 12;

const LINE = /^(.+?)\s*·\s*(\d(?:[.,]\d{1,3})?)\/5$/;
const linesOf = (value: unknown): unknown[] => Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value];
export const isSameCriterion = (a: string, b: string) => normalize(a).trim() === normalize(b).trim();
// The dot separates the name from the rating
export const criterionName = (text: string) => text.replace(/·/g, ' ').replace(/\s+/g, ' ').trim();

function parseLine(line: unknown): Criterion | null {
	const [, name = '', value = ''] = typeof line === 'string' ? LINE.exec(line.trim()) ?? [] : [];
	const rating = Number(value.replace(',', '.'));
	return name && rating >= 0.5 && rating <= 5 ? { name: name.trim(), rating } : null;
}

export const parseCriteria = (value: unknown): Criterion[] => linesOf(value).flatMap(line => parseLine(line) ?? []);

// Null takes the rating away. Lines written by hand that mean nothing here are kept.
export function criteriaProperty(value: unknown, name: string, rating: number | null, order: readonly string[]): string[] | undefined {
	const others = parseCriteria(value).filter(other => !isSameCriterion(other.name, name));
	const all = rating === null ? others : [...others, { name, rating }];
	const place = ({ name: one }: Criterion) => { const i = order.findIndex(other => isSameCriterion(other, one)); return i < 0 ? order.length : i; };
	const lines = [...all.sort((a, b) => place(a) - place(b)).map(one => `${one.name} · ${one.rating}/5`), ...linesOf(value).filter((line): line is string => typeof line === 'string' && parseLine(line) === null)];
	return lines.length > 0 ? lines : undefined;
}

// The rating already given under the new name stays
export function withCriterionRenamed(value: unknown, from: string, to: string): unknown[] {
	const isKnown = !isSameCriterion(from, to) && parseCriteria(value).some(({ name }) => isSameCriterion(name, to));
	return linesOf(value).map(line => { const one = parseLine(line); return one && !isKnown && isSameCriterion(one.name, from) ? `${to} · ${one.rating}/5` : line; });
}

export function criteriaAverage(all: readonly Criterion[]): number | null {
	return all.length === 0 ? null : all.reduce((total, { rating }) => total + rating, 0) / all.length;
}

// The ones of the user, then the ones this note has besides
export const criteriaOf = (names: readonly string[], all: readonly Criterion[]): string[] =>
	[...names, ...all.map(({ name }) => name).filter(name => !names.some(other => isSameCriterion(other, name)))];

export function joinCriteria(kept: Frontmatter, other: Frontmatter): string[] | null {
	const mine = parseCriteria(kept['rating_details']);
	const added = parseCriteria(other['rating_details']).filter(({ name }) => !mine.some(one => isSameCriterion(one.name, name)));
	return added.length === 0 ? null : [...linesOf(kept['rating_details']).filter((line): line is string => typeof line === 'string'), ...added.map(({ name, rating }) => `${name} · ${rating}/5`)];
}
