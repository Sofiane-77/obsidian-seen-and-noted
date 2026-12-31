import { describe, expect, it } from 'vitest';
import { FriendIndex, readFriend, scoreTogether, writeFriend, type FriendList } from '../src/modules/screen/domain/together';
import { tasteOf } from '../src/modules/screen/domain/taste';
import type { Media } from '../src/modules/screen/domain/media';
import { media as parsed } from './helpers';

const media = (more: Partial<Media>): Media => ({ ...parsed(), ...more });

const WORDS = { watchlist: 'To watch', seen: 'Seen' };
const title = (name: string, year: string, id: number | null, rating: number | null = null) => ({ title: name, year, type: id === null ? null : 'Movie' as const, id, rating });
const SAM: FriendList = {
	name: 'Sam', updated: '2026-12-31', watchlist: [title('Heat', '1995', 949), title('Home movie', '2001', null)], seen: [title('Dune', '2021', 438631, 4.5), title('Alien', '1979', 348), title('Clip', '', null)],
	taste: { mean: 3.4, genres: new Map([['18', 0.6], ['27', -1.2], ['35', 0.01]]), directors: new Map([['denis villeneuve', 0.8]]), actors: new Map() },
};
// The properties as Obsidian reads them
const properties = (text: string) => {
	const [, head = ''] = /^---\n([\s\S]*?)\n---/.exec(text) ?? [];
	const tastes = head.split('\n').filter(line => line.startsWith('  - ')).map(line => JSON.parse(line.slice(4)) as string);
	return { name: 'Sam', updated: '2026-12-31', mean: Number(/^mean: (.+)$/m.exec(head)?.[1]), ...(tastes.length > 0 ? { tastes } : {}) };
};

describe('the list of someone', () => {
	it('is the same once sent and read', () => {
		const text = writeFriend(SAM, WORDS);
		expect(text).toContain('- Dune (2021) – https://www.themoviedb.org/movie/438631 – ✓ 4.5/5');
		const read = readFriend(text, properties(text));
		expect(read).toMatchObject({ name: 'Sam', updated: '2026-12-31', watchlist: SAM.watchlist, seen: SAM.seen });
		// A taste that says nothing is left out
		expect(Array.from(read.taste?.genres ?? [])).toEqual([['27', -1.2], ['18', 0.6]]);
		expect(read.taste?.directors.get('denis villeneuve')).toBe(0.8);
		expect(readFriend(text.replace(/\n/g, '\r\n'), properties(text)).seen).toHaveLength(3);
	});
	it('can be a simple list, with or without ratings', () => {
		const read = readFriend('My list\n\n1. Heat (1995)\n2. Dune (2021) – 9/10\n3. Alien (1979) 4,5/5');
		expect(read.watchlist.map(({ title }) => title)).toEqual(['Heat']);
		expect(read.seen.map(({ title, rating }) => [title, rating])).toEqual([['Dune', 4.5], ['Alien', 4.5]]);
		expect(readFriend('Heat\nRan').watchlist).toHaveLength(2);
		expect(readFriend('')).toMatchObject({ watchlist: [], seen: [], taste: null });
	});
	it('brings nothing that runs in a note', () => {
		const read = readFriend('- <%* evil %> `dv` [[x]] Heat (1995)\n- Ran <img src=x>', { name: '<b>Sam</b> [[a]]', tastes: ['genre 18 +9', 'oops', 3], mean: 'x' });
		const text = writeFriend(read, WORDS);
		expect(text).not.toMatch(/<%|`|\[\[|<img|<b>/);
		expect(read.taste).toMatchObject({ mean: 3 });
	});
});

describe('choosing together', () => {
	const sam = new FriendIndex(SAM);
	it('knows what they want and what they have seen, even without a number', () => {
		expect(sam.wants(media({ tmdbId: 949 }))).toBe(true);
		expect(sam.wants(media({ tmdbId: 5, title: 'Home Movie', year: 2001 }))).toBe(true);
		expect(sam.hasSeen(media({ tmdbId: 348 }))).toBe(true);
		expect(sam.hasSeen(media({ type: 'Series', tmdbId: 348, title: 'Other' }))).toBe(false);
	});
	it('guesses with their own tastes', () => {
		const key = (name: string) => ({ Drama: '18', Horror: '27' })[name] ?? name;
		const score = (more: object) => sam.score(media({ tmdbId: 1, title: 'X', genres: [], directors: [], cast: [], average: null, ...more }), key) ?? 0;
		expect(score({ genres: ['Horror'] })).toBeLessThan(score({ genres: ['Drama'] }));
		expect(score({ directors: ['Denis Villeneuve'] })).toBeGreaterThan(score({}));
		expect(score({ tmdbId: 438631 })).toBe(4.5);
		expect(new FriendIndex({ ...SAM, taste: null }).score(media({ tmdbId: 1, title: 'X' }), key)).toBeNull();
	});
	it('does not bore anyone', () => {
		expect(scoreTogether([3.5, 3.5])).toBeGreaterThan(scoreTogether([5, 1.5]));
		expect(scoreTogether([4])).toBe(4);
	});
	it('sends tastes that say the same', () => {
		const taste = tasteOf([media({ rating: 5, directors: ['A'], genres: ['Drama'] }), media({ rating: 1, directors: ['B'], genres: ['Horror'] })]);
		const text = writeFriend({ ...SAM, taste }, WORDS);
		expect(text).toContain('"director a +0.80"');
	});
});
