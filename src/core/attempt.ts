// For what is stopped or cleaned: one part that fails must not keep the others from it
export function attempt(action: () => unknown): void {
	try {
		action();
	} catch (error) {
		console.error('Seen & Noted:', error);
	}
}

export const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error);
