import type { WatchedEpisode } from './episodeDates';
import { newTitle, toDay, type ImportedTitle } from './importedTitle';
import type { MediaType } from './media';
import { withoutBulkDays } from './tvTime';

// What a streaming app knows of a title, whatever the app
export interface PlayerTitle {
	type: MediaType;
	title: string;
	year: number | null;
	tmdbId: number | null;
	imdbId: string;
	// Added by the user. A film only played is not.
	isKept: boolean;
	isSeen: boolean;
	// Time spent on it. Null: the app does not say
	minutes: number | null;
	// Last time it was played, in milliseconds. Null: unknown, or it says nothing of the day it was seen
	seenAt: number | null;
	markedAt: number | null;
	episodes: WatchedEpisode[];
	// It has episodes seen that could not be read
	isUnreadable: boolean;
}

export interface PlayerChoices {
	// What was added and never watched goes to the watchlist
	withUnseen: boolean;
	// Played for less than this: only opened, to see what it was
	minutes: number;
	language: string;
}

export const OPENED_MINUTES = [0, 2, 5, 10, 15, 30];

const MINUTE = 60_000;
// Two things seen to the end within a minute were ticked, not watched: their date means nothing
export function tickedTogether(times: (number | null)[]): boolean[] {
	const sorted = times.map((time, index) => ({ time, index })).filter((item): item is { time: number; index: number } => item.time !== null).sort((a, b) => a.time - b.time);
	const result = times.map(() => false);
	sorted.forEach(({ time, index }, i) => {
		const before = sorted[i - 1], after = sorted[i + 1];
		result[index] = (before !== undefined && time - before.time < MINUTE) || (after !== undefined && after.time - time < MINUTE);
	});
	return result;
}

export const dayAt = (time: number | null): string | null => time === null || !Number.isFinite(time) || time <= 0 || time > 8e15 ? null : toDay(new Date(time).toISOString());

export const wasSeen = ({ isSeen, episodes }: PlayerTitle) => isSeen || episodes.length > 0;
export const wasOpened = (title: PlayerTitle, limit: number) => !wasSeen(title) && !title.isUnreadable && title.minutes !== null && title.minutes > 0 && title.minutes < limit;

export function readPlayer(titles: PlayerTitle[], { withUnseen, minutes, language }: PlayerChoices): ImportedTitle[] {
	const films = titles.filter(({ type, isSeen }) => type === 'Movie' && isSeen);
	const ticked = new Set(tickedTogether(films.map(({ seenAt }) => seenAt)).flatMap((isTicked, i) => isTicked ? [films[i]] : []));
	return withoutBulkDays(titles.flatMap((item): ImportedTitle[] => {
		const { type, title, year, tmdbId, imdbId } = item;
		const base = { type, title, year, tmdbId, imdbId, language, isFromPlayer: true };
		if (type === 'Movie' && item.isSeen) {
			const date = ticked.has(item) ? null : dayAt(item.seenAt);
			return [newTitle({ ...base, isWatched: true, status: 'Watched', viewings: date ? [{ date, rating: null, comment: '' }] : [], markedOn: date ? null : dayAt(item.seenAt ?? item.markedAt) })];
		}
		if (type === 'Series' && item.episodes.length > 0) return [newTitle({ ...base, status: 'In Progress', episodes: item.episodes })];
		// Played, but which episodes is not known: nothing is guessed
		const isStarted = item.isUnreadable || item.isSeen || (item.minutes !== null && item.minutes > 0 && !wasOpened(item, minutes));
		if (isStarted) return [newTitle({ ...base, status: 'In Progress' })];
		return withUnseen && item.isKept ? [newTitle({ ...base, status: 'Watchlist' })] : [];
	}));
}
