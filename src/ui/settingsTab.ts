import { normalizePath, Notice, PluginSettingTab, requireApiVersion, Setting, type SettingDefinitionItem } from 'obsidian';
import { FEATURES } from '../domain/features';
import { RATINGS } from '../domain/rating';
import { defaultLanguage, formatNumber, t } from '../i18n';
import { NOTED_TAGS } from '../domain/noted';
import type SeenAndNotedPlugin from '../main';
import type { SeenAndNotedSettings } from '../settings';
import { ExportModal } from './exportModal';
import { countrySelect } from './components';
import { currentGoal, setGoal } from './goal';
import { FeaturesModal } from './featuresModal';
import { ImportModal } from './importModal';
import { JellyfinModal } from './jellyfinLogin';
import { PlayerModal, type Player } from './codeLogin';
import { SERVICES } from '../autoSync';
import { OPENED_MINUTES } from '../domain/player';
import { StatusModal } from './statusModal';
import { TemplateModal } from './templateModal';
import { ThemeModal } from './themeModal';

interface Row {
	name: string;
	desc?: string;
	// Other words that find it in the search of Obsidian
	aliases?: string[];
	visible?: () => boolean;
	// What it returns removes what was added outside the usual place of the controls
	render: (setting: Setting) => void | (() => void);
}
interface Group { heading?: string; items: Row[] }

type KeysOf<T> = { [K in keyof SeenAndNotedSettings]: [T] extends [SeenAndNotedSettings[K]] ? [SeenAndNotedSettings[K]] extends [T] ? K : never : never }[keyof SeenAndNotedSettings];

export class SeenAndNotedSettingTab extends PluginSettingTab {
	// The settings of TV Tracker, when it is in this vault
	private tracker: Partial<SeenAndNotedSettings> | null = null;

	constructor(private readonly plugin: SeenAndNotedPlugin) {
		super(plugin.app, plugin);
		void plugin.readTrackerSettings().then(tracker => {
			this.tracker = tracker;
			if (tracker && (this.containerEl.isShown() || requireApiVersion('1.13.0'))) this.refresh();
		});
	}

	// Since Obsidian 1.13: these can be found from the search of the settings
	getSettingDefinitions(): SettingDefinitionItem[] {
		// A group with nothing to show would leave a hole
		return this.groups().filter(({ items }) => items.some(({ visible }) => visible?.() !== false)).map(group => ({ type: 'group', ...group }));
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

	// Some settings come and go with another one
	private refresh(): void {
		const { scrollTop } = this.containerEl;
		if (requireApiVersion('1.13.0')) this.update();
		else this.display();
		this.containerEl.scrollTop = scrollTop;
	}

	private groups(): Group[] {
		const { plugin } = this;
		const { settings } = plugin;
		const save = () => void plugin.saveSettings();
		const text = (key: KeysOf<string>, placeholder: string, clean = (value: string) => value) => (setting: Setting) => {
			setting.addText(input => input.setValue(settings[key]).setPlaceholder(placeholder).onChange(value => { settings[key] = clean(value.trim()); save(); }));
		};
		const path = (value: string) => value ? normalizePath(value) : '';
		const toggle = (key: KeysOf<boolean>, onChange?: () => void) => (setting: Setting) => {
			setting.addToggle(input => input.setValue(settings[key]).onChange(value => { settings[key] = value; save(); onChange?.(); }));
		};
		const button = (label: string, onClick: () => void) => (setting: Setting) => { setting.addButton(input => input.setButtonText(label).onClick(onClick)); };
		const key = (name: 'apiKey' | 'omdbKey', check: () => Promise<void>) => (setting: Setting) => {
			setting.addText(input => {
				input.inputEl.type = 'password';
				input.setValue(settings[name]).onChange(value => { settings[name] = value.trim(); save(); });
			}).addButton(input => input.setButtonText(t('checkKey')).onClick(() => void plugin.run(async () => {
				await check();
				new Notice(t('keyWorks'));
			})));
		};
		const isDaily = () => settings.dailyNote;
		const { jellyfin } = settings;
		const connected = plugin.connected();
		const player = (name: Player) => {
			const isConnected = plugin[name].isConnected();
			return {
				name: SERVICES[name], desc: isConnected ? t('playerConnected', { name: SERVICES[name] }) : t(`${name}Description`), visible: () => plugin.shows(name),
				render: isConnected ? button(t('jellyfinDisconnect'), () => void plugin.run(() => plugin.disconnect(name)).then(() => this.refresh())) : button(t('jellyfinConnect'), () => new PlayerModal(plugin, name, () => this.refresh()).open()),
			};
		};
		const isConnected = plugin.jellyfin.isConnected();

		return [
			{ items: [{
				name: t('importSettings'), desc: t('importSettingsDescription'), visible: () => this.tracker !== null && !settings.apiKey,
				render: setting => {
					setting.addButton(input => input.setButtonText(t('import')).setCta().onClick(async () => {
						Object.assign(settings, this.tracker);
						await plugin.saveSettings();
						new Notice(t('imported'));
						this.refresh();
					}));
				},
			}] },
			{ heading: t('settings.titles'), items: [
				{ name: t('apiKey'), desc: `${t('apiKeyDescription')} ${t(settings.secretKeys ? 'keyInDevice' : 'keyInVault')}`, aliases: ['TMDB'], render: key('apiKey', () => plugin.tmdb.checkKey()) },
				{ name: t('language'), desc: t('languageDescription', { language: defaultLanguage() }), render: text('language', defaultLanguage()) },
				{ name: t('country'), desc: t('countryDescription'), render: setting => { countrySelect(setting.controlEl, plugin); } },
			] },
			{ heading: t('settings.display'), items: [
				// Each feature leads to the window where it is turned on and off
				{ name: t('features'), desc: t('featuresSetting'), aliases: FEATURES.map(feature => t(`feature.${feature}`)), render: button(t('customize'), () => new FeaturesModal(plugin, () => this.refresh()).open()) },
				{ name: t('colors'), desc: t('colorsSetting'), render: button(t('customize'), () => new ThemeModal(plugin).open()) },
				{ name: t('statuses'), desc: t('statusesSetting'), render: button(t('customize'), () => new StatusModal(plugin).open()) },
				{ name: t('posterWidth'), render: setting => { setting.addSlider(slider => slider.setLimits(100, 260, 10).setValue(settings.posterWidth).onChange(value => { settings.posterWidth = value; save(); })); } },
				{
					name: t('goal'), desc: t('goalDescription'), visible: () => plugin.shows('goal'),
					render: setting => {
						setting.addText(input => {
							input.inputEl.type = 'number';
							input.inputEl.min = '0';
							const target = currentGoal(plugin);
							input.setValue(target > 0 ? String(target) : '').onChange(value => { setGoal(plugin, new Date().getFullYear(), Math.max(0, Math.floor(Number(value) || 0))); save(); });
						});
					},
				},
				{ name: t('meanings'), desc: t('meaningsDescription'), visible: () => plugin.shows('meanings'), render: setting => this.renderMeanings(setting) },
			] },
			{ heading: t('settings.notes'), items: [
				{ name: t('folder'), render: text('folder', '/', path) },
				{ name: t('template'), desc: t('templateSetting'), render: button(t('customize'), () => new TemplateModal(plugin).open()) },
				{ name: t('useCreationDate'), desc: t('useCreationDateDescription'), render: toggle('useCreationDate') },
				{
					name: t('notedTag'), desc: t('notedTagHelp'), visible: () => plugin.shows('noted'),
					render: setting => {
						text('notedTag', NOTED_TAGS.map(tag => `#${tag}`).join(', '))(setting);
						const count = plugin.noted.ignored();
						if (count > 0) setting.addExtraButton(input => input.setIcon('rotate-ccw').setTooltip(t('notedTakeBack', { count })).onClick(() => void plugin.noted.takeBack().then(() => this.refresh())));
					},
				},
				{ name: t('posterFolder'), desc: t('posterFolderDescription'), render: text('posterFolder', plugin.posters.folder(), path) },
				{ name: t('offlinePosters'), desc: t('offlinePostersDescription'), render: toggle('offlinePosters') },
			] },
			{ heading: t('settings.daily'), items: [
				{ name: t('dailyNote'), desc: t('dailyNoteDescription'), render: toggle('dailyNote', () => this.refresh()) },
				{ name: t('dailyLine'), desc: t('dailyLineDescription'), visible: isDaily, render: text('dailyLine', t('dailyLineDefault')) },
				{ name: t('dailyHeading'), desc: t('dailyHeadingDescription'), visible: isDaily, render: text('dailyHeading', t('dailyHeadingExample')) },
			] },
			{ heading: t('settings.alerts'), items: [{
				name: t('platformAlerts'),
				desc: `${t('platformAlertsDescription')} ${settings.platforms.length > 0 ? t('chosenPlatforms', { names: plugin.myPlatforms().join(', ') }) : t('noPlatforms')}`,
				render: toggle('platformAlerts'),
			}] },
			{ heading: t('settings.transfer'), items: [
				{ name: t('importLibrary'), desc: t('importLibraryDescription'), render: button(t('chooseFiles'), () => new ImportModal(plugin).open()) },
				{ name: t('export'), render: button(t('chooseExport'), () => new ExportModal(plugin).open()) },
				player('stremio'),
				player('nuvio'),
				{
					name: 'Jellyfin', desc: jellyfin && isConnected ? t('jellyfinConnected', { server: jellyfin.serverName, name: jellyfin.userName }) : t('jellyfinDescription'),
					visible: () => plugin.shows('jellyfin'),
					render: isConnected ? button(t('jellyfinDisconnect'), () => void plugin.run(() => plugin.disconnectJellyfin()).then(() => this.refresh())) : button(t('jellyfinConnect'), () => new JellyfinModal(plugin, () => this.refresh()).open()),
				},
				{
					name: t('autoSync'), desc: `${t('autoSyncDescription')} ${connected.length > 0 ? t('autoSyncOn', { names: connected.map(name => SERVICES[name]).join(', ') }) : t('autoSyncNone')}`,
					visible: () => plugin.shows('stremio') || plugin.shows('nuvio') || plugin.shows('jellyfin'),
					render: setting => {
						setting.addToggle(input => input.setValue(settings.autoSync).onChange(value => { settings.autoSync = value; void plugin.keepSettings(); }));
						if (connected.length > 0) setting.addExtraButton(input => input.setIcon('refresh-cw').setTooltip(t('checkServices')).onClick(() => void plugin.checkServices(true)));
					},
				},
				{
					name: t('openedMinutes'), desc: t('openedMinutesDescription'), visible: () => plugin.uses('stremio') || plugin.uses('nuvio'),
					render: setting => {
						setting.addDropdown(dropdown => {
							OPENED_MINUTES.forEach(value => { dropdown.addOption(String(value), value === 0 ? t('openedNone') : t('openedOption', { minutes: value })); });
							dropdown.setValue(String(settings.openedMinutes)).onChange(value => { settings.openedMinutes = Number(value); void plugin.keepSettings(); });
						});
					},
				},
			] },
			{ heading: t('settings.advanced'), items: [
				{ name: t('omdbKey'), desc: t('omdbKeyDescription'), aliases: ['OMDb'], visible: () => plugin.shows('otherRatings'), render: key('omdbKey', () => plugin.omdb.checkKey()) },
				{
					name: t('secretKeys'), desc: t('secretKeysDescription'), visible: () => plugin.secrets() !== null,
					render: setting => {
						setting.addToggle(input => input.setValue(settings.secretKeys).onChange(value => void plugin.run(() => plugin.moveKeys(value)).then(() => this.refresh())));
					},
				},
			] },
		];
	}

	private renderMeanings(setting: Setting): () => void {
		const { plugin } = this;
		const { settings } = plugin;
		setting.settingEl.addClass('seen-and-noted-meanings-row');
		const meanings = setting.settingEl.createDiv({ cls: 'seen-and-noted-meanings' });
		for (const rating of RATINGS) {
			const label = meanings.createEl('label');
			label.createSpan({ text: `${formatNumber(rating)} / 5` });
			const input = label.createEl('input', { type: 'text', value: settings.ratingMeanings[rating] ?? '', placeholder: t(`meaning.${rating}`) });
			input.addEventListener('input', () => {
				const { [rating]: _, ...others } = settings.ratingMeanings;
				settings.ratingMeanings = input.value.trim() ? { ...others, [rating]: input.value.trim() } : others;
				void plugin.saveSettings();
			});
		}
		// Obsidian keeps the line and draws it again
		return () => {
			meanings.remove();
			setting.settingEl.removeClass('seen-and-noted-meanings-row');
		};
	}
}
