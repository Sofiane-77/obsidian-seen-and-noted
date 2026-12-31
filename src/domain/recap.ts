import { toLocalDate } from './dates';
import { mediaKey, viewingDays, WATCHED_STATUSES, type Media, type MediaType } from './media';
import { computeStats, countEpisodes, rank, type Period, type Ranked } from './stats';
import type { Viewing } from './viewings';
import { yearTitles, type YearTitle } from './yearTitle';

// null: chosen by the user, who did not rate it
export interface Favourite { media: Media; rating: number | null }

// Everything, or only the movies or the shows
export const RECAP_KINDS = ['', 'Movie', 'Series'] as const;
export type RecapKind = typeof RECAP_KINDS[number];

export interface Recap {
	year: number;
	// From 0. null: the whole year
	month: number | null;
	// Each day of the month, empty for a year
	days: number[];
	// Several favourites come from the same saga
	hasSagas: boolean;
	// A year with only movies or only shows says so by itself
	kind: RecapKind;
	movies: number;
	shows: number;
	minutes: number;
	average: number | null;
	// Viewings of something already seen before
	rewatches: number;
	months: number[];
	// Movies and shows both have their place in it
	favourites: Favourite[];
	favouriteMovies: Favourite[];
	favouriteShows: Favourite[];
	// Shows ended this year
	finished: number;
	network: Ranked | null;
	longestShow: Media | null;
	// The months and the days count episodes, not viewings
	isByEpisodes: boolean;
	// For the wall: the best first, then the ones without a rating
	titles: Media[];
	// All of them
	seen: Media[];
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
// For the shows, what was watched the most comes before the months
export const SHOW_BLOCKS: readonly RecapBlock[] = ['favourites', 'shows', ...RECAP_BLOCKS.filter(name => name !== 'favourites' && name !== 'shows')];
// Not parts of their own: the title of the year, the line under the figures and the sentences under the charts
export const RECAP_PARTS = ['title', ...RECAP_BLOCKS, 'goal', 'comparison', 'sentences'] as const;

// From Friday to Sunday, Monday being 0
export const isWeekend = (day: number) => day >= 4;

const MAX_NOTES = 5;
const MIN_VIEWINGS = 10;
const MIN_MONTH = 5;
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

// A year with the one before, a month with the one before
function compare(items: Media[], period: string, previous: string, today: string, least: number): Comparison | null {
	const isPartial = today.startsWith(`${period}-`);
	const until = isPartial ? today.slice(period.length) : '-99';
	const during = (wanted: string) => {
		const isIn = (date: string) => date.startsWith(`${wanted}-`) && date.slice(wanted.length) <= until;
		const seen = items.filter(media => viewingDays(media).some(isIn));
		const days = new Map<string, number>();
		for (const date of seen.flatMap(({ isDateEstimated, watched }) => isDateEstimated ? watched.filter(isIn) : [])) days.set(date, (days.get(date) ?? 0) + 1);
		// Notes written all at once do not say when their titles were seen
		return { count: seen.length, films: seen.filter(({ type }) => type === 'Movie').length, bulk: sum(Array.from(days.values()).filter(count => count > MAX_NOTES)) };
	};
	const [now, before] = [during(period), during(previous)];
	if (before.count < least || [now, before].some(({ count, bulk }) => bulk * 5 > count)) return null;
	return { gap: now.count - before.count, isFilms: now.films === now.count && before.films === before.count, isPartial };
}

export const periodOf = (year: number, month: number | null) => month === null ? String(year) : `${year}-${String(month + 1).padStart(2, '0')}`;
// The months with something in them, the last first
export const recapMonths = (items: Media[], year: number): number[] =>
	Array.from(new Set(items.flatMap(media => viewingDays(media).filter(date => date.startsWith(`${year}-`)).map(date => Number(date.slice(5, 7)) - 1)))).sort((a, b) => b - a);

// Which ones were seen this year: the choice is only worth asking when there are both
export function recapTypes(items: Media[], year: number | string): MediaType[] {
	const seen = items.filter(media => viewingDays(media).some(date => date.startsWith(`${year}-`)));
	return (['Movie', 'Series'] as const).filter(type => seen.some(media => media.type === type));
}

// Ticked without a day: nobody knows in which year they were seen
export function countUndatedEpisodes(items: Media[]): number {
	return sum(items.map(({ episodesSeen, episodesBefore, episodeDays }) => Math.max(0, episodesSeen + episodesBefore - sum(episodeDays.map(({ count }) => count)))));
}

export const FAVOURITES = 5;
const LEAST_SHOWS = 2;
// The best movies do not push the shows out, nor the other way round
function mixed(movies: Favourite[], shows: Favourite[], pinned: { movies: number; shows: number }): Favourite[] {
	const count = Math.min(shows.length, FAVOURITES - pinned.movies, Math.max(LEAST_SHOWS, pinned.shows, FAVOURITES - movies.length));
	return [...movies.slice(0, FAVOURITES - count), ...shows.slice(0, count)];
}

// What the user picks for a picture is kept under this name: a note can be renamed
export const pickId = ({ type, tmdbId, path }: Media) => tmdbId === null ? path : mediaKey(type, tmdbId);

// One title of each saga first. The others still fill the places that are left.
function oneBySaga(titles: Favourite[], taken: readonly string[]): Favourite[] {
	const known = new Set(taken);
	const [first, others]: [Favourite[], Favourite[]] = [[], []];
	for (const title of titles) {
		const { collection } = title.media;
		(collection && known.has(collection) ? others : first).push(title);
		if (collection) known.add(collection);
	}
	return [...first, ...others];
}

export interface RecapOptions { month?: number | null; picks?: readonly string[]; isOneBySaga?: boolean; hasHearts?: boolean }

export function computeRecap(all: Media[], year: number, viewingsOf: (media: Media) => Viewing[], today = toLocalDate(new Date()), wanted: RecapKind = '', { month = null, picks = [], isOneBySaga = false, hasHearts = false }: RecapOptions = {}): Recap {
	const period = periodOf(year, month);
	const types = recapTypes(all, period);
	const kind: RecapKind = wanted || (types.length === 1 ? types[0] ?? '' : '');
	const items = wanted ? all.filter(({ type }) => type === wanted) : all;
	const inYear = (date: string) => date.startsWith(`${period}-`);
	const { movies, shows, minutes, average, months: viewingMonths, actors, directors, genres, sagas, networks, episodes, decades, surprises } = computeStats(items, period);
	const seen = items.filter(media => viewingDays(media).some(inYear));
	const countDays = (isEstimated: boolean) => {
		const days = new Map<string, number>();
		for (const date of seen.flatMap(media => media.isDateEstimated === isEstimated ? viewingDays(media).filter(inYear) : [])) days.set(date, (days.get(date) ?? 0) + 1);
		return Array.from(days, ([date, count]) => ({ date, count }));
	};
	const showDays = seen.flatMap(({ title, episodeDays }) => episodeDays.filter(({ date }) => inYear(date)).map(day => ({ title, ...day })));
	// When most shows only have a last day, their episodes would tell another year
	const isByEpisodes = kind === 'Series' && showDays.length > 0 && seen.filter(({ episodeDays }) => episodeDays.some(({ date }) => inYear(date))).length * 2 >= seen.length;
	const episodesByDay = new Map<string, number>();
	const months = isByEpisodes ? viewingMonths.map(() => 0) : viewingMonths;
	if (isByEpisodes) for (const { date, count } of showDays) {
		const month = Number(date.slice(5, 7)) - 1;
		months[month] = (months[month] ?? 0) + count;
		episodesByDay.set(date, (episodesByDay.get(date) ?? 0) + count);
	}
	const days = isByEpisodes ? Array.from(episodesByDay, ([date, count]) => ({ date, count })) : countDays(false);
	// A note is often written on the day of the film, but not when many are written at once
	const noteDays = isByEpisodes ? [] : countDays(true);
	const likelyDays = [...days, ...noteDays.filter(({ count }) => count <= MAX_NOTES)];
	const everyDay = new Map<string, number>();
	for (const { date, count } of [...days, ...noteDays]) everyDay.set(date, (everyDay.get(date) ?? 0) + count);
	const monthDays = month === null ? [] : Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => everyDay.get(`${period}-${String(i + 1).padStart(2, '0')}`) ?? 0);
	const weekdays = Array.from({ length: 7 }, () => 0);
	for (const { date, count } of likelyDays) {
		const weekday = (new Date(`${date}T12:00:00`).getDay() + 6) % 7;
		weekdays[weekday] = (weekdays[weekday] ?? 0) + count;
	}
	const shownWeekdays = sum(weekdays) >= MIN_VIEWINGS ? weekdays : [];
	const bulk = sum(noteDays.flatMap(({ count }) => count > MAX_NOTES ? [count] : []));
	const marathon = largest(showDays, ({ count }) => count);
	const busiest = largest(days, ({ count }) => count);
	const films = seen.filter(({ type }) => type === 'Movie');
	// A heart says it better than stars
	const isLoved = ({ media }: Favourite) => hasHearts && media.isFavorite;
	const order = (a: Favourite, b: Favourite) => Number(isLoved(b)) - Number(isLoved(a)) || (b.rating ?? 0) - (a.rating ?? 0) || (b.media.average ?? 0) - (a.media.average ?? 0) || a.media.title.localeCompare(b.media.title);
	const favourites = seen.flatMap((media): Favourite[] => {
		// What they thought of it that year, when it was written
		const ratings = viewingsOf(media).filter(({ date, rating }) => inYear(date) && rating !== null);
		const rating = ratings[ratings.length - 1]?.rating ?? media.rating;
		return rating === null && !isLoved({ media, rating }) ? [] : [{ media, rating }];
	}).sort(order);
	const pinned = picks.flatMap((id): Favourite[] => {
		const media = seen.find(one => pickId(one) === id);
		return media ? [favourites.find(one => one.media === media) ?? { media, rating: null }] : [];
	}).slice(0, FAVOURITES);
	const others = favourites.filter(({ media }) => !pinned.some(pin => pin.media === media));
	const [pinnedMovies = [], pinnedShows = []] = (['Movie', 'Series'] as const).map(type => pinned.filter(({ media }) => media.type === type));
	const sagasTaken = pinned.map(({ media }) => media.collection).filter(Boolean);
	const ranked = isOneBySaga ? oneBySaga(others, sagasTaken) : others;
	const favouriteMovies = [...pinnedMovies, ...ranked.filter(({ media }) => media.type === 'Movie')];
	const favouriteShows = [...pinnedShows, ...ranked.filter(({ media }) => media.type === 'Series')];
	const chosen = mixed(favouriteMovies, favouriteShows, { movies: pinnedMovies.length, shows: pinnedShows.length });
	const collections = favourites.map(({ media }) => media.collection).filter(Boolean);
	const recap = {
		year, month, kind, isByEpisodes, days: monthDays, hasSagas: new Set(collections).size < collections.length, movies, shows, minutes, average, months,
		rewatches: seen.reduce((total, media) => total + media.watched.filter((date, i) => i > 0 && inYear(date)).length, 0),
		favourites: [...pinned, ...chosen.filter(one => !pinned.includes(one)).sort(order)],
		favouriteMovies: favouriteMovies.slice(0, FAVOURITES),
		favouriteShows: favouriteShows.slice(0, FAVOURITES),
		finished: seen.filter(media => media.type === 'Series' && WATCHED_STATUSES.includes(media.status) && inYear([...viewingDays(media)].pop() ?? '')).length,
		network: networks[0] ?? null,
		longestShow: largest(seen.filter(({ type }) => type === 'Series'), ({ episodesTotal }) => episodesTotal || null),
		seen,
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
		facts: { ...factsOf(months, bulk, shownWeekdays, genres, seen, year), ...(month === null ? {} : { months: null }) },
		comparison: compare(items, period, month === null ? periodOf(year - 1, null) : month === 0 ? periodOf(year - 1, 11) : periodOf(year, month - 1), today, month === null ? MIN_VIEWINGS : MIN_MONTH),
		episodes: episodes.slice(0, kind === 'Series' ? 8 : 5),
		episodeCount: seen.reduce((total, media) => total + countEpisodes(media, period), 0),
		marathon: marathon && marathon.count >= MIN_MARATHON ? marathon : null,
		marathonDays: new Set(showDays.flatMap(({ date, count }) => count >= LONG_MARATHON ? [date] : [])).size,
		hasSureDates: bulk * 5 <= sum(months),
	};
	return { ...recap, yearTitles: month === null ? yearTitles(recap, seen) : [] };
}

// Dated by the creation of their note, in a year or overall
export function countEstimated(items: Media[], year: Period): number {
	return items.filter(media => media.isDateEstimated && (year === null || media.watched.some(date => date.startsWith(`${year}-`)))).length;
}

// Seen, but nobody knows when: they are missing from every year
export function countUndated(items: Media[]): number {
	return items.filter(media => ['Watched', 'Complete'].includes(media.status) && viewingDays(media).length === 0).length;
}
