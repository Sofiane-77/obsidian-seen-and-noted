import { PluginSettingTab, requireApiVersion, Setting, type Plugin, type SettingDefinitionItem } from 'obsidian';
import { hostText } from '../i18n/hostTexts';
import type { Modules } from '../moduleHost';
import { ThemeModal } from '../theme/themeModal';
import type { Themes } from '../theme/themes';
import type { PluginSettings } from './pluginSettings';
import type { SettingGroup, SettingRow } from './settingGroups';
import type { SettingsStore } from './settingsStore';

// The modules first, then what each running one brings
export class SettingsTab extends PluginSettingTab {
	// Added by the plugin itself: Obsidian refreshes its tab after a sync
	constructor(host: Plugin, private readonly modules: Modules, private readonly themes: Themes, private readonly store: SettingsStore<PluginSettings>) {
		super(host.app, host);
	}

	// Since Obsidian 1.13: these can be found from the search of the settings
	getSettingDefinitions(): SettingDefinitionItem[] {
		// A group with nothing to show would leave a hole
		const groups = this.groups().filter(({ items }) => items.some(({ visible }) => visible?.() !== false));
		const pages = groups.flatMap(({ heading, page, items }) => heading && page ? [{ type: 'page' as const, name: heading, desc: page, items }] : []);
		return [
			...groups.filter(({ page }) => !page).map(({ heading, items }) => ({ type: 'group' as const, heading, items })),
			...(pages.length > 0 ? [{ type: 'group' as const, heading: hostText('more'), items: pages }] : []),
		];
	}

	// Before Obsidian 1.13
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		for (const { heading, items } of this.groups()) {
			if (heading) new Setting(containerEl).setName(heading).setHeading();
			for (const { name, desc, visible, render } of items) {
				if (visible?.() === false) continue;
				const setting = new Setting(containerEl).setName(name);
				if (desc) setting.setDesc(desc);
				render(setting);
			}
		}
	}

	hide(): void {
		super.hide();
		this.modules.running().forEach(module => module.onSettingsHidden());
	}

	// Some settings come and go with another one
	refresh(): void {
		const { scrollTop } = this.containerEl;
		if (requireApiVersion('1.13.0')) this.update();
		else if (this.containerEl.isShown()) this.display();
		this.containerEl.scrollTop = scrollTop;
	}

	private groups(): SettingGroup[] {
		const own = this.modules.running().flatMap(module => module.settingGroups(() => this.refresh()));
		const colors: SettingRow = {
			name: hostText('colors'), desc: hostText('colorsSetting'),
			render: setting => { setting.addButton(button => button.setButtonText(hostText('customize')).onClick(() => new ThemeModal(this.app, this.themes, this.store).open())); },
		};
		const place = own.find(({ pluginRowsAt }) => pluginRowsAt !== undefined);
		if (place) place.items.splice(place.pluginRowsAt ?? 0, 0, colors);
		return [
			{ heading: hostText('modules'), items: this.modules.entries().map(entry => this.moduleRow(entry.id, entry.name(), entry.description())) },
			...own,
			// With every module off, the colors are still there
			...(place ? [] : [{ heading: hostText('settings.display'), items: [colors] }]),
		];
	}

	private moduleRow(id: string, name: string, description: string): SettingRow {
		return {
			name, desc: this.modules.problemOf(id) ?? `${description} ${hostText('moduleKept')}`,
			render: setting => {
				setting.addToggle(toggle => toggle.setValue(this.modules.isOn(id)).onChange(value => void this.modules.set(id, value).then(isDone => {
					// Refused: the switch goes back
					if (!isDone) toggle.setValue(this.modules.isOn(id));
				})));
			},
		};
	}
}
