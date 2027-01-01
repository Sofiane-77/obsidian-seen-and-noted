import { withoutEpisodes } from './noteShow';
import { UNDATED, undatedTimes } from './timesSeen';
import { joinCriteria } from './criteria';
import { readNotedVotes, VOTES_PROPERTIES } from './dogDie';
import { mergeEpisodeDates } from './episodeDates';
import { episodeNoteProperties, parseEpisodeNotes } from './episodeNotes';
import { countSeen, formatSeen, joinEpisodes, parseSeen, readSeen, withEpisodes, type SeenEpisodes } from './episodes';
import { isYes, keepOwn, meaningOf, ownStatus, ratingOf, readQuotes, WATCHED_STATUSES } from './media';
import { toList, toNumber, toTags, toText, type Frontmatter } from './frontmatter';
import { isStandIn, isTmdbImage } from './poster';
import { PROPERTIES } from './noteProperties';
import { linesOf } from './runs';
import { parseDate } from './dates';
import { startOf } from './started';
import { parseViewings, viewingProperties, type Viewing } from './viewings';
import { joinWarnings, readWarnings } from './warnings';

// Two notes about the same title become one. Nothing of the user is lost without a word:
// what cannot be in one note twice is listed in "differs".
export interface Difference { name: string; kept: unknown; other: unknown }
export interface Merged { changes: Frontmatter; differs: Difference[] }
export type SeasonSize = { season: number; episodes: number };

const KNOWN = new Set(PROPERTIES.map(({ name }) => name));
// Each has its own rule below
const RULED = new Set([
	'Title', 'Type', 'Status', 'Rating', 'rating_details', 'watched', 'watch_notes', 'seen_without_date', 'favorite', 'rewatch', 'started', 'stopped_at', 'added', 'planned', 'planned_at', 'quotes', 'content_warnings', 'reported_warnings', 'disputed_warnings', 'unlikely_warnings', 'warnings_page', 'warnings_checked', 'aliases', 'tags', 'position',
	'banner_position', 'episodes_seen', 'seen_episodes', 'skipped_episodes', 'episode_dates', 'episode_notes', 'earlier_runs',
]);

const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isOwnPicture = (value: unknown) => toText(value) !== '' && !isTmdbImage(toText(value)) && !isStandIn(toText(value));

function union<T>(a: readonly T[], b: readonly T[], key: (item: T) => string = item => JSON.stringify(item)): T[] {
	const known = new Set(a.map(key));
	return [...a, ...b.filter(item => !known.has(key(item)) && known.add(key(item)))];
}

export function joinTexts(a: string, b: string): string {
	if (!b || a.includes(b)) return a;
	return !a || b.includes(a) ? b : `${a}\n${b}`;
}

// Without dates of its own, the rating of a title is the one of its last viewing
function withTitleRating(viewings: Viewing[], rating: number | null): Viewing[] {
	const last = viewings[viewings.length - 1];
	return last && last.rating === null && rating !== null && rating >= 0.5 ? [...viewings.slice(0, -1), { ...last, rating }] : viewings;
}

function joinViewings(a: Viewing[], b: Viewing[]): Viewing[] {
	const all = new Map(a.map(viewing => [viewing.date, viewing]));
	for (const viewing of b) {
		const known = all.get(viewing.date);
		all.set(viewing.date, !known ? viewing : {
			date: known.date,
			started: known.started ?? viewing.started,
			rating: known.rating ?? viewing.rating,
			comment: joinTexts(known.comment, viewing.comment),
			people: union(known.people ?? [], viewing.people ?? []),
			place: known.place || viewing.place,
		});
	}
	return Array.from(all.values()).sort((x, y) => x.date.localeCompare(y.date));
}

function mergeViewings(kept: Frontmatter, other: Frontmatter): { changes: Frontmatter; ratings: (number | null)[] } {
	const [mine, theirs] = [parseViewings(kept), parseViewings(other)];
	const plain = joinViewings(mine, theirs);
	const viewings = plain.length > 1 && theirs.length > 0 ? joinViewings(withTitleRating(mine, ratingOf(kept)), withTitleRating(theirs, ratingOf(other))) : plain;
	const isSame = theirs.length === 0 || same(viewingProperties(viewings, {}), viewingProperties(mine, {}));
	return { changes: isSame ? {} : viewingProperties(viewings, kept), ratings: viewings.map(({ rating }) => rating) };
}

function mergeStatus(kept: Frontmatter, other: Frontmatter): string {
	const [mine, theirs] = [toText(kept['Status']), toText(other['Status'])];
	if (!theirs || !mine) return mine || theirs;
	// Already seen or started in the other note: it is no longer a title to discover
	const [own, said] = [meaningOf(mine), meaningOf(theirs)];
	// The same thing said twice: the words of the user say more
	if (own === said) return ownStatus(mine) ? mine : ownStatus(theirs) ? theirs : mine;
	return own === 'Watchlist' ? theirs : toText(kept['Type']).toLowerCase() === 'movie' && said === 'Watched' ? keepOwn(mine, theirs) : mine;
}

// Movie and TV show tracker only counts the episodes: their numbers come from the size of the seasons
export const needsSeasons = (notes: Frontmatter[]): boolean =>
	notes.some(note => !Array.isArray(note['seen_episodes']) && (toNumber(note['episodes_seen']) ?? 0) > 0) && notes.some(note => parseSeen(note['seen_episodes']).size > 0);

function mergeEpisodes(kept: Frontmatter, other: Frontmatter, seasons: SeasonSize[]): Frontmatter {
	const changes: Frontmatter = {};
	const [mine, theirs] = [readSeen(kept, seasons), readSeen(other, seasons)];
	const seen: SeenEpisodes = joinEpisodes(mine, theirs);
	const hasList = Array.isArray(kept['seen_episodes']) || Array.isArray(other['seen_episodes']);
	const count = Math.max(countSeen(seen), toNumber(kept['episodes_seen']) ?? 0, toNumber(other['episodes_seen']) ?? 0);
	if (hasList && seen.size > 0 && !same(formatSeen(seen), kept['seen_episodes'])) changes['seen_episodes'] = formatSeen(seen);
	if (count !== (toNumber(kept['episodes_seen']) ?? 0)) changes['episodes_seen'] = count;

	const before = parseSeen(kept['skipped_episodes']);
	const numbers = Array.from(seen).flatMap(([season, episodes]) => Array.from(episodes, number => ({ season, number })));
	const skipped = formatSeen(withEpisodes(joinEpisodes(before, parseSeen(other['skipped_episodes'])), numbers, false));
	if (!same(skipped, formatSeen(before))) changes['skipped_episodes'] = skipped;

	const runs = union(linesOf(kept['earlier_runs']), linesOf(other['earlier_runs']));
	if (runs.length > linesOf(kept['earlier_runs']).length) changes['earlier_runs'] = runs;

	const notes = parseEpisodeNotes(kept['episode_notes']);
	const added = Array.from(parseEpisodeNotes(other['episode_notes'])).flatMap(([key, note]) => {
		const known = notes.get(key);
		const joined = known ? { ...known, rating: known.rating ?? note.rating, comment: joinTexts(known.comment, note.comment) } : note;
		return same(known, joined) ? [] : [joined];
	});
	if (added.length > 0) Object.assign(changes, episodeNoteProperties(kept, added));
	return { ...changes, ...mergeEpisodeDates(kept, other) };
}

// "kept" and "other" use the names of the plugin. Only what changes in the kept note is returned.
export function mergeProperties(kept: Frontmatter, other: Frontmatter, seasons: SeasonSize[] = []): Merged {
	const changes: Frontmatter = {};
	const differs: Difference[] = [];
	const differ = (name: string) => { differs.push({ name, kept: kept[name], other: other[name] }); };

	const [rating, otherRating] = [ratingOf(kept), ratingOf(other)];
	const viewings = mergeViewings(kept, other);
	Object.assign(changes, viewings.changes);
	if (rating === null && otherRating !== null) changes['Rating'] = otherRating;
	else if (otherRating !== null && otherRating !== rating && !viewings.ratings.includes(otherRating)) differ('Rating');

	const status = mergeStatus(kept, other);
	if (status !== toText(kept['Status'])) changes['Status'] = status;
	else if (!isEmpty(other['Status']) && !['Watchlist', status].includes(toText(other['Status']))) differ('Status');

	for (const name of ['favorite', 'rewatch']) if (isYes(other[name]) && !isYes(kept[name])) changes[name] = true;
	// The day and the place go together
	if (!isEmpty(other['planned']) || !isEmpty(other['planned_at'])) {
		if (isEmpty(kept['planned']) && isEmpty(kept['planned_at'])) {
			for (const name of ['planned', 'planned_at']) if (!isEmpty(other[name])) changes[name] = other[name];
		} else for (const name of ['planned', 'planned_at']) if (!isEmpty(other[name]) && !same(kept[name], other[name])) differ(name);
	}

	// Watched in one of the notes: the start goes to the viewing that came next
	if (WATCHED_STATUSES.includes(meaningOf(status))) {
		const isEnded = !isEmpty(kept['started']) && status !== toText(kept['Status']);
		if (isEnded) changes['started'] = undefined;
		const all = parseViewings({ ...kept, ...changes });
		let isAdded = false;
		for (const [start, isMine] of [[isEnded ? startOf(kept) : null, true], [startOf(other), false]] as const) {
			if (start === null) continue;
			const next = all.find(({ date }) => date >= start);
			if (next && !next.started && start < next.date) {
				next.started = start;
				isAdded = true;
			}
			if (!next && !isMine) differ('started');
		}
		if (isAdded) changes['watch_notes'] = viewingProperties(all, kept)['watch_notes'];
	} else if (!isEmpty(other['started'])) {
		if (isEmpty(kept['started'])) changes['started'] = other['started'];
		else if (!same(kept['started'], other['started'])) differ('started');
	}

	// In the library since the first of the two
	const [since, otherSince] = [parseDate(kept['added']), parseDate(other['added'])];
	if (otherSince && (!since || otherSince < since)) changes['added'] = otherSince;
	if (isEmpty(kept['stopped_at']) && !isEmpty(other['stopped_at']) && !['Watchlist', ...WATCHED_STATUSES].includes(meaningOf(status))) changes['stopped_at'] = other['stopped_at'];

	// The two notes can speak of the same times: the larger count
	if (undatedTimes(other) > undatedTimes(kept)) changes[UNDATED] = undatedTimes(other);

	const criteria = joinCriteria(kept, other);
	if (criteria) changes['rating_details'] = criteria;
	const quotes = readQuotes(kept);
	const allQuotes = union(quotes, readQuotes(other));
	if (allQuotes.length > quotes.length) changes['quotes'] = allQuotes;

	const warnings = readWarnings(kept['content_warnings']);
	const allWarnings = joinWarnings(warnings, readWarnings(other['content_warnings']));
	if (allWarnings.length > warnings.length) changes['content_warnings'] = allWarnings;

	// What was read on one page stays together
	if (!readNotedVotes(kept) && readNotedVotes(other)) for (const name of VOTES_PROPERTIES) if (!isEmpty(other[name]) || !isEmpty(kept[name])) changes[name] = other[name];

	const names = toList(kept['aliases']);
	const lower = (text: string) => text.toLowerCase();
	const allNames = union(names, [toText(other['Title']), ...toList(other['aliases'])].filter(name => name && lower(name) !== lower(toText(kept['Title']))), lower);
	if (allNames.length > names.length) changes['aliases'] = allNames;
	const tags = toTags(kept['tags']);
	const allTags = union(tags, toTags(other['tags']), lower);
	if (allTags.length > tags.length) changes['tags'] = allTags;

	if (toText(kept['Type']).toLowerCase() === 'series') Object.assign(changes, mergeEpisodes(kept, other, seasons));

	for (const [name, value] of Object.entries(other)) {
		if (RULED.has(name) || isEmpty(value)) continue;
		const current = kept[name];
		// Written by hand, often only the year is known
		const isOnlyYear = ['release_date', 'First Air Date'].includes(name) && /^\d{4}$/.test(toText(current)) && toText(value).startsWith(`${toText(current)}-`);
		if (isEmpty(current) || isOnlyYear) {
			changes[name] = value;
			if (name === 'banner' && !isEmpty(other['banner_position'])) changes['banner_position'] = other['banner_position'];
		} else if (name === 'Poster' || name === 'banner') {
			if (isOwnPicture(value) && !same(value, current)) differ(name);
		} else if (!KNOWN.has(name) && !same(value, current)) {
			// Properties of the user
			if (Array.isArray(value) && Array.isArray(current)) {
				const all = union<unknown>(current, value);
				if (all.length > current.length) changes[name] = all;
			} else differ(name);
		}
	}
	return { changes, differs };
}

export function mergeAll(kept: Frontmatter, others: Frontmatter[], seasons: SeasonSize[] = []): Merged {
	const result: Merged = { changes: {}, differs: [] };
	for (const other of others) {
		const { changes, differs } = mergeProperties({ ...kept, ...result.changes }, other, seasons);
		Object.assign(result.changes, changes);
		result.differs.push(...differs);
	}
	return result;
}

export const bodyOf = (content: string): string => content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, '').trim();

// The texts to add at the end of the kept note, without the ones already there
export function textsToAdd(kept: string, others: string[]): string[] {
	const flat = (text: string) => text.replace(/\r\n/g, '\n');
	let known = flat(bodyOf(kept));
	return others.flatMap(other => {
		// The list of episodes is written again by itself
		const body = flat(withoutEpisodes(bodyOf(other)).trim());
		if (!body || known.includes(body)) return [];
		known += `\n\n${body}`;
		return [body];
	});
}

// The note to propose: the one where the user did the most
export function weight(note: Frontmatter, body: string): number {
	const lines = ['watched', 'watch_notes', 'quotes', 'episode_dates', 'episode_notes', 'earlier_runs'].reduce((total, name) => total + linesOf(note[name]).length, 0);
	const isSeen = WATCHED_STATUSES.includes(meaningOf(toText(note['Status'])));
	return lines * 10 + (isSeen ? 5 : 0) + (toNumber(note['episodes_seen']) ?? 0) + (ratingOf(note) === null ? 0 : 5) + Math.min(bodyOf(body).length / 20, 50);
}
