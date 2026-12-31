import { describe, expect, it } from 'vitest';
import { backgroundDetails, keptChanges, readKept } from '../src/modules/screen/domain/keptDetails';

const found = { imdb: 8.3, rottenTomatoes: 81, metacritic: 74, tagline: 'One shall fall', awards: ['A', 'B', 'C', 'D'], basedOn: ['Dune (Frank Herbert)'] };

describe('details kept in the note', () => {
	it('writes what is missing, three awards at most', () => {
		expect(keptChanges({ Title: 'x' }, found)).toEqual({ imdb_rating: 8.3, rotten_tomatoes: 81, metacritic: 74, tagline: 'One shall fall', awards: ['A', 'B', 'C'], based_on: ['Dune (Frank Herbert)'] });
		expect(keptChanges({}, { imdb: null, tagline: '', awards: [] })).toEqual({});
	});
	it('never repeats what the note says under another name', () => {
		const note = { imdbRating: 8.1, RottenTomatoes: '80%', Metascore: '74/100', Tagline: 'x', Awards: 'Won 2 Oscars', sourceBook: 'Dune' };
		expect(keptChanges(note, found)).toEqual({});
		expect(keptChanges(note, found, true)).toEqual({});
		expect(readKept(note)).toEqual({ imdb: 8.1, rottenTomatoes: 80, metacritic: 74, tagline: 'x', awards: ['Won 2 Oscars'], basedOn: ['Dune'], banner: '', seasons: '', roles: [] });
	});
	it('fills ours when the other one is empty', () => {
		expect(keptChanges({ scoreImdb: null, 'IMDb Rating': '' }, { imdb: 7 })).toEqual({ imdb_rating: 7 });
	});
	it('keeps following ours when the user gave it another name', () => {
		expect(keptChanges({ imdb_rating: 7, 'IMDb rating': 7 }, { imdb: 7.5 })).toEqual({ imdb_rating: 7.5 });
	});
	it('follows a rating only when it really moves', () => {
		const note = { imdb_rating: 8.2, rotten_tomatoes: 80, metacritic: 70 };
		expect(keptChanges(note, { imdb: 8.3, rottenTomatoes: 81, metacritic: 74 })).toEqual({ metacritic: 74 });
		expect(keptChanges({ imdb_rating: 8.1 }, { imdb: 8.3 })).toEqual({ imdb_rating: 8.3 });
	});
	it('leaves a rating written as text by someone', () => {
		expect(keptChanges({ metacritic: '50/100' }, found)).not.toHaveProperty('metacritic');
	});
	it('changes the sentences only when asked to', () => {
		expect(keptChanges({ tagline: 'Un seul restera' }, { tagline: 'One shall fall' })).toEqual({});
		expect(keptChanges({ tagline: 'Un seul restera' }, { tagline: 'One shall fall' }, true)).toEqual({ tagline: 'One shall fall' });
	});
	it('reads ratings in any form, never an impossible one', () => {
		expect(readKept({ imdb_rating: '8,3/10', rotten_tomatoes: '4/5' })).toMatchObject({ imdb: 8.3, rottenTomatoes: 80 });
		expect(readKept({ imdb_rating: 83, metacritic: 'N/A', rotten_tomatoes: '4/0' })).toMatchObject({ imdb: null, metacritic: null, rottenTomatoes: null });
	});
	it('says the book with its authors', () => {
		expect(backgroundDetails({ awards: [], books: [{ title: 'Dune', authors: ['Frank Herbert'] }, { title: 'X', authors: [] }] })).toEqual({ awards: [], basedOn: ['Dune (Frank Herbert)', 'X'] });
	});
});
