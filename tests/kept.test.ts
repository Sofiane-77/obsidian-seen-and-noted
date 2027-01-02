import { describe, expect, it } from 'vitest';
import { missingQuote } from '../src/modules/screen/domain/importPreview';
import { readImport } from '../src/modules/screen/domain/imports';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import { conflictsOf, isPublic, keptOf, leftovers, nameInBlock, ownText, putBlock, readBlocks, withoutBlocks, writeBlock, type Kept } from '../src/modules/screen/domain/kept';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { readMediaVault, readNotes, readWatchLog } from '../src/modules/screen/domain/pluginImports';
import { utc } from './support/clock';

const one = (properties: Frontmatter, text = '') => { const [source] = readNotes([{ path: 'a.md', properties, text }]); return source!.read(source!.scale)[0]!; };
const names = (extras: { name: string }[]) => extras.map(({ name }) => name);

describe('what is worth keeping', () => {
	it('is what the user wrote, not what TMDB says', () => {
		for (const name of ['poster', 'posterUrl', 'tmdb_id', 'Genres', 'director', 'imdbRating', 'streamingServices', 'Box Office', 'updatedAt', 'réalisateur', 'aliases']) expect([name, isPublic(name)]).toEqual([name, true]);
		for (const name of ['mood', 'Watched with', 'priority', 'My genre', 'manualCast', 'createdAt', 'pinned', 'Cinema ticket', 'épreuve']) expect([name, isPublic(name)]).toEqual([name, false]);
	});
	it('leaves out what is empty, used or a link to a site', () => {
		const record = { a: 'x', b: '', c: null, d: false, e: 0, f: ['1', '2'], g: { cozy: true, sad: false }, used: 'y', web: 'https://www.imdb.com/title/tt1', blog: 'https://me.example/heat', tags: ['mediaDB/tv/movie', 'noir'] };
		expect(leftovers(record, new Set(['used']))).toEqual([{ name: 'A', value: 'x' }, { name: 'F', value: '1, 2' }, { name: 'G', value: 'Cozy' }, { name: 'Blog', value: 'https://me.example/heat' }, { name: 'tags', value: 'noir' }]);
	});
});

describe('the text of a note', () => {
	it('goes without what is known, what is drawn and what would run', () => {
		const text = '---\ntitle: Heat\n---\n# Heat\n\n![[heat.jpg]]\n\n## Plot\n\nCops and\nrobbers.\n\n## Mine\nSeen with **Ana**.\n\nAgain [[Al Pacino]].\n\n```dataview\nLIST\n```\n\n## Empty\n\n### Also empty\n\n---\n<!-- x -->\n## Review\n\nSuperb';
		expect(ownText(text, 'Heat', ['Cops and robbers.', 'Superb'])).toBe('## Mine\n\nSeen with **Ana**.\n\nAgain [[Al Pacino]].');
		expect(ownText('---\na: 1\n---\n', 'Heat', [])).toBe('');
	});
	it('keeps a heading above another one that says something', () => {
		expect(ownText('## A\n\n### B\ntext\n\n## C', 'x', [])).toBe('## A\n\n### B\n\ntext');
	});
	it('keeps the code that only shows', () => expect(ownText('```\nplain\n```', 'x', [])).toBe('```\nplain\n```'));
});

const plain = (block: string) => block.replace(/^(> \[!imported\|[^|\]]*)\|[^\]]*/, '$1');

describe('the folded block', () => {
	const kept: Kept = { from: 'WatchLog', fields: [['Priority', 'High'], ['Tags', 'a: b']], text: 'One\n\nTwo\n\n## Three' };
	const block = writeBlock(kept, 'Imported from WatchLog');
	it('is written, then read again', () => {
		expect(plain(block)).toBe('> [!imported|WatchLog]- Imported from WatchLog\n> - Priority: High\n> - Tags: a: b\n>\n> One\n>\n> Two\n>\n> ## Three');
		expect(readBlocks(`Mine\n\n${block}\n\nAfter\n\n> a quote`)).toEqual([{ ...kept, heading: 'Imported from WatchLog' }]);
		expect(readBlocks(block.replace(/\n/g, '\r\n'))).toEqual([{ ...kept, heading: 'Imported from WatchLog' }]);
		expect(readBlocks(writeBlock({ from: 'a|b]', fields: [], text: 'x' }, 'y'))[0]).toMatchObject({ from: 'a b', fields: [], text: 'x' });
	});
	it('is added once, then completed without losing anything', () => {
		const note = `Mine\n\n${block.replace('> One', '> One, by me')}\n\nAfter`;
		expect(putBlock('Mine', kept, 'H')).toMatchObject({ before: '' });
		expect(putBlock(`Mine\n\n${block}`, kept, 'Other language')).toBeNull();
		expect(putBlock(`Mine\n\n${block}`, { ...kept, fields: [], text: '' }, 'H')).toBeNull();
		const change = putBlock(note, { from: 'WatchLog', fields: [['Priority', 'Low'], ['Mood', 'calm']], text: 'Two\n\nFour' }, 'H')!;
		expect(note).toContain(change.before);
		expect(plain(change.after)).toBe('> [!imported|WatchLog]- Imported from WatchLog\n> - Priority: Low\n> - Tags: a: b\n> - Mood: calm\n>\n> One, by me\n>\n> Two\n>\n> ## Three\n>\n> Four');
		// Each source has its own
		expect(putBlock(note, { ...kept, from: 'Reel' }, 'H')?.before).toBe('');
	});
	it('does not bring back what the user changed or removed', () => {
		const mine = block.replace('> One', '> One, by me').replace('> Two\n>\n', '').replace('Priority: High', 'Priority: Mine').replace('> - Tags: a: b\n', '');
		expect(putBlock(mine, kept, 'H')).toBeNull();
		// Only what is new comes, and nothing of the rest the time after
		const next: Kept = { ...kept, text: `${kept.text}\n\nFour` };
		const after = putBlock(mine, next, 'H')!.after;
		expect(plain(after)).toBe('> [!imported|WatchLog]- Imported from WatchLog\n> - Priority: Mine\n>\n> One, by me\n>\n> ## Three\n>\n> Four');
		expect(putBlock(after, next, 'H')).toBeNull();
		expect(putBlock(after, kept, 'H')).toBeNull();
	});
	it('follows a field that comes back to its first value', () => {
		const low = putBlock(block, { ...kept, fields: [['Priority', 'Low']] }, 'H')!.after;
		expect(readBlocks(putBlock(low, kept, 'H')!.after)[0]?.fields[0]).toEqual(['Priority', 'High']);
	});
	it('takes the longer version of a paragraph nobody touched', () => {
		const next: Kept = { ...kept, text: 'One and more\n\nTwo\n\n## Three' };
		expect(readBlocks(putBlock(block, next, 'H')!.after)[0]?.text).toBe('One and more\n\nTwo\n\n## Three');
		// Shortened by the user: theirs stays
		const mine = writeBlock({ from: 'W', fields: [], text: 'A long day' }, 'H').replace('A long day', 'A long');
		expect(readBlocks(putBlock(mine, { from: 'W', fields: [], text: 'A long day at sea' }, 'H')!.after)[0]?.text).toBe('A long\n\nA long day at sea');
	});
	it('keeps the names it has when Obsidian changes language', () => {
		expect(nameInBlock(block, 'WatchLog', ['Priorité', 'Priority'])).toBe('Priority');
		expect(nameInBlock(block.replace('> - Priority: High\n', ''), 'WatchLog', ['Priorité', 'Priority'])).toBe('Priority');
		expect(nameInBlock(block, 'Reel', ['Priorité', 'Priority'])).toBe('Priorité');
	});
	it('still works without its marks', () => {
		const bare = plain(block).replace('> One', '> One, by me');
		expect(readBlocks(putBlock(bare, kept, 'H')!.after)[0]?.text).toBe('One, by me\n\nTwo\n\n## Three\n\nOne');
	});
	it('gives its comment to the text of the note', () => {
		const rest: Kept = { ...kept, text: 'Two\n\n## Three' };
		const after = putBlock(block, rest, 'H', { quoted: 'One' })!.after;
		expect(readBlocks(after)[0]).toMatchObject({ fields: kept.fields, text: 'Two\n\n## Three' });
		expect(putBlock(after, rest, 'H', { quoted: 'One' })).toBeNull();
		expect(putBlock(writeBlock({ from: 'W', fields: [], text: 'One' }, 'H'), { from: 'W', fields: [], text: '' }, 'H', { quoted: 'One' })).toMatchObject({ after: '' });
	});
	it('does not hide a comment from the text of the note', () => {
		expect(missingQuote(block, 'One')).toBe('One');
		expect(withoutBlocks(`A\n\n${block}\n\nB`)).toBe('A\n\n\n\nB');
	});
	it('gets a long field and a comment without a day as text', () => {
		const title = newTitle({ from: 'X', text: 'Body', extras: [{ name: 'mood', value: 'calm' }, { name: 'My: notes', value: 'a\nb' }] });
		expect(keptOf(title, name => name.toUpperCase(), 'Said')).toEqual({ from: 'X', fields: [['MOOD', 'calm']], text: 'Said\n\n**My  notes**\na\nb\n\nBody' });
	});
});

describe('changed here and in the original', () => {
	// The user changes "mine", the original becomes "theirs"
	const both = (base: string, mine: string, theirs: string) => {
		const of = (text: string): Kept => ({ from: 'W', fields: [], text });
		const note = writeBlock(of(`Top\n\n${base}`), 'H').replace(`> ${base}`, `> ${mine}`);
		const next = of(`Top\n\n${theirs}`);
		const read = (answer?: 'mine' | 'theirs' | 'both') => {
			const [conflict] = conflictsOf(note, next);
			const after = putBlock(note, next, 'H', answer && conflict ? { answers: new Map([[conflict.key, answer]]) } : {})?.after ?? note;
			return { text: readBlocks(after)[0]?.text.replace('Top\n\n', ''), asksAgain: conflictsOf(after, next).length > 0, isDone: putBlock(after, next, 'H') === null };
		};
		return { asks: conflictsOf(note, next), read };
	};
	it('keeps the one that has everything, without asking', () => {
		const mine = both('Seen at the Rex', 'Seen at the Rex with Ana, twice', 'Seen at the Rex with Ana');
		expect(mine.asks).toEqual([]);
		expect(mine.read()).toEqual({ text: 'Seen at the Rex with Ana, twice', asksAgain: false, isDone: true });
		const theirs = both('Seen at the Rex.', 'Seen at the Rex. With Ana', 'Seen at the Rex. With Ana and Bob');
		expect(theirs.asks).toEqual([]);
		expect(theirs.read()).toEqual({ text: 'Seen at the Rex. With Ana and Bob', asksAgain: false, isDone: true });
		// The same words
		expect(both('Seen at Rex', 'Seen at the Rex', 'seen at the Rex.').read().text).toBe('Seen at the Rex');
	});
	it('follows the original when nobody touched the note', () => {
		expect(both('Seen at the Rex', 'Seen at the Rex', 'Seen at the Max').read()).toEqual({ text: 'Seen at the Max', asksAgain: false, isDone: true });
		expect(both('Seen at the Rex with Ana', 'Seen at the Rex with Ana', 'Seen at the Rex').read().text).toBe('Seen at the Rex');
		// And back again
		const a: Kept = { from: 'W', fields: [], text: 'Seen at the Rex' };
		const changed = putBlock(writeBlock(a, 'H'), { ...a, text: 'Seen at the Max' }, 'H')!.after;
		expect(readBlocks(putBlock(changed, a, 'H')!.after)[0]?.text).toBe('Seen at the Rex');
	});
	it('asks when each one says something else', () => {
		const { asks, read } = both('Seen at the Rex', 'Seen at the Rex with Ana', 'Seen at the Rex, room 2');
		expect(asks).toMatchObject([{ name: '', mine: 'Seen at the Rex with Ana', theirs: 'Seen at the Rex, room 2' }]);
		expect(read('mine')).toEqual({ text: 'Seen at the Rex with Ana', asksAgain: false, isDone: true });
		expect(read('theirs')).toEqual({ text: 'Seen at the Rex, room 2', asksAgain: false, isDone: true });
		expect(read('both')).toEqual({ text: 'Seen at the Rex with Ana\n\nSeen at the Rex, room 2', asksAgain: false, isDone: true });
		// Nothing is lost without an answer
		expect(read()).toEqual(read('both'));
	});
	it('knows a paragraph that the user made much longer', () => {
		expect(both('Seen at the Rex.', 'Seen at the Rex and Paul came too, we loved the shooting in the street', 'Seen at the Rex, room 2, first row').asks).toMatchObject([{ mine: 'Seen at the Rex and Paul came too, we loved the shooting in the street' }]);
		expect(both('Rex.', 'Rex. Paul came too, we loved the shooting', 'Rex. Second room on the left').asks).toMatchObject([{ mine: 'Rex. Paul came too, we loved the shooting' }]);
	});
	it('asks when the user cut a text that got longer', () => {
		expect(both('Seen at the Rex with Ana', 'Seen at the Rex', 'Seen at the Rex with Ana, room 2').asks).toMatchObject([{ mine: 'Seen at the Rex' }]);
	});
	it('asks before bringing back what was removed, and leaves it out until then', () => {
		const base: Kept = { from: 'W', fields: [], text: 'Top\n\nSeen at the Rex' };
		const note = writeBlock(base, 'H').replace('\n>\n> Seen at the Rex', '');
		const next = { ...base, text: 'Top\n\nSeen at the Rex with Ana' };
		const [conflict] = conflictsOf(note, next);
		expect(conflict).toMatchObject({ mine: '', theirs: 'Seen at the Rex with Ana' });
		expect(putBlock(note, next, 'H')).toBeNull();
		const after = (answer: 'mine' | 'theirs') => putBlock(note, next, 'H', { answers: new Map([[conflict!.key, answer]]) })!.after;
		expect(readBlocks(after('theirs'))[0]?.text).toBe('Top\n\nSeen at the Rex with Ana');
		expect(readBlocks(after('mine'))[0]?.text).toBe('Top');
		expect(conflictsOf(after('mine'), next)).toEqual([]);
	});
	it('does not ask about two texts that have nothing in common', () => {
		const { asks, read } = both('Seen at the Rex', 'A cold winter evening', 'Great music by Morricone');
		expect(asks).toEqual([]);
		expect(read().text).toBe('A cold winter evening\n\nGreat music by Morricone');
	});
	it('does not take a box, stars or a sign for the same text', () => {
		expect(both('- [ ] see the end', '- [x] see the end', '- [-] see the end').asks).toHaveLength(1);
		expect(both('★★ good', '★★★ good', '★★★★ good').asks).toHaveLength(1);
	});
	it('treats a field the same way', () => {
		const of = (value: string): Kept => ({ from: 'W', fields: [['Mood', value]], text: '' });
		const note = (mine: string) => writeBlock(of('calm'), 'H').replace('Mood: calm', `Mood: ${mine}`);
		const value = (content: string) => readBlocks(content)[0]?.fields[0]?.[1];
		expect(value(putBlock(note('calm'), of('sad'), 'H')!.after)).toBe('sad');
		expect(conflictsOf(note('calm, sad'), of('sad'))).toEqual([]);
		expect(value(putBlock(note('calm, cold'), of('calm, cold, sad'), 'H')!.after)).toBe('calm, cold, sad');
		const [conflict] = conflictsOf(note('joy'), of('sad'));
		expect(conflict).toMatchObject({ name: 'Mood', mine: 'joy', theirs: 'sad' });
		// Without an answer it is asked again
		expect(putBlock(note('joy'), of('sad'), 'H')).toBeNull();
		const after = (answer: 'mine' | 'theirs' | 'both') => putBlock(note('joy'), of('sad'), 'H', { answers: new Map([[conflict!.key, answer]]) })!.after;
		expect([value(after('mine')), value(after('theirs')), value(after('both'))]).toEqual(['joy', 'sad', 'joy / sad']);
		for (const answer of ['mine', 'theirs', 'both'] as const) expect(conflictsOf(after(answer), of('sad'))).toEqual([]);
		expect(conflictsOf(after('mine'), of('angry'))).toHaveLength(1);
		const removed = writeBlock({ from: 'W', fields: [['Mood', 'calm'], ['Place', 'Rex']], text: '' }, 'H').replace('> - Mood: calm\n', '');
		expect(conflictsOf(removed, of('sad'))).toMatchObject([{ mine: '', theirs: 'sad' }]);
	});
});

describe('each source gives all it has', () => {
	it('Media DB: own fields and the text of the note', () => {
		const film = one({ type: 'movie', dataSource: 'OMDbAPI', id: 'tt0113277', title: 'Heat', year: '1995', watched: true, plot: 'Cops.', image: 'x', personalRating: 8, actors: ['A'], tags: 'mediaDB/tv/movie', 'Watched with': 'Ana' }, '---\ntitle: Heat\n---\n# Heat\n\nCops.\n\nMy own words');
		expect(film).toMatchObject({ extras: [{ name: 'Watched with', value: 'Ana' }], text: 'My own words' });
	});
	it('Media Tracker: a status of their own and the notes of its seasons', () => {
		const [source] = readNotes([
			{ path: 'M/Fargo.md', properties: { title: 'Fargo', type: 'tv', rewatches: [], status: 'With Paul', tmdb_id: '275', mood: 'cold' }, text: 'Whole' },
			{ path: 'M/Fargo S1.md', properties: { type: 'season', series: '[[M/Fargo|Fargo]]', season_number: 1, rating: 5 }, text: 'First season' },
		]);
		const [show] = source!.read(5);
		expect(show).toMatchObject({ text: 'Whole\n\nFirst season', extras: [{ name: 'mood', value: 'cold' }, { name: 'Status', value: 'With Paul' }] });
		expect(names(one({ title: 'Heat', type: 'movie', rewatches: [], status: 'Watched', tmdbId: '949' }).extras)).toEqual([]);
	});
	it('Reel, CineVault and Marathoner: reviews are not kept twice', () => {
		expect(one({ type: 'film', tmdb_id: 949, title: 'Heat', status: 'watched', watched: [{ date: '2024-03-11' }], venue: 'Rex' }, '# Heat\n\n## 11 Mar 2024 · ★★★★\nLong\n\n## Ideas\nA list')).toMatchObject({ viewings: [{ comment: 'Long' }], text: '## Ideas\n\nA list', extras: [{ name: 'Venue', value: 'Rex' }] });
		expect(one({ media_type: 'movie', tmdb_id: 949, title: 'Heat', status: 'watched', rating_scale: 5 }, '<!-- cinevault:review:start -->\nGood\n<!-- cinevault:review:end -->\n\nBelow')).toMatchObject({ comment: 'Good', text: 'Below' });
		expect(one({ schema_version: 1, tmdb_id: 949, type: 'movie', title: 'Heat', status: 'completed', date_completed: '2024-01-01' }, '## Notes\nMine\n\n## Other\nMore').text).toBe('## Other\n\nMore');
	});
	it('WatchLog: every field and what is below its note', () => {
		const item = { id: 'a', title: 'Heat', type: 'Movie', status: 'Completed', priority: 'High', review: 'Good', notes: 'Home', dateAdded: utc('2024-01-01T12:00'), dateModified: 'x', totalEpisodes: 1, episodeDuration: 170, watchedEpisodes: [1], seasons: [], pinned: true, posterUrl: 'x', communityRating: 8, manualCast: ['Bob'], director: ['Mann'], malId: 3 };
		const [film] = readWatchLog({ titles: [item] }, [{ path: 'x.md', properties: { title: 'Heat', dateAdded: item.dateAdded, episodeDuration: 170, priority: 'High' }, text: '---\na: 1\n---\n## Notes\n\nHome\n\n## Mine\n\nTicket' }])!.read(5);
		expect(film?.extras).toEqual([{ name: 'priority', value: 'High' }, { name: 'Pinned', value: '✓' }, { name: 'Manual cast', value: 'Bob' }]);
		expect(film?.addedOn).toBe('2024-01-01');
		expect(film?.text).toBe('## Mine\n\nTicket');
	});
	it('MediaVault: comfort, platform, its note and what was said of an episode', () => {
		const [show] = readMediaVault({
			media: [{ id: 'b', type: 'tv', title: 'Fargo', tmdbId: 275, status: 'watching', platform: 'Arte', cast: [{ name: 'x' }], synopsis: 'Snow', tvStatus: 'Ended', watchCount: 1, notes: '' }],
			watchSessions: [{ mediaId: 'b', episodeId: 'e1', review: 'Cold', context: 'With Ana' }], episodeProgress: [{ mediaId: 'b', episodeId: 'e1', seasonNumber: 1, episodeNumber: 1, watched: true }],
			comfortProfiles: [{ id: 'c', mediaId: 'b', comfortScore: 7, flags: { cozy: true }, updatedAt: 'x' }],
		}, [{ path: 'F.md', properties: { mediavault_id: 'b' }, text: '<!-- mediavault:start -->\n## Synopsis\nSnow\n<!-- mediavault:end -->\n\n<!-- mediavault:custom:start -->\nMy part\n<!-- mediavault:custom:end -->' }])!.read(10);
		expect(show).toMatchObject({ text: 'My part', episodeNotes: [{ season: 1, number: 1, comment: 'Cold\n\nWith Ana' }] });
		expect(Object.fromEntries(show!.extras.map(({ name, value }) => [name, value]))).toEqual({ Platform: 'Arte', 'Comfort score': '7', Flags: 'Cozy' });
	});
	it('a table: the columns nobody reads, and only them', () => {
		const { titles: [film], columns } = readImport([{ name: 'My films.csv', text: 'Title,Year,Rating,Seen with,Director\nHeat,1995,4,Ana,Mann' }]);
		expect(film).toMatchObject({ from: 'My films', extras: [{ name: 'Seen with', value: 'Ana' }] });
		expect(columns.filter(({ isKept }) => isKept).map(({ name }) => name)).toEqual(['Seen with']);
	});
	it('says which site it comes from', () => {
		expect(readImport([{ name: 'zip/diary.csv', text: 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-02-02,Heat,1995,z,4,Yes,,2024-02-01' }]).titles[0]).toMatchObject({ from: 'Letterboxd', extras: [{ name: 'Rewatch', value: 'Yes' }] });
		expect(readImport([{ name: 'Films 0123456789abcdef0123456789abcdef.csv', text: 'Title,Year\nHeat,1995' }]).titles[0]?.from).toBe('Notion');
	});
});
