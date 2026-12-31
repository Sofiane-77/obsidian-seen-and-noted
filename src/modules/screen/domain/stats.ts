import { isSameCriterion } from './criteria';
import { viewingDays, type Media } from './media';

export interface Ranked {
	name: string;
	count: number;
	// Average rating of the rated titles
	average: number | null;
}

export interface Stats {
	movies: number;
	shows: number;
	viewings: number;
	minutes: number;
	average: number | null;
	months: number[];
	ratings: { rating: number; count: number }[];
	// In the order of the user
	criteria: Ranked[];
	genres: Ranked[];
	directors: Ranked[];
	writers: Ranked[];
	actors: Ranked[];
	sagas: Ranked[];
	networks: Ranked[];
	studios: Ranked[];
	// In dollars, the biggest first
	boxOffice: { media: Media; revenue: number }[];
	// Episodes seen of each show
	episodes: Ranked[];
	countries: Ranked[];
	companions: Ranked[];
	places: Ranked[];
	decades: Ranked[];
	// Rating of the user on 10 minus the one of TMDB
	surprises: { media: Media; gap: number }[];
}

// A year (2026) or a month ('2026-03'). null: from the start
export type Period = number | string | null;
// All the ones seen without a period, the dated ones otherwise
export const countEpisodes = (media: Media, year: Period) =>
	year === null ? media.episodesSeen + media.episodesBefore : media.episodeDays.reduce((total, { date, count }) => date.startsWith(`${year}-`) ? total + count : total, 0);

export const isSeen = (media: Media) => media.watched.length > 0 || media.episodesSeen > 0 || media.episodesBefore > 0 || ['Watched', 'Complete'].includes(media.status);
const mean = (values: number[]) => values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;

export function viewingYears(items: Media[]): number[] {
	return Array.from(new Set(items.flatMap(media => viewingDays(media).map(date => Number(date.slice(0, 4)))))).sort((a, b) => b - a);
}

export function rank(items: Media[], read: (media: Media) => string[], minimum: number, limit = 8): Ranked[] {
	const groups = new Map<string, Media[]>();
	for (const media of items) {
		for (const name of new Set(read(media))) if (name) groups.set(name, [...(groups.get(name) ?? []), media]);
	}
	return Array.from(groups, ([name, group]) => ({
		name, count: group.length, average: mean(group.flatMap(media => media.rating === null ? [] : [media.rating])),
	})).filter(({ count }) => count >= minimum)
		.sort((a, b) => b.count - a.count || (b.average ?? 0) - (a.average ?? 0) || a.name.localeCompare(b.name))
		.slice(0, limit);
}

export function computeStats(items: Media[], year: Period, criteria: readonly string[] = []): Stats {
	const inYear = (date: string) => year === null || date.startsWith(`${year}-`);
	const seen = items.filter(media => isSeen(media) && (year === null || viewingDays(media).some(inYear)));
	const movies = seen.filter(media => media.type === 'Movie');
	const shows = seen.filter(media => media.type === 'Series');
	const dates = seen.flatMap(media => viewingDays(media).filter(inYear));

	const months = Array.from({ length: 12 }, () => 0);
	for (const date of dates) {
		const month = Number(date.slice(5, 7)) - 1;
		months[month] = (months[month] ?? 0) + 1;
	}
	const ratings = Array.from({ length: 10 }, (_, i) => ({ rating: (i + 1) / 2, count: 0 }));
	for (const { rating } of seen) {
		const bucket = rating === null ? undefined : ratings[Math.max(0, Math.round(rating * 2) - 1)];
		if (bucket) bucket.count++;
	}

	// A watched film without a date was still seen once
	const movieMinutes = movies.reduce((total, media) => total + (media.runtime ?? 0) * Math.max(1, media.watched.filter(inYear).length), 0);
	const showMinutes = shows.reduce((total, media) => total + (media.runtime ?? 0) * countEpisodes(media, year), 0);
	const decade = (media: Media) => media.year === null ? [] : [String(Math.floor(media.year / 10) * 10)];

	return {
		movies: movies.length,
		shows: shows.length,
		viewings: dates.length,
		minutes: movieMinutes + showMinutes,
		average: mean(seen.flatMap(media => media.rating === null ? [] : [media.rating])),
		months,
		ratings,
		criteria: criteria.map(name => {
			const given = seen.flatMap(media => media.criteria?.find(one => isSameCriterion(one.name, name))?.rating ?? []);
			return { name, count: given.length, average: mean(given) };
		}).filter(({ count }) => count > 0),
		genres: rank(seen, media => media.genres, 1),
		directors: rank(seen, media => media.directors, 2),
		writers: rank(seen, media => media.writers, 2),
		actors: rank(seen, media => media.cast, 2),
		countries: rank(seen, media => media.countries, 1),
		sagas: rank(seen, media => [media.collection], 2),
		networks: rank(shows, media => media.networks, 2),
		studios: rank(seen, media => media.companies, 2),
		boxOffice: movies.flatMap(media => media.revenue !== null && media.revenue > 0 ? [{ media, revenue: media.revenue }] : [])
			.sort((a, b) => b.revenue - a.revenue).slice(0, 8),
		episodes: shows.map(media => ({ name: media.title, count: countEpisodes(media, year), average: media.rating }))
			.filter(({ count }) => count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8),
		companions: rank(seen, media => media.company.filter(({ date }) => inYear(date)).flatMap(({ people }) => people), 1),
		places: rank(seen, media => media.company.filter(({ date }) => inYear(date)).map(({ place }) => place), 1),
		decades: rank(seen, decade, 1, 20).sort((a, b) => b.name.localeCompare(a.name)),
		surprises: seen.flatMap(media => media.rating !== null && media.average ? [{ media, gap: media.rating * 2 - media.average }] : [])
			.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)).slice(0, 6),
	};
}
