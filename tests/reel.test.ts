import { describe, expect, it, vi } from 'vitest';
import { insertedText, insertLine } from '../src/modules/screen/domain/dailyNote';
import { byMonth, firstMonths, journal, toRate } from '../src/modules/screen/domain/journal';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { isFromPlugin, readNotes, readReelCalendar, type Note } from '../src/modules/screen/domain/pluginImports';
import { isRefused, withoutRefused, withRefused } from '../src/modules/screen/domain/refused';
import { readSaved } from '../src/core/settings/savedSettings';
import { parseViewings } from '../src/modules/screen/domain/viewings';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const note = (path: string, properties: Frontmatter, text = ''): Note => ({ path, properties, text });
const read = (...notes: Note[]) => readNotes(notes).map(source => ({ name: source.name, scale: source.scale, titles: source.read(source.scale) }));

describe('settings that cannot be read', () => {
	it('starts fresh without a file and never takes a damaged one for that', () => {
		const defaults = { apiKey: '', folder: 'Seen & Noted' };
		expect(readSaved(defaults, null)).toEqual({ settings: defaults, isDamaged: false, isNew: true });
		expect(readSaved(defaults, { apiKey: 'x' })).toEqual({ settings: { apiKey: 'x', folder: 'Seen & Noted' }, isDamaged: false, isNew: false });
		for (const damaged of [undefined, '', 3, []]) expect(readSaved(defaults, damaged).isDamaged).toBe(true);
	});
});

describe('refused ideas', () => {
	const heat = { type: 'Movie' as const, id: 949, title: 'Heat' };
	it('tells a film from a show with the same number, once each', () => {
		const refused = withRefused(withRefused([heat], { ...heat, type: 'Series', title: 'Other' }), heat);
		expect(refused).toHaveLength(2);
		expect(refused[0]).toEqual(heat);
		expect(isRefused(withoutRefused(refused, 'Movie', 949), 'Movie', 949)).toBe(false);
		expect(isRefused(withoutRefused(refused, 'Movie', 949), 'Series', 949)).toBe(true);
		expect(isRefused(refused, 'Movie', null)).toBe(false);
	});
});

describe('journal', () => {
	const notes: Record<string, Frontmatter> = {
		'a.md': { watched: ['2025-12-30', '2026-01-02'], watch_notes: ['2025-12-30 · 3/5 · with: Paul · Slow'], Rating: 4 },
		'b.md': { Title: 'Alien', watched: ['2026-01-02'] },
		'c.md': { Title: 'Later', Status: 'Watchlist' },
	};
	const items = Object.entries(notes).map(([path, values]) => media(values, path));
	const show = { ...media({ Title: 'Fargo', Type: 'Series', Status: 'In Progress' }, 'd.md'), episodeDays: [{ date: '2026-01-02', count: 3 }] };
	const entries = journal([...items, show], ({ path }) => parseViewings(notes[path] ?? {}));

	it('has every viewing, the last first, with its own rating', () => {
		expect(entries.map(({ media: { title }, date }) => `${date} ${title}`)).toEqual(['2026-01-02 Alien', '2026-01-02 Fargo', '2026-01-02 Heat', '2025-12-30 Heat']);
		expect(entries[1]).toMatchObject({ episodes: 3, rating: null });
		expect(entries[2]).toMatchObject({ rating: 4, isAgain: true });
		expect(entries[3]).toMatchObject({ rating: 3, isAgain: false, people: ['Paul'], comment: 'Slow' });
	});
	it('groups by month and by day', () => {
		const months = byMonth(entries);
		expect(months.map(({ month, count, average, days }) => [month, count, average, days.length])).toEqual([['2026-01', 3, 4, 1], ['2025-12', 1, 3, 1]]);
		expect(firstMonths(months, 3)).toHaveLength(1);
		expect(firstMonths(months, 4)).toHaveLength(2);
		expect(byMonth([])).toEqual([]);
	});
	it('proposes what was seen without a rating, the last seen first', () => {
		const old = media({ Title: 'Old', watched: ['2020-01-01'] }, 'e.md');
		const undated = media({ Title: 'Undated' }, 'f.md');
		expect(toRate([undated, old, ...items, show]).map(({ title }) => title)).toEqual(['Alien', 'Old', 'Undated']);
		expect(toRate([old], 'Series')).toEqual([]);
		// Sorting must not change what the rest of the plugin reads
		expect(old.watched).toEqual(['2020-01-01']);
	});
});

it.each([['', ''], ['a\n', ''], ['# Day\n\n## Films\n\n- x\n\n## Next\n', '## Films'], ['# Day', '## Films'], ['- x\r\n- x\r\n', '']])('takes a line back out of a daily note %j', (content, heading) => {
	const after = insertLine(content, '- x', heading);
	const added = insertedText(content, after);
	const start = after.lastIndexOf(added);
	expect(added).not.toBe('');
	expect(after.slice(0, start) + after.slice(start + added.length)).toBe(content);
	expect(insertedText('abc', 'xbcd')).toBe('');
});

describe('notes of other plugins', () => {
	it('reads the films of Reel, with a review for each viewing', () => {
		const properties = { tmdb_id: 438631, type: 'film', title: 'Dune', year: 2021, status: 'watched', rating: 4.5, lists: ['Desert'], imdb_id: 'tt1160419', watched: [{ date: '2024-03-11', rating: 4, rewatch: false }, { date: '2025-01-02', rating: 5, rewatch: true }] };
		expect(isFromPlugin(properties)).toBe(true);
		const [source, ...others] = read(note('Dune.md', properties, 'Mine\n\n## 11 Mar 2024 · ★★★★\n\nThe desert holds up.\n\nReally.\n\n## 3 Feb 2020\n\nThe book.\n\n## Ideas\n\nnot a review\n'));
		expect(others).toEqual([]);
		expect(source).toMatchObject({ name: 'Reel', scale: 5 });
		expect(source?.titles[0]).toMatchObject({
			type: 'Movie', tmdbId: 438631, imdbId: 'tt1160419', rating: 4.5, status: 'Watched', comment: 'The book.', lists: [{ name: 'Desert' }],
			viewings: [{ date: '2024-03-11', rating: 4, comment: 'The desert holds up.\n\nReally.' }, { date: '2025-01-02', rating: 5, comment: '' }],
		});
	});
	it('reads the shows of Reel, with their episodes', () => {
		const [source] = read(note('Fargo.md', {
			tmdb_id: 275, type: 'tv', title: 'Fargo', first_air_year: 2014, status: 'watching', last_watched: { season: 2, episode: 3, date: '2026-08-12' },
			seasons: [{ n: 1, watched: '1-3, 5', total: 10, rating: 4.5, episode_ratings: { 3: 5 } }, { n: 2, watched: '3', total: 10 }, { n: 3, watched: '', total: 10 }],
		}), note('Dark.md', { tmdb_id: 1, type: 'tv', title: 'Dark', status: 'watchlist', seen: true, seasons: [] }));
		expect(source?.titles[0]).toMatchObject({ type: 'Series', year: 2014, status: 'In Progress', isWatched: false, episodeNotes: [{ season: 1, number: null, rating: 4.5 }, { season: 1, number: 3, rating: 5 }] });
		expect(source?.titles[0]?.episodes).toEqual([1, 2, 3, 5].map(number => ({ season: 1, number })).concat([{ season: 2, number: 3, dates: ['2026-08-12'] } as never]));
		expect(source?.titles[1]).toMatchObject({ status: 'Complete' });
	});
	it('reads CineVault, whatever the scale of each note', () => {
		const text = '## Review\n<!-- cinevault:review:start -->\nGreat.\n<!-- cinevault:review:end -->\n## Watch Log\n<!-- cinevault:watchlog:start -->\n- 2026-11-02 — ★8.0/10 — with Paul\n- 2026-11-05\n<!-- cinevault:watchlog:end -->\n';
		const [source] = read(
			note('Heat.md', { schema_version: 1, tmdb_id: 949, media_type: 'movie', title: 'Heat', year: 1995, status: 'watched', rating: 9, rating_scale: 10, watched_date: '2026-11-20', watch_count: 3 }, text),
			note('Ran.md', { schema_version: 1, tmdb_id: 11645, media_type: 'movie', title: 'Ran', status: 'watchlist', rating: null, date_added: '2026-01-01' }),
		);
		expect(source).toMatchObject({ name: 'CineVault', scale: 5 });
		expect(source?.titles[0]).toMatchObject({ rating: 4.5, comment: 'Great.', viewings: [{ date: '2026-11-02', rating: 4, comment: 'with Paul' }, { date: '2026-11-05', rating: null }, { date: '2026-11-20', rating: 4.5 }] });
		expect(source?.titles[1]).toMatchObject({ status: 'Watchlist', viewings: [] });
	});
	it('reads IMDb Importer, without the ratings of others', () => {
		const film = (values: Frontmatter) => note('x.md', { Watched: '', 'Currently watching': 'false', Title: 'X', Year: '2014–2020', imdbID: 'tt2802850', imdbRating: '8.9', Type: 'series', ...values });
		const [source] = read(film({ Watched: 'S2EP5' }), film({ Type: 'movie', Watched: 'yes' }), film({}), film({ 'Currently watching': true }), film({ Watched: 'all' }));
		expect(source?.titles.map(({ status }) => status)).toEqual(['In Progress', 'Watched', 'Watchlist', 'In Progress', 'Complete']);
		expect(source?.titles[0]).toMatchObject({ type: 'Series', year: 2014, imdbId: 'tt2802850', rating: null, seenUpTo: { season: 2, number: 5 } });
	});
	it('reads MovieLog', () => {
		const properties = { title: 'Heat', year: 1995, rating: 9, status: 'watched', date_watched: '2025-02-03', actors: ['Al Pacino'] };
		const [source] = read(note('Heat-1995.md', properties, '## Synopsis\n\nCops.\n\n## My Notes\n\nLoved it.'), note('Ran.md', { ...properties, title: 'Ran', rating: 0, status: 'to-watch', date_watched: null }, '## My Notes\n(Your thoughts go here)\n'));
		expect(source).toMatchObject({ name: 'MovieLog', scale: 10 });
		expect(source?.titles[0]).toMatchObject({ rating: 4.5, viewings: [{ date: '2025-02-03', comment: 'Loved it.' }], comment: '' });
		expect(source?.titles[1]).toMatchObject({ status: 'Watchlist', rating: null, viewings: [], comment: '' });
	});
	it('reads Reel Calendar, where a planned film is not seen yet', () => {
		const source = readReelCalendar({ settings: {}, viewings: [
			{ filePath: 'M/Heat.md', date: '2026-01-02', watched: true }, { filePath: 'M/Heat.md', date: '2026-05-01', watched: false }, { filePath: 'M/Ran.md', date: '2026-05-01', watched: false },
		] }, [note('M/Heat.md', { title: 'Heat', released: '1995-12-15', rating: 7.9 })]);
		expect(source?.read(5)).toMatchObject([{ title: 'Heat', year: 1995, rating: null, status: 'Watched', viewings: [{ date: '2026-01-02' }] }, { title: 'Ran', status: 'Watchlist' }]);
		expect(readReelCalendar({ viewings: [] }, [])).toBeNull();
		expect(readReelCalendar(null, [])).toBeNull();
	});
});
