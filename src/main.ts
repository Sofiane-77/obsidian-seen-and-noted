import { Plugin } from 'obsidian';
import type { ModuleEntry } from './core/module';
import { Modules } from './core/moduleHost';
import { SettingsStore } from './core/settings/settingsStore';
import { SettingsTab } from './core/settings/settingsTab';
import { Themes } from './core/theme/themes';
import { screen } from './modules/screen';
import type { ScreenModule } from './modules/screen/module';

// What the plugin can do: movies and TV shows. The settings of this module are those of the plugin.
const MODULES = [screen] as const satisfies readonly ModuleEntry[];

export default class SeenAndNotedPlugin extends Plugin {
	private store!: SettingsStore<typeof screen.defaults>;
	private modules: Modules | null = null;
	private themes!: Themes;
	private tab: SettingsTab | null = null;

	// Null while it is turned off
	get module(): ScreenModule | null {
		return this.modules?.get(screen.id) as ScreenModule | null ?? null;
	}

	async onload(): Promise<void> {
		const folder = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		const [{ defaults, firstSettings, secretIds }] = MODULES;
		this.store = new SettingsStore(this, { defaults, firstSettings, secretIds }, folder, () => this.onSettingsReplaced());
		await this.store.load();
		this.register(() => this.store.stop());
		if (this.store.isDamaged) this.app.workspace.onLayoutReady(() => this.store.warnDamaged());
		this.themes = new Themes(this, () => this.store.current);
		this.themes.start();
		this.register(() => this.themes.stop());
		const modules = this.modules = new Modules(this, MODULES, this.store, { folder, themes: this.themes }, () => this.tab?.refresh());
		this.register(() => modules.stop());
		// Not awaited: it can be waiting for what the plugin was still writing before it was reloaded
		void modules.apply();
		this.tab = new SettingsTab(this, modules, this.themes, this.store);
		this.addSettingTab(this.tab);
	}

	// Another device changed them, through a sync
	async onExternalSettingsChange(): Promise<void> {
		await this.store.reload();
	}

	onUserEnable(): void {
		this.modules?.running().forEach(module => module.onUserEnable());
	}

	private onSettingsReplaced(): void {
		this.themes.apply();
		void this.modules?.apply();
		this.modules?.running().forEach(module => module.onSettingsReplaced());
		this.tab?.refresh();
	}
}
