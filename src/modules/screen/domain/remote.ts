import { currentDates, datesOf } from './episodeDates';
import { parseSeen } from './episodes';
import type { ImportedTitle } from './importedTitle';
import type { Media, MediaType } from './media';
import type { Frontmatter } from './frontmatter';

// What an account knows of a title. It is also what was already sent there: kept in a file, it is never asked twice.
export interface Known {
	isSeen: boolean;
	days: string[];
	// "1x5"
	episodes: string[];
	// All of them, without saying which ones
	isWhole?: boolean;
	// Out of 10
	rating: number | null;
	status: string;
	// What the note said the last time: only what the user changed since replaces what is there
	said?: Said;
}
export interface Said { rating: number | null; status: string }

export interface LocalTitle extends Said {
	type: MediaType;
	tmdbId: number;
	imdbId: string;
	title: string;
	isSeen: boolean;
	days: string[];
	episodes: { season: number; number: number; date: string | null }[];
}

// Nothing is ever taken away from an account: only what it does not have
export interface Outgoing {
	title: LocalTitle;
	days: string[];
	// Seen, on a day nobody knows
	isUndated: boolean;
	episodes: LocalTitle['episodes'];
	rating: number | null;
	// Empty: nothing to say
	status: string;
	// The user keeps them here
	isWithoutViewings?: boolean;
}

export interface SiteRules {
	// A movie seen again is a new line there
	countsAgain: boolean;
	// The ones it has, by type
	statuses: Record<MediaType, readonly string[]>;
}

export const remoteKey = ({ type, tmdbId }: { type: MediaType; tmdbId: number }) => `${type}-${tmdbId}`;
const episodeName = ({ season, number }: { season: number; number: number }) => `${season}x${number}`;
const outOfTen = (rating: number | null) => rating === null || rating <= 0 ? null : Math.min(10, Math.max(1, Math.round(rating * 2)));
// "Watched" and "Complete" say the same thing
const plain = (status: string) => status === 'Complete' ? 'Watched' : status;

export function localTitle(media: Media, note: Frontmatter): LocalTitle | null {
	if (media.tmdbId === null) return null;
	const isMovie = media.type === 'Movie';
	const dates = currentDates(note);
	const episodes = isMovie ? [] : Array.from(parseSeen(note['seen_episodes'])).flatMap(([season, numbers]) => Array.from(numbers, number => ({ season, number, date: datesOf(dates, { season, number })[0] ?? null })));
	return {
		type: media.type, tmdbId: media.tmdbId, imdbId: media.imdbId, title: media.title, rating: outOfTen(media.rating), status: plain(media.status),
		// The day a note was made is not the day of a viewing
		days: isMovie && !media.isDateEstimated ? media.watched : [],
		isSeen: isMovie ? media.watched.length > 0 || media.status === 'Watched' : plain(media.status) === 'Watched' || episodes.length > 0,
		episodes,
	};
}

export function knownOf(title: ImportedTitle): Known {
	const episodes = title.episodes.map(episodeName);
	const isSeen = title.isWatched || title.viewings.length > 0 || episodes.length > 0 || plain(title.status) === 'Watched';
	return {
		isSeen, days: title.viewings.map(({ date }) => date), episodes, rating: outOfTen(title.rating),
		...(title.type !== 'Movie' && title.seenUpTo && plain(title.status) === 'Watched' ? { isWhole: true } : {}),
		// A site that only has a list of titles to watch says nothing of the others
		status: plain(title.status) || (isSeen || title.isOnlyListed || title.rating !== null ? '' : 'Watchlist'),
	};
}

// What is said by two answers of the same account. The last one knows best.
export const joinKnown = (before: Known | undefined, now: Known): Known => before?.said ? { ...now, said: before.said } : now;

const DAY = 86_400_000;
const isNear = (day: string, others: readonly string[]) => others.some(other => Math.abs(Date.parse(day) - Date.parse(other)) <= DAY);

export function whatToSend(title: LocalTitle, known: Known | undefined, rules: SiteRules): Outgoing | null {
	const isMovie = title.type === 'Movie';
	let days: string[] = [];
	if (isMovie && title.days.length > 0) {
		// A day apart: another time zone or a movie that ended after midnight. Seen there without a day: it can be this one.
		if (!known?.isSeen) days = rules.countsAgain ? title.days : title.days.slice(0, 1);
		else if (rules.countsAgain && known.days.length > 0) days = title.days.filter(day => !isNear(day, known.days));
	}
	const has = new Set(known?.episodes);
	const episodes = known?.isWhole ? [] : title.episodes.filter(episode => !has.has(episodeName(episode)));
	const isUndated = isMovie && title.isSeen && title.days.length === 0 && !known?.isSeen;

	// The first time, what is there stays. Later, what the user has just changed in the note is the newest.
	const said = known?.said;
	const rating = title.rating !== null && title.rating !== known?.rating && (known?.rating == null || (said !== undefined && said.rating !== title.rating)) ? title.rating : null;

	const willBeSeen = isMovie ? days.length > 0 || isUndated : false;
	const isNewer = !known?.status && !known?.isSeen || (known?.status === 'Watchlist' && title.status !== 'Watchlist') || (said !== undefined && said.status !== title.status);
	const canSay = rules.statuses[title.type].includes(title.status) && title.status !== known?.status
		// Back in the list of a title already seen there: it would lose it
		&& !(title.status === 'Watchlist' && (known?.isSeen || title.isSeen))
		// The site finds it by itself from the episodes
		&& !(title.status === 'Watched' && (isMovie || title.episodes.length > 0 || known?.isSeen));
	const status = !willBeSeen && isNewer && canSay ? title.status : '';
	return days.length + episodes.length > 0 || isUndated || rating !== null || status ? { title, days, isUndated, episodes, rating, status } : null;
}

// Once sent, the account knows it
export function afterSending({ title, days, isUndated, episodes, rating, status }: Outgoing, known: Known | undefined): Known {
	const isSeen = Boolean(known?.isSeen) || days.length > 0 || isUndated || episodes.length > 0 || status === 'Watched';
	return {
		...known, isSeen, days: [...known?.days ?? [], ...days], episodes: [...known?.episodes ?? [], ...episodes.map(episodeName)],
		rating: rating ?? known?.rating ?? null, status: status || (isSeen && known?.status === 'Watchlist' ? '' : known?.status ?? ''), said: { rating: title.rating, status: title.status },
	};
}

// Nothing to send: only remembers what the note says today
export const settled = (title: LocalTitle, known: Known): Known => ({ ...known, said: { rating: title.rating, status: title.status } });

// Noon, on the clock of the user: no time zone moves it to another day
export const instantOf = (day: string): string => new Date(`${day}T12:00:00`).toISOString();

export interface SendCount { movies: number; episodes: number; ratings: number; statuses: number }
export function countOf(items: readonly Outgoing[]): SendCount {
	const sum = (value: (item: Outgoing) => number) => items.reduce((total, item) => total + value(item), 0);
	return { movies: sum(({ days, isUndated }) => days.length + Number(isUndated)), episodes: sum(({ episodes }) => episodes.length), ratings: sum(({ rating }) => Number(rating !== null)), statuses: sum(({ status }) => Number(status !== '')) };
}
