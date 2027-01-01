import { describe, expect, it, vi } from 'vitest';
import { discoverParams, fits, isEmptySearch, NO_ALIKE, sameSearch, saveSearch, withSeed, wishesOf, withWish } from '../src/modules/screen/domain/alike';
import { changeEpisodeDate, currentDates, newEpisodeDates } from '../src/modules/screen/domain/episodeDates';
import { formatSeen } from '../src/modules/screen/domain/episodes';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { mentionsIn, plainText, saysSomething } from '../src/modules/screen/domain/mentions';
import { formatQuote, placeQuote } from '../src/modules/screen/domain/quote';
import { boxOffice, releaseDays } from '../src/modules/screen/domain/releases';
import { restartProperties } from '../src/modules/screen/domain/restart';
import { countEarlier, everSeen, formatRun, onlyNew, parseRun, readRuns, runsEnd } from '../src/modules/screen/domain/runs';
import { sortMedia } from '../src/modules/screen/domain/sort';
import { titleLink, titleOfLink } from '../src/modules/screen/domain/titleLink';
import { tonightPicks, withShown, type ShownTonight } from '../src/modules/screen/domain/tonight';
import { isOwnRole } from '../src/modules/screen/providers/tmdb';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en', requestUrl: () => {} }));

describe('watching a show again', () => {
	const seasons = [{ season: 1, episodes: 3 }];
	const first: Frontmatter = { seen_episodes: ['S1E1-3'], episode_dates: ['2025-01-03 · S1E1-2', '2025-01-05 · S1E3'], Rating: 4.5, Status: 'Complete' };
	const again = { ...first, ...restartProperties(first, seasons) };

	it('reads what it writes', () => {
		for (const line of ['2025-01-03 → 2025-03-02 · S1E1-10, S2E1-8 · 4.5/5', '2025-01-03 · S1E1', 'S1E1-3']) {
			const run = parseRun(line);
			expect(run && formatRun(run)).toBe(line);
		}
		for (const line of ['', 'hello', 12, null, '2025-01-03']) expect(parseRun(line)).toBeNull();
	});
	it('keeps the first time and starts from zero', () => {
		expect(again).toMatchObject({ seen_episodes: [], episodes_seen: 0, Status: 'In Progress', Rating: 4.5, episode_dates: first['episode_dates'] });
		expect(readRuns(again)).toHaveLength(1);
		expect(readRuns(again)[0]).toMatchObject({ from: '2025-01-03', to: '2025-01-05', rating: 4.5 });
		expect(countEarlier(again)).toBe(3);
		expect(runsEnd(again)).toBe('2025-01-05');
		expect(formatSeen(everSeen(again))).toEqual(['S1E1-3']);
		expect(currentDates(again).size).toBe(0);
		expect(restartProperties(again, seasons)).toEqual({});
	});
	it('does not take the first time for the second one in an import', () => {
		const old = { season: 1, number: 1, dates: ['2025-01-03'] };
		expect(onlyNew(again, [old, { season: 1, number: 2, dates: ['2026-02-01'] }, { season: 2, number: 1 }])).toEqual([{ season: 1, number: 2, dates: ['2026-02-01'] }, { season: 2, number: 1 }]);
		expect(onlyNew(first, [old])).toEqual([old]);
		expect(newEpisodeDates(again, onlyNew(again, [old]))).toHaveLength(0);
	});
	it('leaves the old dates alone when a new one changes', () => {
		const changed = JSON.stringify(changeEpisodeDate({ ...again, seen_episodes: ['S1E1'], episode_dates: [...first['episode_dates'] as string[], '2026-02-01 · S1E1'] }, { season: 1, number: 1 }, '2026-02-03'));
		expect(changed).toContain('2025-01-03');
		expect(changed).toContain('2026-02-03');
		expect(changed).not.toContain('2026-02-01');
	});
});

describe('three titles for tonight', () => {
	const items = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, score: 3 + (i % 5) * 0.2, runtime: 100, genres: [`g${i % 4}`], waited: i * 20, planned: null as string | null }));
	it('stays the same all day and changes the next one', () => {
		let shown: ShownTonight[] = [];
		const seen: string[] = [];
		for (const day of ['2026-03-02', '2026-03-03', '2026-03-04']) {
			const picks = tonightPicks(items, day, shown).map(({ id }) => id);
			expect(picks).toHaveLength(3);
			shown = withShown(shown, day, picks);
			expect(tonightPicks(items, day, shown).map(({ id }) => id)).toEqual(picks);
			seen.push(...picks);
		}
		expect(new Set(seen).size).toBe(9);
	});
	it('has nothing to choose in three titles and puts the planned one first', () => {
		expect(tonightPicks(items.slice(0, 3), '2026-03-02', [])).toEqual([]);
		const planned = items.map(item => item.id === 't0' ? { ...item, planned: '2026-03-02' } : item);
		expect(tonightPicks(planned, '2026-03-02', [{ date: '2026-03-01', ids: ['t0'] }])[0]?.id).toBe('t0');
	});
});

describe('something like…', () => {
	const heat = { type: 'Movie' as const, id: 949, title: 'Heat' };
	it('keeps the wishes possible together', () => {
		expect(withWish({ ...NO_ALIKE, without: 27 }, 'genre', 27)).toMatchObject({ genre: 27, without: 0 });
		expect(withWish({ ...NO_ALIKE, genre: 27 }, 'type', 'Series')).toMatchObject({ genre: 0, type: 'Series' });
		expect(isEmptySearch({ ...NO_ALIKE, type: 'Movie' })).toBe(true);
		expect(wishesOf({ ...NO_ALIKE, decade: 1990, average: 7 })).toEqual(['decade', 'average']);
	});
	it('keeps each search once, whatever the order of the titles', () => {
		const alien = { type: 'Movie' as const, id: 348, title: 'Alien' };
		const a = withSeed(withSeed(NO_ALIKE, heat), alien);
		const b = withSeed(withSeed(NO_ALIKE, alien), heat);
		expect(sameSearch(a, b)).toBe(true);
		expect(saveSearch([a], b)).toHaveLength(1);
		expect(withSeed(a, heat).seeds).toHaveLength(2);
	});
	it('filters and asks TMDB for the same thing', () => {
		const search = { ...NO_ALIKE, genre: 878, without: 27, decade: 1990, runtime: 120, average: 7 };
		const title = { type: 'Movie' as const, year: '1995', genreIds: [878], average: 7.2 };
		expect(fits(title, search)).toBe(true);
		expect(fits({ ...title, year: '2001' }, search)).toBe(false);
		expect(fits({ ...title, genreIds: [878, 27] }, search)).toBe(false);
		expect(fits({ ...title, average: null }, search)).toBe(false);
		expect(discoverParams('Movie', search)).toMatchObject({ with_genres: '878', without_genres: '27', 'primary_release_date.gte': '1990-01-01', 'primary_release_date.lte': '1999-12-31', 'with_runtime.lte': '119', 'vote_average.gte': '7' });
		expect(discoverParams('Series', search)).toMatchObject({ with_genres: '10765' });
		expect(discoverParams('Series', { ...NO_ALIKE, genre: 27 })).toBeNull();
	});
});

describe('quotes, links and mentions', () => {
	it('writes a quote where the cursor is', () => {
		expect(formatQuote('Hi', '[[Heat]], 1995', 'block', ['“', '”'])).toBe('> Hi\n>\n> — [[Heat]], 1995');
		expect(formatQuote('Hi', '[[Heat]]', 'callout', ['“', '”'])).toMatch(/^> \[!quote\]\n> Hi/);
		expect(formatQuote('Hi', '[[Heat]]', 'inline', ['“', '”'])).toBe('“Hi” ([[Heat]])');
		expect(placeQuote('> Hi', 'block', 'As he says', 'and more')).toBe('\n\n> Hi\n\n');
		expect(placeQuote('“Hi”', 'inline', 'He says', '')).toBe(' “Hi”');
	});
	it('makes links it can read', () => {
		expect(titleLink('seen-and-noted', 'Series', 1396, 'Breaking [Bad]')).toBe('[Breaking \\[Bad\\]](obsidian://seen-and-noted?open=tv-1396)');
		expect(titleOfLink('movie-949')).toEqual({ type: 'Movie', id: 949 });
		for (const text of [undefined, '', 'movie-0', 'movie-', 'x-9', 'movie-9; rm']) expect(titleOfLink(text)).toBeNull();
	});
	it('takes the paragraph or the part around a link, not a bare list of titles', () => {
		expect(saysSomething('- [[Heat]] ★★★★')).toBe(false);
		expect(plainText('> **Loved** [[Films/Heat|Heat]] ==a lot==')).toBe('Loved Heat a lot');
		const text = '# Day\n\n- [[Heat]] ★★★\n- Seen [[Heat]] with my brother again\n\n## [[Heat]]\nThe coffee scene is great.\n\n## Other\nNo';
		const found = mentionsIn(text, [2, 3, 5].map(line => ({ line })), [{ line: 0, level: 1 }, { line: 5, level: 2 }, { line: 8, level: 2 }], [{ start: 2, end: 3 }]);
		expect(found.map(({ line }) => line)).toEqual([3, 5]);
		expect(found[1]?.text).toBe('The coffee scene is great.');
	});
});

describe('more about a title', () => {
	it('has the first day of each release of the country', () => {
		const details = { release_dates: { results: [{ iso_3166_1: 'FR', release_dates: [{ type: 1, release_date: '1995-12-01' }, { type: 3, release_date: '1996-02-21T00:00:00.000Z' }, { type: 5, release_date: '2000-01-01' }] }] } };
		expect(releaseDays(details, 'FR')).toEqual([{ kind: 'cinema', date: '1996-02-21' }, { kind: 'disc', date: '2000-01-01' }]);
		expect(releaseDays(details, 'DE')).toEqual([]);
	});
	it('ignores amounts that make no sense', () => {
		expect(boxOffice({ budget: 60_000_000, revenue: 180_000_000 })).toEqual({ budget: 60_000_000, revenue: 180_000_000, times: 3 });
		expect(boxOffice({ budget: 60, revenue: 180_000_000 })).toMatchObject({ budget: null, times: null });
		expect(boxOffice({ budget: 0 })).toBeNull();
	});
	it('knows an appearance from a part', () => {
		for (const role of ['Self', 'Self - Guest', 'Himself (archive footage)', 'herself']) expect(isOwnRole(role)).toBe(true);
		for (const role of ['Neil McCauley', 'Selfridge', 'Selfish Man', '', undefined]) expect(isOwnRole(role)).toBe(false);
	});
	it('sorts by the day a note was made', () => {
		const items = ['a.md', 'b.md', 'c.md'].map(path => media({ Title: path }, path));
		const days: Record<string, number | null> = { 'a.md': 5, 'b.md': null, 'c.md': 9 };
		expect(sortMedia(items, 'added', true, ({ path }) => days[path] ?? null).map(({ path }) => path)).toEqual(['c.md', 'a.md', 'b.md']);
	});
});
