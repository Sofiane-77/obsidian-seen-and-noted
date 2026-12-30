import { newEpisodeDates } from './episodeDates';
import { parseSeen } from './episodes';
import { onlyNew } from './runs';
import { importChanges, type ImportedTitle } from './imports';
import { toText, type Frontmatter, type MediaType } from './media';
import { parseViewings } from './viewings';

// What an import would write for one title, before writing it
export interface Preview {
	kind: 'new' | 'changed' | 'same';
	status: string;
	rating: number | null;
	dates: number;
	// Days a viewing was started
	starts: number;
	episodes: number;
	// Of episodes, already seen or not
	episodeDates: number;
	// Episodes are coming, but only TMDB knows how many
	hasMoreEpisodes: boolean;
	// Ratings and comments of viewings or episodes
	hasDetails: boolean;
	hasText: boolean;
	// The day it will be watched
	planned: string;
}

// text: what the note says, to see if the comment is already there
// current: null when the title is not in the library
export function previewImport(current: Frontmatter | null, type: MediaType, title: ImportedTitle, writesComments: boolean, text = ''): Preview {
	const changes = importChanges(current ?? {}, type, title);
	const seen = parseSeen(current?.['seen_episodes']);
	const isShow = type === 'Series';
	const watched = isShow ? onlyNew(current ?? {}, title.episodes) : [];
	const episodes = watched.filter(({ season, number }) => !seen.get(season)?.has(number)).length;
	const episodeDates = newEpisodeDates(current ?? {}, watched).length;
	const isAllSeen = title.status === 'Complete' && title.episodes.length === 0 && toText(current?.['Status']) !== 'Complete';
	const hasMoreEpisodes = isShow && (title.episodeNames.length > 0 || (title.episodes.length === 0 && (title.seenUpTo !== null || isAllSeen)));
	const before = new Map(parseViewings(current ?? {}).map(viewing => [viewing.date, viewing]));
	const after = parseViewings({ ...current, ...changes });
	const preview: Omit<Preview, 'kind'> = {
		status: current ? toText(changes['Status']) : title.status || (title.isWatched ? 'Watched' : 'Watchlist'),
		rating: typeof changes['Rating'] === 'number' ? changes['Rating'] : null,
		dates: after.length - before.size,
		starts: after.filter(({ date, started }) => started && !before.get(date)?.started).length,
		episodes, episodeDates, hasMoreEpisodes,
		hasDetails: 'episode_notes' in changes || after.some(({ date, rating, comment, people, place }) => {
			const known = before.get(date);
			return rating !== (known?.rating ?? null) || comment !== (known?.comment ?? '') || people?.join() !== known?.people?.join() || place !== known?.place;
		}),
		hasText: writesComments && title.comment !== '' && !hasQuote(text, title.comment),
		planned: toText(changes['planned']),
	};
	const isSame = !preview.status && preview.rating === null && preview.dates === 0 && preview.starts === 0 && episodes === 0 && episodeDates === 0 && !hasMoreEpisodes && !preview.hasDetails && !preview.hasText && !preview.planned;
	return { ...preview, kind: current === null ? 'new' : isSame ? 'same' : 'changed' };
}

// A comment without a viewing, as a quote in the text of the note
export const quoteBlock = (comment: string) => comment.trim().split(/\r?\n/).map(line => `> ${line}`).join('\n');

// Already quoted, even with other line breaks
export function hasQuote(text: string, comment: string): boolean {
	const flat = (value: string) => value.replace(/\s+/g, ' ').trim();
	const quotes = text.match(/(?:^>.*(?:\r?\n|$))+/gm) ?? [];
	return quotes.some(quote => flat(quote.replace(/^>/gm, '')) === flat(comment));
}
