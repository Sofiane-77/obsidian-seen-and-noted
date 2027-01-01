import { isValidDate } from './dates';
import { type Media } from './media';
import { toDates, toList, type Frontmatter } from './frontmatter';

// "watched" stays a plain list of dates, easy to use in Bases. The rating and the comment of a
// viewing are lines of "watch_notes" that can be read and edited by hand:
// 2026-12-20 · 4.5/5 · from: 2026-12-19 · with: Paul, Marie · at: Cinema · Even better the second time
export interface Viewing {
	// The day it was finished, the only one that counts in the statistics
	date: string;
	// When it was started on an earlier day
	started?: string;
	rating: number | null;
	comment: string;
	people?: string[];
	place?: string;
}

const NOTE = /^(\d{4}-\d{2}-\d{2})(?:\s*·\s*(\d(?:[.,]\d{1,3})?)\/5)?(?:\s*·\s*([\s\S]*))?$/;

const START = /^(?:from|depuis)\s*:\s*(\d{4}-\d{2}-\d{2})\s*(?:·\s*|$)/i;
const COMPANY = /^(with|avec|at|lieu)\s*:\s*([^·]*?)\s*(?:·\s*|$)/i;

// What comes before the comment
function readCompany(text: string): Pick<Viewing, 'people' | 'place' | 'comment'> {
	const result: Pick<Viewing, 'people' | 'place' | 'comment'> = { comment: text };
	for (let match = COMPANY.exec(result.comment); match; match = COMPANY.exec(result.comment)) {
		if (/^(with|avec)$/i.test(match[1] ?? '')) result.people = toList(match[2]);
		else result.place = match[2] ?? '';
		result.comment = result.comment.slice(match[0].length);
	}
	return result;
}

export const isStartOf = (started: string | undefined, date: string): started is string => started !== undefined && isValidDate(started) && started < date;

// Who the user was with, for the search and the statistics
export function withCompany(media: Media, frontmatter: Frontmatter): Media {
	const company = parseViewings(frontmatter).filter(({ people, place }) => people?.length || place).map(({ date, people, place }) => ({ date, people: people ?? [], place: place ?? '' }));
	return company.length > 0 ? { ...media, company } : media;
}

export function parseViewings(frontmatter: Frontmatter): Viewing[] {
	const viewings = new Map<string, Viewing>(toDates(frontmatter['watched']).map(date => [date, { date, rating: null, comment: '' }]));
	const notes = Array.isArray(frontmatter['watch_notes']) ? frontmatter['watch_notes'] : [frontmatter['watch_notes']];
	for (const note of notes) {
		const match = typeof note === 'string' ? NOTE.exec(note.trim()) : null;
		// A date removed by hand from "watched" is no longer a viewing
		const viewing = match?.[1] && isValidDate(match[1]) ? viewings.get(match[1]) : undefined;
		if (!match || !viewing) continue;
		const rating = match[2] ? Number(match[2].replace(',', '.')) : null;
		viewing.rating = rating !== null && rating >= 0.5 && rating <= 5 ? rating : null;
		const text = match[3]?.trim() ?? '';
		const start = START.exec(text);
		if (isStartOf(start?.[1], viewing.date)) viewing.started = start?.[1];
		Object.assign(viewing, readCompany(viewing.started && start ? text.slice(start[0].length) : text));
	}
	return Array.from(viewings.values()).sort((a, b) => a.date.localeCompare(b.date));
}

// Spaces are tidied, lines and paragraphs stay
const tidy = (comment: string) => comment.split(/\r\n?|\n/).map(line => line.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

// Seen once, the rating of the title says it all. One already written is still shown.
export const hasOwnRating = (viewing: Viewing, viewings: readonly Viewing[]) => viewings.length > 1 || viewing.rating !== null;

// The rating of the title follows its last viewing: before a newer one, it goes to the one it was given for
export function keepRating(viewings: Viewing[], next: string, rating: number | null): Viewing[] {
	const last = viewings[viewings.length - 1];
	const isKept = last && last.date < next && last.rating === null && rating !== null && rating >= 0.5 && rating <= 5;
	return isKept ? [...viewings.slice(0, -1), { ...last, rating }] : viewings;
}

export function viewingProperties(viewings: Viewing[], current: Frontmatter): Frontmatter {
	const sorted = [...viewings].sort((a, b) => a.date.localeCompare(b.date));
	const clean = (text: string) => text.replace(/[\s·]+/g, ' ').trim();
	const notes = sorted.map(({ date, started, rating, comment, people, place }) => [
		date, rating === null ? '' : `${rating}/5`, isStartOf(started, date) ? `from: ${started}` : '',
		people?.length ? `with: ${people.map(clean).join(', ')}` : '', place && clean(place) ? `at: ${clean(place)}` : '',
		tidy(comment),
	].filter(Boolean)).filter(parts => parts.length > 1).map(parts => parts.join(' · '));
	return {
		watched: sorted.map(({ date }) => date),
		...(notes.length > 0 || 'watch_notes' in current ? { watch_notes: notes } : {}),
	};
}
