import { describe, expect, it, vi } from 'vitest';
import { findBookNote } from '../src/modules/screen/domain/bookNote';
import type { HttpResponse } from '../src/modules/screen/providers/tmdb';
import { backgroundQuery, readBackground, WikidataClient } from '../src/modules/screen/providers/wikidata';

const cell = (value: string) => ({ value });
const award = (name: string, links: number) => ({ item: cell(`a/${name}`), itemLabel: cell(name), links: cell(String(links)) });
const book = (id: string, name: string, author: string) => ({ item: cell(id), itemLabel: cell(name), authorLabel: cell(author) });
const answer = (...bindings: object[]) => ({ results: { bindings } });

describe('awards and books', () => {
	it('puts the best known award first', () => {
		expect(readBackground(answer(award('Dorian Award', 1), award('oscar du meilleur film', 74), award('Palme d’or', 75))).awards)
			.toEqual(['Palme d’or', 'Oscar du meilleur film', 'Dorian Award']);
	});
	it('gathers the authors of a book', () => {
		expect(readBackground(answer(book('Q1', 'De bons présages', 'Terry Pratchett'), book('Q1', 'De bons présages', 'Neil Gaiman'), award('X', 0)))).toEqual({
			awards: ['X'], books: [{ title: 'De bons présages', authors: ['Terry Pratchett', 'Neil Gaiman'] }],
		});
	});
	it('leaves out what has no name', () => {
		expect(readBackground(answer(award('Q12345', 3), book('Q1', 'Dune', 'Q99')))).toEqual({ awards: [], books: [{ title: 'Dune', authors: [] }] });
	});
	it.each([null, {}, { results: {} }, answer()])('has nothing for %j', json => {
		expect(readBackground(json)).toEqual({ awards: [], books: [] });
	});
	it('asks with the right number, in the language of the user', () => {
		expect(backgroundQuery('Movie', 238, 'fr-FR')).toMatch(/wdt:P4947 "238"[\s\S]*"fr,mul,en"/);
		expect(backgroundQuery('Series', 1396, 'x"}')).toMatch(/wdt:P4983 "1396"[\s\S]*"en,mul,en"/);
	});
});

describe('Wikidata', () => {
	function setup(answers: (Partial<HttpResponse> | Error)[]) {
		const get = vi.fn(async () => {
			const next = answers.shift() ?? {};
			if (next instanceof Error) throw next;
			return { status: 200, headers: {}, json: answer(), ...next };
		});
		return { client: new WikidataClient(get, () => 'fr-FR'), get };
	}
	it('asks once for a title, also when it has nothing', async () => {
		const { client, get } = setup([]);
		await client.background('Movie', 1);
		expect(await client.background('Movie', 1)).toEqual({ awards: [], books: [] });
		await client.background('Series', 1);
		expect(get).toHaveBeenCalledTimes(2);
	});
	it.each([[new Error('net')], [{ status: 500 }], [{ json: null }]])('stays quiet after %j, and tries again', async failure => {
		const { client, get } = setup([failure]);
		expect(await client.background('Movie', 1)).toBeNull();
		expect(await client.background('Movie', 1)).not.toBeNull();
		expect(get).toHaveBeenCalledTimes(2);
	});
	it('stops for a while when Wikidata asks to slow down', async () => {
		vi.useFakeTimers();
		const { client, get } = setup([{ status: 429 }]);
		await client.background('Movie', 1);
		expect(await client.background('Movie', 2)).toBeNull();
		expect(get).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(11 * 60 * 1000);
		expect(await client.background('Movie', 2)).not.toBeNull();
		vi.useRealTimers();
	});
});

describe('the note of a book', () => {
	const note = (name: string, aliases: string[] = []) => ({ path: `${name}.md`, name, aliases });
	it.each([
		['the same name', [note('Autre'), note('shining')], 'shining.md'],
		['an alias', [note('L’enfant lumière', ['Shining'])], 'L’enfant lumière.md'],
		['the name with the author', [note('Stephen King - Shining')], 'Stephen King - Shining.md'],
		['the exact name before the one with the author', [note('Shining, King'), note('Shining')], 'Shining.md'],
	])('is found by %s', (_, notes, path) => {
		expect(findBookNote('Shining', ['Stephen King'], notes)).toBe(path);
	});
	it.each([[[note('Shining (analyse du film)')]], [[note('Stephen King')]], [[]]])('is not guessed from %j', notes => {
		expect(findBookNote('Shining', ['Stephen King'], notes)).toBeNull();
	});
});
