import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));
import { anilistDetails, animeEpisodes, cleanSources, kitsuDetails, readAnilistSearch, readKitsuEpisodes, readKitsuSearch, closeness, mazeDetails, merged, nearest, pageOf, plainText, readMazeSearch, readPage, readTvdbSearch, tvdbDetails, withoutSeason, type Found } from '../src/modules/screen/domain/elsewhere';
import { detailsFromNote } from '../src/modules/screen/domain/noteShow';
import { elsewhereProperties, showProgress } from '../src/modules/screen/domain/properties';
import { replaceChanges } from '../src/modules/screen/domain/health';
import { ElsewhereClient } from '../src/modules/screen/providers/elsewhere';
import type { SearchResult } from '../src/modules/screen/domain/searchResult';
import { TmdbError, type TmdbClient } from '../src/modules/screen/providers/tmdb';
import type { TvdbClient } from '../src/modules/screen/providers/tvdb';
import { DEFAULT_TAG } from '../src/modules/screen/domain/media';
import { media } from './helpers';

const found = (title: string, year = '', values: Partial<Found> = {}): Found => ({ source: 'cinemeta', type: 'Series', title, year, imdbId: '', tvdbId: null, page: '', poster: null, overview: '', ...values });
const titles = (all: Found[]) => all.map(({ title }) => title);

describe('what looks like the title typed', () => {
	it('forgives typos and drops the noise', () => {
		const all = ['The Bad Guys: Breaking In', 'Breaking Bad', 'Breaking the Deal with My Hockey Bad Boy', 'Sinful Sweets'].map(title => found(title));
		expect(titles(nearest(all, { title: 'Braking Bad', year: '' }))).toEqual(['Breaking Bad']);
		expect(titles(nearest([found('Interstellar'), found('Inside')], { title: 'Interstelar', year: '' }))).toEqual(['Interstellar']);
		expect(titles(nearest([found('Money Heist: Korea'), found('Money Heist')], { title: 'Money Hiest', year: '' }))[0]).toBe('Money Heist');
	});
	it('reads accents, signs and other alphabets', () => {
		expect(closeness('le bureau des legendes', 'Le Bureau des Légendes')).toBe(1);
		expect(closeness('Fast & Furious', 'Fast and Furious')).toBe(1);
		expect(closeness('進撃の巨人', '進撃の巨人')).toBe(1);
		expect(closeness('', 'Heat')).toBe(0);
		expect(closeness('!!!', '???')).toBe(0);
	});
	it('shows once what several sites have, with the one that says the most', () => {
		const all = merged([found('Lovely Little Losers', '2014', { imdbId: 'tt4304908' }), found('Lovely little losers', '2015', { source: 'tvmaze', overview: 'About…' }), found('Lovely Little Losers', '1990'), found('Lovely Little Losers', '2014', { type: 'Movie' })]);
		expect(all).toMatchObject([{ source: 'tvmaze', year: '2015', imdbId: 'tt4304908' }, { year: '1990' }, { type: 'Movie' }]);
	});
	it('prefers the year that was typed', () => {
		expect(nearest([found('Cinderella', '2015'), found('Cinderella', '1950')], { title: 'Cinderella', year: '1950' })[0]?.year).toBe('1950');
	});
	it.each([['Attack on Titan Season 3', 'Attack on Titan'], ['Dark saison 2', 'Dark'], ['Dark S2', 'Dark'], ['Overlord 2nd season', 'Overlord'], ['Vinland Saga: Season 2', 'Vinland Saga'], ['Season 2', 'Season 2'], ['Se7en', 'Se7en'], ['Les 4 saisons', 'Les 4 saisons'], ['Blade Runner 2049', 'Blade Runner 2049']])('%s → %s', (text, name) => {
		expect(withoutSeason(text)).toBe(name);
	});
});

const MAZE = {
	id: 5, name: 'My Show', type: 'Animation', language: 'Japanese', genres: ['Anime', 'Science-Fiction'], status: 'Running', averageRuntime: 24, premiered: '2020-01-05', externals: { imdb: 'tt1234567', thetvdb: 77 },
	image: { original: 'https://static.tvmaze.com/a.jpg' }, summary: '<p><b>My</b> show &amp; more.</p>', webChannel: { name: 'Netflix', country: { code: 'JP' } }, network: null,
	_embedded: {
		episodes: [{ season: 1, number: 1, name: 'One', airdate: '2020-01-05', runtime: 24 }, { season: 1, number: 2, name: 'Two', airdate: '2020-01-12' }, { season: 2, number: 1, name: 'Three', airdate: '2030-01-01' }, { season: 2, number: null, name: 'Special' }],
		cast: [{ person: { name: 'Ana' }, character: { name: 'Bo' } }, { person: { name: 'Ana' }, character: { name: 'Cy' } }],
	},
};

describe('what the sites answer', () => {
	it('reads TVmaze', () => {
		expect(readMazeSearch([{ score: 1, show: MAZE }, { show: null }, 3])).toEqual([{ source: 'tvmaze', type: 'Series', title: 'My Show', year: '2020', imdbId: 'tt1234567', tvdbId: 77, page: 'https://www.tvmaze.com/shows/5', poster: 'https://static.tvmaze.com/a.jpg', overview: 'My show & more.' }]);
		expect(readMazeSearch({ error: 1 })).toEqual([]);
		const details = mazeDetails(MAZE, 'en-US', '2026-01-01');
		expect(details).toMatchObject({
			id: 0, found_on: 'tvmaze', name: 'My Show', genres: [{ name: 'Animation' }, { name: 'Science Fiction' }], original_language: 'ja', origin_country: ['JP'], networks: [{ name: 'Netflix' }],
			number_of_episodes: 3, number_of_seasons: 2, in_production: true, last_air_date: '2020-01-12', next_episode_to_air: { season_number: 2, episode_number: 1, air_date: '2030-01-01' },
		});
		expect(details?.note_episodes?.get(1)?.map(({ name }) => name)).toEqual(['One', 'Two']);
		expect(details?.credits?.cast).toHaveLength(1);
		expect(mazeDetails(null, 'en-US', '2026-01-01')).toBeNull();
	});
	it('reads TheTVDB', () => {
		expect(readTvdbSearch({ data: [{ type: 'series', tvdb_id: '42', name: '私', translations: { eng: 'Me' }, year: '2001', remote_ids: [{ id: 'tt7654321', sourceName: 'IMDB' }] }, { type: 'person', tvdb_id: '1', name: 'X' }] }))
			.toMatchObject([{ title: 'Me', tvdbId: 42, imdbId: 'tt7654321', page: 'https://thetvdb.com/dereferrer/series/42' }]);
		const show = tvdbDetails({ data: { id: 42, name: '私', translations: { nameTranslations: [{ language: 'eng', name: 'Me' }] }, status: { name: 'Ended' } } }, 'Series', [{ id: 1, season: 1, number: 1, name: 'A', aired: '2001-01-01' }], 'en-US', '2026-01-01');
		expect(show).toMatchObject({ name: 'Me', original_name: '私', in_production: false, number_of_episodes: 1 });
		expect(tvdbDetails({ data: { id: 3, name: 'Film', runtime: 90, first_release: { date: '1999-02-03' } } }, 'Movie', [], 'en-US', '2026-01-01')).toMatchObject({ title: 'Film', runtime: 90, release_date: '1999-02-03' });
	});
	it('reads Kitsu', () => {
		const item = { id: '7', attributes: { titles: { en: 'My Anime', en_jp: 'Boku no Anime', ja_jp: '僕' }, canonicalTitle: 'Boku no Anime', subtype: 'TV', startDate: '2020-01-05', endDate: '2020-01-19', status: 'finished', episodeCount: 3, episodeLength: 24, synopsis: 'About', nsfw: false, posterImage: { large: 'https://media.kitsu.app/a.jpg' } } };
		expect(readKitsuSearch({ data: [item, { ...item, attributes: { ...item.attributes, nsfw: true } }, { ...item, attributes: { ...item.attributes, subtype: 'music' } }] })).toMatchObject([{ title: 'My Anime', others: ['Boku no Anime', '僕'], year: '2020', type: 'Series', page: 'https://kitsu.app/anime/7' }]);
		const known = readKitsuEpisodes({ data: [{ attributes: { number: 1, canonicalTitle: 'One', airdate: '2020-01-05' } }, { attributes: { number: null } }] });
		const details = kitsuDetails({ data: item, included: [{ attributes: { title: 'Elf' } }, { attributes: { title: 'Fantasy' } }] }, known, 'en-US', '2026-01-01');
		expect(details).toMatchObject({ found_on: 'kitsu', number_of_episodes: 3, last_air_date: '2020-01-19', in_production: false, genres: [{ name: 'Animation' }, { name: 'Fantasy' }] });
		expect(details?.note_episodes?.get(1)?.map(({ name, airDate }) => [name, airDate])).toEqual([['One', '2020-01-05'], ['', ''], ['', '']]);
		expect(kitsuDetails({ data: { ...item, attributes: { ...item.attributes, subtype: 'movie' } } }, [], 'en-US', '2026-01-01')).toMatchObject({ title: 'My Anime', release_date: '2020-01-05', runtime: 24 });
	});
	it('reads AniList', () => {
		const item = { id: 8, format: 'TV', status: 'RELEASING', episodes: null, duration: 24, countryOfOrigin: 'JP', genres: ['Action', 'Sci-Fi'], title: { romaji: 'Boku no Anime', english: null, native: '僕' }, synonyms: ['MA'], description: 'A<br>B', startDate: { year: 2025, month: 12, day: 7 }, nextAiringEpisode: { episode: 5, airingAt: 1767528000 }, studios: { nodes: [{ name: 'Bones' }] } };
		expect(readAnilistSearch({ data: { Page: { media: [item, { ...item, format: 'MUSIC' }] } } })).toMatchObject([{ title: 'Boku no Anime', others: ['僕', 'MA'], year: '2025' }]);
		const details = anilistDetails({ data: { Media: item } }, 'en-US', '2026-01-01');
		expect(details).toMatchObject({ original_name: '僕', number_of_episodes: 5, last_air_date: null, next_episode_to_air: { episode_number: 5, air_date: '2026-01-04' }, production_companies: [{ name: 'Bones' }], genres: [{ name: 'Animation' }, { name: 'Action' }, { name: 'Science Fiction' }] });
		expect(anilistDetails({ data: { Media: null } }, 'en-US', '2026-01-01')).toBeNull();
	});
	it('does not let an episode that is not out be ticked', () => {
		expect(animeEpisodes(3, [], '', false).map(({ airDate }) => airDate)).toEqual([null, null, null]);
		expect(animeEpisodes(4, [], '2025-01-01', false, { number: 3, day: '2025-01-15' }).map(({ airDate }) => airDate)).toEqual(['2025-01-01', '', '2025-01-15', null]);
	});
	it('finds a title again from its page', () => {
		for (const [source, id] of [['cinemeta', 'tt1234567'], ['tvmaze', '5'], ['tvdb', '42'], ['kitsu', '7'], ['anilist', '8']] as const) expect(readPage(pageOf(source, 'Series', id))).toEqual({ source, id });
		expect(readPage('https://example.com/shows/5')).toBeNull();
		expect(readPage('')).toBeNull();
	});
	it('takes the text out of the page', () => {
		expect(plainText('<p>A</p><p>B &#233; &lt;c&gt;</p>')).toBe('A\nB é <c>');
	});
	it('survives settings changed by hand', () => {
		expect(cleanSources(['tvmaze', 'x', 'cinemeta', 'tvmaze'])).toEqual(['tvmaze', 'cinemeta']);
		expect(cleanSources([])).toEqual([]);
		expect(cleanSources(null)).toEqual(['cinemeta', 'tvmaze', 'tvdb', 'kitsu', 'anilist']);
	});
});

describe('the note of a title that TMDB does not have', () => {
	const details = mazeDetails(MAZE, 'en-US', '2026-01-01');
	if (!details) throw new Error('No details');
	const page = pageOf('tvmaze', 'Series', '5');
	it('says only what is known', () => {
		const note = elsewhereProperties('Series', details, page, { status: 'In Progress', rating: null, watched: [] }, 'en-US', 'US');
		expect(note).toMatchObject({ Title: 'My Show', found_on: page, imdb_id: 'tt1234567', season_episodes: 'S1 (2), S2 (1)', total_episodes: 3, episodes_seen: 0, in_production: 'Yes' });
		for (const name of ['TMDB ID', 'Avg vote', 'Popularity', 'trailer', 'belongs_to_collection']) expect(note).not.toHaveProperty(name);
		expect(elsewhereProperties('Series', details, page, { status: 'Complete', rating: 4, watched: [] }, 'en-US', 'US')).toMatchObject({ episodes_seen: 3, Rating: 4 });
	});
	it('has episodes to tick, also without a connection', () => {
		const show = detailsFromNote({ tmdbId: null, title: 'My Show', episodesTotal: 3, runtime: 24 }, showProgress(details), new Map());
		expect(show).toMatchObject({ id: 0, number_of_episodes: 3 });
	});
	it('forgets the other site once TMDB has it, and nothing of the user', () => {
		const changes = replaceChanges({ found_on: page, Rating: 4 }, media({ 'TMDB ID': null, tags: [DEFAULT_TAG], found_on: page }), { id: 9, title: 'Now' }, 'en-US', 'US');
		expect(changes).toMatchObject({ 'TMDB ID': 9 });
		expect('found_on' in changes && changes['found_on'] === undefined).toBe(true);
		expect(changes).not.toHaveProperty('Rating');
	});
});

describe('the search on other sites', () => {
	const onTmdb = (id: number, title: string, type: SearchResult['type'] = 'Series'): SearchResult => ({ id, type, title, year: '2008', posterPath: null, overview: '', genreIds: [], average: null, votes: 1 });
	const tmdb = { search: vi.fn(), findTitle: vi.fn(), candidates: vi.fn(), fromLink: vi.fn() };
	const get = vi.fn(), send = vi.fn(), load = vi.fn();
	let sources: Found['source'][] = ['cinemeta', 'tvmaze'];
	let hasTmdbKey = true;
	const client = () => new ElsewhereClient(get, send, { load }, tmdb as unknown as TmdbClient, { hasKey: () => false } as unknown as TvdbClient, () => ({ sources, hasTmdbKey, language: 'en-US' }));
	const answers = (table: Record<string, unknown>) => get.mockImplementation((url: string) => {
		const key = Object.keys(table).find(part => url.includes(part));
		const json = key ? table[key] : { metas: [] };
		return json instanceof Error ? Promise.reject(json) : Promise.resolve({ status: json === 429 ? 429 : 200, headers: {}, json });
	});
	const bad = { metas: [{ id: 'tt0903747', name: 'Breaking Bad', releaseInfo: '2008' }, { id: 'tt0000001', name: 'Sinful Sweets' }] };
	beforeEach(() => {
		vi.stubGlobal('window', globalThis);
		[tmdb.search, tmdb.findTitle, tmdb.candidates, tmdb.fromLink, get, send, load].forEach(mock => mock.mockReset());
		load.mockResolvedValue(new Map());
		tmdb.fromLink.mockResolvedValue(null);
		tmdb.search.mockResolvedValue([]);
		tmdb.candidates.mockResolvedValue([]);
		tmdb.findTitle.mockResolvedValue(null);
		sources = ['cinemeta', 'tvmaze'];
		hasTmdbKey = true;
	});

	it('comes back to the title of TMDB and stops there', async () => {
		answers({ 'catalog/series': bad });
		tmdb.findTitle.mockResolvedValue(onTmdb(1396, 'Breaking Bad'));
		const { results } = await client().search('Braking Bad');
		expect(results).toMatchObject([{ result: { id: 1396 }, found: { source: 'cinemeta' } }]);
		expect(get.mock.calls.some(([url]) => String(url).includes('tvmaze'))).toBe(false);
	});
	it('puts the one people know first', async () => {
		answers({ 'catalog/series': { metas: [1, 2].map(i => ({ id: `tt000000${i}`, name: 'Severance', releaseInfo: '2008' })) } });
		tmdb.findTitle.mockImplementation((id: string) => Promise.resolve({ ...onTmdb(Number(id.slice(-1)), 'Severance'), votes: id.endsWith('2') ? 3000 : 2 }));
		expect((await client().search('Sevrance')).results.map(({ result }) => result?.id)).toEqual([2, 1]);
	});
	it('goes on when what is found is already on the screen', async () => {
		answers({ 'catalog/series': bad, tvmaze: [{ show: MAZE }] });
		tmdb.findTitle.mockImplementation((id: string) => Promise.resolve(id === 'tt0903747' ? onTmdb(1396, 'Breaking Bad') : null));
		expect((await client().search('Braking Bad', ({ id }) => id !== 1396)).results).toMatchObject([{ result: null, found: { title: 'My Show' } }]);
	});
	it('keeps going when a site is down or refuses', async () => {
		answers({ cinemeta: new Error('down'), tvmaze: [{ show: MAZE }] });
		expect(await client().search('My Show')).toMatchObject({ hasFailed: false, results: [{ result: null, found: { source: 'tvmaze' } }] });
		answers({ cinemeta: 429, tvmaze: 429 });
		expect(await client().search('Another')).toEqual({ hasFailed: true, results: [] });
	});
	it('finds by its exact name what TMDB has without its number', async () => {
		answers({ tvmaze: [{ show: MAZE }] });
		tmdb.candidates.mockResolvedValue([{ id: 8, title: 'My Show', originalTitle: '', year: '2021', votes: 0, posterPath: null, isAnimated: false }]);
		expect((await client().search('My Show')).results).toMatchObject([{ result: { id: 8 } }]);
		tmdb.candidates.mockResolvedValue([{ id: 8, title: 'My Show', originalTitle: '', year: '1999', votes: 0, posterPath: null, isAnimated: false }]);
		expect((await client().search('My Show')).results).toMatchObject([{ result: null }]);
	});
	it('makes no note when TMDB itself has a problem', async () => {
		answers({ tvmaze: [{ show: MAZE }] });
		tmdb.findTitle.mockRejectedValue(new TmdbError('offline'));
		await expect(client().search('My Show')).rejects.toThrow();
	});
	it('gives what the site found under another name, when nothing is closer', async () => {
		answers({ tvmaze: [{ show: MAZE }] });
		tmdb.findTitle.mockResolvedValue(onTmdb(3, 'My Show'));
		expect((await client().search('Watashi no Bangumi')).results).toMatchObject([{ result: { id: 3 } }]);
	});
	it('asks TMDB again without the season first', async () => {
		tmdb.search.mockResolvedValue([onTmdb(1429, 'Attack on Titan')]);
		expect((await client().search('Attack on Titan Season 3')).results).toMatchObject([{ found: null, result: { id: 1429 } }]);
		expect(get).not.toHaveBeenCalled();
	});
	it('only asks the sites that are on', async () => {
		answers({});
		sources = ['tvmaze'];
		await client().search('Anything');
		expect(get.mock.calls.every(([url]) => String(url).startsWith('https://api.tvmaze.com/'))).toBe(true);
		sources = ['tvdb'];
		expect(client().sources()).toEqual([]);
		sources = ['cinemeta', 'tvmaze'];
		hasTmdbKey = false;
		expect(client().sources()).toEqual(['tvmaze']);
		sources = [];
		expect(await client().details('Series', 'https://www.tvmaze.com/shows/5')).toBeNull();
	});
	const anime = { data: { Page: { media: [{ id: 8, format: 'TV', title: { romaji: 'Boku no Anime 2nd Season', english: 'My Anime Season 2' }, startDate: { year: 2022 } }] } } };
	it('finds the show behind the season of an anime', async () => {
		sources = ['anilist'];
		send.mockResolvedValue({ status: 200, headers: {}, json: anime });
		load.mockResolvedValue(new Map([[8, { tv: 55, movie: null, imdb: '', season: 2, offset: 0 }]]));
		tmdb.fromLink.mockResolvedValue(onTmdb(55, 'My Anime'));
		expect((await client().search('My Animee Season 2')).results).toMatchObject([{ result: { id: 55 }, found: { source: 'anilist' } }]);
		expect(load).toHaveBeenCalledWith('anilist_id');
	});
	it('finds it by its name when the list does not know it or cannot be read', async () => {
		sources = ['anilist'];
		send.mockResolvedValue({ status: 200, headers: {}, json: anime });
		load.mockRejectedValue(new Error('offline'));
		tmdb.candidates.mockImplementation((name: string) => Promise.resolve(name === 'My Anime' ? [{ id: 55, title: name, originalTitle: '', year: '2018', votes: 5, posterPath: null, isAnimated: true }, { id: 56, title: name, originalTitle: '', year: '2018', votes: 5, posterPath: null, isAnimated: false }] : []));
		expect((await client().search('My Animee')).results).toMatchObject([{ result: { id: 55 } }]);
	});
	it('never links the note of one season to the whole show', async () => {
		load.mockResolvedValue(new Map([[8, { tv: 55, movie: null, imdb: '', season: 2, offset: 0 }]]));
		tmdb.fromLink.mockResolvedValue(onTmdb(55, 'My Anime'));
		const wanted = { type: 'Series' as const, title: 'Another name', year: '2022', imdbId: '', tvdbId: null, page: 'https://anilist.co/anime/8' };
		expect(await client().onTmdb(wanted, null, true)).toBeNull();
		expect(await client().onTmdb(wanted)).toMatchObject({ id: 55 });
	});
	it('asks the same thing once', async () => {
		answers({ 'shows/5': MAZE });
		const one = client();
		await one.details('Series', 'https://www.tvmaze.com/shows/5');
		expect(await one.details('Series', 'https://www.tvmaze.com/shows/5')).toMatchObject({ name: 'My Show' });
		expect(get).toHaveBeenCalledTimes(1);
	});
	it('reads the link of a title that TMDB does not know', async () => {
		answers({ 'meta/series/tt0903747': { meta: { id: 'tt0903747', name: 'Breaking Bad', releaseInfo: '2008' } } });
		expect((await client().search('', undefined, 'tt0903747')).results).toMatchObject([{ found: { title: 'Breaking Bad', type: 'Series' }, result: null }]);
	});
});
