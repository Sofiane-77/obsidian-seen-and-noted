import type { MediaType } from './media';

const RESERVED_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_TITLE_LENGTH = 120;

// Control characters are forbidden in file names
export function sanitizeFileName(title: string, maxLength = MAX_TITLE_LENGTH): string {
	const name = Array.from(title.replace(/[*"\\/<>:|?#^[\]\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim())
		.slice(0, maxLength)
		.join('')
		.replace(/^\.+|[. ]+$/g, '')
		.trim();
	if (!name) return 'Untitled';
	return RESERVED_NAMES.test(name) ? `${name}_` : name;
}

// The id makes the name unique, even for remakes with the same title
export function noteFileName(title: string, type: MediaType, tmdbId: number): string {
	return `${sanitizeFileName(title)} (TMDB-${type === 'Movie' ? 'M' : 'TV'}${tmdbId})`;
}
