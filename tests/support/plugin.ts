import { afterEach, vi } from 'vitest';
import type { PluginManifest } from 'obsidian';
import manifest from '../../manifest.json';
import { FakeElement } from './elements';
import { notices } from './obsidian';
import type { FakeVault } from './vault';

const body = { style: [], addClass: () => undefined, removeClass: () => undefined, hasClass: () => false, setCssProps: () => undefined };
const running = new Set<SeenAndNoted>();

vi.stubGlobal('window', globalThis);
vi.stubGlobal('document', { body, querySelector: () => null, addEventListener: () => undefined, removeEventListener: () => undefined });
vi.stubGlobal('activeDocument', document);
vi.stubGlobal('createFragment', (fill?: (fragment: FakeElement) => void) => {
	const fragment = new FakeElement();
	fill?.(fragment);
	return fragment;
});

export const { default: SeenAndNotedPlugin } = await import('../../src/modules/screen/module');
export type SeenAndNoted = InstanceType<typeof SeenAndNotedPlugin>;

export const FOLDER = `.obsidian/plugins/${manifest.id}`;
export const DATA = `${FOLDER}/data.json`;

afterEach(() => {
	for (const plugin of running) plugin.unload();
	running.clear();
	notices.length = 0;
});

// The real plugin on a vault in memory. Called again after unload(), it is Obsidian opened again on the same files.
export async function startPlugin(vault: FakeVault, settings?: object): Promise<SeenAndNoted> {
	if (settings) vault.setFile(DATA, JSON.stringify(settings));
	const plugin = new SeenAndNotedPlugin(vault.app, { ...manifest, dir: FOLDER } as PluginManifest);
	running.add(plugin);
	await plugin.load();
	vault.ready();
	return plugin;
}
