import { Notice, type Plugin } from 'obsidian';
import { attempt, messageOf } from './attempt';
import { hostText } from './i18n/hostTexts';
import { leaveWork, leftover } from './leftover';
import type { MediaModule, ModuleContext, ModuleEntry } from './module';
import type { PluginSettings } from './settings/pluginSettings';
import type { SettingsStore } from './settings/settingsStore';

interface Slot {
	entry: ModuleEntry;
	module: MediaModule | null;
	isFollowing: boolean;
	// Why it could not start. Tried again once it was turned off.
	problem: string | null;
	// It has waited too long for the old one
	isStuck: boolean;
}

// Longer than any request: past this, only a restart of Obsidian is likely to end it
const LONG_WAIT = 60_000;

// Starts and stops the modules, as the settings say
export class Modules {
	private readonly slots: Slot[];
	private isStopped = false;
	// The ones that run and the ones that are still finishing
	private readonly alive = new Set<MediaModule>();

	// changed: what runs or what is waited for is no longer the same
	constructor(private readonly host: Plugin, entries: readonly ModuleEntry[], private readonly store: SettingsStore<PluginSettings>, private readonly context: Omit<ModuleContext, 'settings'>, private readonly changed: () => void = () => {}) {
		this.slots = entries.map(entry => ({ entry, module: null, isFollowing: false, problem: null, isStuck: false }));
	}

	entries(): ModuleEntry[] {
		return this.slots.map(({ entry }) => entry);
	}

	get(id: string): MediaModule | null {
		return this.slots.find(({ entry }) => entry.id === id)?.module ?? null;
	}

	running(): MediaModule[] {
		return this.slots.flatMap(({ module }) => module ?? []);
	}

	// What the settings ask for. They can be edited by hand.
	isOn(id: string): boolean {
		const chosen: unknown = (this.store.current.modules as Record<string, unknown> | null)?.[id];
		return typeof chosen === 'boolean' ? chosen : this.slots.some(({ entry }) => entry.id === id && entry.isOnByDefault);
	}

	// What to say of a module that is wanted and does not run
	problemOf(id: string): string | null {
		const slot = this.slots.find(({ entry }) => entry.id === id);
		if (!slot || slot.module || !this.isOn(id)) return null;
		return slot.problem ?? (slot.isFollowing ? hostText(slot.isStuck ? 'moduleStuck' : 'moduleWaiting', { name: slot.entry.name() }) : null);
	}

	// Each module on its own: one that waits for its work does not hold the others
	apply(): Promise<void> {
		return Promise.all(this.slots.map(slot => this.follow(slot))).then(() => {});
	}

	// Chosen by the user. False: not now, something is being written.
	async set(id: string, isOn: boolean): Promise<boolean> {
		const slot = this.slots.find(({ entry }) => entry.id === id);
		if (!slot || this.isOn(id) === isOn) return true;
		if (!isOn && slot.module?.isBusy()) {
			new Notice(hostText('busy'));
			return false;
		}
		this.store.current.modules = { ...this.store.current.modules, [id]: isOn };
		// As Obsidian does for a plugin that the user turns off
		if (!isOn) slot.entry.views.forEach(type => attempt(() => this.host.app.workspace.detachLeavesOfType(type)));
		// It is waiting for the old one: nothing starts now
		if (slot.isFollowing) this.changed();
		const applied = this.apply();
		await this.store.write().catch((error: unknown) => new Notice(hostText('error.unknown', { message: messageOf(error) })));
		await applied;
		return true;
	}

	// The plugin stops: its children are unloaded by Obsidian. If it comes back, it waits for them.
	stop(): void {
		this.isStopped = true;
		leaveWork(Array.from(this.alive, module => module.whenIdle()));
	}

	// Brings what runs to what is wanted. Read again after each wait: quick switches end on the last one.
	private async follow(slot: Slot): Promise<void> {
		if (slot.isFollowing) return;
		slot.isFollowing = true;
		try {
			// Nothing is waited for when Obsidian starts: it can bring the tabs back
			const before = leftover();
			if (before) {
				await this.waitFor(slot, before);
				// It can have saved a new key of an account meanwhile
				await this.store.reload();
			}
			while (!this.isStopped && this.mustChange(slot)) {
				const old = slot.module ?? this.start(slot);
				if (old) await this.leave(slot, old);
				else this.changed();
			}
		} finally {
			slot.isFollowing = false;
		}
	}

	private mustChange(slot: Slot): boolean {
		if (!this.isOn(slot.entry.id)) {
			slot.problem = null;
			return slot.module !== null;
		}
		return slot.module === null && slot.problem === null;
	}

	// Returns what is left to clean when it could not start. The other modules and the settings are still there.
	private start(slot: Slot): MediaModule | null {
		const { entry } = slot;
		let module: MediaModule | null = null;
		try {
			module = entry.create(this.host, { ...this.context, settings: this.store });
			this.alive.add(module);
			this.host.addChild(module);
			slot.module = module;
			return null;
		} catch (error) {
			console.error('Seen & Noted:', error);
			slot.problem = hostText('moduleFailed', { name: entry.name(), message: messageOf(error) });
			new Notice(slot.problem, 15_000);
			return module;
		}
	}

	// Its screens go at once, only the next one waits
	private async leave(slot: Slot, old: MediaModule): Promise<void> {
		slot.module = null;
		attempt(() => this.host.removeChild(old));
		this.changed();
		await this.waitFor(slot, old.whenIdle());
		this.alive.delete(old);
	}

	// Never two at once: the old one could send a viewing twice or write over a newer file. A long wait is only said.
	private async waitFor(slot: Slot, work: Promise<void>): Promise<void> {
		const timer = window.setTimeout(() => {
			slot.isStuck = true;
			if (this.isStopped || !this.isOn(slot.entry.id)) return;
			new Notice(hostText('moduleStuck', { name: slot.entry.name() }), 15_000);
			this.changed();
		}, LONG_WAIT);
		await work;
		window.clearTimeout(timer);
		slot.isStuck = false;
	}
}
