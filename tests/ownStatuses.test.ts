import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showStatus } from '../src/modules/screen/domain/episodes';
import { fullExport } from '../src/modules/screen/domain/export';
import { importChanges, namedStatus, readImport } from '../src/modules/screen/domain/imports';
import { mergeTitles, newTitle } from '../src/modules/screen/domain/importedTitle';
import { isKnownStatus, keepOwn, meaningOf, menuStatuses, parseMedia, shownStatuses, useOwnStatuses, type OwnStatus } from '../src/modules/screen/domain/media';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { handProgress } from '../src/modules/screen/domain/properties';
import { restartProperties } from '../src/modules/screen/domain/restart';
import { groupMedia } from '../src/modules/screen/domain/libraryView';
import { simklFile } from '../src/modules/screen/domain/siteExports';
import { isFinished, startOnStatus } from '../src/modules/screen/domain/started';
import { isSeen } from '../src/modules/screen/domain/stats';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const OWN: OwnStatus[] = [
	{ name: 'This summer', as: 'Watchlist', type: '' }, { name: 'With Sam', as: 'In Progress', type: 'Series' }, { name: 'Classics', as: 'Watched', type: '' }, { name: 'Later', as: 'Paused', type: 'Series' },
];
beforeEach(() => useOwnStatuses(() => OWN));
afterEach(() => useOwnStatuses(() => []));

const read = (type: string, status: string, more = {}) => parseMedia('T.md', { Type: type, Title: 'T', 'TMDB ID': 1, Status: status, ...more })!;

describe('statuses added by the user', () => {
	it('have a meaning and keep their words', () => {
		expect(read('Movie', 'This summer')).toMatchObject({ status: 'Watchlist', statusText: 'This summer' });
		expect(read('Movie', 'Classics')).toMatchObject({ status: 'Watched', statusText: 'Classics' });
		expect(read('Series', 'Classics')).toMatchObject({ status: 'Complete', statusText: 'Classics' });
		expect(read('Movie', 'classics ')).toMatchObject({ status: 'Watched', statusText: 'classics' });
		expect(read('Movie', 'Lent')).toMatchObject({ status: 'Lent', statusText: 'Lent' });
		expect(isSeen(read('Movie', 'Classics'))).toBe(true);
	});

	it('never take the place of ours and ignore what is broken', () => {
		useOwnStatuses(() => [{ name: 'Watched', as: 'Paused', type: '' }, { name: 'Odd', as: 'Nothing', type: '' }, { name: '', as: 'Paused', type: '' }]);
		expect([meaningOf('Watched'), meaningOf('Odd'), meaningOf('')]).toEqual(['Watched', 'Odd', '']);
		expect(isKnownStatus('Odd')).toBe(false);
	});

	it('come after the one they stand for, for their type, unless hidden', () => {
		expect(shownStatuses([])).toEqual(['Watched', 'Classics', 'Watchlist', 'This summer', 'In Progress', 'With Sam', 'Paused', 'Later', 'Complete', 'Incomplete']);
		expect(menuStatuses([], { type: 'Movie', statusText: 'Watched' })).toEqual(['Watched', 'Classics', 'Watchlist', 'This summer', 'In Progress', 'Incomplete']);
		expect(shownStatuses(['Classics'], undefined, 'Movie')).not.toContain('Classics');
		expect(shownStatuses(['Classics'], 'Classics', 'Movie')).toContain('Classics');
		expect(shownStatuses([], 'With Sam', 'Movie')).toContain('With Sam');
		expect(shownStatuses([], undefined, 'Movie')).toEqual(['Watched', 'Classics', 'Watchlist', 'This summer', 'In Progress', 'Paused', 'Incomplete']);
	});

	it('stay while episodes are ticked, until they say something else', () => {
		expect(showStatus('With Sam', 3, 7, 10, false)).toBe('With Sam');
		expect(showStatus('This summer', 1, 9, 10, false)).toBe('In Progress');
		expect(showStatus('With Sam', 10, 0, 10, true)).toBe('Complete');
		expect(showStatus('Classics', 10, 0, 10, true)).toBe('Classics');
		expect(showStatus('Classics', 10, 2, 12, false)).toBe('In Progress');
		expect(showStatus('With Sam', 0, 10, 10, false)).toBe('Watchlist');
		expect(showStatus('This summer', 0, 10, 10, false)).toBe('This summer');
		expect(handProgress({ statusText: 'With Sam', episodesTotal: 6 }, 2).Status).toBe('With Sam');
		expect(handProgress({ statusText: 'This summer', episodesTotal: 6 }, 2).Status).toBe('In Progress');
		expect(restartProperties({ Status: 'Classics', seen_episodes: ['S1E1', 'S1E2'] }, [{ season: 1, episodes: 2 }]).Status).toBe('In Progress');
		expect(keepOwn('Watchlist', 'Watched')).toBe('Watched');
	});

	it('start and finish a movie', () => {
		useOwnStatuses(() => [{ name: 'On the train', as: 'In Progress', type: '' }, ...OWN]);
		expect(startOnStatus({}, 'On the train', '2026-01-02', true)).toEqual({ started: '2026-01-02' });
		expect(isFinished({ started: '2026-01-01' }, 'On the train', 'Classics', '2026-01-02')).toBe(true);
	});

	it('merge without losing their words', () => {
		const status = (kept: string, other: string) => {
			const { changes, differs } = mergeProperties({ Type: 'Movie', Status: kept }, { Type: 'Movie', Status: other });
			return [changes.Status ?? kept, differs.some(({ name }) => name === 'Status')];
		};
		expect(status('This summer', 'Watchlist')).toEqual(['This summer', false]);
		expect(status('Watchlist', 'This summer')).toEqual(['This summer', false]);
		expect(status('This summer', 'Watched')[0]).toBe('Watched');
		expect(status('Classics', 'Watched')[0]).toBe('Classics');
		expect(status('Watched', 'Watchlist')).toEqual(['Watched', false]);
	});

	it('group on their own and go to other sites with their meaning', () => {
		const items = [read('Movie', 'This summer'), read('Movie', 'Watchlist')];
		expect(groupMedia(items, 'status').map(({ value }) => value)).toEqual(['This summer', 'Watchlist']);
		expect(simklFile([{ media: read('Movie', 'This summer'), viewings: [], seen: new Map(), episodeDates: new Map() } as never])).toContain('plan to watch');
	});

	it('come back from the export', () => {
		const titles = [read('Movie', 'This summer'), read('Series', 'Classics', { 'TMDB ID': 2 }), read('Movie', 'Watched', { 'TMDB ID': 3 })].map(media => ({ media, viewings: [], name: 'T' }));
		const text = fullExport(titles as never);
		expect(text.split('\n')[0]).toContain('Own status');
		expect(fullExport(titles.slice(2) as never)).not.toContain('Own status');
		const back = readImport([{ name: 'export.csv', text }]).titles;
		expect(back.map(({ status, ownStatus }) => [status, ownStatus])).toEqual([['Watchlist', 'This summer'], ['Complete', 'Classics'], ['Watched', undefined]]);
		// In a vault without them, the meaning is there and the words are kept
		useOwnStatuses(() => []);
		const [first, second] = readImport([{ name: 'export.csv', text }]).titles;
		expect(first).toMatchObject({ status: 'Watchlist', isWatched: false });
		expect(second).toMatchObject({ status: 'Complete', isWatched: true });
		expect(JSON.stringify(first!.extras)).toContain('This summer');
	});

	it('are read in a file of the user', () => {
		const [title] = readImport([{ name: 'my.csv', text: 'Title,Type,Year,Status\nFargo,tv,2014,with sam' }]).titles;
		expect(title).toMatchObject({ status: 'In Progress', ownStatus: 'With Sam' });
		expect(importChanges({}, 'Series', title!).Status).toBe('With Sam');
		expect(importChanges({ Status: 'This summer' }, 'Series', title!).Status).toBe('With Sam');
		expect(importChanges({ Status: 'Classics' }, 'Series', title!)).toEqual({});
	});

	it('are not taken from the user by an import', () => {
		const toWatch = newTitle({ title: 'T', status: 'Watchlist' });
		expect(importChanges({ Status: 'This summer' }, 'Movie', toWatch)).toEqual({});
		expect(importChanges({ Status: 'This summer' }, 'Movie', newTitle({ title: 'T', status: 'Watched', isWatched: true })).Status).toBe('Watched');
		const joined = mergeTitles(newTitle({ status: 'Watchlist', ownStatus: 'This summer' }), newTitle({ status: 'Watched' }));
		expect([joined.status, joined.ownStatus]).toEqual(['Watched', undefined]);
		expect(namedStatus({ ownStatus: 'This summer' }, 'Watched')).toBe('Watched');
	});
});
