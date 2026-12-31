import { describe, expect, it } from 'vitest';
import { dailyKey, isViewingKnown, missingFrom, newEpisodes, plainLine, readDailyLine } from '../src/modules/screen/domain/dailyRead';

// Every [[link]] is a title, except the ones of people
const read = (line: string) => {
	const links = Array.from(line.matchAll(/\[\[([^\]]+)\]\]/g)).filter(([, name]) => name !== 'Paul').map(match => ({ start: match.index, end: match.index + match[0].length }));
	return readDailyLine(line, links);
};
const codes = (line: string) => read(line).flatMap(({ episodes }) => episodes.map(({ season, number }) => `${season}x${number}`)).join(' ');
const seen = (line: string) => read(line).filter(({ isSeen }) => isSeen).length;

describe('episodes in a daily note', () => {
	it.each([
		['- 21:38 📺 [[Frasier]] S03E08', '3x8'],
		['📺 [[Frasier]] s3e8', '3x8'],
		['- [[Frasier]] S01E01-E03, E07 🟡', '1x1 1x2 1x3 1x7'],
		['- [[Frasier]] S01E01-03', '1x1 1x2 1x3'],
		['- [[Frasier]] 1x05 et E06', '1x5 1x6'],
		['- [[Frasier]] S01E10, S02E01', '1x10 2x1'],
		['- [[Frasier]] saison 3 épisode 8', '3x8'],
		['- S03E08 [[Frasier]]', '3x8'],
		['Avec [[Paul]] devant [[Frasier]] S03E08 !', '3x8'],
		['- [x] [[Frasier]] S03E08', '3x8'],
	])('%s', (line, expected) => { expect(codes(line)).toBe(expected); });

	it.each([
		'- [ ] [[Frasier]] S03E08', '- [-] [[Frasier]] S03E08', '- Demain [[Frasier]] S03E08', '- [[Frasier]]', '- [[Frasier]] S01E09-S02E02', '- [[Frasier]] S01E09-E02', '- [[Frasier]] S01E00',
	])('nothing in %s', line => { expect(codes(line)).toBe(''); });

	it('does not take a rating for an episode', () => {
		expect(read('- [[Frasier]] S03E02 - 4/5')[0]).toMatchObject({ episodes: [{ season: 3, number: 2 }], rating: 4, comment: '' });
		expect(read('- [[Frasier]] S03E02, 8/10 trop drôle')[0]).toMatchObject({ episodes: [{ season: 3, number: 2 }], rating: 4, comment: 'trop drôle' });
	});
});

describe('movies in a daily note', () => {
	it.each([
		'- [[Heat]]', '- 🎬 [[Heat]] 4/5', '* 21h30 [[Heat]]', '21:30 [[Heat]]', 'Vu [[Heat]]', 'J’ai vu [[Heat]], super', 'Watched [[Heat]]', '- [x] [[Heat]]', '- **[[Heat]]**', 'Revu avec [[Paul]] : [[Heat]] ★★★★',
	])('seen: %s', line => { expect(seen(line)).toBe(1); });

	it.each([
		'Paul m’a parlé de [[Heat]]', '[[Heat]] est un film de Michael Mann', '- [ ] [[Heat]]', '- Ce soir [[Heat]]', '- [[Heat]] demain', '- [[Heat]] ?', '- pas vu [[Heat]]', '## [[Heat]]', '- [[Paul]] a aimé [[Heat]]', '- le 12/5/2026 [[Heat]]',
	])('not seen: %s', line => { expect(seen(line)).toBe(0); });

	it.each([
		['- [[Heat]] 4/5, toujours aussi bien', 4, 'toujours aussi bien'],
		['- [[Heat]] 9/10', 4.5, ''],
		['- [[Heat]] 3,5/5 (avec [[Paul]])', 3.5, 'avec Paul'],
		['- [[Heat]] ★★★½', 3.5, ''],
		['- [[Heat]] ⭐⭐⭐⭐', 4, ''],
		['- [[Heat]] ★★★☆☆ bof', 3, 'bof'],
		['- [[Heat]] 4 étoiles', 4, ''],
		['- [[Heat]] : 12/10 !', null, '12/10 !'],
		['- [[Heat]] le 12/5/2026', null, 'le 12/5/2026'],
		['- [[Heat]] #film', null, ''],
	])('%s', (line, rating, comment) => { expect(read(line)[0]).toMatchObject({ rating, comment }); });

	it('reads several titles in a line, each with its rating', () => {
		expect(read('- [[Heat]] 4/5, [[Ronin]] 3/5 et [[Drive]]').map(({ rating, isSeen }) => [rating, isSeen])).toEqual([[4, true], [3, true], [null, true]]);
		expect(seen('- [[Heat]] rappelle [[Ronin]]')).toBe(1);
	});
});

describe('how sure a line is', () => {
	it.each([
		'- 🎬 [[Heat]]', '- [[Heat]] 4/5', '- 21:30 [[Heat]]', '- [x] [[Heat]]', '- Vu [[Heat]]', '- vu hier [[Heat]]', 'Revu avec [[Paul]] : [[Heat]] ★★★★', '- [[Heat]] 4/5, pas vu venir la fin', '- [[Frasier]] S03E08', '- 📺 [[Frasier]] S03E08-E10',
	])('sure: %s', line => { expect(read(line)[0]?.isSure).toBe(true); });

	it.each([
		'- [[Heat]]', '- 🎬 [[Heat]] pas fini', '- 🎬 [[Heat]] bande-annonce', '- 21:30 [[Heat]] (commencé)', '- 🎬 [[Heat]] not finished', 'Paul m’a parlé de [[Frasier]] S03E08', 'Paul adore [[Heat]] 5/5', 'Vu [[Paul]] qui parle de [[Heat]]', '- [[Frasier]] S01E01-E20',
	])('to check: %s', line => { expect(read(line)[0]).toMatchObject({ isSure: false }); });

	it.each([['- vu hier [[Heat]]', true, ''], ['- [[Heat]] hier soir, génial', true, 'génial'], ['Yesterday: [[Heat]] 4/5', true, ''], ['- [[Heat]] 4/5, mieux qu’hier', false, 'mieux qu’hier'], ['- [[Heat]] hiératique', false, 'hiératique']])('day before: %s', (line, isDayBefore, comment) => {
		expect(read(line)[0]).toMatchObject({ isDayBefore, comment });
	});
});

describe('what is already in the notes', () => {
	it('completes a viewing and never changes it', () => {
		const given = { rating: 4, comment: 'super' };
		expect(missingFrom({ watched: ['2026-12-20'] }, '2026-12-20', given)).toEqual(given);
		expect(missingFrom({ watched: ['2026-12-20'], Rating: 3 }, '2026-12-20', given)).toEqual({ rating: null, comment: 'super' });
		expect(missingFrom({ watched: ['2026-12-20'], Rating: 3, watch_notes: ['2026-12-20 · bof'] }, '2026-12-20', given)).toBeNull();
		expect(missingFrom({ watched: ['2026-12-20', '2026-12-25'] }, '2026-12-20', { rating: 4, comment: '' })).toBeNull();
		expect(missingFrom({ watched: ['2026-12-20'] }, '2026-12-21', given)).toBeNull();
	});

	it('knows a viewing, also around midnight', () => {
		const heat = { watched: ['2026-12-20'], watch_notes: ['2026-12-20 · from: 2026-12-17'] };
		expect(['2026-12-20', '2026-12-19', '2026-12-21', '2026-12-17', '2026-12-10'].map(date => isViewingKnown(heat, date))).toEqual([true, true, true, true, false]);
	});

	it('keeps only new episodes, or the ones without a date', () => {
		const show = { seen_episodes: ['S1E1-2'], episode_dates: ['2026-12-01 · S1E1'] };
		const episodes = [1, 2, 3].map(number => ({ season: 1, number }));
		expect(newEpisodes(show, '2026-12-20', episodes, true).map(({ number }) => number)).toEqual([2, 3]);
		expect(newEpisodes(show, '2026-12-20', episodes, false).map(({ number }) => number)).toEqual([3]);
	});

	it('does not offer again what is seen but too much for a day to be dated', () => {
		const episodes = Array.from({ length: 14 }, (_, i) => ({ season: 1, number: i + 1 }));
		expect(newEpisodes({ seen_episodes: ['S1E1-14'] }, '2026-12-20', episodes, true)).toEqual([]);
	});

	it('has one name per title and day', () => {
		expect(dailyKey('2026-12-20', 'Series', 5, [{ season: 1, number: 2 }, { season: 1, number: 1 }])).toBe('2026-12-20 tv-5 S1E1-2');
	});
});

it('shows the line without its links', () => {
	expect(plainLine('  - [ ] 🎬 [[Heat (TMDB-M949)|Heat]] avec [Paul](Paul.md)')).toBe('🎬 Heat avec Paul');
});
