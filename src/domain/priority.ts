import type { OwnField } from './fields';
import { normalize } from './text';

// A field like the others, ready in one click: it is sorted, grouped, filtered and changed like them
const NAMES = ['priority', 'priorite'];
const LEVELS = [['high', 'haute', 'elevee', 'haut', 'urgent', 'urgente', '1'], ['medium', 'moyenne', 'moyen', 'normal', 'normale', '2'], ['low', 'basse', 'faible', 'bas', '3']];
const plain = (text: string) => normalize(text).trim();

export const isPriority = ({ name, was = [] }: Pick<OwnField, 'name' | 'was'>): boolean => [name, ...was].some(one => NAMES.includes(plain(one)));

export const priorityField = (label: string, levels: string[], name = 'priority'): OwnField => ({ name, label, kind: 'choice', options: levels, type: '' });

// "High" of another plugin, in the words of the user. With other choices than three, only the same word.
export function priorityWord(options: readonly string[], text: string): string {
	const same = options.find(option => plain(option) === plain(text));
	if (same) return same;
	const level = LEVELS.findIndex(words => words.includes(plain(text)));
	const isUsual = options.length === LEVELS.length && options.every((option, i) => LEVELS[i]?.includes(plain(option)));
	return (isUsual ? options[level] : undefined) ?? text;
}
