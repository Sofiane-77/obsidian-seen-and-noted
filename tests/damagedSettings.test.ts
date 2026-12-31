import { expect, test } from 'vitest';
import { notices } from './support/obsidian';
import { DATA, FOLDER, startPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

const BROKEN = '{"apiKey": "a-k';
const COPY = `${FOLDER}/data-damaged.json`;
const last = () => notices[notices.length - 1]?.messageEl;

async function startBroken() {
	const vault = new FakeVault();
	vault.setFile(DATA, BROKEN);
	const plugin = await startPlugin(vault);
	return { vault, plugin };
}

test('it is said at the start, and nothing is written', async () => {
	const { vault } = await startBroken();
	expect(last()?.textContent).toContain('cannot read its settings');
	expect(vault.file(DATA)).toBe(BROKEN);
});

test('starting again keeps the damaged file next to the new one', async () => {
	const { vault } = await startBroken();
	last()?.button('Start with new settings').click();
	await expect.poll(() => last()?.textContent).toContain(COPY);
	expect(vault.file(COPY)).toBe(BROKEN);
	expect(JSON.parse(vault.file(DATA) ?? '')).toMatchObject({ apiKey: '' });
});

test('trying again reads the file once it is repaired', async () => {
	const { vault, plugin } = await startBroken();
	vault.setFile(DATA, JSON.stringify({ apiKey: 'a-key' }));
	last()?.button('Try again').click();
	await expect.poll(() => last()?.textContent).toBe('Settings found again.');
	expect(plugin.settings.apiKey).toBe('a-key');
});

test('trying again too soon says it again', async () => {
	await startBroken();
	const count = notices.length;
	last()?.button('Try again').click();
	await expect.poll(() => notices.length).toBe(count);
	expect(last()?.textContent).toContain('cannot read its settings');
});
