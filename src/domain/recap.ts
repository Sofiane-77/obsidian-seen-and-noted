import { toLocalDate } from './dates';
import { viewingDays, type Media } from './media';
import { computeStats, countEpisodes, rank, type Ranked } from './stats';
import { parseViewings } from './viewings';
import { yearTitles, type YearTitle } from './yearTitle';

export interface Favourite { media: Media; rating: number }

export interface Recap {
	year: number;
	movies: number;
	shows: number;
	minutes: number;
	average: number | null;
	// Viewings of something already seen before
	rewatches: number;
	months: number[];
	favourites: Favourite[];
	// For the wall: the best first, then the ones without a rating
	titles: Media[];
	actor: Ranked | null;
	director: Ranked | null;
	genre: Ranked | null;
	saga: Ranked | null;
	countries: Ranked[];
	// Nobody knows where these come from yet
	withoutCountry: Media[];
	genres: Ranked[];
	decades: Ranked[];
	// Monday first. Empty when there are too few to say anything.
	weekdays: number[];
	longest: Media | null;
	oldest: Media | null;
	busiestDay: { date: string; count: number } | null;
	surprise: Media | null;
	facts: RecapFacts;
	comparison: Comparison | null;
	// Episodes of the year, for each show
	episodes: Ranked[];
	episodeCount: number;
	marathon: { title: string; date: string; count: number } | null;
	// Days with many episodes of the same show
	marathonDays: number;
	// What this year could be called, the best first
	yearTitles: YearTitle[];
	// False when most dates come from notes written all at once: no title is chosen alone
	hasSureDates: boolean;
}

// Titles more (or fewer) than the year before. The year in progress is compared up to the same day.
export interface Comparison { gap: number; isFilms: boolean; isPartial: boolean }

// What a chart says in one sentence. Null when there is too little to say it.
export interface RecapFacts {
	// The month above all the others, and the empty months between the first viewing and the last
	months: { peak: { month: number; share: number } | null; empty: number } | null;
	weekdays: { isWeekend: boolean; share: number } | null;
	genre: { name: string; share: number } | null;
	// Titles older than this many years when that says something, otherwise the recent ones
	age: { years: number; share: number; isOlder: boolean } | null;
}

// The parts of the long picture, in their order. The user leaves out what they want.
export const RECAP_BLOCKS = ['favourites', 'months', 'people', 'shows', 'map', 'genres', 'decades', 'weekdays', 'records'] as const;
export type RecapBlock = typeof RECAP_BLOCKS[number];
// Not parts of their own: the title of the year, the line under the figures and the sentences under the charts
export const RECAP_PARTS = ['title', ...RECAP_BLOCKS, 'goal', 'comparison', 'sentences'] as const;

// From Friday to Sunday, Monday being 0
export const isWeekend = (day: number) => day >= 4;

const MAX_NOTES = 5;
const MIN_VIEWINGS = 10;
// Two episodes are only an evening
const MIN_MARATHON = 3;
const LONG_MARATHON = 5;
// Below this, a month does not stand out
const MIN_PEAK = 15;
const AGES = [50, 30, 20, 10];
const MIN_OLD = 25;

const largest = <T>(items: T[], measure: (item: T) => number | null): T | null =>
	items.reduce<T | null>((best, item) => measure(item) !== null && (best === null || (measure(item) ?? 0) > (measure(best) ?? 0)) ? item : best, null);

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const percent = (part: number, whole: number) => Math.round(100 * part / whole);

// "bulk": viewings only dated by notes written all at once, which say nothing of a month
function factsOf(months: number[], bulk: number, weekdays: number[], genres: Ranked[], seen: Media[], year: number): RecapFacts {
	const viewings = sum(months);
	const most = Math.max(...months);
	const share = percent(most, viewings);
	const isAlone = months.filter(count => count === most).length === 1;
	const empty = months.slice(months.findIndex(Boolean), months.length - [...months].reverse().findIndex(Boolean)).filter(count => count === 0).length;
	const peak = isAlone && share >= MIN_PEAK && share < 100 ? { month: months.indexOf(most), share } : null;
	const weekend = percent(sum(weekdays.filter((_, day) => isWeekend(day))), sum(weekdays));
	const known = seen.filter(media => media.genres.length > 0).length;
	const [first, second] = genres;
	return {
		months: viewings >= MIN_VIEWINGS && bulk * 5 <= viewings && (peak || empty > 0) ? { peak, empty } : null,
		weekdays: weekdays.length === 0 ? null : weekend >= 50 ? { isWeekend: true, share: weekend } : { isWeekend: false, share: 100 - weekend },
		genre: first && first.count > (second?.count ?? 0) && known >= MIN_VIEWINGS && known >= seen.length * 0.8 ? { name: first.name, share: percent(first.count, known) } : null,
		age: ageOf(seen.flatMap(media => media.year === null ? [] : [year - media.year])),
	};
}

function ageOf(ages: number[]): RecapFacts['age'] {
	if (ages.length < MIN_VIEWINGS) return null;
	const olderThan = (years: number) => percent(ages.filter(age => age > years).length, ages.length);
	const years = AGES.find(limit => olderThan(limit) >= MIN_OLD);
	return years === undefined ? { years: 10, share: 100 - olderThan(10), isOlder: false } : { years, share: olderThan(years), isOlder: true };
}

function compare(items: Media[], year: number, today: string): Comparison | null {
	const isPartial = today.startsWith(`${year}-`);
	const until = isPartial ? today.slice(5) : '12-31';
	const during = (wanted: number) => {
		const isIn = (date: string) => date.startsWith(`${wanted}-`) && date.slice(5) <= until;
		const seen = items.filter(media => viewingDays(media).some(isIn));
		const days = new Map<string, number>();
		for (const date of seen.flatMap(({ isDateEstimated, watched }) => isDateEstimated ? watched.filter(isIn) : [])) days.set(date, (days.get(date) ?? 0) + 1);
		// Notes written all at once do not say when their titles were seen
		return { count: seen.length, films: seen.filter(({ type }) => type === 'Movie').length, bulk: sum(Array.from(days.values()).filter(count => count > MAX_NOTES)) };
	};
	const [now, before] = [during(year), during(year - 1)];
	if (before.count < MIN_VIEWINGS || [now, before].some(({ count, bulk }) => bulk * 5 > count)) return null;
	return { gap: now.count - before.count, isFilms: now.films === now.count && before.films === before.count, isPartial };
}

export function computeRecap(items: Media[], year: number, frontmatter: (media: Media) => Record<string, unknown>, today = toLocalDate(new Date())): Recap {
	const inYear = (date: string) => date.startsWith(`${year}-`);
	const { movies, shows, minutes, average, months, actors, directors, genres, sagas, episodes, decades, surprises } = computeStats(items, year);
	const seen = items.filter(media => viewingDays(media).some(inYear));
	const countDays = (isEstimated: boolean) => {
		const days = new Map<string, number>();
		for (const date of seen.flatMap(media => media.isDateEstimated === isEstimated ? viewingDays(media).filter(inYear) : [])) days.set(date, (days.get(date) ?? 0) + 1);
		return Array.from(days, ([date, count]) => ({ date, count }));
	};
	const days = countDays(false);
	// A note is often written on the day of the film, but not when many are written at once
	const noteDays = countDays(true);
	const likelyDays = [...days, ...noteDays.filter(({ count }) => count <= MAX_NOTES)];
	const weekdays = Array.from({ length: 7 }, () => 0);
	for (const { date, count } of likelyDays) {
		const weekday = (new Date(`${date}T12:00:00`).getDay() + 6) % 7;
		weekdays[weekday] = (weekdays[weekday] ?? 0) + count;
	}
	const shownWeekdays = sum(weekdays) >= MIN_VIEWINGS ? weekdays : [];
	const bulk = sum(noteDays.flatMap(({ count }) => count > MAX_NOTES ? [count] : []));
	const showDays = seen.flatMap(({ title, episodeDays }) => episodeDays.filter(({ date }) => inYear(date)).map(day => ({ title, ...day })));
	const marathon = largest(showDays, ({ count }) => count);
	const busiest = largest(days, ({ count }) => count);
	const films = seen.filter(({ type }) => type === 'Movie');
	const favourites = seen.flatMap(media => {
		// What they thought of it that year, when it was written
		const ratings = parseViewings(frontmatter(media)).filter(({ date, rating }) => inYear(date) && rating !== null);
		const rating = ratings[ratings.length - 1]?.rating ?? media.rating;
		return rating === null ? [] : [{ media, rating }];
	}).sort((a, b) => b.rating - a.rating || (b.media.average ?? 0) - (a.media.average ?? 0) || a.media.title.localeCompare(b.media.title));
	const recap = {
		year, movies, shows, minutes, average, months,
		rewatches: seen.reduce((total, media) => total + media.watched.filter((date, i) => i > 0 && inYear(date)).length, 0),
		favourites: favourites.slice(0, 5),
		titles: Array.from(new Set([...favourites.map(({ media }) => media), ...seen])).slice(0, 24),
		actor: actors[0] ?? null,
		director: directors[0] ?? null,
		genre: genres[0] ?? null,
		saga: sagas[0] ?? null,
		countries: rank(seen, media => media.countries, 1, Infinity),
		withoutCountry: seen.filter(({ countries, tmdbId }) => countries.length === 0 && tmdbId !== null),
		genres: genres.slice(0, 5),
		decades: [...decades].sort((a, b) => b.count - a.count).slice(0, 5).sort((a, b) => a.name.localeCompare(b.name)),
		weekdays: shownWeekdays,
		longest: largest(films, ({ runtime }) => runtime || null),
		oldest: largest(seen, ({ year }) => year === null ? null : -year),
		busiestDay: busiest && busiest.count > 1 ? busiest : null,
		surprise: surprises[0]?.media ?? null,
		facts: factsOf(months, bulk, shownWeekdays, genres, seen, year),
		comparison: compare(items, year, today),
		episodes: episodes.slice(0, 5),
		episodeCount: seen.reduce((total, media) => total + countEpisodes(media, year), 0),
		marathon: marathon && marathon.count >= MIN_MARATHON ? marathon : null,
		marathonDays: new Set(showDays.flatMap(({ date, count }) => count >= LONG_MARATHON ? [date] : [])).size,
		hasSureDates: bulk * 5 <= sum(months),
	};
	return { ...recap, yearTitles: yearTitles(recap, seen) };
}

// Dated by the creation of their note, in a year or overall
export function countEstimated(items: Media[], year: number | null): number {
	return items.filter(media => media.isDateEstimated && (year === null || media.watched.some(date => date.startsWith(`${year}-`)))).length;
}

// Seen, but nobody knows when: they are missing from every year
export function countUndated(items: Media[]): number {
	return items.filter(media => ['Watched', 'Complete'].includes(media.status) && viewingDays(media).length === 0).length;
}
