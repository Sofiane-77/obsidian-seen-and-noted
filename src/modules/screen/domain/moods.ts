import { genreName, isSameGenre } from './genres';
import type { Media } from './media';
import { normalize } from './text';

// What one feels like watching, deduced from the genres and the length: nothing has to be filled in.
// The user can change what a mood means, make their own and say what a title is.
export interface Mood {
	id: string;
	// Empty: one of ours, named in the language of Obsidian
	name: string;
	// English names of TMDB. One of them is enough
	genres: string[];
	without: string[];
	// Minutes. Negative: at least. 0: any length
	length: number;
	isShown: boolean;
	// Names it had before, still written in some notes
	former?: string[];
}
type MoodTitle = Pick<Media, 'genres' | 'runtime'> & { moods?: string[] | null };

const mood = (id: string, genres: string[], without: string[] = [], { length = 0, isShown = true } = {}): Mood => ({ id, name: '', genres, without, length, isShown });
export const USUAL_MOODS: readonly Mood[] = [
	mood('light', ['Comedy', 'Family', 'Animation', 'Music'], ['Horror', 'Thriller', 'War', 'Crime']),
	mood('laugh', ['Comedy'], ['Horror', 'Thriller', 'War']),
	mood('intense', ['Thriller', 'Action', 'Crime', 'War', 'Horror'], ['Comedy', 'Family']),
	mood('moving', ['Drama', 'Romance'], ['Action', 'Horror']),
	mood('escape', ['Adventure', 'Fantasy', 'Science Fiction']),
	mood('shivers', ['Horror'], [], { isShown: false }),
	mood('learn', ['Documentary', 'History'], [], { isShown: false }),
	mood('short', [], [], { length: 95 }),
];
export type UsualMood = 'light' | 'laugh' | 'intense' | 'moving' | 'escape' | 'shivers' | 'learn' | 'short';
export const isUsualMood = (id: string): id is UsualMood => USUAL_MOODS.some(usual => usual.id === id);

// The numbers of TMDB, for the notes written in a third language. Shows have genres that hold two of them.
const GENRES: Record<string, { ids: string[]; pairs?: string[] }> = {
	Action: { ids: ['28', '10759'], pairs: ['Action & Adventure'] },
	Adventure: { ids: ['12', '10759'], pairs: ['Action & Adventure'] },
	Animation: { ids: ['16'] },
	Comedy: { ids: ['35'] },
	Crime: { ids: ['80'] },
	Documentary: { ids: ['99'] },
	Drama: { ids: ['18'] },
	Family: { ids: ['10751', '10762'], pairs: ['Kids'] },
	Fantasy: { ids: ['14', '10765'], pairs: ['Sci-Fi & Fantasy'] },
	History: { ids: ['36'] },
	Horror: { ids: ['27'] },
	Music: { ids: ['10402'] },
	Mystery: { ids: ['9648'] },
	Romance: { ids: ['10749'] },
	'Science Fiction': { ids: ['878', '10765'], pairs: ['Sci-Fi & Fantasy'] },
	Thriller: { ids: ['53'] },
	War: { ids: ['10752', '10768'], pairs: ['War & Politics'] },
	Western: { ids: ['37'] },
};
export const MOOD_GENRES: readonly string[] = Object.keys(GENRES);
export const moodGenreName = (genre: string, isFrench: boolean) => genreName(genre, isFrench ? 'fr' : 'en');

const isGenre = (name: string, wanted: string, keyOf: (name: string) => string) => {
	const { ids = [], pairs = [] } = GENRES[wanted] ?? {};
	return [wanted, ...pairs].some(other => isSameGenre(name, other)) || ids.includes(keyOf(name));
};

// Only a limit of time: it goes with a feeling instead of taking its place
export const isOnlyLength = ({ genres, without }: Mood) => genres.length === 0 && without.length === 0;

function fits({ genres, without }: Mood, title: MoodTitle, keyOf: (name: string) => string): boolean {
	const has = (wanted: string) => title.genres.some(name => isGenre(name, wanted, keyOf));
	return title.genres.length > 0 && (genres.length === 0 || genres.some(has)) && !without.some(has);
}
const lasts = ({ length }: Mood, { runtime }: MoodTitle) => length === 0 || (runtime !== null && runtime > 0 && (length > 0 ? runtime < length : runtime >= -length));

// What ours were called before: a saved search can still have these words
const FORMER: Partial<Record<UsualMood, readonly string[]>> = {
	light: ['Léger', 'Light'], laugh: ['Pour rire', 'For a laugh'], intense: ['Intense'], moving: ['Émouvant', 'Moving'], escape: ['S’évader', 'S\'évader'], learn: ['Learn something'], short: ['Court', 'Short'],
};
export const formerNames = ({ id, name }: Mood): readonly string[] => !name && isUsualMood(id) ? FORMER[id] ?? [] : [];

// The word written in the notes: it does not change with the language of Obsidian
export const moodKey = ({ id, name }: Mood) => isUsualMood(id) ? id : name;
const isSame = (a: string, b: string) => normalize(a).trim() === normalize(b).trim();
export const hasMood = (written: readonly string[], one: Mood) => written.some(word => [moodKey(one), ...(one.name ? [one.name] : []), ...(one.former ?? [])].some(name => isSame(word, name)));

// What the user said of the title wins over what its genres say. The length is always a fact.
export function isInMood(one: Mood, title: MoodTitle, keyOf: (name: string) => string = name => name): boolean {
	if (!lasts(one, title)) return false;
	if (isOnlyLength(one)) return one.length !== 0;
	return title.moods ? hasMood(title.moods, one) : fits(one, title, keyOf);
}

// Two feelings: one or the other. A limit of time applies to both.
export function matchesMoods(chosen: readonly Mood[], title: MoodTitle, keyOf?: (name: string) => string): boolean {
	const feelings = chosen.filter(one => !isOnlyLength(one));
	return chosen.filter(isOnlyLength).every(one => isInMood(one, title, keyOf)) && (feelings.length === 0 || feelings.some(one => isInMood(one, title, keyOf)));
}

// Of several titles at once. "usual": what their genres say
export const MOOD_CHANGES = ['add', 'remove', 'replace', 'usual'] as const;
export type MoodChange = typeof MOOD_CHANGES[number];

// What to write in the note. Null: nothing, its genres say the same
export function changedMoods(title: MoodTitle, moods: readonly Mood[], chosen: ReadonlySet<string>, how: MoodChange, keyOf?: (name: string) => string): string[] | null {
	if (how === 'usual') return null;
	const deduced = moods.filter(one => isInMood({ ...one, length: 0 }, { ...title, moods: null }, keyOf));
	const written = title.moods ?? null;
	const now = written ? moods.filter(one => hasMood(written, one)) : deduced;
	// Words of the note that are not a mood any more stay in it
	const others = (written ?? []).filter(word => !moods.some(one => hasMood([word], one)));
	const next = moods.filter(one => how === 'replace' ? chosen.has(one.id) : how === 'add' ? now.includes(one) || chosen.has(one.id) : now.includes(one) && !chosen.has(one.id));
	if (others.length === 0 && next.length === deduced.length && next.every(one => deduced.includes(one))) return null;
	return [...next.map(moodKey), ...others];
}

export const allMoods = (saved: readonly Mood[] | null): Mood[] => (saved ?? USUAL_MOODS).map(one => ({ ...one, genres: [...one.genres], without: [...one.without] }));

// A file changed by hand must not break the screen
export function cleanMoods(saved: unknown): Mood[] | null {
	if (!Array.isArray(saved)) return null;
	const texts = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
	return saved.flatMap(value => {
		const { id, name, genres, without, length, isShown, former } = (value ?? {}) as Partial<Record<keyof Mood, unknown>>;
		if (typeof id !== 'string' || !id || (!isUsualMood(id) && (typeof name !== 'string' || !name.trim()))) return [];
		return [{ id, name: typeof name === 'string' ? name : '', genres: texts(genres), without: texts(without), length: typeof length === 'number' && Number.isFinite(length) ? length : 0, isShown: isShown !== false, ...(former === undefined ? {} : { former: texts(former) }) }];
	});
}

export function newMoodId(moods: readonly Mood[]): string {
	for (let i = 1; ; i++) if (!moods.some(({ id }) => id === `own-${i}`)) return `own-${i}`;
}
