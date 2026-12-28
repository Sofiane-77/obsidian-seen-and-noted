import { WATCHED_STATUSES, type Media, type MediaType } from './media';

// Each title finds its place in the ranking by being compared with the one in the middle of the
// places left, so 136 films need about 7 duels each, and fewer thanks to the ratings.
export interface Range { low: number; high: number }
type Rated = Pick<Media, 'rating'>;

// A film rated 5 is not compared with one rated 3, unless the ranking already says otherwise
export function startRange(ranking: Rated[], { rating }: Rated): Range {
	const all = { low: 0, high: ranking.length };
	if (rating === null) return all;
	let low = 0;
	let high = ranking.length;
	ranking.forEach((other, i) => {
		if (other.rating === null) return;
		if (other.rating >= rating + 1) low = i + 1;
		if (other.rating <= rating - 1) high = Math.min(high, i);
	});
	return low <= high ? { low, high } : all;
}

export const isPlaced = ({ low, high }: Range) => low >= high;
export const opponent = ({ low, high }: Range) => Math.floor((low + high) / 2);
export const duelsLeft = ({ low, high }: Range) => Math.ceil(Math.log2(high - low + 1));

export function choose(range: Range, isBetter: boolean): Range {
	const middle = opponent(range);
	return isBetter ? { low: range.low, high: middle } : { low: middle + 1, high: range.high };
}

// Just after the title it equals
export function chooseEqual(range: Range): Range {
	const place = opponent(range) + 1;
	return { low: place, high: place };
}

// The best rated first: the top of the ranking is ready early
export function contenders(items: Media[], type: MediaType, ranking: Pick<Media, 'path'>[], random = Math.random): Media[] {
	const placed = new Set(ranking.map(({ path }) => path));
	return items.filter(media => media.type === type && WATCHED_STATUSES.includes(media.status) && !placed.has(media.path))
		.map(media => ({ media, order: random() }))
		.sort((a, b) => (b.media.rating ?? 0) - (a.media.rating ?? 0) || a.order - b.order).map(({ media }) => media);
}
