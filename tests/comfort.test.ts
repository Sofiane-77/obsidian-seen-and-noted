import { describe, expect, it, vi } from 'vitest';
import type { Episode } from '../src/modules/screen/domain/episodes';
import { newsSince, releaseNews } from '../src/modules/screen/domain/releaseNews';
import { plainWords } from '../src/modules/screen/domain/search';
import { isCopied, readSettingsFile, writeSettingsFile } from '../src/modules/screen/domain/settingsFile';
import { swipeStep } from '../src/modules/screen/domain/swipe';
import { episodesThatFit, filmsThatFit } from '../src/modules/screen/domain/timeTonight';
import { DEFAULT_SETTINGS } from '../src/modules/screen/settings';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const titled = (path: string, values: object = {}) => ({ ...media({ Type: 'Series', ...values } as never), path, title: path }) as ReturnType<typeof media>;
const episode = (season: number, number: number, airDate: string | null) => ({ season, number, airDate, name: '', runtime: 40, overview: '' }) as Episode;

describe('what came out', () => {
	const today = '2026-12-31';
	const show = titled('Show', { Status: 'In Progress' });
	const wanted = titled('Wanted', { Status: 'Watchlist' });
	const film = titled('Film', { Type: 'Movie', Status: 'Watchlist' });
	const news = (releases: { media: typeof show; date: string; episodes: Episode[] }[], waiting: { media: typeof show; next: Episode }[] = [], since = '2026-12-30') =>
		releaseNews(releases, waiting, since, today).map(({ media: { path }, what }) => `${path} ${what}`.trim());
	it('is told once', () => {
		expect(news([{ media: show, date: today, episodes: [episode(1, 4, today), episode(1, 5, today)] }, { media: film, date: today, episodes: [] }])).toEqual(['Show S1E4-5', 'Film']);
		expect(news([{ media: show, date: '2026-12-30', episodes: [episode(1, 3, '2026-12-30')] }, { media: film, date: '2027-01-01', episodes: [] }])).toEqual([]);
	});
	it('covers the days Obsidian was closed', () => {
		const dates = [{ media: show, date: '2026-12-28', episodes: [episode(1, 3, '2026-12-28')] }, { media: show, date: today, episodes: [episode(1, 4, today)] }];
		expect(news(dates, [], '2026-12-27')).toEqual(['Show S1E3-4']);
	});
	it('covers the last episode of a season, not the ones left behind', () => {
		expect(news([], [{ media: show, next: episode(2, 10, today) }])).toEqual(['Show S2E10']);
		expect(news([], [{ media: show, next: episode(2, 1, '2026-01-10') }])).toEqual([]);
		expect(news([{ media: show, date: today, episodes: [episode(2, 10, today)] }], [{ media: show, next: episode(2, 10, today) }])).toEqual(['Show S2E10']);
	});
	it('leaves out episode 5 of a show not started', () => {
		expect(news([{ media: wanted, date: today, episodes: [episode(1, 5, today)] }])).toEqual([]);
		expect(news([{ media: wanted, date: today, episodes: [episode(1, 1, today)] }])).toEqual(['Wanted S1E1']);
	});
	it.each([[null, '2026-12-30'], ['', '2026-12-30'], [42, '2026-12-30'], ['2026-12-29', '2026-12-29'], ['2026-06-01', '2026-12-24'], ['2027-02-01', '2026-12-30'], [today, today]])('since %j', (last, since) => expect(newsSince(last, today)).toBe(since));
});

describe('the time there is', () => {
	const film = (title: string, runtime: number | null, score: number) => ({ title, runtime, score });
	it('finds the films that fit', () => {
		const films = [film('long', 170, 5), film('short', 80, 3), film('exact', 90, 3), film('best', 60, 4), film('unknown', null, 5), film('zero', 0, 5)];
		expect(filmsThatFit(films, 90).map(({ title }) => title)).toEqual(['best', 'exact', 'short']);
	});
	it.each([[50, 8, 90, { count: 1, minutes: 50 }], [30, 8, 90, { count: 3, minutes: 90 }], [30, 2, 90, { count: 2, minutes: 60 }], [10, 99, 180, { count: 6, minutes: 60 }], [60, 3, 45, null], [null, 3, 45, null], [30, 0, 45, null]])('%j min, %i left, %i min', (runtime, left, minutes, fit) => expect(episodesThatFit(runtime, left, minutes)).toEqual(fit));
});

describe('a title that is not there', () => {
	it.each([['dune', 'dune'], ['  dune   2 ', 'dune 2'], ['dune genre:drama year:>2010 -old', 'dune'], ['"the odyssey"', 'the odyssey'], ['titre:dune', 'dune'], ['Re:Zero', 'Re:Zero'], ['genre:drama', ''], ['heat|dune', ''], ['dune year:', 'dune'], ['-', '']])('%j', (query, words) => expect(plainWords(query)).toBe(words));
});

describe('a finger on a sheet', () => {
	it.each([[-120, 10, 200, 1], [120, -20, 200, -1], [-40, 0, 200, null], [-120, 90, 200, null], [-120, 0, 1500, null], [0, 300, 200, null]])('%i, %i in %i ms', (dx, dy, time, step) => expect(swipeStep({ dx, dy, time })).toBe(step));
});

describe('settings in a file', () => {
	const mine = {
		...DEFAULT_SETTINGS, apiKey: 'SECRET-1', omdbKey: 'SECRET-2', dogDieKey: 'SECRET-3', jellyfinToken: 'SECRET-4', stremioToken: 'SECRET-5', nuvioToken: 'SECRET-6',
		jellyfin: { server: 'SECRET-7' }, nuvio: { email: 'SECRET-8' }, folder: 'Movies', posterWidth: 200, hiddenFeatures: ['games'], platforms: ['Arte'],
		views: [{ name: 'Horror' }], customTheme: { id: 'custom' }, statusNames: { Incomplete: 'Enough' },
	} as unknown as typeof DEFAULT_SETTINGS;
	const file = writeSettingsFile(mine, DEFAULT_SETTINGS);
	const read = (settings: object) => readSettingsFile(JSON.stringify({ kind: 'seen-and-noted-settings', settings }), DEFAULT_SETTINGS, { sort: ['title', 'watched'] });
	it('has no key, no account and nothing of the vault', () => {
		expect(file).not.toContain('SECRET');
		expect(file).not.toContain('Movies');
		for (const name of Object.keys(DEFAULT_SETTINGS).filter(name => /key|token|jellyfin|nuvio|folder/i.test(name))) expect([name, isCopied(name)]).toEqual([name, false]);
		expect(isCopied('someNewKey')).toBe(false);
	});
	it('comes back the same', () => {
		const back = readSettingsFile(`\uFEFF${file}`, DEFAULT_SETTINGS);
		expect(back).toMatchObject({ posterWidth: 200, hiddenFeatures: ['games'], platforms: ['Arte'], views: [{ name: 'Horror' }], customTheme: { id: 'custom' }, statusNames: { Incomplete: 'Enough' }, releaseAlerts: false });
		expect(Object.keys(back ?? {}).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).filter(isCopied).sort());
	});
	it.each(['', 'hello', '[]', 'null', '{}', '{"kind":"other","settings":{}}', '{"kind":"seen-and-noted-settings"}', '{"kind":"seen-and-noted-settings","settings":[]}'])('refuses %j', text => expect(readSettingsFile(text, DEFAULT_SETTINGS)).toBeNull());
	it('keeps only what makes sense', () => {
		expect(read({ posterWidth: '200', descending: 'yes', platforms: [null], hiddenFeatures: 'all', views: ['x'], ownStatuses: [{ name: 3 }], sort: 'zzz', calendar: { films: 'no' }, statusNames: [], unknown: 1, constructor: 1, apiKey: 'x', folder: 'x' })).toEqual({});
		expect(read({ posterWidth: 180, sort: 'title', ownFeatures: null, calendar: { films: false } })).toEqual({ posterWidth: 180, sort: 'title', ownFeatures: null, calendar: { films: false, episodes: true, reminder: 'none' } });
	});
});
