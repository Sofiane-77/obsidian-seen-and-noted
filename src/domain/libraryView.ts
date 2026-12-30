import type { Media, MediaType } from './media';
import { closestRating, inScale } from './rating';
import { SORTS, type Sort } from './sort';

// What the library shows: kept from one day to the next, or under a name
export type TypeFilter = MediaType | 'Anime' | '';
export interface LibraryFilters { query: string; type: TypeFilter; status: string; genre: string; provider: string; favorites: boolean; rewatch: boolean }
export const NO_FILTERS: Readonly<LibraryFilters> = { query: '', type: '', status: '', genre: '', provider: '', favorites: false, rewatch: false };

export const GROUPINGS = ['', 'release', 'decade', 'watched', 'rating', 'saga', 'status'] as const;
export type Grouping = typeof GROUPINGS[number];

export interface SavedView extends LibraryFilters { name: string; sort: Sort; descending: boolean; group: Grouping }

// Saved on the device: it can come from another version
export function readFilters(value: unknown): LibraryFilters {
	const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
	const text = (name: string) => typeof saved[name] === 'string' ? saved[name] : '';
	const type = text('type');
	return {
		query: text('query'), type: type === 'Movie' || type === 'Series' || type === 'Anime' ? type : '', status: text('status'), genre: text('genre'), provider: text('provider'),
		favorites: saved['favorites'] === true, rewatch: saved['rewatch'] === true,
	};
}

export function readView(value: SavedView): SavedView {
	return {
		...readFilters(value), name: String(value.name), descending: value.descending === true,
		sort: SORTS.find(sort => sort === value.sort) ?? 'watched', group: GROUPINGS.find(group => group === value.group) ?? '',
	};
}

export const hasFilters = (filters: LibraryFilters) => (Object.keys(NO_FILTERS) as (keyof LibraryFilters)[]).some(name => (typeof filters[name] === 'string' ? filters[name].trim() : filters[name]) !== NO_FILTERS[name]);

export function isSameView(a: Omit<SavedView, 'name'>, b: Omit<SavedView, 'name'>): boolean {
	return a.sort === b.sort && a.descending === b.descending && a.group === b.group && a.query.trim() === b.query.trim() &&
		(['type', 'status', 'genre', 'provider', 'favorites', 'rewatch'] as const).every(name => a[name] === b[name]);
}

const VALUES: Record<Exclude<Grouping, ''>, (media: Media) => string | number | null> = {
	release: media => media.year,
	decade: media => media.year === null ? null : Math.floor(media.year / 10) * 10,
	watched: media => Number(media.watched[media.watched.length - 1]?.slice(0, 4)) || null,
	rating: media => media.rating === null ? null : inScale(closestRating(media.rating)),
	saga: media => media.collection || null,
	status: media => media.statusText || null,
};

export interface Group { value: string | number | null; items: Media[] }

// The order chosen by the user stays inside each group. Numbers go down, names go up and the titles without a value come last.
export function groupMedia(items: Media[], by: Exclude<Grouping, ''>, isUp = false): Group[] {
	const groups = new Map<string | number | null, Media[]>();
	const counts = new Map<unknown, number>();
	if (by === 'saga') for (const { collection } of items) counts.set(collection, (counts.get(collection) ?? 0) + 1);
	for (const media of items) {
		// One film alone is not much of a saga
		const value = by === 'saga' && counts.get(media.collection) === 1 ? null : VALUES[by](media);
		const group = groups.get(value);
		if (group) group.push(media);
		else groups.set(value, [media]);
	}
	const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
	return [...groups].map(([value, items]) => ({ value, items })).sort((a, b) => {
		if (a.value === null || b.value === null) return a.value === b.value ? 0 : a.value === null ? 1 : -1;
		if (typeof a.value === 'number' && typeof b.value === 'number') return isUp ? a.value - b.value : b.value - a.value;
		return collator.compare(String(a.value), String(b.value));
	});
}
