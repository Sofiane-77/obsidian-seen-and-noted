import { expect, it } from 'vitest';
import { refreshChanges, type TmdbDetails } from '../src/modules/screen/domain/properties';
import { isRunning, onlyCounts } from '../src/modules/screen/domain/refreshPreview';

const details: TmdbDetails = { id: 1, name: 'Fargo', overview: 'New text', genres: [{ name: 'Crime' }], number_of_episodes: 20, number_of_seasons: 2, last_air_date: '2026-12-29', in_production: false };
const options = { language: 'en-US', country: 'US', translateTitle: true };
const note = { Title: 'Mine', Type: 'Series', Rating: 4, Status: 'In Progress', watched: ['2026-01-01'], overview: 'Old text', total_episodes: 10, total_seasons: 1, in_production: 'Yes', episodes_seen: 10 };

it('writes the numbers of a show and nothing else', () => {
	expect(onlyCounts(refreshChanges(note, 'Series', details, options))).toEqual({ total_episodes: 20, total_seasons: 2, in_production: 'No' });
});

it('writes nothing when nothing is new or when TMDB does not know', () => {
	expect(onlyCounts(refreshChanges({ ...note, total_episodes: 20, total_seasons: 2, in_production: 'No' }, 'Series', details, options))).toEqual({});
	expect(onlyCounts(refreshChanges(note, 'Series', { ...details, number_of_episodes: 0, number_of_seasons: undefined, in_production: true }, options))).toEqual({});
});

it('only looks at the shows that have not ended', () => {
	expect(isRunning({ type: 'Series', tmdbId: 1 }, { in_production: 'Yes' })).toBe(true);
	expect(isRunning({ type: 'Series', tmdbId: 1 }, {})).toBe(true);
	expect(isRunning({ type: 'Series', tmdbId: 1 }, { in_production: 'No' })).toBe(false);
	expect(isRunning({ type: 'Series', tmdbId: null }, {})).toBe(false);
	expect(isRunning({ type: 'Movie', tmdbId: 1 }, {})).toBe(false);
});
