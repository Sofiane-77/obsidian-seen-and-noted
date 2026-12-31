import type { Media } from './media';

// The names TMDB gives, in English and in French. Notes written in both languages have both.
const NAMES: readonly (readonly [string, string])[] = [
	['Adventure', 'Aventure'], ['Comedy', 'Comédie'], ['Documentary', 'Documentaire'], ['Drama', 'Drame'], ['Family', 'Familial'],
	['Fantasy', 'Fantastique'], ['History', 'Histoire'], ['Horror', 'Horreur'], ['Music', 'Musique'], ['Mystery', 'Mystère'],
	['Science Fiction', 'Science-Fiction'], ['TV Movie', 'Téléfilm'], ['War', 'Guerre'], ['Sci-Fi & Fantasy', 'Science-Fiction & Fantastique'],
];
const PAIRS = new Map(NAMES.flatMap(pair => pair.map(name => [name.toLowerCase(), pair] as const)));

// Every name of a genre, for the search: "drama" and "drame" find the same films
export function genreNames(name: string): readonly string[] {
	const pair = PAIRS.get(name.toLowerCase());
	return !pair ? [name] : pair.includes(name) ? pair : [name, ...pair];
}

export const isSameGenre = (a: string, b: string): boolean => a === b || genreNames(a).includes(b);

// In a third language, the notes are left as they are
export function genreName(name: string, language: string): string {
	const pair = PAIRS.get(name.toLowerCase());
	if (!pair) return name;
	return language.startsWith('fr') ? pair[1] : language.startsWith('en') ? pair[0] : name;
}

// One name for each genre. The note keeps its own.
export function withOneGenreName(media: Media, language: string): Media {
	return { ...media, genres: Array.from(new Set(media.genres.map(name => genreName(name, language)))) };
}

// In the languages TMDB can write it
const ANIMATION = /anim|мульт|アニメ|애니|动画|動畫/i;
// Drawn and in Japanese. The country only helps the notes without a language.
export const isAnime = ({ genres, language, countries }: Pick<Media, 'genres' | 'language' | 'countries'>) => (language ? language === 'ja' : countries.includes('JP')) && genres.some(name => ANIMATION.test(name));
