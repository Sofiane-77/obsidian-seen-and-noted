import { describe, expect, it } from 'vitest';
import { replaceChanges } from '../src/modules/screen/domain/health';
import { refreshChanges } from '../src/modules/screen/domain/properties';
import { bannerFileName, isCopy, pictureFolders, pictureKind } from '../src/modules/screen/domain/poster';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';
import { media } from './helpers';

const TMDB = 'https://image.tmdb.org/t/p/original/scene.jpg';
const details = { id: 1, title: 'Ran', overview: 'x', poster_path: '/p.jpg', backdrop_path: '/b.jpg' };

describe('banner of a title', () => {
	it('is read from the note', () => {
		expect(media().banner).toBe('');
		expect(media({ banner: TMDB }).banner).toBe(TMDB);
	});
	it('stays when the note is updated', () => {
		expect('banner' in refreshChanges({ banner: TMDB }, 'Movie', details, { language: 'fr-FR', country: 'FR', translateTitle: false })).toBe(false);
	});
	it('goes away with the wrong film, unless it is an image of the user', () => {
		const changes = replaceChanges({ banner: TMDB }, media({ banner: TMDB }), details, 'fr-FR', 'FR');
		expect('banner' in changes && changes['banner'] === undefined).toBe(true);
		expect('banner' in replaceChanges({}, media({ banner: '[[me.jpg]]' }), details, 'fr-FR', 'FR')).toBe(false);
	});
	it('has its own copy for each picture', () => {
		expect(bannerFileName(media())).toBe('movie-949-banner.jpg');
		expect(bannerFileName(media({ banner: TMDB }))).toBe('movie-949-banner-scene.jpg');
		expect(bannerFileName(media({ banner: '[[me.jpg]]' }))).toBeNull();
		expect(bannerFileName(media({ 'TMDB ID': null, tags: ['tvtracker'] }))).toBeNull();
	});
	it('keeps the part to show between the top and the bottom', () => {
		expect(media().bannerPosition).toBeNull();
		expect(media({ banner_position: 35 }).bannerPosition).toBe(35);
		expect(media({ banner_position: 400 }).bannerPosition).toBe(100);
	});
	it('only tidies the copies of this title, never the images of the user', () => {
		const film = { type: 'Movie', tmdbId: 949 } as const;
		const image = 'M7SUK85sKjaStg4TKhlAVyGlz3';
		expect([`movie-949-banner-${image}.jpg`, 'movie-949-banner.jpg', 'movie-949-banner-own.jpg', 'movie-949-banner-own-2.png', `movie-9490-banner-${image}.jpg`, `movie-949-${image}.jpg`].map(name => isCopy(name, film, 'banner')))
			.toEqual([true, true, false, false, false, false]);
		expect([`movie-949-${image}.jpg`, 'movie-949-own.jpg', 'movie-949-own-2.jpg', `movie-949-banner-${image}.jpg`, 'movie-949-banner.jpg', 'Heat.jpg'].map(name => isCopy(name, film, 'poster')))
			.toEqual([true, false, false, false, false, false]);
		expect(isCopy('banner-own.jpg', { type: 'Movie', tmdbId: null }, 'banner')).toBe(false);
	});
	it('comes first without a title written on it, a poster in the language of the user', async () => {
		const image = (file_path: string, iso_639_1: string | null) => ({ file_path, iso_639_1 });
		const json = { posters: [image('/en', 'en'), image('/none', null), image('/fr', 'fr')], backdrops: [image('/en', 'en'), image('/fr', 'fr'), image('/none', null)] };
		const client = new TmdbClient(() => Promise.resolve({ status: 200, headers: {}, json }), () => ({ apiKey: 'secret', language: 'fr-FR' }), () => Promise.resolve());
		expect(await client.pictures('Movie', 1, 'posters')).toEqual(['/fr', '/en', '/none']);
		expect(await client.pictures('Movie', 1, 'backdrops')).toEqual(['/none', '/fr', '/en']);
	});
});

describe('folders of the pictures', () => {
	const folders = (posterFolder: string, bannerFolder: string, isSharedFolder: boolean) => {
		const { posters, banners } = pictureFolders({ folder: 'Films', posterFolder, bannerFolder, isSharedFolder });
		return [posters, banners];
	};
	it('are two folders unless the user wants one', () => {
		expect(folders('', '', false)).toEqual(['Films/Posters', 'Films/Banners']);
		expect(folders('A', 'B', false)).toEqual(['A', 'B']);
	});
	it('are the one that was chosen when shared', () => {
		expect(folders('', '', true)).toEqual(['Films/Posters', 'Films/Posters']);
		expect(folders('A', '', true)).toEqual(['A', 'A']);
		expect(folders('', 'B', true)).toEqual(['B', 'B']);
		expect(folders('A', 'B', true)).toEqual(['A', 'A']);
	});
});

describe('pictures that can be moved', () => {
	it('are told apart, and the files of the user are left alone', () => {
		const names = (kind: string | null, ...list: string[]) => { for (const name of list) expect([name, pictureKind(name)]).toEqual([name, kind]); };
		names('poster', 'movie-949-xJHokMbljvjADYdit5fK5VQsXEG.jpg', 'tv-60622-own.png', 'movie-949-own-2.jpg', 'poster-own.jpg');
		names('banner', 'movie-949-banner.jpg', 'movie-949-banner-xJHokMbljvjADYdit5fK5VQsXEG.jpg', 'tv-60622-banner-own.jpg', 'movie-949-banner-own-3.webp', 'banner-own-2.jpg');
		names(null, 'Heat.jpg', 'movie-949.jpg', 'banner.jpg', 'movie-949-banner.md', 'my-movie-949-own.jpg', 'holidays-own.jpg');
	});
});
