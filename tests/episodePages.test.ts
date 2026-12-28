import { expect, it } from 'vitest';
import { pageBody, pageKey, pageName, pageProperties, parsePage } from '../src/domain/episodePages';
import { parseMedia } from '../src/domain/media';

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
