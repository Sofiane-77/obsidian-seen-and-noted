import { isWriting } from './properties';
import type { Person } from '../providers/tmdb';
import type { Media, MediaType } from './media';

// A person whose next titles are in "Coming up"
export interface Followed { id: number; name: string }

export type Part = 'director' | 'creator' | 'writer' | 'cast';
export interface NextTitle {
	type: MediaType;
	id: number;
	title: string;
	posterPath: string | null;
	date: string;
	people: { name: string; part: Part }[];
}

// Documentaries and tributes, where the person is not at work
const AS_SELF = /(?:^|[^\p{L}])(?:self|himself|herself|themselves|(?:lui|elle|soi)-même|archives?)(?:$|[^\p{L}])/iu;

export function toggleFollowed(followed: readonly Followed[], person: Followed): Followed[] {
	const others = followed.filter(({ id }) => id !== person.id);
	return others.length < followed.length ? others : [...others, { id: person.id, name: person.name }];
}

// TMDB names the jobs in English, whatever the language
const JOBS = { Director: 'director', Creator: 'creator', Writer: 'writer', Screenplay: 'screenplay', Teleplay: 'teleplay', Story: 'story', Author: 'author' } as const;
export const jobOf = (role: string) => JOBS[role as keyof typeof JOBS] ?? 'director';

const partOf = (role: string) => role === 'Creator' ? 'creator' : isWriting(role) ? 'writer' : 'director';

// The titles dated from this day on. Without a date, nobody knows if they will exist.
export function nextTitles(people: readonly Person[], from: string): NextTitle[] {
	const titles = new Map<string, NextTitle>();
	for (const { name, credits } of people) {
		for (const { type, id, title, posterPath, date, role, isCast } of credits) {
			if (!date || date < from || (isCast && AS_SELF.test(role))) continue;
			const key = `${type}-${id}`;
			const known = titles.get(key) ?? { type, id, title, posterPath, date, people: [] };
			known.people.push({ name, part: isCast ? 'cast' : partOf(role) });
			titles.set(key, known);
		}
	}
	return Array.from(titles.values());
}

export const byDate = (a: NextTitle, b: NextTitle) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title);

// Seen often and rated well. A title without a rating counts a little.
export function favoritePeople(items: readonly Media[], limit: number): { name: string; count: number; title: Media }[] {
	const people = new Map<string, { name: string; count: number; title: Media; score: number }>();
	for (const media of items) {
		if (media.tmdbId === null || !(media.watched.length > 0 || media.episodesSeen > 0 || media.episodesBefore > 0 || media.status === 'Watched' || media.status === 'Complete')) continue;
		for (const name of new Set([...media.directors, ...media.cast])) {
			const person = people.get(name) ?? { name, count: 0, title: media, score: 0 };
			person.count++;
			person.score += (media.rating ?? 3) - 2.5;
			people.set(name, person);
		}
	}
	return Array.from(people.values()).filter(({ count, score }) => count > 1 && score > 0)
		.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit).map(({ name, count, title }) => ({ name, count, title }));
}
