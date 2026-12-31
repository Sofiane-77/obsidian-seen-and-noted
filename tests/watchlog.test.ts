import { describe, expect, it, vi } from 'vitest';
import { FEATURES, NOT_ESSENTIAL, presetOf } from '../src/modules/screen/domain/features';
import { isInLibrary, notedKey, notedTags, readNoted } from '../src/modules/screen/domain/noted';
import { handProgress, handProperties } from '../src/modules/screen/domain/properties';
import { parseMedia } from '../src/modules/screen/domain/media';
import { parseSearch } from '../src/modules/screen/domain/search';
import { parseWidget } from '../src/modules/screen/domain/widget';
import { media } from './helpers';

vi.mock('obsidian', () => ({}));
const tags = notedTags('');
const read = (line: string) => readNoted(line, tags).map(({ title, year }) => `${title}|${year}`);

describe('Titles written in the notes', () => {
	it('before or after the tag', () => {
		expect(read('Heat (1995) #to-watch')).toEqual(['Heat|1995']);
		expect(read('- [ ] #À-voir : Paris, Texas')).toEqual(['Paris, Texas|']);
		expect(read('> * #to-watch Heat (1995) ; Ronin')).toEqual(['Heat|1995', 'Ronin|']);
		expect(read('[[Heat]] #to-watch #thriller')).toEqual(['Heat|']);
	});
	it('nothing for a task that is done, a line without title or another tag', () => {
		expect(read('- [x] Heat #to-watch')).toEqual([]);
		expect(read('#to-watch')).toEqual([]);
		expect(read('Heat #to-watch/later')).toEqual([]);
		expect(read('Heat #to-watcher')).toEqual([]);
	});
	it('reads a link of TMDB', () => {
		const [item] = readNoted('#to-watch https://www.themoviedb.org/movie/949', tags);
		expect(item && notedKey(item)).toBe('movie-949');
		expect(item && isInLibrary(item, [media()])).toBe(true);
	});
	it('knows the library, even under another title', () => {
		const film = media({ Title: 'Les Affranchis', original_title: 'GoodFellas', release_date: '1990-09-12' });
		const [same] = readNoted('goodfellas #to-watch', tags);
		const [other] = readNoted('GoodFellas (2020) #to-watch', tags);
		expect(same && isInLibrary(same, [film])).toBe(true);
		expect(other && isInLibrary(other, [film])).toBe(false);
	});
	it('own tags', () => {
		expect(notedTags(' #film, idée ')).toEqual(['film', 'idée']);
		expect(readNoted('Heat #idée', notedTags('idée'))).toHaveLength(1);
	});
});

describe('Favourites', () => {
	it('is read and searched', () => {
		const loved = media({ favorite: true });
		expect(loved.isFavorite).toBe(true);
		expect(parseSearch('est:favori')(loved)).toBe(true);
		expect(parseSearch('is:favorite')(media())).toBe(false);
		expect(parseSearch('-is:favorite')(media())).toBe(true);
	});
});

describe('Added by hand', () => {
	const values = { type: 'Movie' as const, title: 'Court', year: '1987', minutes: '12', episodes: '', directors: 'A, B', genres: '' };
	it('gives a title without any number of TMDB', () => {
		const properties = handProperties(values, { status: 'Watched', rating: 4, watched: ['2026-01-02'] });
		expect(properties).not.toHaveProperty('Genre');
		expect(parseMedia('Court.md', properties)).toMatchObject({ tmdbId: null, year: 1987, releaseDate: null, runtime: 12, directors: ['A', 'B'], rating: 4 });
	});
	it('counts the episodes of a show', () => {
		const show = parseMedia('S.md', handProperties({ ...values, type: 'Series', episodes: '6' }, { status: 'Complete', rating: null, watched: [] }));
		expect(show).toMatchObject({ episodesSeen: 6, episodesTotal: 6, runtime: 12, year: 1987 });
		expect(handProgress({ statusText: 'Watchlist', episodesTotal: 6 }, 1)).toEqual({ episodes_seen: 1, Status: 'In Progress' });
		expect(handProgress({ statusText: 'In Progress', episodesTotal: 6 }, 9)).toEqual({ episodes_seen: 6, Status: 'Complete' });
		expect(handProgress({ statusText: 'Paused', episodesTotal: null }, 3)).toEqual({ episodes_seen: 3, Status: 'Paused' });
	});
});

describe('Block of numbers', () => {
	it('chooses the numbers and the year', () => {
		expect(parseWidget('show: stats\nfigures: films, left')).toMatchObject({ show: 'stats', figures: ['films', 'left'], year: null, unknown: [] });
		expect(parseWidget('afficher: chiffres\nchiffres: séries, temps\nannée: cette', 2026)).toMatchObject({ show: 'stats', figures: ['shows', 'time'], year: 2026 });
		expect(parseWidget('figures: films, zzz').unknown).toHaveLength(1);
	});
});

it('the essential set stays the same with the new features', () => {
	expect(presetOf(NOT_ESSENTIAL)).toBe('essential');
	expect(FEATURES).toEqual(expect.arrayContaining(['heart', 'byHand', 'noted']));
	expect(NOT_ESSENTIAL).not.toContain('noted');
});
