import { isSameGenre } from './genres';
import { WATCHED_STATUSES, type Media, type MediaType } from './media';
import { parseSearch } from './search';

// Empty or 0: anything goes
export interface Conditions {
	type: MediaType | '';
	// One of them is enough
	genres: string[];
	// Minutes. Negative: at least
	length: number;
	decade: number;
	seen: 'yes' | 'no' | '';
	rating: number;
	provider: string;
	search: string;
}

export const NO_CONDITIONS: Conditions = { type: '', genres: [], length: 0, decade: 0, seen: '', rating: 0, provider: '', search: '' };

export function meets(media: Media, { type, genres, length, decade, seen, rating, provider }: Conditions): boolean {
	if (type && media.type !== type) return false;
	if (genres.length > 0 && !genres.some(genre => media.genres.includes(genre))) return false;
	if (length !== 0 && (!media.runtime || (length > 0 ? media.runtime >= length : media.runtime < -length))) return false;
	if (decade !== 0 && (media.year === null || Math.floor(media.year / 10) * 10 !== decade)) return false;
	if (seen && WATCHED_STATUSES.includes(media.status) !== (seen === 'yes')) return false;
	if (rating > 0 && (media.rating ?? 0) < rating) return false;
	return !provider || media.providers.includes(provider);
}

export function withConditions(titles: readonly Media[], conditions: Conditions): Media[] {
	const matches = parseSearch(conditions.search);
	return titles.filter(media => meets(media, conditions) && matches(media));
}

const unique = <T>(values: T[]) => Array.from(new Set(values));

// What there is to choose from in these titles
export function conditionChoices(titles: readonly Media[]): { genres: string[]; decades: number[]; providers: string[]; types: MediaType[]; hasSeen: boolean; hasUnseen: boolean; hasRatings: boolean } {
	const byName = (a: string, b: string) => a.localeCompare(b);
	const seen = titles.filter(({ status }) => WATCHED_STATUSES.includes(status)).length;
	return {
		genres: unique(titles.flatMap(({ genres }) => genres)).sort(byName),
		decades: unique(titles.flatMap(({ year }) => year === null ? [] : Math.floor(year / 10) * 10)).sort((a, b) => b - a),
		providers: unique(titles.flatMap(({ providers }) => providers)).sort(byName),
		types: unique(titles.map(({ type }) => type)),
		hasSeen: seen > 0, hasUnseen: seen < titles.length,
		hasRatings: titles.some(({ rating }) => rating !== null),
	};
}

// A condition that no title of another list can meet would only empty the wheel
export function keepPossible(conditions: Conditions, titles: readonly Media[]): Conditions {
	const { genres, decades, providers, types, hasSeen, hasUnseen, hasRatings } = conditionChoices(titles);
	return {
		...conditions,
		type: conditions.type && types.includes(conditions.type) ? conditions.type : '',
		genres: genres.filter(genre => conditions.genres.some(name => isSameGenre(name, genre))),
		decade: decades.includes(conditions.decade) ? conditions.decade : 0,
		provider: providers.includes(conditions.provider) ? conditions.provider : '',
		seen: hasSeen && hasUnseen ? conditions.seen : '',
		rating: hasRatings ? conditions.rating : 0,
	};
}
