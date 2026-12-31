import { genreNames } from './genres';
import type { Media } from './media';
import { normalize } from './text';

// "nol" in the search: movies by Christopher Nolan. The words of the search are written for the user.
export const IDEA_FIELDS = ['director', 'actor', 'writer', 'genre', 'saga', 'platform', 'studio', 'person'] as const;
export type IdeaField = typeof IDEA_FIELDS[number];
export interface SearchIdea { field: IdeaField; name: string; count: number; query: string }

const READ: Record<IdeaField, (media: Media) => string[]> = {
	director: media => media.directors, actor: media => media.cast, writer: media => media.writers, genre: media => media.genres,
	saga: media => media.collection ? [media.collection] : [], platform: media => media.providers, studio: media => media.companies,
	person: media => media.company.flatMap(({ people }) => people),
};
const SHOWN = 4;
const SHORTEST = 2;
const WORDS = 4;

interface Known { field: IdeaField; name: string; count: number; keys: string[] }
export type SearchIndex = readonly Known[];

export function indexNames(items: readonly Media[]): SearchIndex {
	return IDEA_FIELDS.flatMap(field => {
		const counts = new Map<string, number>();
		for (const media of items) for (const name of new Set(READ[field](media))) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
		return Array.from(counts, ([name, count]) => ({ field, name, count, keys: (field === 'genre' ? genreNames(name) : [name]).map(normalize) }));
	});
}

// "chris nol" is Christopher Nolan: each word typed starts one of the name. 0: not this one
function startsAt(key: string, typed: string): number {
	if (key.startsWith(typed)) return 2;
	const names = key.split(/[\s-]+/);
	return typed.split(' ').every(word => {
		const place = names.findIndex(name => name.startsWith(word));
		if (place >= 0) names.splice(place, 1);
		return place >= 0;
	}) ? 1 : 0;
}

function find(index: SearchIndex, typed: string): Known[] {
	if (typed.length < SHORTEST) return [];
	return index.map(known => ({ known, place: Math.max(...known.keys.map(key => startsAt(key, typed))) })).filter(({ place }) => place > 0)
		.sort((a, b) => b.known.count - a.known.count || b.place - a.place || a.known.name.localeCompare(b.known.name)).map(({ known }) => known).slice(0, SHOWN);
}

// What the last words typed can stand for. What was typed before them stays.
export function searchIdeas(query: string, index: SearchIndex, wordOf: (field: IdeaField) => string): SearchIdea[] {
	// Still inside quotation marks
	if ((query.match(/"/g)?.length ?? 0) % 2 === 1) return [];
	const text = query.trimEnd();
	const from = Math.max(text.lastIndexOf('"'), text.lastIndexOf('|')) + 1;
	const words = [...text.slice(from).matchAll(/\S+/g)].map(match => ({ word: match[0], start: from + (match.index ?? 0) }));
	const last: typeof words = [];
	for (const item of words.reverse()) {
		const { word } = item;
		// "year:2010" and "-horror" are already an answer
		if (last.length === WORDS || word.includes(':') || word.startsWith('-')) break;
		last.unshift(item);
	}
	for (const { start } of last) {
		const found = find(index, normalize(text.slice(start)).replace(/\s+/g, ' '));
		if (found.length === 0) continue;
		const before = text.slice(0, start);
		return found.map(({ field, name, count }) => ({ field, name, count, query: `${before.trimEnd()} ${wordOf(field)}:"${name.replace(/"/g, '')}" `.trimStart() }));
	}
	return [];
}
