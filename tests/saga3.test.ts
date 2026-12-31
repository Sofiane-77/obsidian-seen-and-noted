import { describe, expect, it } from 'vitest';
import { replaceChanges } from '../src/modules/screen/domain/health';
import { networksOf, refreshChanges, tmdbProperties, type TmdbDetails } from '../src/modules/screen/domain/properties';
import { parseSearch } from '../src/modules/screen/domain/search';
import { hasSeveralTitles, parseSharedList } from '../src/modules/screen/domain/shareList';
import { computeStats } from '../src/modules/screen/domain/stats';
import { fillText, noteVariables } from '../src/modules/screen/domain/template';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';
import { media } from './helpers';

const KILL_BILL = [{ id: 3, title: 'Vol. 3' }, { id: 2, title: 'Vol. 2', release_date: '2003-11-20' }, { id: 1, title: 'Vol. 1', release_date: '2003-10-10' }];

function client({ parts = KILL_BILL as unknown[], isBroken = false, sagaNumbers = true } = {}) {
	const asked: string[] = [];
	const tmdb = new TmdbClient(async url => {
		const { pathname } = new URL(url);
		asked.push(pathname);
		if (pathname.includes('/collection/')) return isBroken ? { status: 404, headers: {}, json: {} } : { status: 200, headers: {}, json: { parts } };
		const id = Number(pathname.split('/').pop());
		return { status: 200, headers: {}, json: { id, title: `T${id}`, overview: 'x', belongs_to_collection: id < 9 ? { id: 7, name: 'Saga' } : null } };
	}, () => ({ apiKey: 'k', language: 'fr-FR', sagaNumbers }), () => Promise.resolve());
	return { tmdb, asked, number: async (id: number) => (await tmdb.noteDetails('Movie', id)).saga_number };
}

describe('number in the saga', () => {
	it('follows the day of release, also within a year', async () => {
		const { number, asked } = client();
		expect([await number(1), await number(2)]).toEqual([1, 2]);
		expect(asked.filter(path => path.includes('collection'))).toHaveLength(1);
	});
	it('says nothing when it is not sure', async () => {
		expect(await client().number(3)).toBeUndefined();
		expect(await client().number(4)).toBeUndefined();
		expect(await client({ parts: KILL_BILL.slice(2) }).number(1)).toBeUndefined();
	});
	it('never prevents a note', async () => {
		expect(await client({ isBroken: true }).tmdb.noteDetails('Movie', 1)).toMatchObject({ title: 'T1' });
	});
	it('asks nothing more when it is not wanted or there is no saga', async () => {
		const off = client({ sagaNumbers: false });
		await off.number(1);
		const alone = client();
		await alone.number(10);
		expect([...off.asked, ...alone.asked].filter(path => path.includes('collection'))).toEqual([]);
	});
	it('is only in the notes that need it and an update never loses it', () => {
		const film: TmdbDetails = { id: 1, title: 'A' };
		expect(tmdbProperties('Movie', film, 'fr-FR', 'FR')).not.toHaveProperty('saga_number');
		expect(tmdbProperties('Movie', { ...film, saga_number: 2 }, 'fr-FR', 'FR')).toMatchObject({ saga_number: 2 });
		const options = { language: 'fr-FR', country: 'FR', translateTitle: false };
		expect(refreshChanges({ Title: 'A', saga_number: 2 }, 'Movie', film, options)).not.toHaveProperty('saga_number');
		const wrong = { Title: 'A', saga_number: 2, network: 'HBO' };
		expect(replaceChanges(wrong, media(wrong), film, 'fr-FR', 'FR')).toMatchObject({ saga_number: '', network: '' });
	});
});

describe('original network', () => {
	const show: TmdbDetails = { id: 1, name: 'A', networks: ['HBO', 'Canal+', 'Sky', 'Fourth'].map(name => ({ name })) };
	it('is kept for shows only', () => {
		expect(networksOf(show)).toEqual(['HBO', 'Canal+', 'Sky']);
		expect(tmdbProperties('Series', show, 'fr-FR', 'FR')).toMatchObject({ network: 'HBO, Canal+, Sky' });
		expect(tmdbProperties('Movie', show, 'fr-FR', 'FR')).not.toHaveProperty('network');
		expect(tmdbProperties('Series', { id: 1 }, 'fr-FR', 'FR')).not.toHaveProperty('network');
	});
	it('is found, ranked and usable in a template', () => {
		const a = media({ Type: 'Series', Status: 'Complete', network: 'HBO', 'TMDB ID': 1 });
		const b = media({ Type: 'Series', Status: 'Complete', network: ['HBO', 'Sky'], 'TMDB ID': 2 });
		expect([parseSearch('chaîne:hbo')(a), parseSearch('network:hbo')(a), parseSearch('hbo')(a)]).toEqual([true, true, false]);
		expect(computeStats([a, b], null).networks.map(({ name, count }) => [name, count])).toEqual([['HBO', 2]]);
		const variables = noteVariables({ network: 'HBO, Sky', saga_number: 2 }, 'Series', 1, '', 'text');
		expect(fillText('{{chaîne}} {{network}} {{numéro saga}}', variables)).toBe('HBO, Sky HBO, Sky 2');
	});
});

describe('several titles at once', () => {
	const titles = (text: string, isTitles = true) => parseSharedList(text, isTitles).items.map(({ title }) => title);
	it('takes the first line for a title when the lines are alike', () => {
		expect(titles('Heat\n\nRan')).toEqual(['Heat', 'Ran']);
		expect(titles('Heat\n\nRan\n\nAlien', false)).toEqual(['Heat', 'Ran', 'Alien']);
		expect(parseSharedList('Best\n\nHeat\nRan', true)).toMatchObject({ name: 'Best', items: [{ title: 'Heat' }, { title: 'Ran' }] });
	});
	it('tells several titles from one that is shared', () => {
		expect([hasSeveralTitles('Heat\nRan'), hasSeveralTitles('Heat'), hasSeveralTitles('Heat\n'), hasSeveralTitles('')]).toEqual([true, false, false, false]);
		expect(hasSeveralTitles('Heat\nhttps://www.themoviedb.org/movie/949')).toBe(false);
		expect(hasSeveralTitles('Look at this\nhttps://www.imdb.com/title/tt0113277/')).toBe(false);
		expect(hasSeveralTitles('https://www.themoviedb.org/movie/949\nhttps://www.themoviedb.org/movie/11645')).toBe(true);
	});
});
