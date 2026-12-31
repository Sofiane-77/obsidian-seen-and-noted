export interface SavedSettings<T> {
	settings: T;
	// The file is there and cannot be read. Writing the default ones over it would lose the key and every choice.
	isDamaged: boolean;
	// Nothing was ever saved
	isNew: boolean;
}

// Obsidian answers null when there is no file yet, and undefined when it could not read it
export function readSaved<T extends object>(defaults: T, saved: unknown): SavedSettings<T> {
	if (saved === null) return { settings: { ...defaults }, isDamaged: false, isNew: true };
	if (typeof saved !== 'object' || Array.isArray(saved)) return { settings: { ...defaults }, isDamaged: true, isNew: false };
	return { settings: { ...defaults, ...saved }, isDamaged: false, isNew: false };
}
