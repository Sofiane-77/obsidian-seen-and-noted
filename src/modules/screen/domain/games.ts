import type { Media } from './media';

// ---------- Tier list

export const TIERS = ['S', 'A', 'B', 'C', 'D'] as const;
export type Tier = typeof TIERS[number];

// A tier list saved as a list keeps the tier of each title in its comment
export function readTier(comment: string): Tier | null {
	return TIERS.find(tier => tier === comment.trim().toUpperCase()) ?? null;
}

// ---------- Blind ranking

// Share of the pairs in the same order as the ratings, from 0 to 1. Null: nothing to compare.
export function agreement(ratings: readonly (number | null)[]): number | null {
	let same = 0;
	let all = 0;
	ratings.forEach((a, i) => ratings.slice(i + 1).forEach(b => {
		if (a === null || b === null || a === b) return;
		all++;
		if (a > b) same++;
	}));
	return all === 0 ? null : same / all;
}

// ---------- Guess

// The right title among others, of the same kind when there are enough of them
export function choicesFor<T extends Pick<Media, 'title' | 'type'>>(answer: T, all: readonly T[], count: number, random = Math.random): T[] {
	const titles = new Set([answer.title]);
	const others = shuffle(all, random).sort((a, b) => Number(b.type === answer.type) - Number(a.type === answer.type)).filter(({ title }) => !titles.has(title) && titles.add(title));
	return shuffle([answer, ...others.slice(0, count - 1)], random);
}

export function shuffle<T>(items: readonly T[], random = Math.random): T[] {
	return items.map(item => ({ item, order: random() })).sort((a, b) => a.order - b.order).map(({ item }) => item);
}

// ---------- Higher or lower

export const QUESTIONS = ['average', 'runtime', 'release'] as const;
export type Question = typeof QUESTIONS[number];
type Comparable = Pick<Media, 'type' | 'average' | 'runtime' | 'releaseDate'>;

export function answerOf(media: Comparable, question: Question): number | null {
	if (question === 'average') return media.average || null;
	// The length of an episode says nothing about a film
	if (question === 'runtime') return media.type === 'Movie' ? media.runtime || null : null;
	return media.releaseDate ? Date.parse(media.releaseDate) || null : null;
}

// Two titles and a question with one right answer
export function makeQuestion<T extends Comparable>(titles: readonly T[], random = Math.random): { question: Question; left: T; right: T } | null {
	for (const question of shuffle(QUESTIONS, random)) {
		const known = shuffle(titles.filter(media => answerOf(media, question) !== null), random);
		const [left] = known;
		const right = left && known.find(media => answerOf(media, question) !== answerOf(left, question));
		if (left && right) return { question, left, right };
	}
	return null;
}

// ---------- Would you change your rating?

const LONG_AGO = 180 * 24 * 60 * 60 * 1000;

// Titles rated some time ago. In a young library, the older half.
export function oldRatings<T extends Pick<Media, 'rating' | 'watched'>>(items: readonly T[], createdAt: (media: T) => number | null, now: number): T[] {
	const dated = items.filter(({ rating }) => rating !== null).map(media => {
		const last = media.watched[media.watched.length - 1];
		return { media, date: (last ? Date.parse(last) : createdAt(media)) || now };
	}).sort((a, b) => a.date - b.date);
	const old = dated.filter(({ date }) => now - date >= LONG_AGO);
	return (old.length >= 5 ? old : dated.slice(0, Math.ceil(dated.length / 2))).map(({ media }) => media);
}

// ---------- In the right order

// Titles whose answers all differ, so that there is only one right order
export function makeOrder<T extends Comparable>(titles: readonly T[], count: number, random = Math.random): { question: Question; titles: T[] } | null {
	for (const question of shuffle(QUESTIONS, random)) {
		const used = new Set<number>();
		const found = shuffle(titles, random).filter(media => {
			const answer = answerOf(media, question);
			return answer !== null && !used.has(answer) && used.add(answer);
		});
		if (found.length >= count) return { question, titles: found.slice(0, count) };
	}
	return null;
}

// Smallest first: the oldest, the shortest, the least liked
export function rightOrder<T extends Comparable>(titles: readonly T[], question: Question): T[] {
	return [...titles].sort((a, b) => (answerOf(a, question) ?? 0) - (answerOf(b, question) ?? 0));
}

// ---------- The link between two films

type WithPeople = Pick<Media, 'cast' | 'directors' | 'collection' | 'title'>;
export interface Link<T> { left: T; right: T; person: string; choices: string[] }

const peopleOf = ({ cast, directors }: WithPeople) => Array.from(new Set([...directors, ...cast]));

// Each person links one pair of titles only. Films of the same saga would be too easy.
export function makeLinks<T extends WithPeople>(titles: readonly T[], count: number, choices = 4, random = Math.random): Link<T>[] {
	const known = new Map<string, T[]>();
	for (const media of titles) for (const person of peopleOf(media)) known.set(person, [...known.get(person) ?? [], media]);
	const everybody = Array.from(known.keys());
	const links: Link<T>[] = [];
	const used = new Set<string>();
	for (const [person, films] of shuffle(Array.from(known), random)) {
		if (links.length === count) break;
		const [left, ...others] = shuffle(films, random);
		const right = left && others.find(({ collection, title }) => title !== left.title && (!collection || collection !== left.collection));
		if (!left || !right) continue;
		const pair = [left.title, right.title].sort().join('\n');
		if (used.has(pair)) continue;
		const [here, there] = [peopleOf(left), peopleOf(right)];
		// Several people can be in both: only one is offered, or two answers would be right
		const isBoth = (name: string) => here.includes(name) && there.includes(name);
		const wrong = Array.from(new Set([...shuffle([...here, ...there], random), ...shuffle(everybody, random)])).filter(name => !isBoth(name)).slice(0, choices - 1);
		if (wrong.length < choices - 1) continue;
		used.add(pair);
		links.push({ left, right, person, choices: shuffle([person, ...wrong], random) });
	}
	return links;
}

// ---------- Who is it?

export const CLUES = ['before', 'genre', 'actor', 'director', 'longer', 'myRating', 'saga', 'show'] as const;
export type Clue = typeof CLUES[number];
export interface Asked { clue: Clue; value: string }
type Guessable = Pick<Media, 'type' | 'year' | 'genres' | 'cast' | 'directors' | 'runtime' | 'rating' | 'collection'>;

const LENGTHS = [90, 105, 120, 150];
const RATINGS = [2, 3, 3.5, 4, 4.5, 5];

export function answersTo(media: Guessable, { clue, value }: Asked): boolean {
	switch (clue) {
		case 'before': return media.year !== null && media.year < Number(value);
		case 'genre': return media.genres.includes(value);
		case 'actor': return media.cast.includes(value);
		case 'director': return media.directors.includes(value);
		case 'longer': return media.runtime !== null && media.runtime > Number(value);
		case 'myRating': return media.rating !== null && media.rating >= Number(value);
		case 'saga': return media.collection !== '';
		case 'show': return media.type === 'Series';
	}
}

// These follow each other. The others are names: the ones that remove the most titles come first.
const IN_ORDER: readonly Clue[] = ['before', 'longer', 'myRating'];

// Only the questions that can still remove a title
export function questionsAbout(titles: readonly Guessable[]): Map<Clue, string[]> {
	const names = (read: (media: Guessable) => string[]) => Array.from(new Set(titles.flatMap(read))).sort((a, b) => a.localeCompare(b));
	const years = titles.flatMap(({ year }) => year ?? []);
	const decades: string[] = [];
	for (let year = Math.floor(Math.min(...years) / 10) * 10; years.length > 0 && year <= Math.max(...years); year += 10) decades.push(String(year));
	const values: Record<Clue, string[]> = {
		before: decades, genre: names(({ genres }) => genres), actor: names(({ cast }) => cast), director: names(({ directors }) => directors),
		longer: LENGTHS.map(String), myRating: RATINGS.map(String), saga: [''], show: [''],
	};
	const useful = new Map<Clue, string[]>();
	for (const clue of CLUES) {
		const left = values[clue].map(value => ({ value, yes: titles.filter(media => answersTo(media, { clue, value })).length }))
			.filter(({ yes }) => yes > 0 && yes < titles.length);
		const removed = (yes: number) => Math.min(yes, titles.length - yes);
		if (!IN_ORDER.includes(clue)) left.sort((a, b) => removed(b.yes) - removed(a.yes));
		if (left.length > 0) useful.set(clue, left.map(({ value }) => value));
	}
	return useful;
}
