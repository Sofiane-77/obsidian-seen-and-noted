import { describe, expect, it } from 'vitest';
import { arrivals, checkTitle } from '../src/modules/screen/domain/availability';
import { favoritePeople } from '../src/modules/screen/domain/follow';
import { platformName, platformNames, sagaName, withShownNames } from '../src/modules/screen/domain/names';
import { parseSearch } from '../src/modules/screen/domain/search';
import { media } from './helpers';

describe('names', () => {
	it.each([['Netflix Standard with Ads', 'Netflix'], ['Amazon Prime Video with Ads', 'Amazon Prime Video'], ['HBO Max Amazon Channel', 'HBO Max'], ['Paramount+ Amazon Channel', 'Paramount Plus'],
		['Paramount Plus Premium', 'Paramount Plus'], ['Cine+ OCS Amazon Channel ', 'Cine+ OCS'], ['Canal+', 'Canal+'], ['TF1+', 'TF1+'], ['YouTube Premium', 'YouTube Premium'], ['Disney Plus', 'Disney Plus']])('platform %s', (name, expected) => {
		expect(platformName(name.trim())).toBe(expected);
	});
	it('can keep the channels apart, and be turned off', () => {
		const names = ['HBO Max', 'HBO Max Amazon Channel', 'Netflix', 'Netflix Standard with Ads'];
		expect(platformNames(names, { hiddenFeatures: [], mergeChannels: true })).toEqual(['HBO Max', 'Netflix']);
		expect(platformNames(names, { hiddenFeatures: [], mergeChannels: false })).toEqual(['HBO Max', 'HBO Max Amazon Channel', 'Netflix']);
		expect(platformNames(names, { hiddenFeatures: ['onePlatformName'], mergeChannels: true })).toEqual(names);
	});
	it.each([['John Wick Collection', 'John Wick'], ['OSS 117 - Saga', 'OSS 117'], ['Heat (Collection)', 'Heat'], ['The Saga of Tanya', 'The Saga of Tanya'], ['Collection', 'Collection'], ['', '']])('saga %s', (name, expected) => {
		expect(sagaName(name)).toBe(expected);
	});
	it('is still found with the words of the note', () => {
		const shown = withShownNames(media({ belongs_to_collection: 'John Wick Collection', 'Available On': 'Paramount Plus Premium' }), { hiddenFeatures: [], mergeChannels: true }, 'en-US');
		for (const query of ['saga:"john wick"', 'saga:"John Wick Collection"', 'on:paramount+', 'on:"paramount plus"']) expect(parseSearch(query)(shown)).toBe(true);
	});
	it('does not announce a platform that was there under another name', () => {
		const nameOf = (name: string) => platformName(name);
		const first = checkTitle(undefined, ['Netflix'], '2026-01-01');
		expect(arrivals(checkTitle(first, ['Netflix', 'Netflix Standard with Ads'], '2026-01-02'), ['Netflix'], '2026-01-02', nameOf)).toBeNull();
		expect(arrivals(checkTitle(first, ['HBO Max Amazon Channel'], '2026-01-02'), ['HBO Max'], '2026-01-02', nameOf)).toEqual({ platforms: ['HBO Max'], since: '2026-01-02' });
	});
	it('finds the people the user likes, not the ones seen by habit', () => {
		const film = (Title: string, Rating: number, Cast: string, tmdb = 1) => media({ Title, Rating, Cast, Director: 'Someone', 'TMDB ID': tmdb, Status: 'Watched' });
		const items = [film('A', 5, 'Good, Bad'), film('B', 5, 'Good', 2), film('C', 1, 'Bad', 3), film('D', 1, 'Bad', 4), film('E', 5, 'Once', 5)];
		expect(favoritePeople(items, 5).map(({ name, count }) => [name, count])).toEqual([['Good', 2], ['Someone', 5]].sort((a, b) => Number(a[1]) - Number(b[1])));
	});
});
