// A new language says that the titles already there can be updated. Nothing is asked to TMDB before a yes.
import { beforeEach, expect, test, vi } from 'vitest';
import { notices } from './support/obsidian';
import { startPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const note = (title: string, id: string) => `---\nTitle: ${title}\nType: Movie\nTMDB ID: ${id}\nStatus: Watchlist\ntags:\n  - tvtracker\n---\n`;
const NOTES = { 'Films/Heat.md': note('Heat', '949'), 'Films/Ran.md': note('Ran', '11645') };
let vault: FakeVault;
const start = async (settings: object = {}) => {
	const plugin = await startPlugin(vault, { folder: 'Films', apiKey: 'k', language: 'en-US', hiddenFeatures: [], ...settings });
	notices.length = 0;
	return plugin;
};
const said = () => notices.map(({ messageEl }) => messageEl.textContent).join('\n');
const filesOf = (plugin: SeenAndNoted) => plugin.library.all().map(({ path }) => path);

beforeEach(() => { vault = new FakeVault(NOTES); });

test('the message counts the titles and its button opens the update', async () => {
	const plugin = await start();
	expect(filesOf(plugin)).toHaveLength(2);
	const details = vi.spyOn(plugin.tmdb, 'noteDetails');
	const open = vi.spyOn(plugin.navigator, 'openRefresh').mockImplementation(() => undefined);
	await plugin.chooseLanguage('fr-FR');
	expect(plugin.settings.language).toBe('fr-FR');
	expect(notices).toHaveLength(1);
	expect(said()).toContain('2 titles');
	expect(details).not.toHaveBeenCalled();

	const button = notices[0]?.messageEl.children.flatMap(function all(child): typeof child[] { return [child, ...child.children.flatMap(all)]; }).find(({ tag }) => tag === 'button');
	await button?.click();
	expect(open).toHaveBeenCalledOnce();
	expect(notices).toHaveLength(0);
});

test('a second change replaces the message and going back takes it away', async () => {
	const plugin = await start();
	await plugin.chooseLanguage('fr-FR');
	await plugin.chooseLanguage('de-DE');
	expect(notices).toHaveLength(1);
	await plugin.chooseLanguage('en-US');
	expect(notices).toHaveLength(0);
});

test.each([
	['without a key', NOTES, { apiKey: '' }, 'fr-FR'],
	['without titles', {}, {}, 'fr-FR'],
	['for the same language', NOTES, {}, 'en-US'],
])('nothing is said %s', async (_, files, settings, code) => {
	vault = new FakeVault(files);
	const plugin = await start(settings);
	await plugin.chooseLanguage(code);
	expect(notices).toHaveLength(0);
});
