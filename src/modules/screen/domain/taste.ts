import type { Media } from './media';
import { normalize } from './search';

// close: to a title chosen for this search. waiting: for a long time in the watchlist
export type Reason = { kind: 'director' | 'actor' | 'genre' | 'similar' | 'close' | 'waiting'; name: string } | { kind: 'acclaimed'; name: '' };

export interface Candidate {
	genres: string[];
	directors: string[];
	cast: string[];
	// TMDB rating, on 10
	average: number | null;
	// Liked titles that lead to this one
	similarTo: string[];
}

export interface Taste {
	mean: number;
	genres: Map<string, number>;
	directors: Map<string, number>;
	actors: Map<string, number>;
}

// How much better than usual the user rates each name. A single film says little: k pulls it towards 0.
function affinities(rated: Media[], mean: number, k: number, read: (media: Media) => string[]): Map<string, number> {
	const sums = new Map<string, { sum: number; count: number }>();
	for (const media of rated) {
		for (const name of new Set(read(media).map(normalize))) {
			const entry = sums.get(name) ?? { sum: 0, count: 0 };
			entry.sum += (media.rating ?? mean) - mean;
			entry.count++;
			sums.set(name, entry);
		}
	}
	return new Map(Array.from(sums, ([name, { sum, count }]) => [name, sum / (count + k)]));
}

// Genres have a name per language: genreKey brings them back to the same one
export function tasteOf(items: Media[], genreKey: (name: string) => string = name => name): Taste {
	const rated = items.filter(media => media.rating !== null);
	const mean = rated.length > 0 ? rated.reduce((total, media) => total + (media.rating ?? 0), 0) / rated.length : 3;
	return {
		mean,
		genres: affinities(rated, mean, 4, media => media.genres.map(genreKey)),
		directors: affinities(rated, mean, 1.5, media => media.directors),
		actors: affinities(rated, mean, 2.5, media => media.cast),
	};
}

export function rate(candidate: Candidate, taste: Taste, genreKey: (name: string) => string = name => name): { score: number; reasons: Reason[] } {
	const best = (names: string[], values: Map<string, number>, key = (name: string) => name) => names
		.map(name => ({ name, value: values.get(normalize(key(name))) ?? 0 }))
		.sort((a, b) => b.value - a.value);
	const genres = best(candidate.genres, taste.genres, genreKey);
	const director = best(candidate.directors, taste.directors)[0];
	const actors = best(candidate.cast, taste.actors);

	const genreScore = genres.reduce((total, { value }) => total + value, 0) / Math.max(1, genres.length);
	const actorScore = actors.slice(0, 3).reduce((total, { value }) => total + value, 0);
	const gain = genreScore + (director?.value ?? 0) + actorScore / 2 +
		((candidate.average ?? 6.5) - 6.5) * 0.25 + Math.min(3, candidate.similarTo.length) * 0.2;

	const reasons: Reason[] = [];
	if (director && director.value > 0.1) reasons.push({ kind: 'director', name: director.name });
	if (candidate.similarTo.length > 0) reasons.push({ kind: 'similar', name: candidate.similarTo.slice(0, 2).join(', ') });
	if (actors[0] && actors[0].value > 0.1) reasons.push({ kind: 'actor', name: actors[0].name });
	if (genres[0] && genres[0].value > 0.05) reasons.push({ kind: 'genre', name: genres[0].name });
	if (reasons.length === 0 && (candidate.average ?? 0) >= 7.5) reasons.push({ kind: 'acclaimed', name: '' });
	// Slows down near the ends of the scale, or every good idea would get the same 5
	const room = Math.max(0.1, gain > 0 ? 5 - taste.mean : taste.mean - 0.5);
	return { score: Math.max(0.5, Math.min(5, taste.mean + room * Math.tanh(gain / room / 2))), reasons: reasons.slice(0, 2) };
}
