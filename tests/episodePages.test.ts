import { expect, it } from 'vitest';
import { pageBody, pageKey, pageName, pageProperties, parsePage, seasonPageName, seasonPageProperties } from '../src/modules/screen/domain/episodePages';
import { parseMedia } from '../src/modules/screen/domain/media';

const episode = { season: 1, number: 3, name: 'A: "Muddy" Road', airDate: '2014-04-29', runtime: 50, overview: 'Line one.\n\n# Not a title' };

it('recognises its notes by their properties, not their name', () => {
	const properties = pageProperties(60622, '[[Fargo]]', episode);
	expect(parsePage(properties)).toEqual({ show: 60622, season: 1, number: 3 });
	expect(pageKey({ show: 60622, season: 0, number: 1 })).toBe('60622 S0E1');
	expect(parsePage({ ...properties, season: 0 })).toMatchObject({ season: 0 });
	expect([parsePage(undefined), parsePage({ 'seen-and-noted': 'list' }), parsePage({ 'seen-and-noted': 'episode', show_id: 1, episode: 2 })]).toEqual([null, null, null]);
	// Never a title of the library
	expect(parseMedia('Fargo S1E3.md', properties)).toBeNull();
});

it('writes a safe name and a safe text', () => {
	expect(pageName('What If...?', episode)).toBe('What If S1E3');
	expect(pageName('A/B: C', episode)).toBe('A B C S1E3');
	expect(pageBody(episode)).toBe('> Line one. # Not a title\n\n');
	expect(pageBody({ overview: '' })).toBe('');
	expect(pageProperties(1, 'x', { ...episode, airDate: null })).not.toHaveProperty('aired');
});

it('makes a note for a season, told apart from the ones of its episodes', () => {
	const properties = seasonPageProperties(60622, '[[Fargo]]', { season: 1, name: 'Season 1', episodes: [{ airDate: null }, { airDate: '2014-04-22' }, { airDate: '2014-04-15' }] });
	expect(properties).toMatchObject({ episodes: 3, aired: '2014-04-15', show: '[[Fargo]]' });
	const id = parsePage(properties);
	expect(id).toEqual({ show: 60622, season: 1, number: null });
	expect(id && pageKey(id)).toBe('60622 S1');
	expect(parsePage({ 'seen-and-noted': 'season', show_id: 1 })).toBeNull();
	expect(seasonPageName('What If...?', 0)).toBe('What If S0');
	expect(parseMedia('Fargo S1.md', properties)).toBeNull();
});
