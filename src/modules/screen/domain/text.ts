// A search goes through thousands of names and most have no accent: nothing to take apart in those
export function normalize(text: string): string {
	return /[^ -~]/.test(text) ? text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase() : text.toLowerCase();
}

// The first ones are enough in a message
export const shortList = (names: string[]) => names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '');
