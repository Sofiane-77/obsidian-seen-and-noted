import { fieldOf, isFieldKey, sortValue, type FieldKey, type OwnField } from './fields';
import type { Media } from './media';

export const SORTS = ['watched', 'title', 'rating', 'average', 'release', 'runtime', 'added'] as const;
export type Sort = typeof SORTS[number] | FieldKey;

const VALUES: Record<Exclude<typeof SORTS[number], 'title' | 'added'>, (media: Media) => string | number | null> = {
	watched: media => media.watched[media.watched.length - 1] ?? null,
	rating: media => media.rating,
	average: media => media.average,
	release: media => media.releaseDate,
	runtime: media => media.runtime,
};

// addedAt: when the note was made, which only Obsidian knows
// Titles without a value always come last, whatever the direction
export function sortMedia(items: Media[], sort: Sort, descending: boolean, addedAt: (media: Media) => number | null = () => null, fields: readonly OwnField[] = []): Media[] {
	const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
	const byTitle = (a: Media, b: Media) => collator.compare(a.title, b.title) || a.path.localeCompare(b.path);
	const direction = descending ? -1 : 1;
	if (sort === 'title') return [...items].sort((a, b) => direction * byTitle(a, b));

	const field = isFieldKey(sort) ? fieldOf(sort, fields) : undefined;
	const read = isFieldKey(sort) ? ({ own }: Media) => field ? sortValue(field, own) : null : sort === 'added' ? addedAt : VALUES[sort];
	// Read once for each title, not at every comparison: some are costly to get
	return items.map(media => ({ media, value: read(media) })).sort(({ media: a, value: left }, { media: b, value: right }) => {
		if (left === null || right === null) {
			return left === right ? byTitle(a, b) : left === null ? 1 : -1;
		}
		return left === right ? byTitle(a, b) : direction * (left < right ? -1 : 1);
	}).map(({ media }) => media);
}
