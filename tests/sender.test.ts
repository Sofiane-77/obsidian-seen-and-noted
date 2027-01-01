import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Outgoing } from '../src/modules/screen/domain/remote';
import type { SendingOptions } from '../src/modules/screen/providers/account';
import { notices } from './support/obsidian';
import { startPlugin, type SeenAndNoted, stopPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

const HEAT = 'Films/Heat.md';
const note = (title: string, id: number) => `---\nTitle: ${title}\nType: Movie\nTMDB ID: ${id}\nStatus: Watched\nRating: 4\nwatched:\n  - 2026-05-02\ntags:\n  - tvtracker\n---\n`;
const progress = { update: () => undefined, isCancelled: () => false };
const A_WHILE = 20_000;
let vault: FakeVault;
let sent: string[][];
let failing: Error | null;

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00') });
	vault = new FakeVault({ [HEAT]: note('Heat', 949) });
	sent = [];
	failing = null;
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

// An account that never says what it received: only the memory of the plugin prevents sending twice
async function start(autoSend = ['trakt']): Promise<SeenAndNoted> {
	const plugin = await startPlugin(vault, { folder: 'Films', autoSend });
	plugin.trakt = {
		isConnected: () => true,
		rules: { countsAgain: true, statuses: { Movie: ['Watchlist'], Series: ['Watchlist'] } },
		library: async () => ({ titles: [], newest: 'now', isPart: true }),
		activity: async () => 'now',
		send: async (items: Outgoing[], { onSent }: SendingOptions) => {
			if (failing) throw failing;
			for (const item of items) {
				sent.push([item.title.title, ...item.days, ...(item.rating === null ? [] : [`${item.rating}/10`])]);
				await onSent?.({ done: [item], unknown: [] });
			}
		},
	} as unknown as SeenAndNoted['trakt'];
	return plugin;
}
async function agree(plugin: SeenAndNoted): Promise<void> {
	await plugin.sender.send('trakt', await plugin.sender.plan('trakt', progress) ?? [], progress);
}
const rate = async (plugin: SeenAndNoted, rating: number) => {
	const media = plugin.library.at(HEAT);
	if (media) await plugin.titles.setRating(media, rating, true);
	await vi.advanceTimersByTimeAsync(A_WHILE);
};

test('nothing leaves before the user has sent once', async () => {
	const plugin = await start();
	await rate(plugin, 5);
	expect(sent).toEqual([]);
	// Looking at the list sends nothing either
	expect(await plugin.sender.plan('trakt', progress)).toHaveLength(1);
	expect(sent).toEqual([]);
});

test('then a change leaves by itself, once', async () => {
	const plugin = await start();
	await agree(plugin);
	expect(sent).toEqual([['Heat', '2026-05-02', '8/10']]);
	await rate(plugin, 5);
	expect(sent.slice(1)).toEqual([['Heat', '10/10']]);
	vault.write(HEAT, `${vault.text(HEAT)}A word\n`);
	await vi.advanceTimersByTimeAsync(A_WHILE);
	expect(sent).toHaveLength(2);
});

test('nor again after Obsidian was closed', async () => {
	const first = await start();
	await agree(first);
	stopPlugin(first);
	const second = await start();
	await vi.advanceTimersByTimeAsync(A_WHILE);
	expect(await second.sender.plan('trakt', progress)).toEqual([]);
	expect(sent).toHaveLength(1);
	await rate(second, 5);
	expect(sent).toHaveLength(2);
});

test('waits for the end of a series of changes', async () => {
	const plugin = await start();
	await agree(plugin);
	for (const rating of [1, 2, 3]) {
		const media = plugin.library.at(HEAT);
		if (media) await plugin.titles.setRating(media, rating, true);
		await vi.advanceTimersByTimeAsync(5000);
	}
	expect(sent).toHaveLength(1);
	await vi.advanceTimersByTimeAsync(A_WHILE);
	expect(sent.slice(1)).toEqual([['Heat', '6/10']]);
});

test('only to the accounts that were chosen', async () => {
	const plugin = await start([]);
	await agree(plugin);
	await rate(plugin, 5);
	expect(sent).toHaveLength(1);
});

test('what could not leave is tried again at the next change', async () => {
	const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	const plugin = await start();
	await agree(plugin);
	failing = new Error('Away');
	await rate(plugin, 5);
	expect(sent).toHaveLength(1);
	expect(warned).toHaveBeenCalledWith('Seen & Noted: not sent', failing);
	failing = null;
	vault.write(HEAT, `${vault.text(HEAT)}A word\n`);
	await vi.advanceTimersByTimeAsync(A_WHILE);
	expect(sent.slice(1)).toEqual([['Heat', '10/10']]);
});

test('many at once are shown first', async () => {
	const plugin = await start();
	await agree(plugin);
	for (let i = 1; i <= 31; i++) await vault.app.vault.create(`Films/Title ${i}.md`, note(`Title ${i}`, i));
	await vi.advanceTimersByTimeAsync(A_WHILE);
	expect(sent).toHaveLength(1);
	expect(notices[notices.length - 1]?.messageEl.textContent).toContain('31');
});

test('a plugin that is stopped sends nothing', async () => {
	const plugin = await start();
	await agree(plugin);
	const media = plugin.library.at(HEAT);
	if (media) await plugin.titles.setRating(media, 5, true);
	await vi.advanceTimersByTimeAsync(1000);
	stopPlugin(plugin);
	await vi.advanceTimersByTimeAsync(A_WHILE);
	expect(sent).toHaveLength(1);
});
