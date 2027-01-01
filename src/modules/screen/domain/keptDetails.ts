import { toText, type Frontmatter } from './frontmatter';
import { pictureUrl } from './poster';
import type { TmdbDetails } from './properties';
import { seasonsText } from './noteShow';
import { normalize } from './text';

export interface SourceBook { title: string; authors: string[] }
export interface Background {
	// The best known first. Wikidata can miss some: never show their number as a total.
	awards: string[];
	books: SourceBook[];
}

// What a sheet asks to other services, in a few short lines of the note: it is still there the day one of them stops.
export interface KeptDetails {
	// Out of 10, then two out of 100
	imdb: number | null;
	rottenTomatoes: number | null;
	metacritic: number | null;
	tagline: string;
	awards: string[];
	// "The Man in the High Castle (Philip K. Dick)"
	basedOn: string[];
	// The address of the picture of TMDB
	banner: string;
	// "S1 (25), S2 (12)"
	seasons: string;
	// "Yuki Kaji: Eren Yeager"
	roles: string[];
}
type Name = keyof KeptDetails;

export const KEPT_PROPERTIES: Record<Name, string> = { imdb: 'imdb_rating', rottenTomatoes: 'rotten_tomatoes', metacritic: 'metacritic', tagline: 'tagline', awards: 'awards', basedOn: 'based_on', banner: 'tmdb_banner', seasons: 'season_episodes', roles: 'cast_roles' };
// The names other plugins and templates give them, without spaces nor signs
const ELSEWHERE: Record<Name, readonly string[]> = {
	imdb: ['imdbrating', 'imdbscore', 'ratingimdb', 'scoreimdb', 'noteimdb', 'imdbnote'],
	rottenTomatoes: ['rottentomatoes', 'rottentomatoesrating', 'rottentomatoesscore', 'rottentomatoscore', 'rtrating', 'rtscore', 'scorert', 'tomatometer'],
	metacritic: ['metacritic', 'metacriticscore', 'metacriticrating', 'metascore', 'scoremetacritic', 'notemetacritic'],
	tagline: ['tagline', 'slogan', 'accroche'],
	awards: ['awards', 'recompenses'],
	basedOn: ['basedon', 'sourcebook', 'sourcematerial', 'dapres', 'adaptede'],
	banner: ['backdrop', 'backdropurl', 'fanart', 'fanarturl'],
	seasons: [],
	roles: ['roles', 'castroles', 'characters', 'personnages'],
};
const NAMES = Object.keys(KEPT_PROPERTIES) as Name[];
const MOST: Partial<Record<Name, number>> = { awards: 3, basedOn: 2, roles: 10 };

const plain = (name: string) => normalize(name).replace(/[^\p{L}\p{N}]+/gu, '');
const isBlank = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// A picture that is only a name or a file of the vault does not say where the one of TMDB is
const isAddress = (value: unknown) => /^https:\/\/\S+$/.test(toText(value));

// The property of somebody else that already says it. Ours wins when it is there.
function foreign(note: Frontmatter, name: Name): string | undefined {
	return isBlank(note[KEPT_PROPERTIES[name]]) ? Object.keys(note).find(key => ELSEWHERE[name].includes(plain(key)) && !isBlank(note[key]) && (name !== 'banner' || isAddress(note[key]))) : undefined;
}

// 8.3, "8.3/10", "83%", "76/100"
function rating(value: unknown, outOf: number): number | null {
	const [, text = '', whole] = /^(\d+(?:[.,]\d+)?)\s*(?:%|\/\s*(\d+))?$/.exec(toText(value)) ?? [];
	const found = text ? Number(text.replace(',', '.')) * (whole ? outOf / Number(whole) : 1) : NaN;
	return found >= 0 && found <= outOf ? Math.round(found * 10) / 10 : null;
}
const texts = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).map(toText).filter(Boolean);

export function readKept(note: Frontmatter): KeptDetails {
	const value = (name: Name) => {
		const own = note[KEPT_PROPERTIES[name]];
		return isBlank(own) ? note[foreign(note, name) ?? ''] : own;
	};
	return {
		imdb: rating(value('imdb'), 10), rottenTomatoes: rating(value('rottenTomatoes'), 100), metacritic: rating(value('metacritic'), 100),
		tagline: toText(value('tagline')), awards: texts(value('awards')), basedOn: texts(value('basedOn')),
		banner: isAddress(value('banner')) ? toText(value('banner')) : '', seasons: toText(value('seasons')), roles: texts(value('roles')),
	};
}

const bookText = ({ title, authors }: { title: string; authors: string[] }) => authors.length > 0 ? `${title} (${authors.join(', ')})` : title;

export const backgroundDetails = ({ awards, books }: Pick<Background, 'awards' | 'books'>): Partial<KeptDetails> => ({ awards, basedOn: books.map(bookText) });

const rolesOf = ({ credits }: TmdbDetails) => (credits?.cast ?? []).slice(0, 10).flatMap(({ name, character }) => {
	const role = (character ?? '').replace(/\s*\((voice|voix)\)/gi, '').trim();
	return role ? `${name}: ${role}` : [];
});
export function splitRole(text: string): { name: string; role: string } {
	const [, name, role = ''] = /^(.+?)\s*:\s+(.+)$/.exec(text) ?? [];
	return { name: name ?? text, role };
}

// What TMDB itself says, for the day it no longer has the title
export const tmdbDetails = (details: TmdbDetails, hasRoles: boolean): Partial<KeptDetails> => ({
	tagline: details.tagline ?? '', banner: details.backdrop_path ? pictureUrl(details.backdrop_path, 'original') : '', seasons: seasonsText(details.seasons), ...(hasRoles ? { roles: rolesOf(details) } : {}),
});

const RATINGS: Partial<Record<Name, number>> = { imdb: 0.2, rottenTomatoes: 3, metacritic: 3 };

// What is missing. A rating follows the service when it really moves: a tenth is not worth writing in a note that is only being read.
// So does the number of episodes, which is a fact. The rest is written once, or again when the user asks for fresh information (isRefresh).
export function keptChanges(note: Frontmatter, found: Partial<KeptDetails>, isRefresh = false): Frontmatter {
	const changes: Frontmatter = {};
	for (const name of NAMES) {
		const property = KEPT_PROPERTIES[name];
		const value = found[name];
		const wanted = Array.isArray(value) ? value.slice(0, MOST[name]) : value;
		if (isBlank(wanted) || foreign(note, name)) continue;
		const known = note[property];
		const step = RATINGS[name];
		if (!isBlank(known) && name !== 'seasons') {
			if (step === undefined ? !isRefresh : typeof known !== 'number' || Math.abs(known - Number(wanted)) < step - 0.001) continue;
		}
		if (JSON.stringify(known) !== JSON.stringify(wanted)) changes[property] = wanted;
	}
	return changes;
}
