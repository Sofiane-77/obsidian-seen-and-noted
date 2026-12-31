import { placeParts, type AnimeIds, type AnimeList, type EpisodePart } from './anime';
import type { LocalTitle, Outgoing } from './remote';

// MyAnimeList has one title per season and only counts episodes. What a note says, title by title.
export interface MalTitle { id: number; ids: AnimeIds; total: number }
export interface MalChange { id: number; seen: number | null; status: string; score: number | null }
export interface MalEntry { seen: number; status: string; score: number }

const STATUSES: Record<string, string> = { 'In Progress': 'watching', Paused: 'on_hold', Incomplete: 'dropped' };

// Where each title of TMDB is on MyAnimeList, in the order of the seasons
export function malIndex(list: AnimeList): Map<string, { id: number; ids: AnimeIds }[]> {
	const index = new Map<string, { id: number; ids: AnimeIds }[]>();
	const add = (key: string, id: number, ids: AnimeIds) => index.set(key, [...(index.get(key) ?? []), { id, ids }]);
	for (const [id, ids] of list) {
		if (ids.movie) add(`Movie-${ids.movie}`, id, ids);
		else if (ids.tv) add(`Series-${ids.tv}`, id, ids);
	}
	for (const titles of index.values()) titles.sort((a, b) => (a.ids.season ?? 0) - (b.ids.season ?? 0) || a.ids.offset - b.ids.offset);
	return index;
}

// Only what moves forward: a lower number of episodes is never sent
export function malChanges(title: LocalTitle, sent: Pick<Outgoing, 'rating' | 'status'>, parts: readonly MalTitle[], counts: { season: number; episodes: number }[], known: (id: number) => MalEntry | undefined, seasonRating: (season: number) => number | null): MalChange[] {
	const change = (id: number, seen: number, total: number, score: number | null, isFirst: boolean): MalChange[] => {
		const before = known(id);
		const isDone = total > 0 && seen >= total;
		const moved = seen > (before?.seen ?? 0) ? seen : null;
		const own = isDone ? 'completed' : seen > 0 ? STATUSES[title.status] ?? 'watching' : title.status === 'Watchlist' && isFirst ? 'plan_to_watch' : '';
		// A status that is there and that nobody has changed here stays
		const canSay = own && own !== before?.status && before?.status !== 'completed' && (!before || moved !== null || (sent.status !== '' && own !== 'plan_to_watch'));
		const newScore = score !== null && score !== before?.score && (!before?.score || sent.rating !== null) && (before || moved !== null || canSay) ? score : null;
		return moved === null && !canSay && newScore === null ? [] : [{ id, seen: moved, status: canSay ? own : '', score: newScore }];
	};
	if (title.type === 'Movie') return parts.flatMap(({ id }, i) => i === 0 ? change(id, title.isSeen ? 1 : 0, 1, title.rating, true) : []);

	const wanted = parts.map(({ ids, total }): EpisodePart => ({ title: '', season: ids.season, offset: ids.offset, seen: total, total, isGuess: false, start: null, end: null }));
	const seen = new Set(title.episodes.map(({ season, number }) => `${season}x${number}`));
	const main = parts.filter(({ ids }) => ids.season !== 0);
	const isWhole = title.status === 'Watched' && title.episodes.length === 0;
	return parts.flatMap((part, i) => {
		const { id, ids, total } = part;
		// The other parts say where this one starts
		const places = placeParts(wanted.map((other, j) => j === i ? other : { ...other, seen: 0 }), counts).episodes;
		let count = 0;
		// Without a hole: the site only knows how far
		while (count < places.length && seen.has(`${places[count]?.season}x${places[count]?.number}`)) count++;
		if (isWhole && ids.season !== 0) count = total;
		const alone = main.length === 1 && main[0] === part;
		const score = alone ? title.rating : ids.season !== null && ids.season > 0 && main.filter(other => other.ids.season === ids.season).length === 1 ? seasonRating(ids.season) : null;
		return change(id, count, total, score, main[0] === part);
	});
}
