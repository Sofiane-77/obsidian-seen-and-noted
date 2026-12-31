import { mediaKey, type MediaType } from './media';

// obsidian://seen-and-noted?open=movie-949
export function titleOfLink(text: string | undefined): { type: MediaType; id: number } | null {
	const match = /^(movie|tv)-([1-9]\d{0,9})$/.exec(text?.trim() ?? '');
	return match ? { type: match[1] === 'movie' ? 'Movie' : 'Series', id: Number(match[2]) } : null;
}

export function titleLink(plugin: string, type: MediaType, id: number, title: string): string {
	return `[${title.replace(/([[\]\\])/g, '\\$1')}](obsidian://${plugin}?open=${mediaKey(type, id)})`;
}
