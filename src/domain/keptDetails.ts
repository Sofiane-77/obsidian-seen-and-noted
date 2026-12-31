import { toText, type Frontmatter } from './media';
import type { Background } from '../wikidata';
import { normalize } from './text';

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
}
type Name = keyof KeptDetails;

export const KEPT_PROPERTIES: Record<Name, string> = { imdb: 'imdb_rating', rottenTomatoes: 'rotten_tomatoes', metacritic: 'metacritic', tagline: 'tagline', awards: 'awards', basedOn: 'based_on' };
// The names other plugins and templates give them, without spaces nor signs
const ELSEWHERE: Record<Name, readonly string[]> = {
	imdb: ['imdbrating', 'imdbscore', 'ratingimdb', 'scoreimdb', 'noteimdb', 'imdbnote'],
	rottenTomatoes: ['rottentomatoes', 'rottentomatoesrating', 'rottentomatoesscore', 'rottentomatoscore', 'rtrating', 'rtscore', 'scorert', 'tomatometer'],
	metacritic: ['metacritic', 'metacriticscore', 'metacriticrating', 'metascore', 'scoremetacritic', 'notemetacritic'],
	tagline: ['tagline', 'slogan', 'accroche'],
	awards: ['awards', 'recompenses'],
	basedOn: ['basedon', 'sourcebook', 'sourcematerial', 'dapres', 'adaptede'],
};
const NAMES = Object.keys(KEPT_PROPERTIES) as Name[];
const AWARDS = 3;
const BOOKS = 2;

const plain = (name: string) => normalize(name).replace(/[^\p{L}\p{N}]+/gu, '');
const isBlank = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// The property of somebody else that already says it. Ours wins when it is there.
function foreign(note: Frontmatter, name: Name): string | undefined {
	return isBlank(note[KEPT_PROPERTIES[name]]) ? Object.keys(note).find(key => ELSEWHERE[name].includes(plain(key)) && !isBlank(note[key])) : undefined;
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
	};
}

const bookText = ({ title, authors }: { title: string; authors: string[] }) => authors.length > 0 ? `${title} (${authors.join(', ')})` : title;

export const backgroundDetails = ({ awards, books }: Pick<Background, 'awards' | 'books'>): Partial<KeptDetails> => ({ awards, basedOn: books.map(bookText) });

const RATINGS: Partial<Record<Name, number>> = { imdb: 0.2, rottenTomatoes: 3, metacritic: 3 };

// What is missing. A rating follows the service when it really moves: a tenth is not worth writing in a note that is only being read.
// The rest is written once, or again when the user asks for fresh information (isRefresh).
export function keptChanges(note: Frontmatter, found: Partial<KeptDetails>, isRefresh = false): Frontmatter {
	const changes: Frontmatter = {};
	for (const name of NAMES) {
		const property = KEPT_PROPERTIES[name];
		const value = found[name];
		const wanted = Array.isArray(value) ? value.slice(0, name === 'awards' ? AWARDS : BOOKS) : value;
		if (isBlank(wanted) || foreign(note, name)) continue;
		const known = note[property];
		const step = RATINGS[name];
		if (!isBlank(known)) {
			if (step === undefined ? !isRefresh : typeof known !== 'number' || Math.abs(known - Number(wanted)) < step - 0.001) continue;
		}
		if (JSON.stringify(known) !== JSON.stringify(wanted)) changes[property] = wanted;
	}
	return changes;
}
