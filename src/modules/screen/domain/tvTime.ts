import { parseCsv } from './csv';
import { joinDates, type WatchedEpisode } from './episodeDates';
import { toObjects, type Json } from './json';
import { newTitle, toDay, type ImportedTitle } from './importedTitle';
import { toNumber, toText } from './frontmatter';
import { splitYear } from './table';
import type { EpisodeNote } from './episodeNotes';

type Row = Record<string, string>;
interface Show { name: string; tvdbId: number | null; episodes: Map<string, WatchedEpisode>; last: { season: number; number: number } | null; isStopped: boolean; isLater: boolean; isFollowed: boolean; isFavorite: boolean; comments: string[]; notes: Map<string, EpisodeNote>; lists: ImportedTitle['lists'] }
interface Film { title: string; year: number | null; isSeen: boolean; dates: Set<string>; isTracked: boolean; isFavorite: boolean; comments: string[]; lists: ImportedTitle['lists'] }

// The zip holds dozens of files. These ones tell what was watched.
const FILES = /(^|\/)(lists-prod-lists|comments-prod-comments|(episode|show)_comment|ratings-live-votes|tracking-prod-records(-v2)?|(show_)?seen_episode(_latest|_source)?|rewatched_episode|followed_tv_show|user_tv_show_data|user_show_special_status)\.csv$/i;
export const isTvTime = (name: string) => FILES.test(name);

// More films than this on one day: someone filling their account, not a day at the cinema
const DAY_LIMIT = 5;

// Too many films on one day: the dates are left out and only offered
export function withoutBulkDays(titles: ImportedTitle[]): ImportedTitle[] {
	const perDay = new Map<string, number>();
	for (const { date } of titles.flatMap(({ viewings }) => viewings)) perDay.set(date, (perDay.get(date) ?? 0) + 1);
	return titles.map(title => ({ ...title, viewings: title.viewings.filter(({ date }) => (perDay.get(date) ?? 0) <= DAY_LIMIT), markedOn: title.markedOn ?? title.viewings[0]?.date ?? null }));
}

// These files only complete the others
const SIDE_FILES = /(^|\/)(lists-prod-lists|comments-prod-comments|(episode|show)_comment|ratings-live-votes)\.csv$/i;

// "[map[id:1 name:My list s_key:x type:series]]", or the same in JSON
const LIST_KEYS = 'created_at|description|fanart|is_public|name|order|posters|s_key|type|updated_at|user_id|uuid|id';
function readMaps(text: string): Json[] {
	try {
		return toObjects(JSON.parse(text));
	} catch {
		return text.split('map[').slice(1).map(part => Object.fromEntries(Array.from(part.replace(/\]+\s*$/, '').matchAll(new RegExp(`(?:^|\\s)(${LIST_KEYS}):(.*?)(?=\\s(?:${LIST_KEYS}):|$)`, 'gs')), ([, key = '', value = '']) => [key, value.trim() === '<nil>' ? '' : value.trim()])));
	}
}

const isYes = (value: string | undefined) => /^(true|1|yes|t)$/i.test(value ?? '');
const isNo = (value: string | undefined) => /^(false|0|no|f)$/i.test(value ?? '');

// "1.615156952e+09" is in seconds
function dayOf(value: string | undefined): string | null {
	const text = (value ?? '').trim();
	const seconds = /^[\d.]+(e\+?\d+)?$/i.test(text) ? Number(text) : NaN;
	if (seconds > 0 && seconds < 1e11) return toDay(new Date(seconds * 1000).toISOString());
	return /^\d{4}-/.test(text) ? toDay(text) : null;
}

export function readTvTime(files: { name: string; text: string }[]): ImportedTitle[] {
	const shows = new Map<string, Show>();
	const films = new Map<string, Film>();
	// Its lists only have these
	const filmIds = new Map<string, Film>();

	const showOf = (row: Row): Show | null => {
		const name = toText(row['series_name'] || row['tv_show_name']).trim();
		if (!name) return null;
		const show = shows.get(name.toLowerCase()) ?? { name, tvdbId: null, episodes: new Map(), last: null, isStopped: false, isLater: false, isFollowed: false, isFavorite: false, comments: [], notes: new Map(), lists: [] };
		shows.set(name.toLowerCase(), show);
		// Their ids are the ones of TheTVDB
		show.tvdbId ??= toNumber(row['s_id'] || row['series_id'] || row['tv_show_id']) || null;
		return show;
	};
	const readShow = (row: Row) => {
		const show = showOf(row);
		if (!show) return;
		const season = toNumber(row['season_number'] || row['episode_season_number'] || row['s_no']);
		const number = toNumber(row['episode_number'] || row['ep_no']);
		if (season !== null && number !== null) {
			// Some collections use the year as a season: TMDB has no such episode
			if (season < 0 || season >= 1900 || number <= 0) return;
			if (row['type'] === 'last-episode-watched') show.last = { season, number };
			else if (!row['type'] || /^(re)?watch/.test(row['type'])) {
				const key = `${season}-${number}`;
				const date = dayOf(row['watch_date']) ?? dayOf(row['created_at']);
				const dates = joinDates(show.episodes.get(key)?.dates, date ? [date] : []);
				show.episodes.set(key, { season, number, ...(dates.length > 0 ? { dates } : {}) });
			}
			return;
		}
		const last = /\bep_no:(\d+)\b.*\bs_no:(\d+)\b/.exec(row['most_recent_ep_watched'] ?? '');
		if (last) show.last = { season: Number(last[2]), number: Number(last[1]) };
		const status = toText(row['status']);
		show.isStopped ||= isYes(row['is_archived']) || isYes(row['archived']);
		show.isLater ||= isYes(row['is_for_later']) || status === 'for_later';
		// Opened once in the app, but never added
		show.isFavorite ||= isYes(row['is_favorited']) || status === 'favorite';
		show.isFollowed ||= !isNo(row['is_followed'] ?? row['active']);
	};
	const filmOf = (row: Row): Film => {
		const { title, year } = splitYear(toText(row['movie_name']).trim());
		const released = toNumber(/^\d{4}(?=-)/.exec(row['release_date'] ?? '')?.[0]);
		const key = `${title.toLowerCase()}-${released ?? year ?? ''}`;
		const film = films.get(key) ?? { title, year: released ?? year, isSeen: false, dates: new Set(), isTracked: false, isFavorite: false, comments: [], lists: [] };
		films.set(key, film);
		const uuid = row['entity_uuid'] || row['uuid'];
		if (uuid) filmIds.set(uuid, film);
		return film;
	};
	const readFilm = (row: Row) => {
		const film = filmOf(row);
		film.isTracked = true;
		if (!/^(re)?watch$/.test(row['type'] ?? '')) return;
		film.isSeen = true;
		const date = dayOf(row['watch_date']) ?? dayOf(row['created_at']);
		if (date) film.dates.add(date);
	};
	const readComment = (row: Row) => {
		const text = toText(row['text'] || row['comment']).trim();
		if (!text) return;
		if (toText(row['movie_name']).trim()) return void filmOf(row).comments.push(text);
		// In the file of comments, the ids are not the ones of the show
		const show = showOf({ series_name: row['series_name'] ?? '', tv_show_name: row['tv_show_name'] ?? '', tv_show_id: row['tv_show_id'] ?? '' });
		const season = toNumber(row['episode_season_number'] || row['season_number']);
		const number = toNumber(row['episode_number']);
		if (!show) return;
		if (season === null || number === null || season < 0 || season >= 1900 || number <= 0) return void show.comments.push(text);
		const key = `${season}-${number}`;
		show.notes.set(key, { season, number, rating: null, comment: [show.notes.get(key)?.comment, text].filter(Boolean).join('\n\n') });
	};
	// One line describes the lists, then each list has its own
	const readLists = (rows: Row[]) => {
		const about = rows.find(row => row['s_key'] === 'collection');
		const names = new Map(readMaps(about?.['lists'] || about?.['objects'] || '').map(list => [toText(list['s_key']), toText(list['name'])]));
		const showIds = new Map(Array.from(shows.values(), show => [String(show.tvdbId), show]));
		for (const row of rows) {
			const key = row['s_key'] ?? '';
			const isFavorite = /^favorite-(movies|series)$/.test(key);
			const name = names.get(key);
			if (!isFavorite && !name) continue;
			readMaps(row['objects'] ?? '').forEach((item, position) => {
				const title = item['type'] === 'series' ? showIds.get(toText(item['id'])) : filmIds.get(toText(item['uuid']));
				if (!title) return;
				if (isFavorite) title.isFavorite = true;
				else if (name) title.lists.push({ name, position });
			});
		}
	};
	for (const { text } of files.filter(({ name }) => !SIDE_FILES.test(name))) {
		for (const row of parseCsv(text)) {
			if (toText(row['movie_name']).trim()) readFilm(row);
			else readShow(row);
		}
	}

	const lists: Row[] = [];
	for (const { name, text } of files.filter(({ name }) => SIDE_FILES.test(name))) {
		for (const row of parseCsv(text)) {
			if (/lists-prod/i.test(name)) lists.push(row);
			else if (/ratings-live/i.test(name)) { if (toText(row['movie_name']).trim()) filmOf(row); }
			else readComment(row);
		}
	}
	readLists(lists);

	const perDay = new Map<string, number>();
	for (const date of Array.from(films.values()).flatMap(({ dates }) => Array.from(dates))) perDay.set(date, (perDay.get(date) ?? 0) + 1);
	return [
		...Array.from(films.values()).filter(({ isTracked, isFavorite, comments, lists }) => isTracked || isFavorite || comments.length + lists.length > 0).map(({ title, year, isSeen, dates, isTracked, isFavorite, comments, lists }) => {
			const all = Array.from(dates).sort();
			const sure = all.filter(date => (perDay.get(date) ?? 0) <= DAY_LIMIT);
			return newTitle({
				type: 'Movie', title, year, isWatched: isSeen, status: isSeen ? 'Watched' : isTracked ? 'Watchlist' : '', isOnlyListed: !isTracked, isFavorite, comment: comments.join('\n\n'), lists,
				viewings: sure.map(date => ({ date, rating: null, comment: '' })), markedOn: all[0] ?? null,
			});
		}),
		...Array.from(shows.values()).flatMap(({ name, tvdbId, episodes, last, isStopped, isLater, isFollowed, isFavorite, comments, notes, lists }) => {
			const hasStarted = episodes.size > 0 || last !== null;
			const isOnlyListed = !hasStarted && !isStopped && !isLater && !isFollowed;
			if (isOnlyListed && !isFavorite && comments.length + notes.size + lists.length === 0) return [];
			return newTitle({
				isOnlyListed, isFavorite, comment: comments.join('\n\n'), lists, episodeNotes: Array.from(notes.values()),
				type: 'Series', ...splitYear(name), tvdbId, episodes: Array.from(episodes.values()), seenUpTo: episodes.size > 0 ? null : last,
				status: isStopped ? 'Incomplete' : hasStarted ? (isLater ? 'Paused' : 'In Progress') : isOnlyListed ? '' : 'Watchlist',
			});
		}),
	];
}
