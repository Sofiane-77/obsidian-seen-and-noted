import type { Episode } from './episodes';
import { countSeen, formatSeen, parseSeen, withEpisodes, type SeenEpisodes } from './episodes';
import { DAY_LIMIT, currentDates, datesOf, parseEpisodeDates } from './episodeDates';
import { mediaKey, ratingOf, type MediaType } from './media';
import { type Frontmatter } from './frontmatter';
import { runsEnd } from './runs';
import { dayBefore } from './dates';
import { parseViewings } from './viewings';

// What the user types in a daily note, around the link of a title:
// - 21:38 📺 [[Frasier]] S03E08
// - [[Heat]] 4/5, even better the second time
type EpisodeNumber = Pick<Episode, 'season' | 'number'>;

export interface DailyTitle {
	// The link it is about
	index: number;
	// Written like something that was watched, for a movie
	isSeen: boolean;
	// False: it could mean something else, the user has to tick it
	isSure: boolean;
	// "Seen yesterday"
	isDayBefore: boolean;
	episodes: EpisodeNumber[];
	// Out of 5
	rating: number | null;
	comment: string;
}

const START = /^[\s>]*(?:(#{1,6})\s+)?(?:([-*+•]|\d+[.)])\s+)?(?:\[(.)\]\s+)?/;
const TIME = /^\s*\d{1,2}\s?(?:[:h]\s?\d{2})(?:\s?[ap]m)?(?:\s|$)/i;
const SAID = /^(?:(?:j[’']ai\s+)?(?:re)?(?:vu|regardé)|(?:i\s+)?(?:re)?watched|(?:i\s+)?(?:saw|seen)|fini|finished)$/i;
// "Vu avec Paul : [[Heat]]"
const SAID_FIRST = /^(?:(?:j[’']ai\s+)?(?:re)?(?:vu|regardé)|(?:i\s+)?(?:re)?watched|(?:i\s+)?(?:saw|seen))(?=\s|$)/i;
const DAY_BEFORE = /(^|\s)(?:hier(?:\s+soir)?|yesterday|last night)$/i;
const DAY_BEFORE_AFTER = /^[\s(,:–—-]*(?:hier(?:\s+soir)?|yesterday|last night)(?![\p{L}])/iu;
const CINEMA = /🎬|🎥|📺|🍿|🎞/u;
// Started or talked about, maybe not seen
const DOUBT = /(?:^|[\s(,])(?:pas (?:encore |tout )?(?:vu|fini|regardé)|pas terminé|abandonné|arrêté|commencé|bande[- ]annonce|trailer|teaser|not (?:seen|finished|watched)|didn[’']t (?:finish|watch)|gave up|stopped|started)(?=$|[\s.,;:!?)])/i;
const PLANNED = /(?:^|[\s(])(?:ce soir|demain|à voir|à regarder|tonight|tomorrow|to watch|want to see)(?=$|[\s.,;:!?)])/i;
const SIGNS = /\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}]|\uFE0F|\u200D/gu;

// More than this in a row is a mistake, not an evening
const LONGEST = 60;
const NEXT = '(?:\\s*(?:[-–—]|to|à|au)\\s*(?:S\\d{1,2}\\s?)?E\\d{1,3}|[-–]\\d{1,3}(?![\\d/★⭐])|\\s*(?:,|&|\\+|et|and)\\s*(?:S\\d{1,2}\\s?)?E\\d{1,3})';
const CODE = new RegExp(`(^|[^\\p{L}\\d])(?:S(\\d{1,2})\\s?E(\\d{1,3})|(\\d{1,2})x(\\d{2,3})|(?:saison|season)\\s+(\\d{1,2}),?\\s+[ée]pisodes?\\s+(\\d{1,3}))(${NEXT}*)(?![\\p{L}\\d])`, 'giu');
const NEXT_PART = /(-|–|—|to|à|au|,|&|\+|et|and)\s*(?:S(\d{1,2})\s?)?E?(\d{1,3})/gi;

// Null: a range from one season to the next, nobody knows here how many episodes that is
function readEpisodes(text: string): { episodes: EpisodeNumber[]; rest: string } | null {
	const episodes: EpisodeNumber[] = [];
	let isClear = true;
	const rest = text.replace(CODE, (...groups: string[]) => {
		const [, before = '', s1, e1, s2, e2, s3, e3, more = ''] = groups;
		let season = Number(s1 ?? s2 ?? s3);
		let last = Number(e1 ?? e2 ?? e3);
		episodes.push({ season, number: last });
		for (const [, sign = '', other, text] of more.matchAll(NEXT_PART)) {
			const number = Number(text);
			const next = other === undefined ? season : Number(other);
			const isList = /^(?:,|&|\+|et|and)$/i.test(sign);
			if (isList) episodes.push({ season: next, number });
			else if (next !== season || number < last || number - last > LONGEST) isClear = false;
			else for (let i = last + 1; i <= number; i++) episodes.push({ season, number: i });
			season = next;
			last = number;
		}
		return `${before} `;
	});
	return isClear ? { episodes: episodes.filter(({ number }) => number > 0), rest } : null;
}

const OUT_OF = /(^|[^\d/.,])(\d{1,2}(?:[.,]\d{1,2})?)\s?\/\s?(5|10)(?![\d/])/;
const STARS = /([★⭐]{1,5})\uFE0F?(½)?☆*/u;
const COUNTED = /(^|[^\d/.,])(\d(?:[.,]\d{1,2})?)\s?(?:★|⭐\uFE0F?|étoiles?|stars?)/iu;

function readRating(text: string): { rating: number | null; rest: string } {
	const give = (match: RegExpExecArray, before: string, value: number) => value >= 0.5 && value <= 5
		? { rating: Math.round(value * 1000) / 1000, rest: `${text.slice(0, match.index)}${before} ${text.slice(match.index + match[0].length)}` } : { rating: null, rest: text };
	const number = (value = '') => Number(value.replace(',', '.'));
	const outOf = OUT_OF.exec(text);
	if (outOf) return give(outOf, outOf[1] ?? '', number(outOf[2]) * 5 / Number(outOf[3]));
	const counted = COUNTED.exec(text);
	if (counted) return give(counted, counted[1] ?? '', number(counted[2]));
	const stars = STARS.exec(text);
	return stars ? give(stars, '', Array.from(stars[1] ?? '').length + (stars[2] ? 0.5 : 0)) : { rating: null, rest: text };
}

const withoutLinks = (text: string) => text.replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
// The line as it looks in the note
export const plainLine = (line: string) => withoutLinks(line.slice(START.exec(line)?.[0].length ?? 0)).trim();
const tidy = (text: string) => withoutLinks(text).replace(/(^|\s)#[^\s#]+/g, '$1').replace(/\s+/g, ' ')
	.replace(/^[\s:;,.·|–—-]+|[\s:;,·|–—-]+$/g, '').replace(/^\((.*)\)$/, '$1').trim();
const bare = (text: string) => text.replace(SIGNS, ' ').replace(/[*_~=:;,.·|–—-]+/g, ' ').replace(/\s+/g, ' ').trim();

// links: where the titles are in this line. Other links are a part of the text.
export function readDailyLine(line: string, links: readonly { start: number; end: number }[]): DailyTitle[] {
	const [whole = '', heading, bullet, box] = START.exec(line) ?? [];
	// A task not done yet, or given up
	if (box !== undefined && !/x/i.test(box)) return [];
	const found: DailyTitle[] = [];
	// Each title starts where the one before ends
	let isListed = false;
	let isTold = box !== undefined;
	links.forEach(({ start, end }, index) => {
		const isFirst = index === 0;
		let before = line.slice(isFirst ? Math.min(whole.length, start) : links[index - 1]?.end ?? 0, start);
		const time = isFirst ? TIME.exec(before.replace(SIGNS, ' ')) : null;
		if (time) before = before.replace(SIGNS, ' ').slice(time[0].length);
		const after = line.slice(end, links[index + 1]?.start ?? line.length);
		// "S03E08 [[Frasier]]"
		const own = readEpisodes(after);
		const read = own?.episodes.length === 0 && isFirst ? readEpisodes(before) : own;
		if (!read) return;
		const { episodes } = read;
		const isBefore = read !== own;
		const written = bare(isBefore ? read.rest : isFirst ? before : readRating(readEpisodes(before)?.rest ?? before).rest);
		const lead = written.replace(DAY_BEFORE, '').trim();
		const isSaid = SAID.test(lead);
		const isSaidFirst = isFirst && SAID_FIRST.test(lead);
		if (isFirst) isTold ||= isSaid || time !== null || CINEMA.test(line.slice(0, start));
		isListed = isFirst ? (lead === '' || isSaid) && heading === undefined && (bullet !== undefined || box !== undefined || time !== null || isSaid) : isListed && /^(?:et|and|&|\+)?$/i.test(lead);
		const { rating, rest: said } = readRating(isBefore ? after : read.rest);
		const rest = said.replace(DAY_BEFORE_AFTER, '');
		const isDayBefore = lead !== written || rest !== said;
		if (rating === null && (PLANNED.test(before) || PLANNED.test(rest) || /\?\s*$/.test(rest))) return;
		const isLast = index === links.length - 1;
		const comment = tidy(rest.replace(STARS, ' '));
		const isClear = isListed || isSaidFirst;
		const isDoubtful = rating === null && (DOUBT.test(rest) || DOUBT.test(before));
		const isSure = isClear && !isDoubtful && (episodes.length > 0 ? episodes.length <= DAY_LIMIT : rating !== null || (isListed && isTold));
		found.push({ index, isSeen: rating !== null || isClear, isSure, isDayBefore, episodes, rating, comment: !isLast && /^(?:et|and|&|\+)$/i.test(comment) ? '' : comment });
	});
	return found;
}

export const formatEpisodes = (episodes: readonly EpisodeNumber[]) => formatSeen(withEpisodes(new Map<number, Set<number>>(), [...episodes], true)).join(', ');

export const dailyKey = (date: string, type: MediaType, id: number | string, episodes: readonly EpisodeNumber[]) =>
	`${date} ${typeof id === 'number' ? mediaKey(type, id) : id}${episodes.length > 0 ? ` ${formatEpisodes(episodes)}` : ''}`;

// Seen after midnight, one day is written here and the other there
export function isViewingKnown(current: Frontmatter, date: string): boolean {
	return parseViewings(current).some(viewing => viewing.date === date || dayBefore(viewing.date) === date || dayBefore(date) === viewing.date || viewing.started === date);
}

// The ones the note of the show does not have yet
export function newEpisodes(current: Frontmatter, date: string, episodes: readonly EpisodeNumber[], hasDates: boolean, seen: SeenEpisodes = parseSeen(current['seen_episodes'])): EpisodeNumber[] {
	// Before the show was started again
	if (date <= runsEnd(current)) return [];
	const dates = currentDates(current);
	const isFull = countSeen(parseEpisodeDates(current['episode_dates']).get(date) ?? new Map<number, Set<number>>()) + episodes.length > DAY_LIMIT;
	return episodes.filter(episode => !seen.get(episode.season)?.has(episode.number) || (hasDates && !isFull && datesOf(dates, episode).length === 0));
}

// A line can be completed later: the rating comes the next day. Only what is missing, never a change.
export function missingFrom(current: Frontmatter, date: string, given: { rating: number | null; comment: string }): { rating: number | null; comment: string } | null {
	const viewings = parseViewings(current);
	const viewing = viewings.find(viewing => viewing.date === date);
	if (!viewing) return null;
	const isLast = viewings[viewings.length - 1] === viewing;
	const rating = viewing.rating === null && isLast && ratingOf(current) === null ? given.rating : null;
	const comment = viewing.comment ? '' : given.comment;
	return rating === null && !comment ? null : { rating, comment };
}
