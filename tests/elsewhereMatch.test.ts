import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));
import { surest, type Found } from '../src/modules/screen/domain/elsewhere';
import { mergeTitles, newTitle } from '../src/modules/screen/domain/importedTitle';
import { canBeElsewhere, findElsewhere, matchElsewhere } from '../src/modules/screen/services/elsewhereMatch';
import { keyOf, matchTitles, pickFor, writeMatches, type Match } from '../src/modules/screen/services/importer';
import type { ScreenModule } from '../src/modules/screen/module';

const found = (values: Partial<Found> = {}): Found => ({ source: 'tvmaze', type: 'Series', title: 'My Show', year: '2020', imdbId: '', tvdbId: null, page: 'https://www.tvmaze.com/shows/5', poster: null, overview: '', ...values });
const result = (id: number, title: string, year = '2020', type: 'Movie' | 'Series' = 'Series') => ({ id, type, title, year, posterPath: null, overview: '', genreIds: [], average: null, votes: 10 });
const progress = { update: () => {}, isCancelled: () => false };
const empty = () => ({ matches: new Map<string, Match>(), notFound: [] as ReturnType<typeof newTitle>[], failed: [] });

describe('the one nobody would doubt', () => {
	const only = (title: string, year = '') => ({ found: null, result: { title, year } });
	it('accepts a typo only when it is checked', () => {
		expect(surest('Sevrance', '', [only('Severance')], true)).not.toBeNull();
		expect(surest('Sevrance', '', [only('Severance')], false)).toBeNull();
		expect(surest('severance', '', [only('Severance')], false)).not.toBeNull();
	});
	it('never takes another number', () => {
		expect(surest('Rocky II', '', [only('Rocky III')], true)).toBeNull();
		expect(surest('Toy Stroy 2', '', [only('Toy Story 3'), only('Toy Story 2')], true)?.result.title).toBe('Toy Story 2');
	});
	it('leaves two that are as close to the user', () => {
		expect(surest('Dune', '', [only('Dune', '1984'), only('Dune', '2021')], true)).toBeNull();
		expect(surest('Dune', '2021', [only('Dune', '1984'), only('Dune', '2021')], true)?.result.year).toBe('2021');
	});
	it('refuses another year and a part of a longer name', () => {
		expect(surest('Dune', '2000', [only('Dune', '2021')], true)).toBeNull();
		expect(surest('Dune', '2000', [only('Dune')], true)).toBeNull();
		expect(surest('Alien', '', [only('Alien Romulus')], true)).toBeNull();
	});
	it('knows the other names', () => {
		expect(surest('Shingeki no Kyojin', '', [{ found: found({ title: 'Attack on Titan', others: ['Shingeki no Kyojin'] }), result: { title: 'Attack on Titan', year: '2013' } }], false)).not.toBeNull();
	});
});

const candidates = vi.fn(), search = vi.fn(), onTmdb = vi.fn(), details = vi.fn(), create = vi.fn();
let notes: object[] = [];
const plugin = () => ({
	tmdb: { candidates, findByImdb: () => Promise.resolve(null), findByTvdb: () => Promise.resolve(null) }, elsewhere: { search, onTmdb, details, sources: () => ['tvmaze'] },
	shows: () => true, language: () => 'en-US', settings: { apiKey: 'k', verified: [], country: 'FR' }, keepSettings: () => Promise.resolve(),
	library: { all: () => notes, find: () => undefined, notes: { file: () => null }, create },
	titles: { unlinkedNote: () => undefined }, lists: { find: () => Promise.resolve(undefined) },
	episodes: { airedEpisodes: () => Promise.resolve([]), episodeChanges: (_: unknown, seen: unknown[]) => Promise.resolve(() => ({ episodes_seen: seen.length })) },
}) as unknown as ScreenModule;

beforeEach(() => {
	notes = [];
	for (const mock of [candidates, search, onTmdb, details, create]) mock.mockReset();
	candidates.mockResolvedValue([]);
	create.mockResolvedValue({ file: { path: 'My Show.md', stat: { mtime: 1 } }, problem: '' });
});

describe('what TMDB does not find', () => {
	it('is never settled when TMDB has this very name', async () => {
		candidates.mockResolvedValue([{ id: 1, title: 'Dune', originalTitle: 'Dune', year: '1984', votes: 5 }]);
		expect(await findElsewhere(plugin(), newTitle({ title: 'Dune' }), true)).toBeNull();
		expect(search).not.toHaveBeenCalled();
	});
	it('does not ask for a title with a number, an episode or two letters', () => {
		expect(canBeElsewhere(newTitle({ title: 'Home', imdbId: 'tt1234567' }))).toBe(false);
		expect(canBeElsewhere(newTitle({ title: 'Home', tmdbId: 4 }))).toBe(false);
		expect(canBeElsewhere(newTitle({ title: 'It' }))).toBe(false);
		expect(canBeElsewhere(newTitle({ title: 'A: B', maybeEpisode: { show: 'A', name: 'B' } }))).toBe(false);
		expect(canBeElsewhere(newTitle({ title: 'Home' }))).toBe(true);
	});
	it('joins the import with its dates and a word to say so', async () => {
		search.mockResolvedValue({ results: [{ found: found({ others: ['Mon émission'] }), result: result(7, 'My Show') }], hasFailed: false });
		const line = newTitle({ title: 'Mon émission', type: 'Series', year: 2020, rating: 4 });
		const other = newTitle({ title: 'Nothing like it' });
		const all = await matchElsewhere(plugin(), { ...empty(), notFound: [line, other] }, progress);
		expect(all.matches.get('tv-7')).toMatchObject({ id: 7, title: { rating: 4 }, taken: { title: 'My Show', line } });
		expect(all.notFound).toEqual([other]);
		expect(all.isSearched).toBe(true);
	});
	it('leaves a season, a typo and a title only found there to the user', async () => {
		search.mockResolvedValue({ results: [{ found: found(), result: null }], hasFailed: false });
		const lines = ['My Show', 'My Shwo', 'My Show Season 2'].map(title => newTitle({ title }));
		expect((await matchElsewhere(plugin(), { ...empty(), notFound: lines }, progress)).notFound).toEqual(lines);
	});
	it('does not take the season of an anime for the whole show', async () => {
		search.mockResolvedValue({ results: [{ found: found({ source: 'kitsu', title: 'Final Chapter' }), result: result(7, 'Anime') }], hasFailed: false });
		onTmdb.mockResolvedValue(null);
		expect(await findElsewhere(plugin(), newTitle({ title: 'Final Chapter' }), false)).toBeNull();
		onTmdb.mockResolvedValue(result(7, 'Anime'));
		expect(await findElsewhere(plugin(), newTitle({ title: 'Final Chapter' }), false)).toMatchObject({ result: { id: 7 } });
	});
	it('stays in the list when a site does not answer', async () => {
		search.mockRejectedValue(new Error('offline'));
		const line = newTitle({ title: 'My Show' });
		expect(await matchElsewhere(plugin(), { ...empty(), notFound: [line] }, progress)).toMatchObject({ notFound: [line], failed: [] });
	});
});

describe('a title that only another site has', () => {
	const line = newTitle({ title: 'My Show', type: 'Series', rating: 4, episodes: [{ season: 1, number: 1 }], comment: 'Good' });
	it('goes by its page, once for two lines', () => {
		const matches = new Map<string, Match>();
		const key = pickFor(matches, line, { type: 'Series', id: 0, title: 'My Show', year: '2020', elsewhere: found() });
		pickFor(matches, newTitle({ title: 'Other', episodes: [{ season: 1, number: 2 }] }), { type: 'Series', id: 0, title: 'My Show', year: '2020', elsewhere: found() });
		expect(key).toBe('https://www.tvmaze.com/shows/5');
		expect(matches.size).toBe(1);
		expect(matches.get(key)?.title.episodes).toHaveLength(2);
		expect(pickFor(new Map(), { ...line, elsewhere: found() }, { type: 'Series', id: 9, title: 'X', year: '' })).toBe('tv-9');
	});
	it('is written without a number of TMDB', async () => {
		details.mockResolvedValue({ id: 0, name: 'My Show', first_air_date: '2020-01-01', seasons: [{ season_number: 1, episode_count: 3 }], number_of_episodes: 3 });
		const matches = new Map<string, Match>();
		pickFor(matches, line, { type: 'Series', id: 0, title: 'My Show', year: '2020', elsewhere: found() });
		const one = plugin();
		const report = await writeMatches(one, { ...empty(), matches }, {}, progress, [], []);
		expect(report).toMatchObject({ created: 1, failed: [] });
		expect(create).toHaveBeenCalledWith('Series', null, expect.objectContaining({ found_on: found().page, Rating: 4, episodes_seen: 1 }), expect.anything());
		expect(create.mock.calls[0]?.[2]).not.toHaveProperty('TMDB ID');
		expect(one.settings.verified).toEqual(['title|My Show.md|Series|null']);
	});
	it('can be tried again when the site does not answer', async () => {
		details.mockRejectedValue(new Error('offline'));
		const matches = new Map<string, Match>();
		pickFor(matches, line, { type: 'Series', id: 0, title: 'My Show', year: '2020', elsewhere: found() });
		expect(await writeMatches(plugin(), { ...empty(), matches }, {}, progress, [], [])).toMatchObject({ created: 0, failed: [{ title: 'My Show' }] });
	});
	it('goes in the note it already has at the next import', async () => {
		notes = [{ type: 'Series', tmdbId: null, foundOn: found().page, title: 'My Show', originalTitle: '', year: 2020, imdbId: '' }];
		const all = await matchTitles(plugin(), [line], progress);
		expect(Array.from(all.matches.keys())).toEqual([found().page]);
		expect(all.notFound).toEqual([]);
		notes = [...notes, { ...notes[0], foundOn: 'https://www.tvmaze.com/shows/6' }];
		expect((await matchTitles(plugin(), [line], progress)).notFound).toEqual([line]);
	});
	it('keeps its page when two lines are joined', () => {
		const title = mergeTitles(newTitle({ title: 'A' }), newTitle({ title: 'A', elsewhere: found() }));
		expect(keyOf({ type: 'Series', id: 0, title })).toBe(found().page);
	});
});
