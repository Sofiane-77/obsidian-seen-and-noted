import { expect, test } from 'vitest';
import usual from './fixtures/settings.json';
import { registered } from './support/obsidian';
import { DATA, startPlugin, hostOf, stopPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

// Settings as someone has them after a year, with a part that this version does not know
const USED = {
	...usual,
	folder: 'Films', apiKey: 'a-key', omdbKey: 'another-key', language: 'fr',
	hiddenFeatures: ['duel', 'history'], platforms: ['Netflix'], goals: { 2026: 50 },
	views: [{ name: 'Noir', filters: { genre: ['Crime'] } }], ownFields: [{ name: 'shelf', label: 'Shelf', kind: 'text', options: [], type: '' }],
	propertyNames: { Rating: 'Note' }, formerNames: { Rating: ['Avis'] }, propertyOrder: ['Title', 'Rating'],
	refused: [{ type: 'Movie', id: 1, title: 'Ran' }], accountIds: { ...usual.accountIds, trakt: 'an-id' }, autoSend: ['trakt'],
	// A module of a later version and its settings
	modules: { other: true },
	other: { folder: 'Other' },
};
const text = (settings: object) => JSON.stringify(settings, null, 2);
const saved = (vault: FakeVault) => JSON.parse(vault.file(DATA) ?? 'null') as Record<string, unknown>;

test('read then written again, the file is the same, with what this version does not know', async () => {
	const vault = new FakeVault();
	vault.setFile(DATA, text(USED));
	const plugin = await startPlugin(vault);
	await plugin.saveSettings();
	expect(vault.file(DATA)).toBe(text(USED));
});

test('an older file keeps what it has and gets the usual values for the rest', async () => {
	const vault = new FakeVault();
	const older = { folder: 'Films', apiKey: 'a-key', gone: ['kept'] };
	const plugin = await startPlugin(vault, older);
	await plugin.keepSettings();
	expect({ ...saved(vault), country: usual.country }).toEqual({ ...usual, ...older });
});

test('the keys stay out of the file and come back the next time', async () => {
	const vault = new FakeVault();
	const first = await startPlugin(vault, USED);
	await first.moveKeys(true);
	const file = vault.file(DATA);
	expect(file).toBe(text({ ...USED, secretKeys: true, apiKey: '', omdbKey: '' }));
	stopPlugin(first);

	const second = await startPlugin(vault);
	expect(second.settings).toMatchObject({ apiKey: 'a-key', omdbKey: 'another-key' });
	await second.saveSettings();
	expect(vault.file(DATA)).toBe(file);

	await second.moveKeys(false);
	expect(vault.file(DATA)).toBe(text({ ...USED, secretKeys: false }));
	expect(vault.app.secretStorage.listSecrets().map(id => vault.app.secretStorage.getSecret(id)).filter(Boolean)).toEqual([]);
});

test('nothing is written over a file that cannot be read', async () => {
	const vault = new FakeVault();
	vault.setFile(DATA, '{"apiKey": "a-k');
	const plugin = await startPlugin(vault);
	await plugin.saveSettings();
	expect(vault.file(DATA)).toBe('{"apiKey": "a-k');
	// Repaired by a sync
	vault.setFile(DATA, text(USED));
	await hostOf(plugin).onExternalSettingsChange();
	expect(plugin.settings.apiKey).toBe('a-key');
});

test('changed by another device, the open windows keep the same settings', async () => {
	const vault = new FakeVault();
	const plugin = await startPlugin(vault, USED);
	const { settings } = plugin;
	vault.setFile(DATA, text({ ...USED, goal: 12 }));
	await hostOf(plugin).onExternalSettingsChange();
	expect(plugin.settings).toBe(settings);
	expect(settings.goal).toBe(12);
	await plugin.keepSettings();
	expect(vault.file(DATA)).toBe(text({ ...USED, goal: 12 }));
});

// Three cases that must not be mixed up: a first install starts with less, the others never lose a choice
test('only a first install starts with hidden features', async () => {
	const hidden = async (content?: string) => {
		const vault = new FakeVault();
		if (content !== undefined) vault.setFile(DATA, content);
		const plugin = await startPlugin(vault);
		const { hiddenFeatures } = plugin.settings;
		stopPlugin(plugin);
		return hiddenFeatures;
	};
	expect((await hidden()).length).toBeGreaterThan(0);
	expect(await hidden('{}')).toEqual([]);
	expect(await hidden('{"api')).toEqual([]);
	expect(registered.views).toEqual([]);
});
