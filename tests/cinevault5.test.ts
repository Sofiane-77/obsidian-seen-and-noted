import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
vi.mock('obsidian', () => ({ getLanguage: () => 'en', requestUrl: vi.fn() }));
import { dayGrid } from '../src/modules/screen/domain/dayGrid';
import { readImport } from '../src/modules/screen/domain/imports';
import { parseMedia, type Media } from '../src/modules/screen/domain/media';
import { titleFacts } from '../src/modules/screen/domain/titleFacts';
import { youtubeId } from '../src/modules/screen/domain/trailer';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';
import { readZip } from '../src/modules/screen/services/zip';

let next = 1;
function film(values: Record<string, unknown>): Media {
	const id = next++;
	const media = parseMedia(`Films/${id}.md`, { Type: 'Movie', Title: `Film ${id}`, 'TMDB ID': id, Status: 'Watched', ...values });
	if (!media) throw new Error('not a title');
	return media;
}

describe('dayGrid', () => {
	it('has every day of the year once, from Monday to Sunday', () => {
		for (const [year, days] of [[2023, 365], [2024, 366], [2026, 365]] as const) {
			const { weeks, months } = dayGrid([], year, '2026-12-28');
			const dates = weeks.flat().flatMap(day => day?.date ?? []);
			expect(dates).toHaveLength(days);
			expect(new Set(dates).size).toBe(days);
			expect(weeks.every(week => week.length === 7)).toBe(true);
			for (const week of weeks) week.forEach((day, i) => { if (day) expect((new Date(`${day.date}T12:00:00`).getDay() + 6) % 7).toBe(i); });
			expect(months.map(({ month }) => month)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
		}
	});
	it('ends today without a year, even on the 29th of February', () => {
		const dates = dayGrid([], null, '2024-02-29').weeks.flat().flatMap(day => day?.date ?? []);
		expect([dates[0], dates[dates.length - 1]]).toEqual(['2023-03-01', '2024-02-29']);
	});
	it('is darker with several titles and stops at three', () => {
		const items = ['2026-03-01', '2026-03-02', '2026-03-02', '2026-03-03', '2026-03-03', '2026-03-03', '2025-03-03'].map(date => film({ watched: [date] }));
		const grid = dayGrid(items, 2026, '2026-12-28');
		expect(grid.weeks.flat().filter(day => day && day.level > 0).map(day => [day?.date, day?.level])).toEqual([['2026-03-01', 1], ['2026-03-02', 2], ['2026-03-03', 3]]);
		expect([grid.count, grid.leftOut]).toEqual([3, 0]);
	});
});

describe('titleFacts', () => {
	const options = { language: 'fr-FR', waiting: null };
	const mann = [film({ Director: ['Michael Mann'], Rating: 5, watched: ['2026-01-01'] }), film({ Director: ['Michael Mann'], Rating: 4, watched: ['2026-01-02'] })];
	it('counts the other titles seen of a director', () => {
		expect(titleFacts(film({ Director: ['Michael Mann'], Status: 'Watchlist' }), mann, options)).toContainEqual({ kind: 'director', name: 'Michael Mann', count: 2, average: 4.5 });
	});
	it('leaves out the title itself and what waits in the watchlist', () => {
		const [heat] = mann as [Media];
		const facts = titleFacts(heat, [...mann, film({ Director: ['Michael Mann'], Status: 'Watchlist' })], options);
		expect(facts).toContainEqual({ kind: 'director', name: 'Michael Mann', count: 1, average: 4 });
	});
	it('says how long a title waits, only in the watchlist', () => {
		expect(titleFacts(film({ Status: 'Watchlist' }), [], { ...options, waiting: 90 })).toEqual([{ kind: 'waiting', days: 90 }]);
		expect(titleFacts(film({ Status: 'Watchlist' }), [], { ...options, waiting: 3 })).toEqual([]);
		expect(titleFacts(film({}), [], { ...options, waiting: 90 })).toEqual([]);
	});
	it('says nothing without anything to say', () => expect(titleFacts(film({}), [], options)).toEqual([]));
});

it('knows the addresses of YouTube', () => {
	expect(youtubeId('https://www.youtube.com/watch?v=2GfZl4kuVNI')).toBe('2GfZl4kuVNI');
	expect(youtubeId('https://youtu.be/2GfZl4kuVNI?t=3')).toBe('2GfZl4kuVNI');
	expect(youtubeId('https://vimeo.com/123456')).toBeNull();
	expect(youtubeId('https://example.com/watch?v=2GfZl4kuVNI')).toBeNull();
	expect(youtubeId('')).toBeNull();
});

describe('moment', () => {
	const ask = async (list: 'films' | 'soon', country: string) => {
		const urls: string[] = [];
		const results = [
			{ id: 1, title: 'Late', release_date: '2027-03-01' }, { id: 2, title: 'Out', release_date: '2026-12-01' },
			{ id: 3, title: 'Early', release_date: '2027-01-05' }, { id: 1, title: 'Late', release_date: '2027-03-01' }, { id: 4, title: 'No date' },
		];
		const client = new TmdbClient(url => { urls.push(url); return Promise.resolve({ status: 200, headers: {}, json: { results } }); }, () => ({ apiKey: 'k', language: 'fr-FR' }));
		return { titles: (await client.moment(list, country, '2026-12-28')).map(({ title }) => title), urls };
	};
	it('only keeps films to come, the next one first', async () => {
		const { titles, urls } = await ask('soon', 'FR');
		expect(titles).toEqual(['Early', 'Late']);
		expect(urls).toHaveLength(2);
		expect(urls.every(url => url.includes('region=FR'))).toBe(true);
	});
	it('does not send the country when it is of no use or unknown', async () => {
		expect((await ask('films', 'FR')).urls[0]).not.toContain('region');
		expect((await ask('soon', '')).urls[0]).not.toContain('region');
	});
});

const ID = '0123456789abcdef0123456789abcdef';
const read = (name: string, text: string) => readImport([{ name, text }]);

describe('tables of Notion', () => {
	it('reads the usual columns, stars, dates and links', () => {
		const { titles, ignored } = read(`Movies ${ID}.csv`, '\uFEFFName,Score /5,Status,Type,Date watched,Link,Thoughts\n'
			+ 'Heat,⭐️⭐️⭐️⭐️½,✅ Watched,🎬 Movie,"March 5, 2024",https://www.themoviedb.org/movie/949-heat,Great\n'
			+ 'Fargo,,📺 Watching,TV Series,,https://www.imdb.com/title/tt2802850/,\n'
			+ 'Ran,4/5,Watched,Movie,"March 5, 2024 → March 7, 2024",,\n'
			+ 'Alien,,To watch,Movie,,,\n');
		expect(ignored).toEqual([]);
		expect(titles.map(({ title, type, status, isWatched, rating, tmdbId, imdbId, viewings }) => [title, type, status, isWatched, rating, tmdbId, imdbId, viewings.map(({ date }) => date)])).toEqual([
			['Heat', 'Movie', 'Watched', true, 4.5, 949, '', ['2024-03-05']],
			['Fargo', 'Series', 'In Progress', false, null, null, 'tt2802850', []],
			['Ran', 'Movie', 'Watched', true, 4, null, '', ['2024-03-07']],
			['Alien', 'Movie', 'Watchlist', false, null, null, '', []],
		]);
		expect(titles[0]?.viewings[0]?.comment).toBe('Great');
	});
	it('reads French names', () => {
		const { titles } = read(`Films ${ID}.csv`, 'Nom,Ma note,Statut,Vu le,Avis,Année de sortie\nLe Cercle rouge,8/10,Vu,5 mars 2024,Culte,1970\nPlaytime,,À voir,,,1967\nLe Samouraï,,En cours,,,1967\n');
		expect(titles.map(({ title, year, rating, status, viewings }) => [title, year, rating, status, viewings[0]?.date])).toEqual([
			['Le Cercle rouge', 1970, 4, 'Complete', '2024-03-05'], ['Playtime', 1967, null, 'Watchlist', undefined], ['Le Samouraï', 1967, null, 'In Progress', undefined],
		]);
	});
	it('takes an empty box for a film to watch, in Notion only', () => {
		const text = 'Name,Watched\nHeat,Yes\nRan,No\n';
		expect(read(`Movies ${ID}.csv`, text).titles.map(({ title, isWatched, isUnsure }) => [title, isWatched, isUnsure])).toEqual([['Heat', true, false], ['Ran', false, false]]);
		expect(read('movies.csv', text).titles.map(({ title }) => title)).toEqual(['Heat']);
	});
	it('leaves the type open in a file of films and series', () => {
		expect(read(`Films and series ${ID}.csv`, 'Name,Seen\nHeat,Yes\n').titles[0]?.type).toBeNull();
	});
	it('keeps the dates of films seen in a table called Watchlist', () => {
		const { titles } = read(`Watchlist ${ID}.csv`, 'Name,Status,Watched on\nHeat,Done,"May 1, 2024"\nRan,Not started,\n');
		expect(titles.map(({ title, isWatched, viewings }) => [title, isWatched, viewings.length])).toEqual([['Heat', true, 1], ['Ran', false, 0]]);
	});
	it('does not take the tasks of the same space for films', () => {
		const { titles, ignored } = readImport([
			{ name: `zip/Part-1/Films ${ID}.csv`, text: 'Name,Seen\nHeat,Yes\n' }, { name: `zip/Part-1/Films ${ID}_all.csv`, text: 'Name,Seen\nHeat,Yes\nRan,No\n' },
			{ name: `zip/Part-1/Tasks ${ID}.csv`, text: 'Name,Status\nBuy bread,Done\n' },
		]);
		expect(titles.map(({ title }) => title)).toEqual(['Heat', 'Ran']);
		expect(ignored).toEqual([`zip/Part-1/Tasks ${ID}.csv`]);
	});
});

function zipOf(files: Record<string, Buffer>): Buffer {
	const bodies: Buffer[] = [];
	const entries: Buffer[] = [];
	let offset = 0;
	for (const [name, content] of Object.entries(files)) {
		const packed = deflateRawSync(content);
		const file = Buffer.from(name);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(file.length, 26);
		const entry = Buffer.alloc(46);
		entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(0x800, 8); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(content.length, 24);
		entry.writeUInt16LE(file.length, 28); entry.writeUInt32LE(offset, 42);
		bodies.push(local, file, packed);
		entries.push(entry, file);
		offset += 30 + file.length + packed.length;
	}
	const directory = Buffer.concat(entries);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length / 2, 8); end.writeUInt16LE(entries.length / 2, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
	return Buffer.concat([...bodies, directory, end]);
}
const bufferOf = (buffer: Buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;

describe('a zip in a zip', () => {
	it('is opened once, a damaged one is left out', async () => {
		const inside = zipOf({ 'Films.csv': Buffer.from('Name\nHeat\n'), 'deep.zip': zipOf({ 'no.csv': Buffer.from('x') }) });
		const files = await readZip(bufferOf(zipOf({ 'Export-Part-1.zip': inside, 'bad.zip': Buffer.from('nothing'), 'index.html': Buffer.from('x') })));
		expect(files).toEqual([{ name: 'Export-Part-1/Films.csv', text: 'Name\nHeat\n' }]);
	});
});
