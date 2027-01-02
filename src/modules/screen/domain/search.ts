import { isSameCriterion } from './criteria';
import { readField, type OwnField } from './fields';
import { countryNames } from './countries';
import { genreNames, isAnime } from './genres';
import { type Media } from './media';
import { toText } from './frontmatter';
import { inScale } from './rating';
import { hasStatusText, markTest, statusTest, typeTest } from './searchStatus';
import { normalize } from './text';
import { warningWords } from './warnings';

export { normalize };

// nolan genre:drame year:>2010 -"science fiction" pacino|"de niro"
// Words are all required, | means either, - excludes.

interface Field {
	names: string[];
	text?: (media: Media) => string[];
	number?: (media: Media) => number | null;
	// Null: this word is not one of its values
	test?: (value: string) => Matcher | null;
	// A field of the user with this name comes first: it was there before
	isLate?: boolean;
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
	{ names: ['is', 'est'], text: media => [...(media.isFavorite ? ['favorite', 'favourite', 'favori'] : []), ...(media.isRewatch ? ['rewatch', 'a revoir', 'revoir'] : []), ...(isAnime(media) ? ['animes'] : [])], test: markTest },
	{ names: ['watched', 'vu'], text: media => media.watched },
	{ names: ['status', 'statut'], isLate: true, test: value => statusTest(value, nameOf) },
	{ names: ['type'], isLate: true, test: typeTest },
];
// The words of the user: their fields, their criteria and the moods
export interface OwnWords { fields: readonly OwnField[]; criteria: readonly string[]; moods: (media: Media) => string[]; statusName?: (status: string) => string }
let ownWords: () => OwnWords = () => ({ fields: [], criteria: [], moods: () => [] });
export function useOwnWords(read: () => OwnWords): void {
	ownWords = read;
}
const nameOf = (status: string) => ownWords().statusName?.(status) ?? status;
// "Prêté à" is typed "prete-a:" or "prêtéà:"
const bare = (name: string) => normalize(name).replace(/[^\p{L}\p{N}]+/gu, '');
export const searchName = (name: string) => normalize(name).trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const YES = ['yes', 'true', 'oui', '1'];
const NO = ['no', 'false', 'non', '0'];

function compare(sign: string | undefined, actual: number, expected: number): boolean {
	switch (sign) {
		case '>': return actual > expected;
		case '>=': return actual >= expected;
		case '<': return actual < expected;
		case '<=': return actual <= expected;
		default: return actual === expected;
	}
}

function ownMatcher(prefix: string, value: string): Matcher | null {
	const { fields, criteria, moods } = ownWords();
	const wanted = bare(prefix);
	const needle = normalize(value);
	const comparison = COMPARISON.exec(value);
	const expected = Number(comparison?.[2]?.replace(',', '.'));
	const criterion = comparison && criteria.find(name => bare(name) === wanted);
	if (criterion) return ({ criteria: rated = [] }) => rated.some(({ name, rating }) => isSameCriterion(name, criterion) && compare(comparison[1], inScale(rating), expected));
	const ours = findField(prefix);
	if (ours && !ours.isLate) return null;
	const hasMood: Matcher = media => moods(media).some(name => normalize(name).includes(needle));
	if (['mood', 'moods', 'humeur', 'humeurs'].includes(wanted)) return hasMood;
	const field = fields.find(({ name, label }) => bare(name) === wanted || (label !== '' && bare(label) === wanted))
		?? fields.find(({ was = [] }) => was.some(name => bare(name) === wanted));
	// After the fields: a user can have one with this name
	if (!field && ['envie', 'envies'].includes(wanted)) return hasMood;
	if (!field) return null;
	const { name, kind, options } = field;
	const isWhole = kind === 'choice' && options.some(option => normalize(option) === needle);
	const range = kind === 'date' ? DAY.exec(value) : null;
	return ({ own = {} }) => {
		const read = readField(kind, own[name]);
		if (kind === 'yes') return NO.includes(needle) ? read !== true : YES.includes(needle) && read === true;
		if (read === null || (read === undefined && own[name] === undefined)) return false;
		if (kind === 'number' && comparison) return typeof read === 'number' && compare(comparison[1], read, expected);
		if (range && typeof read === 'string') return isInRange(range, read);
		const texts = (Array.isArray(read) ? read : [read === undefined ? toText(own[name]) : String(read)]).map(normalize);
		return texts.some(text => isWhole ? text === needle : text.includes(needle));
	};
}

// The value of a field in the search, for the lists of the filters
export function wordIn(query: string, name: string): string {
	for (const [, , minus, prefix, quoted, word] of query.matchAll(TOKEN)) if (!minus && prefix && bare(prefix) === bare(name)) return quoted ?? word ?? '';
	return '';
}

export function withWord(query: string, name: string, value: string): string {
	const rest = query.replace(TOKEN, (all, _pipe, minus: string, prefix?: string) => !minus && prefix && bare(prefix) === bare(name) ? '' : all).replace(/ {2,}/g, ' ').trim();
	return value ? `${rest} ${searchName(name)}:${/\s/.test(value) ? `"${value.replace(/"/g, '')}"` : value.replace(/"/g, '')}`.trim() : rest;
}

// Fields read by a word without prefix
const DEFAULT_FIELDS = FIELDS.slice(0, 6);
const TOKEN = /(\|)|(-?)(?:([\p{L}\p{N}_-]+):)?(?:"([^"]*)"|([^\s|"]+))/gu;
const COMPARISON = /^(>=|<=|>|<|=)?(\d+(?:[.,]\d+)?)$/;

const DAY = /^(>=|<=|>|<)?(\d{4}(?:-\d{2}){0,2})$/;
function isInRange([, sign = '', limit = '']: RegExpExecArray, date: string): boolean {
	const day = date.slice(0, limit.length);
	return ((sign === '' || sign.includes('=')) && day === limit) || (sign.startsWith('>') ? day > limit : sign !== '' && day < limit);
}

type Matcher = (media: Media) => boolean;

function findField(prefix: string): Field | undefined {
	return FIELDS.find(({ names }) => names.includes(normalize(prefix)));
}

function toMatcher(prefix: string | undefined, value: string): Matcher {
	const own = prefix ? ownMatcher(prefix, value) : null;
	if (own) return own;
	const known = prefix ? findField(prefix) : undefined;
	const test = known?.test?.(value) ?? null;
	// "type:x" and "status:x" that say nothing stay words of a title, like "Re:Zero"
	const field = known?.isLate ? undefined : known;
	if (field?.number) {
		const comparison = COMPARISON.exec(value);
		if (!comparison) return () => false;
		const read = field.number;
		const expected = Number(comparison[2]?.replace(',', '.'));
		return media => {
			const actual = read(media);
			if (actual === null) return false;
			return compare(comparison[1], actual, expected);
		};
	}

	// "watched:>2026-03" is after March, "watched:<=2026-03" until its end
	const range = field?.names.includes('watched') && /^[<>]/.test(value) ? DAY.exec(value) : null;
	if (range) return media => media.watched.some(date => isInRange(range, date));

	// An unknown prefix is part of the title: "Re:Zero"
	const needle = normalize(prefix && !field ? `${prefix}:${value}` : value);
	const fields = field ? [field] : DEFAULT_FIELDS;
	const matchesText: Matcher = media => fields.some(({ text }) => text?.(media).some(item => normalize(item).includes(needle)));
	// "is:anime" and the others find what they always did
	if (test) return field ? media => test(media) || matchesText(media) : test;
	if (known?.names.includes('status')) return media => hasStatusText(media, value, nameOf) || matchesText(media);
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
		const known = prefix ? findField(prefix) : undefined;
		const field = known?.isLate && !known.test?.(value) ? undefined : known;
		// Several titles at once
		if (pipe) return '';
		if (minus || !value || value === '-' || (field && !field.names.includes('title')) || (value.endsWith(':') && findField(value.slice(0, -1)))) continue;
		words.push(prefix && !field ? `${prefix}:${value}` : value);
	}
	return words.join(' ');
}
