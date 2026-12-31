import type { MediaType } from './media';

// "Something like…": titles to start from and a few wishes. 0 and '' mean no wish.
export interface AlikeSeed { type: MediaType; id: number; title: string }
export interface AlikeSearch {
	seeds: AlikeSeed[];
	type: MediaType | '';
	// Numbers of TMDB, the ones of films
	genre: number;
	without: number;
	decade: number;
	// Minutes: less than this
	runtime: number;
	// TMDB rating: at least this
	average: number;
}
export type AlikeWish = 'type' | 'genre' | 'without' | 'decade' | 'runtime' | 'average';
export const ALIKE_WISHES: readonly AlikeWish[] = ['type', 'genre', 'without', 'decade', 'runtime', 'average'];
export const NO_ALIKE: AlikeSearch = { seeds: [], type: '', genre: 0, without: 0, decade: 0, runtime: 0, average: 0 };
export const MAX_SEEDS = 5;
const MAX_SAVED = 12;

// Shows have wider genres. A film genre that is not here has none: horror, romance, thriller…
const SHOW_GENRES: Record<number, number> = { 28: 10759, 12: 10759, 878: 10765, 14: 10765, 10752: 10768, 16: 16, 35: 35, 80: 80, 99: 99, 18: 18, 10751: 10751, 9648: 9648, 37: 37 };

export const genreFor = (type: MediaType, genre: number): number | null => type === 'Movie' ? genre : SHOW_GENRES[genre] ?? null;

export const wishesOf = (search: AlikeSearch): AlikeWish[] => ALIKE_WISHES.filter(wish => search[wish] !== NO_ALIKE[wish]);
export const isEmptySearch = (search: AlikeSearch): boolean => search.seeds.length === 0 && wishesOf(search).filter(wish => wish !== 'type').length === 0;
export const withoutWish = (search: AlikeSearch, wish: AlikeWish): AlikeSearch => ({ ...search, [wish]: NO_ALIKE[wish] });

// The two genres cannot ask for one thing and its opposite
export function withWish<W extends AlikeWish>(search: AlikeSearch, wish: W, value: AlikeSearch[W]): AlikeSearch {
	const next = { ...search, [wish]: value };
	if (wish === 'genre' && next.without === next.genre) next.without = 0;
	if (wish === 'without' && next.genre === next.without) next.genre = 0;
	if (next.type === 'Series' && next.genre !== 0 && genreFor('Series', next.genre) === null) next.genre = 0;
	return next;
}

export function withSeed(search: AlikeSearch, seed: AlikeSeed): AlikeSearch {
	const others = search.seeds.filter(({ type, id }) => type !== seed.type || id !== seed.id);
	return { ...search, seeds: [...others, seed].slice(-MAX_SEEDS) };
}

export const sameSearch = (a: AlikeSearch, b: AlikeSearch): boolean => {
	const key = ({ seeds, ...wishes }: AlikeSearch) => JSON.stringify([seeds.map(({ type, id }) => `${type}-${id}`).sort(), ALIKE_WISHES.map(wish => wishes[wish])]);
	return key(a) === key(b);
};

export const saveSearch = (saved: readonly AlikeSearch[], search: AlikeSearch): AlikeSearch[] => [search, ...saved.filter(other => !sameSearch(other, search))].slice(0, MAX_SAVED);

export const typesOf = ({ type }: AlikeSearch): MediaType[] => type ? [type] : ['Movie', 'Series'];

// What can be told without the details of the title: its length is only there
export function fits(title: { type: MediaType; year: string; genreIds: number[]; average: number | null }, search: AlikeSearch): boolean {
	if (search.type && title.type !== search.type) return false;
	if (search.genre !== 0) {
		const genre = genreFor(title.type, search.genre);
		if (genre === null || !title.genreIds.includes(genre)) return false;
	}
	if (search.without !== 0) {
		const genre = genreFor(title.type, search.without);
		if (genre !== null && title.genreIds.includes(genre)) return false;
	}
	if (search.decade !== 0 && Math.floor(Number(title.year) / 10) * 10 !== search.decade) return false;
	return search.average === 0 || (title.average ?? 0) >= search.average;
}

// The same wishes for a search of TMDB. Null: no show can have this genre.
export function discoverParams(type: MediaType, search: AlikeSearch, keywords: readonly number[] = []): Record<string, string> | null {
	const genre = search.genre === 0 ? 0 : genreFor(type, search.genre);
	if (genre === null) return null;
	const without = search.without === 0 ? null : genreFor(type, search.without);
	const date = type === 'Movie' ? 'primary_release_date' : 'first_air_date';
	return {
		sort_by: 'popularity.desc', include_adult: 'false',
		// Close to a title: fewer people may have seen them
		'vote_count.gte': keywords.length > 0 ? '50' : '200',
		...(genre ? { with_genres: String(genre) } : {}),
		...(without ? { without_genres: String(without) } : {}),
		...(search.decade ? { [`${date}.gte`]: `${search.decade}-01-01`, [`${date}.lte`]: `${search.decade + 9}-12-31` } : {}),
		...(search.runtime ? { 'with_runtime.lte': String(search.runtime - 1), 'with_runtime.gte': '1' } : {}),
		...(search.average ? { 'vote_average.gte': String(search.average) } : {}),
		...(keywords.length > 0 ? { with_keywords: keywords.join('|') } : {}),
	};
}
