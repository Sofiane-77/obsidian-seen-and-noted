import { afterEach, beforeEach, expect, test } from 'vitest';
import { cleanFields, fieldKey, groupValue, renamedOptions, startsDown, withRenamedOptions, type OwnField } from '../src/modules/screen/domain/fields';
import { groupMedia, readView, type SavedView } from '../src/modules/screen/domain/libraryView';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { allMoods, changedMoods, isOnlyLength } from '../src/modules/screen/domain/moods';
import { parseSearch, useOwnWords } from '../src/modules/screen/domain/search';
import { readSettingsFile, writeSettingsFile } from '../src/modules/screen/domain/settingsFile';
import { sortMedia } from '../src/modules/screen/domain/sort';
import { computeStats } from '../src/modules/screen/domain/stats';
import { parseWidget } from '../src/modules/screen/domain/widget';
import { media } from './helpers';

const field = (name: string, kind: OwnField['kind'], options: string[] = []): OwnField => ({ name, label: '', kind, options, type: '' });
const priority = field('priority', 'choice', ['High', 'Medium', 'Low']);
const title = (Title: string, own: Frontmatter) => ({ ...media({ Title }), path: `${Title}.md`, own });
const items = [title('A', { priority: 'Low', price: 3 }), title('B', {}), title('C', { priority: 'high', price: 12 }), title('D', { priority: 'Medium', lent: true }), title('E', { priority: 'Other' })];
const names = (list: { title: string }[]) => list.map(item => item.title).join('');

test('sorts by a field, a choice in the order of the user', () => {
	const by = (one: OwnField, isDown: boolean) => names(sortMedia(items, fieldKey(one.name), isDown, undefined, [one]));
	expect(by(priority, false)).toBe('CDAEB');
	expect(by(field('price', 'number'), true)).toBe('CABDE');
	expect(by(field('lent', 'yes'), false)).toBe('DABCE');
	expect([startsDown(priority), startsDown(field('price', 'number'))]).toEqual([false, true]);
	// Taken off the sheet: the titles only
	expect(names(sortMedia(items, 'field:gone', false))).toBe('ABCDE');
});

test('groups by a field', () => {
	const groups = (one: OwnField, isReversed = false) => groupMedia(items, fieldKey(one.name), false, { field: one, isReversed }).map(({ value, items }) => `${value}:${names(items)}`);
	expect(groups(priority)).toEqual(['High:C', 'Medium:D', 'Low:A', 'Other:E', 'null:B']);
	expect(groups(priority, true)).toEqual(['Other:E', 'Low:A', 'Medium:D', 'High:C', 'null:B']);
	expect(groups(field('lent', 'yes'))).toEqual(['yes:D', 'no:ABCE']);
	expect(groupValue(field('seen', 'date'), { seen: '2024-05-01' })).toBe(2024);
});

test('keeps it in a view, a widget and copied settings', () => {
	expect(readView({ name: 'x', sort: 'field:priority', group: 'field:priority' } as unknown as SavedView)).toMatchObject({ sort: 'field:priority', group: 'field:priority' });
	const spaced = field('Lent to', 'text');
	expect(parseWidget('sort: lent to desc', 2026, [spaced])).toMatchObject({ sort: 'field:Lent to', descending: true, unknown: [] });
	expect(parseWidget('sort: priority', 2026, [priority])).toMatchObject({ sort: 'field:priority', descending: false });
	expect(parseWidget('sort: priority').unknown).toEqual(['sort: priority']);
	const file = writeSettingsFile({ sort: 'field:priority' }, { sort: 'watched' });
	expect(readSettingsFile(file, { sort: 'watched' }, { sort: ['watched'] })).toEqual({ sort: 'field:priority' });
});

test('tells a renamed choice from another one', () => {
	expect(renamedOptions(['High', 'Low'], ['Urgent', 'Low'])).toEqual([['High', 'Urgent']]);
	expect(renamedOptions(['High', 'Low'], ['Low', 'High'])).toEqual([]);
	expect(renamedOptions(['High', 'Low'], ['High'])).toEqual([]);
	expect(withRenamedOptions(['high', 'Low'], [['High', 'Urgent']])).toEqual(['Urgent', 'Low']);
	expect(withRenamedOptions(true, [['High', 'Urgent']])).toBe(true);
});

test('changes the moods of a title without losing what is written', () => {
	const moods = allMoods(null).filter(one => !isOnlyLength(one));
	const funny = { genres: ['Comedy'], runtime: 90, moods: null };
	expect(changedMoods(funny, moods, new Set(['moving']), 'add')).toEqual(['light', 'laugh', 'moving']);
	expect(changedMoods(funny, moods, new Set(['laugh']), 'remove')).toEqual(['light']);
	expect(changedMoods({ ...funny, moods: ['moving', 'rainy'] }, moods, new Set(['escape']), 'replace')).toEqual(['escape', 'rainy']);
	expect(changedMoods(funny, moods, new Set(['laugh']), 'add')).toBeNull();
	expect(changedMoods({ ...funny, moods: ['moving'] }, moods, new Set(), 'usual')).toBeNull();
});

test('gives the average of each criterion, in the order of the user', () => {
	const rated = (values: [string, number][]) => ({ ...media({ Status: 'Watched' }), criteria: values.map(([name, rating]) => ({ name, rating })) });
	const stats = computeStats([rated([['Music', 4], ['Acting', 5]]), rated([['music', 2]])], null, ['Acting', 'Music', 'Picture']);
	expect(stats.criteria).toEqual([{ name: 'Acting', count: 1, average: 5 }, { name: 'Music', count: 2, average: 3 }]);
	expect(computeStats([rated([['Music', 4]])], null).criteria).toEqual([]);
});

const renamed = cleanFields([{ ...priority, name: 'rank', was: ['priority'] }]);
beforeEach(() => useOwnWords(() => ({ fields: renamed, criteria: [], moods: () => [] })));
afterEach(() => useOwnWords(() => ({ fields: [], criteria: [], moods: () => [] })));
test('a search written before the field was renamed still works', () => {
	expect(parseSearch('priority:high')(title('A', { rank: 'High' }))).toBe(true);
});
