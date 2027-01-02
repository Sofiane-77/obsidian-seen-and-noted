import { isValidDate } from './dates';
import { OWN_COLUMNS, OWN_STATUS, RAW_COLUMNS, USUAL_COLUMNS, WARNINGS } from './export';
import { parseSeen } from './episodes';
import type { EpisodeNote } from './episodeNotes';
import { dated, joinExtras, newTitle, plainLines, plainText, toDay, toRating, type ImportedTitle, type TextFile } from './importedTitle';
import { isPublic } from './kept';
import { isNotionTable, notionPages, notionText } from './notion';
import { isFreeName } from './fields';
import { meaningOf, ownStatus, type MediaType } from './media';
import { toNumber } from './frontmatter';
import { normalize } from './search';
import { isStartOf, parseViewings } from './viewings';
import { readWarnings } from './warnings';

// Most sites give a table with the same facts under other names. The first names win.
const COLUMNS = {
	original: ['原名别名'],
	title: ['title', 'name', 'filmname', 'movietitle', 'moviename', 'showtitle', 'seriestitle', 'titelohnezusatz', 'titre', 'titel', 'titulo', 'titolo', 'tytuł', 'tytul', 'nazev', 'nom', 'film', 'movie', '片名'],
	year: ['year', 'releaseyear', 'releasedate', 'showreleasedate', 'release', 'released', 'publishingreleasedate', 'annee', 'anneedesortie', 'datedesortie', 'sortie', 'ano', 'anno', 'jahr', 'rok', '影片信息'],
	tmdb: ['tmdbid', 'tmdb'],
	imdb: ['imdbid', 'imdb', 'const', 'imdburl', 'imdblink'],
	link: ['link', 'url', 'lien'],
	showTvdb: ['seriestvdbid', 'showtvdbid'],
	tvdb: ['tvdbid', 'tvdb'],
	rating10: ['rating10', 'yourrating', '我的评分10分'],
	rating: ['rating', 'score', 'myrating', 'userrating', 'personalrating', 'myscore', 'stars', 'note', 'manote', 'notation', 'evaluation', 'etoiles', 'nota', 'ocena', 'bewertung'],
	watchedOn: ['watcheddate', 'datewatched', 'watchedat', 'watchdate', 'lastwatchedat', 'viewdate', 'watchedon', 'dateseen', 'seenon', 'datefinished', 'finishedon', 'datecompleted', 'completedon', 'vule', 'datedevisionnage', 'enddate'],
	startedOn: ['startdate', 'datestarted', 'startedon', 'startedat', 'started', 'datededebut', 'commencele'],
	markedOn: ['daterated', 'ratedat', 'votedate', 'catalogdate', 'dateadded', 'date', '标记日期'],
	listedOn: ['listedat', 'watchlistedat'],
	comment: ['review', 'minireview', 'comment', 'comments', 'notes', 'thoughts', 'impressions', 'commentaire', 'commentaires', 'avis', 'monavis', 'critique', '短评'],
	favorite: ['favorite', 'favourite', 'isfavorite', 'isfavourite', 'favorited', 'liked', 'loved', 'heart', 'favori', 'coupdecoeur'],
	tags: ['tags', 'labels', 'etiquettes'],
	mediaType: ['mediatype', 'universe', 'type', 'kind', 'typedemedia'],
	action: ['action', 'type'],
	season: ['season', 'seasonnumber'],
	episode: ['episode', 'episodenumber'],
	status: ['status', 'watchstatus', 'statut', 'etat', '状态'],
	list: ['list'],
	isWatched: ['iswatched', 'isdone', 'watched', 'seen', 'checked', 'finished', 'completed', 'done', 'vu', 'vue', 'termine'],
	isWished: ['iswishlisted', 'iswatchlisted'],
	seenCount: ['episodeswatched', 'episodesseen'],
	episodeCount: ['episodecount', 'episodes'],
	source: ['source'],
	mediaId: ['mediaid'],
} as const;
type Field = keyof typeof COLUMNS;
// What the user can say of a column whose name was not understood
export const COLUMN_CHOICES = ['title', 'year', 'rating', 'watchedOn', 'markedOn', 'status', 'isWatched', 'mediaType', 'comment', 'favorite', 'tags', 'link', 'tmdb', 'imdb'] as const satisfies readonly Field[];
export type ColumnChoice = typeof COLUMN_CHOICES[number];
// By name of column. '': not read.
export type ChosenColumns = Record<string, ColumnChoice | ''>;
export interface TableColumn {
	name: string;
	field: ColumnChoice | '';
	example: string;
	// Not read, but worth keeping
	isKept: boolean;
}
export type Row = Record<string, string>;

export const columnKey = (name: string) => normalize(name).replace(/[^\p{L}\p{N}]+/gu, '');

// "Note /10"
const SCALED = /^(\D+)(5|10|20|100)$/;
const isNamed = (name: string, field: Field) => (COLUMNS[field] as readonly string[]).includes(columnKey(name));
export const isTitleColumn = (name: string) => (['title', 'original', 'tmdb', 'imdb'] as const).some(field => isNamed(name, field));
export const isRatingColumn = (name: string) => isNamed(name, 'rating') || isNamed(name, 'rating10') || (COLUMNS.rating as readonly string[]).includes(SCALED.exec(columnKey(name))?.[1] ?? '');
export const isKnownColumn = (name: string) => isRatingColumn(name) || (Object.keys(COLUMNS) as Field[]).some(field => isNamed(name, field));
// A sheet of books or games
export const isOtherMedia = (name: string) => typeOf(name) === 'other';

const isYes = (value: string) => /^(true|1|yes|y|x|oui)$/i.test(value);
const isNo = (value: string) => /^(false|0|no|n|non)$/i.test(value);

const STATUSES: [RegExp, string][] = [
	[/^(plan.*|watch ?list|wish.*|want.*|to ?(watch|see|do)|not started.*|(not |un)(watched|seen)|backlog|queued?|a (voir|regarder)|pas (encore )?(vue?|commencee?)|想看)$/, 'Watchlist'],
	[/^(incomplete|drop.*|stop.*|abandon.*)$/, 'Incomplete'],
	[/^(paused?|on ?hold|en pause)$/, 'Paused'],
	[/^(in ?progress|.*watching|continuing|up to date|shows|en cours|commencee?|在看)$/, 'In Progress'],
	[/^(completed?|watched|seen|finished|done|deja vue?|vue?s?|terminee?|finie?|看过)$/, 'Complete'],
];
// "✅ Watched", "to-watch"
const wordsOf = (value: string) => normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const statusOf = (value: string) => { const words = wordsOf(value); return STATUSES.find(([pattern]) => pattern.test(words))?.[1] ?? ''; };

function typeOf(value: string): MediaType | null | 'other' {
	const type = wordsOf(value).replace(/ /g, '');
	if (/^(tv|tele)?(movie|film)/.test(type)) return 'Movie';
	if (/^(tv(show|series|miniseries)?s?|series?(tv)?|shows?|miniseries?|season|episode)$/.test(type)) return 'Series';
	return /book|livre|game|jeu|music|musique|album|comic|manga|^bd$|podcast/.test(type) ? 'other' : null;
}

// "0114709", "tt0114709" and the address of the page. -1 means none.
export function toImdbId(value: string): string {
	const known = /tt\d{5,}/.exec(value)?.[0];
	if (known) return known;
	return /^\d{2,8}$/.test(value.trim()) && Number(value) > 0 ? `tt${value.trim().padStart(7, '0')}` : '';
}

function commentsByDay(text: string): Map<string, string> | null {
	const parts = text.split(/^(\d{4}-\d{2}-\d{2}): /m);
	if (parts[0] !== '' || parts.length < 3) return null;
	return new Map(parts.flatMap((part, i): [string, string][] => i % 2 === 1 ? [[part, (parts[i + 1] ?? '').trim()]] : []));
}

export function splitYear(name: string): { title: string; year: number | null } {
	const match = /^(.+?)\s*\(((?:18|19|20)\d{2})\)$/.exec(name);
	return match ? { title: match[1] ?? name, year: Number(match[2]) } : { title: name, year: null };
}

const MONTHS = [/^(jan|ene|gen)/, /^fe[bv]/, /^mar/, /^a[pvb]r/, /^ma[iyg]/, /^(jui?n|giu)/, /^(jui?l|lug)/, /^(aug|aou|ago)/, /^se[pt]/, /^(o[ckt]t|out)/, /^nov/, /^d[ei][cz]/];
// "March 5, 2024", "5 mars 2024", with or without a time after it
function writtenDate(text: string): string | null {
	const value = normalize(text);
	const english = /^(?:[a-z]+,? )?([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})/.exec(value);
	const other = /^(?:[a-z]+\.?,? )?(\d{1,2})(?:er|st|nd|rd|th|\.)? (?:de )?([a-z]{3,10})\.?,? (?:de )?(\d{4})/.exec(value);
	const [name = '', date = '', year = ''] = english ? english.slice(1) : other ? [other[2], other[1], other[3]] : [];
	const month = MONTHS.findIndex(pattern => pattern.test(name)) + 1;
	const day = `${year}-${String(month).padStart(2, '0')}-${date.padStart(2, '0')}`;
	return month > 0 && isValidDate(day) ? day : null;
}

const SHORT_DATE = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/;

// 03/04/2024 is in March or in April: the other dates of the file tell
export function dateReader(values: string[]): (value: string) => string | null {
	const short = values.map(value => SHORT_DATE.exec(value.trim())).filter(match => match !== null);
	const isDayFirst = short.some(match => Number(match[1]) > 12)
		|| (!short.some(match => Number(match[3]) > 12) && short.some(match => match[2] === '.' || match[4]?.length === 4));
	const day = (year: string, month: string, date: string) => {
		const text = `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
		return isValidDate(text) ? text : null;
	};
	return value => {
		// "March 5, 2024 → March 7, 2024": the day it was finished
		const text = value.split('→').pop()?.trim() ?? '';
		// Milliseconds
		if (/^\d{12,13}$/.test(text)) return toDay(new Date(Number(text)).toISOString());
		const match = SHORT_DATE.exec(text);
		if (match) return day(match[4] ?? '', (isDayFirst ? match[3] : match[1]) ?? '', (isDayFirst ? match[1] : match[3]) ?? '');
		const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/.exec(text);
		if (iso) return iso[4] && /\d(Z|[+-]\d{2}:?\d{2})$/.test(text) ? toDay(text) : day(iso[1] ?? '', iso[2] ?? '', iso[3] ?? '');
		return writtenDate(text);
	};
}

// "★★★½", "⭐⭐⭐⭐", "4/5", "8 / 10". Anything else is a number whose scale the file tells.
function readRating(text: string): { value: number | null; outOf: number | null } {
	const fraction = /^(\d+(?:[.,]\d+)?) ?\/ ?(5|10|20|100)$/.exec(text);
	if (fraction) return { value: toNumber(fraction[1]?.replace(',', '.')), outOf: Number(fraction[2]) };
	if (!/[★⭐🌟]/u.test(text)) return { value: toNumber(text), outOf: null };
	const digits = toNumber(text.replace(/★|☆|⭐|🌟|\uFE0F|\s/gu, '').replace(',', '.'));
	if (digits !== null) return { value: digits, outOf: null };
	const stars = (text.match(/[★⭐🌟]/gu) ?? []).length + (text.includes('½') ? 0.5 : 0);
	return { value: stars, outOf: stars > 5 ? 10 : 5 };
}

export function guessScale(ratings: (number | null)[]): number {
	const most = ratings.reduce<number>((max, rating) => Math.max(max, rating ?? 0), 0);
	return most > 10 ? 100 : most > 5 ? 10 : 5;
}

const WATCHLIST_FILE = /watch[-_ ]?list|wish[-_ ]?list|a[-_ ]voir|to[-_ ]?watch|quero[-_ ]?ver|do[-_ ]obejrzenia|(^|[^a-z])want([^a-z]|$)/i;
const WATCHED_FILE = /watched|seen|ratings?|history|diary|vus|assistidos/i;

const FILM_WORDS = /film|movie|serie|show|cinema|watch|anime|(^|[^a-z])tv([^a-z]|$)/;
const FILM_COLUMNS = ['director', 'directors', 'directedby', 'realisateur', 'realisateurs', 'realisation', 'runtime', 'actors', 'cast', 'acteurs', 'seasons', 'saisons'];

// Always a list in our notes
const LINES = ['quotes', ...Object.values(RAW_COLUMNS).filter(name => !['stopped_at', 'seen_without_date'].includes(name))];
// Read with the viewings and the day it was added
const READ_APART = ['watch_notes', 'added'];
function rawValue(name: string, text: string): unknown {
	if (!text) return null;
	const lines = text.split(/\r?\n/);
	if (LINES.includes(name) || lines.length > 1) return lines;
	return text === 'true' ? true : text === 'false' ? false : String(Number(text)) === text ? Number(text) : text;
}

export interface TableResult {
	titles: ImportedTitle[];
	// Set when nothing in the file says what its ratings are out of
	guessedScale: number | null;
	// The ones the user can correct
	columns: TableColumn[];
}

export function readTable(name: string, rows: Row[], scale: number | null = null, days = new Map<string, string>(), chosen: ChosenColumns = {}, files: TextFile[] = []): TableResult {
	const header = new Map(Object.keys(rows[0] ?? {}).map(column => [columnKey(column), column] as const));
	const columnOf = (field: Field) => COLUMNS[field].map(key => header.get(key)).find(column => column !== undefined);
	const columns = Object.fromEntries((Object.keys(COLUMNS) as Field[]).map(field => [field, columnOf(field)])) as Record<Field, string | undefined>;
	const read = (row: Row, field: Field) => { const column = columns[field]; return column === undefined ? '' : (row[column] ?? '').trim(); };
	const has = (...keys: string[]) => keys.every(key => header.has(key));
	// "Score /5", "Note /10"
	const scaled = Array.from(header.keys()).map(key => SCALED.exec(key)).find(match => (COLUMNS.rating as readonly string[]).includes(match?.[1] ?? ''));
	if (scaled && !columns.rating10) columns.rating = header.get(scaled[0]);
	const names = Array.from(header.values()).filter(Boolean);
	for (const [column, field] of Object.entries(chosen)) {
		if (!names.includes(column)) continue;
		for (const other of Object.keys(columns) as Field[]) if (columns[other] === column) columns[other] = undefined;
		if (!field) continue;
		columns[field] = column;
		if (field === 'rating') columns.rating10 = undefined;
	}
	const isTitled = Boolean(columns.title || columns.tmdb || columns.imdb);
	const described = names.flatMap((column): TableColumn[] => {
		const field = COLUMN_CHOICES.find(choice => columns[choice] === column) ?? (columns.rating10 === column ? 'rating' : '');
		// Seasons, numbers of other sites: read, with nothing to choose
		if (!field && Object.values(columns).includes(column)) return [];
		const example = rows.map(row => (row[column] ?? '').trim()).find(Boolean) ?? '';
		return example || field ? [{ name: column, field, example, isKept: !field && example !== '' && !isPublic(column) }] : [];
	});
	if (!isTitled) return { titles: [], guessedScale: null, columns: names.length > 1 && /\.(csv|tsv|txt)$/i.test(name) ? described : [] };

	const file = name.split('/').pop() ?? '';
	// Personal lists say nothing of what was seen
	if (/^tvtime-.*lists/i.test(file)) return { titles: [], guessedScale: null, columns: [] };
	const fileName = normalize(file);
	const isNotion = isNotionTable(file);
	const pages = isNotion ? notionPages(files, name) : [];
	// A whole space of Notion also has tables of tasks or recipes
	if (isNotion && name.includes('/') && !FILM_WORDS.test(fileName) && !columns.tmdb && !columns.imdb && !FILM_COLUMNS.some(key => header.has(key))) return { titles: [], guessedScale: null, columns: [] };
	// Our own export: everything has its place
	const isOwn = OWN_COLUMNS.every(column => names.includes(column));
	const own = (row: Row, column: string) => isOwn ? (row[column] ?? '').trim() : '';
	const rawColumns = isOwn ? names.flatMap((column): [string, string][] => RAW_COLUMNS[column] ? READ_APART.includes(RAW_COLUMNS[column]) ? [] : [[column, RAW_COLUMNS[column]]] : column === 'Quotes' ? [[column, 'quotes']] : [...USUAL_COLUMNS, OWN_STATUS, WARNINGS].includes(column) || !isFreeName(column) ? [] : [[column, column]]) : [];
	const isWishFile = WATCHLIST_FILE.test(fileName) || (has('movieid', 'averagerating') && !header.has('rating'));
	const isWatchedFile = !isWishFile && WATCHED_FILE.test(file);
	// These columns only exist for films
	const isFilms = has('movieid', 'averagerating') || ['WatchedDate', 'Rating10', 'tmdbID', 'imdbID', 'LetterboxdURI'].some(column => column in (rows[0] ?? {}));

	const readRatings = rows.map(row => readRating(read(row, 'rating10') || read(row, 'rating')));
	const ratings = readRatings.map(({ value, outOf }) => outOf === null ? value : null);
	const starScale = readRatings.some(({ value, outOf }) => outOf === 10 && Number.isInteger((value ?? 0) * 2) && (value ?? 0) > 5) ? 10 : 5;
	const expected = columns.rating10 ? 10 : scaled && columns.rating === header.get(scaled[0]) ? Number(scaled[2]) : ['ratedat', 'catalogdate', 'isdone', 'mediaid'].some(key => header.has(key)) ? 10
		: isFilms || ['votedate', 'directors', 'episodesseen'].some(key => header.has(key)) ? 5 : null;
	const guess = guessScale(ratings);
	const isSure = expected !== null && ratings.every(rating => (rating ?? 0) <= expected);
	const outOf = isOwn ? 5 : scale ?? (isSure ? expected : guess);

	const toDate = dateReader(rows.flatMap(row => [read(row, 'watchedOn'), read(row, 'isWatched'), read(row, 'markedOn')]));
	const numbers = rows.map(row => ({ season: toNumber(read(row, 'season')), number: toNumber(read(row, 'episode')) }));
	// The id of an episode names one episode: seen on two of them, it is the one of the show
	const isShowId = (field: 'tmdb' | 'imdb' | 'tvdb') => {
		const known = new Map<string, string>();
		return rows.some((row, i) => {
			const id = read(row, field);
			const { season, number } = numbers[i] ?? {};
			if (!id || !number) return false;
			const key = `${season}x${number}`;
			const other = known.get(id);
			known.set(id, other ?? key);
			return other !== undefined && other !== key;
		});
	};
	const ofShow = { tmdb: isShowId('tmdb'), imdb: isShowId('imdb'), tvdb: isShowId('tvdb') };

	// "Films and series" says nothing of each line
	const isShowFile = (/series|shows/.test(fileName) && !/film|movie/.test(fileName)) || header.has('showtitle');
	const titles = rows.flatMap((row, i): ImportedTitle[] => {
		const kind = typeOf(read(row, 'mediaType'));
		if (kind === 'other') return [];
		const { season = null, number = null } = numbers[i] ?? {};
		const isEpisode = season !== null && number !== null && number > 0;
		const isSeason = season !== null && !isEpisode;
		const { title, year } = splitYear(plainText(read(row, 'original').split(' / ')[0] || read(row, 'title')));
		const isYamtrack = columns.mediaId !== undefined && read(row, 'source') === 'tmdb';
		const id = (field: 'tmdb' | 'imdb' | 'tvdb') => isEpisode && title && !ofShow[field] ? '' : read(row, field);
		const link = isEpisode || isSeason ? '' : read(row, 'link');
		const page = /themoviedb\.org\/(movie|tv)\/(\d+)/.exec(`${link} ${read(row, 'tmdb')}`);
		const pageType = page && (page[1] === 'tv' ? 'Series' as const : 'Movie' as const);
		const base = {
			type: pageType ?? kind ?? (season !== null || isShowFile ? 'Series' as const : isFilms ? 'Movie' as const : null),
			title, year: toNumber(/(?:18|19|20)\d{2}/.exec(read(row, 'year'))?.[0]) ?? year,
			tmdbId: toNumber(isYamtrack ? read(row, 'mediaId') : page?.[2] ?? id('tmdb')) || null,
			tvdbId: toNumber(read(row, 'showTvdb') || id('tvdb')) || null,
			imdbId: toImdbId(id('imdb')) || (/imdb\.com/.test(link) ? toImdbId(link) : ''),
		};
		if (!title && base.tmdbId === null && base.tvdbId === null && !base.imdbId) return [];
		// Sites without a type but with an id of TMDB only know films
		if (base.tmdbId !== null) base.type ??= 'Movie';

		const flag = read(row, 'isWatched');
		const action = normalize(read(row, 'action'));
		const isWished = isYes(read(row, 'isWished')) || action === 'watchlist' || (read(row, 'listedOn') !== '');
		const { value = null, outOf: ownScale = null } = readRatings[i] ?? {};
		const rating = toRating(value, ownScale === null ? outOf : /\d/.test(read(row, 'rating10') || read(row, 'rating')) ? ownScale : starScale);
		if (isEpisode || isSeason) {
			if (isNo(flag) || isWished) return [];
			const note: EpisodeNote = { season, number: isEpisode ? number : null, rating, comment: plainLines(read(row, 'comment')) };
			return [newTitle({ ...base, type: 'Series', isWatched: isEpisode, episodes: isEpisode ? [{ season, number, ...dated(toDate(read(row, 'watchedOn'))) }] : [], episodeNotes: rating === null && !note.comment ? [] : [note] })];
		}

		// "2024-01-01, 2024-02-02" in our own export
		const listed = flag.split(/,\s*/).filter(isValidDate);
		const day = toDate(read(row, 'watchedOn')) ?? toDate(flag);
		// A status added by the user, in our own export or in a file of theirs
		const named = ownStatus(own(row, OWN_STATUS)) ?? ownStatus(read(row, 'status'));
		const said = named ? meaningOf(named.name, 'Series') : statusOf(read(row, 'status'));
		// Must writes a date in its lists of films to watch too
		const dates = isWishFile && said !== 'Complete' && !isYes(flag) ? [] : listed.length > 0 ? listed : day ? [day] : [];
		const count = toNumber(read(row, 'seenCount')) ?? 0;
		const total = toNumber(read(row, 'episodeCount')) ?? 0;
		const status = said || (count > 0 ? (count >= total && total > 0 ? 'Complete' : 'In Progress') : statusOf(read(row, 'list')));
		const isKnownSeen = isYes(flag) || dates.length > 0 || rating !== null || read(row, 'watchedOn') === 'unknown' || /^(watch(ed)?|history|ratings?)$/.test(action);
		// Neither seen nor to watch. In Notion, a box left empty is a film to watch.
		if (!isNotion && !status && isNo(flag) && !isWished && !isKnownSeen) return [];
		// A rating can come before the film: only a viewing says more than a list of films to watch
		const isToWatch = isWished ? !isYes(flag) && dates.length === 0 : !isKnownSeen && (isWishFile || isNo(flag));
		const isWatched = status ? status === 'Complete' : !isToWatch;
		const comment = plainLines(read(row, 'comment'));
		// "2024-01-01: …" for each viewing, in our own export
		const comments = commentsByDay(comment);
		const isSaid = dates.length === 1 || comments !== null;
		// "2024-01-01 → 2024-01-02, 2024-03-03": the last one is not finished
		const startedOn = isOwn ? /(?:^|, )(\d{4}-\d{2}-\d{2})$/.exec(read(row, 'startedOn'))?.[1] ?? null : toDate(read(row, 'startedOn'));
		// "2024-01-01 → 2024-01-02" in our own export
		const starts = new Map(Array.from(read(row, 'startedOn').matchAll(/(\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2})/g), ([, start = '', end = '']) => [end, start]));
		const startOf = (date: string) => {
			const started = starts.get(date) ?? (dates.length === 1 && starts.size === 0 ? toDate(read(row, 'startedOn')) ?? undefined : undefined);
			return isStartOf(started, date) ? { started } : {};
		};
		const ratings = commentsByDay(own(row, 'Ratings by date'));
		const seen = Array.from(parseSeen(own(row, 'Episodes list'))).flatMap(([season, numbers]) => Array.from(numbers, number => ({ season, number })));
		const [day0] = dates.length === 1 ? dates : [];
		// Who was there and where, for each viewing. Older files only had it for the whole title: with several dates, nothing says which one it was.
		const details = new Map(parseViewings({ watched: dates, watch_notes: own(row, 'Viewings in detail').split(/\r?\n/) }).map(({ date, people, place }) => [date, { ...(people ? { people } : {}), ...(place ? { place } : {}) }]));
		const hasDetails = own(row, 'Viewings in detail') !== '';
		const company = isOwn && day0 ? { ...(own(row, 'With') ? { people: own(row, 'With').split(', ') } : {}), ...(own(row, 'Where') ? { place: own(row, 'Where') } : {}) } : {};
		const kept = isOwn ? [...(named ? [] : [OWN_STATUS]), ...(day0 || hasDetails ? [] : ['With', 'Where'])] : described.filter(({ isKept }) => isKept).map(({ name }) => name);
		return [newTitle({
			...base, status: base.type === 'Movie' && status === 'Complete' ? 'Watched' : status, isWatched, ...(named ? { ownStatus: named.name } : {}), ...(own(row, WARNINGS) ? { warnings: readWarnings(own(row, WARNINGS)) } : {}),
			// The rating of a dated line belongs to that viewing
			rating: dates.length === 1 && isWatched && !isOwn ? null : rating,
			viewings: isWatched ? dates.map(date => ({ date, ...startOf(date), ...(hasDetails ? details.get(date) : company), rating: isOwn ? toNumber(ratings?.get(date)) : dates.length === 1 ? rating : null, comment: comments ? comments.get(date) ?? '' : dates.length === 1 ? comment : '' })) : [],
			markedOn: isWatched && dates.length === 0 ? toDate(read(row, 'markedOn')) ?? days.get(row['movie_id'] ?? '') ?? null : null,
			comment: isWatched && isSaid && dates.length > 0 ? '' : comment,
			started: status === 'In Progress' ? startedOn : null, ...(isValidDate(own(row, 'Added on')) ? { addedOn: own(row, 'Added on') } : {}),
			text: pages.length > 0 && columns.title ? notionText(pages, row[columns.title] ?? '', row, [comment]) : '',
			isFavorite: isYes(read(row, 'favorite')),
			extras: joinExtras([{ name: 'tags', value: read(row, 'tags') }, ...kept.map(name => ({ name, value: (row[name] ?? '').trim() }))]),
			episodes: seen, isRewatch: isYes(own(row, 'To rewatch')), planned: isValidDate(own(row, 'Planned for')) ? { date: own(row, 'Planned for'), place: own(row, 'Planned at') } : null,
			lists: own(row, 'Lists').split('\n').filter(Boolean).map(name => ({ name: name.trim(), position: i })),
			...(rawColumns.length > 0 ? { raw: Object.fromEntries(rawColumns.flatMap(([column, name]) => { const value = rawValue(name, (row[column] ?? '').trim()); return value === null ? [] : [[name, value]]; })) } : {}),
			seenUpTo: seen.length === 0 && count > 0 && status !== 'Complete' ? { count } : null,
			isUnsure: !status && !isKnownSeen && !isToWatch && !isWatchedFile,
		})];
	});
	return { titles, guessedScale: isOwn || isSure || ratings.every(rating => !rating) ? null : guess, columns: isOwn ? [] : described };
}
