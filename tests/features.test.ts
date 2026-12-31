import { describe, expect, it } from 'vitest';
import { countSeen, formatSeen, hasAired, nextEpisode, parseSeen, readSeen, showStatus, withEpisodes, type Episode } from '../src/modules/screen/domain/episodes';
import { computeStats, viewingYears } from '../src/modules/screen/domain/stats';
import { rate, tasteOf } from '../src/modules/screen/domain/taste';
import { parseViewings, viewingProperties } from '../src/modules/screen/domain/viewings';
import { media } from './helpers';

describe('viewings', () => {
	const frontmatter = { watched: ['2026-05-01', '2024-01-02'], watch_notes: ['2026-05-01 · 4.5/5 · Revu · avec Paul', '2020-01-01 · 3/5', 'nonsense', 3] };
	it('reads ratings and comments, dates decide', () => {
		expect(parseViewings(frontmatter)).toEqual([
			{ date: '2024-01-02', rating: null, comment: '' },
			{ date: '2026-05-01', rating: 4.5, comment: 'Revu · avec Paul' },
		]);
	});
	it.each([[4.5, ''], [null, 'Bof'], [3, 'a\nb: "c"']])('round-trips %s %s', (rating, comment) => {
		const viewings = [{ date: '2026-05-01', rating, comment }];
		expect(parseViewings(viewingProperties(viewings, {}))).toEqual([{ date: '2026-05-01', rating, comment }]);
	});
	it('adds no property that is not needed', () => {
		expect(viewingProperties([{ date: '2026-05-01', rating: null, comment: '' }], {})).toEqual({ watched: ['2026-05-01'] });
		expect(viewingProperties([], frontmatter)).toEqual({ watched: [], watch_notes: [] });
	});
});

describe('episodes', () => {
	it('keeps compact ranges', () => {
		expect(formatSeen(parseSeen(['S2E3', 'S1E1-3', 'S1E4', 'S1E8', 'x']))).toEqual(['S1E1-4', 'S1E8', 'S2E3']);
		expect(formatSeen(withEpisodes(parseSeen(['S1E1-3']), [{ season: 1, number: 2 }], false))).toEqual(['S1E1', 'S1E3']);
	});
	it('does not count specials and survives absurd ranges', () => {
		expect(countSeen(parseSeen(['S0E1-5', 'S1E1-3']))).toBe(3);
		expect(countSeen(parseSeen(['S1E1-999999999']))).toBe(5000);
	});
	it('takes over the count of the older plugin', () => {
		const seasons = [{ season: 0, episodes: 3 }, { season: 1, episodes: 10 }, { season: 2, episodes: 8 }];
		expect(formatSeen(readSeen({ episodes_seen: 12 }, seasons))).toEqual(['S1E1-10', 'S2E1-2']);
		// An empty list beside a count must not start the show again from zero
		expect(formatSeen(readSeen({ episodes_seen: 12, seen_episodes: [] }, seasons))).toEqual(['S1E1-10', 'S2E1-2']);
		expect(formatSeen(readSeen({ episodes_seen: 0, seen_episodes: [] }, seasons))).toEqual([]);
		expect(formatSeen(readSeen({ episodes_seen: 12, seen_episodes: ['S1E1'] }, seasons))).toEqual(['S1E1']);
	});
	it('finds the next one, also in shows numbered through seasons', () => {
		const list = [[1, 1], [1, 2], [2, 3], [0, 1]].map(([season, number]) => ({ season, number, name: '', airDate: '2020-01-01', runtime: null, overview: '' }) as Episode);
		expect(nextEpisode(list, parseSeen(['S1E1-2']))).toMatchObject({ season: 2, number: 3 });
		expect(nextEpisode(list, parseSeen(['S1E1-2', 'S2E3']))).toBeNull();
	});
	it('has aired on the day itself, never without a date', () => {
		expect(hasAired({ airDate: '2026-12-24' }, '2026-12-24')).toBe(true);
		expect(hasAired({ airDate: null }, '2026-12-24')).toBe(false);
	});
	it.each([['Watchlist', 1, 10, true, 'In Progress'], ['In Progress', 10, 10, true, 'Complete'], ['In Progress', 10, 10, false, 'In Progress'],
		['Complete', 10, 12, false, 'In Progress'], ['Complete', 0, 10, true, 'Watchlist'], ['Incomplete', 0, 10, true, 'Incomplete']])('%s %i/%i', (current, seen, aired, ended, expected) => {
		expect(showStatus(current, seen, aired - seen, aired, ended)).toBe(expected);
	});
});

describe('stats', () => {
	const items = [
		media({ watched: ['2025-05-01', '2026-05-02'], Duration: '100 minutes', Rating: 5, 'Avg vote': 6, Genre: 'Drama', release_date: '1995-01-01' }),
		media({ Title: 'B', Duration: '60 minutes', Rating: 3, Genre: 'Drama, Crime' }),
		media({ Title: 'C', Status: 'Watchlist', Duration: '500 minutes' }),
		media({ Title: 'D', Type: 'Series', Status: 'In Progress', episodes_seen: 10, episode_runtime: 30 }),
	];
	it('counts rewatches and undated films, not the watchlist', () => {
		expect(computeStats(items, null)).toMatchObject({ movies: 2, shows: 1, viewings: 2, minutes: 100 * 2 + 60 + 300, average: 4 });
	});
	it('limits a year to its viewings', () => {
		const stats = computeStats(items, 2026);
		expect(stats).toMatchObject({ movies: 1, viewings: 1, minutes: 100 });
		expect(stats.months[4]).toBe(1);
		expect(viewingYears(items)).toEqual([2026, 2025]);
	});
	it('ranks and compares', () => {
		const stats = computeStats(items, null);
		expect(stats.genres[0]).toEqual({ name: 'Drama', count: 2, average: 4 });
		expect(stats.surprises[0]?.gap).toBe(4);
	});
	it('works with an empty library', () => {
		expect(computeStats([], null)).toMatchObject({ movies: 0, average: null, genres: [] });
	});
});

describe('taste', () => {
	const items = [
		media({ Rating: 5, Genre: 'Crime', Director: 'Michael Mann', Cast: 'Al Pacino' }), media({ Rating: 5, Genre: 'Crime', Director: 'Michael Mann' }),
		media({ Rating: 2, Genre: 'Horror', Director: 'X' }), media({ Rating: 2, Genre: 'Horror' }),
	];
	const candidate = { genres: ['Policier'], directors: ['Michael Mann'], cast: [], average: 7, similarTo: ['Heat'] };
	const key = (name: string) => ({ Policier: '80', Crime: '80', Horreur: '27', Horror: '27' }[name] ?? name);
	it('prefers what the user likes, whatever the language of genres', () => {
		const taste = tasteOf(items, key);
		const liked = rate(candidate, taste, key);
		const other = rate({ ...candidate, genres: ['Horreur'], directors: [], similarTo: [] }, taste, key);
		expect(liked.score).toBeGreaterThan(other.score);
		expect(liked.reasons).toEqual([{ kind: 'director', name: 'Michael Mann' }, { kind: 'similar', name: 'Heat' }]);
		expect(other.reasons).toEqual([]);
	});
	it('still tells good ideas apart near the top', () => {
		const fans = tasteOf([...items.slice(0, 2), media({ Rating: 4.5 })]);
		const score = (average: number) => rate({ ...candidate, average }, fans).score;
		expect(score(9)).toBeGreaterThan(score(8));
		expect(score(9)).toBeLessThan(5);
	});
	it('stays between 0.5 and 5, even without ratings', () => {
		const { score } = rate({ ...candidate, average: 10 }, tasteOf([]));
		expect(score).toBeLessThanOrEqual(5);
	});
});
