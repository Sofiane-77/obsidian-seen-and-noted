import { UserError } from '../../../core/userError';
import { placeParts } from '../domain/anime';
import type { UserChoices } from '../domain/properties';
import { elsewhereProperties, newNoteProperties, type TmdbDetails } from '../domain/properties';
import { bareDetails, readPage, type Found as Elsewhere } from '../domain/elsewhere';
import { missingQuote, quoteBlock } from '../domain/importPreview';
import { hasViewings, importChanges, markProperties, memoryProperties, namedStatus, namesakes, plannedProperties, pickMatch, pickReleased, clearest, simplify, withoutEpisodeDates, type Candidate } from '../domain/imports';
import { mergeTitles, newTitle, type EpisodeName, type ImportedTitle } from '../domain/importedTitle';
import { keptOf, nameInBlock, putBlock, type Answer, type Kept } from '../domain/kept';
import { inEveryLanguage, t } from '../i18n';
import { episodeKeys } from '../domain/netflix';
import { episodesUpTo, type Episode } from '../domain/episodes';
import { joinDates, type WatchedEpisode } from '../domain/episodeDates';
import { episodeNoteProperties, type EpisodeNote } from '../domain/episodeNotes';
import { mediaKey, STOPPED_STATUSES, type Media, type MediaType } from '../domain/media';
import { type Frontmatter } from '../domain/frontmatter';
import { viewingProperties } from '../domain/viewings';
import type { CreatedNote, UndoEntry } from './noteStore';
import type { ScreenModule } from '../module';
import type { Progress } from './bulkRunner';
import { runPool } from '../../../core/pool';
import { TmdbError } from '../providers/tmdb';

// All that an import asks of the module
export type ImporterNeeds = Pick<ScreenModule, 'app' | 'details' | 'elsewhere' | 'episodes' | 'keepSettings' | 'language' | 'library' | 'lists' | 'settings' | 'shows' | 'titles' | 'tmdb'>;

// Episodes known by their name only, that TMDB calls something else
export interface LostEpisodes {
	path: string;
	title: string;
	names: EpisodeName[];
}

export interface ImportReport {
	created: number;
	updated: number;
	// Already there, with nothing to add
	same: number;
	notFound: ImportedTitle[];
	failed: { title: string; error: unknown }[];
	lostEpisodes: LostEpisodes[];
	isStopped: boolean;
	// The other sites were asked too
	isSearched?: boolean;
	// Where each title is, by its key
	paths: Map<string, Pick<Media, 'path' | 'title'>>;
}

export interface ImportOptions {
	// Comments without a viewing go in the text of the note
	writesComments?: boolean;
	// Undone together with the previous import
	isMore?: boolean;
	// Titles that are only liked, commented or in a list are not added. The ones of the library are still completed.
	skipsListed?: boolean;
	// What the user chose when a note and its original both changed, by title
	answers?: ReadonlyMap<string, ReadonlyMap<string, Answer>>;
	// Sees what was found before anything is written. True: it takes over.
	takesOver?: (found: MatchResult) => Promise<boolean>;
}

// Some files only have ids
export const nameOf = ({ title, imdbId, tmdbId, tvdbId }: ImportedTitle) => title || imdbId || (tmdbId ? `TMDB ${tmdbId}` : `TVDB ${tvdbId}`);

// lost: episodes of an anime site that TMDB does not have
// taken: what was chosen on TMDB when it could be another one, with the line of the file as it was
export interface Match { type: MediaType; id: number; title: ImportedTitle; lost?: EpisodeName[]; taken?: Taken & { line: ImportedTitle } }
// isPicked: by the user
export interface Taken { title: string; year: string; isPicked?: boolean }
interface Found { type: MediaType; id: number; taken?: Taken }
// outside: titles that are not added, but have their place in a list
export interface MatchResult { matches: Map<string, Match>; outside?: Map<string, Match>; notFound: ImportedTitle[]; failed: ImportReport['failed']; isSearched?: boolean }

type Named = Pick<Match, 'type' | 'id' | 'title'>;
// A title that TMDB does not have goes by its page
export const keyOf = ({ type, id, title }: Named) => title.elsewhere?.page ?? mediaKey(type, id);
export const noteOf = (plugin: ImporterNeeds, { type, id, title }: Named): Media | undefined => title.elsewhere ? plugin.titles.unlinkedNote(title.elsewhere) : plugin.library.find(type, id);

// The site no longer has it: what the search said. No answer at all is a failure, the title can be tried again.
const detailsOf = async (plugin: ImporterNeeds, { type, id, title }: Named): Promise<TmdbDetails> =>
	title.elsewhere ? await plugin.elsewhere.details(type, title.elsewhere.page) ?? bareDetails(title.elsewhere) : plugin.tmdb.details(type, id);

// Added before from another site: the same title of a file goes in its note
function unlinkedOf(plugin: ImporterNeeds, { type, title, original, year, imdbId }: ImportedTitle): Elsewhere | null {
	const names = [title, original].filter(Boolean).map(simplify);
	const [only, ...others] = plugin.library.all().filter(media => media.tmdbId === null && media.foundOn && (!type || media.type === type)
		&& ((imdbId !== '' && media.imdbId === imdbId) || ([media.title, media.originalTitle].some(name => name && names.includes(simplify(name))) && (year === null || media.year === null || Math.abs(media.year - year) <= 1))));
	const page = only && others.length === 0 ? readPage(only.foundOn) : null;
	return only && page ? { source: page.source, type: only.type, title: only.title, year: String(only.year ?? ''), imdbId: only.imdbId, tvdbId: null, page: only.foundOn, poster: null, overview: '' } : null;
}

async function findAnime(plugin: ImporterNeeds, { type, title, imdbId }: ImportedTitle): Promise<{ type: MediaType; id: number } | null> {
	// The list can give a film the number of its show
	const byImdb = imdbId ? await plugin.tmdb.findByImdb(imdbId) : null;
	if (byImdb && byImdb.type === type) return byImdb;
	const candidates = await plugin.tmdb.candidates(title, null, type ?? 'Series');
	// TMDB searches in the other titles without showing them: a single answer is the right one
	const [only, ...others] = candidates;
	const id = pickMatch(candidates, title, null) ?? (only?.isAnimated && others.length === 0 ? only.id : null);
	return id === null ? null : { type: type ?? 'Series', id };
}

const ALIKE = 5;

const takenAs = (type: MediaType, { id, title, year }: Candidate): Found => ({ type, id, taken: { title, year } });
// Another one has the same name, or the years do not agree: the user can check
function foundAs(type: MediaType, film: Candidate, all: Candidate[], name: string, year: number | null): Found {
	const isNear = ({ year: shown }: Candidate) => year === null || (shown !== '' && Math.abs(Number(shown) - year) <= 1);
	const isSure = isNear(film) && !namesakes(all, name).some(other => other.id !== film.id && isNear(other));
	return isSure ? { type, id: film.id } : takenAs(type, film);
}

// The same film can have another date on the site of the file.
// others: nothing has this name, but one of these can be the film under another one
async function findFilm({ tmdb }: ImporterNeeds, name: string, language: string, year: number): Promise<{ film: Candidate | null; found?: Found; others: Candidate[]; isAmbiguous?: boolean }> {
	const released = await tmdb.candidates(name, year, 'Movie', language);
	const film = pickReleased(released, name, year);
	if (film) return { film, found: foundAs('Movie', film, released, name, year), others: [] };
	const close = (list: Candidate[]) => list.filter(candidate => candidate.year !== '' && Number(candidate.year) >= year - 1);
	// The two sites can disagree by a year
	const all = await tmdb.candidates(name, null, 'Movie', language);
	const id = pickMatch(released, name, year) ?? pickMatch(all, name, year);
	const near = [...released, ...all].find(candidate => candidate.id === id);
	if (near) return { film: near, found: foundAs('Movie', near, [...released, ...all], name, year), others: [] };
	if (namesakes(close(released), name).length > 0 || namesakes(all, name).some(candidate => Math.abs(Number(candidate.year) - year) <= 1)) return { film: null, others: [], isAmbiguous: true };
	return { film: null, others: close(released.length > 0 ? released : all).filter(({ year: shown }) => Number(shown) <= year + 1).slice(0, ALIKE) };
}

async function findOtherName({ tmdb }: ImporterNeeds, name: string, candidates: Candidate[]): Promise<Candidate | null> {
	const expected = simplify(name);
	const found: Candidate[] = [];
	for (const candidate of candidates) if ((await tmdb.otherTitles(candidate.id)).some(title => simplify(title) === expected)) found.push(candidate);
	return clearest(found);
}

const KNOWN = 100;
// Letterboxd puts short series with the films: Chernobyl, Adolescence
async function findShortSeries({ tmdb }: ImporterNeeds, name: string, year: number): Promise<Candidate | null> {
	const show = clearest(namesakes(await tmdb.candidates(name, year, 'Series'), name).filter(candidate => candidate.year === String(year)));
	// A single common word and a show few people know: it can be a coincidence
	return show && (show.votes >= 20 || name.trim().split(/\s+/).length > 2) ? show : null;
}

export async function findOnTmdb(plugin: ImporterNeeds, title: ImportedTitle): Promise<Found | null> {
	if (title.elsewhere) return { type: title.elsewhere.type, id: 0 };
	if (title.tmdbId !== null && title.type) return { type: title.type, id: title.tmdbId };
	if (title.isAnime) return findAnime(plugin, title);
	const known = title.imdbId ? plugin.library.all().find(({ imdbId, tmdbId }) => tmdbId !== null && imdbId === title.imdbId) : undefined;
	if (known?.tmdbId) return { type: known.type, id: known.tmdbId };
	const byImdb = title.imdbId ? await plugin.tmdb.findByImdb(title.imdbId) : null;
	if (byImdb) return byImdb;
	const byTvdb = title.tvdbId !== null && title.type !== 'Movie' ? await plugin.tmdb.findByTvdb(title.tvdbId) : null;
	if (byTvdb) return byTvdb;
	// An export of IMDb has titles that TMDB lacks: a namesake would be wrong
	if (title.imdbId || !title.title) return null;
	const names: [string, string][] = [[title.title, title.language || 'en-US']];
	if (title.original && simplify(title.original) !== simplify(title.title)) names.unshift([title.original, 'en-US']);
	if (title.isNetflix && !plugin.language().startsWith('en')) names.push([title.title, plugin.language()]);
	if (title.type === 'Movie' && title.year !== null) {
		const others: [string, Candidate[]][] = [];
		let isAmbiguous = false;
		for (const [name, language] of names) {
			const found = await findFilm(plugin, name, language, title.year);
			if (!found.film || !found.found) {
				if (found.others.length > 0) others.push([name, found.others]);
				isAmbiguous ||= found.isAmbiguous === true;
				continue;
			}
			const isRare = title.from === 'Letterboxd' && found.film.votes < 20;
			const show = isRare ? await findShortSeries(plugin, name, title.year) : null;
			// A film nobody knows and a series everybody has seen: the user decides
			return show && show.votes >= Math.max(20, found.film.votes * 10) ? null : found.found;
		}
		if (isAmbiguous) return null;
		const show = title.from === 'Letterboxd' ? await findShortSeries(plugin, title.title, title.year) : null;
		if (show) return show.votes < KNOWN ? takenAs('Series', show) : { type: 'Series', id: show.id };
		for (const [name, candidates] of others) {
			const film = await findOtherName(plugin, name, candidates);
			if (film) return takenAs('Movie', film);
		}
		return null;
	}
	const pick = async (name: string, language: string, type: MediaType, year: number | null) => {
		const candidates = await plugin.tmdb.candidates(name, year, type, language);
		const id = pickMatch(candidates, name, title.year);
		const chosen = candidates.find(candidate => candidate.id === id);
		return chosen ? foundAs(type, chosen, candidates, name, title.year) : null;
	};
	const find = async (type: MediaType) => {
		for (const [name, language] of names) {
			// The two sites can disagree by a year
			const chosen = await pick(name, language, type, title.year) ?? (title.year === null ? null : await pick(name, language, type, null));
			if (chosen) return chosen;
		}
		return null;
	};
	const found: Found[] = [];
	for (const type of title.type ? [title.type] : title.maybeEpisode ? ['Movie'] as const : ['Movie', 'Series'] as const) {
		const chosen = await find(type);
		if (chosen) found.push(chosen);
	}
	// A film and a show with the same name: the user decides
	return found.length === 1 ? found[0] ?? null : null;
}

// A list that already exists is left alone
async function createLists(plugin: ImporterNeeds, matches: Map<string, Match>, outside: Map<string, Match>, paths: Map<string, Pick<Media, 'path' | 'title'>>, created: CreatedNote[]): Promise<void> {
	const lists = new Map<string, { position: number; media: Pick<Media, 'path' | 'title'> | null; match: Match }[]>();
	for (const [key, match] of [...matches, ...outside]) {
		const { title } = match;
		const media = paths.get(key) ?? null;
		if (media || outside.has(key)) for (const { name, position } of title.lists) lists.set(name, [...(lists.get(name) ?? []), { position, media, match }]);
	}
	for (const [name, items] of lists) {
		if (await plugin.lists.find(name)) continue;
		try {
			const path = await plugin.lists.createShared(name, false, items.sort((a, b) => a.position - b.position)
				.map(({ media, match: { type, id, title } }) => ({ type, id, title: nameOf(title), year: String(title.year ?? ''), comment: '', media })), false);
			const file = plugin.library.notes.file({ path });
			if (file) created.push({ path, mtime: file.stat.mtime });
		} catch (error) {
			// The titles are imported: a name already taken must not stop anything
			console.warn('Seen & Noted: list not created', error);
		}
	}
}

// The season of the file first, then the others: Netflix does not always cut a show like TMDB
// details: of a show that TMDB does not have
export async function findEpisodes(plugin: ImporterNeeds, id: number, names: EpisodeName[], details: TmdbDetails | null = null): Promise<{ found: WatchedEpisode[]; lost: EpisodeName[]; notes: EpisodeNote[] }> {
	const numbers = ((details ?? await plugin.tmdb.details('Series', id)).seasons ?? []).map(season => season.season_number).sort((a, b) => (a || Infinity) - (b || Infinity));
	const found: WatchedEpisode[] = [];
	const notes: EpisodeNote[] = [];
	// The file is in the language of its site: English when it is not the one of the library
	const languages = details || plugin.language().startsWith('en') ? [plugin.language()] : [plugin.language(), 'en-US'];
	const seasonOf = (number: number, language: string) => details ? plugin.details.season(details, number) : plugin.tmdb.season(id, number, language);
	const same = (episodes: Episode[], name: string): Episode[] => {
		const keys = episodeKeys(name);
		const [full] = keys;
		const exact = episodes.filter(episode => simplify(episode.name) === full);
		return exact.length > 0 ? exact : episodes.filter(episode => episodeKeys(episode.name).some(key => keys.includes(key)));
	};
	const keep = ({ season, number }: Episode, { dates, rating = null, comment = '' }: EpisodeName) => {
		found.push({ season, number, ...(dates ? { dates } : {}) });
		if (rating !== null || comment) notes.push({ season, number, rating, comment });
		return false;
	};
	let lost = names;
	for (const language of languages) {
		const left: EpisodeName[] = [];
		for (const number of new Set(lost.map(({ season }) => season))) {
			const wanted = lost.filter(({ season }) => season === number);
			const episodes = number !== null && numbers.includes(number) ? await seasonOf(number, language) : [];
			left.push(...wanted.filter(wish => {
				const [episode] = same(episodes, wish.name);
				return episode ? keep(episode, wish) : true;
			}));
		}
		lost = left;
		if (lost.length === 0) return { found, lost, notes };
	}
	for (const language of languages) {
		const all: Episode[] = [];
		for (const number of numbers) all.push(...await seasonOf(number, language));
		lost = lost.filter(wish => {
			const episodes = same(all, wish.name);
			// Two episodes with this name in two seasons: nobody can tell
			return episodes.length === 1 && episodes[0] ? keep(episodes[0], wish) : true;
		});
		if (lost.length === 0) break;
	}
	return { found, lost, notes };
}

const SAMPLE = 8;

// Several shows can have the same name: the one with these episodes is the right one
async function findShow(plugin: ImporterNeeds, show: string, names: EpisodeName[]): Promise<number | null> {
	const expected = simplify(show);
	const candidates = new Map<number, number>();
	for (const language of new Set(['en-US', plugin.language()])) {
		for (const { id, title, originalTitle, votes } of await plugin.tmdb.candidates(show, null, 'Series', language)) {
			if ([title, originalTitle].some(name => simplify(name) === expected)) candidates.set(id, votes);
		}
	}
	const scores: { id: number; count: number }[] = [];
	for (const [id] of Array.from(candidates).sort(([, a], [, b]) => b - a).slice(0, 3)) {
		scores.push({ id, count: (await findEpisodes(plugin, id, names.slice(0, SAMPLE))).found.length });
	}
	const [best, second] = scores.sort((a, b) => b.count - a.count);
	return best && best.count > 0 && best.count > (second?.count ?? 0) ? best.id : null;
}

// What a line without a season becomes once it is known to be an episode
function toEpisode(title: ImportedTitle): ImportedTitle {
	if (!title.maybeEpisode) return title;
	const { show, name } = title.maybeEpisode;
	const comment = [title.comment, ...title.viewings.map(viewing => viewing.comment)].filter(Boolean).join('\n\n');
	return newTitle({ type: 'Series', title: show, status: 'In Progress', isNetflix: true, from: title.from, extras: title.extras, episodeNames: [{ season: null, name, dates: title.viewings.map(({ date }) => date), ...(title.isNetflix ? {} : { rating: title.rating, comment }) }], markedOn: title.viewings[title.viewings.length - 1]?.date ?? null });
}

// Also tells the review how many episodes are new
export async function placeEpisodes(plugin: ImporterNeeds, match: Match): Promise<void> {
	const { type, title } = match;
	if (type !== 'Series' || title.parts.length === 0) return;
	const seasons = (await detailsOf(plugin, match)).seasons ?? [];
	const { episodes, lost } = placeParts(title.parts, seasons.map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })));
	const placed = mergeTitles({ ...title, parts: [] }, newTitle({ episodes }));
	match.title = plugin.shows('episodeDates') ? placed : withoutEpisodeDates(placed);
	match.lost = [...(match.lost ?? []), ...lost];
}

const isMissing = (error: unknown) => error instanceof TmdbError && error.code === 'not-found';

// Nothing is written here. Two lines can be the same film.
// The free catalogues used without a key are not made for a whole library
const WITHOUT_KEY = 150;

export async function matchTitles(plugin: ImporterNeeds, lines: ImportedTitle[], progress: Progress): Promise<MatchResult> {
	if (lines.length > WITHOUT_KEY && !plugin.settings.apiKey) throw new UserError(t('keylessTooMany', { count: lines.length, max: WITHOUT_KEY }));
	const titles = plugin.shows('episodeDates') ? lines : lines.map(withoutEpisodeDates);
	const result: MatchResult = { matches: new Map(), notFound: [], failed: [] };
	const shows = new Map<string, ImportedTitle[]>();
	let done = 0;
	const { failed } = await runPool(titles, 4, async title => {
		try {
			const match = await findOnTmdb(plugin, title);
			const own = match ? null : unlinkedOf(plugin, title);
			// Found under its whole name: it is not an episode
			if (match) addMatch(result.matches, { type: match.type, id: match.id, title: { ...title, maybeEpisode: null }, ...(match.taken ? { taken: { ...match.taken, line: title } } : {}) });
			else if (own) addMatch(result.matches, { type: own.type, id: 0, title: { ...title, maybeEpisode: null, elsewhere: own } });
			else if (title.maybeEpisode || (title.type === 'Series' && title.episodeNames.length > 0)) {
				const key = simplify(title.maybeEpisode?.show ?? title.title);
				shows.set(key, [...(shows.get(key) ?? []), title]);
			} else result.notFound.push(title);
		} finally {
			progress.update(++done, titles.length + shows.size);
		}
	}, progress.isCancelled);
	const groups = await runPool(Array.from(shows.values()), 4, async lines => {
		const [first] = lines;
		if (!first) return;
		try {
			const title = lines.map(toEpisode).reduce(mergeTitles);
			const id = await findShow(plugin, title.title, title.episodeNames);
			const own = id === null ? unlinkedOf(plugin, title) : null;
			if (id !== null) addMatch(result.matches, { type: 'Series', id, title });
			else if (own) addMatch(result.matches, { type: 'Series', id: 0, title: { ...title, elsewhere: own } });
			// Once for the whole show. A single line keeps its words: it can be a film.
			else result.notFound.push(...(lines.length > 1 && first.isNetflix ? [title] : lines));
		} finally {
			progress.update(++done, titles.length + shows.size);
		}
	}, progress.isCancelled);
	const places = await runPool(Array.from(result.matches.values()), 4, match => placeEpisodes(plugin, match), progress.isCancelled);
	for (const { item, error } of places.failed) {
		result.matches.delete(keyOf(item));
		failed.push({ item: item.title, error });
	}
	for (const { item, error } of [...failed, ...groups.failed.flatMap(({ item, error }) => item.map(title => ({ item: title, error })))]) {
		// Removed from TMDB: look for it by hand, like a title without a match
		if (isMissing(error)) result.notFound.push(item);
		else result.failed.push({ title: nameOf(item), error });
	}
	return result;
}

export function withoutListed(plugin: ImporterNeeds, { matches, notFound, failed }: MatchResult): MatchResult {
	const isKept = (match: Match) => !match.title.isOnlyListed || noteOf(plugin, match) !== undefined;
	const all = Array.from(matches);
	return {
		matches: new Map(all.filter(([, match]) => isKept(match))),
		outside: new Map(all.filter(([, match]) => !isKept(match))),
		notFound: notFound.filter(({ isOnlyListed }) => !isOnlyListed), failed,
	};
}

export function addMatch(matches: Map<string, Match>, { type, id, title: line, taken }: Match): void {
	const title = type === 'Series' ? toEpisode(line) : line;
	const key = keyOf({ type, id, title });
	const known = matches.get(key);
	const merged = known ? mergeTitles(known.title, title) : title;
	// The type was not known before TMDB answered
	const isWhole = merged.isWatched && merged.episodes.length + merged.episodeNotes.length + merged.episodeNames.length + merged.parts.length === 0 && !merged.seenUpTo;
	const status = type === 'Series' ? (merged.status || (!isWhole ? '' : merged.isNetflix ? 'In Progress' : 'Complete')).replace('Watched', 'Complete') : merged.status.replace('Complete', 'Watched');
	matches.set(key, { type, id, title: { ...merged, status }, ...(known?.lost ? { lost: known.lost } : {}), ...(taken && !known ? { taken } : {}) });
}

// Chosen by the user for a line of the file. They can change their mind.
export function pickFor(matches: Map<string, Match>, line: ImportedTitle, { type, id, title, year, elsewhere }: Taken & { type: MediaType; id: number; elsewhere?: Elsewhere }): string {
	// "Dexter: New Blood" is a show, not an episode of Dexter
	const maybeEpisode = type === 'Series' && simplify(title) !== simplify(line.title) ? line.maybeEpisode : null;
	const { elsewhere: _, ...own } = line;
	const picked: ImportedTitle = { ...own, type, maybeEpisode, ...(elsewhere ? { tmdbId: null, elsewhere } : { tmdbId: id }) };
	addMatch(matches, { type, id, title: picked, taken: { title, year, line, isPicked: true } });
	return keyOf({ type, id, title: picked });
}

export const keptHeading = ({ from }: Kept) => t('importedFrom', { name: from });

// What goes in the folded block. text: the note, where a comment can already be quoted.
export function keptIn(plugin: ImporterNeeds, title: ImportedTitle, writesComments: boolean, text = ''): Kept | null {
	if (!title.from) return null;
	// Turned off, nothing is added. A comment still leaves the block when it is quoted.
	if (!plugin.settings.keepsImported) return { from: title.from, fields: [], text: '' };
	return keptOf(title, name => nameInBlock(text, title.from, inEveryLanguage(`extra.${name}`)), writesComments ? '' : missingQuote(text, title.comment.trim()));
}

export async function writeMatches(plugin: ImporterNeeds, { matches, outside = new Map<string, Match>(), notFound, failed, isSearched = false }: MatchResult, options: ImportOptions, progress: Progress, entries: UndoEntry[], created: CreatedNote[]): Promise<ImportReport> {
	const { library, tmdb, settings } = plugin;
	const report: ImportReport = { created: 0, updated: 0, same: 0, notFound: [...notFound], failed: [...failed], lostEpisodes: [], isStopped: false, isSearched, paths: new Map() };
	const { paths } = report;
	const added: string[] = [];
	let done = 0;
	const write = await runPool(Array.from(matches.values()), 4, async match => {
		try {
			// The ones chosen by hand are not placed yet
			await placeEpisodes(plugin, match);
			const { type, id } = match;
			let { title } = match;
			const { elsewhere } = title;
			const key = keyOf(match);
			const existing = noteOf(plugin, match);
			let episodes = type === 'Series' ? title.episodes : [];
			let lost: EpisodeName[] = match.lost ?? [];
			if (type === 'Series' && title.episodeNames.length > 0) {
				const names = new Map<string, EpisodeName>();
				for (const name of title.episodeNames) {
					const key = `${name.season}-${simplify(name.name)}`;
					const known = names.get(key);
					names.set(key, { ...name, dates: joinDates(known?.dates, name.dates), rating: known?.rating ?? name.rating, comment: known?.comment || name.comment });
				}
				const named = await findEpisodes(plugin, id, Array.from(names.values()), elsewhere ? await detailsOf(plugin, match) : null);
				lost = [...lost, ...named.lost];
				episodes = [...episodes, ...named.found];
				if (named.notes.length > 0) title = { ...title, episodeNotes: [...title.episodeNotes, ...named.notes] };
			}
			if (type === 'Series' && title.seenUpTo && episodes.length === 0) {
				const seasons = (await detailsOf(plugin, match)).seasons ?? [];
				episodes = episodesUpTo(seasons.map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })), title.seenUpTo);
			}
			// Seen until the end, without the detail
			if (type === 'Series' && title.status === 'Complete' && episodes.length === 0) episodes = await plugin.episodes.airedEpisodes(await detailsOf(plugin, match));
			// The episodes seen decide the status, unless the user stopped watching or made a break
			const stopped: Frontmatter = STOPPED_STATUSES.includes(title.status) ? { Status: namedStatus(title, title.status) } : {};
			const comment = options.writesComments ? title.comment.trim() : '';
			if (existing) {
				paths.set(key, existing);
				const withEpisodes = episodes.length > 0 ? await plugin.episodes.episodeChanges(await detailsOf(plugin, match), episodes, true) : () => ({});
				const entry = await library.notes.update(existing, current => {
					const changes = importChanges(current, type, title);
					const all = { ...changes, ...withEpisodes({ ...current, ...changes }) };
					return changes['Status'] ? { ...all, ...stopped } : all;
				}, true);
				const quoted = comment ? await library.appendQuote(existing.path, comment) : '';
				if (lost.length > 0) report.lostEpisodes.push({ path: existing.path, title: existing.title, names: lost });
				const file = library.notes.file(existing);
				const kept = file && (settings.keepsImported || comment) ? keptIn(plugin, title, options.writesComments === true, await plugin.app.vault.read(file)) : null;
				const block = kept && await library.writeKept(existing.path, kept, keptHeading(kept), { quoted: comment, answers: options.answers?.get(key) });
				if (!entry && !quoted && !block) {
					report.same++;
					return;
				}
				entries.push({ ...entry ?? { path: existing.path, before: {}, after: {} }, ...(quoted ? { added: quoted } : {}), ...(block ? { block } : {}) });
				report.updated++;
				return;
			}
			const details = elsewhere ? await detailsOf(plugin, match) : await tmdb.noteDetails(type, id);
			const choices: UserChoices = { status: namedStatus(title, title.status || (title.isWatched ? 'Watched' : 'Watchlist')), rating: title.rating, watched: [] };
			const properties: Frontmatter = elsewhere ? elsewhereProperties(type, { ...details, imdb_id: details.imdb_id || elsewhere.imdbId }, elsewhere.page, choices, plugin.language(), settings.country) : newNoteProperties(type, details, choices, plugin.language(), settings.country);
			if (hasViewings(type, title)) Object.assign(properties, viewingProperties(title.viewings, properties));
			if (title.planned) Object.assign(properties, plannedProperties(title.planned));
			Object.assign(properties, markProperties(properties, type, title));
			Object.assign(properties, memoryProperties(properties, type, title));
			if (type === 'Series') Object.assign(properties, episodeNoteProperties(properties, title.episodeNotes));
			if (episodes.length > 0) Object.assign(properties, (await plugin.episodes.episodeChanges(details, episodes, true))(properties), stopped);
			const kept = keptIn(plugin, title, options.writesComments === true);
			const { file } = await library.create(type, elsewhere ? null : id, properties, [comment ? quoteBlock(comment) : '', kept ? putBlock('', kept, keptHeading(kept))?.after ?? '' : ''].filter(Boolean).join('\n\n'));
			created.push({ path: file.path, mtime: file.stat.mtime });
			// Chosen by the user: not a title to check
			if (elsewhere) added.push(`title|${file.path}|${type}|null`);
			const name = String(properties['Title']);
			paths.set(key, { path: file.path, title: name });
			if (lost.length > 0) report.lostEpisodes.push({ path: file.path, title: name, names: lost });
			report.created++;
		} finally {
			progress.update(++done, matches.size);
		}
	}, progress.isCancelled);

	if (added.length > 0) {
		settings.verified = [...settings.verified, ...added];
		await plugin.keepSettings();
	}
	if (!progress.isCancelled()) await createLists(plugin, matches, outside, paths, created);

	for (const { item, error } of write.failed) {
		if (isMissing(error)) report.notFound.push(item.title);
		else report.failed.push({ title: nameOf(item.title), error });
	}
	report.isStopped = progress.isCancelled();
	return report;
}
