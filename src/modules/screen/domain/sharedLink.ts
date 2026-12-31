import { toLocalDate } from './dates';
import type { MediaType } from './media';

// What a text shared by another app, or pasted in the search, is about
export interface SharedLink {
	tmdb: { type: MediaType; id: number } | null;
	imdbId: string;
	// What to search for when there is no number
	query: string;
}

const LINK = /https?:\/\/\S+/gi;
const TMDB = /themoviedb\.org\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(movie|tv)\/(\d+)/i;
const IMDB = /imdb\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?title\/(tt\d+)/i;
// These addresses are made with the title: letterboxd.com/film/heat-1995/
const NAMED = /(?:letterboxd\.com\/(?:[^/\s]+\/)?film|justwatch\.com\/[a-z]{2}\/[^/\s]+|trakt\.tv\/(?:movies|shows))\/([^/?#\s]+)/i;

function withoutYear(title: string): string {
	const match = /^(.+?)[\s-]+\(?((?:19|20)\d{2})\)?$/.exec(title);
	// "Blade Runner 2049" is not a film of 2049
	return match?.[1] && Number(match[2]) <= Number(toLocalDate(new Date()).slice(0, 4)) + 2 ? match[1] : title;
}

// The number alone, not a title that starts like one
const NUMBER = /^\s*(tt\d{7,10})\s*$/i;

export function hasLink(text: string): boolean {
	return text.search(LINK) >= 0 || TMDB.test(text) || IMDB.test(text) || NUMBER.test(text);
}

export function parseShared(text: string): SharedLink {
	const tmdb = TMDB.exec(text);
	const slug = NAMED.exec(text)?.[1];
	const words = text.replace(LINK, ' ').replace(/\s+/g, ' ').replace(/^[\s"“«]+|[\s"”»:–—-]+$/g, '');
	return {
		tmdb: tmdb?.[1] && tmdb[2] ? { type: tmdb[1].toLowerCase() === 'movie' ? 'Movie' : 'Series', id: Number(tmdb[2]) } : null,
		imdbId: (IMDB.exec(text) ?? NUMBER.exec(text))?.[1]?.toLowerCase() ?? '',
		query: withoutYear(slug ? slug.replace(/[-_]+/g, ' ').trim() : words).slice(0, 100),
	};
}
