import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { isValidDate, toLocalDate, toWatchDate } from '../src/modules/screen/domain/dates';
import { noteFileName, sanitizeFileName } from '../src/modules/screen/domain/filename';
import { parseMedia } from '../src/modules/screen/domain/media';
import { toDates } from '../src/modules/screen/domain/frontmatter';
import { isImage, localPosterPath, posterFileName, posterUrl } from '../src/modules/screen/domain/poster';
import { newNoteProperties, refreshChanges, type TmdbDetails } from '../src/modules/screen/domain/properties';
import { parseSearch } from '../src/modules/screen/domain/search';
import { sortMedia } from '../src/modules/screen/domain/sort';
import { groupByCreation } from '../src/modules/screen/domain/watchDates';
import { media } from './helpers';

describe('dates', () => {
	it('keeps the local day just after midnight', () => {
		expect(toLocalDate(new Date(2026, 6, 10, 0, 30))).toBe('2026-07-10');
	});
	it('can count a late evening as the day before', () => {
		const night = new Date(2026, 2, 1, 1, 0).getTime();
		expect(toWatchDate(night)).toBe('2026-03-01');
		expect(toWatchDate(night, 5)).toBe('2026-02-28');
	});
	it('refuses impossible dates', () => {
		expect(isValidDate('2026-02-30')).toBe(false);
		expect(toDates(['2026-05-02', 'x', '2026-05-01', '2026-05-02', null])).toEqual(['2026-05-01', '2026-05-02']);
	});
});

describe('file names', () => {
	it('is safe on Windows', () => {
		expect(sanitizeFileName('9/11: What?')).toBe('9 11 What');
		expect(sanitizeFileName('CON')).toBe('CON_');
		expect(sanitizeFileName('...')).toBe('Untitled');
		expect(sanitizeFileName('a'.repeat(300))).toHaveLength(120);
	});
	it('separates a film and a show with the same title and id', () => {
		expect(noteFileName('Fargo', 'Movie', 275)).not.toBe(noteFileName('Fargo', 'Series', 275));
	});
});

describe('notes', () => {
	it('reads a note of Movie and TV show tracker', () => {
		const text = readFileSync(new URL('./fixtures/tracker-note.md', import.meta.url), 'utf8');
		const result = parseMedia('Films/Heat.md', parse(text.split('---')[1] ?? ''));
		expect(result).toMatchObject({
			title: 'Heat', type: 'Movie', tmdbId: 949, rating: 4.5, runtime: 170, year: 1995,
			genres: ['Action', 'Crime'], cast: ['Al Pacino', 'Robert De Niro'], providers: [], watched: [], status: 'Watched',
		});
	});
	it('ignores other notes and survives broken values', () => {
		expect(parseMedia('a.md', undefined)).toBeNull();
		expect(parseMedia('a.md', { Type: 'Movie' })).toBeNull();
		expect(parseMedia('a.md', { Type: 'Recipe', 'TMDB ID': 1 })).toBeNull();
		expect(parseMedia('dir/a.md', { Type: 'movie', 'TMDB ID': '12', Rating: 'great', Cast: { a: 1 }, watched: 4 }))
			.toMatchObject({ title: 'a', tmdbId: 12, rating: null, cast: [], watched: [] });
	});
});

describe('posters', () => {
	const poster = 'https://image.tmdb.org/t/p/original/abc123.jpg';
	it('gives films and shows different files, and a new file to a new poster', () => {
		const film = posterFileName({ type: 'Movie', tmdbId: 5, poster });
		expect(film).toBe('movie-5-abc123.jpg');
		expect(posterFileName({ type: 'Series', tmdbId: 5, poster })).not.toBe(film);
		expect(posterFileName({ type: 'Movie', tmdbId: 5, poster: poster.replace('abc', 'xyz') })).not.toBe(film);
	});
	it('leaves other links alone', () => {
		expect(posterUrl(poster, 'w342')).toBe('https://image.tmdb.org/t/p/w342/abc123.jpg');
		expect(posterUrl('https://example.com/a.jpg', 'w342')).toBe('https://example.com/a.jpg');
		expect(localPosterPath('[[Images/a.jpg|200]]')).toBe('Images/a.jpg');
	});
	it('detects a web page saved as an image', () => {
		expect(isImage(new Uint8Array([0xff, 0xd8, 0xff, 0]).buffer)).toBe(true);
		expect(isImage(new TextEncoder().encode('<html></html>').buffer as ArrayBuffer)).toBe(false);
	});
});

describe('search', () => {
	const heat = media({ Genre: 'Action, Drame', Cast: 'Al Pacino, Robert De Niro', Director: 'Michael Mann', release_date: '1995-12-15', Rating: 4.5, Duration: '170 minutes', aliases: ['Tension'] });
	const amelie = media({ Title: 'Amélie', Genre: 'Comédie', Cast: 'Audrey Tautou', release_date: '2001-04-25', 'TMDB ID': 194, watched: ['2026-05-01'] });
	it.each([
		['', 2], ['heat', 1], ['tension', 1], ['amelie', 1], ['comedie', 1], ['pacino mann', 1], ['pacino tautou', 0],
		['pacino|tautou', 2], ['pacino | tautou', 2], ['"de niro"', 1], ['-genre:drame', 1], ['year:>1995', 1], ['année:>=1995', 2], ['1995', 1],
		['note:4,5', 1], ['rating:<5', 1], ['durée:<120', 0], ['acteur:mann', 0], ['réal:mann', 1], ['vu:2026-05', 1], ['vues:0', 1],
		['year:', 2], ['-', 2], ['|', 2], ['"', 2], ['year:abc', 0],
	])('%s', (query, count) => {
		expect([heat, amelie].filter(parseSearch(query))).toHaveLength(count);
	});
	it('keeps an unknown prefix as text', () => {
		expect([media({ Title: 'Re:Zero' }), heat].filter(parseSearch('re:zero'))).toHaveLength(1);
	});
});

describe('sort', () => {
	it('puts missing values last in both directions', () => {
		const items = [media({ Title: 'None' }), media({ Title: 'Old', watched: ['2026-01-01'] }), media({ Title: 'New', watched: ['2025-01-01', '2026-02-01'] })];
		expect(sortMedia(items, 'watched', true).map(item => item.title)).toEqual(['New', 'Old', 'None']);
		expect(sortMedia(items, 'watched', false).map(item => item.title)).toEqual(['Old', 'New', 'None']);
	});
});

describe('viewing dates from creation', () => {
	const at = (day: number) => new Date(2026, 2, day, 21).getTime();
	it('groups by day and flags catch-ups', () => {
		const items = [...Array.from({ length: 5 }, (_, i) => media({}, `${i}.md`)), media({}, 'alone.md')];
		const groups = groupByCreation(items, item => at(item.path === 'alone.md' ? 6 : 4));
		expect(groups.map(({ date, isCatchUp, items: { length } }) => [date, isCatchUp, length])).toEqual([['2026-03-06', false, 1], ['2026-03-04', true, 5]]);
	});
	it('skips dated, unwatched and not yet released titles', () => {
		const items = [media({ watched: ['2026-01-01'] }), media({ Status: 'Watchlist' }), media({ release_date: '2026-04-01' })];
		expect(groupByCreation(items, () => at(4))).toEqual([]);
	});
});

describe('TMDB properties', () => {
	const details: TmdbDetails = {
		id: 238, title: 'Le Parrain', original_title: 'The Godfather', overview: 'Résumé', poster_path: '/new.jpg', runtime: 175,
		genres: [{ name: 'Drame' }], release_date: '1972-03-14', 'watch/providers': { results: { FR: { flatrate: [{ provider_name: 'Canal+' }] } } },
		videos: { results: [{ type: 'Trailer', site: 'YouTube', key: 'en1', iso_639_1: 'en' }, { type: 'Trailer', site: 'YouTube', key: 'fr1', iso_639_1: 'fr' }] },
	};
	const options = { language: 'fr-FR', country: 'FR', translateTitle: false };
	const current = {
		Title: 'The Godfather', Type: 'Movie', Rating: 5, Status: 'Watched', watched: ['2026-01-01'], 'TMDB ID': 238, mine: 'text',
		Poster: 'https://image.tmdb.org/t/p/original/mine.jpg', Genre: 'Drama', overview: 'Summary', budget: 6000000, Director: 'Francis Ford Coppola',
	};

	it('round-trips a new note', () => {
		const properties = newNoteProperties('Movie', details, { status: 'Watched', rating: 4, watched: ['2026-12-24'] }, 'fr-FR', 'FR');
		expect(parseMedia('x.md', properties)).toMatchObject({ title: 'Le Parrain', aliases: ['The Godfather'], rating: 4, watched: ['2026-12-24'], providers: ['Canal+'], runtime: 175 });
		expect(properties['trailer']).toContain('fr1');
	});
	it('never touches what belongs to the user', () => {
		const changes = refreshChanges(current, 'Movie', details, options);
		expect(changes).toMatchObject({ Genre: 'Drame', overview: 'Résumé', aliases: ['Le Parrain'] });
		for (const name of ['Title', 'Rating', 'Status', 'watched', 'mine', 'Poster']) expect(changes).not.toHaveProperty(name);
	});
	it('does not replace known values with empty ones', () => {
		const changes = refreshChanges(current, 'Movie', details, options);
		expect(changes).not.toHaveProperty('budget');
		expect(changes).not.toHaveProperty('Director');
	});
	it('changes nothing the second time', () => {
		for (const translateTitle of [false, true]) {
			const updated = { ...current, ...refreshChanges(current, 'Movie', details, { ...options, translateTitle }) };
			expect(refreshChanges(updated, 'Movie', details, { ...options, translateTitle })).toEqual({});
		}
	});
	it('keeps the old title as an alias when translating', () => {
		expect(refreshChanges(current, 'Movie', details, { ...options, translateTitle: true })).toMatchObject({ Title: 'Le Parrain', aliases: ['The Godfather'] });
	});
});
