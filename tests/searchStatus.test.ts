import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useOwnStatuses, type Media } from '../src/modules/screen/domain/media';
import { parseSearch, plainWords, useOwnWords } from '../src/modules/screen/domain/search';
import { en, fr } from '../src/modules/screen/i18n';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const make = (Title: string, Status: string, more = {}) => media({ Title, Status, Rating: 0, ...more }, `${Title}.md`);
// Before the titles: their status is read with them
useOwnStatuses(() => [{ name: 'This summer', as: 'Watchlist', type: '' }, { name: 'Classics', as: 'Watched', type: '' }, { name: 'Favorite', as: 'Watched', type: '' }, { name: '🎄', as: 'Watchlist', type: '' }]);
const items: Media[] = [
	make('Later', 'Watchlist', { Genre: 'Drama', release_date: '1985-01-01' }), make('Summer', 'This summer'), make('Seen', 'Watched', { Rating: 4 }), make('Bare', 'Watched'),
	make('Whole', 'Complete', { Type: 'Series' }), make('Classic', 'Classics', { Type: 'Series' }), make('Now', 'In Progress', { Type: 'Series' }), make('Hold', 'Paused', { Type: 'Series' }),
	make('Left', 'Incomplete'), make('Typed', 'Borrowed'), make('Nothing', ''), make('Anime', 'Watchlist', { Type: 'Series', Genre: 'Animation', original_language: 'ja' }),
];
const names: Record<string, string> = { Paused: 'On ice' };
const own = (fields: unknown[] = []) => useOwnWords(() => ({ fields: fields as never, criteria: [], moods: () => [], statusName: status => names[status] ?? status }));
const found = (query: string) => items.filter(parseSearch(query)).map(({ title }) => title).join(' ');

beforeEach(() => { own(); });
afterEach(() => { useOwnWords(() => ({ fields: [], criteria: [], moods: () => [] })); });

describe('status, type and ratings in the search', () => {
	it.each([
		['status:watchlist', 'Later Summer Anime'], ['statut:à-voir', 'Later Summer Anime'], ['statut:"à voir"', 'Later Summer Anime'], ['is:to-watch', 'Later Summer Anime'], ['STATUS:Watchlist', 'Later Summer Anime'],
		['status:watched', 'Seen Bare Whole Classic'], ['est:vu', 'Seen Bare Whole Classic'], ['status:complete', 'Whole Classic'], ['statut:terminée', 'Whole Classic'],
		['status:"in progress"', 'Now'], ['status:in-progress', 'Now'], ['est:en-cours', 'Now'], ['statut:en-pause', 'Hold'], ['status:dropped', 'Left'], ['statut:abandonné', 'Left'],
		// The name the user gave to a usual one
		['status:on-ice', 'Hold'],
		['type:movie', 'Later Summer Seen Bare Left Typed Nothing'], ['type:série', 'Whole Classic Now Hold Anime'], ['est:film statut:abandonné', 'Left'], ['type:anime', 'Anime'],
		['is:rated', 'Seen'], ['est:noté', 'Seen'], ['is:watched is:unrated', 'Bare Whole Classic'], ['est:vu est:sans-note', 'Bare Whole Classic'],
		['status:none', 'Nothing'], ['statut:aucun', 'Nothing'],
	])('%s', (query, titles) => expect(found(query)).toBe(titles));

	it('the statuses of the user, and the ones only typed in a note', () => {
		expect(found('status:"this summer"')).toBe('Summer');
		expect(found('statut:this-summer')).toBe('Summer');
		expect(found('status:classics')).toBe('Classic');
		expect(found('status:borrowed')).toBe('Typed');
		expect([make('Tree', '🎄'), ...items].filter(parseSearch('status:🎄')).map(({ title }) => title)).toEqual(['Tree']);
		// While typing
		expect(found('status:summ')).toBe('Summer');
	});
	it('together, with the other words', () => {
		expect(found('type:movie status:watchlist')).toBe('Later Summer');
		expect(found('status:watchlist -status:this-summer -type:anime')).toBe('Later');
		expect(found('status:paused|status:dropped')).toBe('Hold Left');
		expect(found('status:watchlist genre:drama year:<1990')).toBe('Later');
		expect(found('-is:watched -is:to-watch type:series')).toBe('Now Hold');
		expect(found('status: type:')).toBe(found(''));
	});
	it('what worked before finds the same', () => {
		const heart = make('Heart', 'Watchlist', { favorite: true }), again = make('Again', 'Watched', { rewatch: true }), named = make('Named', 'Favorite');
		const all = [...items, heart, again, named, media({ Title: 'Type:Rider' }), media({ Title: 'Status:Pending' })];
		const titles = (query: string) => all.filter(parseSearch(query)).map(({ title }) => title);
		expect(titles('is:favorite')).toEqual(['Heart']);
		expect(titles('est:fav')).toEqual(['Heart']);
		expect(titles('is:rewatch')).toEqual(['Again']);
		expect(titles('is:watch')).toEqual(['Again']);
		expect(titles('is:anime')).toEqual(['Anime']);
		expect(titles('is:nothing')).toEqual([]);
		expect(titles('type:rider')).toEqual(['Type:Rider']);
		expect(titles('status:pending')).toEqual(['Status:Pending']);
	});
	it('a field of the user with this name comes first', () => {
		own([{ name: 'support', label: 'Type', kind: 'text', options: [] }, { name: 'Statut', label: '', kind: 'choice', options: ['Prêté'] }]);
		const disc = { ...make('Disc', 'Watchlist'), own: { support: 'DVD', Statut: 'Prêté' } };
		expect([disc, ...items].filter(parseSearch('type:dvd')).map(({ title }) => title)).toEqual(['Disc']);
		expect([disc, ...items].filter(parseSearch('statut:prêté')).map(({ title }) => title)).toEqual(['Disc']);
		// The other word still reaches ours
		expect(found('status:watchlist')).toBe('Later Summer Anime');
	});
	it('only leaves the title to add', () => {
		expect(plainWords('dune type:movie status:watchlist is:unrated')).toBe('dune');
		expect(plainWords('type:rider')).toBe('type:rider');
	});
	it('the examples of the help', () => {
		for (const words of [en as Record<string, string>, fr as Record<string, string>]) {
			expect(found(words['helpExample.toWatch.query'] ?? '')).toBe('Later Summer');
			expect(found(words['helpExample.status.query'] ?? '')).toBe('Bare Whole Classic');
		}
	});
});
