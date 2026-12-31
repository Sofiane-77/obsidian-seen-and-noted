import { describe, expect, it } from 'vitest';
import type { Frontmatter } from '../src/modules/screen/domain/media';
import { bodyOf, mergeAll, mergeProperties, needsSeasons, textsToAdd, weight } from '../src/modules/screen/domain/merge';
import { PropertyMap } from '../src/modules/screen/domain/propertyMap';

const movie = (values: Frontmatter = {}): Frontmatter => ({ Title: 'Heat', Type: 'Movie', Status: 'Watched', Rating: 0, 'TMDB ID': 949, tags: ['tvtracker'], ...values });
const show = (values: Frontmatter = {}): Frontmatter => ({ Title: 'Dark', Type: 'Series', Status: 'In Progress', Rating: 0, 'TMDB ID': 70523, ...values });

describe('merging two notes of a movie', () => {
	it('changes nothing when the other note says nothing new', () => {
		const note = movie({ Rating: 4, watched: ['2024-01-01'], watch_notes: ['2024-01-01 · Great'], Genre: 'Crime' });
		expect(mergeProperties(note, { ...note })).toEqual({ changes: {}, differs: [] });
	});
	it('keeps the dates of both and gives each rating to its viewing', () => {
		const { changes, differs } = mergeProperties(movie({ Rating: 4, watched: ['2025-01-01'] }), movie({ Rating: 5, watched: ['2020-05-05'], watch_notes: ['2020-05-05 · with: Paul · Wow'] }));
		expect(changes).toEqual({ watched: ['2020-05-05', '2025-01-01'], watch_notes: ['2020-05-05 · 5/5 · with: Paul · Wow', '2025-01-01 · 4/5'] });
		expect(differs).toEqual([]);
	});
	it('says when a rating cannot be kept', () => {
		const { changes, differs } = mergeProperties(movie({ Rating: 4, watched: ['2025-01-01'] }), movie({ Rating: 5, watched: ['2025-01-01'] }));
		expect(changes).toEqual({});
		expect(differs).toEqual([{ name: 'Rating', kept: 4, other: 5 }]);
	});
	it('joins two opinions of the same day', () => {
		const { changes } = mergeProperties(movie({ watched: ['2025-01-01'], watch_notes: ['2025-01-01 · One'] }), movie({ watched: ['2025-01-01'], watch_notes: ['2025-01-01 · 3/5 · at: Rex · Two'] }));
		expect(changes['watch_notes']).toEqual(['2025-01-01 · 3/5 · at: Rex · One\nTwo']);
	});
	it('takes the rating, the heart, the quotes and the status that are missing', () => {
		const { changes, differs } = mergeProperties(movie({ Status: 'Watchlist', quotes: ['A'] }), movie({ Title: 'Heat (1995)', Rating: 4.5, favorite: true, quotes: ['A', 'B'], tags: ['tvtracker', 'heist'] }));
		expect(changes).toEqual({ Rating: 4.5, Status: 'Watched', favorite: true, quotes: ['A', 'B'], aliases: ['Heat (1995)'], tags: ['tvtracker', 'heist'] });
		expect(differs).toEqual([]);
	});
	it('fills what is empty, joins the lists of the user and tells the rest', () => {
		const { changes, differs } = mergeProperties(movie({ overview: '', Genre: 'Crime', shelf: 'A', with: ['Paul'], Poster: 'https://image.tmdb.org/t/p/original/a.jpg' }),
			movie({ overview: 'Text', Genre: 'Policier', shelf: 'B', box: 3, with: ['Paul', 'Marie'], Poster: '[[mine.jpg]]' }));
		expect(changes).toEqual({ overview: 'Text', box: 3, with: ['Paul', 'Marie'] });
		expect(differs.map(({ name }) => name)).toEqual(['shelf', 'Poster']);
	});
	it('does not mix the day of one plan with the place of the other', () => {
		const { changes, differs } = mergeProperties(movie({ planned: '2026-12-30' }), movie({ planned: '2027-01-02', planned_at: 'Rex' }));
		expect(changes).toEqual({});
		expect(differs.map(({ name }) => name)).toEqual(['planned', 'planned_at']);
	});
	it('gives its number and its full date to a note made by hand', () => {
		const { changes } = mergeProperties(movie({ 'TMDB ID': undefined, release_date: 1995 }), movie({ release_date: '1995-12-15' }));
		expect(changes).toEqual({ 'TMDB ID': 949, release_date: '1995-12-15' });
	});
	it('merges three notes', () => {
		const { changes } = mergeAll(movie({ watched: ['2022-01-01'] }), [movie({ watched: ['2023-01-01'] }), movie({ watched: ['2024-01-01'] })]);
		expect(changes['watched']).toEqual(['2022-01-01', '2023-01-01', '2024-01-01']);
	});
});

describe('merging two notes of a show', () => {
	it('joins episodes, dates and opinions', () => {
		const { changes } = mergeProperties(
			show({ seen_episodes: ['S1E1-3'], episodes_seen: 3, skipped_episodes: ['S1E5'], episode_dates: ['2024-01-01 · S1E1-3'], episode_notes: ['S1E1 · 4/5'] }),
			show({ seen_episodes: ['S1E3-5'], episodes_seen: 3, episode_dates: ['2024-01-01 · S1E4', '2024-01-02 · S1E5'], episode_notes: ['S1E1 · 2/5 · Slow', 'S1 · 5/5'] }));
		expect(changes).toEqual({
			seen_episodes: ['S1E1-5'], episodes_seen: 5, skipped_episodes: [],
			episode_dates: ['2024-01-01 · S1E1-4', '2024-01-02 · S1E5'], episode_notes: ['S1 · 5/5', 'S1E1 · 4/5 · Slow'],
		});
	});
	it('needs the seasons when one note only has a number', () => {
		const notes = [show({ seen_episodes: ['S2E1'], episodes_seen: 1 }), show({ episodes_seen: 12 })];
		expect(needsSeasons(notes)).toBe(true);
		expect(needsSeasons([show({ episodes_seen: 3 }), show({ episodes_seen: 12 })])).toBe(false);
		expect(mergeAll(notes[0] ?? {}, notes.slice(1), [{ season: 1, episodes: 10 }, { season: 2, episodes: 8 }]).changes).toEqual({ seen_episodes: ['S1E1-10', 'S2E1-2'], episodes_seen: 12 });
	});
	it('keeps the larger number without lists', () => {
		expect(mergeProperties(show({ episodes_seen: 3 }), show({ episodes_seen: 12 })).changes).toEqual({ episodes_seen: 12 });
	});
	it('keeps the status of the chosen note and says it', () => {
		expect(mergeProperties(show(), show({ Status: 'Paused' })).differs).toEqual([{ name: 'Status', kept: 'In Progress', other: 'Paused' }]);
		expect(mergeProperties(show(), show({ Status: 'Watchlist' })).differs).toEqual([]);
	});
});

describe('the text of the notes', () => {
	it('adds what is not there yet', () => {
		expect(bodyOf('---\nTitle: A\n---\n\nHello\n')).toBe('Hello');
		expect(textsToAdd('---\na: 1\n---\nHello', ['---\na: 1\n---\nHello\n', '---\nb: 1\n---\n', '---\na: 1\n---\nOther\r\nline', 'Other\nline'])).toEqual(['Other\nline']);
	});
	it('proposes the note with the most in it', () => {
		expect(weight(movie({ Rating: 4, watched: ['2024-01-01'] }), '')).toBeGreaterThan(weight(movie(), ''));
	});
	it('reads renamed properties once', () => {
		const map = new PropertyMap({ propertyNames: { Rating: 'Note' }, formerNames: {}, hiddenProperties: [], propertyOrder: [], listFormat: 'text' });
		expect(map.readOnly({ Note: 4, shelf: 'A' })).toEqual({ Rating: 4, shelf: 'A' });
	});
});
