import { describe, expect, it, vi } from 'vitest';
vi.mock('obsidian', () => ({ getLanguage: () => 'fr', requestUrl: vi.fn() }));
import { COUNTRIES, countryName, guessCountry } from '../src/modules/screen/domain/countries';
import { readImport, type ImportOptions } from '../src/modules/screen/domain/imports';
import { parseMedia } from '../src/modules/screen/domain/media';
import { momentTitles } from '../src/modules/screen/services/moment';

describe('guessCountry', () => {
	it('trusts the clock before the language', () => {
		expect(guessCountry('Europe/Brussels', 'fr-FR')).toBe('BE');
		expect(guessCountry('America/New_York', 'fr')).toBe('US');
		expect(guessCountry('America/Argentina/Buenos_Aires', 'en-US')).toBe('AR');
	});
	it('falls back on the language', () => {
		expect(guessCountry('UTC', 'fr-CA')).toBe('CA');
		expect(guessCountry('', 'fr')).toBe('FR');
		expect(guessCountry('Etc/Unknown', '??')).toBe('US');
	});
	it('has a name for each country, once', () => {
		expect(new Set(COUNTRIES).size).toBe(COUNTRIES.length);
		expect(COUNTRIES.filter(code => countryName(code, 'fr') === code)).toEqual([]);
		for (const code of ['BE', 'CZ', 'GB', 'KR', 'VN', 'RE', 'NC']) expect(COUNTRIES).toContain(code);
	});
});

describe('columns the user explains', () => {
	const read = (text: string, options: ImportOptions = {}, name = 'mes films.csv') => readImport([{ name, text }], options);
	const text = 'Titre,Mon ressenti,Vu le,Humeur\nHeat,8,2024-03-05,calme\nRan,10,2024-03-06,\n';
	it('says what was read and what was not', () => {
		expect(read(text).columns).toEqual([
			{ name: 'Titre', field: 'title', example: 'Heat', isKept: false }, { name: 'Mon ressenti', field: '', example: '8', isKept: true },
			{ name: 'Vu le', field: 'watchedOn', example: '2024-03-05', isKept: false }, { name: 'Humeur', field: '', example: 'calme', isKept: true },
		]);
	});
	it('reads a column once it is explained', () => {
		const { titles, guessedScale } = read(text, { columns: { 'Mon ressenti': 'rating', Humeur: 'comment' } });
		expect(guessedScale).toBe(10);
		expect(titles.map(({ title, rating, viewings }) => [title, rating, viewings[0]?.comment])).toEqual([['Heat', 4, 'calme'], ['Ran', 5, '']]);
	});
	it('leaves a column out and gives a field to one column only', () => {
		expect(read(text, { columns: { 'Vu le': '' } }).titles[0]?.viewings).toEqual([]);
		const { columns } = read('Title,Rating10,Other\nHeat,8,4\n', { columns: { Other: 'rating' } });
		expect(columns.map(({ field }) => field)).toEqual(['title', '', 'rating']);
	});
	it('asks for the titles when no column has a known name', () => {
		const lost = read('Oeuvre,Vu\nHeat,oui\n');
		expect([lost.titles.length, lost.columns.map(({ name }) => name)]).toEqual([0, ['Oeuvre', 'Vu']]);
		expect(read('Oeuvre,Vu\nHeat,oui\n', { columns: { Oeuvre: 'title' } }).titles[0]).toMatchObject({ title: 'Heat', isWatched: true });
		expect(read('nothing here', {}, 'note.txt').columns).toEqual([]);
	});
	it('says nothing of the exports of known sites', () => {
		expect(read('Const,Title,Your Rating,Extra\ntt0113277,Heat,9,x\n').columns).toEqual([]);
	});
});

describe('what is popular, without what was seen', () => {
	const setup = (hideSeenMoment: boolean, perPage = 20) => {
		const calls: number[] = [];
		const seen = parseMedia('a.md', { Type: 'Movie', Title: 'a', 'TMDB ID': 1, Status: 'Watched' });
		const waiting = parseMedia('b.md', { Type: 'Movie', Title: 'b', 'TMDB ID': 2, Status: 'Watchlist' });
		const plugin = {
			settings: { hideSeenMoment, country: 'BE' }, suggestions: { isRefused: (_: string, id: number) => id === 3 },
			library: { find: (_: string, id: number) => [seen, waiting].find(media => media?.tmdbId === id) },
			tmdb: { moment: (_list: string, _country: string, _today: string, pages: number) => { calls.push(pages); return Promise.resolve(Array.from({ length: pages * perPage }, (_, i) => ({ type: 'Movie', id: i + 1 }))); } },
		};
		return { calls, titles: momentTitles(plugin as never, 'films') };
	};
	it('fills the list with the next page', async () => {
		const { titles, calls } = setup(true);
		expect((await titles).map(({ id }) => id)).toEqual([2, ...Array.from({ length: 19 }, (_, i) => i + 4)]);
		expect(calls).toEqual([1, 2]);
	});
	it('keeps what was seen unless asked', async () => expect((await setup(false).titles).slice(0, 3).map(({ id }) => id)).toEqual([1, 2, 4]));
	it('stops on short lists', async () => {
		const { titles, calls } = setup(true, 2);
		await titles;
		expect(calls).toEqual([1, 2, 3, 4]);
	});
});
