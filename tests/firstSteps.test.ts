// What a new user finds after a first title
import { expect, test, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/modules/screen/settings';
import { NOT_ESSENTIAL } from '../src/modules/screen/domain/features';
import { Welcome } from '../src/modules/screen/ui/welcome';
import { FakeElement } from './support/elements';
import { DATA, startPlugin, stopPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const note = (title: string, id: number, status: string, rating = 0) => `---\nTitle: ${title}\nType: Movie\nTMDB ID: ${id}\nStatus: ${status}\nRating: ${rating}\nGenre: Crime\n---\n`;
const HEAT = { 'Seen & Noted/Heat.md': note('Heat', 949, 'Watched', 4) };
const FEATURES = 'The journal, lists, games and more can be turned on.';
const KEY = 'A free TMDB key adds overviews in your language, actors and new ideas.';

function welcomeOf(plugin: SeenAndNoted) {
	const page = new FakeElement(), line = new FakeElement();
	const welcome = new Welcome(plugin, page as unknown as HTMLElement, line as unknown as HTMLElement);
	return { welcome, page, line, refresh: () => { welcome.refresh(); return line.textContent; } };
}
// Without settings, the plugin has just been installed
async function installed(files: Record<string, string> = HEAT) {
	const vault = new FakeVault(files);
	return { vault, plugin: await startPlugin(vault) };
}

test('an empty library has the first steps and no line', async () => {
	const { plugin } = await installed({});
	const { page, refresh } = welcomeOf(plugin);
	expect(refresh()).toBe('');
	expect(page.textContent).toContain('Welcome to Seen & Noted');
});

test('after a first title, one line says what is left', async () => {
	const { plugin } = await installed();
	const { page, refresh } = welcomeOf(plugin);
	expect(refresh()).toContain(FEATURES);
	expect(page.textContent).toBe('');
	plugin.settings.hiddenFeatures = [];
	expect(refresh()).toContain(KEY);
	plugin.settings.apiKey = 'k';
	expect(refresh()).toBe('');
});

test('someone who already had the plugin never sees it', async () => {
	const plugin = await startPlugin(new FakeVault(HEAT), { folder: 'Seen & Noted', hiddenFeatures: [...NOT_ESSENTIAL] });
	expect(welcomeOf(plugin).refresh()).toBe('');
	expect(DEFAULT_SETTINGS.offersSteps).toBe(false);
});

test('closed, it does not come back, even after a restart or without a title', async () => {
	const { vault, plugin } = await installed();
	const { line, refresh } = welcomeOf(plugin);
	refresh();
	const close = line.children[0]?.children.find(({ tag, label }) => tag === 'button' && label === 'Do not show again');
	close?.click();
	expect(refresh()).toBe('');
	await vi.waitFor(() => expect(JSON.parse(vault.file(DATA) ?? '')).toMatchObject({ offersSteps: false }), { timeout: 60_000 });
	stopPlugin(plugin);
	const again = await startPlugin(vault);
	expect(welcomeOf(again).refresh()).toBe('');
});

test('the line stays after a restart as long as it is not closed', async () => {
	const { vault, plugin } = await installed();
	await plugin.saveSettings();
	stopPlugin(plugin);
	expect(welcomeOf(await startPlugin(vault)).refresh()).toContain(FEATURES);
});

test('the steps open again with titles, then leave for another page', async () => {
	const { plugin } = await installed();
	const { welcome, page, line, refresh } = welcomeOf(plugin);
	refresh();
	line.button('Choose').click();
	expect(line.textContent).toBe('');
	expect(page.textContent).toContain('Make it yours');
	expect(page.textContent).toContain('Connect TMDB (optional)');
	// The titles are there: nothing says to add one
	expect(page.textContent).not.toContain('Add your movies');
	welcome.leave();
	expect(page.textContent).toBe('');
	expect(line.textContent).toContain(FEATURES);
	welcome.open();
	page.button('Done').click();
	expect([page.textContent, refresh(), plugin.settings.offersSteps]).toEqual(['', '', false]);
});

test('the command still shows them to everyone', async () => {
	const plugin = await startPlugin(new FakeVault(HEAT), { folder: 'Seen & Noted', hidesWelcome: true, apiKey: 'k' });
	const { welcome, page } = welcomeOf(plugin);
	welcome.open();
	expect(page.textContent).toContain('Your key works.');
});
