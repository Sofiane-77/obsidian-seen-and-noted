import { describe, expect, it } from 'vitest';
import { parseMedia } from '../src/modules/screen/domain/media';
import { refreshChanges } from '../src/modules/screen/domain/properties';
import { renameKeys, type PropertyOptions } from '../src/modules/screen/domain/propertyMap';
import { PROPERTIES, noteMap } from '../src/modules/screen/domain/noteProperties';
import { fillFileName, fillTags, fillText, mergeTemplate, noteVariables, quoteVariables, safeProperties, splitTemplate } from '../src/modules/screen/domain/template';

const options = (values: Partial<PropertyOptions> = {}): PropertyOptions => ({ propertyOrder: [], propertyNames: {}, formerNames: {}, hiddenProperties: [], listFormat: 'text', ...values });
const french = Object.fromEntries(PROPERTIES.map(property => [property.name, property.french]));
const old = { Title: 'Heat', Type: 'Movie', 'TMDB ID': 949, Rating: 4, Genre: 'Crime, Drama', Cast: 'Al Pacino, Val Kilmer', mine: 'x' };

describe('names of properties', () => {
	it('changes nothing by default', () => {
		const map = noteMap(options());
		expect(map.read(old)).toEqual(old);
		expect(map.write({}, old)).toEqual(old);
		expect(map.convert(old)).toEqual({ names: [], lists: {} });
	});
	it('reads old and new notes alike, and keeps the names of each', () => {
		const map = noteMap(options({ propertyNames: french }));
		const renamed = map.write({}, old);
		expect(renamed).toMatchObject({ Titre: 'Heat', Note: 4, 'Numéro TMDB': 949, mine: 'x' });
		expect(parseMedia('a.md', map.read(renamed))).toEqual(parseMedia('a.md', map.read(old)));
		expect(map.write(old, { Rating: 5, watched: ['2026-01-01'] })).toEqual({ Rating: 5, 'Vu le': ['2026-01-01'] });
		expect(map.write(renamed, { Rating: 5 })).toEqual({ Note: 5 });
	});
	it('still reads a name chosen before', () => {
		const map = noteMap(options({ propertyNames: { Rating: 'Score' }, formerNames: { Rating: ['Note'] } }));
		expect(map.read({ Note: 3 })['Rating']).toBe(3);
		expect(map.write({ Note: 3 }, { Rating: 4 })).toEqual({ Note: 4 });
	});
	it('leaves out unwanted properties, but updates the notes that have them', () => {
		const map = noteMap(options({ hiddenProperties: ['budget', 'Rating'] }));
		expect(map.write({}, { budget: 1, Rating: 2 })).toEqual({ Rating: 2 });
		expect(map.write({ budget: 0 }, { budget: 1 })).toEqual({ budget: 1 });
	});
	it('writes lists as the note does', () => {
		const map = noteMap(options({ listFormat: 'links' }));
		expect(map.write({}, { Genre: 'Crime, Drama', Cast: 'Al Pacino' })).toEqual({ Genre: ['Crime', 'Drama'], Cast: ['[[Al Pacino]]'] });
		expect(map.write({ Cast: 'A, B' }, { Cast: 'A, C' })).toEqual({ Cast: 'A, C' });
		expect(parseMedia('a.md', { ...old, Cast: ['[[Al Pacino]]', '[[People/Val Kilmer|Val Kilmer]]'] })?.cast).toEqual(['Al Pacino', 'Val Kilmer']);
	});
	it('does not rewrite a list that is the same', () => {
		const changes = refreshChanges({ Title: 'Heat', Genre: ['Crime', 'Drama'] }, 'Movie', { id: 1, title: 'Heat', genres: [{ name: 'Crime' }, { name: 'Drama' }] }, { language: 'fr', country: 'FR', translateTitle: true });
		expect(changes).not.toHaveProperty('Genre');
	});
	it('converts a note in place, in the same order, and back', () => {
		const map = noteMap(options({ propertyNames: french, listFormat: 'list' }));
		const note: Record<string, unknown> = { ...old };
		const { names, lists } = map.convert(note);
		renameKeys(note, names);
		expect(Object.keys(note)).toEqual(['Titre', 'Type', 'Numéro TMDB', 'Note', 'Genres', 'Acteurs', 'mine']);
		expect(lists).toEqual({ Genres: ['Crime', 'Drama'], Acteurs: ['Al Pacino', 'Val Kilmer'] });
		renameKeys(note, names.map(([from, to]) => [to, from]));
		expect(JSON.stringify(note)).toBe(JSON.stringify(old));
	});
	it('refuses names that would mix up two properties', () => {
		expect(noteMap(options()).checkName('Rating', 'Status')).toBe('taken');
		expect(noteMap(options()).checkName('Rating', 'tags')).toBe('taken');
		expect(noteMap(options({ propertyNames: { overview: 'Note' } })).checkName('Rating', 'note')).toBe('taken');
		expect(noteMap(options()).checkName('Rating', 'a: [b]')).toBe('invalid');
		for (const { name, french: value } of PROPERTIES) expect(noteMap(options({ propertyNames: french })).checkName(name, value)).toBeNull();
	});
});

describe('template', () => {
	const variables = noteVariables({ ...old, overview: 'Un `$= code` <% x %>\nfin', release_date: '1995-12-15', Duration: '170 minutes' }, 'Movie', 949, '2026-12-25', 'text');
	it('fills the text, in English and in French', () => {
		expect(fillText('{{title}} {{Année}} {{ genres }} {{unknown}} {{rating}}', variables)).toBe('Heat 1995 Crime, Drama {{unknown}} 4');
	});
	it('does not let a text from TMDB run as code', () => {
		expect(fillText('{{overview}}', variables)).toBe('Un \'$= code\' < % x %> fin');
		expect(safeProperties({ overview: '<% x %>', Rating: 4 })).toEqual({ overview: '< % x %>', Rating: 4 });
	});
	it('separates properties and text', () => {
		expect(splitTemplate('---\na: 1\n---\n# Hi\n---\nx')).toEqual({ properties: 'a: 1', body: '# Hi\n---\nx' });
		expect(splitTemplate('---\r\na: 1\r\n---\r\nHi')).toEqual({ properties: 'a: 1', body: 'Hi' });
		expect(splitTemplate('---\n---\nHi')).toEqual({ properties: '', body: 'Hi' });
		expect(splitTemplate('Hi\n---\na\n---\n')).toEqual({ properties: '', body: 'Hi\n---\na\n---\n' });
		expect(quoteVariables('year: {{year}}\nx: 1\nlist:\n  - {{title}}\nq: "{{title}}"')).toBe('year: "{{year}}"\nx: 1\nlist:\n  - "{{title}}"\nq: "{{title}}"');
	});
	it('adds properties without replacing the ones of the title', () => {
		expect(mergeTemplate({ Note: 4, tags: ['film'] }, { Note: 1, tags: 'vu', an: '{{year}}', genres: '{{genres}}', support: null }, variables))
			.toEqual({ Note: 4, tags: ['film', 'vu'], an: 1995, genres: ['Crime', 'Drama'], support: null });
	});
	it('makes safe file names', () => {
		expect(fillFileName('', variables)).toBe('Heat (TMDB-M949)');
		expect(fillFileName('{{titre}} ({{année}})', variables)).toBe('Heat (1995)');
		expect(fillFileName('{{title}} ({{year}})', { ...variables, year: null, title: 'A/B: C' })).toBe('A B C');
		expect(fillFileName('{{saga}}', variables)).toBe('Heat (TMDB-M949)');
		expect(fillTags('#film, {{type}}, {{titre}}', { ...variables, title: 'La Haine' })).toEqual(['film', 'Movie', 'La-Haine']);
	});
});
