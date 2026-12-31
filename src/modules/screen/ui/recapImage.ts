import { MAP_STEPS, mapStep } from '../domain/countries';
import { FORMAT_HEIGHTS, storyPages, wallRows, type Look } from '../domain/pictures';
import { isWeekend, RECAP_BLOCKS, SHOW_BLOCKS, type Favourite, type Recap, type RecapBlock } from '../domain/recap';
import { MAP_HEIGHT, MAP_POINTS, MAP_SHAPES, MAP_WIDTH } from '../domain/worldMap';
import { textOn, type Palette } from '../../../core/theme/theme';
import { chosenTitle, type YearTitle, type YearTitleChoice } from '../domain/yearTitle';
import { countryLabel, formatDayMonth, formatDuration, formatNumber, formatRating, monthName, t, weekdayName } from '../i18n';
import { INNER, Painter, WIDTH } from './painter';

type Posters = Map<string, ImageBitmap | null>;

const HEIGHT = 1350;
const STORY = FORMAT_HEIGHTS.story ?? 1920;
const MARGIN = (WIDTH - INNER) / 2;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const recapPeriod = ({ year, month }: Pick<Recap, 'year' | 'month'>) => month === null ? String(year) : `${capital(monthName(month, 'long'))} ${year}`;
const starsOf = (rating: number | null) => rating === null ? '' : formatRating(rating);

function figuresOf(recap: Recap, isLong = false): [string, string][] {
	const figures: [string, string][] = [];
	const isShows = recap.kind === 'Series';
	if (isShows && recap.episodeCount > 0) figures.push([formatNumber(recap.episodeCount), t('recapEpisodesSeen', { count: recap.episodeCount })]);
	if (recap.movies > 0) figures.push([formatNumber(recap.movies), t('recapFilms', { count: recap.movies })]);
	if (recap.shows > 0) figures.push([formatNumber(recap.shows), t('recapShows', { count: recap.shows })]);
	if (recap.minutes > 0) figures.push([recap.minutes >= 600 ? `${formatNumber(recap.minutes / 60, 0)} h` : formatDuration(recap.minutes), t('recapTime')]);
	if (isShows && recap.finished > 0) figures.push([formatNumber(recap.finished), t('recapFinished', { count: recap.finished })]);
	else if (recap.rewatches > 0) figures.push([formatNumber(recap.rewatches), t('recapRewatches', { count: recap.rewatches })]);
	if (recap.average !== null && (isLong || (isShows ? recap.finished : recap.rewatches) === 0)) figures.push([formatRating(recap.average), t('recapAverage')]);
	const most = Math.max(...recap.months);
	// Two by two: no hole
	const active = recap.days.filter(Boolean).length;
	if (isLong && active > 0) figures.push([formatNumber(active), t('recapActiveDays', { count: active })]);
	if (isLong && recap.month === null && figures.length % 2 === 1 && most > 0) figures.push([monthName(recap.months.indexOf(most), 'long'), t('recapBusiest')]);
	return figures;
}

function drawFigures(paint: Painter, recap: Recap, y: number): void {
	const figures = figuresOf(recap);
	const column = INNER / Math.max(3, figures.length);
	figures.forEach(([value, label], i) => {
		paint.text(value, MARGIN + i * column, y, { size: 72, weight: 700, width: column - 44 });
		paint.text(label, MARGIN + i * column, y + 42, { size: 28, color: paint.colors.muted, width: column - 24 });
	});
}

const heading = (paint: Painter, text: string, y: number, x = MARGIN, width = INNER) => paint.text(text, x, y, { size: 32, weight: 600, width });

interface Column { label: string; count: number; isQuiet?: boolean }
function drawColumns(paint: Painter, title: string, columns: Column[], y: number, x = MARGIN, width = INNER): void {
	const { colors } = paint;
	heading(paint, title, y, x, width);
	const most = Math.max(1, ...columns.map(({ count }) => count));
	const slot = width / columns.length;
	const base = y + 188;
	const bar = Math.min(34, slot * 0.7);
	columns.forEach(({ label, count, isQuiet }, i) => {
		const center = x + (i + 0.5) * slot;
		const height = Math.round(120 * count / most);
		if (count > 0) {
			paint.box(center - bar / 2, base - height, bar, height, [bar / 6, bar / 6, 0, 0], colors.charts, isQuiet ? 0.45 : 1);
			paint.text(String(count), center, base - height - 10, { size: 24, width: slot, align: 'center' });
		}
		if (label) paint.text(label, center, base + 32, { size: 22, color: isQuiet === false ? colors.text : colors.muted, weight: isQuiet === false ? 600 : 400, width: slot - 6, align: 'center' });
	});
	paint.panel(x, base, width, 2, 0);
}

// The days of a month, or the months of a year
const drawMonths = (paint: Painter, recap: Recap, y: number) => recap.month !== null ?
	drawColumns(paint, t(recap.isByEpisodes ? 'recapEpisodesByDay' : 'recapByDay'), recap.days.map((count, i) => ({ label: i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : '', count })), y) :
	drawColumns(paint, t(recap.isByEpisodes ? 'recapEpisodeMonths' : 'viewingsByMonth'), recap.months.map((count, month) => ({ label: monthName(month, 'short').replace('.', ''), count })), y);

// The genre is not said again above its own chart
const peopleOf = (recap: Recap, hasGenres = false) => ([[t('recapActor'), recap.actor], [t(recap.kind === 'Series' ? 'recapCreator' : 'recapDirector'), recap.director], ...(recap.kind === 'Series' ? [[t('recapNetwork'), recap.network] as const] : []), hasGenres ? [t('recapSaga'), recap.saga] as const : [t('recapGenre'), recap.genre] as const] as const)
	.flatMap(([label, item]) => item ? [{ label, name: item.name, count: recap.kind === 'Series' ? `${item.count} ${t('recapShows', { count: item.count })}` : t('titleCount', { count: item.count }) }] : []);

// The pictures without the long list of blocks: for shows, what was watched says more than who made it
function highlightsOf(recap: Recap): ReturnType<typeof peopleOf> {
	const [first] = recap.episodes;
	const people = peopleOf(recap);
	if (recap.kind !== 'Series' || !first) return people.slice(0, 3);
	const { marathon } = recap;
	return [
		{ label: t('recapMostWatched'), name: first.name, count: t('recapEpisodes', { count: first.count }) },
		...(marathon ? [{ label: t('recapMarathonDay', { date: formatDayMonth(marathon.date) }), name: marathon.title, count: t('recapEpisodes', { count: marathon.count }) }] : []),
		...people.reverse(),
	].slice(0, 3);
}

interface Row { name: string; items: Favourite[] }
const isMixed = ({ kind, favouriteMovies, favouriteShows }: Recap) => kind === '' && favouriteMovies.length > 0 && favouriteShows.length > 0;
function rowsOf(recap: Recap): [Row, Row] {
	const [movies, shows] = (['Movie', 'Series'] as const).map(type => recap.favourites.filter(({ media }) => media.type === type));
	return [{ name: t('recapMyMovies', { count: movies?.length ?? 0 }), items: movies ?? [] }, { name: t('recapMyShows', { count: shows?.length ?? 0 }), items: shows ?? [] }];
}
// Two whole rows, or one for both: never a row with holes
const hasTwoRows = (recap: Recap) => isMixed(recap) && recap.favouriteMovies.length === 5 && recap.favouriteShows.length === 5;
const ROW = 324;

function drawFavourites(paint: Painter, recap: Recap, posters: Posters, y: number, canGrow = false): void {
	if (!isMixed(recap)) return drawRow(paint, [{ name: t('recapFavourites'), items: recap.favourites }], posters, y);
	if (!canGrow || !hasTwoRows(recap)) return drawRow(paint, rowsOf(recap), posters, y);
	drawRow(paint, [{ name: t('recapMyMovies', { count: 5 }), items: recap.favouriteMovies }], posters, y);
	drawRow(paint, [{ name: t('recapMyShows', { count: 5 }), items: recap.favouriteShows }], posters, y + ROW + SPACE);
}

const FIFTH = (INNER - 4 * 18) / 5;
// Fewer than five: the row stays full, with larger posters or the titles in words
function drawRow(paint: Painter, rows: Row[], posters: Posters, y: number): void {
	const total = rows.reduce((count, { items }) => count + items.length, 0);
	const top = y + 26;
	let x = MARGIN;
	if (total < 5) {
		const width = total === 4 ? 190 : FIFTH;
		const cell = total === 4 ? width : (INNER - (total - 1) * 24) / total;
		const gap = total === 1 ? 0 : (INNER - total * cell) / (total - 1);
		for (const { name, items } of rows) {
			heading(paint, name, y, x, items.length * (cell + gap) - gap);
			for (const favourite of items) {
				if (total === 4) drawFavourite(paint, favourite, posters, x, top, width);
				else if (total === 3) {
					drawFavourite(paint, favourite, posters, x, top, width, false);
					paint.text(favourite.media.title, x, top + width * 1.5 + 36, { size: 27, weight: 700, width: cell });
					paint.text(starsOf(favourite.rating), x, top + width * 1.5 + 70, { size: 26, weight: 600, color: paint.colors.stars, width: cell });
				} else drawWithTitle(paint, favourite, posters, x, top, width, cell);
				x += cell + gap;
			}
		}
		return;
	}
	const gap = 18;
	// A wider one between the movies and the shows
	const between = rows.length > 1 ? 54 : gap;
	const width = (INNER - 3 * gap - between) / 5;
	for (const { name, items } of rows) {
		heading(paint, name, y, x, items.length * (width + gap) - gap);
		for (const favourite of items) {
			drawFavourite(paint, favourite, posters, x, top, width);
			x += width + gap;
		}
		x += between - gap;
	}
}
const rowHeight = ({ favourites: { length } }: Recap) => length === 3 ? 356 : length === 4 ? 350 : length < 3 ? 286 : ROW;

function drawFavourite(paint: Painter, { media, rating }: Favourite, posters: Posters, x: number, top: number, width: number, isRated = true): void {
	paint.poster(posters.get(media.path), media.title, x, top, width, width * 1.5);
	if (isRated) paint.text(starsOf(rating), x + width / 2, top + width * 1.5 + 38, { size: 28, weight: 600, color: paint.colors.stars, width, align: 'center' });
}

// The poster, and beside it what there is to say, in the middle
function drawWithTitle(paint: Painter, { media, rating }: Favourite, posters: Posters, x: number, top: number, width: number, cell: number): void {
	const { colors } = paint;
	paint.poster(posters.get(media.path), media.title, x, top, width, width * 1.5);
	const room = cell - width - 28;
	const size = room > 420 ? 46 : room > 200 && width > 160 ? 34 : 28;
	const from = x + width + 28;
	const most = room > 420 ? 2 : 3;
	const last = paint.paragraph(media.title, from, top + width * 0.75 - size * 0.7, most, { size, weight: 700, width: room });
	const facts = [media.year, room > 420 ? media.directors[0] : null].filter(Boolean).join(' · ');
	paint.text(facts, from, last + size * 1.1, { size: size * 0.68, color: colors.muted, width: room });
	paint.text(starsOf(rating), from, last + size * 2.3, { size: size * 0.78, weight: 600, color: colors.stars, width: room });
}

function drawPeople(paint: Painter, people: ReturnType<typeof peopleOf>, y: number): void {
	const { colors } = paint;
	const third = INNER / Math.max(2, people.length);
	people.forEach(({ label, name, count }, i) => {
		const x = MARGIN + i * third;
		paint.text(label, x, y, { size: 26, color: colors.muted, width: third - 24 });
		paint.text(name, x, y + 42, { size: 36, weight: 700, width: third - 24 });
		paint.text(count, x, y + 78, { size: 26, color: colors.muted, width: third - 24 });
	});
}

function drawFull(paint: Painter, recap: Recap, posters: Posters): void {
	drawFigures(paint, recap, 356);
	if (recap.favourites.length > 0) drawFavourites(paint, recap, posters, 486);
	drawMonths(paint, recap, 890);
	drawPeople(paint, highlightsOf(recap), 1182);
}

const COUNTRIES = 6;
const SCALE = INNER / MAP_WIDTH;
const TALL = MAP_HEIGHT * SCALE;
// From one title to many
const STRENGTHS = [0.42, 0.62, 0.82, 1];

function drawMap(paint: Painter, { countries, month }: Recap, y: number): void {
	const { colors } = paint;
	heading(paint, t(month === null ? 'recapCountries' : 'recapCountriesMonth', { count: countries.length }), y, MARGIN, INNER - 360);
	const counts = new Map(countries.map(({ name, count }) => [name, count]));
	const top = y + 28;
	const strength = (count: number) => STRENGTHS[mapStep(count)];
	for (const [code, path] of Object.entries(MAP_SHAPES)) {
		const count = counts.get(code);
		paint.shape(path, MARGIN, top, SCALE, count ? colors.charts : colors.muted, count ? strength(count) : 0.22);
	}
	for (const [code, [x, down]] of Object.entries(MAP_POINTS)) {
		const count = counts.get(code);
		if (!count) continue;
		paint.dot(MARGIN + x * SCALE, top + down * SCALE, 7, colors.background);
		paint.dot(MARGIN + x * SCALE, top + down * SCALE, 5.5, colors.charts, strength(count));
	}
	// The colours in words, on the line of the heading
	MAP_STEPS.forEach((least, i) => {
		const next = MAP_STEPS[i + 1];
		const x = MARGIN + INNER - (MAP_STEPS.length - i) * 82;
		paint.dot(x, y - 9, 9, colors.charts, STRENGTHS[i]);
		paint.text(next === undefined ? `${least}+` : next - 1 === least ? String(least) : `${least}–${next - 1}`, x + 17, y - 1, { size: 22, color: colors.muted, width: 56 });
	});
	const third = INNER / 3;
	const others = countries.length - COUNTRIES;
	countries.slice(0, COUNTRIES).forEach(({ name, count }, i) => {
		const x = MARGIN + (i % 3) * third;
		const line = y + 28 + TALL + 46 + Math.floor(i / 3) * 50;
		paint.text(String(count), x, line, { size: 30, weight: 700, color: colors.accent, width: 70 });
		paint.text(countryLabel(name), x + 78, line, { size: 28, width: third - 100 });
	});
	if (others > 0) paint.text(t('recapOtherCountries', { count: others }), MARGIN, y + 28 + TALL + 146, { size: 24, color: colors.muted });
}
// Shows often come from one or two countries: that is not a trip around the world
export const hasMap = ({ kind, countries }: Recap) => countries.length > (kind === 'Series' ? 2 : 0);
const mapHeight = ({ countries }: Recap) => 28 + TALL + 46 + (countries.length > 3 ? 50 : 0) + (countries.length > COUNTRIES ? 46 : 0);

function drawBars(paint: Painter, title: string, items: { name: string; count: number }[], y: number, x: number, width: number): void {
	const { colors } = paint;
	heading(paint, title, y, x, width);
	const most = Math.max(1, ...items.map(({ count }) => count));
	const name = width === INNER ? 360 : Math.min(200, width * 0.42);
	const room = width - name - 70;
	items.forEach((item, i) => {
		const line = y + 58 + i * 42;
		paint.lines(item.name, x, line, { size: 25, width: name - 14 });
		paint.box(x + name, line - 19, Math.max(6, room * item.count / most), 20, [0, 6, 6, 0], colors.charts);
		paint.text(String(item.count), x + width, line, { size: 25, color: colors.muted, align: 'right', width: 60 });
	});
}

interface RecapRecord { label: string; title: string; value: string }
function recordsOf({ kind, isByEpisodes, longest, longestShow, oldest, busiestDay, surprise }: Recap): RecapRecord[] {
	return [
		...(kind === 'Series' && longestShow ? [{ label: t('recapLongestShow'), title: longestShow.title, value: t('recapEpisodes', { count: longestShow.episodesTotal ?? 0 }) }] : []),
		...(longest ? [{ label: t('recapLongest'), title: longest.title, value: formatDuration(longest.runtime ?? 0) }] : []),
		...(oldest ? [{ label: t(kind === 'Series' ? 'recapOldestShow' : 'recapOldest'), title: oldest.title, value: String(oldest.year) }] : []),
		...(busiestDay ? [{ label: t('recapBusiestDay'), title: formatDayMonth(busiestDay.date), value: t(isByEpisodes ? 'recapEpisodes' : 'titleCount', { count: busiestDay.count }) }] : []),
		...(surprise ? [{ label: t('recapSurprise'), title: surprise.title, value: t('recapSurpriseLine', { mine: formatRating(surprise.rating ?? 0), theirs: formatRating((surprise.average ?? 0) / 2) }) }] : []),
	];
}

// The figure goes with the label: a long title never hides it
function drawRecords(paint: Painter, recap: Recap, y: number, x: number, width: number): void {
	heading(paint, t('recapRecords'), y, x, width);
	recordsOf(recap).forEach(({ label, title, value }, i) => {
		paint.text(`${label} · ${value}`, x, y + 44 + i * 58, { size: 21, color: paint.colors.muted, width });
		paint.text(title, x, y + 72 + i * 58, { size: 26, weight: 600, width });
	});
}

// What to remember of a chart, in words
function sentenceOf(name: RecapBlock, { facts, marathon, isByEpisodes }: Recap): string {
	const { months, weekdays, genre, age } = facts;
	if (name === 'months' && months) {
		const { peak, empty } = months;
		const month = peak ? monthName(peak.month, 'long') : '';
		return [
			...(peak ? [t(isByEpisodes ? 'recapPeakEpisodes' : 'recapPeak', { month: capital(month), share: peak.share })] : []),
			...(empty > 0 ? [t('recapEmptyMonths', { count: empty })] : []),
		].join(' ');
	}
	if (name === 'shows' && marathon) return t('recapMarathon', { count: marathon.count, title: marathon.title, date: formatDayMonth(marathon.date) });
	if (name === 'weekdays' && weekdays) return t(weekdays.isWeekend ? 'recapWeekend' : 'recapWeek', { share: weekdays.share });
	if (name === 'decades' && age) return t(age.isOlder ? 'recapOlder' : 'recapRecent', { years: age.years, share: age.share });
	// The first bar has its name: a long one does not fit twice
	return name === 'genres' && genre ? t(genre.name.length > 16 ? 'recapFirstGenre' : 'recapTopGenre', { genre: genre.name, share: genre.share }) : '';
}
function comparisonOf({ comparison, year, month, kind }: Recap): string {
	if (!comparison) return '';
	const { gap, isFilms, isPartial } = comparison;
	const what = t(isFilms ? 'recapFilms' : kind === 'Series' ? 'recapShows' : 'recapTitles', { count: Math.abs(gap) || 2 });
	const line = t(gap === 0 ? 'recapSame' : gap > 0 ? 'recapMore' : 'recapFewer', { count: Math.abs(gap), what, year: month === null ? year - 1 : monthName((month + 11) % 12, 'long') });
	return isPartial ? t('recapSameDay', { line }) : line;
}
export const yearTitleText = ({ name, value }: YearTitle) => t(`yearTitle.${name}`, { value });
// Empty when the year has no title
export function titleOf(recap: Recap, choice: YearTitleChoice | undefined): string {
	const title = chosenTitle(recap, choice);
	return title === null ? '' : typeof title === 'string' ? title : yearTitleText(title);
}
export const hasSentences = (recap: Recap) => RECAP_BLOCKS.some(name => sentenceOf(name, recap) !== '');
// These charts all end at the same height, except the shows when there are few
const SENTENCE = 270;
const showsHeight = ({ episodes }: Recap) => 16 + episodes.length * 42;

// From the baseline of its heading to its last line
interface Block { height: number; isHalf?: boolean; draw: (paint: Painter, y: number, x: number, width: number) => void }
const HALF = 256;

function blockOf(name: RecapBlock, recap: Recap, posters: Posters, hidden: readonly string[]): Block | null {
	const block = (isShown: boolean, height: number, draw: Block['draw'], isHalf = false) => isShown ? { height, draw, isHalf } : null;
	switch (name) {
		case 'favourites': return block(recap.favourites.length > 0, hasTwoRows(recap) ? 2 * ROW + SPACE : rowHeight(recap), (paint, y) => drawFavourites(paint, recap, posters, y, true));
		case 'months': return block(recap.months.some(Boolean) || recap.days.some(Boolean), 220, (paint, y) => drawMonths(paint, recap, y));
		case 'people': {
			const people = peopleOf(recap, recap.genres.length > 0 && !hidden.includes('genres')).slice(0, 3);
			return block(people.length > 0, 78, (paint, y) => drawPeople(paint, people, y));
		}
		case 'shows': return block(recap.episodes.length > 0, showsHeight(recap), (paint, y, x, width) => drawBars(paint, recap.kind === 'Series' ? t('recapMostWatchedShows') : t('recapEpisodes', { count: recap.episodeCount }), recap.episodes, y, x, width));
		case 'map': return block(hasMap(recap), mapHeight(recap), (paint, y) => drawMap(paint, recap, y));
		case 'genres': return block(recap.genres.length > 0, HALF, (paint, y, x, width) => drawBars(paint, t('genres'), recap.genres, y, x, width), true);
		case 'decades': return block(recap.decades.length > 0, HALF, (paint, y, x, width) => drawBars(paint, t('decades'), recap.decades, y, x, width), true);
		case 'weekdays': return block(recap.weekdays.some(Boolean), HALF, (paint, y, x, width) => drawColumns(paint, t(recap.isByEpisodes ? 'recapEpisodeDays' : 'recapWeekdays'), recap.weekdays.map((count, day) => ({ label: weekdayName(day), count, isQuiet: !isWeekend(day) })), y, x, width), true);
		case 'records': return block(recordsOf(recap).length > 0, HALF, (paint, y, x, width) => drawRecords(paint, recap, y, x, width), true);
	}
}

const SPACE = 84;
const FIRST = 486;
// The room of the title of the year, above the figures
const TITLE = 84;

interface Line { height: number; draw: (paint: Painter, y: number) => void }
// Where each block goes, from the first line. The small ones are two on a line, unless one is alone.
function placeBlocks(recap: Recap, posters: Posters, hidden: readonly string[], title: string, goal: string): { head: (paint: Painter) => void; start: number; lines: Line[] } {
	const blocks = (recap.kind === 'Series' ? SHOW_BLOCKS : RECAP_BLOCKS).filter(name => !hidden.includes(name)).flatMap((name): Block[] => {
		const block = blockOf(name, recap, posters, hidden);
		const sentence = block && !hidden.includes('sentences') ? sentenceOf(name, recap) : '';
		if (!block || !sentence) return block ? [block] : [];
		const height = name === 'shows' ? block.height + 44 : SENTENCE;
		return [{ ...block, height, draw: (paint, y, x, width) => {
			block.draw(paint, y, x, width);
			paint.text(sentence, x, y + height, { size: 25, weight: 600, width });
		} }];
	});
	const shift = title ? TITLE : 0;
	const head: ((paint: Painter) => void)[] = [paint => drawFigures(paint, recap, 356 + shift)];
	if (title) head.push(paint => paint.lines(title, MARGIN, 324, { size: 52, weight: 700, width: INNER }));
	const half = (INNER - 48) / 2;
	const comparison = hidden.includes('comparison') ? '' : comparisonOf(recap);
	const words = [hidden.includes('goal') ? '' : goal, comparison].filter(Boolean);
	words.forEach((text, i) => head.push(paint => paint.text(text, MARGIN, FIRST + shift - 32 + i * 42, { size: 28, weight: 600 })));
	const lines: Line[] = [];
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i];
		if (!block) continue;
		const next = blocks[i + 1];
		if (block.isHalf && next?.isHalf) {
			lines.push({ height: Math.max(block.height, next.height), draw: (paint, y) => { block.draw(paint, y, MARGIN, half); next.draw(paint, y, MARGIN + half + 48, half); } });
			i++;
		} else lines.push({ height: block.height, draw: (paint, y) => block.draw(paint, y, MARGIN, INNER) });
	}
	return { head: paint => head.forEach(draw => draw(paint)), start: FIRST + shift + (words.length > 0 ? 58 + (words.length - 1) * 42 : 0), lines };
}

// A phone writes its own things at the top and at the bottom of a story
const EDGE = 90;
const OTHERS = 250;
const LAST = STORY - 120 - 2 * EDGE;

// One or two: large. Three or four: the others are a list beside the first.
function drawFewPosters(paint: Painter, favourites: Favourite[], posters: Posters): void {
	const { colors } = paint;
	const top = 330;
	const large = favourites.length === 2 ? (INNER - 24) / 2 : 480;
	const side = MARGIN + large + 36;
	const place = (favourite: Favourite, x: number) => {
		const line = top + large * 1.5 + 50;
		paint.poster(posters.get(favourite.media.path), favourite.media.title, x, top, large, large * 1.5);
		paint.lines(favourite.media.title, x, line, { size: 34, weight: 700, width: large - 110 });
		paint.text(starsOf(favourite.rating), x + large, line, { size: 32, weight: 600, color: colors.stars, align: 'right', width: 100 });
	};
	const [first, second] = favourites;
	if (first && !second) {
		const { media, rating } = first;
		paint.poster(posters.get(media.path), media.title, MARGIN, top, large, large * 1.5);
		const last = paint.paragraph(media.title, side, top + 290, 5, { size: 56, weight: 800, width: INNER - large - 36 });
		paint.text([media.year, media.directors[0]].filter(Boolean).join(' · '), side, last + 60, { size: 30, color: colors.muted, width: INNER - large - 36 });
		paint.text(starsOf(rating), side, last + 120, { size: 44, weight: 600, color: colors.stars, width: INNER - large - 36 });
	} else if (first && second && favourites.length === 2) {
		place(first, MARGIN);
		place(second, MARGIN + large + 24);
	} else if (first) {
		place(first, MARGIN);
		const others = favourites.slice(1);
		const tall = (large * 1.5 - (others.length - 1) * 30) / others.length;
		others.forEach((favourite, i) => drawWithTitle(paint, favourite, posters, side, top + i * (tall + 30), Math.min(tall / 1.5, 200), INNER - large - 36));
	}
}

// The best one large, the four others beside it
function drawPosters(paint: Painter, recap: Recap, posters: Posters): void {
	const { colors } = paint;
	const { length } = recap.favourites;
	if (length < 5) {
		heading(paint, t('recapFavourites'), 304);
		drawFewPosters(paint, recap.favourites, posters);
		return drawFigures(paint, recap, 1212);
	}
	const top = 330;
	const large = 480;
	const gap = 24;
	const small = (INNER - large - 2 * gap) / 2;
	heading(paint, t('recapFavourites'), 304);
	recap.favourites.forEach(({ media, rating }, i) => {
		const x = i === 0 ? MARGIN : MARGIN + large + gap + ((i - 1) % 2) * (small + gap);
		const y = i < 3 ? top : top + large * 1.5 - small * 1.5;
		const width = i === 0 ? large : small;
		paint.poster(posters.get(media.path), media.title, x, y, width, width * 1.5);
		if (i === 0) paint.lines(media.title, x, top + large * 1.5 + 52, { size: 36, weight: 700, width: large - 90 });
		paint.text(starsOf(rating), i === 0 ? x + width : x + width / 2, y + width * 1.5 + (i === 0 ? 52 : 38), { size: i === 0 ? 34 : 28, weight: 600, color: colors.stars, width, align: i === 0 ? 'right' : 'center' });
	});
	drawFigures(paint, recap, 1212);
}

function drawNumbers(paint: Painter, recap: Recap): void {
	const { colors } = paint;
	const half = INNER / 2;
	const figures = figuresOf(recap, true).slice(0, 4);
	// A single line of figures: what follows comes closer
	const isShort = figures.length < 3;
	figures.forEach(([value, label], i) => {
		const x = MARGIN + (i % 2) * half;
		const y = (isShort ? 440 : 400) + Math.floor(i / 2) * 190;
		paint.text(value, x, y, { size: 124, weight: 800, width: half - 24 });
		paint.text(label, x, y + 48, { size: 32, color: colors.muted, width: half - 24 });
	});
	drawMonths(paint, recap, isShort ? 640 : 736);
	highlightsOf(recap).forEach(({ label, name, count }, i) => {
		const y = (isShort ? 1010 : 1064) + i * 84;
		paint.text(label, MARGIN, y, { size: 28, color: colors.muted, width: 270 });
		paint.text(name, MARGIN + 290, y, { size: 40, weight: 700, width: INNER - 290 - 170 });
		paint.text(count, WIDTH - MARGIN, y, { size: 28, color: colors.muted, width: 150, align: 'right' });
	});
}

// The first in the middle, higher than the two others
function drawPodium(paint: Painter, recap: Recap, posters: Posters): void {
	const { colors } = paint;
	heading(paint, t('recapFavourites'), 304);
	const base = 990;
	const gap = 24;
	const width = (INNER - 2 * gap) / 3;
	const steps = [{ column: 1, step: 130, wide: width }, { column: 0, step: 90, wide: width * 0.86 }, { column: 2, step: 60, wide: width * 0.86 }];
	recap.favourites.slice(0, 3).forEach(({ media, rating }, i) => {
		const { column: place, step, wide } = steps[i] ?? { column: 1, step: 60, wide: width };
		// Two of them stand side by side, in the middle
		const column = recap.favourites.length === 2 ? i === 0 ? 0.5 : 1.5 : place;
		const x = MARGIN + column * (width + gap);
		const middle = x + width / 2;
		paint.poster(posters.get(media.path), media.title, middle - wide / 2, base - step - wide * 1.5 - 10, wide, wide * 1.5);
		paint.box(x, base - step, width, step, [10, 10, 0, 0], colors.accent);
		paint.text(String(i + 1), middle, base - step / 2 + 17, { size: 48, weight: 800, color: textOn(colors.accent), align: 'center' });
		paint.lines(media.title, middle, base + 36, { size: 28, weight: 700, width, align: 'center' });
		paint.text(starsOf(rating), middle, base + 82, { size: 28, weight: 600, color: colors.stars, width, align: 'center' });
	});
	drawFigures(paint, recap, 1200);
}

// As many posters as possible, and the figures on one line
function drawWall(paint: Painter, recap: Recap, posters: Posters): void {
	const sizes = wallRows(recap.titles.length);
	const [columns, rows] = [Math.max(...sizes), sizes.length];
	const gap = 12;
	const top = 286;
	const room = 916;
	const width = Math.min((INNER - (columns - 1) * gap) / columns, (room - (rows - 1) * gap) / rows / 1.5);
	const start = top + (room - rows * width * 1.5 - (rows - 1) * gap) / 2;
	let first = 0;
	sizes.forEach((size, row) => {
		const left = MARGIN + (INNER - size * width - (size - 1) * gap) / 2;
		recap.titles.slice(first, first + size).forEach((media, i) => {
			paint.poster(posters.get(media.path), media.title, left + i * (width + gap), start + row * (width * 1.5 + gap), width, width * 1.5, { radius: 8 });
		});
		first += size;
	});
	paint.text(figuresOf(recap).map(([value, label]) => label === t('recapAverage') ? value : `${value} ${label}`).join(' · '), WIDTH / 2, 1262, { size: 34, weight: 600, align: 'center' });
}

// What has to be loaded for this picture
export const postersOf = (recap: Recap, { layout }: Pick<Look<'recap'>, 'layout'>) => layout === 'wall' ? recap.titles :
	(layout === 'detailed' && hasTwoRows(recap) ? [...recap.favouriteMovies, ...recap.favouriteShows] : recap.favourites).map(({ media }) => media);

const TITLES = { '': 'recapTitleAll', Movie: 'recapTitle', Series: 'recapTitleShows' } as const;
const MONTH_TITLES = { '': 'recapMonthAll', Movie: 'recapMonth', Series: 'recapMonthShows' } as const;
export const recapHeading = ({ kind, month }: Recap) => t((month === null ? TITLES : MONTH_TITLES)[kind]);
// The picture in words
export const recapInWords = (recap: Recap) => [
	`${recapHeading(recap)} ${recapPeriod(recap)}`, ...figuresOf(recap, true).map(([value, label]) => `${value} ${label}`),
	`${t('recapFavourites')} ${recap.favourites.map(({ media }) => media.title).join(', ')}`,
	...recap.countries.slice(0, 6).map(({ name, count }) => `${countryLabel(name)} ${count}`),
	...peopleOf(recap).map(({ name }) => name),
].join('. ');

// Returns the number of pages: a long story has several. page: the one to draw, from 0
export function drawRecap(canvas: HTMLCanvasElement, recap: Recap, posters: Posters, palette: Palette | null, look: Look<'recap'>, { hiddenBlocks = [], title = '', goal = '', page = 0 }: { hiddenBlocks?: readonly string[]; title?: string; goal?: string; page?: number } = {}): number {
	const { layout } = look;
	const long = layout === 'detailed' ? placeBlocks(recap, posters, hiddenBlocks, hiddenBlocks.includes('title') ? '' : title, goal) : null;
	const backdrop = recap.favourites.map(({ media }) => posters.get(media.path)).find(Boolean);
	if (long && look.format === 'story') return drawStory(canvas, recap, palette, look, long, page, backdrop);
	const height = long ? long.lines.reduce((y, line) => y + line.height + SPACE, long.start) + 20 : HEIGHT;
	const paint = Painter.on(canvas, height, look, palette, backdrop);
	if (!paint) return 1;
	drawHeading(paint, recap);
	if (long) {
		long.head(paint);
		long.lines.reduce((y, line) => { line.draw(paint, y); return y + line.height + SPACE; }, long.start);
	} else if (layout === 'wall' && recap.titles.length > 0) drawWall(paint, recap, posters);
	// Without a favourite, a picture made of posters would have a hole
	else if (layout === 'numbers' || recap.favourites.length === 0) drawNumbers(paint, recap);
	else if (layout === 'podium') drawPodium(paint, recap, posters);
	else if (layout === 'posters') drawPosters(paint, recap, posters);
	else drawFull(paint, recap, posters);
	paint.footer(MARGIN);
	return 1;
}

function drawHeading(paint: Painter, recap: Recap): void {
	paint.text(recapHeading(recap), MARGIN, 112, { size: 40, color: paint.colors.muted });
	paint.text(recapPeriod(recap), MARGIN, 236, { size: recap.month === null ? 136 : 112, weight: 800, color: paint.colors.accent });
}

function drawStory(canvas: HTMLCanvasElement, recap: Recap, palette: Palette | null, look: Look<'recap'>, { head, start, lines }: ReturnType<typeof placeBlocks>, wanted: number, backdrop: ImageBitmap | null | undefined): number {
	const pages = storyPages(lines.map(({ height }) => height), LAST - start, LAST - OTHERS, SPACE);
	const page = Math.min(wanted, pages.length - 1);
	const own = (pages[page] ?? []).flatMap(i => lines[i] ?? []);
	const paint = Painter.on(canvas, STORY, look, palette, backdrop);
	if (!paint) return pages.length;
	const top = page === 0 ? start : OTHERS;
	// What is left goes between the blocks, then around them
	const left = Math.max(0, LAST - top - own.reduce((total, { height }) => total + height, 0) - Math.max(0, own.length - 1) * SPACE);
	const more = own.length > 1 ? Math.min(90, left / own.length) : 0;
	const shift = EDGE + Math.max(0, left - more * Math.max(0, own.length - 1)) / 2;
	paint.moved(shift, () => {
		if (page === 0) {
			drawHeading(paint, recap);
			head(paint);
		} else {
			paint.text(recapHeading(recap), MARGIN, 140, { size: 34, color: paint.colors.muted, width: INNER - 380 });
			paint.text(recapPeriod(recap), MARGIN + INNER, 140, { size: 44, weight: 800, color: paint.colors.accent, align: 'right', width: 360 });
		}
		own.reduce((y, line) => { line.draw(paint, y); return y + line.height + SPACE + more; }, top);
	});
	paint.footer(MARGIN, pages.length > 1 ? `${page + 1} / ${pages.length}` : '');
	return pages.length;
}
