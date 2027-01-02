import { afterEach, vi } from 'vitest';
import type { PluginManifest } from 'obsidian';
import manifest from '../../manifest.json';
import { FakeElement } from './elements';
import { notices } from './obsidian';
import type { FakeVault } from './vault';

const body = { style: [], addClass: () => undefined, removeClass: () => undefined, hasClass: () => false, setCssProps: () => undefined };
const running = new Set<Host>();

vi.stubGlobal('window', globalThis);
vi.stubGlobal('document', { body, querySelector: () => null, addEventListener: () => undefined, removeEventListener: () => undefined });
vi.stubGlobal('activeDocument', document);
vi.stubGlobal('createSpan', () => new FakeElement().createEl('span'));
vi.stubGlobal('createDiv', () => new FakeElement());
vi.stubGlobal('createEl', (tag: string, options?: object) => new FakeElement().createEl(tag, options));
vi.stubGlobal('createFragment', (fill?: (fragment: FakeElement) => void) => {
	const fragment = new FakeElement();
	fill?.(fragment);
	return fragment;
});

const { default: SeenAndNotedPlugin } = await import('../../src/main');
type Host = InstanceType<typeof SeenAndNotedPlugin>;
export type SeenAndNoted = NonNullable<Host['module']>;

export const FOLDER = `.obsidian/plugins/${manifest.id}`;
export const DATA = `${FOLDER}/data.json`;

afterEach(() => {
	for (const host of running) host.unload();
	running.clear();
	// The next test does not wait for what this one left
	delete (window as unknown as { seenAndNotedLeftover?: unknown }).seenAndNotedLeftover;
	notices.length = 0;
});

// The plugin that Obsidian knows, for what only it receives
export const hostOf = (plugin: SeenAndNoted) => plugin.host as Host;
export const stopPlugin = (plugin: SeenAndNoted) => plugin.host.unload();

// The real plugin on a vault in memory, seen through its module. Called again after stopPlugin(), it is Obsidian
// opened again on the same files.
export async function startPlugin(vault: FakeVault, settings?: object): Promise<SeenAndNoted> {
	const host = await startHost(vault, settings);
	// Just stopped, it can still be writing: the new one waits for that
	for (let i = 0; i < 100 && !host.module; i++) await Promise.resolve();
	if (!host.module) throw new Error('No module');
	return host.module;
}

// The plugin alone: its module can be turned off
export async function startHost(vault: FakeVault, settings?: object): Promise<Host> {
	if (settings) vault.setFile(DATA, JSON.stringify(settings));
	const host = new SeenAndNotedPlugin(vault.app, { ...manifest, dir: FOLDER } as PluginManifest);
	running.add(host);
	await host.load();
	vault.ready();
	return host;
}
