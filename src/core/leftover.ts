// When the plugin is updated or turned off then on, main.js is run again and forgets everything.
// Only the page still knows what the old one was writing or sending.
const KEY = 'seenAndNotedLeftover';
const page = () => window as unknown as { [KEY]?: Promise<void> };

export function leaveWork(work: Promise<unknown>[]): void {
	const all: Promise<void> = Promise.allSettled([page()[KEY], ...work]).then(() => { if (page()[KEY] === all) delete page()[KEY]; });
	page()[KEY] = all;
}

// Null when Obsidian starts
export const leftover = (): Promise<void> | null => page()[KEY] ?? null;
