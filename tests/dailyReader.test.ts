import type { WorkspaceLeaf } from 'obsidian';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { notices } from './support/obsidian';
import { startPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

const DAY = '2026-06-01.md';
const HEAT = '---\nTitle: Heat\nType: Movie\nTMDB ID: 949\nStatus: Watchlist\nRating: 0\ntags:\n  - tvtracker\n---\n';

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00') }); });
afterEach(() => { vi.useRealTimers(); });

// The day is written, then something else is opened
async function leaveFor(type: string): Promise<string[]> {
	const vault = new FakeVault({ 'Films/Heat.md': HEAT, [DAY]: '' });
	const plugin = await startPlugin(vault, { folder: 'Films', dailyRead: true });
	vault.write(DAY, 'Watched [[Heat]] 4/5\n');
	plugin.daily.leave({ view: { getViewType: () => type } } as WorkspaceLeaf);
	await vi.advanceTimersByTimeAsync(1000);
	return notices.map(({ messageEl }) => messageEl.textContent);
}

test('a title seen in a daily note is told when it is left', async () => {
	expect(await leaveFor('empty')).toHaveLength(1);
});

test('the library shows it itself, without a message', async () => {
	expect(await leaveFor('seen-and-noted-library')).toEqual([]);
});
