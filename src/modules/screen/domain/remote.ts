import { currentDates, datesOf, parseEpisodeDates } from './episodeDates';
import { episodeKey, parseEpisodeNotes, type EpisodeNote } from './episodeNotes';
import { parseSeen } from './episodes';
import type { ImportedTitle } from './importedTitle';
import type { Media, MediaType } from './media';
import type { Frontmatter } from './frontmatter';
import { compareViewings, MOVIE, type Doubt, type Plays } from './plays';
import { everSeen, readRuns } from './runs';
import { timesSeen } from './timesSeen';

// What an account knows of a title. It is also what was already sent there: kept in a file, it is never asked twice.
export interface Known {
	isSeen: boolean;
	days: string[];
	// "1x5"
	episodes: string[];
	// Each viewing of the movie or of its episodes. Missing: nobody asked.
	plays?: Plays;
	// Out of 10, of a season "S1" or an episode "S1E3"
	parts?: PartRatings;
	// All of them, without saying which ones
	isWhole?: boolean;
	// Out of 10
	rating: number | null;
	status: string;
	// What the note said the last time: only what the user changed since replaces what is there
	said?: Said;
}
export interface Said { rating: number | null; status: string; parts?: PartRatings }
export type PartRatings = Record<string, number>;
export interface PartRating { season: number; number: number | null; rating: number }
// Every viewing of an episode, also before the show was started again. times: with the ones without a day.
export interface EpisodeHistory { season: number; number: number; dates: string[]; times: number }

export interface LocalTitle extends Said {
	type: MediaType;
	tmdbId: number;
	imdbId: string;
	title: string;
	isSeen: boolean;
	days: string[];
	// Of a movie, with the ones without a day
	times?: number;
	// Since the show was started again
	episodes: { season: number; number: number; date: string | null }[];
	history?: EpisodeHistory[];
}

// Nothing is ever taken away from an account: only what it does not have
export interface Outgoing {
	title: LocalTitle;
	days: string[];
	// Seen, on a day nobody knows
	isUndated: boolean;
	// Seen several times, an episode is there several times
	episodes: LocalTitle['episodes'];
	rating: number | null;
	parts?: PartRating[];
	// Empty: nothing to say
	status: string;
	// The user keeps them here
	isWithoutViewings?: boolean;
	// The account stopped answering: the rest is still to be said
	isCut?: boolean;
}

export interface SiteRules {
	// A movie seen again is a new line there
	countsAgain: boolean;
	// So is an episode, and its seasons and episodes have a rating
	keepsEpisodes?: boolean;
	// The ones it has, by type
	statuses: Record<MediaType, readonly string[]>;
}

export const remoteKey = ({ type, tmdbId }: { type: MediaType; tmdbId: number }) => `${type}-${tmdbId}`;
const episodeName = ({ season, number }: { season: number; number: number }) => `${season}x${number}`;
const outOfTen = (rating: number | null) => rating === null || rating <= 0 ? null : Math.min(10, Math.max(1, Math.round(rating * 2)));
// "Watched" and "Complete" say the same thing
const plain = (status: string) => status === 'Complete' ? 'Watched' : status;

// Every day of the note is a viewing. No day is made up for the others.
function historyOf(note: Frontmatter): EpisodeHistory[] {
	const dates = parseEpisodeDates(note['episode_dates']);
	const runs = [...readRuns(note).map(({ episodes }) => episodes), parseSeen(note['seen_episodes'])];
	return Array.from(everSeen(note)).flatMap(([season, numbers]) => Array.from(numbers, number => {
		const days = datesOf(dates, { season, number });
		return { season, number, dates: days, times: Math.max(days.length, runs.filter(seen => seen.get(season)?.has(number)).length) };
	}));
}
const partRatings = (notes: Iterable<EpisodeNote>): PartRatings => Object.fromEntries(Array.from(notes).flatMap(note => {
	const rating = outOfTen(note.rating);
	return rating === null ? [] : [[episodeKey(note), rating]];
}));

export function localTitle(media: Media, note: Frontmatter): LocalTitle | null {
	if (media.tmdbId === null) return null;
	const isMovie = media.type === 'Movie';
	const dates = currentDates(note);
	const episodes = isMovie ? [] : Array.from(parseSeen(note['seen_episodes'])).flatMap(([season, numbers]) => Array.from(numbers, number => ({ season, number, date: datesOf(dates, { season, number })[0] ?? null })));
	return {
		type: media.type, tmdbId: media.tmdbId, imdbId: media.imdbId, title: media.title, rating: outOfTen(media.rating), status: plain(media.status),
		// The day a note was made is not the day of a viewing
		days: isMovie && !media.isDateEstimated ? media.watched : [],
		...(isMovie ? { times: timesSeen(note, media.type) } : {}),
		isSeen: isMovie ? media.watched.length > 0 || media.status === 'Watched' : plain(media.status) === 'Watched' || episodes.length > 0,
		episodes,
		...(isMovie ? {} : { history: historyOf(note), parts: partRatings(parseEpisodeNotes(note['episode_notes']).values()) }),
	};
}

export function knownOf(title: ImportedTitle): Known {
	const episodes = title.episodes.map(episodeName);
	const isSeen = title.isWatched || title.viewings.length > 0 || episodes.length > 0 || plain(title.status) === 'Watched';
	const parts = partRatings(title.episodeNotes);
	return {
		isSeen, days: title.viewings.map(({ date }) => date), episodes, rating: outOfTen(title.rating),
		...(Object.keys(parts).length > 0 ? { parts } : {}),
		...(title.type !== 'Movie' && title.seenUpTo && plain(title.status) === 'Watched' ? { isWhole: true } : {}),
		// A site that only has a list of titles to watch says nothing of the others
		status: plain(title.status) || (isSeen || title.isOnlyListed || title.rating !== null ? '' : 'Watchlist'),
	};
}

// What is said by two answers of the same account. The last one knows best.
export const joinKnown = (before: Known | undefined, now: Known): Known => before?.said ? { ...now, said: before.said } : now;

// Undefined: seen there, without saying how often
function playsOf(known: Known | undefined, name: string): string[] | undefined {
	if (!known) return [];
	if (name !== MOVIE) return known.episodes.includes(name) ? known.plays?.[name] : [];
	return known.plays ? known.plays[MOVIE] ?? [] : known.days.length > 0 ? known.days : known.isSeen ? [''] : [];
}

interface Compared { missing: string[]; doubtful: Doubt[]; isUnknown: boolean }
function compare(known: Known | undefined, name: string, dates: readonly string[], times: number): Compared {
	const plays = playsOf(known, name);
	return { ...(plays ? compareViewings(dates, times, plays) : { missing: [], doubtful: [] }), isUnknown: plays?.length === 0 };
}
const compareMovie = (title: LocalTitle, known: Known | undefined) => compare(known, MOVIE, title.days, Math.max(title.days.length, title.times ?? 0));

// The viewings whose day is not the one of the account: corrected here, or one more. Only the user knows.
export interface ViewingDoubt extends Doubt { season?: number; number?: number }
export function doubtsOf(title: LocalTitle, known: Known | undefined, rules: SiteRules): ViewingDoubt[] {
	if (title.type === 'Movie') return rules.countsAgain ? compareMovie(title, known).doubtful : [];
	if (!rules.keepsEpisodes || known?.isWhole) return [];
	return (title.history ?? []).flatMap(episode => compare(known, episodeName(episode), episode.dates, episode.times).doubtful.map(doubt => ({ ...doubt, season: episode.season, number: episode.number })));
}

const withDoubts = (missing: string[], doubtful: Doubt[]) => [...missing, ...doubtful.map(({ day }) => day)].sort();

function episodesToSend(title: LocalTitle, known: Known | undefined, { countsAgain, keepsEpisodes }: SiteRules, isSeenAgain: boolean): LocalTitle['episodes'] {
	if (known?.isWhole) return [];
	const has = new Set(known?.episodes);
	const history = new Map(title.history?.map(episode => [episodeName(episode), episode]));
	// The site keeps one viewing: the first one
	if (!keepsEpisodes) return title.episodes.filter(episode => !has.has(episodeName(episode))).map(episode => ({ ...episode, date: (countsAgain ? null : history.get(episodeName(episode))?.dates[0]) ?? episode.date }));
	return Array.from(history).flatMap(([name, { season, number, dates, times }]) => {
		const { missing, doubtful, isUnknown } = compare(known, name, dates, times);
		const days = isUnknown && dates.length === 0 ? [null] : isSeenAgain ? withDoubts(missing, doubtful) : missing;
		return days.map(date => ({ season, number, date }));
	});
}

function partsToSend({ parts = {} }: LocalTitle, known: Known | undefined): PartRating[] {
	const said = known?.said?.parts;
	return Object.entries(parts).flatMap(([name, rating]) => {
		const there = known?.parts?.[name];
		const [, season, number] = /^S(\d+)(?:E(\d+))?$/.exec(name) ?? [];
		if (rating === there || (there !== undefined && (!said || said[name] === rating))) return [];
		return [{ season: Number(season), number: number === undefined ? null : Number(number), rating }];
	});
}

// isSeenAgain: the user says that the doubtful ones are viewings of their own
export function whatToSend(title: LocalTitle, known: Known | undefined, rules: SiteRules, isSeenAgain = false): Outgoing | null {
	const isMovie = title.type === 'Movie';
	let days: string[] = [];
	let isMissing = !known?.isSeen;
	if (isMovie && rules.countsAgain) {
		const { missing, doubtful, isUnknown } = compareMovie(title, known);
		days = isSeenAgain ? withDoubts(missing, doubtful) : missing;
		isMissing = isUnknown;
	} else if (isMovie && isMissing) days = title.days.slice(0, 1);
	const episodes = isMovie ? [] : episodesToSend(title, known, rules, isSeenAgain);
	const parts = rules.keepsEpisodes ? partsToSend(title, known) : [];
	const isUndated = isMovie && title.isSeen && title.days.length === 0 && isMissing;

	// The first time, what is there stays. Later, what the user has just changed in the note is the newest.
	const said = known?.said;
	const rating = title.rating !== null && title.rating !== known?.rating && (known?.rating == null || (said !== undefined && said.rating !== title.rating)) ? title.rating : null;

	const willBeSeen = isMovie ? days.length > 0 || isUndated : false;
	const isNewer = !known?.status && !known?.isSeen || (known?.status === 'Watchlist' && title.status !== 'Watchlist') || (said !== undefined && said.status !== title.status);
	const canSay = rules.statuses[title.type].includes(title.status) && title.status !== known?.status
		// Back in the list of a title already seen there: it would lose it
		&& !(title.status === 'Watchlist' && (known?.isSeen || title.isSeen || episodes.length > 0))
		// The site finds it by itself from the episodes
		&& !(title.status === 'Watched' && (isMovie || title.episodes.length > 0 || known?.isSeen));
	const status = !willBeSeen && isNewer && canSay ? title.status : '';
	return days.length + episodes.length > 0 || isUndated || rating !== null || parts.length > 0 || status ? { title, days, isUndated, episodes, rating, status, ...(parts.length > 0 ? { parts } : {}) } : null;
}

// Once sent, the account knows it
const saidOf = ({ rating, status, parts }: LocalTitle): Said => ({ rating, status, ...(parts ? { parts } : {}) });

export function afterSending({ title, days, isUndated, episodes, rating, status, parts = [], isCut }: Outgoing, known: Known | undefined): Known {
	const isSeen = Boolean(known?.isSeen) || days.length > 0 || isUndated || episodes.length > 0 || status === 'Watched';
	// An episode that is there without its viewings keeps saying so
	const plays = { ...known?.plays };
	for (const episode of episodes) {
		const name = episodeName(episode);
		if (plays[name] || !known?.episodes.includes(name)) plays[name] = [...plays[name] ?? [], episode.date ?? ''];
	}
	const added = isUndated ? [''] : days;
	if (added.length > 0) plays[MOVIE] = [...playsOf(known, MOVIE) ?? [], ...added];
	const said = isCut ? known?.said : saidOf(title);
	return {
		...known, isSeen, days: [...known?.days ?? [], ...days], episodes: Array.from(new Set([...known?.episodes ?? [], ...episodes.map(episodeName)])),
		rating: rating ?? known?.rating ?? null, status: status || (isSeen && known?.status === 'Watchlist' ? '' : known?.status ?? ''),
		...(episodes.length + added.length > 0 ? { plays } : {}), ...(parts.length > 0 ? { parts: { ...known?.parts, ...Object.fromEntries(parts.map(part => [episodeKey(part), part.rating])) } } : {}), ...(said ? { said } : {}),
	};
}

// Nothing to send: only remembers what the note says today
export const settled = (title: LocalTitle, known: Known): Known => ({ ...known, said: saidOf(title) });

// Noon, on the clock of the user: no time zone moves it to another day
export const instantOf = (day: string): string => new Date(`${day}T12:00:00`).toISOString();

export interface SendCount { movies: number; episodes: number; ratings: number; statuses: number }
export function countOf(items: readonly Outgoing[]): SendCount {
	const sum = (value: (item: Outgoing) => number) => items.reduce((total, item) => total + value(item), 0);
	return { movies: sum(({ days, isUndated }) => days.length + Number(isUndated)), episodes: sum(({ episodes }) => episodes.length), ratings: sum(({ rating, parts = [] }) => Number(rating !== null) + parts.length), statuses: sum(({ status }) => Number(status !== '')) };
}
