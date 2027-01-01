import { dated, newTitle, mergeTitles, toDay, type EpisodeName, type ImportedTitle } from './importedTitle';
import { toNumber, toText } from './frontmatter';
import { normalize } from './search';
import { columnKey, dateReader, type Row } from './table';

const WORDS = [['one', 'un', 'une'], ['two', 'deux'], ['three', 'trois'], ['four', 'quatre'], ['five', 'cinq'], ['six'], ['seven', 'sept'], ['eight', 'huit'], ['nine', 'neuf'], ['ten', 'dix']];
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const COUNT = `\\d+|${[...WORDS.flat(), ...ROMAN].sort((a, b) => b.length - a.length).join('|')}`;

// "2", "II" and "Two"
export function toCount(text: string): number | null {
	if (/^\d+$/.test(text)) return Number(text);
	const word = text.toLowerCase();
	const place = Math.max(WORDS.findIndex(names => names.includes(word)), ROMAN.indexOf(word));
	return place < 0 ? null : place + 1;
}

// Netflix writes "Show: Season 2: Name of the episode", in the language of the account
const SEASON = new RegExp(`^(.+?):\\s*(?:(?:season|series|saison|staffel|temporada|stagione|seizoen|sezon|säsong|sæson|sesong|part|partie|teil|parte|volume|livre|book)\\s+(${COUNT})|limited series|mini-?series|mini-?série|miniserie|série limitée|serie limitada)\\s*:\\s*(.+)$`, 'i');
// "Stranger Things: Stranger Things 4: Chapter One"
const NAMED_SEASON = /^(.+?):\s*\1\s+(\d+)\s*:\s*(.+)$/i;
const EPISODE = 'episode|épisode|folge|episodio|episódio|aflevering|odcinek|avsnitt|afsnit';
const EPISODE_NUMBER = new RegExp(`^(?:${EPISODE})\\s+(\\d+)(?=\\s*(?:[:.–-]|$))`, 'i');
// Older files: "Name of the episode (Episode 24)"
const EPISODE_END = new RegExp(`^(.*?)\\s*\\((?:${EPISODE})\\s+(\\d+)\\)$`, 'i');
const CHAPTER_END = new RegExp(`:\\s*(?:chapter|chapitre|part|partie|kapitel|capítulo|capitolo)\\s+(?:${COUNT})$`, 'i');

export function episodeTitle(show: string, season: number, name: string, date: string | null): ImportedTitle {
	const number = toNumber(EPISODE_END.exec(name)?.[2] ?? EPISODE_NUMBER.exec(name)?.[1]);
	const names: EpisodeName[] = number === null ? [{ season, name, ...dated(date) }] : [];
	return newTitle({ type: 'Series', title: show, status: 'In Progress', episodes: number === null ? [] : [{ season, number, ...dated(date) }], episodeNames: names, markedOn: date });
}

const PART = new RegExp(`^(.*?)[\\s,:(–-]*(?:\\b(?:part|pt\\.?|partie|teil|parte|chapter|chapitre)\\s+(${COUNT})|\\((\\d+)\\)|(\\d+)(?:re|ere|e|eme)\\s+partie)\\)?$`, 'i');
const letters = (text: string) => normalize(text).replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');

const partOf = (name: string) => {
	const match = PART.exec(normalize(name));
	const count = toCount(match?.[2] ?? match?.[3] ?? match?.[4] ?? '');
	return match && count !== null ? { base: letters(match[1] ?? ''), count } : null;
};

// "Chapter One: The Vanishing" or only "The Vanishing", "Hell Week: Part 1" or "Hell Week (1)". The most faithful first.
export function episodeKeys(name: string): string[] {
	const short = name.replace(/^[^:]+:\s*/, '');
	// The "Part 1" of something else is another episode
	const forms = short === name || partOf(short)?.base === '' ? [name] : [name, short];
	const parts = forms.map(partOf).flatMap(part => part ? [`${part.base}#${part.count}`] : []);
	return Array.from(new Set([...forms.map(letters), ...parts])).filter(Boolean);
}

const isHistory = (row: Row) => Object.keys(row).map(columnKey).sort().join() === 'date,title';
// The files received after asking Netflix for all the data
const isActivity = (row: Row) => 'Profile Name' in row && 'Start Time' in row && 'Title' in row;
export const isNetflixRatings = (row: Row) => 'Profile Name' in row && 'Title Name' in row && ('Thumbs Value' in row || 'Star Value' in row);
export const isNetflix = (row: Row) => isHistory(row) || isActivity(row) || isNetflixRatings(row);

export function netflixProfiles(rows: Row[]): string[] {
	return 'Profile Name' in (rows[0] ?? {}) ? Array.from(new Set(rows.map(row => toText(row['Profile Name'])).filter(Boolean))) : [];
}

const MIN_SECONDS = 120;
function lasted(duration: string | undefined): boolean {
	const match = /^(\d+):(\d+):(\d+)$/.exec(duration ?? '');
	return !match || Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) >= MIN_SECONDS;
}

// "The King: Eternal Monarch: Friday" is an episode of "The King" or of "The King: Eternal Monarch"
function splits(text: string): { show: string; name: string }[] {
	return Array.from(text.matchAll(/:\s+/g), ({ index, 0: colon }) => ({ show: text.slice(0, index).trim(), name: text.slice(index + colon.length).trim() }))
		.filter(({ show, name }) => show && name && !CHAPTER_END.test(show));
}

// Netflix often leaves the season out: "Boots: Bullseye" looks like "Kingsman: The Golden Circle". The other lines
// of the file tell where the name of the show ends, and TMDB which one is a film.
function withMaybeEpisodes(titles: ImportedTitle[]): ImportedTitle[] {
	const counts = new Map<string, number>();
	for (const text of new Set(titles.filter(({ type }) => type === null).map(({ title }) => title))) {
		for (const { show } of splits(text)) counts.set(show, (counts.get(show) ?? 0) + 1);
	}
	return titles.map(title => {
		if (title.type !== null) return title;
		const best = splits(title.title).sort((a, b) => (counts.get(b.show) ?? 0) - (counts.get(a.show) ?? 0) || b.show.length - a.show.length)[0];
		return best ? { ...title, maybeEpisode: best } : title;
	});
}

export function readNetflix(rows: Row[], profile: string | null): ImportedTitle[] {
	const cells = rows.map(row => Object.fromEntries(Object.entries(row).map(([name, value]) => [columnKey(name), toText(value)])));
	const toDate = dateReader(cells.map(row => row['date'] || row['starttime'] || ''));
	// The hours are in UTC: the evening there can be the next day here
	const toLocal = (start: string) => {
		const day = toDate(start.replace(/[T ].*$/, ''));
		const [, hour, minute] = /[T ](\d{1,2}):(\d{2})/.exec(start) ?? [];
		return day && hour && minute ? toDay(`${day}T${hour.padStart(2, '0')}:${minute}:00Z`) : day;
	};
	return withMaybeEpisodes(cells.flatMap((row): ImportedTitle[] => {
		if (row['profilename'] !== undefined) {
			// Trailers and titles opened by mistake
			if ((profile !== null && row['profilename'] !== profile) || row['supplementalvideotype'] || !lasted(row['duration'])) return [];
		}
		const text = row['title'] ?? '';
		// Some lines have lost the name of their show
		if (!text || text.startsWith(':')) return [];
		const date = row['starttime'] ? toLocal(row['starttime']) : toDate(row['date'] ?? '');
		const match = NAMED_SEASON.exec(text) ?? SEASON.exec(text);
		if (match) return [{ ...episodeTitle(match[1] ?? '', toCount(match[2] ?? '1') ?? 1, match[3] ?? '', date), isNetflix: true }];
		// "Bodyguard: Episode 4": only one season
		const numbered = splits(text).find(({ name }) => EPISODE_NUMBER.test(name) || EPISODE_END.test(name));
		if (numbered) return [{ ...episodeTitle(numbered.show, 1, numbered.name, date), isNetflix: true }];
		// An episode always comes after the name of its show
		return [newTitle({ type: /:\s/.test(text) ? null : 'Movie', title: text, isNetflix: true, isWatched: true, viewings: date ? [{ date, rating: null, comment: '' }] : [] })];
	}));
}

export const THUMBS = ['down', 'up', 'love'] as const;
export type Thumb = typeof THUMBS[number];
// What each one is worth, for the user
export type ThumbValues = Partial<Record<Thumb, number>>;

const thumbOf = (row: Row): Thumb | null => THUMBS[(toNumber(row['thumbsvalue']) ?? 0) - 1] ?? null;

// Stars until 2017, thumbs since
export function readNetflixRatings(rows: Row[], profile: string | null, values: ThumbValues): { titles: ImportedTitle[]; thumbs: Thumb[] } {
	const cells = rows.map(row => Object.fromEntries(Object.entries(row).map(([name, value]) => [columnKey(name), toText(value)])));
	const mine = cells.filter(row => row['titlename'] && (profile === null || row['profilename'] === profile));
	const moment = (row: Row) => row['eventutcts'] ?? '';
	const titles = new Map<string, ImportedTitle>();
	const thumbs = new Set<Thumb>();
	// The last opinion wins, when the file dates them
	for (const row of [...mine].sort((a, b) => moment(b).localeCompare(moment(a)))) {
		const title = row['titlename'] ?? '';
		if (titles.has(title)) continue;
		const isThumb = /thumb/i.test(row['ratingtype'] ?? '') || !toNumber(row['starvalue']);
		const thumb = isThumb ? thumbOf(row) : null;
		const stars = isThumb ? null : toNumber(row['starvalue']);
		if (!thumb && !(stars !== null && stars > 0)) continue;
		if (thumb) thumbs.add(thumb);
		titles.set(title, newTitle({
			title, isNetflix: true, isWatched: true, rating: thumb ? values[thumb] ?? null : Math.min(5, stars ?? 0), markedOn: toDay(moment(row).replace(' ', 'T')),
			// A thumb can be given without having seen it
			isUnsure: thumb !== null,
		}));
	}
	return { titles: Array.from(titles.values()), thumbs: THUMBS.filter(thumb => thumbs.has(thumb)) };
}

// The ratings do not say if a title is a film: the history does
export function joinNetflixRatings(titles: ImportedTitle[]): ImportedTitle[] {
	const isRating = (title: ImportedTitle) => title.isNetflix && title.type === null && !title.maybeEpisode;
	const history = titles.filter(title => title.isNetflix && !isRating(title));
	const joined = new Map<ImportedTitle, ImportedTitle>();
	const left = titles.filter(isRating).flatMap((rating): ImportedTitle[] => {
		const name = letters(rating.title);
		const same = history.filter(({ title }) => letters(title) === name);
		const [only] = same;
		if (only && same.length === 1) {
			joined.set(only, mergeTitles(only, rating));
			return [];
		}
		return [history.some(({ maybeEpisode }) => maybeEpisode && letters(maybeEpisode.show) === name) ? { ...rating, type: 'Series' } : rating];
	});
	return [...titles.filter(title => !isRating(title)).map(title => joined.get(title) ?? title), ...left];
}
