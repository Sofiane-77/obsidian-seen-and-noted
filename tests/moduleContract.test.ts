import { describe, expect, test } from 'vitest';
import type { ModuleEntry } from '../src/core/module';
import { DATA, startHost } from './support/plugin';
import { FakeVault } from './support/vault';

// What a module brings has to be used by the plugin. One that is added to MODULES in main.ts and forgotten elsewhere is refused here.
interface Inside { modules: { entries(): ModuleEntry[] }; store: { current: Record<string, unknown>; write(): Promise<void> } }
const PLUGIN_SETTINGS = ['secretKeys', 'modules', 'theme', 'customTheme'];

async function start() {
	const vault = new FakeVault();
	const { modules, store } = await startHost(vault) as unknown as Inside;
	return { vault, store, entries: modules.entries() };
}
const { entries } = await start();
const shared = (names: string[][]) => names.flat().filter((name, i, all) => all.indexOf(name) !== i);

describe.each(entries.map(entry => [entry.id, entry] as const))('the module "%s"', (_, { defaults, firstSettings, secretIds }) => {
	test('starts with its own settings', async () => {
		const { store } = await start();
		expect(store.current).toMatchObject({ ...defaults, ...firstSettings, modules: {} });
	});

	test('has its keys out of data.json when the user wants it', async () => {
		const { store, vault } = await start();
		store.current['secretKeys'] = true;
		for (const name of Object.keys(secretIds)) store.current[name] = `private-${name}`;
		await store.write();
		expect(vault.file(DATA)).not.toContain('private-');
		for (const [name, id] of Object.entries(secretIds)) expect(vault.app.secretStorage.getSecret(id)).toBe(`private-${name}`);
	});
});

test('no module takes the name of another one', () => {
	expect(shared(entries.map(({ id }) => [id]))).toEqual([]);
	expect(shared(entries.map(({ views }) => [...views]))).toEqual([]);
	expect(shared(entries.map(({ secretIds }) => Object.values(secretIds)))).toEqual([]);
	expect(shared(entries.map(({ defaults }) => Object.keys(defaults).filter(name => !PLUGIN_SETTINGS.includes(name))))).toEqual([]);
});
