import { describe, expect, it, vi } from 'vitest';
import { hasFeature } from '../src/modules/screen/domain/features';
import { importChanges } from '../src/modules/screen/domain/imports';
import { mergeTitles, newTitle } from '../src/modules/screen/domain/importedTitle';
import { previewImport } from '../src/modules/screen/domain/importPreview';
import { journal } from '../src/modules/screen/domain/journal';
import { canMove, monthItems, monthWeeks, shiftMonth } from '../src/modules/screen/domain/month';
import { readReelCalendar } from '../src/modules/screen/domain/pluginImports';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

describe('calendar of the month', () => {
	it('has whole weeks, from Monday or Sunday', () => {
		const weeks = monthWeeks('2026-12', false);
		expect(weeks.every(week => week.length === 7)).toBe(true);
		expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
		expect(weeks.flat().filter(Boolean)).toHaveLength(31);
		expect(monthWeeks('2026-12', true)[0]?.indexOf('2026-12-01')).toBe(2);
		expect(monthWeeks('2026-02', true)).toHaveLength(4);
		expect(monthWeeks('2028-02', false).flat().filter(Boolean)).toHaveLength(29);
		expect([shiftMonth('2026-12', 1), shiftMonth('2026-01', -1)]).toEqual(['2027-01', '2025-12']);
	});
	it('puts together what was seen, planned and what comes out', () => {
		const heat = media({ watched: ['2026-12-03'], planned: '2026-12-30' }, 'a.md');
		const alien = media({ Title: 'Alien', Status: 'Watchlist', planned: '2026-12-30', planned_at: 'Netflix' }, 'b.md');
		const show = { ...media({ Title: 'Fargo', Type: 'Series' }, 'c.md'), episodeDays: [{ date: '2026-12-03', count: 2 }] };
		const releases = [{ date: '2026-12-30', media: alien, episodes: [] }, { date: '2026-12-31', media: heat, episodes: [] }, { date: '2027-01-02', media: heat, episodes: [] }];
		const all = monthItems('2026-12', journal([heat, show], () => []), [heat, alien], releases, []);
		expect(Array.from(all, ([date, items]) => [date, items.map(({ kind, media: { title } }) => `${kind} ${title}`)])).toEqual([
			['2026-12-30', ['planned Heat', 'planned Alien']], ['2026-12-03', ['seen Fargo', 'seen Heat']], ['2026-12-31', ['release Heat']],
		]);
		expect(alien.plannedAt).toBe('Netflix');
		expect(all.get('2026-12-03')?.map(canMove)).toEqual([false, true]);
		expect(all.get('2026-12-31')?.map(canMove)).toEqual([false]);
		expect(monthItems('2026-12', [], [heat, alien], releases, ['planned']).get('2026-12-30')?.map(({ kind }) => kind)).toEqual(['release']);
	});
	it('goes away with the journal', () => {
		expect(hasFeature(['journal'], 'monthView')).toBe(false);
		expect(hasFeature(['plan'], 'planPlace')).toBe(false);
	});
});

describe('planned titles of Reel Calendar', () => {
	const data = { settings: { customSources: [{ id: 'custom-max', label: 'Max' }] }, viewings: [
		{ filePath: 'M/Heat.md', date: '2026-01-02', watched: true, source: 'prime' }, { filePath: 'M/Heat.md', date: '2027-06-01', watched: false, source: 'physical' },
		{ filePath: 'M/Heat.md', date: '2027-05-01', watched: false, source: 'custom-max' }, { filePath: 'M/Ran.md', date: '2026-02-01', watched: false, source: 'other' },
	] };
	const [heat, ran] = readReelCalendar(data, [], '2026-12-28')?.read(5) ?? [];
	it('keeps the next day and the place, not the days gone by', () => {
		expect(heat).toMatchObject({ planned: { date: '2027-05-01', place: 'Max' }, viewings: [{ date: '2026-01-02', place: 'Prime Video' }] });
		expect(ran?.planned).toBeNull();
	});
	it('never replaces the day chosen in Seen & Noted', () => {
		const title = mergeTitles(newTitle({ title: 'Heat' }), heat ?? newTitle({}));
		expect(importChanges({}, 'Movie', title)).toMatchObject({ planned: '2027-05-01', planned_at: 'Max' });
		expect(importChanges({ planned: '2027-01-01' }, 'Movie', title)).not.toHaveProperty('planned');
		const known = { Status: 'Watched', watched: ['2026-01-02'], watch_notes: ['2026-01-02 · at: Prime Video'] };
		expect(previewImport(known, 'Movie', title, true)).toMatchObject({ kind: 'changed', planned: '2027-05-01' });
		expect(previewImport({ ...known, planned: '2027-01-01' }, 'Movie', title, true).kind).toBe('same');
	});
});
