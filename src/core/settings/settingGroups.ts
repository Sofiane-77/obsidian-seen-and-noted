import type { Setting } from 'obsidian';

export interface SettingRow {
	name: string;
	desc?: string | DocumentFragment;
	// Other words that find it in the search of Obsidian
	aliases?: string[];
	visible?: () => boolean;
	// What it returns removes what was added outside the usual place of the controls
	render: (setting: Setting) => void | (() => void);
}

export interface SettingGroup {
	heading?: string;
	// What is in it, for the groups that have their own page: only what is changed often stays on the first one
	page?: string;
	items: SettingRow[];
	// The rows of the plugin itself go here, after that many rows of the module
	pluginRowsAt?: number;
}
