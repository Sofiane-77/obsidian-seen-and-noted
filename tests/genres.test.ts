import { describe, expect, it } from 'vitest';
import { fillCard, viewingsOf } from '../src/modules/screen/domain/bingo';
import { genreName, genreNames, isSameGenre, withOneGenreName } from '../src/modules/screen/domain/genres';
import { parseSearch } from '../src/modules/screen/domain/search';
import { media } from './helpers';

const film = media({ Genre: 'Comedy, Comédie, Action, Science-Fiction', watched: ['2026-12-01'] });

describe('genres', () => {
	it('gives one name in the language of the user', () => {
		expect(withOneGenreName(film, 'fr-FR').genres).toEqual(['Comédie', 'Action', 'Science-Fiction']);
		expect(withOneGenreName(film, 'en-US').genres).toEqual(['Comedy', 'Action', 'Science Fiction']);
		expect(withOneGenreName(film, 'es-ES').genres).toEqual(film.genres);
		expect(genreName('Noir', 'fr-FR')).toBe('Noir');
		expect(genreName('horror', 'fr-FR')).toBe('Horreur');
	});
	it('knows both names, and does not mix neighbours', () => {
		expect(genreNames('Drame')).toEqual(['Drama', 'Drame']);
		expect(genreNames('Noir')).toEqual(['Noir']);
		expect(isSameGenre('Comedy', 'Comédie')).toBe(true);
		expect(isSameGenre('Fantasy', 'Sci-Fi & Fantasy')).toBe(false);
		expect(isSameGenre('Music', 'Musical')).toBe(false);
	});
	it.each(['genre:comedy', 'genre:comédie', 'comedie', 'genre:"science fiction"', 'genre:science-fiction'])('finds it with %s', search => {
		expect(parseSearch(search)(withOneGenreName(film, 'fr-FR'))).toBe(true);
		expect(parseSearch(search)(withOneGenreName(film, 'en-US'))).toBe(true);
	});
	it('still ticks a bingo card made in the other language', () => {
		const all = [withOneGenreName(film, 'fr-FR')];
		expect(fillCard({ month: '2026-12', size: 1, cells: ['genre:Comedy'], done: [] }, viewingsOf(all, '2026-12'), all, [], true)[0]).not.toBeNull();
	});
});
