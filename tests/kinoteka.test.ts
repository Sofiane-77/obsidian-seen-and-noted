import { describe, expect, it } from 'vitest';
import { CinemetaClient } from '../src/modules/screen/providers/cinemeta';
import { readNotes } from '../src/modules/screen/domain/pluginImports';

describe('IMDb rating without a key', () => {
	const make = (json: unknown, status = 200) => {
		const urls: string[] = [];
		return { urls, client: new CinemetaClient(url => { urls.push(url); return json instanceof Error ? Promise.reject(json) : Promise.resolve({ status, headers: {}, json }); }) };
	};
	it('is asked once a day', async () => {
		const { client, urls } = make({ meta: { id: 'tt0113277', imdbRating: '8.3' } });
		expect([await client.imdbRating('Movie', 'tt0113277'), await client.imdbRating('Movie', 'tt0113277')]).toEqual([8.3, 8.3]);
		expect(urls).toEqual(['https://v3-cinemeta.strem.io/meta/movie/tt0113277.json']);
	});
	it('is left out when it is not sure', async () => {
		for (const answer of [{ meta: { id: 'tt2', imdbRating: '8.3' } }, { meta: { id: 'tt1', imdbRating: '' } }, {}, null, new Error('net')]) expect(await make(answer).client.imdbRating('Series', 'tt1')).toBeNull();
		expect(await make(null, 503).client.imdbRating('Series', 'tt1')).toBeNull();
	});
});

describe('notes of Obsidianz Кинотека', () => {
	const read = (properties: Record<string, unknown>, text = '') => readNotes([{ path: 'a.md', properties: { title: 'Схватка', original_title: 'Heat', type: 'Фильм', year: 1995, hdrezka_url: '', my_rating: 9, ...properties }, text }])[0]?.read(10)[0];
	it('reads the status, the rating and the review', () => {
		expect(read({ status: 'Просмотрено', watched_date: '2026-01-05' }, '# Схватка\n\n## 💬 Мои впечатления\n\nОтлично')).toMatchObject({ type: 'Movie', original: 'Heat', status: 'Watched', rating: 4.5, viewings: [{ date: '2026-01-05', comment: 'Отлично' }], comment: '' });
		expect(read({ status: 'Хочу посмотреть', my_rating: null }, '## 💬 Мои впечатления\n\n_Добавьте сюда свои мысли после просмотра..._\n')).toMatchObject({ status: 'Watchlist', rating: null, comment: '' });
		expect(['Смотрю', 'Брошено', 'Любимое'].map(status => read({ status, type: 'Сериал' })?.status)).toEqual(['In Progress', 'Incomplete', 'Complete']);
	});
});
