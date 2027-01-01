import { isValidDate } from './dates';
import { isObject, toObjects, type Json } from './json';
import { dated, mergeTitles, newTitle, toDay, toRating, type ImportedTitle, type SeenUpTo } from './importedTitle';
import { toNumber, toText } from './frontmatter';

const STATUSES: [RegExp, string][] = [[/plan/, 'Watchlist'], [/watching/, 'In Progress'], [/hold/, 'Paused'], [/drop|not ?interest/, 'Incomplete'], [/complet/, 'Complete']];
const statusOf = (value: unknown) => STATUSES.find(([pattern]) => pattern.test(toText(value).toLowerCase()))?.[1] ?? 'Watchlist';
const dayOf = (value: unknown) => isValidDate(toText(value)) ? toText(value) : toDay(value);
const isId = (value: unknown) => /^tt\d+$/.test(toText(value)) ? toText(value) : '';

// "S01E04", and "E4" for an anime
function lastSeen(value: unknown): SeenUpTo | null {
	const match = /(?:s(\d+)\s*)?e(\d+)/i.exec(toText(value));
	return match ? { season: Number(match[1] ?? 1), number: Number(match[2]) } : null;
}

function finish(title: ImportedTitle, date: string | null, comment: string): ImportedTitle {
	const isDone = title.status === 'Complete';
	return { ...title, isWatched: isDone, viewings: isDone && date ? [{ date, rating: null, comment }] : [], comment: isDone && date ? '' : comment };
}

export const isSimklCsv = (columns: Record<string, string>) => 'SIMKL_ID' in columns;

export function readSimklCsv(rows: Record<string, string>[]): ImportedTitle[] {
	return joinSeasons(rows.map(row => {
		const kind = toText(row['Type']).toLowerCase();
		const status = statusOf(row['Watchlist']);
		return finish(newTitle({
			// An anime can be a film: TMDB decides
			type: /movie|film/.test(kind) ? 'Movie' : /tv|show|series/.test(kind) ? 'Series' : null,
			title: toText(row['Title']), year: toNumber(row['Year']), tmdbId: toNumber(row['TMDB']) || null, tvdbId: toNumber(row['TVDB']) || null, imdbId: isId(row['IMDB']),
			rating: toRating(row['Rating'], 10), status, seenUpTo: ['Watchlist', 'Complete'].includes(status) ? null : lastSeen(row['LastEpWatched']),
		}), dayOf(row['WatchedDate']), toText(row['Memo']));
	}));
}

// Its numbers on TMDB, when the account was asked for them
function placeOf(episode: Json, season: number): { season: number; number: number } {
	const tmdb = isObject(episode['tmdb']) ? episode['tmdb'] : {};
	const there = { season: toNumber(tmdb['season']) ?? -1, number: toNumber(tmdb['episode']) ?? 0 };
	return there.season >= 0 && there.number > 0 ? there : { season, number: toNumber(episode['number']) ?? 0 };
}

export const isSimklJson = (data: unknown): data is Json => isObject(data) && ['shows', 'anime', 'movies'].some(name => toObjects(data[name]).some(item => 'status' in item && (isObject(item['show']) || isObject(item['movie']))));

export function readSimklJson(data: Json): ImportedTitle[] {
	return joinSeasons(['movies', 'shows', 'anime'].flatMap(name => toObjects(data[name]).flatMap(item => {
		const media = isObject(item['movie']) ? item['movie'] : item['show'];
		if (!isObject(media)) return [];
		const isMovie = isObject(item['movie']) || item['anime_type'] === 'movie';
		// A show being watched again would lose the episodes of the first time
		if (item['is_rewatch'] === true && !isMovie) return [];
		const ids = isObject(media['ids']) ? media['ids'] : {};
		const mapped = Array.isArray(item['mapped_tvdb_seasons']) ? item['mapped_tvdb_seasons'] as unknown[] : [];
		const onlySeason = mapped.length === 1 ? toNumber(mapped[0]) : null;
		const episodes = toObjects(item['seasons']).flatMap(season => toObjects(season['episodes']).map(episode => ({
			...placeOf(episode, onlySeason ?? toNumber(season['number']) ?? -1), ...dated(dayOf(episode['watched_at'])),
		}))).filter(({ season, number }) => season >= 0 && number > 0);
		const count = toNumber(item['watched_episodes_count']) ?? 0;
		const memo = isObject(item['memo']) ? toText(item['memo']['text']) : '';
		return [finish(newTitle({
			type: isMovie ? 'Movie' : 'Series', title: toText(media['title']), year: toNumber(media['year']),
			tmdbId: toNumber(ids['tmdb']) || null, tvdbId: isMovie ? null : toNumber(ids['tvdb']) || null, imdbId: isId(ids['imdb']),
			rating: toRating(item['user_rating'], 10), status: statusOf(item['status']),
			// The file can hold a part of the episodes only: the count is right when there is more
			episodes: isMovie || episodes.length < count ? [] : episodes,
			seenUpTo: isMovie || count === 0 || episodes.length >= count ? null : { count },
		}), dayOf(item['last_watched_at']), memo)];
	})));
}

// On Simkl, each season of an anime is a title of its own. TMDB has one show.
function joinSeasons(titles: ImportedTitle[]): ImportedTitle[] {
	const groups = new Map<string, ImportedTitle[]>();
	titles.forEach((title, i) => {
		const key = title.tmdbId !== null && title.type !== 'Movie' ? `${title.type}-${title.tmdbId}` : `#${i}`;
		groups.set(key, [...(groups.get(key) ?? []), title]);
	});
	return Array.from(groups.values(), group => {
		const [first, ...others] = group;
		const joined = others.reduce(mergeTitles, first as ImportedTitle);
		if (others.length === 0 || group.every(({ status }) => status === joined.status)) return withCount(joined, group);
		const comment = Array.from(new Set([joined.comment, ...joined.viewings.map(viewing => viewing.comment)])).filter(Boolean).join('\n\n');
		return withCount({ ...joined, comment, isWatched: false, viewings: [], status: group.some(({ status }) => status !== 'Watchlist') ? 'In Progress' : 'Watchlist' }, group);
	});
}

function withCount(joined: ImportedTitle, group: ImportedTitle[]): ImportedTitle {
	if (group.length === 1) return joined;
	const counts = group.map(({ seenUpTo }) => seenUpTo && 'count' in seenUpTo ? seenUpTo.count : 0);
	const count = counts.reduce((a, b) => a + b, 0);
	return count > 0 ? { ...joined, seenUpTo: { count } } : joined;
}
