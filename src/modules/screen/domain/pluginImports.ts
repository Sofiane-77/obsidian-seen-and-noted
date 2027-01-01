import { isValidDate, toLocalDate } from './dates';
import type { EpisodeNote } from './episodeNotes';
import { joinDates } from './episodeDates';
import { parseSeen } from './episodes';
import { isObject, toObjects, type Json } from './json';
import { joinExtras, newTitle, toDay, toRating, type ImportedTitle } from './importedTitle';
import { commentsOf, leftovers, ownText, watchFields } from './kept';
import { type MediaType } from './media';
import { toList, toNumber, toText, type Frontmatter } from './frontmatter';
import { normalize } from './search';
import { episodeOf, idsOf, typeOfContent } from './stremio';
import { isStartOf, type Viewing } from './viewings';

// What other plugins of the vault saved. Their notes and files are only read.
export interface PluginSource {
	name: string;
	count: number;
	// Ratings out of 5, 10 or 100. The user can correct the guess.
	scale: number;
	read(scale: number): ImportedTitle[];
}
// The text is only read for the plugins that keep the reviews in it
export interface Note { path: string; properties: Frontmatter; text?: string }

const WATCHED = ['watched', 'completed', 'complete', 'finished', 'done', 'seen', 'sedd', 'sedda', 'vu', 'termine', 'comfort_media', 'favorite', 'rewatching'];
const WATCHING = ['watching', 'in progress', 'in_progress', 'current', 'started', 'tittar', 'en cours', 'waiting_for_new_season'];
const PAUSED = ['paused', 'on hold', 'on_hold', 'pausad', 'en pause'];
const STOPPED = ['dropped', 'abandoned', 'avbruten', 'abandonne'];

function statusOf(value: unknown, type: MediaType | null, hasProof: boolean): string {
	const status = normalize(toText(value)).trim();
	if (WATCHED.includes(status)) return type === 'Series' ? 'Complete' : 'Watched';
	if (WATCHING.includes(status)) return 'In Progress';
	if (PAUSED.includes(status)) return 'Paused';
	if (STOPPED.includes(status)) return 'Incomplete';
	// A status of their own, but a rating or a date: it was seen
	return hasProof && type !== 'Series' ? 'Watched' : 'Watchlist';
}

const PLANNED = ['', 'watchlist', 'to-watch', 'to watch', 'towatch', 'plan to watch', 'plan_to_watch', 'planned', 'planning', 'not started', 'not_started', 'unwatched', 'backlog', 'want to watch', 'want_to_watch', 'att se', 'a voir', 'хочу посмотреть'];
const isKnownStatus = (value: unknown) => [...WATCHED, ...WATCHING, ...PAUSED, ...STOPPED, ...PLANNED].includes(normalize(toText(value)).trim());

function dayOf(value: unknown): string | null {
	const text = toText(value);
	return isValidDate(text) ? text : toDay(text);
}

const imdbOf = (value: unknown) => /\btt\d{5,}\b/.exec(toText(value))?.[0] ?? '';
const typeOf = (value: unknown): MediaType | null => ({ movie: 'Movie', film: 'Movie', tv: 'Series', series: 'Series', serie: 'Series', 'tv series': 'Series', 'tv-serie': 'Series' } as Record<string, MediaType>)[toText(value).toLowerCase()] ?? null;
const viewingsOf = (dates: unknown[], comment = ''): Viewing[] => Array.from(new Set(dates.map(dayOf))).filter((date): date is string => date !== null).sort()
	.map((date, i, all) => ({ date, rating: null, comment: i === all.length - 1 ? comment : '' }));

// Only when it says more than the dates
const timesSeen = (count: unknown, dates: number) => joinExtras([{ name: 'timesSeen', value: (toNumber(count) ?? 0) > Math.max(1, dates) ? String(toNumber(count)) : '' }]);
const startedOn = (started: string | null, date: string): Pick<Viewing, 'started'> => started !== null && isStartOf(started, date) ? { started } : {};

export function guessScale(ratings: unknown[]): number {
	const most = Math.max(0, ...ratings.map(rating => toNumber(rating) ?? 0));
	return most > 10 ? 100 : most > 5 ? 10 : 5;
}

function title(values: Partial<ImportedTitle>, status: unknown): ImportedTitle {
	const result = newTitle(values);
	result.status = statusOf(status, result.type, result.rating !== null || result.viewings.length > 0);
	return { ...result, isWatched: ['Watched', 'Complete'].includes(result.status) };
}

// The fields nobody read and the text of the note, next to what was understood
function withRest(record: Json, read: (record: Json) => ImportedTitle, texts: string[] = [], isLeftOut = (_: string): boolean => false): ImportedTitle {
	const { record: watched, used } = watchFields(record);
	const result = read(watched);
	const rest = leftovers(record, used).filter(({ name }) => !isLeftOut(name));
	// A status of their own has no equivalent
	const status = used.has('status') && !isKnownStatus(record['status']) ? [{ name: 'Status', value: toText(record['status']) }] : [];
	const known = [...commentsOf(result), ...Object.values(record).map(toText)];
	return { ...result, extras: joinExtras([...result.extras, ...status, ...rest]), text: texts.map(text => ownText(text, result.title, known)).filter(Boolean).join('\n\n') };
}

// { "1": [1, 2], "2": [1] }
function episodesOf(value: unknown): { season: number; number: number }[] {
	return Object.entries(isObject(value) ? value : {}).flatMap(([season, numbers]) => (Array.isArray(numbers) ? numbers : [])
		.map(number => ({ season: Number(season), number: toNumber(number) ?? 0 }))).filter(({ season, number }) => Number.isInteger(season) && season >= 0 && number > 0);
}

interface Format {
	name: string;
	matches(properties: Frontmatter): boolean;
	rating(properties: Frontmatter): unknown;
	scale?: number;
	// One note can hold a whole year
	count?(note: Note): number;
	read(note: Note, scale: number, all: Note[]): ImportedTitle | ImportedTitle[] | null;
}

const isTrue = (value: unknown) => value === true || value === 'true';
const joined = (...texts: unknown[]) => Array.from(new Set(texts.map(text => toText(text).trim()))).filter(Boolean).join('\n\n');
const has = (properties: Frontmatter, ...names: string[]) => names.some(name => name in properties);
const nameOf = ({ path }: Note) => (path.split('/').pop() ?? path).replace(/\.md$/, '');
const pick = (properties: Frontmatter, ...names: string[]) => names.map(name => properties[name]).find(value => value !== undefined && value !== null);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Reel writes a review under “## 11 Mar 2024 · ★★★★½”
function reelReviews(text: string): Map<string, string> {
	const reviews = new Map<string, string>();
	for (const part of text.split(/^##\s+/m).slice(1)) {
		const [heading = '', ...lines] = part.split(/\r?\n/);
		const [, day = '', month = '', year = ''] = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})(?:\s*·\s*[★½]+)?\s*$/i.exec(heading) ?? [];
		const date = `${year}-${String(MONTHS.indexOf(month.toLowerCase()) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
		const review = lines.join('\n').trim();
		if (isValidDate(date) && review) reviews.set(date, [reviews.get(date), review].filter(Boolean).join('\n\n'));
	}
	return reviews;
}

function betweenMarks(text: string, name: string): string {
	return new RegExp(`<!-- cinevault:${name}:start -->([\\s\\S]*?)<!-- cinevault:${name}:end -->`).exec(text)?.[1]?.trim() ?? '';
}

// - 2026-11-02 — ★4.0/5 — a note
const VAULT_LINE = /^\s*[-*]\s*(\d{4}-\d{2}-\d{2})(?:\s*—\s*★\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?))?(?:\s*—\s*(.*?))?\s*$/;

const YEAR_STATUSES: Record<string, string> = { '已看完': 'watched', '正在观看': 'watching', '已弃剧': 'dropped' };
// "## 🎬 Heat" then lines like "- **TMDB ID**: 949". A show has one part for each season.
function yearOfMovieLog(text: string, scale: number): ImportedTitle[] {
	return text.split(/^## /m).slice(1).flatMap((part): ImportedTitle[] => {
		const facts = new Map(Array.from(part.matchAll(/^- \*\*(.+?)\*\*:[ \t]*(.*?)\r?$/gm), ([, name = '', value = '']) => [name, value.trim()]));
		const page = /themoviedb\.org\/(movie|tv)\/(\d+)(?:\/season\/(\d+))?/.exec(facts.get('TMDB链接') ?? '');
		const tmdbId = toNumber(facts.get('TMDB ID') ?? page?.[2]);
		if (!page || !tmdbId) return [];
		const own = /^(?:### |> \*\*)(?:观后感|本季观感)(?:\*\*)?[ \t]*\r?$([\s\S]*?)(?=^---|$(?![\s\S]))/m.exec(part)?.[1]?.trim() ?? '';
		const comment = own === '（请在此处填写你的观后感）' ? '' : own;
		const [name = '', season = ''] = (part.split(/\r?\n/)[0] ?? '').replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '').split(' - ');
		const base = { title: page[1] === 'movie' ? [name, season].filter(Boolean).join(' - ').trim() : name.trim(), tmdbId };
		const status = YEAR_STATUSES[facts.get('观看状态') ?? ''] ?? 'planned';
		const rating = toRating(facts.get('我的评分'), scale);
		const day = dayOf(facts.get('完成日期'));
		const place = facts.get('观看平台') ?? '';
		if (page[1] === 'movie') {
			const viewings = status === 'watched' && day ? [{ date: day, rating, comment, ...(place ? { place } : {}) }] : [];
			return [title({ ...base, type: 'Movie', rating, viewings, comment: viewings.length > 0 ? '' : comment }, status)];
		}
		const number = toNumber(page[3]);
		const [, seen = '0', total = '0'] = /(\d+)\s*\/\s*(\d+)/.exec(facts.get('观看进度') ?? '') ?? [];
		const count = status === 'watched' ? Number(total) : Number(seen);
		return [title({
			...base, type: 'Series',
			extras: joinExtras([{ name: 'place', value: place }]),
			// Its last day only is known
			episodes: number === null ? [] : Array.from({ length: Math.min(count, 5000) }, (_, i) => ({ season: number, number: i + 1, ...(day && status === 'watched' && i === count - 1 ? { dates: [day] } : {}) })),
			episodeNotes: number !== null && (rating !== null || comment) ? [{ season: number, number: null, rating, comment }] : [],
			// One season seen is not the whole show: the import looks at what is left
		}, status === 'watched' ? 'watching' : status)];
	});
}

// The seasons of Media Tracker
const seasonsOf = (note: Note, all: Note[]) => all.filter(({ properties }) => properties['type'] === 'season' && toList([properties['series']]).some(link => link.split('/').pop() === nameOf(note)));

const FORMATS: Format[] = [{
	name: 'Reel',
	matches: note => has(note, 'status') && !has(note, 'schema_version', 'rewatches') && toNumber(note['tmdb_id']) !== null
		&& ((note['type'] === 'film' && Array.isArray(note['watched'])) || (note['type'] === 'tv' && Array.isArray(note['seasons']))),
	rating: note => note['rating'],
	scale: 5,
	read({ properties, text = '' }, scale) {
		const type = typeOf(properties['type']);
		const reviews = reelReviews(text);
		const viewings = new Map<string, Viewing>();
		for (const viewing of toObjects(properties['watched'])) {
			const date = dayOf(viewing['date']);
			if (!date) continue;
			viewings.set(date, { date, rating: toRating(viewing['rating'], scale) ?? viewings.get(date)?.rating ?? null, comment: reviews.get(date) ?? '' });
		}
		const seasons = toObjects(properties['seasons']).map(season => ({ number: toNumber(season['n']) ?? -1, watched: toText(season['watched']), rating: season['rating'], ratings: season['episode_ratings'] })).filter(({ number }) => number >= 0);
		const last = isObject(properties['last_watched']) ? properties['last_watched'] : {};
		const lastDay = dayOf(last['date']);
		const isLast = (season: number, number: number) => lastDay !== null && season === toNumber(last['season']) && number === toNumber(last['episode']);
		const status = toText(properties['status']);
		return title({
			type, title: toText(properties['title']), year: toNumber(properties['year']) ?? toNumber(properties['first_air_year']), tmdbId: toNumber(properties['tmdb_id']), imdbId: imdbOf(properties['imdb_id']),
			rating: toRating(properties['rating'], scale), viewings: Array.from(viewings.values()).sort((a, b) => a.date.localeCompare(b.date)),
			// "1-5,7-9"
			episodes: seasons.flatMap(season => Array.from(parseSeen(season.watched.split(',').filter(part => part.trim()).map(part => `S${season.number}E${part.replace(/\s/g, '')}`)).values())
				.flatMap(numbers => Array.from(numbers, number => ({ season: season.number, number, ...(lastDay && isLast(season.number, number) ? { dates: [lastDay] } : {}) })))),
			episodeNotes: seasons.flatMap((season): EpisodeNote[] => [
				{ season: season.number, number: null, rating: toRating(season.rating, scale), comment: '' },
				...Object.entries(isObject(season.ratings) ? season.ratings : {}).map(([number, rating]) => ({ season: season.number, number: Number(number), rating: toRating(rating, scale), comment: '' })),
			]).filter(({ rating }) => rating !== null),
			// Written about no viewing in particular
			comment: Array.from(reviews).filter(([date]) => !viewings.has(date)).map(([, review]) => review).join('\n\n'),
			lists: toList(properties['lists']).map(name => ({ name, position: 0 })),
			isFavorite: isTrue(properties['liked']), isRewatch: isTrue(properties['would_rewatch']),
			// "seen": back on the watchlist to be seen again
		}, status === 'watchlist' && properties['seen'] === true ? 'watched' : status);
	},
}, {
	name: 'CineVault',
	matches: note => ['movie', 'tv'].includes(toText(note['media_type'])) && toNumber(note['tmdb_id']) !== null && has(note, 'watch_count', 'rating_scale', 'date_added'),
	// Each note says its own scale
	rating: note => toRating(note['rating'], toNumber(note['rating_scale']) ?? 5),
	scale: 5,
	read({ properties, text = '' }, scale) {
		const own = toNumber(properties['rating_scale']) ?? scale;
		const rating = toRating(properties['rating'], own);
		const viewings = new Map<string, Viewing>();
		for (const line of betweenMarks(text, 'watchlog').split(/\r?\n/)) {
			const [, date = '', value, out, comment = ''] = VAULT_LINE.exec(line) ?? [];
			if (isValidDate(date)) viewings.set(date, { date, rating: toRating(value, Number(out) || own), comment });
		}
		const last = dayOf(properties['watched_date']);
		if (last && !viewings.has(last)) viewings.set(last, { date: last, rating, comment: '' });
		return title({
			type: typeOf(properties['media_type']), title: toText(properties['title']), year: toNumber(properties['year']), tmdbId: toNumber(properties['tmdb_id']), rating,
			viewings: Array.from(viewings.values()).sort((a, b) => a.date.localeCompare(b.date)), comment: betweenMarks(text, 'review'),
			extras: timesSeen(properties['watch_count'], viewings.size),
		}, properties['status']);
	},
}, {
	name: 'IMDb Importer',
	// "Currently watching" came later: older notes are known by what OMDb writes
	matches: note => has(note, 'Watched') && (has(note, 'Currently watching') || (has(note, 'imdbVotes') && has(note, 'Metascore'))) && imdbOf(note['imdbID']) !== '',
	// The only ratings in these notes are the ones of other people
	rating: () => null,
	read({ properties }) {
		const type = typeOf(properties['Type']);
		const watched = toText(properties['Watched']);
		const isCurrent = toText(properties['Currently watching']) === 'true';
		const [, season, number] = /s\s*(\d+)\s*e\s*p?\s*(\d+)/i.exec(watched) ?? [];
		return title({
			type, title: toText(properties['Title']), year: toNumber(toText(properties['Year']).slice(0, 4)), imdbId: imdbOf(properties['imdbID']), viewings: type === 'Series' ? [] : viewingsOf([watched]),
			seenUpTo: type === 'Series' && season && number ? { season: Number(season), number: Number(number) } : null,
		}, isCurrent || (season && number) ? 'watching' : ['', 'no', 'false', 'non', '0'].includes(watched.toLowerCase()) ? '' : 'watched');
	},
}, {
	// The notes of the script joel-plourde/obsidian-imdb-importer
	name: 'IMDb Markdown Importer',
	matches: note => has(note, 'yourRating') && has(note, 'progress') && imdbOf(note['imdbID']) !== '',
	rating: note => note['yourRating'],
	scale: 10,
	read({ properties }, scale) {
		return title({
			type: typeOf(properties['type']), title: toText(properties['title']), year: toNumber(toText(properties['year']).slice(0, 4)), imdbId: imdbOf(properties['imdbID']),
			rating: toRating(properties['yourRating'], scale),
		}, properties['progress']);
	},
}, {
	name: 'MovieLog',
	matches: note => has(note, 'date_watched') && has(note, 'actors') && ['watched', 'to-watch'].includes(toText(note['status'])) && toText(note['title']) !== '',
	rating: note => note['rating'],
	scale: 10,
	read({ properties, text = '' }, scale) {
		const own = /^## My Notes\s*$([\s\S]*)/m.exec(text)?.[1]?.trim() ?? '';
		const comment = own === '(Your thoughts go here)' ? '' : own;
		const viewings = properties['status'] === 'watched' ? viewingsOf([properties['date_watched']], comment) : [];
		return title({
			type: 'Movie', title: toText(properties['title']), year: toNumber(properties['year']), rating: toRating(properties['rating'], scale), viewings, comment: viewings.length > 0 ? '' : comment,
		}, properties['status']);
	},
}, {
	// The other MovieLog, in Chinese: a note for each year
	name: 'MovieLog (年)',
	matches: note => has(note, 'total_movies') && has(note, 'total_tv_shows') && has(note, 'year'),
	rating: () => 10,
	scale: 10,
	count: ({ properties }) => (toNumber(properties['total_movies']) ?? 0) + (toNumber(properties['total_tv_shows']) ?? 0),
	read: ({ text = '' }, scale) => yearOfMovieLog(text, scale),
}, {
	name: 'Obsidianz Кинотека',
	matches: note => has(note, 'hdrezka_url') && has(note, 'my_rating') && toText(note['title']) !== '',
	rating: note => note['my_rating'],
	scale: 10,
	read({ properties, text = '' }, scale) {
		const kind = toText(properties['type']);
		const own = /^## 💬[^\n]*$([\s\S]*)/mu.exec(text)?.[1]?.trim() ?? '';
		// What it writes when there is nothing
		const comment = /^_Добавьте сюда[^\n]*_$/.test(own) ? '' : own;
		const status = ({ 'Просмотрено': 'watched', 'Любимое': 'watched', 'Смотрю': 'watching', 'Брошено': 'dropped' } as Record<string, string>)[toText(properties['status'])] ?? '';
		const type = kind === 'Сериал' ? 'Series' : kind === 'Фильм' ? 'Movie' : null;
		const viewings = status === 'watched' && type !== 'Series' ? viewingsOf([properties['watched_date']], comment) : [];
		return title({
			type, title: toText(properties['title']), original: toText(properties['original_title']).split('/')[0]?.trim() ?? '', language: 'ru-RU',
			year: toNumber(properties['year']), rating: toRating(properties['my_rating'], scale), viewings, comment: viewings.length > 0 ? '' : comment,
		}, status);
	},
}, {
	name: 'Marathoner',
	matches: note => has(note, 'schema_version') && toNumber(note['tmdb_id']) !== null && typeOf(note['type']) !== null,
	rating: note => note['rating'],
	scale: 10,
	read({ properties, text = '' }, scale) {
		const type = typeOf(properties['type']);
		const own = /^## Notes[ \t]*\r?$([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(text)?.[1]?.trim() ?? '';
		const started = dayOf(properties['date_started']);
		const notes = Object.entries(isObject(properties['episode_ratings']) ? properties['episode_ratings'] : {}).flatMap(([season, ratings]) =>
			Object.entries(isObject(ratings) ? ratings : {}).map(([number, rating]): EpisodeNote => ({ season: Number(season), number: Number(number), rating: toRating(rating, scale), comment: '' })));
		const isDone = toText(properties['status']) === 'completed';
		const viewings = (isDone ? viewingsOf([properties['date_completed'] ?? properties['date_last_watched']], own) : []).map(viewing => ({ ...viewing, ...(type === 'Movie' ? startedOn(started, viewing.date) : {}) }));
		return title({
			type, title: toText(properties['title']), year: toNumber(properties['year']), tmdbId: toNumber(properties['tmdb_id']), rating: toRating(properties['rating'], scale),
			viewings, comment: viewings.length > 0 ? '' : own, started: type === 'Movie' && !isDone ? started : null, isFavorite: isTrue(properties['favorite']),
			episodes: type === 'Series' ? episodesOf(properties['watched']) : [],
			episodeNotes: notes.filter(({ season, number, rating }) => season >= 0 && (number ?? 0) > 0 && rating !== null),
		}, properties['status']);
	},
}, {
	name: 'Media DB',
	matches: note => has(note, 'dataSource') && has(note, 'id') && typeOf(note['type']) !== null,
	rating: note => note['personalRating'],
	read({ properties }, scale) {
		const viewings = viewingsOf([properties['lastWatched']]);
		const isTmdb = /tmdb/i.test(toText(properties['dataSource']));
		return title({
			type: typeOf(properties['type']), title: toText(properties['englishTitle']) || toText(properties['title']), year: toNumber(properties['year']),
			tmdbId: isTmdb ? toNumber(properties['id']) : null, imdbId: isTmdb ? '' : imdbOf(properties['id']) || imdbOf(properties['url']), rating: toRating(properties['personalRating'], scale), viewings,
		}, [true, 'true'].includes(properties['watched'] as boolean) || viewings.length > 0 ? 'watched' : '');
	},
}, {
	name: 'Media Tracker',
	// A season is a note of its own, found through the one of its show
	matches: note => has(note, 'rewatches') && has(note, 'tmdb_id', 'tmdbId') && typeOf(note['type']) !== null,
	rating: note => note['rating'],
	read(note, scale, all) {
		const { properties } = note;
		const seasons = seasonsOf(note, all);
		return title({
			type: typeOf(properties['type']), title: toText(properties['title']), year: toNumber(toText(pick(properties, 'release_date', 'releaseDate')).slice(0, 4)),
			tmdbId: toNumber(pick(properties, 'tmdb_id', 'tmdbId')), rating: toRating(properties['rating'], scale),
			viewings: viewingsOf([properties['date'], ...(Array.isArray(properties['rewatches']) ? properties['rewatches'] as unknown[] : [])]),
			episodeNotes: seasons.map(({ properties: season }): EpisodeNote => ({ season: toNumber(pick(season, 'season_number', 'seasonNumber')) ?? -1, number: null, rating: toRating(season['rating'], scale), comment: '' }))
				.filter(({ season, rating }) => season >= 0 && rating !== null),
		}, properties['status']);
	},
}, {
	name: 'WatchDeck',
	matches: note => has(note, 'imdb') && has(note, 'watched_date', 'sett_datum') && typeOf(pick(note, 'type', 'typ')) !== null,
	rating: note => pick(note, 'rating', 'betyg'),
	read(note, scale) {
		const { properties } = note;
		return title({
			type: typeOf(pick(properties, 'type', 'typ')), title: toText(pick(properties, 'title', 'titel')) || nameOf(note), year: toNumber(pick(properties, 'year', 'år')),
			imdbId: imdbOf(properties['imdb']), rating: toRating(pick(properties, 'rating', 'betyg'), scale), viewings: viewingsOf([pick(properties, 'watched_date', 'sett_datum')]),
		}, properties['status']);
	},
}];

// Watch Sync: the user names the properties. Its settings say which one is which, and where each title is.
export interface WatchSync { names: Record<string, string>; doneTag: string; ids: Map<string, string> }
const WATCH_SYNC_LINK = /^(?:https:\/\/web\.stremio\.com\/#|stremio:\/\/)\/detail\/(movie|series)\/([^/?]+)|^nuvio:\/\/(?:content\/([^/?]+)$|meta\?)/;

export function readWatchSyncSettings(data: unknown): WatchSync {
	const settings = isObject(data) && isObject(data['settings']) ? data['settings'] : {};
	const names = Object.entries(isObject(settings['properties']) ? settings['properties'] : {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '');
	const index = Object.entries(isObject(data) && isObject(data['index']) ? data['index'] : {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
	return { names: Object.fromEntries(names), doneTag: toText(settings['doneTag']).replace(/^#/, ''), ids: new Map(index.map(([id, path]) => [path, id])) };
}

function watchSyncLink(properties: Frontmatter): { type: MediaType | null; id: string } | null {
	for (const value of Object.values(properties)) {
		const text = toText(value).trim();
		const [, kind, id, old] = WATCH_SYNC_LINK.exec(text) ?? [];
		if (!kind && !old && !text.startsWith('nuvio://meta?')) continue;
		const params = new URLSearchParams(text.split('?')[1] ?? '');
		try {
			return { type: typeOfContent(kind ?? params.get('type')), id: decodeURIComponent(id ?? old ?? params.get('id') ?? '') };
		} catch {
			// Changed by hand
		}
	}
	return null;
}

export const isWatchSync = ({ path, properties }: Note, { ids }: WatchSync): boolean => ids.has(path) || watchSyncLink(properties) !== null;

// Under "### Season 1": "2. [x] Half Loop", or bullets in the order of the episodes
function tickedEpisodes(text: string): { hasSeasons: boolean; episodes: { season: number; number: number }[] } {
	const episodes: { season: number; number: number }[] = [];
	let season: number | null = null, level = 0, count = 0, hasSeasons = false;
	for (const line of text.split(/\r?\n/)) {
		const [, hashes = '', heading = ''] = /^(#{1,6})\s+(.*)$/.exec(line) ?? [];
		if (hashes) {
			const number = /^(?:season|sezon|saison)\s+(\d+)\b/i.exec(heading)?.[1];
			if (number !== undefined) [season, level, count, hasSeasons] = [Number(number), hashes.length, 0, true];
			else if (hashes.length <= level) season = null;
			continue;
		}
		const [, ordinal, tick] = /^\s*(?:(\d+)\.|[-*+])\s+\[([ xX])\]/.exec(line) ?? [];
		if (season === null || tick === undefined) continue;
		const number = ordinal ? Number(ordinal) : ++count;
		if (tick !== ' ' && number > 0) episodes.push({ season, number });
	}
	return { hasSeasons, episodes };
}

export function readWatchSync(settings: WatchSync, all: Note[]): PluginSource | null {
	const notes = all.filter(note => isWatchSync(note, settings));
	if (notes.length === 0) return null;
	return {
		name: 'Watch Sync', count: notes.length, scale: 5,
		read: () => notes.map(note => withRest(note.properties, properties => {
			const { text = '', path } = note;
			const value = (key: string, usual = key) => properties[settings.names[key] ?? usual];
			const link = watchSyncLink(properties);
			const ids = idsOf((link?.id || settings.ids.get(path) || '').replace(/^nuvio:/, ''));
			const { hasSeasons, episodes } = tickedEpisodes(text);
			const type = link?.type ?? typeOfContent(value('kind')) ?? (hasSeasons ? 'Series' : null);
			const [, name = nameOf(note), year] = /^(.*?)\s*\((\d{4})[^)]*\)$/.exec(nameOf(note)) ?? [];
			const last = dayOf(value('watched'));
			const status = normalize(toText(value('status'))).trim();
			const isDone = status === 'watched' || value('finished') === true || (settings.doneTag !== '' && toList(properties['tags']).some(tag => tag.replace(/^#/, '') === settings.doneTag));
			const isStarted = status === 'in-progress' || episodes.length > 0;
			const isSeen = type !== 'Series' && isDone;
			const current = episodeOf(toText(value('current')).replace(/^S(\d+)E(\d+)$/i, ':$1:$2'));
			return title({
				type, title: toText(value('title')) || name, year: toNumber(value('year')) ?? toNumber(toText(value('released')).slice(0, 4)) ?? toNumber(year),
				tmdbId: ids.tmdbId, imdbId: ids.imdbId || imdbOf(value('imdb')), viewings: isSeen ? viewingsOf([last]) : [],
				episodes: episodes.map(episode => ({ ...episode, ...(last && current && current.season === episode.season && current.number === episode.number ? { dates: [last] } : {}) })),
				// Only its episodes say how far a show was watched
			}, isSeen || (isDone && episodes.length === 0) ? 'watched' : isStarted || isDone ? 'watching' : '');
		}, [note.text ?? ''])),
	};
}

export const isFromPlugin = (properties: Frontmatter): boolean => FORMATS.some(format => format.matches(properties)) || has(properties, 'mediavault_id') || isWatchLogNote(properties);

export function readNotes(notes: Note[]): PluginSource[] {
	return FORMATS.flatMap(format => {
		const found = notes.filter(({ properties }) => format.matches(properties));
		if (found.length === 0) return [];
		return [{
			name: format.name, count: format.count ? found.reduce((sum, note) => sum + (format.count?.(note) ?? 0), 0) : found.length, scale: format.scale ?? guessScale(found.map(({ properties }) => format.rating(properties))),
			read: scale => found.flatMap(note => {
				// A note for a whole year is made of many titles
				if (format.count) return format.read(note, scale, notes) ?? [];
				let isTitle = true;
				const seasons = format.name === 'Media Tracker' ? seasonsOf(note, notes) : [];
				const result = withRest(note.properties, properties => {
					const read = format.read({ ...note, properties }, scale, notes);
					isTitle = read !== null;
					return read && !Array.isArray(read) ? read : newTitle({});
				}, [note, ...seasons].flatMap(({ text }) => text ?? []));
				return isTitle ? result : [];
			}).filter(({ title }) => title),
		}];
	});
}

// Order of the titles in the lists: name of the list -> ids
function listsOf(lists: Json[], name: string, ids: string): (id: string) => ImportedTitle['lists'] {
	return id => lists.flatMap(list => {
		const position = Array.isArray(list[ids]) ? (list[ids] as unknown[]).indexOf(id) : -1;
		return position >= 0 && toText(list[name]) ? [{ name: toText(list[name]), position }] : [];
	});
}

const isWatchLogNote = (properties: Frontmatter) => has(properties, 'episodeDuration') && has(properties, 'dateAdded') && has(properties, 'priority');

// data.json of WatchLog. Episodes are counted from the start of the show.
export function readWatchLog(data: unknown, notes: Note[] = []): PluginSource | null {
	if (!isObject(data)) return null;
	const items = toObjects(data['titles']).filter(item => toText(item['title']) && 'watchedEpisodes' in item);
	if (items.length === 0) return null;
	const listsFor = listsOf(toObjects(data['groups']), 'name', 'titleIds');
	// Its notes are copies, with what the user wrote below
	const keyOf = (item: Json) => `${toText(item['title'])}|${toText(item['dateAdded'])}`;
	const texts = new Map(notes.filter(({ properties }) => isWatchLogNote(properties)).map(({ properties, text = '' }) => [keyOf(properties), text]));
	return {
		name: 'WatchLog', count: items.length, scale: 5,
		read: scale => items.map(record => withRest(record, item => {
			const kind = toText(item['type']).toLowerCase();
			const type = typeOf(item['tmdbMediaType']) ?? (kind === 'movie' ? 'Movie' : /tv|show|series/.test(kind) ? 'Series' : null);
			const seen = (Array.isArray(item['watchedEpisodes']) ? item['watchedEpisodes'] as unknown[] : []).map(toNumber).filter((number): number is number => number !== null && number > 0);
			const seasons = toObjects(item['seasons']).map((season, i) => ({
				season: toNumber(/\d+/.exec(toText(season['name']))?.[0]) ?? i + 1, first: toNumber(season['offset']) ?? 0, count: toNumber(season['episodes']) ?? 0,
			}));
			const episodes = seen.flatMap(number => {
				if (seasons.length === 0) return [{ season: 1, number }];
				const season = seasons.find(({ first, count }) => number > first && number <= first + count);
				return season ? [{ season: season.season, number: number - season.first }] : [];
			});
			const isDone = toText(item['status']) === 'Completed';
			const comment = Array.from(new Set([toText(item['review']).trim(), toText(item['notes']).trim()])).filter(Boolean).join('\n\n');
			const started = type === 'Series' ? null : dayOf(item['dateStarted']);
			const viewings = isDone ? viewingsOf([item['dateFinished']], comment).map(viewing => ({ ...viewing, ...startedOn(started, viewing.date) })) : [];
			return title({
				type, title: toText(item['title']), year: toNumber(toText(item['releaseDate']).slice(0, 4)),
				tmdbId: typeOf(item['tmdbMediaType']) ? toNumber(item['tmdbId']) : null, imdbId: imdbOf(item['externalLink']), rating: toRating(item['rating'], scale),
				viewings, comment: viewings.length > 0 ? '' : comment, episodes: type === 'Movie' ? [] : episodes, lists: listsFor(toText(item['id'])),
				started: isDone ? null : started, isFavorite: isTrue(item['favorite']), addedOn: dayOf(item['dateAdded']),
			}, item['status']);
		}, [texts.get(keyOf(record)) ?? ''])),
	};
}

// data.json of Reel Calendar: what was watched or planned, by date. Its notes only give the names.
export function readReelCalendar(data: unknown, notes: Note[], today = toLocalDate(new Date())): PluginSource | null {
	const viewings = isObject(data) ? toObjects(data['viewings']).filter(viewing => toText(viewing['filePath'])) : [];
	if (viewings.length === 0) return null;
	const settings = isObject(data) && isObject(data['settings']) ? data['settings'] : {};
	const sources = new Map([['physical', 'DVD / Blu-ray'], ['prime', 'Prime Video'], ...toObjects(settings['customSources']).map(source => [toText(source['id']), toText(source['label'])] as const)]);
	const placeOf = (viewing: Json) => sources.get(toText(viewing['source'])) ?? '';
	const paths = Array.from(new Set(viewings.map(viewing => toText(viewing['filePath']))));
	return {
		name: 'Reel Calendar', count: paths.length, scale: 5,
		read: () => paths.map(path => {
			const note = notes.find(other => other.path === path) ?? { path, properties: {} };
			const seen = viewings.filter(viewing => viewing['filePath'] === path && viewing['watched'] === true);
			// A day gone by without a tick says nothing
			const next = viewings.filter(viewing => viewing['filePath'] === path && viewing['watched'] !== true && (dayOf(viewing['date']) ?? '') >= today).sort((a, b) => toText(a['date']).localeCompare(toText(b['date'])))[0];
			// Its "rating" is the one of TMDB
			return withRest(note.properties, properties => title({
				type: 'Movie', title: toText(properties['title']) || nameOf(note), year: toNumber(toText(properties['released']).slice(0, 4)), viewings: viewingsOf(seen.map(viewing => viewing['date'])).map(viewing => ({ ...viewing, place: placeOf(seen.find(({ date }) => dayOf(date) === viewing.date) ?? {}) })),
				planned: next ? { date: dayOf(next['date']) ?? '', place: placeOf(next) } : null,
			}, seen.length > 0 ? 'watched' : ''), [note.text ?? ''], name => name === 'rating');
		}),
	};
}

const PLACES: Record<string, string> = { cinema: 'Cinema', streaming: 'Streaming', physical_media: 'DVD / Blu-ray', broadcast: 'TV' };

// All the files of MediaVault put together
export function readMediaVault(data: Json, notes: Note[] = []): PluginSource | null {
	const items = toObjects(data['media']).filter(item => toText(item['title']) && ['movie', 'tv', 'anime'].includes(toText(item['type'])));
	if (items.length === 0) return null;
	const byMedia = (name: string) => {
		const groups = new Map<string, Json[]>();
		for (const item of toObjects(data[name])) groups.set(toText(item['mediaId']), [...(groups.get(toText(item['mediaId'])) ?? []), item]);
		return (id: string) => groups.get(id) ?? [];
	};
	const sessionsOf = byMedia('watchSessions');
	const progressOf = byMedia('episodeProgress');
	const watches = new Map<string, string[]>();
	for (const watch of toObjects(data['episodeWatches'])) {
		const [id, day] = [toText(watch['episodeId']), dayOf(watch['watchedAt'])];
		if (id && day) watches.set(id, [...(watches.get(id) ?? []), day]);
	}
	const texts = new Map(notes.filter(({ properties }) => has(properties, 'mediavault_id')).map(({ properties, text = '' }) => [toText(properties['mediavault_id']), text]));
	const comfortOf = byMedia('comfortProfiles');
	const listsFor = listsOf(toObjects(data['customLists']).filter(list => !list['isSystem']), 'title', 'mediaIds');
	return {
		name: 'MediaVault', count: items.length,
		// Out of 10, whatever its "rating scale" setting says
		scale: Math.max(10, guessScale(['watchSessions', 'episodeProgress'].flatMap(name => toObjects(data[name]).map(item => item['rating'])))),
		read: scale => items.map(record => withRest(record, item => {
			const id = toText(item['id']);
			const type = typeOf(item['type']);
			const count = item['watchCount'];
			const current = sessionsOf(id).find(session => !session['episodeId'] && session['inProgress']);
			const viewings = sessionsOf(id).filter(session => !session['episodeId'] && !session['inProgress']).flatMap((session): Viewing[] => {
				const date = dayOf(session['completedDate']) ?? dayOf(session['watchDate']);
				return date ? [{ date, ...(type === 'Series' ? {} : startedOn(dayOf(session['watchDate']), date)), rating: toRating(session['rating'], scale), comment: joined(session['review'], session['context']), ...(PLACES[toText(session['watchSource'])] ? { place: PLACES[toText(session['watchSource'])] } : {}) }] : [];
			}).sort((a, b) => a.date.localeCompare(b.date));
			const progress = progressOf(id).map(episode => ({
				id: toText(episode['episodeId']), season: toNumber(episode['seasonNumber']) ?? -1, number: toNumber(episode['episodeNumber']) ?? 0, isSeen: episode['watched'] === true,
				rating: toRating(episode['rating'], scale), comment: joined(episode['review'], episode['comfortNote']),
				dates: joinDates(episode['watched'] === true ? [dayOf(episode['watchedDate'])].filter((day): day is string => day !== null) : [], watches.get(toText(episode['episodeId'])) ?? []),
			})).filter(({ season, number }) => season >= 0 && number > 0);
			// What was said of an episode on one evening
			for (const session of sessionsOf(id)) {
				const episode = progress.find(({ id: other }) => other !== '' && other === toText(session['episodeId']));
				if (episode) episode.comment = joined(episode.comment, session['review'], session['context']);
			}
			return title({
				type, title: toText(item['title']), year: toNumber(item['year']), tmdbId: toNumber(item['tmdbId']), imdbId: imdbOf(item['imdbId']),
				comment: toText(item['notes']).trim(), isFavorite: isTrue(item['isFavorite']) || isTrue(item['liked']) || item['status'] === 'favorite',
				started: type === 'Series' || !current ? null : dayOf(current['watchDate']),
				extras: [...joinExtras([
					...sessionsOf(id).map(session => ({ name: 'mood' as const, value: toText(session['mood']) })),
					{ name: 'tags', value: [item, ...sessionsOf(id)].flatMap(({ tags }) => toList(tags)).join(',') }, { name: 'reason', value: toText(item['droppedReason']) },
				]), ...comfortOf(id).flatMap(profile => leftovers(profile, new Set())), ...timesSeen(type === 'Series' ? 0 : count, viewings.length)],
				rating: viewings.reduce<number | null>((last, { rating }) => rating ?? last, null) ?? toRating(item['averageRating'], scale), viewings,
				episodes: progress.filter(({ isSeen }) => isSeen).map(({ season, number, dates }) => ({ season, number, ...(dates.length > 0 ? { dates } : {}) })),
				episodeNotes: progress.filter(({ rating, comment }) => rating !== null || comment).map(({ season, number, rating, comment }) => ({ season, number, rating, comment })),
				lists: listsFor(id),
			}, item['status']);
		}, [texts.get(toText(record['id'])) ?? ''])),
	};
}

// A file chosen by hand: the export of MediaVault, or the data of one of the two
export function readPluginFile(text: string): PluginSource | null {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isObject(data)) return null;
	if (data['mediavault'] !== true) return readWatchLog(data) ?? readMediaVault(data);
	const items = toObjects(data['items']);
	const all = (name: string) => items.flatMap(item => toObjects(item[name]));
	const notes = items.flatMap((item): Note[] => isObject(item['media']) && isObject(item['note']) ? [{ path: '', properties: { mediavault_id: item['media']['id'] }, text: toText(item['note']['content']) }] : []);
	return readMediaVault({ comfortProfiles: items.map(item => item['comfortProfile']), media: items.map(item => item['media']), watchSessions: all('watchSessions'), episodeProgress: all('episodeProgress'), episodeWatches: [...toObjects(data['episodeWatches']), ...all('episodeWatches')], customLists: data['lists'] }, notes);
}
