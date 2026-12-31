import { describe, expect, it } from 'vitest';
import { keptChanges, readKept, splitRole, tmdbDetails } from '../src/modules/screen/domain/keptDetails';
import { textsToAdd } from '../src/modules/screen/domain/merge';
import { detailsFromNote, episodesBlock, readEpisodes, readSeasons, seasonsText, seasonsToRead, withoutEpisodes, writeEpisodes, type KnownEpisodes } from '../src/modules/screen/domain/noteShow';
import { tmdbProperties } from '../src/modules/screen/domain/properties';
import { onlyCounts } from '../src/modules/screen/domain/refreshPreview';
import type { Episode } from '../src/modules/screen/domain/episodes';

const episode = (season: number, number: number, name = '', airDate: string | null = null): Episode => ({ season, number, name, airDate, runtime: null, overview: '' });
const show = { tmdbId: 1429, title: 'Attack on Titan', episodesTotal: 37, runtime: 24 };
const name = (season: number) => season === 0 ? 'Specials' : `Season ${season}`;

describe('the number of episodes of each season', () => {
	it('is one line, the specials last', () => {
		const text = seasonsText([{ season_number: 0, episode_count: 8 }, { season_number: 2, episode_count: 12 }, { season_number: 1, episode_count: 25 }, { season_number: 3, episode_count: 0 }]);
		expect(text).toBe('S1 (25), S2 (12), S0 (8)');
		expect(readSeasons(text)).toEqual([{ season: 1, episodes: 25 }, { season: 2, episodes: 12 }, { season: 0, episodes: 8 }]);
		expect(seasonsText(undefined)).toBe('');
	});
	it('is read as people write it, and nothing is made up from the rest', () => {
		expect(readSeasons(['s1: 10', 'S 2 = 8'])).toEqual([{ season: 1, episodes: 10 }, { season: 2, episodes: 8 }]);
		expect([readSeasons(undefined), readSeasons('five seasons'), readSeasons(3), readSeasons('S1 (0)')]).toEqual([[], [], [], []]);
	});
	it('comes with a new show and its updates, never with a film', () => {
		const details = { id: 1, seasons: [{ season_number: 1, episode_count: 3 }] };
		expect(tmdbProperties('Series', details, 'en-US', 'US')).toMatchObject({ season_episodes: 'S1 (3)' });
		expect(tmdbProperties('Movie', details, 'en-US', 'US')).not.toHaveProperty('season_episodes');
		expect(onlyCounts({ season_episodes: 'S1 (3)', overview: 'x' })).toEqual({ season_episodes: 'S1 (3)' });
	});
});

describe('the block of episodes', () => {
	const known: KnownEpisodes = new Map([[0, [episode(0, 1, 'Extra')]], [1, [episode(1, 1, 'To You: #1 [[x]] *y*', '2013-04-07'), episode(1, 2)]]]);
	const block = writeEpisodes(known, 'Episodes', name);
	it('reads back what it wrote', () => {
		expect(block.split('\n')[0]).toBe('> [!episodes|seen-and-noted]- Episodes');
		expect(block).toContain('\\#1 \\[\\[x\\]\\]');
		expect(readEpisodes(`---\nTitle: x\n---\nMy text\n\n${block}\n\n> My quote`)).toEqual(new Map([[1, known.get(1)], [0, known.get(0)]]));
		expect(readEpisodes(block.replace(/\n/g, '\r\n'))).toEqual(readEpisodes(block));
	});
	it('leaves the text around it alone', () => {
		expect(withoutEpisodes(`Before\n\n${block}\n\nAfter`)).toBe('Before\n\n\n\nAfter');
		expect(episodesBlock('> [!episodes]- Mine\n> - S1E1')).toBe('');
		expect(writeEpisodes(new Map(), 'Episodes', name)).toBe('');
	});
	it('is not copied when two notes become one', () => {
		expect(textsToAdd('Mine', [`---\nTitle: x\n---\n${block}`, `Theirs\n\n${block}`])).toEqual(['Theirs']);
	});
	it('asks again only for what can have changed', () => {
		const seasons = [1, 2, 3, 4].map(number => ({ season_number: number, episode_count: 1 }));
		const old: KnownEpisodes = new Map([[1, [episode(1, 1, 'A', '2020-01-01')]], [2, [episode(2, 1, 'B', '2026-12-20')]], [3, [episode(3, 1, '', '2020-01-01')]]]);
		expect(seasonsToRead(seasons, old, '2026-12-01')).toEqual([2, 3, 4]);
		expect(seasonsToRead(seasons, old, '2026-12-01', true)).toEqual([1, 2, 3, 4]);
		expect(seasonsToRead([{ season_number: 5, episode_count: 0 }], old, '2026-12-01', true)).toEqual([]);
	});
});

describe('a show without TMDB', () => {
	it('has its seasons, and its episodes can be ticked', () => {
		const details = detailsFromNote(show, { season_episodes: 'S1 (25), S2 (12), S0 (2)', in_production: 'No', 'First Air Date': '2013-04-07' }, new Map());
		expect(details).toMatchObject({ id: 1429, number_of_episodes: 37, in_production: false });
		expect(details?.seasons).toHaveLength(3);
		expect(details?.note_episodes?.get(2)).toHaveLength(12);
		expect(details?.note_episodes?.get(2)?.[11]).toEqual({ ...episode(2, 12), airDate: '' });
	});
	it('gets names and dates from the block, and adds only what it misses', () => {
		const details = detailsFromNote(show, { season_episodes: 'S1 (3)' }, new Map([[1, [episode(1, 2, 'Two', '2013-04-14')]]]));
		expect(details?.note_episodes?.get(1)?.map(({ number, name }) => [number, name])).toEqual([[1, ''], [2, 'Two'], [3, '']]);
		// Numbered from somewhere else
		const far = detailsFromNote(show, { season_episodes: 'S1 (2)' }, new Map([[1, [episode(1, 60, 'A'), episode(1, 61, 'B')]]]));
		expect(far?.note_episodes?.get(1)?.map(({ number }) => number)).toEqual([60, 61]);
	});
	it('does without the line when the block or a single season is enough', () => {
		expect(detailsFromNote(show, {}, new Map([[1, [episode(1, 1, 'A')]]]))?.number_of_episodes).toBe(1);
		expect(detailsFromNote(show, { total_seasons: 1 }, new Map())?.number_of_episodes).toBe(37);
		expect(detailsFromNote(show, { total_seasons: 3 }, new Map())).toBeNull();
		// A title that TMDB does not have
		expect(detailsFromNote({ ...show, tmdbId: null }, { season_episodes: 'S1 (3)' }, new Map())).toMatchObject({ id: 0, number_of_episodes: 3 });
	});
});

describe('what TMDB says, kept in the note', () => {
	const details = { id: 1, tagline: 'T', backdrop_path: '/b.jpg', seasons: [{ season_number: 1, episode_count: 3 }], credits: { cast: [{ id: 1, name: 'Yuki Kaji', character: 'Eren Yeager (voice)' }, { id: 2, name: 'Nobody' }] } };
	it('has the roles only for who wants them', () => {
		expect(tmdbDetails(details, false)).toEqual({ tagline: 'T', banner: 'https://image.tmdb.org/t/p/original/b.jpg', seasons: 'S1 (3)' });
		expect(tmdbDetails(details, true).roles).toEqual(['Yuki Kaji: Eren Yeager']);
		expect([splitRole('Yuki Kaji: Eren: the titan'), splitRole('Yuki Kaji')]).toEqual([{ name: 'Yuki Kaji', role: 'Eren: the titan' }, { name: 'Yuki Kaji', role: '' }]);
	});
	it('follows the seasons, and leaves the rest until an update', () => {
		const note = { season_episodes: 'S1 (2)', tmdb_banner: 'https://x/a.jpg', cast_roles: ['A: B'] };
		expect(keptChanges(note, tmdbDetails(details, true))).toEqual({ tagline: 'T', season_episodes: 'S1 (3)' });
		expect(keptChanges(note, tmdbDetails(details, true), true)).toMatchObject({ tmdb_banner: 'https://image.tmdb.org/t/p/original/b.jpg', cast_roles: ['Yuki Kaji: Eren Yeager'] });
		expect(keptChanges({}, tmdbDetails({ id: 1 }, true))).toEqual({});
	});
	it('uses the banner of another plugin only when it is an address', () => {
		expect(readKept({ backdrop: 'https://x/a.jpg' }).banner).toBe('https://x/a.jpg');
		expect(keptChanges({ backdrop: 'https://x/a.jpg' }, { banner: 'https://y/b.jpg' })).toEqual({});
		expect(keptChanges({ backdrop: 'a.jpg' }, { banner: 'https://y/b.jpg' })).toEqual({ tmdb_banner: 'https://y/b.jpg' });
	});
});
