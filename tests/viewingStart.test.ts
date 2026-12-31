import { describe, expect, it, vi } from 'vitest';
import { dayBefore } from '../src/modules/screen/domain/dates';
import { fullExport } from '../src/modules/screen/domain/export';
import { readImport } from '../src/modules/screen/domain/imports';
import { parseMedia } from '../src/modules/screen/domain/media';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { yamtrackFile } from '../src/modules/screen/domain/siteExports';
import { parseViewings, viewingProperties } from '../src/modules/screen/domain/viewings';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const LINE = '2026-12-26 · 4/5 · from: 2026-12-25 · with: Paul · Long but good';
const note = { Type: 'Movie', 'TMDB ID': 949, Title: 'Heat', Status: 'Watched', watched: ['2026-12-26'], watch_notes: [LINE] };
const title = { media: parseMedia('Heat.md', note)!, viewings: parseViewings(note), seen: new Map<number, Set<number>>() };
const read = (name: string, text: string) => readImport([{ name, text }]).titles[0]?.viewings;

it('knows the day before, across months and years', () => {
	expect(['2026-12-30', '2026-01-01', '2024-03-01', '2026-03-30'].map(dayBefore)).toEqual(['2026-12-29', '2025-12-31', '2024-02-29', '2026-03-29']);
});

describe('the day a viewing was started', () => {
	it('is read and written with the rest of the line', () => {
		expect(title.viewings).toEqual([{ date: '2026-12-26', started: '2026-12-25', rating: 4, comment: 'Long but good', people: ['Paul'] }]);
		expect(viewingProperties(title.viewings, note)).toEqual({ watched: ['2026-12-26'], watch_notes: [LINE] });
	});
	it('stays in the comment when it is not a day before', () => {
		for (const text of ['from: 2026-12-26', 'from: 2026-13-45', 'from: my sofa']) expect(parseViewings({ ...note, watch_notes: [`2026-12-26 · ${text}`] })).toEqual([{ date: '2026-12-26', rating: null, comment: text }]);
	});
	it('goes away when the viewing moves before it', () => {
		expect(viewingProperties([{ date: '2026-12-24', started: '2026-12-25', rating: null, comment: '' }], {})).toEqual({ watched: ['2026-12-24'] });
	});
	it('is kept when two notes are merged', () => {
		const { changes } = mergeProperties({ ...note, watch_notes: ['2026-12-26 · 4/5'] }, note);
		expect(changes['watch_notes']).toEqual([LINE]);
	});
	it('survives an export', () => {
		expect(read('seen-and-noted.csv', fullExport([title]))).toMatchObject([{ date: '2026-12-26', started: '2026-12-25' }]);
		expect(read('yamtrack.csv', yamtrackFile([title]))).toMatchObject([{ date: '2026-12-26', started: '2026-12-25' }]);
	});
	it('is read in a table of the user', () => {
		expect(read('mine.csv', 'Title,Start date,Date watched\nHeat,2026-12-25,2026-12-26')).toMatchObject([{ date: '2026-12-26', started: '2026-12-25' }]);
		expect(read('mine.csv', 'Title,Start date,Date watched\nHeat,2026-12-26,2026-12-26')?.[0]).not.toHaveProperty('started');
	});
});
