import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withCriterionRenamed } from '../src/modules/screen/domain/criteria';
import { fullExport } from '../src/modules/screen/domain/export';
import { cleanFields, fieldRenamed, fieldRenamedBack, ownProperties, type OwnField } from '../src/modules/screen/domain/fields';
import { fieldFor, importedFields, importedValue } from '../src/modules/screen/domain/importedFields';
import { importChanges, readImport } from '../src/modules/screen/domain/imports';
import { previewImport } from '../src/modules/screen/domain/importPreview';
import { readBlocks } from '../src/modules/screen/domain/kept';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { parseCriteria } from '../src/modules/screen/domain/criteria';
import { parseSearch, useOwnWords, withWord, wordIn } from '../src/modules/screen/domain/search';
import { parseViewings } from '../src/modules/screen/domain/viewings';
import { media } from './helpers';

const field = (name: string, kind: OwnField['kind'], options: string[] = [], label = ''): OwnField => ({ name, label, kind, options, type: '' });
const own = (values: Frontmatter) => ({ ...media(values), own: ownProperties(values), criteria: parseCriteria(values['rating_details']) });

describe('the search', () => {
	beforeEach(() => { useOwnWords(() => ({
		fields: [field('priority', 'choice', ['High', 'Very high'], 'Priorité'), field('prêté à', 'text'), field('price', 'number'), field('vo', 'yes'), field('bought', 'date'), field('places', 'list'), field('genre', 'text')],
		criteria: ['Scénario', 'Musique'], moods: ({ moods }) => moods ?? [],
	})); });
	afterEach(() => { useOwnWords(() => ({ fields: [], criteria: [], moods: () => [] })); });
	const finds = (query: string, values: Frontmatter) => parseSearch(query)(own(values));
	it('knows the fields of the user', () => {
		expect(finds('priority:high', { priority: 'High' })).toBe(true);
		expect(finds('priorité:high', { priority: 'High' })).toBe(true);
		expect(finds('priority:high', { priority: 'Very high' })).toBe(false);
		expect(finds('priority:"very high"', { priority: 'Very high' })).toBe(true);
		expect(finds('-priority:high', {})).toBe(true);
		expect(finds('prete-a:sam', { 'prêté à': 'Sam' })).toBe(true);
		expect(finds('price:>10', { price: 12.5 })).toBe(true);
		expect(finds('price:>10', {})).toBe(false);
		expect([finds('vo:yes', { vo: true }), finds('vo:non', {}), finds('vo:yes', {})]).toEqual([true, true, false]);
		expect([finds('bought:2026', { bought: '2026-05-01' }), finds('bought:<2026-05', { bought: '2026-05-01' }), finds('bought:<=2026-05', { bought: '2026-05-01' })]).toEqual([true, false, true]);
		expect(finds('places:lyon', { places: ['Paris', 'Lyon'] })).toBe(true);
	});
	it('knows the criteria and the moods, without losing its own words', () => {
		const values = { rating_details: ['Scénario · 4.5/5'], Writer: ['Ann Scott'], moods: ['laugh'] };
		expect([finds('scenario:>4', values), finds('scenario:>=5', values), finds('scenario:ann', values), finds('musique:>1', values)]).toEqual([true, false, true, false]);
		expect([finds('mood:laugh', values), finds('humeur:light', values)]).toEqual([true, false]);
		expect([finds('envie:laugh', values), finds('envies:laugh', values), finds('envie:light', values)]).toEqual([true, true, false]);
		expect(finds('genre:drama', { Genre: ['Drama'] })).toBe(true);
	});
	it('leaves "envie" to a field of the user with this name', () => {
		useOwnWords(() => ({ fields: [field('envie', 'text')], criteria: [], moods: () => ['laugh'] }));
		expect([finds('envie:haute', { envie: 'haute' }), finds('envie:laugh', { envie: 'haute' }), finds('humeur:laugh', {})]).toEqual([true, false, true]);
	});
	it('still finds titles with a colon or a dash', () => {
		expect(finds('Re:Zero', { Title: 'Re:Zero' })).toBe(true);
		expect(finds('spider-man:far', { Title: 'Spider-Man:Far' })).toBe(true);
		expect(finds('watched:>=2026-05', { watched: ['2026-05-03'] })).toBe(true);
		expect(finds('watched:2026-05', { watched: ['2026-05-03'] })).toBe(true);
	});
	it('takes the choice of a list', () => {
		const query = withWord('heat year:>1990', 'Prêté à', 'Sam B');
		expect(query).toBe('heat year:>1990 prete-a:"Sam B"');
		expect(wordIn(query, 'prêté à')).toBe('Sam B');
		expect(withWord(query, 'prêté à', '')).toBe('heat year:>1990');
		expect(withWord('', 'priority', 'High')).toBe('priority:High');
	});
});

describe('what an import kept', () => {
	const block = (lines: string[], from = 'WatchLog') => readBlocks([`> [!imported|${from}|.]- Imported from ${from}`, ...lines.map(line => `> - ${line}`)].join('\n'));
	const notes = [
		{ path: 'a.md', blocks: block(['Priority: High', 'Tags: x, y', 'Seen in VO: ✓']) },
		{ path: 'b.md', blocks: [...block(['Priority: Low', 'Tags: z']), ...block(['priority: High'], 'Reel')] },
		{ path: 'c.md', blocks: block(['Priority: High']) }, { path: 'd.md', blocks: block(['Priority: Low']) }, { path: 'e.md', blocks: [] },
	];
	const found = importedFields(notes, name => name === 'Tags');
	const named = (name: string) => { const one = found.find(other => other.name === name); if (!one) throw new Error(name); return one; };
	it('is found field by field', () => {
		expect(found.map(({ name, kind, values }) => [name, kind, values.size])).toEqual([['Priority', 'choice', 4], ['Tags', 'list', 2], ['Seen in VO', 'yes', 1]]);
		expect(named('Priority').from).toEqual(['WatchLog', 'Reel']);
		expect(named('Priority').values.get('b.md')).toBe('Low');
		expect([importedValue('yes', '✓'), importedValue('list', 'x, y'), importedValue('number', 'much')]).toEqual([true, ['x', 'y'], undefined]);
	});
	it('goes in the property that has its name, never in one of ours', () => {
		expect(fieldFor(named('Priority'), [field('prio', 'text', [], 'priority')], [], {})).toMatchObject({ field: { name: 'prio' }, isNew: false });
		expect(fieldFor(named('Priority'), [], [{ name: 'priority', kind: 'text', options: [] }], {})).toMatchObject({ field: { name: 'priority', kind: 'text' }, isNew: true });
		expect(fieldFor(named('Tags'), [], [], {}).field.name).toBe('Tags (WatchLog)');
		// Already on the sheet under that name, or renamed since
		expect(fieldFor(named('Tags'), [field('Tags (WatchLog)', 'list')], [], {}).isNew).toBe(false);
		const renamed = fieldRenamed(field('Priority', 'choice', ['High']), field('Rank', 'choice', ['High']));
		expect(fieldFor(named('Priority'), [renamed], [], {})).toMatchObject({ field: { name: 'Rank' }, isNew: false });
		expect(cleanFields([renamed])).toEqual([renamed]);
		expect(fieldRenamedBack(renamed, 'Priority')).toEqual(field('Priority', 'choice', ['High']));
	});
});

it('renames a criterion in the lines', () => {
	expect(withCriterionRenamed(['Son · 4/5', 'mot'], 'Son', 'Musique')).toEqual(['Musique · 4/5', 'mot']);
	expect(withCriterionRenamed(['Son · 4/5', 'Musique · 2/5'], 'Son', 'Musique')).toEqual(['Son · 4/5', 'Musique · 2/5']);
	expect(withCriterionRenamed(['son · 4/5'], 'son', 'Son')).toEqual(['Son · 4/5']);
});

describe('the spreadsheet', () => {
	const raw: Frontmatter = {
		Title: 'Dark', Type: 'Series', 'TMDB ID': 70523, Status: 'In Progress', total_episodes: 26, episodes_seen: 2, seen_episodes: ['S1E1-2'], skipped_episodes: ['S1E3'], episode_notes: ['S1E1 · 4/5 · Good, "really"'], episode_dates: ['2026-01-02 · S1E1'],
		earlier_runs: ['2025-01-03 → 2025-03-02 · S1E1-10'], moods: ['intense'], rating_details: ['Music · 5/5'], priority: 'High', shelf: 3, vo: true, lent: ['Sam', 'Ann'],
	};
	const text = fullExport([{ media: media(raw), viewings: parseViewings(raw), seen: new Map([[1, new Set([1, 2, 9])]]), raw }], ['priority', 'shelf', 'vo', 'lent', 'missing']);
	it('has everything, and nothing empty', () => {
		const [header = ''] = text.split('\r\n');
		for (const name of ['Moods', 'Ratings by criterion', 'Earlier runs', 'priority', 'lent']) expect(header).toContain(name);
		expect(header).not.toContain('missing');
		expect(header).not.toContain('Stopped at');
	});
	it('is read again as it was', () => {
		const [title] = readImport([{ name: 'seen-and-noted.csv', text }]).titles;
		if (!title) throw new Error('No title');
		const changes = importChanges({}, 'Series', title);
		for (const name of ['skipped_episodes', 'episode_notes', 'episode_dates', 'earlier_runs', 'moods', 'rating_details', 'priority', 'shelf', 'vo', 'lent']) expect([name, changes[name]]).toEqual([name, raw[name]]);
		expect(title.episodes).toHaveLength(2);
		// What the note already says stays
		expect(importChanges({ priority: 'Low' }, 'Series', title)).not.toHaveProperty('priority');
		expect(previewImport({ ...raw, moods: undefined }, 'Series', title, false).kind).toBe('changed');
		expect(previewImport(raw, 'Series', title, false).kind).toBe('same');
	});
});
