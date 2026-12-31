import { expect, it, vi } from 'vitest';
import { cleanLanguage, LANGUAGES } from '../src/modules/screen/domain/languages';
import { parseSearch } from '../src/modules/screen/domain/search';
import { en, fr } from '../src/modules/screen/i18n';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

it('follows Obsidian when the language typed by hand was not a code', () => {
	for (const value of ['français', 'French', '', null, 12]) expect(cleanLanguage(value)).toBe('');
	for (const value of ['fr', 'fr-FR', ' pt-BR ', 'fil-PH', ...LANGUAGES]) expect(cleanLanguage(value)).toBe(String(value).trim());
	expect(new Set(LANGUAGES).size).toBe(LANGUAGES.length);
});

it('gives examples of search that work, in both languages', () => {
	const good = media({ Genre: ['Drama', 'Comedy'], Cast: ['Robert De Niro'], release_date: '2012-01-01', Duration: '95 minutes', Rating: 4.5, watched: ['2026-05-01'], Status: 'Watched' });
	const old = media({ Genre: ['Comedy'], release_date: '1990-01-01', Status: 'To Watch' });
	const scary = media({ Genre: ['Horror'], release_date: '1990-01-01', Duration: '150 minutes', Rating: 2, Status: 'Watched' });
	for (const words of [en as Record<string, string>, fr as Record<string, string>]) {
		const query = (name: string) => (words[`helpExample.${name}.query`] ?? '').replace('{rating}', '4').replace('{year}', '2026');
		for (const name of ['words', 'genre', 'without', 'year', 'runtime', 'rating', 'watched']) {
			expect(query(name)).not.toBe('');
			expect(parseSearch(query(name))(good), query(name)).toBe(true);
			expect(parseSearch(query(name))(scary), query(name)).toBe(false);
		}
		expect(parseSearch(query('both'))(old)).toBe(true);
		expect(parseSearch(query('both'))(good)).toBe(false);
	}
});
