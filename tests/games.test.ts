import { describe, expect, it } from 'vitest';
import { agreement, answerOf, choicesFor, makeQuestion, oldRatings, readTier } from '../src/modules/screen/domain/games';
import { media } from './helpers';

const film = (title: string, values = {}) => media({ Title: title, ...values }, `${title}.md`);

describe('games', () => {
	it('knows a tier list that was saved', () => {
		expect(['S', ' a ', 'great', '', 'E'].map(readTier)).toEqual(['S', 'A', null, null, null]);
	});
	it('compares a ranking with the ratings', () => {
		expect(agreement([5, 4, 3])).toBe(1);
		expect(agreement([3, 4, 5])).toBe(0);
		expect(agreement([5, 3, 4, null])).toBeCloseTo(2 / 3);
		expect([agreement([4, 4]), agreement([null, 5]), agreement([])]).toEqual([null, null, null]);
	});
	it('offers the answer once, among titles of the same kind', () => {
		const answer = film('Heat');
		const all = [answer, film('Heat'), film('Ran'), film('Fargo', { Type: 'Series' }), film('Jaws'), film('Se7en')];
		const choices = choicesFor(answer, all, 4).map(({ title }) => title);
		expect([...choices].sort()).toEqual(['Heat', 'Jaws', 'Ran', 'Se7en']);
		expect(choicesFor(answer, [answer, film('Ran')], 4)).toHaveLength(2);
	});
	it('only asks what has one right answer', () => {
		const same = { 'Avg vote': 7, Duration: '100 minutes', release_date: '2000-01-01' };
		expect(makeQuestion([film('A', same), film('B', same)])).toBeNull();
		for (let i = 0; i < 30; i++) {
			const asked = makeQuestion([film('A', same), film('B', { ...same, Duration: '90 minutes' }), film('C'), film('D', { Type: 'Series', episode_runtime: 50 })]);
			expect(asked?.question).toBe('runtime');
			expect(asked && [asked.left, asked.right].map(({ title }) => title).sort()).toEqual(['A', 'B']);
		}
		expect(answerOf(film('A', { 'Avg vote': 0 }), 'average')).toBeNull();
	});
	it('brings back old ratings only', () => {
		const now = Date.parse('2026-12-27');
		const dated = (title: string, date: string, Rating: number | null = 4) => film(title, { watched: [date], Rating });
		const old = Array.from({ length: 5 }, (_, i) => dated(`Old ${i}`, `202${i}-01-01`));
		expect(oldRatings([...old, dated('New', '2026-12-01'), dated('Not rated', '2020-01-01', null)], () => null, now)).toEqual(old);
		expect(oldRatings([dated('B', '2026-12-02'), dated('A', '2026-12-01')], () => null, now).map(({ title }) => title)).toEqual(['A']);
	});
});
