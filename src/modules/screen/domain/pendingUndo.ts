// Only the last way back is kept in its file: the next operation takes its place. One whose undo began and is not over
// stays behind it, else what is left would be forgotten without a word.
export interface Pending<T> {
	isBegun?: boolean;
	// The last one first
	waiting?: T[];
}

// The ways back of a file, each one alone. The last one first.
export function waysBack<T extends Pending<T>>(saved: T | null): T[] {
	if (!saved) return [];
	const { waiting, ...last } = saved;
	return [last as T, ...Array.isArray(waiting) ? waiting : []];
}

// What a new operation must not replace
export const begun = <T extends Pending<T>>(saved: T | null): T[] => waysBack(saved).filter(({ isBegun }) => isBegun);

// As they are written in the file. Null: there is none left.
export function inOne<T extends Pending<T>>([last, ...waiting]: T[]): T | null {
	return last ? { ...last, ...(waiting.length > 0 && { waiting }) } : null;
}
