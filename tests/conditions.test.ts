import { describe, expect, it } from 'vitest';
import { conditionChoices, keepPossible, NO_CONDITIONS, withConditions, type Conditions } from '../src/modules/screen/domain/conditions';
import { media } from './helpers';

const film = (name: string, values = {}) => media({ Title: name, ...values }, `${name}.md`);
const titles = [
	film('Old short', { Genre: 'Comedy', Duration: '80', release_date: '1985-01-01', Rating: 4 }),
	film('Long', { Genre: 'Drama, War', Duration: '160', release_date: '1998-01-01', Rating: 2, Status: 'Watchlist', 'Available On': 'Netflix' }),
	film('Show', { Type: 'Series', Genre: 'Drama', Status: 'In Progress' }),
];
const names = (values: Partial<Conditions>) => withConditions(titles, { ...NO_CONDITIONS, ...values }).map(({ title }) => title);

describe('conditions', () => {
	it.each<[Partial<Conditions>, string[]]>([
		[{}, ['Old short', 'Long', 'Show']],
		[{ type: 'Series' }, ['Show']],
		[{ genres: ['Comedy', 'War'] }, ['Old short', 'Long']],
		[{ length: 90 }, ['Old short']],
		[{ length: 160 }, ['Old short']],
		[{ length: -150 }, ['Long']],
		[{ decade: 1980 }, ['Old short']],
		[{ seen: 'no' }, ['Long', 'Show']],
		[{ seen: 'yes' }, ['Old short']],
		[{ rating: 3 }, ['Old short']],
		[{ provider: 'Netflix' }, ['Long']],
		[{ search: '-comedy' }, ['Long', 'Show']],
		[{ genres: ['Drama'], type: 'Movie', seen: 'no' }, ['Long']],
		[{ genres: ['Comedy'], decade: 1990 }, []],
	])('%o', (values, expected) => expect(names(values)).toEqual(expected));

	it('only offers what the titles have', () => {
		expect(conditionChoices(titles)).toEqual({ genres: ['Comedy', 'Drama', 'War'], decades: [1990, 1980], providers: ['Netflix'], types: ['Movie', 'Series'], hasSeen: true, hasUnseen: true, hasRatings: true });
	});

	it('forgets what another list cannot meet, and keeps the rest', () => {
		const wanted: Conditions = { ...NO_CONDITIONS, genres: ['Comedy', 'War'], decade: 1980, seen: 'no', provider: 'Netflix', length: 120 };
		expect(keepPossible(wanted, titles.slice(1, 2))).toEqual({ ...NO_CONDITIONS, genres: ['War'], provider: 'Netflix', length: 120 });
	});
	it('keeps a genre chosen in the other language', () => {
		expect(keepPossible({ ...NO_CONDITIONS, genres: ['Comedy'] }, [media({ Genre: 'Comédie' })]).genres).toEqual(['Comédie']);
	});
});
