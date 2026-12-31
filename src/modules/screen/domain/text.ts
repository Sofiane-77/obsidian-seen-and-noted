export function normalize(text: string): string {
	return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();
}

// The first ones are enough in a message
export const shortList = (names: string[]) => names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '');
