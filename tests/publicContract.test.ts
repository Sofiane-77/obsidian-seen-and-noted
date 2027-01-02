import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import manifest from '../manifest.json';
import { forgetKeys, toSave } from '../src/core/settings/secretKeys';
import { DEFAULT_TAG } from '../src/modules/screen/domain/media';
import { PROPERTIES } from '../src/modules/screen/domain/noteProperties';
import { themeVariables } from '../src/core/theme/theme';
import { readMerge } from '../src/modules/screen/services/merger';
import { DEFAULT_SETTINGS, SECRET_IDS } from '../src/modules/screen/settings';
import { THEMES } from '../themes';
import settings from './fixtures/settings.json';
import { registered } from './support/obsidian';
import { FOLDER, startPlugin, stopPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

// What the vaults, the shortcuts and the notes of people rely on. A name that changes here is lost there:
// these lists only grow and nothing in them is computed from the source.

const COMMANDS = [
	'open', 'open-sidebar', 'add', 'add-by-hand', 'read-daily-notes', 'fill-dates', 'refresh', 'download-posters', 'download-banners', 'check-library',
	'year-in-review', 'month-in-review', 'fill-episode-dates', 'check-platforms', 'check-services', 'template', 'journal',
	'open-library', 'open-tonight', 'open-upcoming', 'open-lists', 'open-games', 'open-statistics',
	'rate-seen', 'undo', 'help', 'first-steps', 'history', 'import', 'export', 'calendar', 'duel', 'together', 'paste-list', 'add-many',
	'insert-episode', 'insert-quote', 'open-note-sheet', 'refresh-note', 'create-base', 'insert-widget',
];
const PROPERTY_NAMES = [
	'Title', 'original_title', 'latin_title', 'Type', 'Status', 'Rating', 'rating_details', 'favorite', 'rewatch', 'watched', 'seen_without_date', 'watch_notes', 'started', 'stopped_at',
	'planned', 'planned_at', 'quotes', 'moods', 'content_warnings', 'reported_warnings', 'disputed_warnings', 'unlikely_warnings', 'warnings_page', 'warnings_checked', 'added',
	'TMDB ID', 'imdb_id', 'found_on', 'Poster', 'banner', 'banner_position', 'tmdb_banner', 'Genre', 'Director', 'Writer', 'Cast', 'cast_roles', 'overview', 'tagline', 'awards',
	'based_on', 'release_date', 'Duration', 'age_rating', 'Avg vote', 'imdb_rating', 'rotten_tomatoes', 'metacritic', 'Popularity', 'original_language', 'origin_country', 'trailer',
	'belongs_to_collection', 'saga_number', 'production_company', 'network', 'Available On', 'budget', 'revenue', 'First Air Date', 'total_seasons', 'total_episodes', 'season_episodes',
	'episodes_seen', 'seen_episodes', 'skipped_episodes', 'episode_notes', 'episode_dates', 'earlier_runs', 'episode_runtime', 'last_episode_date', 'in_production',
];
const SECRETS = {
	apiKey: 'seen-and-noted-tmdb', omdbKey: 'seen-and-noted-omdb', tvdbKey: 'seen-and-noted-thetvdb', tvdbPinKey: 'seen-and-noted-thetvdb-pin',
	dogDieKey: 'seen-and-noted-doesthedogdie', jellyfinToken: 'seen-and-noted-jellyfin', stremioToken: 'seen-and-noted-stremio', nuvioToken: 'seen-and-noted-nuvio',
	traktToken: 'seen-and-noted-trakt', simklToken: 'seen-and-noted-simkl', malToken: 'seen-and-noted-myanimelist', anilistToken: 'seen-and-noted-anilist',
};
const FILES = ['accounts', 'availability', 'data', 'doesthedogdie', 'exports', 'history', 'merge', 'sync', 'undo'];
// Kept by the device, where these tests do not go
const ON_THE_DEVICE = [
	'seen-and-noted-offline', 'seen-and-noted-news', 'seen-and-noted-shows', 'seen-and-noted-library', 'seen-and-noted-time',
];

const sorted = (items: Iterable<string>) => [...items].sort();

test('the plugin', () => {
	expect(manifest).toMatchObject({ id: 'seen-and-noted', name: 'Seen and Noted', minAppVersion: '1.10.0', isDesktopOnly: false });
});

test('what it adds to Obsidian and takes away', async () => {
	const vault = new FakeVault();
	const plugin = await startPlugin(vault, {});
	expect(sorted(registered.commands)).toEqual(sorted(COMMANDS));
	expect({ ...registered, commands: [] }).toEqual({
		views: ['seen-and-noted-library', 'seen-and-noted-side'],
		commands: [],
		// Obsidian knows an icon by its title: another one would be shown again to those who hid it
		ribbon: [{ icon: 'clapperboard', title: 'Open library' }],
		codeBlocks: ['seen-and-noted'],
		bases: ['seen-and-noted-posters'],
		protocols: ['seen-and-noted-mal', 'seen-and-noted'],
		settingTabs: 1,
	});
	stopPlugin(plugin);
	expect(Object.values(registered).flat()).toEqual([0]);
	expect(vault.listeners).toBe(0);
});

test('a view of the user has its own command', async () => {
	await startPlugin(new FakeVault(), { views: [{ name: 'Noir' }] });
	expect(registered.commands).toContain('view-Noir');
});

test('the settings and their usual values', () => {
	// The country is the one of the device
	expect({ ...DEFAULT_SETTINGS, country: settings.country }).toEqual(settings);
});

test('the names in the notes', () => {
	expect(PROPERTIES.map(({ name }) => name)).toEqual(PROPERTY_NAMES);
	expect(DEFAULT_TAG).toBe('tvtracker');
});

test('a list is a note with these properties', async () => {
	const list = (more: string) => `---\nseen-and-noted: list\n${more}---\n1. [[Heat]]\n`;
	const plugin = await startPlugin(new FakeVault({ 'Lists/Best.md': list('ranked: true\n'), 'Lists/Later.md': list(''), 'Other.md': '1. [[Heat]]\n' }), {});
	expect((await plugin.lists.all()).map(({ name, isRanked }) => [name, isRanked])).toEqual([['Best', true], ['Later', false]]);
});

test('the names of the keys in the secret storage', () => {
	const kept = new Map<string, string>();
	const secrets = { getSecret: (id: string) => kept.get(id) ?? null, setSecret: (id: string, value: string) => { kept.set(id, value); } };
	const names = Object.keys(SECRETS);
	toSave({ ...DEFAULT_SETTINGS, secretKeys: true, ...Object.fromEntries(names.map(name => [name, name])) }, secrets, SECRET_IDS);
	expect(Object.fromEntries(Array.from(kept, ([id, name]) => [name, id]))).toEqual(SECRETS);
	forgetKeys(secrets, SECRET_IDS);
	expect([...kept.values()].filter(Boolean)).toEqual([]);
});

test('the files next to the settings', async () => {
	const vault = new FakeVault({ 'Films/Heat.md': '---\nTitle: Heat\nType: Movie\nTMDB ID: 949\nStatus: Watchlist\ntags: [tvtracker]\n---\n' });
	const plugin = await startPlugin(vault, { folder: 'Films', apiKey: 'a-key', platforms: ['Netflix'] });
	// Each one is only read when it is needed
	await plugin.library.notes.bulkDate();
	await readMerge(plugin);
	await plugin.availability.isDue();
	await plugin.dogDie.forget();
	await plugin.sender.forget('trakt');
	await plugin.autoSync.forget('trakt');
	const files = [...vault.asked, plugin.sent.path].filter(path => path.startsWith(`${FOLDER}/`));
	expect(sorted(new Set(files))).toEqual([...FILES.map(name => `${FOLDER}/${name}.json`), `${FOLDER}/undo-copies.jsonl`, `${FOLDER}/undo-journal.jsonl`].sort());
});

test('the copy of a file that cannot be read', async () => {
	const vault = new FakeVault({ 'Films/Heat.md': '---\nTitle: Heat\nType: Movie\nTMDB ID: 949\nStatus: Watchlist\ntags: [tvtracker]\n---\n' });
	for (const name of FILES.filter(name => name !== 'data')) vault.setFile(`${FOLDER}/${name}.json`, '{');
	const plugin = await startPlugin(vault, { folder: 'Films', apiKey: 'a-key', platforms: ['Netflix'] });
	// Each one is only read when it is needed
	await plugin.library.notes.bulkDate();
	await readMerge(plugin);
	await plugin.availability.isDue();
	await plugin.sent.read();
	await plugin.history.load();
	await plugin.dogDie.load();
	await plugin.sender.forget('trakt');
	await plugin.autoSync.forget('trakt');
	expect(FILES.filter(name => vault.file(`${FOLDER}/${name}-damaged.json`) === '{')).toEqual(FILES.filter(name => name !== 'data'));
});

test('the names kept by the device', () => {
	const src = new URL('../src/', import.meta.url);
	const all = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(path => path.endsWith('.ts')).map(path => readFileSync(new URL(path.replace(/\\/g, '/'), src), 'utf8')).join('\n');
	expect(ON_THE_DEVICE.filter(name => !all.includes(`= '${name}';`))).toEqual([]);
});

test('the colours a snippet can use', () => {
	const colors = ['background', 'cards', 'text', 'muted', 'accent', 'stars', 'charts', 'on-accent'];
	const [theme] = Object.values(THEMES);
	if (!theme) throw new Error('No theme');
	expect(sorted(Object.keys(themeVariables(theme)))).toEqual(sorted(['light', 'dark'].flatMap(variant => colors.map(color => `--seen-and-noted-${variant}-${color}`))));
});
