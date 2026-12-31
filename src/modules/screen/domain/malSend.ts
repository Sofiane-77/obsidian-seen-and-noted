import { placeParts, type AnimeIds, type AnimeList, type EpisodePart } from './anime';
import type { LocalTitle, Outgoing } from './remote';

// MyAnimeList and AniList have one title per season and only counts episodes. What a note says, title by title.
export interface MalTitle { id: number; ids: AnimeIds; total: number }
export interface MalChange { id: number; seen: number | null; status: string; score: number | null; start: string | null; end: string | null }
export interface MalEntry { seen: number; status: string; score: number }

const STATUSES: Record<string, string> = { 'In Progress': 'watching', Paused: 'on_hold', Incomplete: 'dropped' };

// Where each title of TMDB is on the site, in the order of the seasons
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

const mainOf = <T extends { ids: AnimeIds }>(parts: readonly T[]) => parts.filter(({ ids }) => ids.season !== 0);
const isOnly = (parts: readonly { ids: AnimeIds }[], season: number | null) => season !== null && season > 0 && parts.filter(({ ids }) => ids.season === season).length === 1;

export function takesRating({ type }: LocalTitle, parts: readonly { ids: AnimeIds }[], seasonRating: (season: number) => number | null): boolean {
	const main = mainOf(parts);
	return type === 'Movie' ? parts.length > 0 : main.length === 1 || main.some(({ ids: { season } }) => season !== null && isOnly(main, season) && seasonRating(season) !== null);
}

// Only what moves forward: a lower number of episodes is never sent
export function malChanges(title: LocalTitle, sent: Pick<Outgoing, 'rating' | 'status' | 'isWithoutViewings'>, parts: readonly MalTitle[], counts: { season: number; episodes: number }[], known: (id: number) => MalEntry | undefined, seasonRating: (season: number) => number | null): MalChange[] {
	const change = (id: number, seen: number, total: number, score: number | null, isFirst: boolean, start: string | null, end: string | null): MalChange[] => {
		const before = known(id);
		const isDone = total > 0 && seen >= total;
		const moved = !sent.isWithoutViewings && seen > (before?.seen ?? 0) ? seen : null;
		const own = isDone ? 'completed' : seen > 0 || (isFirst && title.status in STATUSES) ? STATUSES[title.status] ?? 'watching' : title.status === 'Watchlist' && isFirst ? 'plan_to_watch' : '';
		// A status that is there and that nobody has changed here stays
		const canSay = own && own !== before?.status && before?.status !== 'completed' && (!sent.isWithoutViewings || sent.status !== '') && (!before || moved !== null || (sent.status !== '' && own !== 'plan_to_watch'));
		const newScore = score !== null && score !== before?.score && (!before?.score || sent.rating !== null) && (before || moved !== null || canSay) ? score : null;
		return moved === null && !canSay && newScore === null ? [] : [{ id, seen: moved, status: canSay ? own : '', score: newScore, start, end: isDone && (!start || !end || start <= end) ? end : null }];
	};
	if (title.type === 'Movie') return parts.flatMap(({ id }, i) => i === 0 ? change(id, title.isSeen ? 1 : 0, 1, title.rating, true, null, title.days[0] ?? null) : []);

	const wanted = parts.map(({ ids, total }): EpisodePart => ({ title: '', season: ids.season, offset: ids.offset, seen: total, total, isGuess: false, start: null, end: null }));
	const seen = new Map(title.episodes.map(({ season, number, date }) => [`${season}x${number}`, date]));
	const nameOf = (place: { season: number; number: number } | undefined) => `${place?.season}x${place?.number}`;
	const main = mainOf(parts);
	const isWhole = title.status === 'Watched' && title.episodes.length === 0;
	return parts.flatMap((part, i) => {
		const { id, ids, total } = part;
		// The other parts say where this one starts
		const places = placeParts(wanted.map((other, j) => j === i ? other : { ...other, seen: 0 }), counts).episodes;
		let count = 0;
		// Without a hole: the site only knows how far
		while (count < places.length && seen.has(nameOf(places[count]))) count++;
		if (isWhole && ids.season !== 0) count = total;
		const alone = main.length === 1 && main[0] === part;
		const score = alone ? title.rating : ids.season !== null && isOnly(main, ids.season) ? seasonRating(ids.season) : null;
		return change(id, count, total, score, main[0] === part, seen.get(nameOf(places[0])) ?? null, seen.get(nameOf(places[count - 1])) ?? null);
	});
}
