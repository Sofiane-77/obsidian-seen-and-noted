import { Plugin } from 'obsidian';
import type { ModuleEntry } from './core/module';
import { SettingsStore } from './core/settings/settingsStore';
import { screen } from './modules/screen';
import type { ScreenModule } from './modules/screen/module';

// What the plugin can do: movies and TV shows. The settings of this module are those of the plugin.
const MODULES = [screen] as const satisfies readonly ModuleEntry[];

export default class SeenAndNotedPlugin extends Plugin {
	module: ScreenModule | null = null;
	private store!: SettingsStore<typeof screen.defaults>;

	async onload(): Promise<void> {
		const folder = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		const [{ defaults, firstSettings, secretIds, create }] = MODULES;
		this.store = new SettingsStore(this, { defaults, firstSettings, secretIds }, folder, () => this.module?.onSettingsReplaced());
		await this.store.load();
		this.register(() => this.store.stop());
		if (this.store.isDamaged) this.app.workspace.onLayoutReady(() => this.store.warnDamaged());
		this.module = this.addChild(create(this, { settings: this.store, folder }));
	}

	// Another device changed them, through a sync
	async onExternalSettingsChange(): Promise<void> {
		await this.store.reload();
	}

	onUserEnable(): void {
		this.module?.onUserEnable();
	}
}
