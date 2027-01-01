// Every action that writes, on the same notes: what it changes is kept in the snapshot, then « Undo » must put
// everything back as it was. Run with the usual names of properties, then with other choices.
// A change of the snapshot is a change of what users find in their notes: read it before accepting it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { newTitle, type ImportedTitle } from '../src/modules/screen/domain/importedTitle';
import type { OwnField } from '../src/modules/screen/domain/fields';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import type { MatchResult } from '../src/modules/screen/services/importer';
import { applyMerge, planMerge } from '../src/modules/screen/services/merger';
import { notices } from './support/obsidian';
import { startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const TEXT = '# My notes\n\nSeen with [[Alex]].\n';
const note = (values: Record<string, unknown>, text = TEXT) => `---\n${Object.entries(values).map(([name, value]) => `${name}: ${Array.isArray(value) ? value.map(item => `\n  - ${item}`).join('') : value}`).join('\n')}\ntags:\n  - tvtracker\n---\n${text}`;
const RAN = { 'Title': 'Ran', 'Type': 'Movie', 'TMDB ID': 11645, 'Status': 'Watched', 'Rating': 4, 'watched': ['2020-05-01', '2024-02-03'], 'mine': 'kept', 'Genre': 'Drama, War', 'lent': 'Bob', 'rating_details': ['Story · 4/5'] };
const NOTES = {
	'Films/Heat.md': note({ 'Title': 'Heat', 'Type': 'Movie', 'TMDB ID': 949, 'Status': 'Watchlist', 'Rating': 0, 'Director': 'Michael Mann', 'planned': '2027-01-20', 'mood2': 'calm', 'priority': 'High' }),
	'Films/Ran.md': note(RAN),
	'Films/Dark.md': note({ 'Title': 'Dark', 'Type': 'Series', 'TMDB ID': 70523, 'Status': 'In Progress', 'Rating': 0, 'lent': 'Ann', 'total_episodes': 5, 'total_seasons': 2, 'season_episodes': 'S1 (2), S2 (3)', 'seen_episodes': 'S1E1', 'episodes_seen': 1, 'episode_dates': ['2026-12-01 · S1E1'] }),
	'Films/Unknown.md': note({ 'Title': 'Unknown', 'Type': 'Movie', 'Status': 'Watchlist', 'Rating': 0 }),
	'Best.md': '---\nseen-and-noted: list\nranked: true\n---\n1. [[Ran]] so good\n2. [[Heat]]\n',
	'2027-01-15.md': 'Morning\n',
};

// What TMDB says, without a network
const details = (type: string, id: number) => ({
	id, overview: `About ${id}`, poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`, genres: [{ id: 80, name: 'Crime' }, { id: 18, name: 'Drama' }], vote_average: 7.5, popularity: 12,
	origin_country: ['FR'], production_countries: [{ iso_3166_1: 'FR', name: 'France' }], imdb_id: `tt00${id}`, external_ids: { imdb_id: `tt00${id}` },
	credits: { cast: [{ id: 1, name: 'Al Pacino', character: 'Vincent' }], crew: [{ id: 2, name: 'Someone', job: 'Director', department: 'Directing' }] }, production_companies: [{ name: 'Studio' }],
	...(type === 'Movie' ? { title: `Film ${id}`, original_title: `Original ${id}`, release_date: '1995-12-15', runtime: 170 }
		: { name: `Show ${id}`, original_name: `Original ${id}`, first_air_date: '2017-12-01', number_of_episodes: 5, number_of_seasons: 2, in_production: true, status: 'Returning Series', seasons: [{ id: 1, season_number: 1, episode_count: 2, air_date: '2017-12-01' }, { id: 2, season_number: 2, episode_count: 3, air_date: '2018-12-01' }] }),
}) as unknown as TmdbDetails;
const season = (number: number) => Array.from({ length: number === 1 ? 2 : 3 }, (_, i) => ({ season: number, number: i + 1, name: `Part ${number}.${i + 1}`, airDate: '2018-01-01', runtime: 50, overview: 'o' })) as unknown as Awaited<ReturnType<SeenAndNoted['tmdb']['season']>>;

// Without a label of its own, a field is called by its property
const field = (name: string, kind: OwnField['kind'] = 'text', options: string[] = []): OwnField => ({ name, label: '', kind, options, type: '' });
const CHOICES = { status: 'Watched', rating: 4, watched: ['2027-01-15'], people: ['Sam'], place: 'Home', comment: 'Nice' };
const imported = (values: Partial<ImportedTitle>) => newTitle({ type: 'Movie', tmdbId: 680, title: 'New', ...values } as Parameters<typeof newTitle>[0]);
const matches = (title: ImportedTitle): MatchResult => ({ matches: new Map([[`movie-${title.tmdbId}`, { type: 'Movie', id: title.tmdbId ?? 0, title }]]), notFound: [], failed: [] });

let vault: FakeVault;
let plugin: SeenAndNoted;
const at = (name: string) => {
	const media = plugin.library.at(`Films/${name}.md`);
	if (!media) throw new Error(`No ${name}`);
	return media;
};
const identified = () => plugin.library.all().filter(media => media.tmdbId);

type Action = () => unknown;
// notUndone: why the command « Undo » does not put it back
interface Step { before?: Action; run: Action; notUndone?: string }
const only = (run: Action): Step => ({ run });
const kept = (why: string, step: Step): Step => ({ ...step, notUndone: why });
const SWITCH = 'a switch of the settings, turned off the same way';
const EPISODES = 'the list of episodes has its own command to take it off and to write it again';
const LIST = 'a list is edited like a note, « Undo » is about titles';
const after = (before: Action, run: Action): Step => ({ before, run });

const STEPS: Record<string, Step> = {
	'a title added': only(() => plugin.titles.addTitle('Movie', 680, CHOICES)),
	'a title added to watch': only(() => plugin.titles.addTitle('Movie', 680, { status: 'Watchlist', rating: null, watched: [], planned: '2027-02-01', comment: 'soon' })),
	'a series added': only(() => plugin.titles.addTitle('Series', 1399, { status: 'In Progress', rating: null, watched: [] })),
	'a title added twice': only(() => plugin.titles.addTitle('Movie', 949, CHOICES)),
	'a film added by hand': only(() => plugin.titles.addByHand({ type: 'Movie', title: 'Mine', year: '2001', minutes: '90', episodes: '', directors: 'Me', genres: 'Drama' }, CHOICES, null)),
	'a series added by hand': only(() => plugin.titles.addByHand({ type: 'Series', title: 'Mine too', year: '2001', minutes: '', episodes: '8', directors: '', genres: '' }, { status: 'Watchlist', rating: null, watched: [] }, null)),
	'a title deleted': only(() => plugin.titles.deleteTitle(at('Ran'))),
	'a rating given': only(() => plugin.titles.setRating(at('Heat'), 3.5)),
	'a rating removed': only(() => plugin.titles.setRating(at('Ran'), null)),
	'marked to watch again': only(() => plugin.titles.setRewatch(at('Ran'), true)),
	'warnings written': only(() => plugin.titles.setWarnings(at('Ran'), ['violence'])),
	'an undated viewing': only(() => plugin.titles.addUndated(at('Heat'))),
	'an undated viewing removed': after(() => plugin.titles.addUndated(at('Ran')), () => plugin.titles.removeUndated(at('Ran'))),
	'moods written': only(() => plugin.titles.setMoods(at('Ran'), ['calm'])),
	'a favorite': only(() => plugin.titles.setFavorite(at('Ran'), true)),
	'a suggestion refused': only(() => plugin.titles.refuse({ type: 'Movie', id: 5, title: 'No' })),
	'watched on a date': only(() => plugin.titles.setStatus(at('Heat'), 'Watched', '2027-01-14')),
	'watched without a date': only(() => plugin.titles.setStatus(at('Heat'), 'Watched', null)),
	'started': only(() => plugin.titles.setStatus(at('Heat'), 'In Progress', null)),
	'started then watched': after(() => plugin.titles.setStatus(at('Heat'), 'In Progress', null), () => plugin.titles.setStatus(at('Heat'), 'Watched', '2027-01-15')),
	'read in the daily notes': only(() => plugin.titles.addFromDaily([
		{ media: at('Heat'), date: '2027-01-10', episodes: [], rating: 4, comment: 'hm', isRest: false, key: 'heat', path: '2027-01-15.md', line: 'Heat', oldRating: null, isSure: true },
		{ media: at('Dark'), date: '2027-01-11', episodes: [{ season: 1, number: 2 }], rating: 3, comment: 'ok', isRest: false, key: 'dark', path: '2027-01-15.md', line: 'Dark', oldRating: null, isSure: true },
	])),
	'a viewing added': only(() => plugin.titles.addViewing(at('Ran'), '2026-12-31', '2026-12-30')),
	'a planned viewing done': only(() => plugin.titles.addViewing(at('Heat'), '2027-01-15')),
	'a viewing in the future': only(() => plugin.titles.addViewing(at('Ran'), '2030-01-01')),
	'the start of a film': only(() => plugin.titles.setMovieStart(at('Heat'), '2027-01-13')),
	'stopped in the middle': only(() => plugin.titles.setStop(at('Heat'), 42)),
	'a viewing planned': only(() => plugin.titles.plan(at('Ran'), '2027-03-01', 'Cinema')),
	'a plan removed': only(() => plugin.titles.plan(at('Heat'), null)),
	'the place of a plan': only(() => plugin.titles.planPlace(at('Heat'), 'Home')),
	'a viewing moved': only(() => plugin.titles.moveViewing(at('Ran'), '2020-05-01', '2020-06-01')),
	'a viewing edited': only(() => plugin.titles.editViewing(at('Ran'), '2020-05-01', { rating: 2, comment: 'meh', place: 'X', people: ['Z'] })),
	'the start of a viewing': only(() => plugin.titles.setStart(at('Ran'), '2024-02-03', '2024-02-01')),
	'a viewing removed': only(() => plugin.titles.removeViewing(at('Ran'), '2024-02-03')),
	'a series started again': only(() => plugin.episodes.restartShow(at('Dark'))),
	'a run removed': after(() => plugin.episodes.restartShow(at('Dark')), () => plugin.episodes.removeRun(at('Dark'), 0)),
	'episodes seen': only(() => plugin.episodes.setEpisodes(at('Dark'), details('Series', 70523), [{ season: 1, number: 2 }, { season: 2, number: 1 }], true)),
	'an episode not seen': only(() => plugin.episodes.setEpisodes(at('Dark'), details('Series', 70523), [{ season: 1, number: 1 }], false)),
	'the date of an episode': only(() => plugin.episodes.setEpisodeDate(at('Dark'), { season: 1, number: 1 }, '2026-11-30')),
	'a note on an episode': only(() => plugin.episodes.noteEpisode(at('Dark'), details('Series', 70523), { season: 1, number: 2, rating: 4, comment: 'wow' }, true)),
	'an episode skipped': only(() => plugin.episodes.setSkipped(at('Dark'), details('Series', 70523), [{ season: 2, number: 1 }], true)),
	'an own property': only(() => plugin.userFields.setField(at('Ran'), field('lent'), 'Carl')),
	'a criterion rated': only(() => plugin.userFields.setCriterion(at('Ran'), 'Story', 5)),
	'an own property renamed': only(() => plugin.userFields.changeField(field('lent'), field('loaned'))),
	'a choice renamed': after(() => plugin.userFields.changeField(field('lent'), field('lent', 'choice', ['Bob', 'Ann'])),
		() => plugin.userFields.changeField(field('lent', 'choice', ['Bob', 'Ann']), field('lent', 'choice', ['Robert', 'Ann']), [['Bob', 'Robert']])),
	'a criterion renamed': only(() => plugin.userFields.renameCriterion('Story', 'Plot')),
	'priorities added': kept(SWITCH, only(() => plugin.userFields.addPriority())),
	'priorities removed': kept(SWITCH, after(() => plugin.userFields.addPriority(), () => plugin.userFields.removePriority())),
	'a note refreshed': only(() => plugin.updates.refreshNote(at('Heat'))),
	'a title replaced': only(() => plugin.updates.replaceTitle(at('Unknown'), 550)),
	'notes converted': only(() => plugin.updates.convertNotes()),
	'countries filled in': only(() => plugin.updates.fillCountries(plugin.library.all())),
	'missing details filled in': only(() => plugin.updates.fillAll(identified())),
	'everything refreshed': only(() => plugin.updates.refreshAll(identified())),
	'a refresh looked at first': only(async () => { const preview = await plugin.updates.previewRefresh(identified()); if (preview) await plugin.updates.applyRefresh(preview); }),
	'a poster chosen': only(() => plugin.pictures.setPoster(at('Ran'), '/new.jpg')),
	'a banner chosen': only(() => plugin.pictures.setBanner(at('Ran'), '/new.jpg')),
	'a banner moved': only(() => plugin.pictures.setBannerPosition(at('Ran'), 30)),
	'every episode written': kept(EPISODES, only(() => plugin.details.keepAllEpisodes())),
	'the episodes removed': kept(EPISODES, after(() => plugin.details.keepAllEpisodes(), () => plugin.details.removeEpisodes())),
	'a file imported': only(() => plugin.imports.importMatches(matches(imported({ isWatched: true, rating: 4, viewings: [{ date: '2023-01-05', rating: 3, comment: 'x', place: '', people: [] }], comment: 'c' })), { writesComments: true })),
	'an import on a title already there': only(() => plugin.imports.importMatches(matches(imported({ tmdbId: 11645, title: 'Ran', isWatched: true, rating: 1, viewings: [{ date: '2019-01-05', rating: 3, comment: 'x', place: '', people: [] }] })), {})),
	'titles imported': only(() => plugin.imports.importTitles([imported({ isWatched: true, rating: 5 })])),
	'a list made': kept(LIST, only(() => plugin.lists.create('Cosy', false, [at('Ran'), at('Heat')]))),
	'a shared list': kept(LIST, only(() => plugin.lists.createShared('From', true, [{ media: null, type: 'Movie', id: 12, title: 'X', year: '1999', comment: 'good' }, { media: at('Ran'), type: 'Movie', id: 11645, title: 'Ran', year: '1985', comment: '' }]))),
	'a title added to a list': kept(LIST, only(() => plugin.lists.add('Best.md', at('Dark')))),
	'a title put in a list': kept(LIST, only(() => plugin.lists.insert('Best.md', at('Dark'), at('Ran')))),
	'a list reordered': kept(LIST, only(() => plugin.lists.move('Best.md', 0, 1, '[[Ran]] so good'))),
	'a title taken out of a list': kept(LIST, only(() => plugin.lists.removeTitle('Best.md', at('Ran')))),
	'a list no longer ranked': kept(LIST, only(() => plugin.lists.setRanked('Best.md', false))),
	'a list renamed': kept(LIST, only(() => plugin.lists.rename('Best.md', 'Better'))),
	'a list deleted': kept(LIST, only(() => plugin.lists.trash('Best.md'))),
	'two titles merged': only(async () => applyMerge(plugin, await planMerge(plugin, at('Heat'), [at('Ran')]))),
	'a title noted twice merged': after(async () => { await vault.app.vault.create('Films/Ran 2.md', note({ ...RAN, watched: ['2019-01-01'] }, 'Other\n')); await vi.advanceTimersByTimeAsync(300); },
		async () => applyMerge(plugin, await planMerge(plugin, at('Ran'), [at('Ran 2')]))),
	'watched with company': only(async () => { plugin.company.setCompany(['Sam']); await plugin.titles.setStatus(at('Heat'), 'Watched', '2027-01-15'); }),
};

const SETTINGS = { folder: 'Films', apiKey: 'k', country: 'FR', language: 'en', hiddenFeatures: [], ownFields: [field('lent')], criteria: ['Story'] };
const MODES = {
	'usual names': {},
	'other choices': { propertyNames: { Rating: 'Note', Status: 'Statut', Title: 'Titre' }, listFormat: 'links', hiddenProperties: ['Popularity'], dailyNote: true, offlinePosters: false, keepEpisodes: true, tags: 'seen, {{type}}' },
};

// Every note and the settings. Notes are read as values: Obsidian writes the same properties in more than one way.
const notes = () => Object.fromEntries(vault.paths.sort().map(path => [path, [vault.properties(path), vault.text(path).replace(/^---\n[\s\S]*?\n---\n/, '').trim()]]));
// 'verified' is what the plugin remembers of the titles it has checked, not something the user set
const state = () => ({ notes: notes(), settings: { ...structuredClone(plugin.settings), verified: [] } });
const files = () => new Map([...vault.paths.map(path => [path, vault.text(path)] as const), ['settings', JSON.stringify(plugin.settings, null, 1)] as const]);

// The lines taken away and the lines added, in their order
function lineChanges(before: string, now: string): string[] {
	const a = before.split('\n'), b = now.split('\n');
	const same = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
	const common = (i: number, j: number) => same[i]?.[j] ?? 0;
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) (same[i] as number[])[j] = a[i] === b[j] ? common(i + 1, j + 1) + 1 : Math.max(common(i + 1, j), common(i, j + 1));
	}
	const out: string[] = [];
	for (let i = 0, j = 0; i < a.length || j < b.length;) {
		if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; } else if (j >= b.length || (i < a.length && common(i + 1, j) >= common(i, j + 1))) out.push(`- ${a[i++]}`);
		else out.push(`+ ${b[j++]}`);
	}
	return out;
}
function changes(before: Map<string, string>, now: Map<string, string>): string {
	return [...new Set([...before.keys(), ...now.keys()])].sort().flatMap(path => {
		const was = before.get(path), is = now.get(path);
		if (was === is) return [];
		if (is === undefined) return [`removed: ${path}`];
		return [`${was === undefined ? 'new' : 'changed'}: ${path}`, ...lineChanges(was ?? '', is).filter(line => was !== undefined || line !== '- ')];
	}).join('\n');
}

// Until the action is over, with its timers
async function finish(action: Action): Promise<string> {
	let isOver = false, error = '';
	const running = (async () => { try { await action(); } catch (reason) { error = (reason as Error).message; } isOver = true; })();
	for (let i = 0; i < 40 && !isOver; i++) await vi.advanceTimersByTimeAsync(500);
	if (!isOver) throw new Error('It never ends');
	await running;
	await vi.advanceTimersByTimeAsync(3000);
	return error;
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
	vi.setSystemTime(new Date('2027-01-15T12:00:00Z'));
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe.each(Object.entries(MODES))('with %s', (_, mode) => {
	test.each(Object.entries(STEPS))('%s', async (_name, step) => {
		vault = new FakeVault(NOTES);
		// What a merge needs from Obsidian about links
		Object.assign(vault.app.fileManager, { generateMarkdownLink: (file: { basename: string }, _path: string, part = '', alias = '') => `[[${file.basename}${part}${alias ? `|${alias}` : ''}]]` });
		Object.assign(vault.app.metadataCache, { fileToLinktext: (file: { basename: string }) => file.basename, resolvedLinks: { 'Best.md': { 'Films/Ran.md': 1, 'Films/Heat.md': 1 } } });
		plugin = await startPlugin(vault, { ...SETTINGS, ...mode });
		plugin.tmdb = { details: async (type: string, id: number) => details(type, id), noteDetails: async (type: string, id: number) => details(type, id), season: async (_show: number, number: number) => season(number) } as unknown as SeenAndNoted['tmdb'];
		await vi.advanceTimersByTimeAsync(500);
		if (step.before) expect(await finish(step.before)).toBe('');
		const was = files(), wasState = state();
		notices.length = 0;

		const error = await finish(step.run);
		expect([error && `error: ${error}`, ...notices.map(({ messageEl }) => `said: ${messageEl.textContent}`), changes(was, files())].filter(Boolean).join('\n')).toMatchSnapshot();

		if (!step.notUndone) {
			expect(await finish(() => plugin.undoing.undo())).toBe('');
			expect(state()).toEqual(wasState);
		}
		stopPlugin(plugin);
		delete (window as unknown as { seenAndNotedLeftover?: unknown }).seenAndNotedLeftover;
	});
});
