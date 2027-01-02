import { isAnime } from './genres';
import { shownStatuses, STATUSES, WATCHED_STATUSES, type Media } from './media';
import { normalize } from './text';

// The words of "status:", "type:" and "is:" in both languages. "in-progress", "in progress" and "inprogress" are the same.
type Test = (media: Media) => boolean;

const STATUS_WORDS: Record<typeof STATUSES[number], readonly string[]> = {
	Watchlist: ['watchlist', 'towatch', 'avoir'],
	'In Progress': ['inprogress', 'watching', 'encours'],
	Paused: ['paused', 'onhold', 'enpause', 'pause'],
	Incomplete: ['incomplete', 'dropped', 'abandoned', 'abandonne', 'abandonnee', 'abandonnes', 'abandonnees'],
	Watched: ['watched', 'seen', 'vu', 'vue', 'vus', 'vues'],
	Complete: ['complete', 'completed', 'finished', 'termine', 'terminee', 'termines', 'terminees', 'fini', 'finie'],
};
const NO_STATUS = ['none', 'aucun'];
const TYPES: readonly [readonly string[], Test][] = [
	[['movie', 'movies', 'film', 'films'], ({ type }) => type === 'Movie'],
	[['show', 'shows', 'series', 'serie', 'tv', 'tvshow', 'tvshows'], ({ type }) => type === 'Series'],
	[['anime', 'animes'], isAnime],
];
const MARKS: readonly [readonly string[], Test][] = [
	[['unrated', 'notrated', 'sansnote', 'nonnote', 'nonnotee', 'pasnote'], ({ rating }) => rating === null],
	[['rated', 'note', 'notee'], ({ rating }) => rating !== null],
];

// A name made of pictures only has no letter to go by
const keyOf = (text: string) => normalize(text).replace(/[^\p{L}\p{N}]+/gu, '') || normalize(text).trim();

// A show that was seen is complete: both words find it
const hasMeaning = ({ type, status }: Media, wanted: string) => wanted === 'Watched' ? WATCHED_STATUSES.includes(status)
	: status === wanted || (wanted === 'Complete' && type === 'Series' && status === 'Watched');

const usualOf = (key: string, labelOf?: (status: string) => string) => STATUSES.filter(status => STATUS_WORDS[status].includes(key) || (labelOf && keyOf(labelOf(status)) === key));

// A usual status also finds the ones of the user that mean the same. Theirs only find themselves. Null: not a status.
export function statusTest(value: string, labelOf: (status: string) => string): Test | null {
	const key = keyOf(value);
	const hasName: Test = ({ statusText }) => statusText !== '' && [statusText, labelOf(statusText)].some(name => keyOf(name) === key);
	const usual = usualOf(key, labelOf);
	if (usual.length > 0) return media => usual.some(status => hasMeaning(media, status)) || hasName(media);
	if (NO_STATUS.includes(key)) return media => media.statusText === '' || hasName(media);
	return shownStatuses([]).some(name => keyOf(name) === key) ? hasName : null;
}

// Typed by hand in a note, or a word of a name
export const hasStatusText = ({ statusText }: Media, value: string, labelOf: (status: string) => string): boolean =>
	statusText !== '' && [statusText, labelOf(statusText)].some(name => normalize(name).includes(normalize(value)));

const find = (known: readonly [readonly string[], Test][], value: string): Test | null => known.find(([words]) => words.includes(keyOf(value)))?.[1] ?? null;
export const typeTest = (value: string) => find(TYPES, value);
// "is:" had its own words first: a status named "Favorite" does not change what "is:favorite" finds
export function markTest(value: string): Test | null {
	const usual = usualOf(keyOf(value));
	return find(MARKS, value) ?? find(TYPES, value) ?? (usual.length > 0 ? media => usual.some(status => hasMeaning(media, status)) : null);
}
