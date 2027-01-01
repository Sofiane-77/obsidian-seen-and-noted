import { expect, it } from 'vitest';
import { mergeViewings } from '../src/modules/screen/domain/importedTitle';
import { parseMedia } from '../src/modules/screen/domain/media';
import { type Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { dayOfNote, memories, quoteOfDay } from '../src/modules/screen/domain/memories';
import { parseSearch } from '../src/modules/screen/domain/search';
import { computeStats } from '../src/modules/screen/domain/stats';
import { parseViewings, viewingProperties, withCompany } from '../src/modules/screen/domain/viewings';

const make = (Title: string, properties: Frontmatter) => {
	const all = { Type: 'Movie', 'TMDB ID': 1, Title, Status: 'Watched', ...properties };
	return withCompany(parseMedia(`${Title}.md`, all)!, all);
};

it('keeps with whom and where in the line of the viewing', () => {
	const line = '2026-12-20 · 4.5/5 · with: Paul, Marie · at: Cinéma · Great · really';
	const frontmatter = { watched: ['2026-12-20', '2026-12-21'], watch_notes: [line, '2026-12-21 · avec: [[Paul]]'] };
	const viewings = parseViewings(frontmatter);
	expect(viewings).toEqual([
		{ date: '2026-12-20', rating: 4.5, people: ['Paul', 'Marie'], place: 'Cinéma', comment: 'Great · really' },
		{ date: '2026-12-21', rating: null, people: ['Paul'], comment: '' }]);
	expect(viewingProperties(viewings, frontmatter)['watch_notes']).toEqual([line, '2026-12-21 · with: Paul']);
	// The older lines do not change
	const old = { watched: ['2026-12-20'], watch_notes: ['2026-12-20 · With Paul'] };
	expect(viewingProperties(parseViewings(old), old)).toEqual(old);
	// A separator in a name would cut the line
	expect(viewingProperties([{ date: '2026-12-20', rating: null, comment: '', place: ' A · B ', people: [] }], {})['watch_notes']).toEqual(['2026-12-20 · at: A B']);
	expect(mergeViewings(viewings, [{ date: '2026-12-20', rating: 1, comment: 'x' }])[0]).toMatchObject({ rating: 4.5, place: 'Cinéma', people: ['Paul', 'Marie'] });
});

it('finds and counts them, in their year', () => {
	const items = [make('A', { watched: ['2025-01-01', '2026-01-01'], watch_notes: ['2025-01-01 · with: Paul', '2026-01-01 · with: Marie · at: Maison'] }), make('B', {})];
	const found = (query: string) => items.filter(parseSearch(query)).map(({ title }) => title);
	expect([found('avec:paul'), found('lieu:maison'), found('paul'), found('-with:paul')]).toEqual([['A'], ['A'], [], ['B']]);
	expect(computeStats(items, 2026).companions.map(({ name }) => name)).toEqual(['Marie']);
	expect(computeStats(items, null).companions).toHaveLength(2);
	expect(computeStats(items, null).places).toMatchObject([{ name: 'Maison', count: 1 }]);
});

it('remembers earlier years', () => {
	const items = [make('A', { watched: ['2024-12-25', '2025-12-25', '2026-12-25'] }), make('B', { watched: ['2025-12-24'] }), make('C', { watched: ['2024-02-29'] })];
	expect(memories(items, '2026-12-25').map(({ years }) => years)).toEqual([1, 2]);
	expect(memories(items, '2026-02-28').map(({ media }) => media.title)).toEqual(['C']);
	expect(memories(items, '2028-02-28')).toEqual([]);
	expect(['Journal/2026-12-25 vendredi.md', '2026-12-25/Note.md', '2026-13-45.md'].map(dayOfNote)).toEqual(['2026-12-25', null, null]);
});

it('shows every quote in turn', () => {
	const items = [make('A', { quotes: ['Yes, I can', 'Two', 'Two'] }), make('B', { quotes: 'Only, one' }), make('C', {}), make('D', { quotes: ['4', '5', '6'] })];
	const all = Array.from({ length: 6 }, (_, i) => quoteOfDay(items, '2026-12-25', i)?.text);
	expect(new Set(all)).toEqual(new Set(['Yes, I can', 'Two', 'Only, one', '4', '5', '6']));
	expect(quoteOfDay(items, '2026-12-25')).toEqual(quoteOfDay(items, '2026-12-25'));
	expect(quoteOfDay([], '2026-12-25')).toBeNull();
	expect(items.filter(parseSearch('citation:"only, one"'))).toHaveLength(1);
});
