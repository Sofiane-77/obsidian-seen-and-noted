import { describe, expect, it } from 'vitest';
import { byDate, nextTitles, toggleFollowed } from '../src/modules/screen/domain/follow';
import { hasFeature } from '../src/modules/screen/domain/features';
import type { Person } from '../src/modules/screen/domain/person';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';

const credit = (id: number, date: string | null, changes: Partial<Person['credits'][number]> = {}): Person['credits'][number] => ({
	id, type: 'Movie', title: `Film ${id}`, year: '', posterPath: null, overview: '', genreIds: [], average: null, votes: 0, role: 'Hero', isCast: true, isSelf: false, date, ...changes,
});
const person = (name: string, credits: Person['credits']): Person => ({ id: 1, name, photoPath: null, born: null, died: null, biography: '', credits });

describe('people the user follows', () => {
	it('follows, then stops', () => {
		const followed = toggleFollowed([{ id: 1, name: 'A' }], { id: 2, name: 'B' });
		expect(followed).toEqual([{ id: 1, name: 'A' }, { id: 2, name: 'B' }]);
		expect(toggleFollowed(followed, { id: 1, name: 'Renamed' })).toEqual([{ id: 2, name: 'B' }]);
	});
	it('keeps only what is needed of a person', () => {
		expect(toggleFollowed([], person('A', [credit(1, null)]))).toEqual([{ id: 1, name: 'A' }]);
	});
	it('keeps the titles to come, the day itself included', () => {
		const titles = nextTitles([person('A', [credit(1, '2026-12-25'), credit(2, '2026-12-26'), credit(3, null), credit(4, '2027-05-01')])], '2026-12-26');
		expect(titles.map(({ id }) => id)).toEqual([2, 4]);
	});
	it('says once a title that two of them share', () => {
		const titles = nextTitles([
			person('Denis', [credit(1, '2027-01-01', { role: 'Director', isCast: false })]),
			person('Zendaya', [credit(1, '2027-01-01'), credit(1, '2027-02-01', { type: 'Series', role: 'Creator', isCast: false })]),
		], '2026-12-26');
		expect(titles.map(({ type, people }) => [type, people])).toEqual([
			['Movie', [{ name: 'Denis', part: 'director' }, { name: 'Zendaya', part: 'cast' }]],
			['Series', [{ name: 'Zendaya', part: 'creator' }]],
		]);
	});
	it.each(['Self', 'Self (archive footage)', 'Himself', 'Elle-même', 'Lui-même'])('leaves out "%s"', role => {
		expect(nextTitles([person('A', [credit(1, '2027-01-01', { role })])], '2026-12-26')).toEqual([]);
	});
	it.each(['Selfridge', 'Hero', ''])('keeps "%s"', role => {
		expect(nextTitles([person('A', [credit(1, '2027-01-01', { role })])], '2026-12-26')).toHaveLength(1);
	});
	it('sorts by date, then by title', () => {
		const titles = nextTitles([person('A', [credit(2, '2027-03-01'), credit(3, '2027-01-01'), credit(1, '2027-03-01')])], '2026-12-26').sort(byDate);
		expect(titles.map(({ id }) => id)).toEqual([3, 1, 2]);
	});
	it('reads the whole date from TMDB', async () => {
		const client = new TmdbClient(async () => ({ status: 200, headers: {}, json: { name: 'A', combined_credits: { cast: [
			{ id: 1, media_type: 'movie', title: 'X', release_date: '2027-03-01', character: 'Hero' }, { id: 2, media_type: 'tv', name: 'Y', first_air_date: '2027-04-01' }, { id: 3, media_type: 'movie', title: 'Z', release_date: '' },
		] } } }), () => ({ apiKey: 'k', language: 'fr-FR' }));
		expect((await client.person(1)).credits.map(({ date }) => date)).toEqual(['2027-03-01', '2027-04-01', null]);
	});
	it('goes away with "Coming up"', () => {
		expect(hasFeature([], 'follow')).toBe(true);
		expect(hasFeature(['upcoming'], 'follow')).toBe(false);
	});
});
