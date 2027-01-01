import { UNDATED } from './timesSeen';
import { withoutBlocks } from './kept';
import { withoutEpisodes } from './noteShow';
import { newEpisodeDates } from './episodeDates';
import { parseSeen } from './episodes';
import { onlyNew } from './runs';
import { importChanges, namedStatus } from './imports';
import { type ImportedTitle } from './importedTitle';
import { meaningOf, type MediaType } from './media';
import { toText, type Frontmatter } from './frontmatter';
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
	isFavorite: boolean;
	isRewatch: boolean;
	// Something goes in the folded block
	hasKept: boolean;
	// Names of the lists that will be made with it
	lists: string[];
	// The day it will be watched
	planned: string;
}

// text: what the note says, to see if the comment is already there
// current: null when the title is not in the library
// newLists: names of the lists that do not exist yet
export function previewImport(current: Frontmatter | null, type: MediaType, title: ImportedTitle, writesComments: boolean, text = '', newLists: ReadonlySet<string> = new Set(), hasKept = false): Preview {
	const changes = importChanges(current ?? {}, type, title);
	const seen = parseSeen(current?.['seen_episodes']);
	const isShow = type === 'Series';
	const watched = isShow ? onlyNew(current ?? {}, title.episodes) : [];
	const episodes = watched.filter(({ season, number }) => !seen.get(season)?.has(number)).length;
	const episodeDates = newEpisodeDates(current ?? {}, watched).length;
	const isAllSeen = title.status === 'Complete' && title.episodes.length === 0 && meaningOf(toText(current?.['Status']), 'Series') !== 'Complete';
	const hasMoreEpisodes = isShow && (title.episodeNames.length > 0 || (title.episodes.length === 0 && (title.seenUpTo !== null || isAllSeen)));
	const before = new Map(parseViewings(current ?? {}).map(viewing => [viewing.date, viewing]));
	const after = parseViewings({ ...current, ...changes });
	const preview: Omit<Preview, 'kind'> = {
		status: current ? toText(changes['Status']) : namedStatus(title, title.status || (title.isWatched ? 'Watched' : 'Watchlist')),
		rating: typeof changes['Rating'] === 'number' ? changes['Rating'] : null,
		dates: after.length - before.size,
		starts: after.filter(({ date, started }) => started && !before.get(date)?.started).length + ('started' in changes ? 1 : 0),
		episodes, episodeDates, hasMoreEpisodes,
		hasDetails: 'episode_notes' in changes || 'content_warnings' in changes || UNDATED in changes || Object.keys(title.raw ?? {}).some(name => name in changes) || after.some(({ date, rating, comment, people, place }) => {
			const known = before.get(date);
			return rating !== (known?.rating ?? null) || comment !== (known?.comment ?? '') || people?.join() !== known?.people?.join() || place !== known?.place;
		}),
		hasText: writesComments && title.comment !== '' && !hasQuote(text, title.comment),
		planned: toText(changes['planned']),
		hasKept, isFavorite: 'favorite' in changes, isRewatch: 'rewatch' in changes,
		lists: title.lists.map(({ name }) => name).filter(name => newLists.has(name)),
	};
	const isSame = !preview.status && preview.rating === null && preview.dates === 0 && preview.starts === 0 && episodes === 0 && episodeDates === 0 && !hasMoreEpisodes && !preview.hasDetails && !preview.hasText && !hasKept && !preview.planned && !preview.isFavorite && !preview.isRewatch && preview.lists.length === 0;
	return { ...preview, kind: current === null ? 'new' : isSame ? 'same' : 'changed' };
}

// A comment without a viewing, as a quote in the text of the note
export const quoteBlock = (comment: string) => comment.trim().split(/\r?\n/).map(line => `> ${line}`).join('\n');

// What is not quoted yet, even with other line breaks. A second import can bring a paragraph more.
export function missingQuote(text: string, comment: string): string {
	const flat = (value: string) => value.replace(/\s+/g, ' ').trim();
	const paragraphs = (value: string) => value.split(/\n[ \t]*\r?\n/).filter(part => part.trim());
	// The folded block of an import is not the place where they are read
	const quotes = (withoutEpisodes(withoutBlocks(text)).match(/(?:^>.*(?:\r?\n|$))+/gm) ?? []).map(quote => quote.replace(/^> ?/gm, ''));
	const known = new Set(quotes.flatMap(quote => [quote, ...paragraphs(quote)]).map(flat));
	return known.has(flat(comment)) ? '' : paragraphs(comment).filter(part => !known.has(flat(part))).join('\n\n');
}

export const hasQuote = (text: string, comment: string) => missingQuote(text, comment) === '';
