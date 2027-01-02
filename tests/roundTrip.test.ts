import { describe, expect, it } from 'vitest';
import { parseSeen } from '../src/modules/screen/domain/episodes';
import { fullExport } from '../src/modules/screen/domain/export';
import { importChanges, readImport } from '../src/modules/screen/domain/imports';
import { parseMedia } from '../src/modules/screen/domain/media';
import { type Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { parseViewings } from '../src/modules/screen/domain/viewings';

const make = (properties: Frontmatter, lists: string[] = []) => {
	const all = { Type: 'Movie', 'TMDB ID': 949, Title: 'Heat', Status: 'Watched', release_date: '1995-12-15', ...properties };
	return { media: parseMedia(`${String(all.Title)}.md`, all)!, viewings: parseViewings(all), seen: parseSeen(properties['seen_episodes']), lists };
};
const back = (...titles: ReturnType<typeof make>[]) => readImport([{ name: 'seen-and-noted.csv', text: fullExport(titles) }]);

describe('our own spreadsheet', () => {
	it('brings back the heart, the mark, the plan and the lists', () => {
		const { titles, guessedScale, columns } = back(
			make({ Rating: 4.5, favorite: true, rewatch: true, watched: ['2024-02-01', '2025-02-01'], watch_notes: ['2024-02-01 · 3/5 · Good, really', '2025-02-01 · 5/5'] }, ['Noir, and more', 'Best']),
			make({ Title: 'Ran', 'TMDB ID': 11645, Status: 'Watchlist', planned: '2027-01-05' }),
			make({ Title: 'Up', 'TMDB ID': 14160, Status: 'In Progress', started: '2026-12-01' }),
		);
		expect({ guessedScale, columns }).toEqual({ guessedScale: null, columns: [] });
		expect(titles[0]).toMatchObject({ rating: 4.5, isFavorite: true, isRewatch: true, viewings: [{ date: '2024-02-01', rating: 3, comment: 'Good, really' }, { date: '2025-02-01', rating: 5 }], lists: [{ name: 'Noir, and more' }, { name: 'Best' }], extras: [] });
		expect(titles[1]).toMatchObject({ status: 'Watchlist', planned: { date: '2027-01-05' }, isFavorite: false });
		expect(titles[2]).toMatchObject({ status: 'In Progress', started: '2026-12-01', viewings: [] });
	});
	it('loses nothing of a movie seen several times', () => {
		const note = {
			watched: ['2024-01-01', '2026-02-02'], watch_notes: ['2024-01-01 · 4/5 · with: Ana · at: Cinema · First', '2026-02-02 · 5/5 · from: 2026-02-01 · with: Paul · at: Home · Second'],
			quotes: ['One', 'Two, three'], seen_without_date: 2, added: '2023-01-01', favorite: true, stopped_at: 72, moods: ['light'],
		};
		const [film] = back({ ...make(note), raw: note } as never).titles;
		// A new note has the day of today
		expect(importChanges({ added: '2026-12-31' }, 'Movie', film!)).toMatchObject(note);
		expect(film?.extras).toEqual([]);
	});
	it('knows which episodes were seen, not only how many', () => {
		const [show] = back(make({ Type: 'Series', Title: 'Fargo', 'TMDB ID': 60622, Status: 'In Progress', seen_episodes: ['S1E1-3', 'S2E5'] })).titles;
		expect(show?.episodes.map(({ season, number }) => `${season}x${number}`)).toEqual(['1x1', '1x2', '1x3', '2x5']);
		expect(show?.seenUpTo).toBeNull();
	});
	it('keeps a start apart from the ones that are finished', () => {
		const [film] = back(make({ Status: 'In Progress', started: '2026-12-01', watched: ['2024-02-02'], watch_notes: ['2024-02-02 · from: 2024-02-01 · with: Ana, Bob · at: Rex'] })).titles;
		expect(film).toMatchObject({ started: '2026-12-01' });
		const [seen] = back(make({ watched: ['2024-02-02'], watch_notes: ['2024-02-02 · from: 2024-02-01 · with: Ana, Bob · at: Rex'] })).titles;
		expect(seen?.viewings).toMatchObject([{ date: '2024-02-02', started: '2024-02-01', people: ['Ana', 'Bob'], place: 'Rex' }]);
	});
});

describe('the pages of Notion', () => {
	const id = (n: number) => String(n).repeat(32).slice(0, 32);
	const table = 'Name,Année,Note,Avis\nHeat,1995,5,"Superbe\net long"\nHeat,1986,2,\nRan,1985,4,\n';
	const page = (name: string, text: string) => ({ name: `zip/Export-1/Films/${name}.md`, text });
	const files = [
		{ name: `zip/Export-1/Films ${id(1)}.csv`, text: table }, { name: `zip/Export-1/Films ${id(1)}_all.csv`, text: table },
		page(`Heat ${id(2)}`, '# Heat\n\nAnnée: 1995\nNote: 5\nAvis: Superbe\net long\n\n## Mes idées\n\nVu avec [Ana](Ana%20abc.md) et [un lien](https://me.example/a.md).\n\n![x](Heat/x.png)\n\n- [ ] revoir'),
		page(`Heat ${id(3)}`, '# Heat\n\nAnnée: 1986\nNote: 2\n\nUn autre film.'),
		page(`Ran ${id(4)}`, '# Ran\r\n\r\nAnnée: 1985\r\nNote: 4\r\n'),
		{ name: `zip/Export-1/Films/Heat/Note ${id(5)}.md`, text: '# Ran\n\nAilleurs' },
		{ name: `zip/Export-1/Livres/Ran ${id(6)}.md`, text: '# Ran\n\nUn livre' },
	];
	it('give their text, each to its film', () => {
		const { titles, ignored } = readImport(files);
		expect(ignored).toEqual([]);
		expect(titles.map(({ title, year, from, text }) => ({ title, year, from, text }))).toEqual([
			{ title: 'Heat', year: 1995, from: 'Notion', text: '## Mes idées\n\nVu avec Ana et [un lien](https://me.example/a.md).\n\n- [ ] revoir' },
			{ title: 'Heat', year: 1986, from: 'Notion', text: 'Un autre film.' },
			{ title: 'Ran', year: 1985, from: 'Notion', text: '' },
		]);
	});
	it('lose nothing when nothing tells two pages apart', () => {
		const twins = [{ name: `Films ${id(1)}.csv`, text: 'Name\nHeat\nRan\n' }, { name: 'Films/a.md', text: '# Heat\n\nOne' }, { name: 'Films/b.md', text: '# Heat\n\nTwo' }, { name: 'Films/c.md', text: '# Ran\n\nMine' }];
		expect(readImport(twins).titles.map(({ text }) => text)).toEqual(['One\n\nTwo', 'Mine']);
	});
	it('keep the columns hidden in Notion out of the text', () => {
		const line = '\uFEFFName,Year\r\nHeat,1995';
		const { titles, ignored } = readImport([
			{ name: `zip/Films ${id(1)}.csv`, text: line }, { name: `zip/Films ${id(1)}_all.csv`, text: `${line.replace('Year', 'Year,Seen on')},"December 4, 2024 8:45 AM"` },
			{ name: `zip/Films/Heat ${id(2)}.md`, text: '# Heat\n\nSeen on: December 4, 2024 8:45 AM\nYear: 1995\n\nMine' },
		]);
		expect(ignored).toEqual([]);
		expect(titles).toMatchObject([{ title: 'Heat', text: 'Mine', viewings: [{ date: '2024-12-04' }] }]);
	});
});
