import { describe, expect, it, vi } from 'vitest';
import { hashOf } from '../src/modules/screen/services/autoSync';
import { previewImport } from '../src/modules/screen/domain/importPreview';
import { importChanges, readImport } from '../src/modules/screen/domain/imports';
import { joinExtras, mergeTitles, newTitle, type ImportedTitle, type TextFile } from '../src/modules/screen/domain/importedTitle';
import type { Frontmatter } from '../src/modules/screen/domain/frontmatter';
import { readNotes, readPluginFile, readWatchLog } from '../src/modules/screen/domain/pluginImports';
import { withoutListed, writeMatches, type Match } from '../src/modules/screen/services/importer';
import type { ScreenModule } from '../src/modules/screen/module';
import { utc } from './support/clock';

vi.mock('obsidian', () => ({ getLanguage: () => 'en', Notice: class {}, Modal: class {}, normalizePath: (path: string) => path }));

const one = (properties: Frontmatter, text = '') => { const [source] = readNotes([{ path: 'a.md', properties, text }]); return source!.read(source!.scale)[0]!; };
const files = (...list: [string, string][]) => readImport(list.map(([name, text]) => ({ name, text }))).titles;
const named = (titles: ImportedTitle[], name: string) => titles.find(({ title }) => title === name);

describe('what the sites also know', () => {
	it('Letterboxd: likes, lists, tags and a review without a day', () => {
		const head = 'Date,Name,Year,Letterboxd URI';
		const titles = files(
			['zip/watched.csv', `${head}\n2024-01-01,Heat,1995,x`], ['zip/likes/films.csv', `${head}\n2024-01-01,Heat,1995,x\n2024-01-01,Ran,1985,y`],
			['zip/likes/reviews.csv', `${head}\n2024-01-01,Someone else,1995,x`], ['zip/orphaned/likes/films.csv', `${head}\n2024-01-01,Gone,1995,x`],
			['zip/reviews.csv', `${head},Rating,Rewatch,Review,Tags,Watched Date\n2024-01-01,Heat,1995,x,,,Long,"home, noir",`],
			['zip/lists/best.csv', 'Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-01,"Best, ever",,u,"Two\nlines"\n\nPosition,Name,Year,URL,Description\n1,Alien,1979,a,\n2,Heat,1995,b,'],
		);
		expect(titles.map(({ title }) => title).sort()).toEqual(['Alien', 'Heat', 'Ran']);
		expect(named(titles, 'Heat')).toMatchObject({ isFavorite: true, isOnlyListed: false, isWatched: true, comment: 'Long', extras: [{ name: 'tags', value: 'home, noir' }], lists: [{ name: 'Best, ever', position: 2 }] });
		expect(named(titles, 'Ran')).toMatchObject({ isFavorite: true, isOnlyListed: true, isWatched: false, status: '' });
		expect(named(titles, 'Alien')).toMatchObject({ isFavorite: false, isOnlyListed: true, lists: [{ position: 1 }] });
	});
	it('Trakt: lists with their real name, favorites and comments', () => {
		const film = (title: string, tmdb: number) => ({ movie: { title, year: 2000, ids: { tmdb } } });
		const show = { title: 'Fargo', year: 2014, ids: { tmdb: 60622 } };
		const titles = files(
			['lists-lists.json', JSON.stringify([{ name: 'Best of 2024!', ids: { trakt: 12, slug: 'best-of-2024' } }])],
			['lists-list-12-best-of-2024.json', JSON.stringify([{ rank: 3, ...film('A', 1) }])], ['lists-list-13-rainy-days.json', JSON.stringify([film('A', 1)])],
			['lists-favorites.json', JSON.stringify([film('B', 2)])],
			['comments-movies.json', JSON.stringify([{ ...film('A', 1), comment: { comment: 'Nice' } }])],
			['comments-episodes.json', JSON.stringify([{ show, episode: { season: 1, number: 2 }, comment: { comment: 'Cold' } }])],
		);
		expect(named(titles, 'A')).toMatchObject({ comment: 'Nice', isOnlyListed: true, lists: [{ name: 'Best of 2024!', position: 3 }, { name: 'Rainy days', position: 1 }] });
		expect(named(titles, 'B')).toMatchObject({ isFavorite: true, lists: [], isOnlyListed: true });
		// Commented, not ticked
		expect(named(titles, 'Fargo')).toMatchObject({ episodes: [], comment: '', episodeNotes: [{ season: 1, number: 2, rating: null, comment: 'Cold' }] });
	});
	it('Trakt: a long list cut in several files, found by its number', () => {
		const film = (tmdb: number) => ({ movie: { title: `Film ${tmdb}`, year: 2000, ids: { tmdb } } });
		const titles = files(
			['lists-list-12-old-name-2.json', JSON.stringify([film(3)])], ['lists-list-12-old-name-1.json', JSON.stringify([film(1), film(2)])],
			['lists-lists.json', JSON.stringify([{ name: 'New name', ids: { trakt: 12, slug: 'new-name' } }])],
		);
		expect(titles).toHaveLength(3);
		expect(new Set(titles.flatMap(({ lists }) => lists.map(({ name }) => name)))).toEqual(new Set(['New name']));
		expect([...titles].sort((a, b) => a.lists[0]!.position - b.lists[0]!.position).map(({ title }) => title)).toEqual(['Film 1', 'Film 2', 'Film 3']);
	});
	it('Trakt: the collection is a list, never something seen', () => {
		const movie = { title: 'Heat', year: 1995, ids: { tmdb: 949 } };
		const show = { title: 'Fargo', year: 2014, ids: { tmdb: 60622 } };
		const all: TextFile[] = [
			{ name: 'zip/collection-movies.json', text: JSON.stringify([{ collected_at: utc('2024-01-02T12:00'), movie, metadata: { media_type: 'bluray', resolution: 'uhd_4k' } }]) },
			{ name: 'zip/collection-shows.json', text: JSON.stringify([{ last_collected_at: utc('2024-01-03T12:00'), show, seasons: [{ number: 1, episodes: [{ number: 1, collected_at: utc('2024-01-03T12:00') }] }] }]) },
		];
		const { titles, owned } = readImport(all);
		expect(owned).toBe(2);
		expect(named(titles, 'Heat')).toMatchObject({ isWatched: false, isOnlyListed: true, lists: [{ name: 'Collection' }], extras: [{ name: 'owned', value: 'bluray, uhd_4k, 2024-01-02' }] });
		expect(named(titles, 'Fargo')).toMatchObject({ isWatched: false, status: '', episodes: [], isOnlyListed: true });
		expect(readImport(all, { listsOwned: false })).toMatchObject({ titles: [], owned: 2 });
	});
	it('Trakt: shows given up', () => {
		const show = (tmdb: number) => ({ show: { title: `Show ${tmdb}`, year: 2014, ids: { tmdb } } });
		const seen = (tmdb: number) => ({ ...show(tmdb), type: 'episode', watched_at: utc('2024-01-02T12:00'), episode: { season: 1, number: 1 } });
		const titles = files(
			['watched-history-1.json', JSON.stringify([seen(1), seen(2), seen(3), seen(4)])],
			['hidden-dropped.json', JSON.stringify([show(1), show(9)])], ['hidden-calendar.json', JSON.stringify([show(2), show(3)])], ['hidden-progress-watched.json', JSON.stringify([show(2)])],
		);
		// Hidden from the calendar alone says nothing. Never started: not imported.
		expect(titles.map(({ title, status }) => [title, status])).toEqual([['Show 1', 'Incomplete'], ['Show 2', 'Incomplete'], ['Show 3', 'In Progress'], ['Show 4', 'In Progress']]);
	});
	it('TV Time: lists, favorites and comments', () => {
		const titles = files(
			['tracking-prod-records.csv', 'type,movie_name,release_date,watch_date,uuid\nwatch,Heat,1995-12-15,2024-01-01 10:00:00,u1\ntowatch,Ran,1985-06-01,,u2'],
			['user_tv_show_data.csv', 'tv_show_id,tv_show_name,is_followed,is_favorited\n5,Dark,1,1'],
			['lists-prod-lists.csv', 's_key,lists,objects\ncollection,[map[id:1 name:My best list s_key:k1 type:list]],\nfavorite-movies,,[map[created_at:x type:movie uuid:u1]]\nk1,,[map[id:5 type:series] map[type:movie uuid:u2]]'],
			['comments-prod-comments.csv', 'movie_name,release_date,uuid,text\nHeat,1995-12-15,u1,Long night'],
			['episode_comment.csv', 'tv_show_name,comment,episode_season_number,episode_number\nDark,hi,1,2'],
		);
		expect(named(titles, 'Heat')).toMatchObject({ isFavorite: true, isWatched: true, comment: 'Long night', isOnlyListed: false });
		expect(named(titles, 'Dark')).toMatchObject({ isFavorite: true, status: 'Watchlist', lists: [{ name: 'My best list', position: 0 }], episodeNotes: [{ season: 1, number: 2, comment: 'hi' }] });
		expect(named(titles, 'Ran')).toMatchObject({ lists: [{ name: 'My best list', position: 1 }] });
	});
	it('Simkl: a memo without a day', () => {
		expect(files(['SimklBackup.csv', 'SIMKL_ID,Title,Type,Year,Watchlist,LastEpWatched,WatchedDate,Rating,Memo,TVDB,TMDB,IMDB\n1,Ran,movie,1985,plan to watch,,,,For Sunday,,11645,'])[0]).toMatchObject({ viewings: [], comment: 'For Sunday' });
	});
	it('MyAnimeList: the start of a film, its tags and the times it was seen', () => {
		const field = (name: string, value: string) => `<${name}>${value}</${name}>`;
		const xml = `<myanimelist><anime>${Object.entries({ series_animedb_id: '9', series_title: 'Akira', series_type: 'Movie', series_episodes: '1', my_watched_episodes: '1', my_start_date: '2024-01-01', my_finish_date: '2024-01-02', my_score: '8', my_status: 'Completed', my_tags: 'cult, night', my_times_watched: '2' }).map(([name, value]) => field(name, value)).join('')}</anime></myanimelist>`;
		expect(files(['animelist.xml', xml])[0]).toMatchObject({ viewings: [{ date: '2024-01-02', started: '2024-01-01' }], extras: [{ name: 'tags', value: 'cult, night' }, { name: 'timesSeen', value: '3' }] });
	});
	it('a table: favorites, tags, and one comment for each viewing in our own export', () => {
		const [film, ran] = files(['x.csv', 'Title,Year,Status,Rating,Watched,Comment,Favorite,Tags\nHeat,1995,Watched,4,"2024-01-01, 2024-02-01","2024-01-01: Long\n2024-02-01: Better",yes,"home, noir"\nRan,1985,Watchlist,,,For Sunday,no,']);
		expect(film).toMatchObject({ isFavorite: true, extras: [{ name: 'tags', value: 'home, noir' }], comment: '', viewings: [{ date: '2024-01-01', comment: 'Long' }, { date: '2024-02-01', comment: 'Better' }] });
		expect(ran).toMatchObject({ isFavorite: false, extras: [], comment: 'For Sunday' });
	});
});

describe('what the other plugins also know', () => {
	it('WatchLog', () => {
		const read = (item: object) => readWatchLog({ titles: [{ title: 'Heat', type: 'Movie', status: 'Watching', dateStarted: '2024-02-01', watchedEpisodes: [], ...item }] })!.read(5)[0];
		expect(read({ favorite: true, priority: 'High' })).toMatchObject({ isFavorite: true, started: '2024-02-01', extras: [{ name: 'priority', value: 'High' }] });
		expect(read({ type: 'TV Show' })).toMatchObject({ started: null, isFavorite: false, extras: [{ name: 'Date started', value: '2024-02-01' }] });
	});
	it('Marathoner', () => {
		const film = { schema_version: 1, tmdb_id: 949, type: 'movie', title: 'Heat', favorite: true, date_started: '2024-02-01' };
		const text = '# Heat\n\n## Notes\nMine\n\nalone\n## Cast\nPacino';
		expect(one({ ...film, status: 'completed', date_completed: '2024-02-02' }, text)).toMatchObject({ isFavorite: true, comment: '', viewings: [{ date: '2024-02-02', started: '2024-02-01', comment: 'Mine\n\nalone' }] });
		expect(one({ ...film, status: 'watching' }, text)).toMatchObject({ viewings: [], started: '2024-02-01', comment: 'Mine\n\nalone' });
	});
	it('Reel, CineVault and Media Tracker', () => {
		expect(one({ type: 'film', tmdb_id: 949, title: 'Heat', status: 'watched', watched: [], liked: true, would_rewatch: true })).toMatchObject({ isFavorite: true, isRewatch: true });
		const vault = { media_type: 'movie', tmdb_id: 949, title: 'Heat', status: 'watched', watched_date: '2024-01-01', rating_scale: 5 };
		expect(one({ ...vault, watch_count: 3 }).extras).toEqual([{ name: 'timesSeen', value: '3' }]);
		expect(one({ ...vault, watch_count: 1 }).extras).toEqual([]);
		expect(one({ type: 'movie', title: 'Heat', rewatches: [], tmdbId: '949', tags: ['noir', 'home'] }).extras).toEqual([{ name: 'tags', value: 'noir, home' }]);
	});
	it('MediaVault', () => {
		const file = { mediavault: true, lists: [], episodeWatches: [{ mediaId: 'b', episodeId: 'e1', watchedAt: '2024-03-02' }], items: [
			{ media: { id: 'a', type: 'movie', title: 'Heat', tmdbId: 949, status: 'dropped', liked: true, notes: 'Mine', tags: ['noir'], droppedReason: 'Too long', watchCount: 4 }, watchSessions: [{ mediaId: 'a', watchDate: '2024-01-01', completedDate: '2024-01-02', watchSource: 'cinema', mood: 'calm' }] },
			{ media: { id: 'b', type: 'tv', title: 'Fargo', tmdbId: 275, status: 'watching' }, episodeProgress: [{ mediaId: 'b', episodeId: 'e1', seasonNumber: 1, episodeNumber: 1, watched: true, watchedDate: '2024-03-01' }] },
		] };
		const [film, show] = readPluginFile(JSON.stringify(file))!.read(10);
		expect(film).toMatchObject({ isFavorite: true, status: 'Incomplete', comment: 'Mine', viewings: [{ date: '2024-01-02', started: '2024-01-01', place: 'Cinema' }] });
		expect(film?.extras).toEqual([{ name: 'mood', value: 'calm' }, { name: 'tags', value: 'noir' }, { name: 'reason', value: 'Too long' }, { name: 'timesSeen', value: '4' }]);
		expect(show?.episodes).toEqual([{ season: 1, number: 1, dates: ['2024-03-01', '2024-03-02'] }]);
	});
	it('MovieLog in Chinese: a note for each year', () => {
		const part = (head: string, link: string, id: number, lines: string[], heading: string, text: string) => `## ${head}\n\n### 信息\n\n![宣传海报|350](p)\n\n- **类型**: 剧情\n- **TMDB ID**: ${id}\n- **TMDB链接**: https://www.themoviedb.org/${link}\n- **评分**: ★ 7.9/10（7000人）\n\n### 我的观看记录\n\n- **记录日期**: 2026-01-09\n${lines.join('\n')}\n\n${heading}\n\n${text}\n\n---\n\n`;
		const blank = '（请在此处填写你的观后感）';
		const text = `\n# 2026年观影记录\n\n${part('🎬 Heat - Director', 'movie/949', 949, ['- **完成日期**: 2026-01-08', '- **我的评分**: 9', '- **观看平台**: Cinema', '- **观看状态**: 已看完'], '### 观后感', 'Superb\n\nagain')}${part('🎬 Ran', 'movie/11645', 11645, ['- **完成日期**: ', '- **我的评分**: ', '- **观看平台**: ', '- **观看状态**: 计划观看'], '> **观后感**', blank)}${part('📺 Fargo - 第 2 季', 'tv/60622/season/2', 60622, ['- **完成日期**: 2026-01-05', '- **观看进度**: 3/3集', '- **我的评分**: 8', '- **观看平台**: ', '- **观看状态**: 已看完'], '> **本季观感**', 'Cold')}${part('📺 Dark - 第 1 季', 'tv/70523/season/1', 70523, ['- **完成日期**: ', '- **观看进度**: 2/10集', '- **我的评分**: ', '- **观看平台**: ', '- **观看状态**: 正在观看'], '### 本季观感', blank)}`;
		const [source] = readNotes([{ path: '2026.md', properties: { year: 2026, total_movies: 2, total_tv_shows: 2 }, text }]);
		expect(source).toMatchObject({ count: 4, scale: 10 });
		const [heat, ran, fargo, dark] = source!.read(10);
		expect(heat).toMatchObject({ title: 'Heat - Director', type: 'Movie', tmdbId: 949, status: 'Watched', rating: 4.5, viewings: [{ date: '2026-01-08', comment: 'Superb\n\nagain', place: 'Cinema' }] });
		expect(ran).toMatchObject({ status: 'Watchlist', viewings: [], comment: '', rating: null });
		expect(fargo).toMatchObject({ title: 'Fargo', type: 'Series', status: 'In Progress', episodes: [{ season: 2, number: 1 }, { season: 2, number: 2 }, { season: 2, number: 3, dates: ['2026-01-05'] }], episodeNotes: [{ season: 2, number: null, rating: 4, comment: 'Cold' }] });
		expect(dark).toMatchObject({ status: 'In Progress', episodes: [{ number: 1 }, { number: 2 }], episodeNotes: [] });
	});
});

describe('what is written', () => {
	const liked = newTitle({ type: 'Movie', title: 'Heat', isFavorite: true, isRewatch: true, isOnlyListed: true });
	it('adds a heart and never changes the rest', () => {
		expect(importChanges({ Status: 'Watched', Rating: 3 }, 'Movie', liked)).toEqual({ favorite: true, rewatch: true });
		expect(importChanges({ Status: 'Watched', favorite: true, rewatch: 'true' }, 'Movie', liked)).toEqual({});
		// Not liked there, liked here
		expect(importChanges({ Status: 'Watched', favorite: true }, 'Movie', { ...liked, isFavorite: false, isRewatch: false })).toEqual({});
	});
	it('gives a start day only to a movie in progress that has none', () => {
		const film = newTitle({ type: 'Movie', status: 'In Progress', started: '2024-01-01' });
		expect(importChanges({ Status: 'Watchlist' }, 'Movie', film)).toEqual({ Status: 'In Progress', started: '2024-01-01' });
		for (const current of [{ Status: 'Watched' }, { Status: 'In Progress', started: '2023-01-01' }]) expect(importChanges(current, 'Movie', film)).toEqual({});
	});
	it('completes the rating or the comment of an episode, whichever is missing', () => {
		const show = newTitle({ type: 'Series', episodeNotes: [{ season: 1, number: 1, rating: 4, comment: 'Theirs' }] });
		expect(importChanges({ episode_notes: ['S1E1 · Mine'] }, 'Series', show)['episode_notes']).toEqual(['S1E1 · 4/5 · Mine']);
		expect(importChanges({ episode_notes: ['S1E1 · 2/5 · Mine'] }, 'Series', show)).toEqual({});
	});
	it('is told before', () => {
		const withList = { ...liked, lists: [{ name: 'Best', position: 0 }, { name: 'Old', position: 0 }] };
		expect(previewImport({ Status: 'Watched' }, 'Movie', withList, false, '', new Set(['Best']))).toMatchObject({ kind: 'changed', isFavorite: true, isRewatch: true, lists: ['Best'] });
		expect(previewImport({ Status: 'Watched', favorite: true, rewatch: true }, 'Movie', withList, false).kind).toBe('same');
		expect(previewImport({ Status: 'In Progress' }, 'Movie', newTitle({ status: 'In Progress', started: '2024-01-01' }), false)).toMatchObject({ kind: 'changed', starts: 1 });
	});
	it('puts the extras together, one line for each name', () => {
		const film = newTitle({ comment: 'Good', extras: joinExtras([{ name: 'tags', value: 'a, b' }, { name: 'priority', value: 'High' }, { name: 'tags', value: 'b,c' }, { name: 'mood', value: ' ' }]) });
		expect(film.extras).toEqual([{ name: 'priority', value: 'High' }, { name: 'tags', value: 'a, b, c' }]);
		expect(joinExtras([{ name: 'My field', value: 'x' }, { name: 'mood', value: 'y' }]).map(({ name }) => name)).toEqual(['mood', 'My field']);
	});
	it('a paragraph already in the note is not written again', async () => {
		const { missingQuote } = await import('../src/modules/screen/domain/importPreview');
		expect(missingQuote('> Good\n', 'Good\n\nPriority: High')).toBe('Priority: High');
		expect(missingQuote('> Good\n> \n> Priority: High\n', 'Priority: High')).toBe('');
		expect(missingQuote('> Good film\n', 'Good')).toBe('Good');
	});
	it('puts two files together', () => {
		expect(mergeTitles(liked, newTitle({ title: 'Heat', isWatched: true, comment: 'Good' }))).toMatchObject({ isFavorite: true, isOnlyListed: false, isWatched: true, comment: 'Good' });
	});
	it('does not tell again what was told before this version', () => {
		const { isFavorite: _, isRewatch: _a, started: _b, extras: _c, isOnlyListed: _d, ...before } = newTitle({ title: 'Heat', language: 'fr' });
		expect(hashOf(newTitle({ title: 'Heat' }))).toBe(hashOf(before as ImportedTitle));
	});
});

it('a title only in a list is not added, and the list links to it', async () => {
	const made: unknown[] = [];
	const own = { path: 'Heat.md', title: 'Heat', type: 'Movie' };
	const plugin = {
		settings: {}, tmdb: {}, language: () => 'en-US',
		library: { find: (_type: string, id: number) => id === 949 ? own : undefined, notes: { update: async () => null, file: () => ({ path: 'Best.md', stat: { mtime: 1 } }) } },
		lists: { find: async () => undefined, createShared: async (...args: unknown[]) => { made.push(args); return 'Best.md'; } },
	} as unknown as ScreenModule;
	const match = (id: number, title: string, position: number): [string, Match] => [`movie-${id}`, { type: 'Movie', id, title: newTitle({ type: 'Movie', title, year: 1990, isOnlyListed: true, lists: [{ name: 'Best', position }] }) }];
	const found = withoutListed(plugin, { matches: new Map([match(949, 'Heat', 2), match(1, 'Ran', 1)]), notFound: [newTitle({ title: 'Lost', isOnlyListed: true }), newTitle({ title: 'Seen' })], failed: [] });
	expect([Array.from(found.matches.keys()), found.notFound.map(({ title }) => title)]).toEqual([['movie-949'], ['Seen']]);
	const report = await writeMatches(plugin, found, {}, { update: () => {}, isCancelled: () => false }, [], []);
	expect(report).toMatchObject({ created: 0, updated: 0, failed: [] });
	expect(made).toEqual([['Best', false, [
		{ type: 'Movie', id: 1, title: 'Ran', year: '1990', comment: '', media: null }, { type: 'Movie', id: 949, title: 'Heat', year: '1990', comment: '', media: own },
	], false]]);
});
