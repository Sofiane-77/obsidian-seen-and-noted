import { describe, expect, it, vi } from 'vitest';
import { cleanExtras } from '../src/modules/screen/domain/sheetExtras';
import { episodeLength, showTime } from '../src/modules/screen/domain/showTime';
import { isPriority, priorityField, priorityWord } from '../src/modules/screen/domain/priority';
import { timesSeen, undatedOf, undatedProperty } from '../src/modules/screen/domain/timesSeen';
import { importChanges } from '../src/modules/screen/domain/imports';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import { readWatchLog } from '../src/modules/screen/domain/pluginImports';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { readRatings } from '../src/modules/screen/providers/omdb';
import { DEFAULT_SETTINGS } from '../src/modules/screen/settings';
import { utc } from './support/clock';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

describe('the time of a show', () => {
	it('counts what was watched, not what was skipped', () => {
		expect(showTime(30, 10, 12, 20)).toEqual({ seen: 300, left: 240, percent: 60 });
	});
	it('only says 100 % when nothing is left', () => {
		expect(showTime(20, 999, 999, 1000)?.percent).toBe(99);
		expect(showTime(20, 1, 1, 1000)?.percent).toBe(1);
		expect(showTime(20, 0, 0, 10)).toEqual({ seen: 0, left: 200, percent: 0 });
		expect(showTime(20, 10, 10, 10)).toEqual({ seen: 200, left: 0, percent: 100 });
	});
	it('says nothing without a length or without an episode', () => {
		expect(showTime(0, 3, 3, 10)).toBeNull();
		expect(showTime(40, 0, 0, 0)).toBeNull();
	});
	it('takes the length of the note first', () => {
		expect(episodeLength({ episode_run_time: [42] }, 50)).toBe(50);
		expect(episodeLength({ episode_run_time: [] , last_episode_to_air: { runtime: 24 } } as never, null)).toBe(24);
	});
});

describe('the number of times', () => {
	it('follows the dates of a movie', () => {
		expect(timesSeen({ Status: 'Watched', watched: ['2024-01-01', '2025-01-01'] }, 'Movie')).toBe(2);
		expect(timesSeen({ Status: 'Watched' }, 'Movie')).toBe(1);
		expect(timesSeen({ Status: 'Watchlist' }, 'Movie')).toBe(0);
	});
	it('counts the earlier runs of a show', () => {
		expect(timesSeen({ Status: 'In Progress', earlier_runs: ['2024-01-01 \u2192 2024-02-01 \u00b7 S1E1-10'] }, 'Series')).toBe(1);
		expect(timesSeen({ Status: 'Complete', earlier_runs: ['2024-01-01 \u2192 2024-02-01 \u00b7 S1E1-10'] }, 'Series')).toBe(2);
	});
	it('adds the times without a date and leaves nothing at zero', () => {
		expect(timesSeen({ Status: 'Watched', watched: ['2024-01-01'], seen_without_date: 3 }, 'Movie')).toBe(4);
		expect(undatedProperty(0)).toEqual({ seen_without_date: undefined });
	});
	it('counts a new date beside the times without one', () => {
		expect(undatedOf({ Status: 'Watched' }, 'Movie', 2)).toBe(2);
		expect(timesSeen({ Status: 'Watched', seen_without_date: 2 }, 'Movie')).toBe(2);
		expect(timesSeen({ Status: 'Watched', seen_without_date: 2, watched: ['2026-01-01'] }, 'Movie')).toBe(3);
		expect(timesSeen({ Status: 'Watched', watched: ['2026-01-01'] }, 'Movie')).toBe(1);
	});
	it('comes with an import, without counting a date twice', () => {
		const title = newTitle({ type: 'Movie', title: 'Heat', isWatched: true, status: 'Watched', viewings: [{ date: '2024-01-01', rating: null, comment: '' }], extras: [{ name: 'timesSeen', value: '4' }] });
		const first = importChanges({}, 'Movie', title);
		expect(first['seen_without_date']).toBe(3);
		expect(importChanges(first, 'Movie', title)).not.toHaveProperty('seen_without_date');
	});
	it('keeps the larger count of two notes', () => {
		expect(mergeProperties({ Status: 'Watched', seen_without_date: 1 }, { Status: 'Watched', seen_without_date: 5 }).changes['seen_without_date']).toBe(5);
	});
});

describe('the day a title was added', () => {
	const film = { id: 'a', title: 'Heat', type: 'Movie', status: 'Completed', watchedEpisodes: [1], dateAdded: utc('2023-05-04T10:00'), dateFinished: '2024-01-01' };
	it('comes from WatchLog', () => {
		const [title] = readWatchLog({ titles: [film] })?.read(5) ?? [];
		expect(title?.addedOn).toBe('2023-05-04');
		expect(importChanges({}, 'Movie', title!)['added']).toBe('2023-05-04');
		expect(importChanges({ added: '2025-01-01' }, 'Movie', title!)['added']).toBe('2023-05-04');
		expect(importChanges({ added: '2020-01-01' }, 'Movie', title!)).not.toHaveProperty('added');
	});
});

describe('the ready-made priority', () => {
	const field = priorityField('Priorit\u00e9', ['Haute', 'Moyenne', 'Basse']);
	it('is known by its name, even renamed', () => {
		expect(isPriority(field)).toBe(true);
		expect(isPriority({ name: 'Priorit\u00e9' })).toBe(true);
		expect(isPriority({ name: 'urgence', was: ['priority'] })).toBe(true);
		expect(isPriority({ name: 'format' })).toBe(false);
	});
	it('says the words of another plugin in the ones of the user', () => {
		expect(['High', 'medium', 'LOW', 'haute'].map(word => priorityWord(field.options, word))).toEqual(['Haute', 'Moyenne', 'Basse', 'Haute']);
		expect(priorityWord(field.options, 'Someday')).toBe('Someday');
		expect(priorityWord(['Now', 'Later'], 'High')).toBe('High');
	});
});

it('reads the votes of IMDb', () => {
	expect(readRatings({ imdbRating: '8.3', imdbVotes: '663,123' }).imdbVotes).toBe(663123);
	expect(readRatings({ imdbVotes: 'N/A' }).imdbVotes).toBeUndefined();
});

it('starts with these details turned off', () => {
	expect(DEFAULT_SETTINGS.sheetExtras).toEqual([]);
	expect(cleanExtras(['imdbVotes', 'x', 3])).toEqual(['imdbVotes']);
	expect(cleanExtras('timesSeen')).toEqual([]);
});
