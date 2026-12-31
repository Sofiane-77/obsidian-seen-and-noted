import { describe, expect, it } from 'vitest';
import { parseMedia } from '../src/modules/screen/domain/media';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { restartProperties } from '../src/modules/screen/domain/restart';
import { endStop, minutesLeft } from '../src/modules/screen/domain/stopped';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';

const heat = { Type: 'Movie', 'TMDB ID': 949, Title: 'Heat', Status: 'In Progress', Duration: 170, stopped_at: 72 };

describe('where a movie was left', () => {
	it('is read from the note, with the time left', () => {
		const media = parseMedia('Heat.md', heat)!;
		expect(media.stoppedAt).toBe(72);
		expect(minutesLeft(media)).toBe(98);
		expect(parseMedia('Heat.md', { ...heat, stopped_at: 'later' })?.stoppedAt).toBeNull();
	});
	it('says nothing without the length, or past the end', () => {
		expect(minutesLeft({ stoppedAt: 72, runtime: null })).toBeNull();
		expect(minutesLeft({ stoppedAt: 170, runtime: 170 })).toBeNull();
	});
	it('goes away with the end of the movie or the watchlist, not with a pause', () => {
		expect('stopped_at' in endStop(heat, { Status: 'Watched' })).toBe(true);
		expect('stopped_at' in endStop(heat, { Status: 'Watchlist' })).toBe(true);
		expect(endStop(heat, { Status: 'Paused' })).toEqual({});
		expect(endStop(heat, { Rating: 4 })).toEqual({});
		expect(endStop({ Status: 'In Progress' }, { Status: 'Watched' })).toEqual({});
	});
	it('is kept when two notes become one', () => {
		expect(mergeProperties({ ...heat, stopped_at: undefined }, heat).changes).toMatchObject({ stopped_at: 72 });
		expect(mergeProperties({ ...heat, Status: 'Watched', stopped_at: undefined }, heat).changes['stopped_at']).toBeUndefined();
	});
});

it('keeps the first of two days of adding', () => {
	expect(mergeProperties({ ...heat, added: '2026-05-01' }, { ...heat, added: '2025-05-01' }).changes).toMatchObject({ added: '2025-05-01' });
	expect('added' in mergeProperties({ ...heat, added: '2025-05-01' }, { ...heat, added: '2026-05-01' }).changes).toBe(false);
});

it('starts a show again for later when it is in the watchlist', () => {
	const seasons = [{ season: 1, episodes: 2 }];
	const show = { Type: 'Series', seen_episodes: ['S1E1-2'], episodes_seen: 2 };
	const later = restartProperties({ ...show, Status: 'Watchlist' }, seasons);
	expect(later).toMatchObject({ seen_episodes: [], episodes_seen: 0 });
	expect('Status' in later).toBe(false);
	expect(restartProperties({ ...show, Status: 'Complete' }, seasons)['Status']).toBe('In Progress');
});

it('puts the exact title first in a search', async () => {
	const movie = (id: number, title: string, year: string) => ({ id, media_type: 'movie', title, release_date: `${year}-01-01` });
	const client = new TmdbClient(() => Promise.resolve({ status: 200, headers: {}, json: { results: [movie(1, 'MASH', '1970'), movie(2, 'M', '1931'), movie(3, 'M', '1951')] } }), () => ({ apiKey: 'k', language: 'en' }));
	expect((await client.search('m')).map(({ id }) => id)).toEqual([2, 3, 1]);
	expect((await client.search('M 1951'))[0]?.id).toBe(3);
});
