import { describe, expect, it } from 'vitest';
import { challengePool, fillCard, fullLines, isMet, makeCard, matcherOf, viewingsOf, type BingoCard } from '../src/modules/screen/domain/bingo';
import { answerOf, answersTo, makeLinks, makeOrder, questionsAbout, rightOrder } from '../src/modules/screen/domain/games';
import { media } from './helpers';

const film = (name: string, values = {}) => media({ Title: name, ...values }, `${name}.md`);

describe('right order', () => {
	it('never has two titles with the same answer', () => {
		const titles = ['1990-01-01', '1990-01-01', '1991-01-01', '1992-01-01'].map((date, i) => film(`F${i}`, { release_date: date }));
		const order = makeOrder(titles, 3);
		expect(order?.question).toBe('release');
		expect(new Set(order?.titles.map(title => answerOf(title, 'release'))).size).toBe(3);
		expect(makeOrder(titles, 4)).toBeNull();
		expect(rightOrder([...titles].reverse(), 'release').map(({ year }) => year)).toEqual([1990, 1990, 1991, 1992]);
	});
});

describe('link', () => {
	const heat = film('Heat', { Director: 'Mann', Cast: 'Pacino, De Niro, Kilmer' });
	const irishman = film('The Irishman', { Director: 'Scorsese', Cast: 'Pacino, De Niro, Pesci' });
	it('offers one right answer only', () => {
		for (let i = 0; i < 50; i++) {
			const [link, ...others] = makeLinks([heat, irishman], 5);
			expect(others).toEqual([]);
			expect(link?.choices).toHaveLength(4);
			expect(link?.choices.filter(name => ['Pacino', 'De Niro'].includes(name))).toEqual([link?.person]);
		}
	});
	it('leaves out films of the same saga and libraries without a link', () => {
		const saga = ['One', 'Two'].map(name => film(name, { Cast: 'A, B, C, D, E', belongs_to_collection: 'Saga' }));
		expect(makeLinks(saga, 5)).toEqual([]);
		expect(makeLinks([heat, film('Alone', { Cast: 'X, Y, Z' })], 5)).toEqual([]);
		expect(makeLinks([], 5)).toEqual([]);
	});
});

describe('who is it', () => {
	const titles = [film('Old', { release_date: '1975-01-01', Genre: 'Drama, Crime' }), film('New', { release_date: '2015-01-01', Genre: 'Drama' })];
	it('only asks what can still remove a title', () => {
		const questions = questionsAbout(titles);
		expect(questions.get('genre')).toEqual(['Crime']);
		expect(questions.get('before')).toEqual(['1980', '1990', '2000', '2010']);
		expect(questions.has('show')).toBe(false);
		expect(questionsAbout(titles.slice(0, 1)).size).toBe(0);
		expect(questionsAbout([film('No date'), film('No date either')]).size).toBe(0);
	});
	it('starts with the names that remove the most titles', () => {
		const four = ['Drama, Crime', 'Drama, War', 'Drama, War', 'Comedy'].map((Genre, index) => film(`Film ${index}`, { Genre }));
		expect(questionsAbout(four).get('genre')).toEqual(['War', 'Comedy', 'Crime', 'Drama']);
	});
	it('always leads to one title when they differ', () => {
		const secret = titles[0];
		if (!secret) throw new Error('No title');
		let left = titles;
		for (let i = 0; i < 10 && left.length > 1; i++) {
			const [first] = questionsAbout(left);
			if (!first) break;
			const asked = { clue: first[0], value: first[1][0] ?? '' };
			left = left.filter(title => answersTo(title, asked) === answersTo(secret, asked));
		}
		expect(left).toEqual([secret]);
	});
});

describe('bingo', () => {
	const old = film('Old', { release_date: '1975-01-01', Duration: '80', Director: 'Mann', watched: ['2026-12-05'] });
	const card = (cells: string[], size = 2, done: string[] = []): BingoCard => ({ month: '2026-12', size, cells, done });
	const names = (filled: ReturnType<typeof fillCard>) => filled.map(value => value === 'hand' || value === null ? value : value.media.title);
	it('reads the viewings of the month', () => {
		expect(viewingsOf([old, film('Else', { watched: ['2026-11-30', '2027-12-01'] })], '2026-12')).toEqual([{ media: old, date: '2026-12-05' }]);
	});
	it('ticks one cell for a title, or all of them', () => {
		const viewings = viewingsOf([old], '2026-12');
		expect(names(fillCard(card(['short', 'before1980', 'long', 'saga']), viewings, [old], [], true))).toEqual(['Old', null, null, null]);
		expect(names(fillCard(card(['short', 'before1980', 'long', 'saga']), viewings, [old], [], false))).toEqual(['Old', 'Old', null, null]);
	});
	it('moves a title to make room for another', () => {
		const short = film('Short', { Duration: '70', release_date: '2001-01-01', watched: ['2026-12-20'] });
		const all = [old, short];
		expect(names(fillCard(card(['short', 'before1980']), viewingsOf(all, '2026-12'), all, [], true))).toEqual(['Short', 'Old']);
	});
	it('knows a new director from one already seen', () => {
		const viewing = { media: old, date: '2026-12-05' };
		expect(isMet('newDirector', viewing, [old])).toBe(true);
		expect(isMet('newDirector', viewing, [old, film('Later', { Director: 'Mann', watched: ['2026-12-06'] })])).toBe(true);
		expect(isMet('newDirector', viewing, [old, film('Before', { Director: 'Mann', watched: ['2020-01-01'] })])).toBe(false);
		expect(isMet('newDirector', viewing, [old, film('Waiting', { Director: 'Mann', Status: 'Watchlist' })])).toBe(true);
	});
	it('takes the challenges of the user first, by search or by hand', () => {
		const own = [{ name: 'Mann', search: 'mann' }, { name: 'At the cinema', search: '' }];
		const made = makeCard('2026-12', 3, challengePool([old], own, false));
		expect(made.cells).toHaveLength(9);
		expect(made.cells).toEqual(expect.arrayContaining(['own:Mann', 'own:At the cinema']));
		expect(made.cells).not.toContain('company');
		expect(names(fillCard(card(['own:Mann', 'own:At the cinema'], 2, ['own:At the cinema']), viewingsOf([old], '2026-12'), [old], own, true))).toEqual(['Old', 'hand']);
		expect(matcherOf('gone', [], [])?.({ media: old, date: '2026-12-05' })).toBe(false);
	});
	it('has enough challenges for the largest card, without a double', () => {
		const pool = challengePool([film('A', { Genre: 'Drama, Horror' })], [], false);
		expect(pool.length).toBeGreaterThanOrEqual(16);
		expect(new Set(pool).size).toBe(pool.length);
	});
	it('counts lines', () => {
		expect(fullLines([true, true, true, false, true, false, true, false, false], 3)).toEqual([[0, 1, 2], [2, 4, 6]]);
		expect(fullLines(Array.from({ length: 16 }, () => true), 4)).toHaveLength(10);
	});
});
