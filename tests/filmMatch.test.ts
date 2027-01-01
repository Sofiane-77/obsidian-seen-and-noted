import { describe, expect, it, vi } from 'vitest';
import { pickReleased, readImport, type Candidate } from '../src/modules/screen/domain/imports';
import { newTitle, type ImportedTitle } from '../src/modules/screen/domain/importedTitle';
import { findEpisodes, findOnTmdb, matchTitles, pickFor, type Match } from '../src/modules/screen/services/importer';
import type { ScreenModule } from '../src/modules/screen/module';

vi.mock('obsidian', () => ({ getLanguage: () => 'en', Notice: class {}, Modal: class {}, normalizePath: (path: string) => path }));

const film = (id: number, title: string, year: string, votes = 50, originalTitle = title): Candidate => ({ id, title, originalTitle, year, votes });
// released: what TMDB answers when it is asked for the films of a year
const tmdb = ({ released = [], all = released, shows = [], others = {} }: { released?: Candidate[]; all?: Candidate[]; shows?: Candidate[]; others?: Record<number, string[]> }) => ({
	candidates: async (_name: string, year: number | null, type: string) => type === 'Series' ? shows : year === null ? all : released,
	otherTitles: async (id: number) => others[id] ?? [],
});
const find = (data: Parameters<typeof tmdb>[0], title: string, year: number, from = 'Letterboxd') =>
	findOnTmdb({ tmdb: tmdb(data), language: () => 'en-US', library: { all: () => [] } } as unknown as ScreenModule, newTitle({ type: 'Movie', title, year, from }));

describe('a film that is not quite the same on TMDB', () => {
	it('came out years after its festivals', async () => {
		expect(await find({ released: [film(1, 'Dinner in America', '2022')] }, 'Dinner in America', 2020)).toEqual({ type: 'Movie', id: 1, taken: { title: 'Dinner in America', year: '2022' } });
		expect(await find({ released: [film(1, 'Split', '2017', 19000), film(2, 'Split', '2016', 8)] }, 'Split', 2016)).toEqual({ type: 'Movie', id: 1, taken: { title: 'Split', year: '2017' } });
	});
	it('is not an old film shown again', () => {
		expect(pickReleased([film(1, 'Nosferatu', '1922', 2300)], 'Nosferatu', 2023)).toBeNull();
	});
	it('has another name, that TMDB confirms', async () => {
		const released = [film(1, 'Evil Angels', '1988'), film(2, 'Crying', '1988')];
		expect(await find({ released, others: { 1: ['A Cry in the Dark'] } }, 'A Cry in the Dark', 1988)).toEqual({ type: 'Movie', id: 1, taken: { title: 'Evil Angels', year: '1988' } });
		expect(await find({ released }, 'A Cry in the Dark', 1988)).toBeNull();
	});
	it('says nothing when nothing else could be the one', async () => {
		expect(await find({ released: [film(1, 'Heat', '1995'), film(2, 'Heat', '1972')] }, 'Heat', 1995)).toEqual({ type: 'Movie', id: 1 });
	});
	it('can be replaced by the user, as often as they like', () => {
		const line = newTitle({ type: 'Movie', title: 'Dexter: New Blood', year: 2021, rating: 4, isWatched: true, maybeEpisode: { show: 'Dexter', name: 'New Blood' } });
		const matches = new Map<string, Match>();
		expect(pickFor(matches, line, { type: 'Series', id: 7, title: 'Dexter: New Blood', year: '2021' })).toBe('tv-7');
		expect(matches.get('tv-7')).toMatchObject({ title: { title: 'Dexter: New Blood', tmdbId: 7, rating: 4, status: 'Complete' }, taken: { title: 'Dexter: New Blood', line } });
		pickFor(matches, line, { type: 'Series', id: 8, title: 'Dexter', year: '2006' });
		expect(matches.get('tv-8')?.title.episodeNames).toMatchObject([{ name: 'New Blood', rating: 4 }]);
	});
	it('is left to the user when two are as known', async () => {
		expect(await find({ released: [film(1, 'Leo', '2023', 1459), film(2, 'Leo', '2023', 162)], shows: [film(3, 'Leo', '2023', 9000)] }, 'Leo', 2023)).toBeNull();
	});
});

describe('the series of Letterboxd', () => {
	const shows = [film(9, 'Chernobyl', '2019', 8733)];
	it('are found, only with the same year and only for this site', async () => {
		const released = [film(1, 'The Real Chernobyl', '2019', 10)];
		expect(await find({ released, shows }, 'Chernobyl', 2019)).toEqual({ type: 'Series', id: 9 });
		expect(await find({ released, shows }, 'Chernobyl', 2018)).toBeNull();
		expect(await find({ released, shows }, 'Chernobyl', 2019, 'Trakt')).toBeNull();
	});
	it('come before the other name of a film', async () => {
		const released = [film(1, 'Ordinary Love', '2019')];
		expect(await find({ released, shows: [film(5, 'Normal People', '2020', 1450)], others: { 1: ['Normal People'] } }, 'Normal People', 2020)).toEqual({ type: 'Series', id: 5 });
		expect(await find({ shows: [film(5, 'Deeply', '2021', 13)] }, 'Deeply', 2021)).toBeNull();
	});
	it('are not hidden by a film nobody knows', async () => {
		expect(await find({ released: [film(1, 'Chernobyl', '2019', 1)], shows }, 'Chernobyl', 2019)).toBeNull();
	});
	it('episodes go in their show, with their rating and review', async () => {
		const head = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date';
		const { titles } = readImport([{ name: 'reviews.csv', text: `${head}\n2024-01-02,Black Mirror: San Junipero,2016,x,4.5,,Lovely,,2024-01-01\n2024-01-02,Liberation: One,1970,x,,,,,\n2024-01-02,Liberation: Two,1970,x,,,,,` }]);
		const episode = { season: 3, number: 4, name: 'San Junipero', airDate: null, runtime: null, overview: '' };
		const plugin = {
			shows: () => true, language: () => 'en-US', library: { all: () => [] },
			tmdb: {
				...tmdb({}), candidates: async (name: string, _: number | null, type: string) => type === 'Series' && name === 'Black Mirror' ? [film(42, 'Black Mirror', '2011')] : [],
				details: async () => ({ seasons: [{ season_number: 3 }] }), season: async () => [episode],
			},
		} as unknown as ScreenModule;
		const { matches, notFound } = await matchTitles(plugin, titles, { update: () => {}, isCancelled: () => false });
		const title = matches.get('tv-42')?.title as ImportedTitle;
		expect(title).toMatchObject({ status: 'In Progress', from: 'Letterboxd', viewings: [], rating: null });
		expect(await findEpisodes(plugin, 42, title.episodeNames)).toEqual({ found: [{ season: 3, number: 4, dates: ['2024-01-01'] }], lost: [], notes: [{ season: 3, number: 4, rating: 4.5, comment: 'Lovely' }] });
		// Films with the same beginning stay films
		expect(notFound.map(({ title }) => title)).toEqual(['Liberation: One', 'Liberation: Two']);
	});
	it('to watch: no episode is ticked', () => {
		expect(readImport([{ name: 'watchlist.csv', text: 'Date,Name,Year,Letterboxd URI\n2024-01-02,Black Mirror: San Junipero,2016,x' }]).titles[0]).toMatchObject({ isWatched: false, maybeEpisode: null });
	});
});
