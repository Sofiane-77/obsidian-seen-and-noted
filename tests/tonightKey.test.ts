// What the lists of TMDB say without a key
import { expect, test, vi } from 'vitest';
import { TonightTab } from '../src/modules/screen/ui/tonightTab';
import { TmdbError } from '../src/modules/screen/providers/tmdb';
import { FakeElement } from './support/elements';
import { startPlugin, stopPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

const note = (title: string, id: number, status: string, rating = 0) => `---\nTitle: ${title}\nType: Movie\nTMDB ID: ${id}\nStatus: ${status}\nRating: ${rating}\nGenre: Crime\n---\n`;
const HEAT = { 'Seen & Noted/Heat.md': note('Heat', 949, 'Watched', 4) };
const RAN = { 'Seen & Noted/Ran.md': note('Ran', 11645, 'Watchlist') };

async function tonight(files: Record<string, string>, settings: object = {}) {
	const plugin = await startPlugin(new FakeVault(files), { folder: 'Seen & Noted', ...settings });
	const asked = vi.spyOn(plugin.suggestions, 'get').mockResolvedValue([]);
	const moment = vi.spyOn(plugin.tmdb, 'moment').mockResolvedValue([]);
	const parent = new FakeElement();
	const tab = new TonightTab(plugin, parent as unknown as HTMLElement);
	return { plugin, parent, tab, asked, moment };
}

test('without a key, "What to watch" opens on the watchlist', async () => {
	const { parent, asked, moment } = await tonight({ ...HEAT, ...RAN });
	await vi.waitFor(() => expect(parent.textContent).toContain('Ran'), { timeout: 60_000 });
	expect(parent.textContent).toContain('Pick for me');
	expect([asked.mock.calls.length, moment.mock.calls.length]).toEqual([0, 0]);
});

test('an empty watchlist offers a title and shows new ideas only with a key', async () => {
	const without = await tonight(HEAT);
	await vi.waitFor(() => expect(without.parent.textContent).toContain('Your watchlist is empty.'), { timeout: 60_000 });
	expect(without.parent.textContent).toContain('Add a movie or show');
	expect(without.parent.textContent).not.toContain('See the new ideas');
	stopPlugin(without.plugin);
	const { parent, tab } = await tonight(HEAT, { apiKey: 'k' });
	tab.open('watchlist');
	await vi.waitFor(() => expect(parent.textContent).toContain('See the new ideas'), { timeout: 60_000 });
});

test.each([
	['discover', 'New titles picked for you, close to the ones you like.'],
	['alike', 'Titles close to the ones you choose, with your own filters.'],
	['moment', 'What is popular this week, in theaters and coming soon.'],
] as const)('without a key, "%s" says what it would bring and asks nothing', async (source, text) => {
	const { parent, tab, asked, moment } = await tonight({ ...HEAT, ...RAN });
	tab.open(source);
	expect(parent.textContent).toContain(text);
	expect(parent.textContent).toContain('Your library and your watchlist do not need it.');
	expect(parent.textContent).toContain('Get my key on themoviedb.org');
	expect(parent.textContent).not.toMatch(/Try again|This one needs|Rate a few titles|Pick for me/);
	expect([asked.mock.calls.length, moment.mock.calls.length]).toEqual([0, 0]);
	// And back
	tab.open('watchlist');
	await vi.waitFor(() => expect(parent.textContent).toContain('Ran'), { timeout: 60_000 });
	expect(parent.textContent).not.toContain(text);
});

test('a key given there brings the ideas at once, a wrong one is said and not kept', async () => {
	const { plugin, parent, tab, asked } = await tonight(HEAT);
	const check = vi.spyOn(plugin.tmdb, 'checkKey').mockRejectedValueOnce(new TmdbError('invalid-key', 401)).mockResolvedValue(undefined as never);
	tab.open('discover');
	const form = parent.find(({ tag }) => tag === 'form');
	const input = form.find(({ tag }) => tag === 'input');
	input.value = 'bad';
	form.fire('submit');
	await vi.waitFor(() => expect(parent.textContent).toContain('TMDB does not know this key.'), { timeout: 60_000 });
	expect(plugin.settings.apiKey).toBe('');
	// What is typed stays when something else changes
	tab.refresh();
	expect(parent.find(({ tag }) => tag === 'input')).toBe(input);
	input.value = ' good ';
	form.fire('submit');
	await vi.waitFor(() => expect(plugin.settings.apiKey).toBe('good'), { timeout: 60_000 });
	tab.refresh();
	await vi.waitFor(() => expect(asked).toHaveBeenCalled(), { timeout: 60_000 });
	expect(check).toHaveBeenCalledTimes(2);
	expect(parent.textContent).not.toContain('Get my key');
});
