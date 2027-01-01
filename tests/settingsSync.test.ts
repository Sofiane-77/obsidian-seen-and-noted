// The file of the settings arrives from another device while the user changes one here.
import { expect, test } from 'vitest';
import { DATA, hostOf, startPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const saved = (vault: FakeVault) => JSON.parse(vault.file(DATA) ?? '{}') as Record<string, unknown>;

// The other device changed the language. The file takes a moment to be read.
async function sync(): Promise<{ vault: FakeVault; plugin: SeenAndNoted; read: () => void; done: Promise<void> }> {
	const vault = new FakeVault();
	const plugin = await startPlugin(vault, { folder: 'Films', country: 'FR', language: 'en' });
	const host = hostOf(plugin);
	const load = host.loadData.bind(host);
	vault.setFile(DATA, JSON.stringify({ ...saved(vault), language: 'de' }));
	const before: unknown = await load();
	let read = () => {};
	const held = new Promise<void>(resolve => { read = resolve; });
	// What was in the file when the reading began
	host.loadData = async () => { await held; return before; };
	const done = host.onExternalSettingsChange();
	// The reading has begun: nothing of the user can come before that
	await new Promise(resolve => setTimeout(resolve));
	return { vault, plugin, read, done };
}

test('a setting changed while the file is read is kept, with what came from the other device', async () => {
	const { vault, plugin, read, done } = await sync();
	plugin.settings.country = 'BE';
	await plugin.saveSettings();
	read();
	await done;
	expect([plugin.settings.country, plugin.settings.language]).toEqual(['BE', 'de']);
	expect([saved(vault)['country'], saved(vault)['language']]).toEqual(['BE', 'de']);
});

test('with nothing changed here, the file is not written again', async () => {
	const { vault, plugin, read, done } = await sync();
	const file = vault.file(DATA);
	read();
	await done;
	expect(plugin.settings.language).toBe('de');
	expect(vault.file(DATA)).toBe(file);
});

test('the same setting changed on both: what was just chosen here wins', async () => {
	const { plugin, read, done } = await sync();
	plugin.settings.language = 'fr';
	await plugin.saveSettings();
	read();
	await done;
	expect(plugin.settings.language).toBe('fr');
});
