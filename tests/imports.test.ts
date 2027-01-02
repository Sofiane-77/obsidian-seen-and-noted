import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/modules/screen/domain/csv';
import { importChanges, pickMatch, readImport, withMarkedDate } from '../src/modules/screen/domain/imports';
import { readZip } from '../src/modules/screen/services/zip';
import { utc } from './support/clock';

const LB = 'Date,Name,Year,Letterboxd URI';

describe('CSV', () => {
	it('reads quotes, commas, line breaks and a BOM', () => {
		expect(parseCsv('\uFEFFName,Review\r\n"Me, ""Myself""","a\nb"\r\n\r\nHeat,\r\n')).toEqual([{ Name: 'Me, "Myself"', Review: 'a\nb' }, { Name: 'Heat', Review: '' }]);
		expect(parseCsv('')).toEqual([]);
	});
});

describe('Letterboxd', () => {
	const files = [
		{ name: 'watched.csv', text: `${LB}\n2024-01-01,Heat,1995,x\n2024-01-01,Alien,1979,y` },
		{ name: 'ratings.csv', text: `${LB},Rating\n2024-01-02,Heat,1995,x,4.5` },
		{ name: 'diary.csv', text: `${LB},Rating,Rewatch,Tags,Watched Date\n2024-02-02,Heat,1995,z,4,Yes,,2024-02-01` },
		{ name: 'reviews.csv', text: `${LB},Rating,Rewatch,Review,Tags,Watched Date\n2024-02-02,Heat,1995,z,4,Yes,"<b>Great</b> &amp; long",,2024-02-01` },
		{ name: 'watchlist.csv', text: `${LB}\n2024-01-01,Ran,1985,r` },
		{ name: 'likes/films.csv', text: `${LB}\n2024-01-01,Never seen,1985,r` },
		{ name: 'profile.csv', text: 'Date Joined,Username\n2020-01-01,me' },
	];
	const { titles, ignored } = readImport(files);
	it('puts the files together', () => {
		expect(titles.map(({ title }) => title)).toEqual(['Heat', 'Alien', 'Ran', 'Never seen']);
		expect(titles[0]).toMatchObject({ type: 'Movie', year: 1995, rating: 4.5, isWatched: true, viewings: [{ date: '2024-02-01', rating: 4, comment: 'Great & long' }] });
		expect(titles[2]).toMatchObject({ isWatched: false, viewings: [] });
		expect(titles[3]).toMatchObject({ isFavorite: true, isOnlyListed: true });
		expect(ignored).toEqual(['profile.csv']);
	});
	it('does not take the day of the tick for a viewing, unless asked', () => {
		expect(titles[1]?.viewings).toEqual([]);
		expect(withMarkedDate(titles[1]!).viewings).toEqual([{ date: '2024-01-01', rating: null, comment: '' }]);
		expect(withMarkedDate(titles[0]!).viewings).toHaveLength(1);
	});
});

it('reads IMDb, without episodes and games', () => {
	const { titles } = readImport([
		{ name: 'ratings.csv', text: 'Const,Your Rating,Date Rated,Title,Title Type,Year\ntt1,9,2024-03-04,Heat,Movie,1995\ntt2,8,2024-03-04,Pilot,TV Episode,1995' },
		{ name: 'x.csv', text: 'Position,Const,Title,Title Type,Year,Your Rating,Date Rated\n1,tt3,Fargo,TV Series,2014,,' },
	]);
	expect(titles).toMatchObject([{ imdbId: 'tt1', rating: 4.5, isWatched: true, markedOn: '2024-03-04' }, { imdbId: 'tt3', rating: null, isWatched: false }]);
	expect(titles).toHaveLength(2);
});

it('reads Trakt', () => {
	const movie = { title: 'Heat', year: 1995, ids: { trakt: 1, tmdb: 949, imdb: 'tt1' } };
	const show = { title: 'Fargo', year: 2014, ids: { tmdb: 60622 } };
	const { titles, ignored } = readImport([
		{ name: 'watched/watched-history-1.json', text: JSON.stringify([
			{ watched_at: utc('2024-02-01T12:00'), type: 'movie', movie }, { watched_at: '1970-01-01T00:00:00.000Z', type: 'movie', movie },
			{ watched_at: utc('2024-02-01T12:00'), type: 'episode', show, episode: { season: 1, number: 2 } },
		]) },
		{ name: 'watched-shows.json', text: JSON.stringify([{ last_watched_at: utc('2024-02-01T12:00'), show, seasons: [{ number: 1, episodes: [{ number: 1 }, { number: 2 }] }] }]) },
		{ name: 'ratings-movies.json', text: JSON.stringify([{ rated_at: utc('2024-02-01T12:00'), rating: 7, movie }]) },
		{ name: 'ratings-episodes.json', text: JSON.stringify([{ rating: 2, show, episode: { season: 1, number: 1 } }]) },
		{ name: 'lists-watchlist.json', text: JSON.stringify([{ listed_at: utc('2024-02-01T12:00'), movie: { title: 'Ran', year: 1985, ids: { tmdb: 11645 } } }]) },
		{ name: 'lists-list-12-best.json', text: JSON.stringify([{ listed_at: utc('2024-02-01T12:00'), movie: { title: 'Other', year: 1985, ids: { tmdb: 5 } } }]) },
		{ name: 'collection-movies.json', text: JSON.stringify([{ collected_at: utc('2024-02-01T12:00'), movie: { title: 'Owned', year: 1985, ids: { tmdb: 6 } } }]) },
		{ name: 'broken.json', text: '{' },
	]);
	expect(titles).toHaveLength(5);
	expect(titles[4]).toMatchObject({ title: 'Owned', isOnlyListed: true, isWatched: false, lists: [{ name: 'Collection' }] });
	expect(titles[3]).toMatchObject({ title: 'Other', isOnlyListed: true, lists: [{ name: 'Best' }] });
	expect(titles[0]).toMatchObject({ tmdbId: 949, rating: 3.5, isWatched: true, viewings: [{ date: '2024-02-01' }] });
	expect(titles[0]?.viewings).toHaveLength(1);
	expect(titles[1]).toMatchObject({ type: 'Series', rating: null, viewings: [], episodes: [{ season: 1, number: 2 }, { season: 1, number: 1 }] });
	expect(titles[2]).toMatchObject({ title: 'Ran', isWatched: false });
	expect(titles[1]?.episodeNotes).toEqual([{ season: 1, number: 1, rating: 1, comment: '' }]);
	expect(ignored).toEqual(['broken.json']);
});

describe('existing notes', () => {
	const [title] = readImport([{ name: 'diary.csv', text: `${LB},Rating,Rewatch,Tags,Watched Date\n2024-02-02,Heat,1995,z,4,,,2024-02-01` }]).titles;
	it('fills the gaps', () => {
		expect(importChanges({ Status: 'Watchlist', Rating: 0 }, 'Movie', title!)).toEqual({ Status: 'Watched', Rating: 4, watched: ['2024-02-01'], watch_notes: ['2024-02-01 · 4/5'] });
	});
	it('never replaces a rating, a comment or a status', () => {
		const current = { Status: 'Incomplete', Rating: 2, watched: ['2024-02-01'], watch_notes: ['2024-02-01 · 2/5 · Bof'] };
		expect(importChanges(current, 'Movie', title!)).toEqual({});
	});
});

describe('match on TMDB', () => {
	const film = (id: number, title: string, year: string, votes = 100, originalTitle = title) => ({ id, title, year, votes, originalTitle });
	it('needs the same title and about the same year', () => {
		const films = [film(1, 'Doctor Sleep', '2002'), film(2, 'Doctor Sleep', '2019'), film(3, 'Heat 2', '1995')];
		expect(pickMatch(films, 'Doctor Sleep', 2019)).toBe(2);
		expect(pickMatch(films, 'Doctor Sleep', 2020)).toBe(2);
		expect(pickMatch(films, 'Doctor Sleep', 2010)).toBeNull();
		expect(pickMatch(films, 'Heat', 1995)).toBeNull();
	});
	it('ignores punctuation and accepts the original title', () => {
		expect(pickMatch([film(1, 'Amélie', '2001', 9, 'Le Fabuleux Destin d’Amélie Poulain')], "Le fabuleux destin d'Amelie Poulain", 2001)).toBe(1);
		expect(pickMatch([film(1, 'Fast & Furious', '2009')], 'Fast and Furious', 2009)).toBe(1);
	});
	it('leaves a doubt to the user, not an obvious namesake', () => {
		expect(pickMatch([film(1, 'Alone', '2020', 80), film(2, 'Alone', '2020', 60)], 'Alone', 2020)).toBeNull();
		expect(pickMatch([film(1, 'Alone', '2020', 2), film(2, 'Alone', '2020', 900)], 'Alone', 2020)).toBe(2);
	});
});

function zip(files: { name: string; text: string; isStored?: boolean }[]): ArrayBuffer {
	const parts: Buffer[] = [];
	const directory: Buffer[] = [];
	let offset = 0;
	for (const { name, text, isStored } of files) {
		const raw = Buffer.from(text);
		const data = isStored ? raw : deflateRawSync(raw);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(Buffer.byteLength(name), 26);
		local.writeUInt16LE(4, 28);
		const entry = Buffer.alloc(46);
		entry.writeUInt32LE(0x02014b50, 0);
		entry.writeUInt16LE(isStored ? 0 : 8, 10);
		entry.writeUInt32LE(data.length, 20);
		entry.writeUInt32LE(raw.length, 24);
		entry.writeUInt16LE(Buffer.byteLength(name), 28);
		entry.writeUInt32LE(offset, 42);
		directory.push(entry, Buffer.from(name));
		const block = Buffer.concat([local, Buffer.from(name), Buffer.alloc(4), data]);
		parts.push(block);
		offset += block.length;
	}
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(offset, 16);
	const all = Buffer.concat([...parts, ...directory, end]);
	return all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer;
}

describe('zip', () => {
	it('reads compressed and stored text files, and leaves the others', async () => {
		const files = [{ name: 'été/a.csv', text: 'é'.repeat(5000) }, { name: 'b.jpg', text: 'x' }, { name: 'c.json', text: '[]', isStored: true }];
		expect(await readZip(zip(files))).toEqual([{ name: 'été/a.csv', text: 'é'.repeat(5000) }, { name: 'c.json', text: '[]' }]);
	});
	it('refuses anything else', async () => {
		await expect(readZip(new TextEncoder().encode('not a zip, but long enough to look').buffer as ArrayBuffer)).rejects.toThrow('Not a zip');
	});
});
