import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/modules/screen/domain/csv';
import { choose, chooseEqual, contenders, duelsLeft, isPlaced, opponent, startRange, type Range } from '../src/modules/screen/domain/duel';
import { fullExport, letterboxdFilms, letterboxdWatchlist, writeCsv, type ExportedTitle } from '../src/modules/screen/domain/export';
import { parseMedia, type Media } from '../src/modules/screen/domain/media';
import { type Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { hasLink, parseShared } from '../src/modules/screen/domain/sharedLink';
import { parseViewings } from '../src/modules/screen/domain/viewings';

const make = (properties: Frontmatter, changes: Partial<Media> = {}): ExportedTitle => {
	const all = { Type: 'Movie', 'TMDB ID': 949, Title: 'Heat', Status: 'Watched', release_date: '1995-12-15', Director: 'Michael Mann', ...properties };
	return { media: { ...parseMedia(`${String(all.Title)}.md`, all)!, ...changes }, viewings: parseViewings(all) };
};

describe('shared links', () => {
	it.each([
		['https://www.themoviedb.org/movie/949-heat?language=fr-FR', { tmdb: { type: 'Movie', id: 949 } }],
		['Fargo https://www.themoviedb.org/tv/60622-fargo/season/1', { tmdb: { type: 'Series', id: 60622 }, query: 'Fargo' }],
		['https://m.imdb.com/fr/title/tt0113277/?ref_=x', { tmdb: null, imdbId: 'tt0113277' }],
		['https://letterboxd.com/film/heat-1995/', { query: 'heat' }],
		['https://letterboxd.com/me/film/blade-runner-2049/', { query: 'blade runner 2049' }],
		['https://www.justwatch.com/fr/film/les-affranchis', { query: 'les affranchis' }],
		['https://trakt.tv/movies/1917-2019', { query: '1917' }],
		['“Heat (1995)” https://boxd.it/2bg8', { query: 'Heat' }],
		['https://example.com/x', { tmdb: null, imdbId: '', query: '' }],
	])('%s', (text, expected) => {
		expect(hasLink(text)).toBe(true);
		expect(parseShared(text)).toMatchObject(expected);
	});
	it('leaves ordinary searches alone', () => expect(['Heat', '1917', 'S.W.A.T.', 'tt'].map(hasLink)).toEqual([false, false, false, false]));
});

describe('export', () => {
	const seen = make({ Title: 'Me, "Myself"', Rating: 4.5, watched: ['2024-02-01', '2025-02-01'], watch_notes: ['2024-02-01 · 3/5 · Good, really'] });
	const estimated = make({ Title: 'Ran' }, { watched: ['2026-01-01'], isDateEstimated: true });
	const titles = [seen, estimated, make({ Title: 'Later', Status: 'Watchlist' }), make({ Title: 'Fargo', Type: 'Series', Status: 'Complete' })];
	it('writes a line per viewing for Letterboxd, without shows', () => {
		const rows = parseCsv(letterboxdFilms(titles, true));
		expect(rows.map(row => [row['Title'], row['Rating'], row['WatchedDate'], row['Rewatch'], row['Review']])).toEqual([
			['Me, "Myself"', '3', '2024-02-01', 'false', 'Good, really'], ['Me, "Myself"', '4.5', '2025-02-01', 'true', ''], ['Ran', '', '2026-01-01', 'false', '']]);
		expect(rows[0]).toMatchObject({ tmdbID: '949', Year: '1995', Directors: 'Michael Mann' });
		expect(parseCsv(letterboxdFilms(titles, false))[2]?.['WatchedDate']).toBe('');
		expect(parseCsv(letterboxdWatchlist(titles)).map(row => row['Title'])).toEqual(['Later']);
	});
	it('writes everything', () => {
		const rows = parseCsv(fullExport(titles));
		expect(rows).toHaveLength(4);
		expect(rows[0]).toMatchObject({ Type: 'Movie', Watched: '2024-02-01, 2025-02-01', Comments: '2024-02-01: Good, really' });
		// An estimate is not presented as a viewing
		expect(rows[1]).toMatchObject({ Watched: '', 'Note created': '2026-01-01' });
	});
	it('quotes line breaks', () => expect(parseCsv(writeCsv(['a'], [['x\ny']]))).toEqual([{ a: 'x\ny' }]));
});

describe('duels', () => {
	const rated = (...ratings: (number | null)[]) => ratings.map(rating => ({ rating }));
	it('starts among similar ratings', () => {
		expect(startRange(rated(5, 4.5, 4, 3, 2), { rating: 4 })).toEqual({ low: 1, high: 3 });
		expect(startRange(rated(5, 4), { rating: null })).toEqual({ low: 0, high: 2 });
		// Reordered by hand: the ratings no longer help
		expect(startRange(rated(2, 5), { rating: 3.5 })).toEqual({ low: 0, high: 2 });
		expect(startRange([], { rating: 3 })).toEqual({ low: 0, high: 0 });
	});
	it('finds the right order in the announced number of duels', () => {
		const ranking: number[] = [];
		for (let i = 0; i < 136; i++) {
			const value = (i * 37) % 137;
			let range: Range = { low: 0, high: ranking.length };
			const most = duelsLeft(range);
			let count = 0;
			while (!isPlaced(range)) { range = choose(range, value > ranking[opponent(range)]!); count++; }
			expect(count).toBeLessThanOrEqual(most);
			ranking.splice(range.low, 0, value);
		}
		expect(ranking).toEqual([...ranking].sort((a, b) => b - a));
		expect(chooseEqual({ low: 0, high: 5 })).toEqual({ low: 3, high: 3 });
	});
	it('takes titles seen and not ranked, best rated first', () => {
		const items = [make({ Title: 'a', Rating: 3 }), make({ Title: 'b', Rating: 5 }), make({ Title: 'c' }), make({ Title: 'd', Status: 'Watchlist' }), make({ Title: 'e', Rating: 4 })].map(({ media }) => media);
		expect(contenders(items, 'Movie', [{ path: 'e.md' }]).map(({ title }) => title)).toEqual(['b', 'a', 'c']);
	});
});
