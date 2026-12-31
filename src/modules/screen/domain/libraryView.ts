import { compareGroups, groupValue, isFieldKey, type FieldKey, type OwnField } from './fields';
import { isAnime } from './genres';
import type { Media, MediaType } from './media';
import { closestRating, inScale } from './rating';
import { SORTS, type Sort } from './sort';

// What the library shows: kept from one day to the next, or under a name
export type TypeFilter = MediaType | 'Anime' | '';
export interface LibraryFilters { query: string; type: TypeFilter; status: string; genre: string; provider: string; favorites: boolean; rewatch: boolean; year: string; runtime: string; rating: string; person: string }
export const NO_FILTERS: Readonly<LibraryFilters> = { query: '', type: '', status: '', genre: '', provider: '', favorites: false, rewatch: false, year: '', runtime: '', rating: '', person: '' };
// The ones that can be turned off
export const MORE_FILTERS = ['year', 'runtime', 'rating', 'person'] as const;
// Minutes, and stars whatever the scale
export const RUNTIMES = ['<30', '<60', '<90', '<120', '<150', '>120', '>150'] as const;
export const RATINGS = ['5', '4', '3', '<3', 'none'] as const;

export const GROUPINGS = ['', 'release', 'decade', 'watched', 'rating', 'saga', 'status'] as const;
export type Grouping = typeof GROUPINGS[number] | FieldKey;

export interface SavedView extends LibraryFilters { name: string; sort: Sort; descending: boolean; group: Grouping }

// Saved on the device: it can come from another version
export function readFilters(value: unknown): LibraryFilters {
	const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
	const text = (name: string) => typeof saved[name] === 'string' ? saved[name] : '';
	const type = text('type');
	return {
		query: text('query'), type: type === 'Movie' || type === 'Series' || type === 'Anime' ? type : '', status: text('status'), genre: text('genre'), provider: text('provider'),
		favorites: saved['favorites'] === true, rewatch: saved['rewatch'] === true,
		year: text('year'), runtime: text('runtime'), rating: text('rating'), person: text('person'),
	};
}

export function readView(value: SavedView): SavedView {
	return {
		...readFilters(value), name: String(value.name), descending: value.descending === true,
		sort: isFieldKey(value.sort) ? value.sort : SORTS.find(sort => sort === value.sort) ?? 'watched',
		group: isFieldKey(value.group) ? value.group : GROUPINGS.find(group => group === value.group) ?? '',
	};
}

export const hasFilters = (filters: LibraryFilters) => (Object.keys(NO_FILTERS) as (keyof LibraryFilters)[]).some(name => (typeof filters[name] === 'string' ? filters[name].trim() : filters[name]) !== NO_FILTERS[name]);

export function isSameView(a: Omit<SavedView, 'name'>, b: Omit<SavedView, 'name'>): boolean {
	return a.sort === b.sort && a.descending === b.descending && a.group === b.group && a.query.trim() === b.query.trim() &&
		(['type', 'status', 'genre', 'provider', 'favorites', 'rewatch', ...MORE_FILTERS] as const).every(name => a[name] === b[name]);
}

const isUnder = (value: number | null, limit: string) => value !== null && (limit.startsWith('<') ? value < Number(limit.slice(1)) : value > Number(limit.slice(1)));

// All but the search. The years are "2014" or "2010s".
export function matchesFilters(media: Media, { type, status, genre, provider, favorites, rewatch, year, runtime, rating, person }: LibraryFilters): boolean {
	return (!favorites || media.isFavorite) && (!rewatch || media.isRewatch) &&
		(!type || (type === 'Anime' ? isAnime(media) : media.type === type)) &&
		(!status || media.statusText === status) && (!genre || media.genres.includes(genre)) && (!provider || media.providers.includes(provider)) &&
		(!year || (year.endsWith('s') ? media.year !== null && Math.floor(media.year / 10) * 10 === parseInt(year) : media.year === Number(year))) &&
		(!runtime || isUnder(media.runtime, runtime)) &&
		(!rating || (rating === 'none' ? media.rating === null : rating.startsWith('<') ? isUnder(media.rating, rating) : (media.rating ?? 0) >= Number(rating))) &&
		(!person || media.company.some(({ people }) => people.includes(person)));
}

const VALUES: Record<Exclude<typeof GROUPINGS[number], ''>, (media: Media) => string | number | null> = {
	release: media => media.year,
	decade: media => media.year === null ? null : Math.floor(media.year / 10) * 10,
	watched: media => Number(media.watched[media.watched.length - 1]?.slice(0, 4)) || null,
	rating: media => media.rating === null ? null : inScale(closestRating(media.rating)),
	saga: media => media.collection || null,
	status: media => media.statusText || null,
};

export interface Group { value: string | number | null; items: Media[] }

// The order chosen by the user stays inside each group. Numbers go down, names go up and the titles without a value come last.
export function groupMedia(items: Media[], by: Exclude<Grouping, ''>, isUp = false, own?: { field: OwnField; isReversed: boolean }): Group[] {
	const groups = new Map<string | number | null, Media[]>();
	const counts = new Map<unknown, number>();
	if (by === 'saga') for (const { collection } of items) counts.set(collection, (counts.get(collection) ?? 0) + 1);
	for (const media of items) {
		// One film alone is not much of a saga
		const value = by === 'saga' && counts.get(media.collection) === 1 ? null : isFieldKey(by) ? own ? groupValue(own.field, media.own) : null : VALUES[by](media);
		const group = groups.get(value);
		if (group) group.push(media);
		else groups.set(value, [media]);
	}
	const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
	return [...groups].map(([value, items]) => ({ value, items })).sort((a, b) => {
		if (a.value === null || b.value === null) return a.value === b.value ? 0 : a.value === null ? 1 : -1;
		if (typeof a.value === 'number' && typeof b.value === 'number') return isUp ? a.value - b.value : b.value - a.value;
		if (own) return (own.isReversed ? -1 : 1) * compareGroups(own.field, String(a.value), String(b.value));
		return collator.compare(String(a.value), String(b.value));
	});
}
