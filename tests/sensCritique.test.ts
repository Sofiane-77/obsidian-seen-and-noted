import { describe, expect, it, vi } from 'vitest';
import type { ImportedTitle } from '../src/modules/screen/domain/importedTitle';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import { findOnTmdb } from '../src/modules/screen/services/importer';
import type { ScreenModule } from '../src/modules/screen/module';
import { parisDay, readProduct, readUsername, SensCritiqueClient } from '../src/modules/screen/providers/sensCritique';
import type { HttpResponse } from '../src/modules/screen/providers/tmdb';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const product = (id: number, infos: object = { rating: 8, isDone: true }, more: object = {}) => ({ id, title: `Titre ${id}`, originalTitle: null, yearOfProduction: 1995, otherUserInfos: infos, ...more });
const page = (total: number, products: unknown[]): Partial<HttpResponse> => ({ json: { data: { user: { collection: { total, products } } } } });

function setup(answers: (Partial<HttpResponse> | Error)[]) {
	const asked: { username: string; universe: string; offset: number }[] = [];
	const client = new SensCritiqueClient(async (_url, body) => {
		asked.push((JSON.parse(body) as { variables: typeof asked[number] }).variables);
		const answer = answers.shift() ?? page(0, []);
		if (answer instanceof Error) throw answer;
		return { status: 200, headers: {}, json: null, ...answer };
	});
	return { client, asked };
}

describe('SensCritique', () => {
	it.each([
		['Sofa', 'Sofa'], [' @Sofa ', 'Sofa'], ['https://www.senscritique.com/Sofa/collection?page=2', 'Sofa'],
		['senscritique.com/Jean%20B', 'Jean B'], ['100%', '100%'], ['  ', ''],
	])('reads the name in %j', (value, name) => expect(readUsername(value)).toBe(name));

	it('reads the day in Paris, in summer and in winter', () => {
		expect(parisDay('2026-12-21T23:00:00.000Z')).toBe('2026-12-22');
		expect(parisDay('2026-07-13T22:00:00.000Z')).toBe('2026-07-14');
		expect(parisDay('2026-07-13T21:59:00.000Z')).toBe('2026-07-13');
		expect([null, '', 'soon'].map(parisDay)).toEqual([null, null, null]);
	});

	it('reads a film with its date, rating and review', () => {
		expect(readProduct(product(1, { rating: 9, isDone: true, isWished: true, dateDone: '2026-12-21T23:00:00.000Z', review: { bodyText: '<p>Un <strong>grand</strong> film</p>' } }, { originalTitle: 'Heat' }), 'Movie')).toMatchObject({
			type: 'Movie', title: 'Titre 1', original: 'Heat', language: 'fr-FR', year: 1995, rating: 4.5, isWatched: true, status: 'Watched', comment: '',
			viewings: [{ date: '2026-12-22', rating: null, comment: 'Un grand film' }],
		});
	});
	it('keeps the review of a film without a date', () => {
		expect(readProduct(product(1, { isDone: true, review: { bodyText: 'Bien' } }), 'Movie')).toMatchObject({ viewings: [], comment: 'Bien', rating: null });
	});
	it.each([
		[{ isDone: true }, 'Series', 'Complete', true], [{ isDone: true, isCurrent: true, rating: 7 }, 'Series', 'In Progress', false],
		[{ isWished: true }, 'Series', 'Watchlist', false], [{ isWished: true }, 'Movie', 'Watchlist', false], [{ rating: 3 }, 'Movie', 'Watched', true],
	] as const)('reads the status of %j (%s)', (infos, type, status, isWatched) => {
		expect(readProduct(product(1, infos), type)).toMatchObject({ status, isWatched });
	});
	it('leaves out what is neither seen nor wanted', () => {
		expect(readProduct(product(1, {}), 'Movie')).toBeNull();
		expect(readProduct({ id: 1, title: 'X', otherUserInfos: null }, 'Movie')).toBeNull();
		expect(readProduct(product(1, { isDone: true }, { title: null }), 'Movie')).toBeNull();
	});

	it('reads every page of both collections, each title once', async () => {
		const { client, asked } = setup([page(3, [product(1), product(2)]), page(3, [product(2), null]), page(1, [product(1)])]);
		const progress: number[][] = [];
		const titles = await client.collection('Sofa', { onProgress: (...values) => progress.push(values) });
		expect(titles?.map(({ type, title }) => [type, title])).toEqual([['Movie', 'Titre 1'], ['Movie', 'Titre 2'], ['Series', 'Titre 1']]);
		expect(asked.map(({ universe, offset }) => [universe, offset])).toEqual([['movie', 0], ['movie', 2], ['tvShow', 0]]);
		expect(progress).toEqual([[2, 3], [3, 3], [4, 4]]);
	});
	it('stops when a page is empty before the end', async () => {
		const { client, asked } = setup([page(900, [product(1)]), page(900, [])]);
		expect(await client.collection('Sofa')).toHaveLength(1);
		expect(asked).toHaveLength(3);
	});
	it('stops when the user leaves', async () => {
		const { client, asked } = setup([page(900, [product(1)])]);
		expect(await client.collection('Sofa', { isCancelled: () => true })).toBeNull();
		expect(asked).toHaveLength(1);
	});
	it.each([
		[new Error('net'), 'offline'], [{ status: 500 }, 'unavailable'], [{ json: null }, 'unavailable'], [{ json: { errors: [{ message: 'Unknown field' }] } }, 'unavailable'],
		[{ json: { data: { user: null } } }, 'unknown-user'], [{ json: { data: { user: { collection: null } } } }, 'unavailable'], [page(0, []), 'empty'],
	])('explains a problem (%j)', async (answer, code) => {
		await expect(setup([answer]).client.collection('Sofa')).rejects.toMatchObject({ code });
	});
	it('asks nothing without a name', async () => {
		const { client, asked } = setup([]);
		await expect(client.collection('')).rejects.toMatchObject({ code: 'unknown-user' });
		expect(asked).toEqual([]);
	});
});

describe('a title with two names', () => {
	const search = async (title: Partial<ImportedTitle>, answers: Record<string, string>) => {
		const asked: string[] = [];
		const plugin = { tmdb: { candidates: async (name: string, year: number | null, _type: string, language: string) => {
			asked.push(`${name}|${year}|${language}`);
			return answers[name] ? [{ id: 7, title: answers[name], originalTitle: '', year: '1995', votes: 100, posterPath: null }] : [];
		} } } as unknown as ScreenModule;
		return { found: await findOnTmdb(plugin, newTitle({ type: 'Movie', year: 1995, ...title })), asked };
	};
	it('is found by its original one first', async () => {
		expect(await search({ title: 'Les Évadés', original: 'Heat', language: 'fr-FR' }, { Heat: 'Heat' })).toEqual({ found: { type: 'Movie', id: 7 }, asked: ['Heat|1995|en-US'] });
	});
	it('is then looked for by its French one', async () => {
		const { found, asked } = await search({ title: 'Psycho-Pass', original: 'Saiko Pasu', language: 'fr-FR' }, { 'Psycho-Pass': 'Psycho-Pass' });
		expect(found).toEqual({ type: 'Movie', id: 7 });
		expect(asked).toEqual(['Saiko Pasu|1995|en-US', 'Saiko Pasu|null|en-US', 'Psycho-Pass|1995|fr-FR']);
	});
	it('is not looked for twice under the same name', async () => {
		expect((await search({ title: 'Heat', original: 'HEAT', language: 'fr-FR' }, {})).asked).toEqual(['Heat|1995|fr-FR', 'Heat|null|fr-FR']);
	});
	it('stays in English for the other sites', async () => {
		expect((await search({ title: 'Heat' }, { Heat: 'Heat' })).asked).toEqual(['Heat|1995|en-US']);
	});
});
