import { describe, expect, it } from 'vitest';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import { parseMedia } from '../src/modules/screen/domain/media';
import { afterSending, countOf, instantOf, knownOf, localTitle, settled, whatToSend, type Known, type LocalTitle, type SiteRules } from '../src/modules/screen/domain/remote';

const TRAKT: SiteRules = { countsAgain: true, statuses: { Movie: ['Watchlist'], Series: ['Watchlist'] } };
const SIMKL: SiteRules = { countsAgain: false, statuses: { Movie: ['Watchlist', 'Incomplete'], Series: ['Watchlist', 'In Progress', 'Paused', 'Incomplete', 'Watched'] } };
const film = (values: Partial<LocalTitle> = {}): LocalTitle => ({ type: 'Movie', tmdbId: 1, imdbId: '', title: 'Heat', isSeen: true, days: ['2024-05-10'], episodes: [], rating: null, status: 'Watched', ...values });
const show = (values: Partial<LocalTitle> = {}): LocalTitle => film({ type: 'Series', days: [], status: 'In Progress', episodes: [{ season: 1, number: 1, date: '2024-01-01' }, { season: 1, number: 2, date: null }], ...values });
const known = (values: Partial<Known> = {}): Known => ({ isSeen: false, days: [], episodes: [], rating: null, status: '', ...values });

describe('what an account does not have', () => {
	it('sends a movie once, a day apart or not', () => {
		expect(whatToSend(film(), undefined, TRAKT)?.days).toEqual(['2024-05-10']);
		for (const day of ['2024-05-10', '2024-05-09', '2024-05-11']) expect(whatToSend(film(), known({ isSeen: true, days: [day] }), TRAKT)).toBeNull();
		expect(whatToSend(film({ days: ['2020-01-01', '2024-05-10'] }), known({ isSeen: true, days: ['2024-05-10'] }), TRAKT)?.days).toEqual(['2020-01-01']);
	});
	it('does not add a day to a movie that was ticked there without one', () => {
		expect(whatToSend(film(), known({ isSeen: true }), TRAKT)).toBeNull();
	});
	it('says one viewing only to a site that keeps one', () => {
		expect(whatToSend(film({ days: ['2020-01-01', '2024-05-10'] }), undefined, SIMKL)?.days).toEqual(['2020-01-01']);
		expect(whatToSend(film(), known({ isSeen: true, days: ['2010-01-01'] }), SIMKL)).toBeNull();
	});
	it('says the first day of an episode to a site that keeps one', () => {
		const title = show({ episodes: [{ season: 1, number: 1, date: '2024-01-01' }], history: [{ season: 1, number: 1, dates: ['2020-01-01', '2024-01-01'], times: 2 }, { season: 1, number: 2, dates: ['2020-01-02'], times: 1 }] });
		const item = whatToSend(title, undefined, SIMKL);
		expect(item?.episodes).toEqual([{ season: 1, number: 1, date: '2020-01-01' }]);
		expect(item && whatToSend(title, afterSending(item, undefined), SIMKL)).toBeNull();
	});
	it('says a movie seen without a day, once', () => {
		const item = whatToSend(film({ days: [] }), undefined, TRAKT);
		expect(item).toMatchObject({ isUndated: true, days: [] });
		expect(item && whatToSend(film({ days: [] }), afterSending(item, undefined), TRAKT)).toBeNull();
	});
	it('sends the episodes that are missing', () => {
		expect(whatToSend(show(), known({ isSeen: true, episodes: ['1x1'] }), TRAKT)?.episodes).toEqual([{ season: 1, number: 2, date: null }]);
		expect(whatToSend(show(), known({ isSeen: true, isWhole: true, status: 'Watched' }), SIMKL)?.episodes ?? []).toEqual([]);
	});
	it('leaves the rating that is there the first time, then follows the note', () => {
		const there = known({ isSeen: true, days: ['2024-05-10'], rating: 6 });
		const title = film({ rating: 8 });
		expect(whatToSend(title, there, TRAKT)).toBeNull();
		const now = settled(title, there);
		expect(whatToSend(title, now, TRAKT)).toBeNull();
		expect(whatToSend(film({ rating: 9 }), now, TRAKT)?.rating).toBe(9);
		// Removed here: it stays there
		expect(whatToSend(film({ rating: null }), now, TRAKT)).toBeNull();
	});
	it('keeps to the statuses the site has', () => {
		expect(whatToSend(show({ episodes: [], isSeen: false }), undefined, TRAKT)).toBeNull();
		expect(whatToSend(show({ episodes: [], isSeen: false, status: 'Paused' }), undefined, SIMKL)?.status).toBe('Paused');
		expect(whatToSend(film({ isSeen: false, days: [], status: 'Watchlist' }), undefined, TRAKT)?.status).toBe('Watchlist');
	});
	it('never puts back in the watchlist what was seen there', () => {
		const title = film({ isSeen: false, days: [], status: 'Watchlist' });
		expect(whatToSend(title, known({ isSeen: true }), TRAKT)).toBeNull();
		expect(whatToSend(title, known({ isSeen: true, status: 'Watched', said: { rating: null, status: 'Watched' } }), SIMKL)).toBeNull();
	});
	it('lets the site find that a show is finished when it has the episodes', () => {
		expect(whatToSend(show({ status: 'Watched' }), undefined, SIMKL)?.status).toBe('');
		expect(whatToSend(show({ status: 'Watched', episodes: [] }), undefined, SIMKL)?.status).toBe('Watched');
	});
	it('says a new status of the user, not an old one', () => {
		const there = known({ isSeen: true, episodes: ['1x1', '1x2'], status: 'In Progress' });
		expect(whatToSend(show({ status: 'Paused' }), there, SIMKL)).toBeNull();
		expect(whatToSend(show({ status: 'Paused' }), settled(show(), there), SIMKL)?.status).toBe('Paused');
	});
	it('has nothing left to say once it is sent', () => {
		for (const rules of [TRAKT, SIMKL]) for (const title of [film({ rating: 7 }), show({ rating: 9 }), show({ status: 'Paused' }), show({ status: 'Watched' }), film({ status: 'Watchlist', isSeen: false, days: [] })]) {
			const item = whatToSend(title, undefined, rules);
			expect(item).not.toBeNull();
			if (item) expect(whatToSend(title, afterSending(item, undefined), rules)).toBeNull();
		}
		// Trakt has no word for a show seen whole without its episodes
		expect(whatToSend(show({ status: 'Watched', episodes: [] }), undefined, TRAKT)).toBeNull();
	});
});

describe('both sides of a title', () => {
	it('reads a note', () => {
		const note = { Type: 'Series', Title: 'Dark', 'TMDB ID': 70523, Rating: 4.5, Status: 'Complete', seen_episodes: ['S1E1-2'], episode_dates: ['2024-02-03 · S1E2'] };
		const media = parseMedia('a.md', note);
		expect(media && localTitle(media, note)).toMatchObject({ rating: 9, status: 'Watched', isSeen: true, episodes: [{ season: 1, number: 1, date: null }, { season: 1, number: 2, date: '2024-02-03' }] });
	});
	it('has nothing to say of a title without a number', () => {
		const media = parseMedia('a.md', { Type: 'Movie', Title: 'Home video' });
		expect(media && localTitle(media, {})).toBeNull();
	});
	it('reads an account', () => {
		expect(knownOf(newTitle({ type: 'Movie', isWatched: false }))).toMatchObject({ isSeen: false, status: 'Watchlist' });
		expect(knownOf(newTitle({ type: 'Movie', isWatched: false, rating: 4 }))).toMatchObject({ rating: 8, status: '' });
		expect(knownOf(newTitle({ type: 'Series', status: 'Complete', seenUpTo: { count: 12 } }))).toMatchObject({ isSeen: true, isWhole: true });
	});
	it('keeps the day whatever the time zone', () => {
		expect(new Date(instantOf('2024-05-10')).getDate()).toBe(10);
	});
	it('counts what is about to leave', () => {
		const items = [whatToSend(film({ rating: 8 }), undefined, TRAKT), whatToSend(show(), undefined, TRAKT)].filter(item => item !== null);
		expect(countOf(items)).toEqual({ movies: 1, episodes: 2, ratings: 1, statuses: 0 });
	});
});
