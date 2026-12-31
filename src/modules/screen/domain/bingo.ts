import { shuffle } from './games';
import { isSameGenre } from './genres';
import { WATCHED_STATUSES, type Media } from './media';
import { parseSearch } from './search';

// A challenge of the user. With a search, it ticks itself; without one, the user ticks it.
export interface OwnChallenge { name: string; search: string }

export interface BingoCard {
	// 2026-12
	month: string;
	size: number;
	// Names below, "genre:Horror" or "own:Something"
	cells: string[];
	// Ticked by hand
	done: string[];
}

export interface Viewing { media: Media; date: string }

const GENRES = 'genre:';
const OWN = 'own:';
const MAX_GENRES = 3;

export const CHALLENGES = [
	'before1980', 'eighties', 'nineties', 'thisYear', 'short', 'long', 'newDirector', 'foreign',
	'rewatch', 'acclaimed', 'panned', 'loved', 'saga', 'company', 'weekend',
] as const;
export type Challenge = typeof CHALLENGES[number];

const isFilm = ({ type }: Media) => type === 'Movie';
const between = ({ year }: Media, from: number, to: number) => year !== null && year >= from && year <= to;

function isNewDirector({ directors, path }: Media, date: string, all: readonly Media[]): boolean {
	return directors.length > 0 && !all.some(other => other.path !== path && WATCHED_STATUSES.includes(other.status)
		&& other.directors.some(name => directors.includes(name)) && (other.watched[0] === undefined || other.watched[0] < date));
}

export function isMet(challenge: Challenge, { media, date }: Viewing, all: readonly Media[]): boolean {
	switch (challenge) {
		case 'before1980': return media.year !== null && media.year < 1980;
		case 'eighties': return between(media, 1980, 1989);
		case 'nineties': return between(media, 1990, 1999);
		case 'thisYear': return media.year === Number(date.slice(0, 4));
		case 'short': return isFilm(media) && media.runtime !== null && media.runtime > 0 && media.runtime < 90;
		case 'long': return isFilm(media) && media.runtime !== null && media.runtime >= 150;
		case 'newDirector': return isNewDirector(media, date, all);
		case 'foreign': return media.language !== '' && !['en', 'fr'].includes(media.language);
		case 'rewatch': return (media.watched[0] ?? date) < date;
		case 'acclaimed': return (media.average ?? 0) >= 8;
		case 'panned': return (media.average ?? 0) > 0 && (media.average ?? 0) < 6;
		case 'loved': return (media.rating ?? 0) >= 4.5;
		case 'saga': return media.collection !== '';
		case 'company': return media.company.some(company => company.date === date && company.people.length > 0);
		case 'weekend': return [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
	}
}

export const genreOf = (cell: string): string | null => cell.startsWith(GENRES) ? cell.slice(GENRES.length) : null;
export const ownNameOf = (cell: string): string | null => cell.startsWith(OWN) ? cell.slice(OWN.length) : null;

// Null: nothing to compare, the user ticks it
export function matcherOf(cell: string, all: readonly Media[], own: readonly OwnChallenge[]): ((viewing: Viewing) => boolean) | null {
	const genre = genreOf(cell);
	if (genre !== null) return ({ media }) => media.genres.some(name => isSameGenre(name, genre));
	const name = ownNameOf(cell);
	if (name !== null) {
		const search = own.find(challenge => challenge.name === name)?.search.trim();
		if (!search) return null;
		const matches = parseSearch(search);
		return ({ media }) => matches(media);
	}
	const challenge = CHALLENGES.find(value => value === cell);
	return viewing => challenge !== undefined && isMet(challenge, viewing, all);
}

// Everything that can be on a card. The ones of the user come first.
export function challengePool(all: readonly Media[], own: readonly OwnChallenge[], hasCompany: boolean, random = Math.random, hasRatings = true): string[] {
	const counts = new Map<string, number>();
	for (const { genres } of all) for (const genre of genres) counts.set(genre, (counts.get(genre) ?? 0) + 1);
	// The genres watched the least: the others tick themselves
	const rare = Array.from(counts).sort((a, b) => a[1] - b[1]).map(([genre]) => genre);
	const genres = shuffle(rare.slice(0, Math.max(MAX_GENRES, Math.ceil(rare.length / 2))), random).slice(0, MAX_GENRES);
	return [
		...shuffle(own, random).map(({ name }) => OWN + name),
		...shuffle([...CHALLENGES.filter(name => (name !== 'company' || hasCompany) && (name !== 'loved' || hasRatings)), ...genres.map(genre => GENRES + genre)], random),
	];
}

export function makeCard(month: string, size: number, pool: readonly string[], random = Math.random): BingoCard {
	return { month, size, cells: shuffle(pool.slice(0, size * size), random), done: [] };
}

export function viewingsOf(all: readonly Media[], month: string): Viewing[] {
	return all.flatMap(media => media.watched.filter(date => date.startsWith(`${month}-`)).map(date => ({ media, date }))).sort((a, b) => a.date.localeCompare(b.date));
}

// The viewing that ticks each cell. When a title counts once, a cell once ticked stays ticked:
// a new viewing can only move the titles around to fill one more.
export function fillCard({ cells, done }: BingoCard, viewings: readonly Viewing[], all: readonly Media[], own: readonly OwnChallenge[], isOnce: boolean): (Viewing | 'hand' | null)[] {
	const matchers = cells.map(cell => matcherOf(cell, all, own));
	const filled = cells.map((cell, i) => matchers[i] === null && done.includes(cell) ? 'hand' as const : null) as (Viewing | 'hand' | null)[];
	if (!isOnce) return filled.map((value, i) => value ?? viewings.find(viewing => matchers[i]?.(viewing)) ?? null);
	const place = (viewing: Viewing, tried: Set<number>): boolean => {
		const free = matchers.flatMap((matches, i) => matches?.(viewing) && !tried.has(i) ? [i] : []);
		for (const i of [...free.filter(i => !filled[i]), ...free.filter(i => filled[i])]) {
			if (tried.has(i)) continue;
			tried.add(i);
			const current = filled[i];
			if (current === 'hand' || (current && !place(current, tried))) continue;
			filled[i] = viewing;
			return true;
		}
		return false;
	};
	const used = new Set<string>();
	for (const viewing of viewings) {
		if (used.has(viewing.media.path)) continue;
		if (place(viewing, new Set())) used.add(viewing.media.path);
	}
	return filled;
}

// Rows, columns and both diagonals
export function fullLines(ticked: readonly boolean[], size: number): number[][] {
	const steps = Array.from({ length: size }, (_, i) => i);
	return [
		...steps.map(row => steps.map(column => row * size + column)),
		...steps.map(column => steps.map(row => row * size + column)),
		steps.map(i => i * (size + 1)),
		steps.map(i => (i + 1) * (size - 1)),
	].filter(line => line.every(i => ticked[i]));
}
