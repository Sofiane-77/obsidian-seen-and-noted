import { Component, Plugin, type App, type Notice } from 'obsidian';
import { attempt } from './attempt';
import type { SettingGroup } from './settings/settingGroups';
import type { SecretIds, SecretSettings } from './settings/secretKeys';
import type { SettingsStore } from './settings/settingsStore';
import type { Themes } from './theme/themes';

// Views, ribbon icons, commands, code blocks and links can only be added by a Plugin, which takes them away when it
// stops. Each module has an empty one for that: they leave with the module, not with the whole plugin.
// Only public methods are used. Obsidian shows them as the ones of the plugin, under the same ids.
class Registrar extends Plugin {
	register(clean: () => unknown): void {
		super.register(() => attempt(clean));
	}
}

export type Registrations = Pick<Plugin, 'registerView' | 'addRibbonIcon' | 'addCommand' | 'removeCommand'
	| 'registerMarkdownCodeBlockProcessor' | 'registerBasesView' | 'registerObsidianProtocolHandler'>;

export interface ModuleContext {
	settings: SettingsStore;
	// The folder of the plugin, for its files
	folder: string;
	themes: Themes;
}

export abstract class MediaModule extends Component {
	readonly app: App;
	protected obsidian!: Registrations;
	private readonly stopping = new AbortController();
	private readonly work = new Set<Promise<unknown>>();
	private readonly windows = new Set<{ close(): void }>();
	private readonly messages = new Set<Notice>();

	// host: the plugin that Obsidian knows
	constructor(readonly host: Plugin) {
		super();
		this.app = host.app;
	}

	get manifest() {
		return this.host.manifest;
	}

	// Says when the module is turned off. A module is never started again: a new one takes its place.
	get stopped(): AbortSignal {
		return this.stopping.signal;
	}

	onload(): void {
		this.obsidian = this.addChild(new Registrar(this.app, this.manifest));
		this.start();
	}

	unload(): void {
		if (!this.stopped.aborted) {
			this.stopping.abort();
			Array.from(this.windows).forEach(window => attempt(() => window.close()));
			this.messages.forEach(message => attempt(() => message.hide()));
			this.messages.clear();
		}
		attempt(() => super.unload());
	}

	register(clean: () => unknown): void {
		super.register(() => attempt(clean));
	}

	// For what can still write after a stop: the next module waits for it
	track<T>(work: Promise<T>): Promise<T> {
		this.work.add(work);
		const done = () => { this.work.delete(work); };
		void work.then(done, done);
		return work;
	}

	async whenIdle(): Promise<void> {
		while (this.work.size > 0) await Promise.allSettled(Array.from(this.work));
	}

	opened(window: { close(): void }): void {
		this.windows.add(window);
	}

	closed(window: { close(): void }): void {
		this.windows.delete(window);
	}

	// A message that can stay on screen: it leaves with the module
	keep(message: Notice): Notice {
		if (this.stopped.aborted) message.hide();
		else this.messages.add(message);
		return message;
	}

	// Not async: everything is registered before Obsidian brings the tabs back.
	// If it fails, the module is unloaded: onunload() can meet things that were never made.
	protected abstract start(): void;
	// Its rows in the settings. refresh: draw them again.
	abstract settingGroups(refresh: () => void): SettingGroup[];
	// The settings tab was left
	onSettingsHidden(): void {}
	// The settings were read again from data.json, into the same object
	abstract onSettingsReplaced(): void;
	// A bulk change is running: the user cannot turn it off now
	abstract isBusy(): boolean;
	// Just turned on by the user, not at each start
	onUserEnable(): void {}
}

export interface ModuleEntry {
	// Written in data.json: never changed
	id: string;
	name: () => string;
	description: () => string;
	// What a person who never chose gets
	isOnByDefault: boolean;
	// Its tabs, closed when the user turns it off
	views: readonly string[];
	defaults: SecretSettings;
	// Added once, when the settings are made for the first time
	firstSettings: object;
	secretIds: SecretIds;
	create(host: Plugin, context: ModuleContext): MediaModule;
}
