import type { OwnField } from './fields';
import type { MediaType } from './media';
import type { Frontmatter } from './frontmatter';

// What was changed, kept in a file of the plugin: the way back outlives Obsidian.
interface Changed { before: Frontmatter; after: Frontmatter }
// JSON forgets a property that is undefined: the ones a change removed are written apart
export type Packed<T extends Changed> = T & { removed?: string[] };

export function packEntry<T extends Changed>(entry: T): Packed<T> {
	const removed = Object.keys(entry.after).filter(name => entry.after[name] === undefined);
	return removed.length > 0 ? { ...entry, removed } : entry;
}

export function unpackEntry<T extends Changed>({ removed, ...entry }: Packed<T>): T {
	const back = entry as unknown as T;
	return Array.isArray(removed) ? { ...back, after: { ...back.after, ...Object.fromEntries(removed.map(name => [name, undefined])) } } : back;
}

// A field or a criterion of the settings, with its notes. from: '' when it was not there
// before, after: a field as it was and as it was made, to take back all that was changed
export interface SettingStep { kind: 'setting'; what: 'field' | 'criterion'; from: string; to: string; options?: string[]; renames?: [string, string][]; before?: OwnField; after?: OwnField }

export type Step<T extends Changed = Changed & { path: string }> =
	// daily: the lines written in the daily note with it
	| { kind: 'note'; entry: Packed<T>; daily?: Packed<T>[] }
	// mark: what the note looked like, to tell whether something was written in it since
	| { kind: 'added'; path: string; mark: string; daily?: Packed<T>[] }
	| { kind: 'deleted'; path: string; content: string; ctime: number; mtime: number }
	| { kind: 'refused'; type: MediaType; id: number }
	| SettingStep
	| { kind: 'merge'; at: number };

export interface HistoryItem<T extends Changed = Changed & { path: string }> {
	id: string;
	at: number;
	label: string;
	// The title alone, and what to say once it is undone
	name?: string;
	undone?: string;
	path?: string;
	// None: it can only be undone until Obsidian is closed
	steps: Step<T>[];
	// "late": it was tried, the note says something else since then
	state?: 'undone' | 'late';
}

export const HISTORY_SIZES = [50, 200, 1000] as const;

// Not a secret, only a way to compare two texts without keeping them
export function markOf(text: string): string {
	let hash = 2166136261;
	for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
	return `${text.length}-${(hash >>> 0).toString(36)}`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function isStep(value: unknown): boolean {
	if (!isObject(value)) return false;
	const { kind, entry, path, content, mark, id, at, from, to } = value;
	if (kind === 'setting') return typeof from === 'string' && typeof to === 'string';
	if (kind === 'note') return isObject(entry) && typeof entry['path'] === 'string' && isObject(entry['before']) && isObject(entry['after']);
	if (kind === 'added') return typeof path === 'string' && typeof mark === 'string';
	if (kind === 'deleted') return typeof path === 'string' && typeof content === 'string';
	return kind === 'refused' ? typeof id === 'number' : kind === 'merge' && typeof at === 'number';
}

// Oldest first. A line that cannot be read is left out, not the whole file.
export function readHistory<T extends Changed & { path: string }>(saved: unknown): HistoryItem<T>[] {
	const items: unknown = isObject(saved) ? saved['items'] : null;
	if (!Array.isArray(items)) return [];
	return items.filter((item: unknown): item is HistoryItem<T> => isObject(item) && typeof item['id'] === 'string' && typeof item['at'] === 'number' && typeof item['label'] === 'string'
		&& Array.isArray(item['steps']) && item['steps'].every(isStep));
}

export const kept = <T>(items: readonly T[], size: number): T[] => items.slice(-Math.max(1, size));

// A note that was renamed is still the same
export function withRenamed<T extends Changed & { path: string }>(items: readonly HistoryItem<T>[], from: string, to: string): HistoryItem<T>[] | null {
	const move = (path: string) => path === from ? to : path;
	let hasChanged = false;
	const next = items.map(item => {
		const isAbout = item.path === from || item.steps.some(step => (step.kind === 'note' ? step.entry.path : 'path' in step ? step.path : '') === from);
		if (!isAbout) return item;
		hasChanged = true;
		return {
			...item, ...(item.path === undefined ? {} : { path: move(item.path) }),
			steps: item.steps.map(step => step.kind === 'note' ? { ...step, entry: { ...step.entry, path: move(step.entry.path) } } : 'path' in step ? { ...step, path: move(step.path) } : step),
		};
	});
	return hasChanged ? next : null;
}
