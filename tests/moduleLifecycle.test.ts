import type { Plugin as ObsidianPlugin } from 'obsidian';
import { beforeEach, expect, test, vi } from 'vitest';
import { MediaModule, type ModuleEntry } from '../src/core/module';
import { Modules } from '../src/core/moduleHost';
import type { PluginSettings } from '../src/core/settings/pluginSettings';
import { SettingsStore } from '../src/core/settings/settingsStore';
import { Events, network, notices, Plugin, registered } from './support/obsidian';
import { FakeVault } from './support/vault';

const source = new Events();

// A module that adds one of each thing that must leave with it
class Fake extends MediaModule {
	static made: Fake[] = [];
	isWorking = false;
	heard = 0;
	ticks = 0;
	ready = 0;

	constructor(host: ObsidianPlugin, readonly id: string) {
		super(host);
		Fake.made.push(this);
	}

	protected start(): void {
		this.obsidian.registerView(`${this.id}-view`, () => null as never);
		this.obsidian.addCommand({ id: this.id, name: this.id });
		this.registerEvent(source.on('news', () => this.heard++) as never);
		this.registerInterval(window.setInterval(() => this.ticks++, 1000));
		this.app.workspace.onLayoutReady(() => {
			if (this.stopped.aborted) return;
			this.ready++;
			this.registerEvent(source.on('late', () => undefined) as never);
		});
	}

	settingGroups() { return []; }
	onSettingsReplaced(): void {}
	isBusy() { return this.isWorking; }
}

const entry = (id: string, isOnByDefault = true): ModuleEntry => ({
	id, isOnByDefault, name: () => id, description: () => id, views: [`${id}-view`], defaults: { secretKeys: false }, firstSettings: {}, secretIds: {},
	create: host => new Fake(host, id),
});

let vault: FakeVault;
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('window', globalThis);
	vault = new FakeVault();
	Fake.made = [];
	notices.length = 0;
	network.asked.length = 0;
	return () => {
		hosts.splice(0).forEach(host => host.unload());
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	};
});
const hosts: Plugin[] = [];

async function start(saved: object = {}, entries = [entry('one'), entry('two')]) {
	const host = new Plugin(vault.app as never, { id: 'seen-and-noted', dir: 'plugin' }) as never as ObsidianPlugin & Plugin;
	hosts.push(host);
	host.load();
	vault.setFile('plugin/data.json', JSON.stringify(saved));
	const store = new SettingsStore<PluginSettings>(host, { defaults: { secretKeys: false, modules: {}, theme: 'obsidian', customTheme: null }, firstSettings: {}, secretIds: {} }, 'plugin', () => undefined);
	await store.load();
	const changed = vi.fn();
	const modules = new Modules(host, entries, store, { folder: 'plugin', themes: null as never }, changed);
	void modules.apply();
	return { host, modules, store, changed };
}
const running = () => Fake.made.filter(module => !module.stopped.aborted);

test('after a stop nothing of it is left and the other one has lost nothing', async () => {
	const { modules } = await start();
	vault.ready();
	const [one, two] = Fake.made as [Fake, Fake];
	await modules.set('one', false);
	source.trigger('news');
	await vi.advanceTimersByTimeAsync(1000);
	expect([one.heard, one.ticks]).toEqual([0, 0]);
	expect([two.heard, two.ticks]).toEqual([1, 1]);
	expect(registered).toMatchObject({ commands: ['two'], views: ['two-view'] });
});

test('ten quick switches end on the last one, with one instance', async () => {
	const { modules, host } = await start();
	for (let i = 0; i < 10; i++) void modules.set('one', i % 2 === 1);
	await vi.advanceTimersByTimeAsync(0);
	expect(modules.get('one')).not.toBeNull();
	expect(running().filter(({ id }) => id === 'one')).toHaveLength(1);
	expect(registered.commands.filter(id => id === 'one')).toHaveLength(1);
	for (let i = 0; i < 11; i++) void modules.set('one', i % 2 === 1);
	await vi.advanceTimersByTimeAsync(0);
	expect(modules.get('one')).toBeNull();
	expect(running().map(({ id }) => id)).toEqual(['two']);
	host.unload();
	expect(registered).toMatchObject({ commands: [], views: [] });
	expect(source.listeners).toBe(0);
});

test('the next one waits for what the old one is still writing', async () => {
	const { modules } = await start();
	const old = modules.get('one') as Fake;
	let written = () => {};
	void old.track(new Promise<void>(resolve => { written = resolve; }));
	void modules.set('one', false);
	void modules.set('one', true);
	await vi.advanceTimersByTimeAsync(0);
	expect(old.stopped.aborted).toBe(true);
	expect(modules.get('one')).toBeNull();
	// The other one is not held back
	await modules.set('two', false);
	expect(modules.get('two')).toBeNull();
	written();
	await vi.advanceTimersByTimeAsync(0);
	expect(modules.get('one')).not.toBeNull();
});

test('off at the start, nothing is made and nothing is asked', async () => {
	await start({ modules: { one: false } }, [entry('one'), entry('later', false)]);
	vault.ready();
	expect(Fake.made).toEqual([]);
	expect(registered.commands).toEqual([]);
	expect(network.asked).toEqual([]);
});

test('stopped before Obsidian is ready, nothing comes back', async () => {
	const { modules } = await start();
	const one = modules.get('one') as Fake;
	await modules.set('one', false);
	vault.ready();
	expect(one.ready).toBe(0);
	expect(source.listeners).toBe(2);
});

test('a module that is writing stays on, and it is said', async () => {
	const { modules, store } = await start();
	(modules.get('one') as Fake).isWorking = true;
	expect(await modules.set('one', false)).toBe(false);
	expect(modules.get('one')).not.toBeNull();
	expect(store.current.modules).toEqual({});
	expect(notices[0]?.messageEl.textContent).toContain('already running');
});

test('a choice edited by hand into something else is ignored', async () => {
	const { modules } = await start({ modules: { one: 'no' } }, [entry('one')]);
	expect(modules.get('one')).not.toBeNull();
});

// What breaks in one module stays in it
class Broken extends Fake {
	static fails = true;
	protected start(): void {
		super.start();
		if (Broken.fails) throw new Error('No start');
	}
}
const broken = (): ModuleEntry => ({ ...entry('one'), create: host => new Broken(host, 'one') });

test('one that cannot start leaves nothing behind, says why and lets the other one start', async () => {
	Broken.fails = true;
	const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const { modules, store, changed } = await start({}, [broken(), entry('two')]);
	await vi.advanceTimersByTimeAsync(0);
	expect(modules.get('one')).toBeNull();
	expect(modules.get('two')).not.toBeNull();
	expect(registered).toMatchObject({ commands: ['two'], views: ['two-view'] });
	expect(notices.map(({ messageEl }) => messageEl.textContent)).toEqual([expect.stringContaining('No start')]);
	expect(modules.problemOf('one')).toContain('No start');
	expect(logged).toHaveBeenCalled();
	// Not tried again by a sync. The choice of the user is still written
	await modules.apply();
	expect(Fake.made).toHaveLength(2);
	expect(store.current.modules).toEqual({});

	Broken.fails = false;
	changed.mockClear();
	await modules.set('one', false);
	expect(modules.problemOf('one')).toBeNull();
	await modules.set('one', true);
	expect(modules.get('one')).not.toBeNull();
	expect(registered.commands).toEqual(['two', 'one']);
	expect(changed).toHaveBeenCalled();
});

test('one that cannot even be made is told the same way', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const { modules } = await start({}, [{ ...entry('one'), create: () => { throw new Error('Not made'); } }, entry('two')]);
	expect(modules.problemOf('one')).toContain('Not made');
	expect(modules.get('two')).not.toBeNull();
});

test('a stop goes to its end whatever fails in it', async () => {
	const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const { modules } = await start();
	const one = modules.get('one') as Fake;
	const closed: string[] = [];
	one.register(() => { throw new Error('Cleaning'); });
	one.onunload = () => { throw new Error('End'); };
	one.opened({ close: () => { throw new Error('Window'); } });
	one.opened({ close: () => { closed.push('second window'); } });
	one.keep({ hide: () => { throw new Error('Message'); } } as never);
	one.keep({ hide: () => { closed.push('second message'); } } as never);
	expect(await modules.set('one', false)).toBe(true);
	expect(closed).toEqual(['second window', 'second message']);
	expect(registered).toMatchObject({ commands: ['two'], views: ['two-view'] });
	expect(logged).toHaveBeenCalledTimes(4);
	await modules.set('one', true);
	expect(registered.commands).toEqual(['two', 'one']);
});

test('the settings follow what runs, not the end of the wait', async () => {
	const { modules, changed } = await start();
	let written = () => {};
	void modules.get('one')?.track(new Promise<void>(resolve => { written = resolve; }));
	const seen: unknown[] = [];
	changed.mockImplementation(() => seen.push([modules.running().length, modules.problemOf('one')]));
	void modules.set('one', false);
	await vi.advanceTimersByTimeAsync(0);
	expect(seen).toEqual([[1, null]]);
	await modules.set('one', true);
	expect(modules.problemOf('one')).toContain('Still finishing');
	written();
	await vi.advanceTimersByTimeAsync(0);
	expect(seen).toEqual([[1, null], [1, expect.stringContaining('Still finishing')], [2, null]]);
});

test('after an update of the plugin, it waits for the old one and reads what it saved last', async () => {
	let written = () => {};
	const first = await start();
	void first.modules.get('one')?.track(new Promise<void>(resolve => { written = resolve; }));
	first.host.register(() => first.modules.stop());
	first.host.unload();
	const { host, modules, store } = await start();
	await vi.advanceTimersByTimeAsync(1000);
	expect(modules.running()).toEqual([]);
	expect(modules.problemOf('one')).toContain('Still finishing');
	vault.setFile('plugin/data.json', JSON.stringify({ theme: 'nord' }));
	written();
	await vi.advanceTimersByTimeAsync(0);
	expect(modules.running()).toHaveLength(2);
	expect(store.current.theme).toBe('nord');
	// Nothing is left to wait for
	host.unload();
	expect((await start()).modules.running()).toHaveLength(2);
});

test('however long the old one takes, the next one does not start and it is said', async () => {
	const { modules } = await start();
	let written = () => {};
	void modules.get('one')?.track(new Promise<void>(resolve => { written = resolve; }));
	void modules.set('one', false);
	void modules.set('one', true);
	await vi.advanceTimersByTimeAsync(59_000);
	expect(notices).toHaveLength(0);
	await vi.advanceTimersByTimeAsync(600_000);
	expect(modules.get('one')).toBeNull();
	expect(notices.map(({ messageEl }) => messageEl.textContent)).toEqual([expect.stringContaining('Restart Obsidian')]);
	expect(modules.problemOf('one')).toContain('Restart Obsidian');
	written();
	await vi.advanceTimersByTimeAsync(0);
	expect(modules.get('one')).not.toBeNull();
	expect(modules.problemOf('one')).toBeNull();
});

test('nothing is said of a long end when the module is not wanted back', async () => {
	const { modules } = await start();
	void modules.get('one')?.track(new Promise(() => undefined));
	void modules.set('one', false);
	await vi.advanceTimersByTimeAsync(120_000);
	expect(notices).toHaveLength(0);
});

test('a choice that cannot be saved is said and still followed', async () => {
	const { modules } = await start();
	vi.spyOn(vault.app.vault.adapter, 'write').mockRejectedValue(new Error('Disk full'));
	expect(await modules.set('one', false)).toBe(true);
	expect(modules.get('one')).toBeNull();
	expect(notices[0]?.messageEl.textContent).toContain('Disk full');
});
