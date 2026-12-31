import type { Theme } from '../theme/theme';
import type { SecretSettings } from './secretKeys';

// What belongs to the plugin, whatever the modules are
export interface PluginSettings extends SecretSettings {
	// Turned on or off by the user. A module that is not listed has its own default.
	modules: Record<string, boolean>;
	// "obsidian", the name of a file of themes/, or "custom"
	theme: string;
	customTheme: Theme | null;
}
