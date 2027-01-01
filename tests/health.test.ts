import { describe, expect, it } from 'vitest';
import { fillGaps, findDuplicates, findGaps, findSuspicion, replaceChanges } from '../src/modules/screen/domain/health';
import { refreshChanges, type TmdbDetails } from '../src/modules/screen/domain/properties';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { media } from './helpers';

const candidate = (id: number, title: string, votes: number, originalTitle = title) => ({ id, title, originalTitle, year: '2019', votes });
const today = '2026-12-24';

describe('wrong films', () => {
	const sleep = media({ Title: 'Doctor Sleep', 'TMDB ID': 1, release_date: '2002-01-01' });
	it('finds a much better known title with the same name', () => {
		expect(findSuspicion(sleep, [candidate(1, 'Doctor Sleep', 40), candidate(2, 'Doctor Sleep', 8000)], 40, today)).toMatchObject({ reason: 'homonym', better: { id: 2 } });
		expect(findSuspicion(sleep, [candidate(2, 'Docteur Sleep', 8000, 'Doctor Sleep')], 40, today)?.better?.id).toBe(2);
	});
	it('leaves remakes that are known too, and other titles', () => {
		expect(findSuspicion(sleep, [candidate(2, 'Doctor Sleep', 8000)], 900, today)).toBeNull();
		expect(findSuspicion(sleep, [candidate(2, 'Doctor Sleepless', 8000)], 40, today)).toBeNull();
	});
	it('points at titles that nobody knows, except the new ones', () => {
		expect(findSuspicion(sleep, [], 3, today)?.reason).toBe('unknown');
		expect(findSuspicion(media({ release_date: '2026-11-01' }), [], 3, today)).toBeNull();
		expect(findSuspicion(sleep, [], null, today)).toBeNull();
	});
	it('points at viewings long before the release', () => {
		expect(findSuspicion(media({ release_date: '2024-06-01', watched: ['2023-01-01'] }), [], 900, today)).toMatchObject({ reason: 'early', seenOn: '2023-01-01' });
		expect(findSuspicion(media({ release_date: '2024-06-01', watched: ['2024-05-10'] }), [], 900, today)).toBeNull();
	});
});

describe('duplicates and gaps', () => {
	it('groups the notes about the same title', () => {
		const a = media({}, 'Films/a.md');
		const b = media({}, 'Films/b.md');
		expect(findDuplicates([a, b, media({ Type: 'Series' }), media({ 'TMDB ID': 1 })])).toEqual([[a, b]]);
	});
	it('finds the note without a number, by title and year', () => {
		const known = media({ release_date: '1995-12-15', original_title: 'Heat', Title: 'Heat, la confrontation' }, 'Films/a.md');
		const hand = (values: Frontmatter, path = 'Films/b.md') => media({ 'TMDB ID': undefined, tags: ['tvtracker'], release_date: 1995, ...values }, path);
		const twin = hand({});
		expect(findDuplicates([known, twin])).toEqual([[known, twin]]);
		expect(findDuplicates([known, hand({ release_date: 1986 })])).toEqual([]);
		expect(findDuplicates([known, hand({ release_date: undefined })])).toEqual([]);
		expect(findDuplicates([known, hand({ Type: 'Series' })])).toEqual([]);
		// Two movies of the same year have this title
		expect(findDuplicates([known, media({ 'TMDB ID': 5, release_date: '1995-01-01' }), twin])).toEqual([]);
	});
	it('lists and fills only what is empty', () => {
		const note = { overview: 'Mine', Genre: '' };
		expect(findGaps(media({ ...note, release_date: '1995-12-15', Poster: 'x' }))).toEqual(['genres']);
		expect(fillGaps(note, media(note), { id: 949, overview: 'TMDB', genres: [{ name: 'Crime' }] }, 'fr-FR', 'FR')).toMatchObject({ Genre: 'Crime' });
		expect(fillGaps(note, media(note), { id: 949, overview: 'TMDB' }, 'fr-FR', 'FR')).not.toHaveProperty('overview');
	});
});

describe('replacing and translating', () => {
	const details: TmdbDetails = { id: 2, title: 'Le Bon', original_title: 'The Good', original_language: 'en', overview: 'Résumé' };
	it('keeps what the user wrote', () => {
		const current = { Title: 'Wrong', Rating: 4, watched: ['2024-01-01'], aliases: ['Wrong', 'My name'] };
		const changes = replaceChanges(current, media(current), details, 'fr-FR', 'FR');
		expect(changes).toMatchObject({ Title: 'Le Bon', 'TMDB ID': 2, original_title: 'The Good', aliases: ['My name', 'The Good'] });
		for (const name of ['Rating', 'Status', 'watched']) expect(changes).not.toHaveProperty(name);
	});
	it('keeps the original title in its own property', () => {
		const changes = refreshChanges({ Title: 'The Good' }, 'Movie', details, { language: 'fr-FR', country: 'FR', translateTitle: true });
		expect(changes).toMatchObject({ Title: 'Le Bon', original_title: 'The Good', overview: 'Résumé' });
	});
});
