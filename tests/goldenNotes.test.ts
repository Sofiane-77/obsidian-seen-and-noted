// Every file of a library after each way of writing it. The snapshot was made before the writing of notes
// was moved apart: it must not change by itself.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { newTitle } from '../src/modules/screen/domain/importedTitle';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import type { Match } from '../src/modules/screen/services/importer';
import { applyMerge, planMerge } from '../src/modules/screen/services/merger';
import { FOLDER, startPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const TEXT = '# My notes\n\nSeen with [[Alex]].\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
const note = (properties: Record<string, string | number>, text = TEXT) => `---\n${Object.entries(properties).map(([name, value]) => `${name}: ${value}`).join('\n')}\ntags:\n  - tvtracker\n---\n${text}`;
const NOTES = {
	'Films/Heat.md': note({ 'Title': 'Heat', 'Type': 'Movie', 'TMDB ID': 949, 'Status': 'Watchlist', 'Rating': 0, 'Director': 'Michael Mann', 'stopped_at': 40 }),
	// Windows line ends, names of an older choice and a property of the user
	'Films/Ran.md': note({ 'Titre': 'Ran', 'Type': 'Movie', 'TMDB ID': 11645, 'Statut': 'Watched', 'Note': 4, 'mine': 'kept', 'Genre': 'Drama, War' }).replace(/\n/g, '\r\n'),
	'Films/Ran bis.md': note({ 'Title': 'Ran', 'Type': 'Movie', 'TMDB ID': 11645, 'Status': 'Watchlist', 'Rating': 2, 'watched': '[2020-05-01]' }, 'Another text\n'),
	// Named by the plugin and with its picture in the text: replacing it renames it and changes the link
	'Films/Old film (TMDB-M603).md': note({ 'Title': 'Old film', 'Type': 'Movie', 'TMDB ID': 603, 'Status': 'Watched', 'Rating': 1, 'Poster': 'https://image.tmdb.org/t/p/original/p603.jpg' }, '![](https://image.tmdb.org/t/p/original/p603.jpg)\n'),
	'Best.md': '---\nseen-and-noted: list\nranked: true\n---\n1. [[Ran bis]]\n2. [[Heat]]\n',
};

const details = (type: 'Movie' | 'Series', id: number): TmdbDetails => ({
	id, overview: `About ${id}`, poster_path: `/p${id}.jpg`, genres: [{ name: 'Crime' }, { name: 'Drama' }], vote_average: 7.5, popularity: 12,
	credits: { cast: [{ name: 'Al Pacino', character: 'Vincent' }], crew: [{ name: 'Someone', job: 'Director' }] }, production_companies: [{ name: 'Studio' }],
	...(type === 'Movie'
		? { title: `Film ${id}`, original_title: `Original ${id}`, release_date: '1995-12-15', runtime: 170 }
		: { name: `Show ${id}`, original_name: `Original ${id}`, first_air_date: '2017-12-01', number_of_episodes: 4, number_of_seasons: 2, in_production: false, seasons: [{ season_number: 1, episode_count: 2 }, { season_number: 2, episode_count: 2 }] }),
}) as TmdbDetails;
const episodes = (season: number) => [1, 2].map(number => ({ season, number, name: `Part ${season}.${number}`, airDate: '2018-01-01', runtime: 50, overview: '' }));

const match = (type: 'Movie' | 'Series', id: number, values: Parameters<typeof newTitle>[0]): [string, Match] =>
	[`${type === 'Movie' ? 'movie' : 'tv'}-${id}`, { type, id, title: newTitle({ type, tmdbId: id, ...values }) }];
const FILE = () => new Map([
	match('Movie', 949, { title: 'Heat', rating: 4.5, isWatched: true, viewings: [{ date: '2024-03-02', rating: 4.5, comment: 'Again', place: 'Cinema', people: ['Sam'] }], comment: 'A line about it', from: 'Letterboxd', text: 'What I wrote there', isFavorite: true }),
	match('Movie', 680, { title: 'New film', status: 'Watched', isWatched: true, viewings: [{ date: '2023-01-05', rating: 3, comment: '', place: '', people: [] }], comment: 'Loud', from: 'Letterboxd', text: 'Kept words', planned: { date: '2027-02-01', place: 'Home' } }),
	match('Series', 70523, { title: 'New show', episodes: [{ season: 1, episode: 1, date: '2022-04-04' }, { season: 1, episode: 2, date: null }] as never, rating: 5 }),
]);

let vault: FakeVault;
let plugin: SeenAndNoted;
const trail: Record<string, Record<string, string>> = {};

// Noon on the clock of whoever runs the tests. The journal writes it in universal time: it is put back to noon.
const NOON = new Date('2027-01-15T12:00:00').getTime();
const fromNoon = (time: string) => new Date(Date.parse(time) - NOON + Date.parse('2027-01-15T12:00:00Z')).toISOString();
// The dates of the files are not what is compared
function record(step: string): void {
	// Snapshots forget the Windows line ends: they are made visible
	const files: Record<string, string> = Object.fromEntries(vault.paths.sort().map(path => [path, vault.text(path).replace(/\r/g, '␍')]));
	const undo = vault.file(`${FOLDER}/undo.json`);
	if (undo) files['undo.json'] = JSON.stringify(JSON.parse(undo, (name, value: unknown) => name === 'mtime' ? 0 : name === 'date' ? fromNoon(String(value)) : value));
	trail[step] = files;
}
const titles = () => plugin.library.all();
const at = (path: string) => {
	const media = titles().find(media => media.path === path);
	if (!media) throw new Error(`No ${path} in ${vault.paths.join()}`);
	return media;
};
// Obsidian tells of a change a moment later
const settle = () => vi.advanceTimersByTimeAsync(500);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
	vi.setSystemTime(NOON);
});
afterEach(() => { vi.useRealTimers(); });

const CHOICES = {
	'as installed': {},
	'with other choices': {
		propertyNames: { Rating: 'Note', Status: 'Statut', Title: 'Titre' }, formerNames: {}, hiddenProperties: ['Popularity', 'Cast'], listFormat: 'links',
		propertyOrder: ['Status', 'Rating', 'Title'], keepsImported: true,
	},
};

test.each(Object.entries(CHOICES))('%s, every way of writing gives the same files', async (_, choices) => {
	for (const key of Object.keys(trail)) delete trail[key];
	vault = new FakeVault(NOTES);
	plugin = await startPlugin(vault, { folder: 'Films', apiKey: 'k', country: 'FR', language: 'en', keepEpisodes: true, hiddenFeatures: [], ...choices });
	plugin.tmdb = {
		details: (type: 'Movie' | 'Series', id: number) => Promise.resolve(details(type, id)),
		noteDetails: (type: 'Movie' | 'Series', id: number) => Promise.resolve(details(type, id)),
		season: (_: number, season: number) => Promise.resolve(episodes(season)),
	} as unknown as SeenAndNoted['tmdb'];
	await settle();
	record('0 start');

	await plugin.imports.importMatches({ matches: FILE(), notFound: [], failed: [] }, { writesComments: true });
	await settle();
	record('1 import');
	await plugin.undoing.undoBulk();
	await settle();
	record('2 import undone');
	await plugin.imports.importMatches({ matches: FILE(), notFound: [], failed: [] }, { writesComments: true });
	await settle();
	record('3 imported again');

	await plugin.updates.fillAll(titles());
	await settle();
	record('4 gaps filled');
	await plugin.undoing.undoBulk();
	await settle();
	record('5 filling undone');

	await plugin.updates.convertNotes();
	await settle();
	record('6 converted');
	await plugin.undoing.undoBulk();
	await settle();
	record('7 conversion undone');

	const heat = () => at('Films/Heat.md');
	await plugin.titles.setRating(heat(), 3);
	await plugin.titles.setStatus(heat(), 'Watched', '2027-01-10');
	await settle();
	await plugin.titles.addViewing(heat(), '2027-01-12');
	await plugin.userFields.setCriterion(heat(), 'Story', 4);
	await settle();
	record('8 edited by hand');
	for (let i = 0; i < 4; i++) await plugin.changes.undo();
	await settle();
	record('9 edits undone');

	const show = () => titles().find(media => media.type === 'Series') as ReturnType<typeof at>;
	await plugin.episodes.setEpisodes(show(), details('Series', 70523), [{ season: 2, number: 1 }], true);
	await plugin.details.keepEpisodes(show(), details('Series', 70523), true);
	await settle();
	record('10 episodes seen and kept');

	await plugin.updates.replaceTitle(at('Films/Old film (TMDB-M603).md'), 550);
	await settle();
	record('11 title replaced');
	await plugin.undoing.undoBulk();
	await settle();
	record('12 replacement undone');

	const kept = titles().find(media => media.path === 'Films/Ran.md') as ReturnType<typeof at>;
	await applyMerge(plugin, await planMerge(plugin, kept, [at('Films/Ran bis.md')]));
	await settle();
	record('13 merged');
	await plugin.changes.undo();
	await settle();
	record('14 merge undone');

	await plugin.titles.deleteTitle(at('Films/Heat.md'));
	await settle();
	record('15 deleted');
	await plugin.changes.undo();
	await settle();
	record('16 brought back');

	expect(trail).toMatchSnapshot();
});
