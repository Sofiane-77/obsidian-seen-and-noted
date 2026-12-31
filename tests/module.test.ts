import type { PluginManifest } from 'obsidian';
import { expect, test } from 'vitest';
import { MediaModule } from '../src/core/module';
import { Component, registered } from './support/obsidian';

class Fake extends MediaModule {
	ticks = 0;
	protected start(): void {
		this.obsidian.registerView('fake-view', () => null as never);
		this.obsidian.addCommand({ id: 'fake', name: 'Fake' });
		this.obsidian.addRibbonIcon('star', 'Fake', () => undefined);
		this.register(() => this.ticks++);
	}

	onSettingsReplaced(): void {}
	settingGroups() { return []; }
	isBusy() { return false; }
}
const host = { app: {}, manifest: { id: 'seen-and-noted' } as PluginManifest } as never;

test('what a module adds to Obsidian leaves with it and can be added again', () => {
	const parent = new Component();
	parent.load();
	const first = parent.addChild(new Fake(host) as never) as unknown as Fake;
	expect(registered).toMatchObject({ views: ['fake-view'], commands: ['fake'], ribbon: [{ title: 'Fake' }] });
	expect(first.manifest.id).toBe('seen-and-noted');

	parent.removeChild(first as never);
	expect(registered).toMatchObject({ views: [], commands: [], ribbon: [] });
	expect(first.ticks).toBe(1);

	// The same view type a second time would be refused if the first one had stayed
	const second = parent.addChild(new Fake(host) as never) as unknown as Fake;
	expect(registered.views).toEqual(['fake-view']);
	parent.unload();
	expect(registered.views).toEqual([]);
	expect(second.ticks).toBe(1);
});
