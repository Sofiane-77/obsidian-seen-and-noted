import { countryNames } from './countries';
import { genreNames, isAnime } from './genres';
import type { Media } from './media';
import { inScale } from './rating';
import { normalize } from './text';
import { warningWords } from './warnings';

export { normalize };

// nolan genre:drame year:>2010 -"science fiction" pacino|"de niro"
// Words are all required, | means either, - excludes.

interface Field {
	names: string[];
	text?: (media: Media) => string[];
	number?: (media: Media) => number | null;
}

const FIELDS: Field[] = [
	{ names: ['title', 'titre'], text: media => [media.title, media.originalTitle, media.latinTitle, ...media.aliases] },
	{ names: ['genre'], text: media => media.genres.flatMap(genreNames) },
	{ names: ['actor', 'cast', 'acteur'], text: media => media.cast },
	{ names: ['director', 'realisateur', 'real'], text: media => media.directors },
	{ names: ['studio'], text: media => media.companies },
	{ names: ['saga', 'collection'], text: media => media.collection ? [media.collection, `${media.collection} Collection`] : [] },
	{ names: ['on', 'sur'], text: media => media.providers.flatMap(name => [name, name.replace(/ Plus$/, '+')]) },
	{ names: ['network', 'channel', 'chaine'], text: media => media.networks },
	{ names: ['writer', 'scenariste', 'scenario'], text: media => media.writers },
	{ names: ['lang', 'langue'], text: media => [media.language] },
	{ names: ['country', 'pays'], text: media => media.countries.flatMap(countryNames) },
	{ names: ['year', 'annee'], number: media => media.year },
	{ names: ['age'], number: media => media.age },
	{ names: ['rating', 'note'], number: media => media.rating === null ? null : inScale(media.rating) },
	{ names: ['runtime', 'duree'], number: media => media.runtime },
	{ names: ['views', 'vues'], number: media => media.watched.length },
	{ names: ['with', 'avec'], text: media => media.company.flatMap(({ people }) => people) },
	{ names: ['at', 'lieu'], text: media => media.company.map(({ place }) => place) },
	{ names: ['quote', 'citation'], text: media => media.quotes },
	{ names: ['warning', 'avertissement'], text: media => [...media.warnings, ...media.reported].flatMap(warningWords) },
	{ names: ['is', 'est'], text: media => [...(media.isFavorite ? ['favorite', 'favourite', 'favori'] : []), ...(media.isRewatch ? ['rewatch', 'a revoir', 'revoir'] : []), ...(isAnime(media) ? ['animes'] : [])] },
	{ names: ['watched', 'vu'], text: media => media.watched },
];
// Fields read by a word without prefix
const DEFAULT_FIELDS = FIELDS.slice(0, 6);
const TOKEN = /(\|)|(-?)(?:([\p{L}]+):)?(?:"([^"]*)"|([^\s|"]+))/gu;
const COMPARISON = /^(>=|<=|>|<|=)?(\d+(?:[.,]\d+)?)$/;

type Matcher = (media: Media) => boolean;

function findField(prefix: string): Field | undefined {
	return FIELDS.find(({ names }) => names.includes(normalize(prefix)));
}

function toMatcher(prefix: string | undefined, value: string): Matcher {
	const field = prefix ? findField(prefix) : undefined;
	if (field?.number) {
		const comparison = COMPARISON.exec(value);
		if (!comparison) return () => false;
		const read = field.number;
		const expected = Number(comparison[2]?.replace(',', '.'));
		return media => {
			const actual = read(media);
			if (actual === null) return false;
			switch (comparison[1]) {
				case '>': return actual > expected;
				case '>=': return actual >= expected;
				case '<': return actual < expected;
				case '<=': return actual <= expected;
				default: return actual === expected;
			}
		};
	}

	// "watched:>2026-03" is after March, "watched:<=2026-03" until its end
	const range = field?.names.includes('watched') ? /^(>=|<=|>|<)(\d{4}(?:-\d{2}){0,2})$/.exec(value) : null;
	if (range) {
		const [, sign = '', limit = ''] = range;
		return media => media.watched.some(date => {
			const day = date.slice(0, limit.length);
			return (sign.includes('=') && day === limit) || (sign.startsWith('>') ? day > limit : day < limit);
		});
	}

	// An unknown prefix is part of the title: "Re:Zero"
	const needle = normalize(prefix && !field ? `${prefix}:${value}` : value);
	const fields = field ? [field] : DEFAULT_FIELDS;
	const matchesText: Matcher = media => fields.some(({ text }) => text?.(media).some(item => normalize(item).includes(needle)));
	if (!prefix && /^\d{4}$/.test(value)) {
		return media => media.year === Number(value) || matchesText(media);
	}
	return matchesText;
}

export function parseSearch(query: string): Matcher {
	const required: Matcher[][] = [];
	const excluded: Matcher[] = [];
	let isAlternative = false;
	for (const [, pipe, minus, prefix, quoted, word] of query.matchAll(TOKEN)) {
		if (pipe) {
			isAlternative = required.length > 0;
			continue;
		}
		const value = quoted ?? word ?? '';
		// "year:" or "-" alone while the user is still typing
		if (!value.trim() || value === '-' || (value.endsWith(':') && findField(value.slice(0, -1)))) continue;
		const matcher = toMatcher(prefix, value);
		if (minus) {
			excluded.push(matcher);
		} else if (isAlternative) {
			required[required.length - 1]?.push(matcher);
		} else {
			required.push([matcher]);
		}
		isAlternative = false;
	}
	return media => required.every(group => group.some(matches => matches(media))) && !excluded.some(matches => matches(media));
}

// The words that can be the title of something else: "dune genre:drama" is Dune
export function plainWords(query: string): string {
	const words: string[] = [];
	for (const [, pipe, minus, prefix, quoted, word] of query.matchAll(TOKEN)) {
		const value = (quoted ?? word ?? '').trim();
		const field = prefix ? findField(prefix) : undefined;
		// Several titles at once
		if (pipe) return '';
		if (minus || !value || value === '-' || (field && !field.names.includes('title')) || (value.endsWith(':') && findField(value.slice(0, -1)))) continue;
		words.push(prefix && !field ? `${prefix}:${value}` : value);
	}
	return words.join(' ');
}
