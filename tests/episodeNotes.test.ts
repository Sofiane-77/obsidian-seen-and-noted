import { describe, expect, it } from 'vitest';
import { episodeNoteProperties, parseEpisodeNotes, seasonRating, showAverage } from '../src/modules/screen/domain/episodeNotes';
import { importChanges, readImport } from '../src/modules/screen/domain/imports';

const note = (season: number, number: number | null, rating: number | null, comment = '') => ({ season, number, rating, comment });
const lines = ['S1E3 · 5/5', 's1 · 3,5/5 · Slow · start', 'my own line', 'S2E1 · 4/5', 'S2E2 · 3/5', 'S0E1 · 1/5', 'S3E1 · just a comment'];

describe('ratings of episodes', () => {
	it('reads lines written by hand', () => {
		const notes = parseEpisodeNotes(lines);
		expect(notes.get('S1')).toEqual(note(1, null, 3.5, 'Slow · start'));
		expect(notes.get('S3E1')).toEqual(note(3, 1, null, 'just a comment'));
		expect(notes.size).toBe(6);
		expect(parseEpisodeNotes('S1 · 9/5').get('S1')?.rating).toBeNull();
	});
	it('writes in order and keeps what it does not know', () => {
		expect(episodeNoteProperties({ episode_notes: lines }, [note(1, 3, null), note(1, 2, 4.5, ' a\nb ')])).toEqual({ episode_notes: [
			'S0E1 · 1/5', 'S1 · 3.5/5 · Slow · start', 'S1E2 · 4.5/5 · a b', 'S2E1 · 4/5', 'S2E2 · 3/5', 'S3E1 · just a comment', 'my own line'] });
		expect(episodeNoteProperties({}, [note(1, 1, null)])).toEqual({});
		expect(episodeNoteProperties({ episode_notes: ['S1 · 4/5'] }, [note(1, null, null)])).toEqual({ episode_notes: [] });
	});
	it('averages the episodes, unless the season has its own rating', () => {
		const notes = parseEpisodeNotes(lines);
		expect(seasonRating(notes, 1)).toEqual({ rating: 3.5, isAverage: false });
		expect(seasonRating(notes, 2)).toEqual({ rating: 3.5, isAverage: true });
		expect(seasonRating(notes, 3)).toBeNull();
		expect(showAverage(notes)).toBe(3.5);
	});
	it('imports the ones of Trakt, without replacing any', () => {
		const show = { title: 'Fargo', year: 2014, ids: { tmdb: 60622 } };
		const { titles } = readImport([
			{ name: 'ratings-episodes.json', text: JSON.stringify([{ rating: 9, rated_at: '2024-01-01T00:00:00Z', episode: { season: 1, number: 2 }, show }]) },
			{ name: 'ratings-seasons.json', text: JSON.stringify([{ rating: 8, season: { number: 1 }, show }]) },
			{ name: 'ratings-shows.json', text: JSON.stringify([{ rating: 10, show }]) },
		]);
		expect(titles).toHaveLength(1);
		expect(titles[0]).toMatchObject({ rating: 5, episodes: [{ season: 1, number: 2 }], episodeNotes: expect.arrayContaining([note(1, null, 4), note(1, 2, 4.5)]) });
		expect(importChanges({ Status: 'Complete', Rating: 3, episode_notes: ['S1 · 2/5', 'S1E2 · great'] }, 'Series', titles[0]!)).toEqual({ episode_notes: ['S1 · 2/5', 'S1E2 · 4.5/5 · great'] });
	});
});
