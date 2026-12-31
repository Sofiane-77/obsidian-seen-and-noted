import { Component, Plugin, type App } from 'obsidian';
import type { SecretIds, SecretSettings } from './settings/secretKeys';
import type { SettingsStore } from './settings/settingsStore';

// Views, ribbon icons, commands, code blocks and links can only be added by a Plugin, which takes them away when it
// stops. Each module has an empty one for that: they leave with the module, not with the whole plugin.
// Only public methods are used. Obsidian shows them as the ones of the plugin, under the same ids.
class Registrar extends Plugin {}

type Registrations = Pick<Plugin, 'registerView' | 'addRibbonIcon' | 'addCommand' | 'removeCommand'
	| 'registerMarkdownCodeBlockProcessor' | 'registerBasesView' | 'registerObsidianProtocolHandler'>;

export interface ModuleContext {
	settings: SettingsStore;
	// The folder of the plugin, for its files
	folder: string;
}

export abstract class MediaModule extends Component {
	readonly app: App;
	protected obsidian!: Registrations;

	// host: the plugin that Obsidian knows
	constructor(readonly host: Plugin) {
		super();
		this.app = host.app;
	}

	get manifest() {
		return this.host.manifest;
	}

	onload(): void {
		this.obsidian = this.addChild(new Registrar(this.app, this.manifest));
		this.start();
	}

	// Not async: everything is registered before Obsidian brings the tabs back
	protected abstract start(): void;
	// The settings were read again from data.json, into the same object
	abstract onSettingsReplaced(): void;
	// Just turned on by the user, not at each start
	onUserEnable(): void {}
}

export interface ModuleEntry {
	// Written in data.json one day: never changed
	id: string;
	defaults: SecretSettings;
	// Added once, when the settings are made for the first time
	firstSettings: object;
	secretIds: SecretIds;
	create(host: Plugin, context: ModuleContext): MediaModule;
}
