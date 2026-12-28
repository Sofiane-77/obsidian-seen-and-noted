import type { MediaType } from './media';

// An idea the user does not want to see again. The title is only there to show the list without a connection.
export interface Refused { type: MediaType; id: number; title: string }

export function isRefused(refused: readonly Refused[], type: MediaType, id: number | null): boolean {
	return refused.some(other => other.type === type && other.id === id);
}

export function withoutRefused(refused: readonly Refused[], type: MediaType, id: number): Refused[] {
	return refused.filter(other => other.type !== type || other.id !== id);
}

// The last refused comes first
export function withRefused(refused: readonly Refused[], title: Refused): Refused[] {
	return [title, ...withoutRefused(refused, title.type, title.id)];
}
