import type { WatchedEpisode } from './episodeDates';
import { isObject } from './imports';
import { type MediaType } from './media';
import { toNumber, toText } from './frontmatter';
import { dayAt, type PlayerTitle } from './player';

export interface StremioState {
	lastWatched?: string | null;
	timeWatched?: number;
	timeOffset?: number;
	overallTimeWatched?: number;
	timesWatched?: number;
	flaggedWatched?: number;
	duration?: number;
	video_id?: string | null;
	watched?: string | null;
}
export interface StremioItem { _id?: string; name?: string; type?: string; year?: string | number; removed?: boolean; temp?: boolean; _mtime?: string | number; state?: StremioState }
export interface StremioVideo { id?: string; season?: number; episode?: number; number?: number; released?: string }

// The share of a film after which Stremio itself says it is seen
const SEEN_SHARE = 0.7;
const MINUTE = 60_000;

export type DecodeBase64 = (base64: string) => ArrayBuffer;

export const typeOfContent = (type: unknown): MediaType | null => {
	const name = toText(type).toLowerCase();
	return ['movie', 'film'].includes(name) ? 'Movie' : ['series', 'tv', 'show'].includes(name) ? 'Series' : null;
};

// "tt0113277", "tt0944947:1:2" or "tmdb:949". The others, like "kitsu:1", are found by their name.
export function idsOf(...ids: unknown[]): { tmdbId: number | null; imdbId: string } {
	const texts = ids.map(toText);
	return {
		imdbId: texts.map(id => /^tt\d{5,}(?=$|:)/.exec(id)?.[0] ?? '').find(Boolean) ?? '',
		tmdbId: Number(texts.map(id => /^tmdb:(?:movie:|tv:|series:)?(\d+)(?=$|:)/i.exec(id)?.[1] ?? '').find(Boolean)) || null,
	};
}

// "tt19854762:2:8"
export function episodeOf(videoId: unknown): { season: number; number: number } | null {
	const [, season, number] = /:(\d+):(\d+)$/.exec(toText(videoId)) ?? [];
	return season !== undefined && Number(number) > 0 ? { season: Number(season), number: Number(number) } : null;
}

export const timeOf = (value: unknown): number | null => {
	const time = typeof value === 'number' ? value : Date.parse(toText(value));
	return Number.isFinite(time) && time > 0 ? time : null;
};

async function inflate(base64: string, decode: DecodeBase64): Promise<Uint8Array | null> {
	try {
		return new Uint8Array(await new Response(new Blob([decode(base64)]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
	} catch {
		return null;
	}
}

// The order Stremio counts in
function inOrder(videos: StremioVideo[]): (WatchedEpisode & { id: string })[] {
	return videos.map(video => ({ id: toText(video.id), season: toNumber(video.season) ?? 0, number: toNumber(video.episode ?? video.number) ?? 0, released: toText(video.released) }))
		.filter(({ id, season, number }) => id && season > 0 && number > 0)
		.sort((a, b) => a.season - b.season || a.number - b.number || a.released.localeCompare(b.released))
		.map(({ id, season, number }) => ({ id, season, number }));
}

// Stremio writes "last episode:count:bits", one bit per episode. Episodes added since then shift nothing: the count starts
// from the last one. Null: the list of episodes does not match, and a wrong tick is worse than none.
export async function readEpisodes({ watched, video_id, timesWatched = 0, lastWatched }: StremioState, videos: StremioVideo[], decode: DecodeBase64): Promise<WatchedEpisode[] | null> {
	const [, last = '', length = '', data = ''] = /^(.+):(\d+):([A-Za-z0-9+/=]*)$/.exec(toText(watched)) ?? [];
	if (!last) return timesWatched > 0 ? null : [];
	const episodes = inOrder(videos);
	const offset = Number(length) - 1 - episodes.findIndex(({ id }) => id === last);
	if (!episodes.some(({ id }) => id === last) || offset < 0) return null;
	const current = episodeOf(video_id);
	if (current && current.season > 0 && !episodes.some(({ id }) => id === video_id)) return null;
	const bits = await inflate(data, decode);
	if (!bits) return null;
	const seen = episodes.filter((_, i) => (((bits[(i + offset) >> 3] ?? 0) >> ((i + offset) & 7)) & 1) === 1);
	if (seen.length === 0 && timesWatched > 0) return null;
	// The only date Stremio keeps for a show is the one of the last episode played
	const day = dayAt(timeOf(lastWatched));
	return seen.map(({ id, season, number }) => ({ season, number, ...(day && id === video_id ? { dates: [day] } : {}) }));
}

export const hasEpisodes = ({ type, state }: StremioItem) => typeOfContent(type) === 'Series' && (toText(state?.watched) !== '' || (state?.timesWatched ?? 0) > 0);

// seen: what readEpisodes found, by id. A show that is not there, or null, could not be read.
export function stremioTitles(items: StremioItem[], seen: Map<string, WatchedEpisode[] | null>): PlayerTitle[] {
	return items.flatMap((item): PlayerTitle[] => {
		const { state: kept, name, removed, temp } = item;
		const state = isObject(kept) ? kept as StremioState : {};
		const type = typeOfContent(item.type);
		const id = toText(item._id);
		if (!type || !id || !toText(name)) return [];
		const { flaggedWatched = 0, timesWatched = 0, timeWatched = 0, timeOffset = 0, overallTimeWatched = 0, duration = 0 } = state;
		const longest = Math.max(timeWatched, timeOffset);
		const share = duration > 0 ? longest / duration : 0;
		const played = Math.max(longest, overallTimeWatched);
		const isMovie = type === 'Movie';
		const isSeen = isMovie && (flaggedWatched > 0 || timesWatched > 0 || share >= SEEN_SHARE);
		// Ticked by hand, or started again and not finished: the day is not one of a viewing
		const isDated = isSeen && played > 0 && !(timeOffset > 0 && duration > 0 && timeOffset / duration < SEEN_SHARE);
		const last = played > 0 || isSeen ? timeOf(state.lastWatched) : null;
		const episodes = isMovie || !hasEpisodes(item) ? [] : seen.get(id) ?? null;
		return [{
			type, title: toText(name), year: toNumber(toText(item.year).slice(0, 4)), ...idsOf(id, state.video_id), isKept: !removed && !temp, isSeen,
			minutes: played / MINUTE, seenAt: isDated ? last : null, markedAt: last, episodes: episodes ?? [], isUnreadable: episodes === null,
		}];
	});
}
