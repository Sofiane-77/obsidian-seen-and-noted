import { describe, expect, it, vi } from 'vitest';
import { FEATURES, INTERESTS, NOT_ESSENTIAL } from '../src/modules/screen/domain/features';
import { hasFilters, isSameView, matchesFilters, NO_FILTERS, readFilters, readView, type LibraryFilters } from '../src/modules/screen/domain/libraryView';
import { parseSearch } from '../src/modules/screen/domain/search';
import { IDEA_FIELDS, indexNames, searchIdeas } from '../src/modules/screen/domain/searchIdeas';
import { en, fr } from '../src/modules/screen/i18n';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const with_ = (values: object, company: { people: string[]; place: string }[] = []) => ({ ...media(values as never), company }) as ReturnType<typeof media>;
const heat = with_({ release_date: '1995-12-15', Duration: '170 minutes', Rating: 4.5, Director: 'Michael Mann', Cast: 'Al Pacino, Robert De Niro', Genre: 'Crime, Drama' }, [{ people: ['Sam'], place: '' }]);
const memento = with_({ Title: 'Memento', release_date: '2000-10-11', Duration: '113 minutes', Rating: 0, Director: 'Christopher Nolan', Cast: 'Guy Pearce', Genre: 'Thriller', belongs_to_collection: 'Nolan "early" Collection' });
const tenet = with_({ Title: 'Tenet', release_date: '2020-08-22', Duration: '', Rating: 2.5, Director: 'Christopher Nolan', Cast: 'Robert Pattinson', Genre: 'Action' });
const items = [heat, memento, tenet];
const found = (filters: Partial<LibraryFilters>) => items.filter(item => matchesFilters(item, { ...NO_FILTERS, ...filters })).map(({ title }) => title).join();

describe('filters of the library', () => {
	it.each([
		[{ year: '1995' }, 'Heat'], [{ year: '2000s' }, 'Memento'], [{ year: '2020s' }, 'Tenet'], [{ runtime: '<120' }, 'Memento'], [{ runtime: '>150' }, 'Heat'],
		[{ rating: '4' }, 'Heat'], [{ rating: '5' }, ''], [{ rating: '<3' }, 'Tenet'], [{ rating: 'none' }, 'Memento'], [{ person: 'Sam' }, 'Heat'], [{ person: 'Sam', year: '2020s' }, ''], [{}, 'Heat,Memento,Tenet'],
	])('%j', (filters, titles) => expect(found(filters)).toBe(titles));
	it('are remembered and make another view', () => {
		expect(readFilters({ year: '2010s', person: 'Sam', rating: 4 })).toEqual({ ...NO_FILTERS, year: '2010s', person: 'Sam' });
		expect(hasFilters({ ...NO_FILTERS, runtime: '<90' })).toBe(true);
		// Saved before they existed
		const { year: _year, runtime: _runtime, rating: _rating, person: _person, ...older } = NO_FILTERS;
		const view = readView({ ...older, name: 'Old', sort: 'watched', descending: true, group: '' } as never);
		expect(isSameView(view, { ...NO_FILTERS, sort: 'watched', descending: true, group: '' })).toBe(true);
		expect(isSameView(view, { ...view, rating: '4' })).toBe(false);
	});
});

describe('suggestions of the search', () => {
	const index = indexNames(items);
	const words = (language: typeof en) => (field: typeof IDEA_FIELDS[number]) => language[`searchWord.${field}`];
	const ideas = (query: string) => searchIdeas(query, index, words(fr as typeof en));
	it('find a person from a part of the name', () => {
		expect(ideas('nol')[0]).toEqual({ field: 'director', name: 'Christopher Nolan', count: 2, query: 'réalisateur:"Christopher Nolan" ' });
		expect(ideas('de ni')[0]).toMatchObject({ field: 'actor', name: 'Robert De Niro' });
		expect(ideas('rob').map(({ name }) => name)).toEqual(['Robert De Niro', 'Robert Pattinson']);
		expect(ideas('olan')).toEqual([]);
	});
	it('keep what was typed before', () => {
		expect(ideas('année:>2010 chris')[0]?.query).toBe('année:>2010 réalisateur:"Christopher Nolan" ');
		expect(ideas('memento  chris nolan')[0]?.query).toBe('memento réalisateur:"Christopher Nolan" ');
		expect(ideas('acteur:"Guy Pearce" thr')[0]?.query).toBe('acteur:"Guy Pearce" genre:"Thriller" ');
		expect(ideas('heat|nol')[0]?.query).toBe('heat| réalisateur:"Christopher Nolan" ');
	});
	it('stay quiet when there is nothing to say', () => {
		for (const query of ['', ' ', 'n', '"nol', 'réal:nol', '-nol', 'réalisateur:"Christopher Nolan" ', 'zzz']) expect(ideas(query)).toEqual([]);
	});
	it('find a genre in the other language', () => expect(ideas('drame')[0]).toMatchObject({ field: 'genre', name: 'Drama' }));
	it.each([['en', en], ['fr', fr as typeof en]])('are words the search reads (%s)', (_name, language) => {
		for (const { field, name } of index) {
			const [idea] = searchIdeas(name.replace(/"/g, ''), [{ field, name, count: 1, keys: [name.replace(/"/g, '').toLowerCase()] }], words(language));
			const count = items.filter(parseSearch(idea?.query ?? 'zzz')).length;
			// Quotation marks cannot be typed in the search
			if (!name.includes('"')) expect([field, name, count > 0]).toEqual([field, name, true]);
		}
	});
});

it('adds nothing hidden for who uses the essentials', () => {
	for (const feature of ['resume', 'selectMany', 'moreFilters', 'searchIdeas', 'sidebar'] as const) {
		expect(FEATURES).toContain(feature);
		expect(NOT_ESSENTIAL).not.toContain(feature);
		expect(Object.values(INTERESTS).flat()).not.toContain(feature);
	}
});
