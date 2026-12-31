import type { Media } from './media';
import type { Recap } from './recap';

export const YEAR_TITLES = ['weekends', 'week', 'classics', 'recent', 'genre', 'marathons', 'shows', 'actor', 'director', 'saga', 'world', 'rewatches', 'many', 'episodes'] as const;
export type YearTitleName = typeof YEAR_TITLES[number];
// The value is a name (genre, actor…) or a number of films
export interface YearTitle { name: YearTitleName; value: string }
// What the user chose for a year. Their own words stay when they try another title.
export interface YearTitleChoice { pick: string; own: string }

export const AUTOMATIC = '';
export const OWN = 'own';
export const MAX_TITLE = 60;

const MIN_VIEWINGS = 10;

type Known = Pick<Recap, 'year' | 'kind' | 'episodeCount' | 'movies' | 'shows' | 'months' | 'rewatches' | 'facts' | 'actor' | 'director' | 'saga' | 'countries' | 'marathonDays'>;

// Only the titles that are true for this year, the most striking first: how far each one is above what makes it worth saying
export function yearTitles({ year, kind, episodeCount, movies, shows, months, rewatches, facts, actor, director, saga, countries, marathonDays }: Known, seen: Media[]): YearTitle[] {
	const viewings = months.reduce((a, b) => a + b, 0);
	if (viewings < MIN_VIEWINGS) return [];
	const { weekdays, genre, age } = facts;
	const dated = seen.filter(media => media.year !== null);
	const recent = dated.length < MIN_VIEWINGS ? 0 : dated.filter(media => (media.year ?? 0) >= year - 1).length / dated.length;
	// 50, 100, 150…
	const films = Math.floor(movies / 50) * 50;
	const isShows = kind === 'Series';
	const watched = Math.floor(episodeCount / 50) * 50;
	const scores: [YearTitleName, number, string?][] = [
		['weekends', weekdays?.isWeekend ? weekdays.share / 60 : 0],
		['week', weekdays && !weekdays.isWeekend ? weekdays.share / 72 : 0],
		['classics', age?.isOlder && age.years >= 30 ? age.share / 30 : 0],
		['recent', recent / 0.5],
		['genre', (genre?.share ?? 0) / 45, genre?.name],
		['marathons', marathonDays / 3],
		['shows', !isShows && shows >= 5 ? shows / Math.max(1, movies) / 1.2 : 0],
		['actor', (actor?.count ?? 0) / 5, actor?.name],
		['director', (director?.count ?? 0) / 4, director?.name],
		['saga', (saga?.count ?? 0) / 4, saga?.name],
		['world', countries.length / 12],
		['rewatches', rewatches / viewings / 0.25],
		['many', films / 100, String(films)],
		['episodes', isShows ? watched / 200 : 0, String(watched)],
	];
	return scores.filter(([, score]) => score >= 1).sort((a, b) => b[1] - a[1]).map(([name, , value = '']) => ({ name, value }));
}

// The title to show: null when there is nothing to say. A choice that is not true any more goes back to automatic.
export function chosenTitle({ yearTitles: titles, hasSureDates }: Pick<Recap, 'yearTitles' | 'hasSureDates'>, choice: YearTitleChoice | undefined): YearTitle | string | null {
	if (choice?.pick === OWN) return choice.own.trim() || null;
	return titles.find(({ name }) => name === choice?.pick) ?? (hasSureDates ? titles[0] : undefined) ?? null;
}
