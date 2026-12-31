import { describe, expect, it } from 'vitest';
import { parseMedia } from '../src/modules/screen/domain/media';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { endStart, isFinished, NO_START, startOnStatus } from '../src/modules/screen/domain/started';

const TODAY = '2026-12-29';
const heat = { Type: 'Movie', 'TMDB ID': 949, Title: 'Heat', Status: 'In Progress', started: '2026-12-28' };

describe('a movie in progress', () => {
	it('is read from the note', () => {
		expect(parseMedia('Heat.md', heat)?.started).toBe('2026-12-28');
		expect(parseMedia('Heat.md', { ...heat, started: 'monday' })?.started).toBeNull();
	});
	it('remembers its first day', () => {
		expect(startOnStatus({}, 'In Progress', TODAY, true)).toEqual({ started: TODAY });
		expect(startOnStatus(heat, 'In Progress', TODAY, true)).toEqual({});
		expect(startOnStatus(heat, 'Paused', TODAY, true)).toEqual({});
		expect(startOnStatus(heat, 'Watchlist', TODAY, true)).toEqual(NO_START);
		expect(startOnStatus({}, 'Watchlist', TODAY, true)).toEqual({});
	});
	it('changes nothing when this is turned off', () => {
		expect(startOnStatus({}, 'In Progress', TODAY, false)).toEqual({});
		expect(startOnStatus(heat, 'Watched', TODAY, false)).toEqual({});
	});
	it('is finished when it is marked as watched on a later day', () => {
		expect(isFinished(heat, 'In Progress', 'Watched', TODAY)).toBe(true);
		expect(isFinished(heat, 'Paused', 'Watched', TODAY)).toBe(true);
		expect(isFinished(heat, 'In Progress', 'Paused', TODAY)).toBe(false);
		expect(isFinished(heat, 'Watched', 'Watched', TODAY)).toBe(false);
		// Maybe a status chosen by mistake
		expect(isFinished({ ...heat, started: TODAY }, 'In Progress', 'Watched', TODAY)).toBe(false);
		expect(isFinished({}, 'In Progress', 'Watched', TODAY)).toBe(false);
	});
	it('gives its first day to the viewing that ends it', () => {
		expect(endStart(heat, TODAY)).toEqual({ started: '2026-12-28' });
		expect(endStart(heat, '2026-12-28')).toEqual({});
		expect(endStart(heat, '2020-01-01')).toBeNull();
		expect(endStart({}, TODAY)).toBeNull();
	});
	it('is merged', () => {
		const other = { Type: 'Movie', Title: 'Heat', Status: 'Watchlist' };
		expect(mergeProperties(other, heat).changes).toMatchObject({ Status: 'In Progress', started: '2026-12-28' });
		expect(mergeProperties(heat, { ...heat, started: '2026-12-01' }).differs.map(({ name }) => name)).toEqual(['started']);
		const seen = { ...other, 'TMDB ID': 949, Status: 'Watched', watched: ['2026-12-29'] };
		const notes = ['2026-12-29 · from: 2026-12-28'];
		expect(mergeProperties(seen, heat).changes).toEqual({ watch_notes: notes });
		expect(mergeProperties(heat, seen).changes).toEqual({ Status: 'Watched', started: undefined, watched: ['2026-12-29'], watch_notes: notes });
	});
	it('is not lost in silence when it is started again after the last viewing', () => {
		const seen = { ...heat, started: undefined, Status: 'Watched', watched: ['2020-01-01'] };
		const { changes, differs } = mergeProperties(seen, heat);
		expect(changes).toEqual({});
		expect(differs.map(({ name }) => name)).toEqual(['Status', 'started']);
	});
});
