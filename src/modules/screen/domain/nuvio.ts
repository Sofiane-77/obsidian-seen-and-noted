import type { WatchedEpisode } from './episodeDates';
import { toNumber, toText } from './frontmatter';
import { dayAt, tickedTogether, type PlayerTitle } from './player';
import { episodeOf, idsOf, typeOfContent } from './stremio';

export interface NuvioProfile { index: number; name: string }
// The account the user is connected to. Its access is kept apart, with the keys.
export interface NuvioAccount { url: string; key: string; profiles: NuvioProfile[]; profile: number }

type Row = Record<string, unknown>;
export interface NuvioLibrary { library: Row[]; progress: Row[]; watched: Row[] }

// Seconds or milliseconds, depending on where it was written
export function timeAt(value: unknown): number | null {
	const time = toNumber(value);
	return time === null || time <= 0 ? null : time >= 1e11 ? time : time * 1000;
}
// No video lasts 36 seconds, none lasts ten hours
const minutesOf = (value: number, duration: number) => value / (duration < 36_000 ? 60 : 60_000);
const SEEN_SHARE = 0.9;

function episodeAt(row: Row): { season: number; number: number } | null {
	const season = toNumber(row['season'] ?? row['season_number']);
	const number = toNumber(row['episode'] ?? row['episode_number']);
	return season !== null && number !== null && season >= 0 && number > 0 ? { season, number } : episodeOf(row['video_id']);
}

export function nuvioTitles({ library, progress, watched }: NuvioLibrary): PlayerTitle[] {
	const groups = new Map<string, { kept: Row | null; progress: Row[]; watched: Row[] }>();
	const groupOf = (row: Row) => {
		const id = toText(row['content_id']);
		const group = groups.get(id) ?? { kept: null, progress: [], watched: [] };
		if (id) groups.set(id, group);
		return group;
	};
	for (const row of library) groupOf(row).kept = row;
	for (const row of progress) groupOf(row).progress.push(row);
	for (const row of watched) groupOf(row).watched.push(row);

	return Array.from(groups).flatMap(([id, group]): PlayerTitle[] => {
		const rows = [group.kept, ...group.watched, ...group.progress].filter((row): row is Row => row !== null);
		const type = rows.map(row => typeOfContent(row['content_type'])).find(Boolean);
		const ids = idsOf(id, ...rows.map(row => row['video_id']));
		const title = rows.map(row => toText(row['name'] ?? row['title'])).find(Boolean) ?? '';
		// Without a name or a number, nothing can find it
		if (!type || (!title && !ids.imdbId && ids.tmdbId === null)) return [];
		const plays = group.progress.map(row => ({ row, position: toNumber(row['position']) ?? 0, duration: toNumber(row['duration']) ?? 0 }));
		const base = {
			type, title, year: toNumber(/\d{4}/.exec(toText(group.kept?.['release_info']))?.[0]), ...ids, isKept: group.kept !== null, isUnreadable: false,
			minutes: plays.reduce((sum, { position, duration }) => sum + minutesOf(position, duration), 0),
		};
		const finished = plays.filter(({ position, duration }) => duration > 0 && position / duration >= SEEN_SHARE).map(({ row }) => ({ row, time: timeAt(row['last_watched']) }));
		const seen = [...group.watched.map(row => ({ row, time: timeAt(row['watched_at']) })), ...finished];
		const last = Math.max(0, ...seen.map(({ time }) => time ?? 0)) || null;
		if (type === 'Movie') return [{ ...base, isSeen: seen.length > 0, seenAt: last, markedAt: last, episodes: [] }];
		const found = new Map<string, { episode: WatchedEpisode; time: number | null }>();
		for (const { row, time } of seen) {
			const episode = episodeAt(row);
			if (!episode) continue;
			const key = `${episode.season}-${episode.number}`;
			found.set(key, { episode, time: Math.max(time ?? 0, found.get(key)?.time ?? 0) || null });
		}
		const list = Array.from(found.values());
		const ticked = tickedTogether(list.map(({ time }) => time));
		const episodes = list.map(({ episode, time }, i) => {
			const day = ticked[i] ? null : dayAt(time);
			return { ...episode, ...(day ? { dates: [day] } : {}) };
		});
		// A show ticked as a whole does not say which episodes
		return [{ ...base, isSeen: seen.length > 0 && episodes.length === 0, seenAt: last, markedAt: last, episodes }];
	});
}
