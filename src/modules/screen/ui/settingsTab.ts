import { normalizePath, Notice, PluginSettingTab, requireApiVersion, Setting, type SettingDefinitionItem, type TextComponent } from 'obsidian';
import { FEATURE_GROUPS } from '../domain/features';
import { STATS_BLOCKS } from '../domain/order';
import { statsBlockName } from './statsNames';
import { outOf, RATING_SCALES, RATINGS } from '../domain/rating';
import { ratingNumber, t } from '../i18n';
import { NOTED_TAGS } from '../domain/noted';
import type { ScreenModule } from '../module';
import { CARD_INFO, RESUME_PARTS, type SeenAndNotedSettings } from '../settings';
import { CardModal } from './cardModal';
import { CriteriaModal } from './criteriaModal';
import { FieldsModal } from './fieldsModal';
import { MoodsModal } from './moodModals';
import { ResumeModal } from './resumeModal';
import { renderOtherCredits, renderTmdbCredit, TMDB_NOTICE } from './credits';
import { ExportModal } from './exportModal';
import { countrySelect, languageSelect } from './components';
import { currentGoal, setGoal } from './goal';
import { FeaturesModal } from './featuresModal';
import { ImportModal } from './importModal';
import { JellyfinModal } from './jellyfinLogin';
import { PlayerModal, type Player } from './codeLogin';
import { isAccount, SERVICE_NAMES, SERVICES } from '../services/autoSync';
import { daysDropdown } from './dailyReadModal';
import { SendModal } from './sendModal';
import { OPENED_MINUTES } from '../domain/player';
import { MovePicturesModal, pictureFoldersOf, pictureMoves, type PictureFolders } from './movePicturesModal';
import { HelpModal } from './helpModal';
import { KEY_PAGE } from './welcome';
import { StatusModal } from './statusModal';
import { WarningSettingsModal } from './warningModals';
import { TemplateModal } from './templateModal';
import { ThemeModal } from './themeModal';
import { renderSettingsCopy } from './settingsCopy';

interface Row {
	name: string;
	desc?: string | DocumentFragment;
	// Other words that find it in the search of Obsidian
	aliases?: string[];
	visible?: () => boolean;
	// What it returns removes what was added outside the usual place of the controls
	render: (setting: Setting) => void | (() => void);
}
interface Group {
	heading?: string;
	// What is in it, for the groups that have their own page: only what is changed often stays on the first one
	page?: string;
	items: Row[];
}

type KeysOf<T> = { [K in keyof SeenAndNotedSettings]: [T] extends [SeenAndNotedSettings[K]] ? [SeenAndNotedSettings[K]] extends [T] ? K : never : never }[keyof SeenAndNotedSettings];

export class SeenAndNotedSettingTab extends PluginSettingTab {
	// The settings of TV Tracker, when it is in this vault
	private tracker: Partial<SeenAndNotedSettings> | null = null;
	// Where the pictures were before the user changed a folder
	private placed: PictureFolders | null = null;

	constructor(private readonly plugin: ScreenModule) {
		// Added by the plugin itself: Obsidian refreshes its tab after a sync
		super(plugin.app, plugin.host);
		void plugin.readTrackerSettings().then(tracker => {
			this.tracker = tracker;
			if (tracker && (this.containerEl.isShown() || requireApiVersion('1.13.0'))) this.refresh();
		});
	}

	// Since Obsidian 1.13: these can be found from the search of the settings
	getSettingDefinitions(): SettingDefinitionItem[] {
		// A group with nothing to show would leave a hole
		const groups = this.groups().filter(({ items }) => items.some(({ visible }) => visible?.() !== false));
		return [
			...groups.filter(({ page }) => !page).map(({ heading, items }) => ({ type: 'group' as const, heading, items })),
			{ type: 'group', heading: t('settings.more'), items: groups.flatMap(({ heading, page, items }) => heading && page ? [{ type: 'page' as const, name: heading, desc: page, items }] : []) },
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
		// A field closed before it lost the focus
		this.askToMove();
	}

	private askToMove(before = this.placed): void {
		if (!before) return;
		const moves = pictureMoves(this.plugin, before);
		this.placed = null;
		if (moves.length > 0) new MovePicturesModal(this.plugin, moves).open();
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
		// Not at each letter: when the field is left
		const whenLeft = (setting: Setting) => {
			const input = setting.controlEl.querySelector('input');
			input?.addEventListener('focus', () => { this.placed = pictureFoldersOf(plugin); });
			input?.addEventListener('change', () => {
				this.askToMove();
				// Enter does not leave the field
				this.placed = pictureFoldersOf(plugin);
			});
		};
		const text = (key: KeysOf<string>, placeholder: string, clean = (value: string) => value) => (setting: Setting) => {
			setting.addText(input => input.setValue(settings[key]).setPlaceholder(placeholder).onChange(value => { settings[key] = clean(value.trim()); save(); }));
		};
		const path = (value: string) => value ? normalizePath(value) : '';
		// With one folder for both, the field that is not used is greyed out and shows the other one. What it held comes back with the switch.
		const greyed = !settings.isSharedFolder || !plugin.shows('backdrop') ? null : !settings.posterFolder && settings.bannerFolder ? 'posterFolder' : 'bannerFolder';
		let greyedInput: TextComponent | null = null;
		const pictureFolder = (key: 'posterFolder' | 'bannerFolder', used: () => string) => (setting: Setting) => {
			if (key === greyed) setting.addText(input => { greyedInput = input.setValue(used()).setDisabled(true); });
			else setting.addText(input => input.setValue(settings[key]).setPlaceholder(used()).onChange(value => {
				settings[key] = path(value.trim());
				save();
				greyedInput?.setValue(used());
			}));
			whenLeft(setting);
		};
		const toggle = (key: KeysOf<boolean>, onChange?: () => void) => (setting: Setting) => {
			setting.addToggle(input => input.setValue(settings[key]).onChange(value => { settings[key] = value; save(); onChange?.(); }));
		};
		const download = (key: 'offlinePosters' | 'offlineBanners', onClick: () => Promise<void>) => (setting: Setting) => {
			setting.setClass('seen-and-noted-button-toggle').addButton(input => input.setButtonText(t('healthDownload')).onClick(() => {
				input.setDisabled(true);
				// In braces: components of Obsidian have a "then", a promise that gets one never ends
				void onClick().finally(() => { input.setDisabled(false); });
			}));
			toggle(key)(setting);
		};
		const button = (label: string, onClick: () => void) => (setting: Setting) => { setting.addButton(input => input.setButtonText(label).onClick(onClick)); };
		const key = (name: 'apiKey' | 'omdbKey' | 'tvdbKey' | 'tvdbPinKey', check: () => Promise<void>) => (setting: Setting) => {
			setting.addText(input => {
				input.inputEl.type = 'password';
				input.setValue(settings[name]).onChange(value => { settings[name] = value.trim(); save(); });
			}).addButton(input => input.setButtonText(t('checkKey')).onClick(() => void plugin.run(async () => {
				await check();
				new Notice(t('keyWorks'));
				if (name === 'apiKey') plugin.offerCompletion();
			})));
		};
		const keyText = () => createFragment(text => {
			text.appendText(`${t(plugin.shows('keyless') && !settings.apiKey ? 'apiKeyOptional' : 'apiKeyDescription')} ${t(settings.secretKeys ? 'keyInDevice' : 'keyInVault')} `);
			text.createEl('a', { text: t('welcomeKeyLink'), href: KEY_PAGE });
		});
		const isDaily = () => settings.dailyNote;
		const { jellyfin } = settings;
		const connected = plugin.connected();
		const player = (name: Player) => {
			const isConnected = plugin[name].isConnected();
			return {
				name: SERVICES[name], desc: isConnected ? `${t('playerConnected', { name: SERVICES[name] })}${isAccount(name) ? ` ${t(settings.autoSend.includes(name) ? 'autoSendOn' : 'autoSendOff')}` : ''}` : t(`${name}Description`), visible: () => plugin.shows(name),
				render: isConnected ? (setting: Setting) => {
					if (isAccount(name)) setting.addButton(input => input.setButtonText(t('send')).onClick(() => new SendModal(plugin, name, () => this.refresh()).open()));
					button(t('jellyfinDisconnect'), () => void plugin.run(() => plugin.disconnect(name)).then(() => this.refresh()))(setting);
				} : button(t('jellyfinConnect'), () => new PlayerModal(plugin, name, () => this.refresh()).open()),
			};
		};
		const isConnected = plugin.jellyfin.isConnected();
		const chosen = settings.platforms.length > 0 ? t('chosenPlatforms', { names: plugin.myPlatforms().join(', ') }) : '';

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
				{ name: t('apiKey'), desc: keyText(), aliases: ['TMDB'], render: key('apiKey', () => plugin.tmdb.checkKey()) },
				{ name: t('language'), desc: t('languageDescription'), render: setting => { languageSelect(setting.controlEl, plugin); } },
				{ name: t('country'), desc: t('countryDescription'), render: setting => { countrySelect(setting.controlEl, plugin); } },
				{ name: t('myPlatforms'), desc: `${t('platformsSetting')} ${chosen}`.trim(), aliases: ['streaming', 'Netflix'], render: button(t('choosePlatforms'), () => plugin.choosePlatforms(() => this.refresh())) },
			] },
			{ heading: t('settings.display'), items: [
				// Each feature leads to the window where it is turned on and off
				{ name: t('features'), desc: t('featuresSetting'), aliases: [t('tabOrder'), t('sheetOrder'), ...Object.values(FEATURE_GROUPS).flat().map(feature => t(`feature.${feature}`)), ...STATS_BLOCKS.map(statsBlockName)], render: button(t('customize'), () => new FeaturesModal(plugin, () => this.refresh()).open()) },
				{ name: t('colors'), desc: t('colorsSetting'), render: button(t('customize'), () => new ThemeModal(plugin).open()) },
				{ name: t('statuses'), desc: t('statusesSetting'), render: button(t('customize'), () => new StatusModal(plugin).open()) },
				{ name: t('criteria'), desc: t('criteriaSetting'), visible: () => plugin.shows('ratings'), render: button(t('customize'), () => new CriteriaModal(plugin).open()) },
				{ name: t('fields'), desc: t('fieldsSetting'), visible: () => plugin.shows('ownFields'), render: button(t('customize'), () => new FieldsModal(plugin).open()) },
				{ name: t('moods'), desc: t('feature.moods.help'), visible: () => plugin.shows('moods'), render: button(t('customize'), () => new MoodsModal(plugin).open()) },
				{ name: t('warnings'), aliases: ['DoesTheDogDie', 'trigger warnings'], desc: `${t('warningsSetting')} ${t(settings.warnings ? 'warningsOn' : 'warningsOff')}`, render: button(t('customize'), () => new WarningSettingsModal(plugin, () => this.refresh()).open()) },
			] },
			{ heading: t('settings.alerts'), items: [{
				name: t('platformAlerts'),
				desc: `${t('platformAlertsDescription')} ${chosen ? '' : t('noPlatforms')}`.trim(),
				render: toggle('platformAlerts'),
			}, {
				name: t('releaseAlerts'), desc: t('releaseAlertsDescription'),
				render: toggle('releaseAlerts', () => { if (settings.releaseAlerts) void plugin.checkReleases(true); }),
			}, {
				name: t('keepShows'), desc: t('keepShowsDescription'),
				render: setting => {
					setting.addToggle(input => input.setValue(settings.keepShows).onChange(async value => {
						settings.keepShows = value;
						await plugin.keepSettings();
						if (value) await plugin.run(() => plugin.showKeeper.check(true));
					}));
				},
			}] },
			{ heading: t('settings.look'), page: t('settings.look.help'), items: [
				{ name: t('posterWidth'), render: setting => { setting.addSlider(slider => slider.setLimits(100, 260, 10).setValue(settings.posterWidth).onChange(value => { settings.posterWidth = value; save(); })); } },
				{ name: t('cardInfo'), desc: t('cardInfoSetting'), aliases: [...CARD_INFO.map(name => t(`card.${name}`)), t('feature.cardStatus'), t('feature.cardProgress')], render: button(t('customize'), () => new CardModal(plugin).open()) },
				{ name: t('resume'), desc: t('resumeSetting'), aliases: RESUME_PARTS.map(part => t(`resumePart.${part}`)), visible: () => plugin.shows('resume'), render: button(t('customize'), () => new ResumeModal(plugin).open()) },
				{
					name: t('clickOpens'), desc: t('clickOpensDescription'),
					render: setting => {
						setting.addDropdown(dropdown => dropdown.addOption('sheet', t('clickOpens.sheet')).addOption('note', t('clickOpens.note'))
							.setValue(settings.clickOpens).onChange(value => { settings.clickOpens = value === 'note' ? 'note' : 'sheet'; save(); }));
					},
				},
				{ name: t('bannerHeight'), desc: t('bannerHeightDescription'), visible: () => plugin.shows('backdrop'), render: setting => { setting.addSlider(slider => slider.setLimits(60, 300, 10).setValue(settings.bannerHeight).onChange(value => { settings.bannerHeight = value; save(); })); } },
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
				{
					name: t('ratingScale'), desc: t('ratingScaleDescription'), aliases: ['10', '/10'], visible: () => plugin.shows('ratings'),
					render: setting => {
						setting.addDropdown(dropdown => {
							RATING_SCALES.forEach(scale => { dropdown.addOption(scale, t(`ratingScale.${scale}`)); });
							dropdown.setValue(settings.ratingScale).onChange(value => { settings.ratingScale = RATING_SCALES.find(scale => scale === value) ?? 'five'; save(); this.refresh(); });
						});
					},
				},
				{ name: t('meanings'), desc: t('meaningsDescription'), visible: () => plugin.shows('meanings'), render: setting => this.renderMeanings(setting) },
			] },
			{ heading: t('settings.notes'), page: t('settings.notes.help'), items: [
				{ name: t('folder'), render: setting => { text('folder', '/', path)(setting); whenLeft(setting); } },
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
				{ name: t('keepsImported'), desc: t('keepsImportedDescription'), render: toggle('keepsImported') },
				{ name: t('showsImported'), desc: t('showsImportedDescription'), render: toggle('showsImported') },
				{ name: t('posterFolder'), desc: t(greyed === 'posterFolder' ? 'sharedWithBanners' : 'posterFolderDescription'), render: pictureFolder('posterFolder', () => plugin.posters.folder()) },
				{ name: t('offlinePosters'), desc: t('offlinePostersDescription'), render: download('offlinePosters', () => plugin.downloadPosters()) },
				{ name: t('sharedFolder'), desc: t('sharedFolderDescription'), visible: () => plugin.shows('backdrop'), render: setting => {
					setting.addToggle(input => input.setValue(settings.isSharedFolder).onChange(value => {
						const before = pictureFoldersOf(plugin);
						settings.isSharedFolder = value;
						save();
						this.refresh();
						this.askToMove(before);
					}));
				} },
				{ name: t('bannerFolder'), desc: t(greyed === 'bannerFolder' ? 'sharedWithPosters' : 'bannerFolderDescription'), visible: () => plugin.shows('backdrop'), render: pictureFolder('bannerFolder', () => plugin.posters.bannerFolder()) },
				{ name: t('offlineBanners'), desc: t('offlineBannersDescription'), visible: () => plugin.shows('backdrop'), render: download('offlineBanners', () => plugin.downloadBanners()) },
			] },
			{ heading: t('settings.daily'), page: t('settings.daily.help'), items: [
				{ name: t('dailyNote'), desc: t('dailyNoteDescription'), render: toggle('dailyNote', () => this.refresh()) },
				{ name: t('dailyLine'), desc: t('dailyLineDescription'), visible: isDaily, render: text('dailyLine', t('dailyLineDefault')) },
				{ name: t('dailyHeading'), desc: t('dailyHeadingDescription'), visible: isDaily, render: text('dailyHeading', t('dailyHeadingExample')) },
				{ name: t('dailyRead'), desc: t('dailyReadHelp'), render: toggle('dailyRead', () => this.refresh()) },
				{ name: t('dailyReadDays'), visible: () => settings.dailyRead, render: setting => { setting.addDropdown(dropdown => daysDropdown(dropdown, plugin, () => {})); } },
				{ name: t('dailyReadNotice'), desc: t('dailyReadNoticeHelp'), visible: () => settings.dailyRead, render: toggle('dailyReadNotice') },
				{ name: t('dailyReadNow'), visible: () => settings.dailyRead, render: button(t('dailyReadLook'), () => plugin.openDailyRead()) },
			] },
			{ heading: t('settings.transfer'), page: t('settings.transfer.help'), items: [
				{ name: t('importLibrary'), desc: t('importLibraryDescription'), render: button(t('chooseFiles'), () => new ImportModal(plugin).open()) },
				{ name: t('export'), render: button(t('chooseExport'), () => new ExportModal(plugin).open()) },
				{ name: t('settingsCopy'), desc: t('settingsCopyDescription'), render: setting => renderSettingsCopy(setting, plugin, () => this.refresh()) },
				player('trakt'),
				player('simkl'),
				player('mal'),
				player('anilist'),
				player('stremio'),
				player('nuvio'),
				{
					name: 'Jellyfin', desc: jellyfin && isConnected ? t('jellyfinConnected', { server: jellyfin.serverName, name: jellyfin.userName }) : t('jellyfinDescription'),
					visible: () => plugin.shows('jellyfin'),
					render: isConnected ? button(t('jellyfinDisconnect'), () => void plugin.run(() => plugin.disconnectJellyfin()).then(() => this.refresh())) : button(t('jellyfinConnect'), () => new JellyfinModal(plugin, () => this.refresh()).open()),
				},
				{
					name: t('autoSync'), desc: `${t('autoSyncDescription')} ${connected.length > 0 ? t('autoSyncOn', { names: connected.map(name => SERVICES[name]).join(', ') }) : t('autoSyncNone')}`,
					visible: () => SERVICE_NAMES.some(name => plugin.shows(name)),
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
			{ heading: t('settings.advanced'), page: t('settings.advanced.help'), items: [
				{ name: t('omdbKey'), desc: t('omdbKeyDescription'), aliases: ['OMDb'], visible: () => plugin.shows('otherRatings'), render: key('omdbKey', () => plugin.omdb.checkKey()) },
				{ name: t('tvdbKey'), desc: t('tvdbKeyDescription'), aliases: ['TheTVDB', 'TVDB'], visible: () => plugin.shows('episodeOrders'), render: key('tvdbKey', () => plugin.tvdb.checkKey()) },
				{ name: t('tvdbPin'), desc: t('tvdbPinDescription'), aliases: ['TheTVDB', 'TVDB'], visible: () => plugin.shows('episodeOrders'), render: key('tvdbPinKey', () => plugin.tvdb.checkKey()) },
				{
					name: t('secretKeys'), desc: t('secretKeysDescription'), visible: () => plugin.secrets() !== null,
					render: setting => {
						setting.addToggle(input => input.setValue(settings.secretKeys).onChange(value => void plugin.run(() => plugin.moveKeys(value)).then(() => this.refresh())));
					},
				},
			] },
			{ items: [{ name: t('help'), desc: t('helpSetting'), aliases: [t('helpGuides'), t('searchExamples')], render: button(t('helpOpen'), () => new HelpModal(plugin).open()) }] },
			{ heading: t('settings.credits'), page: t('settings.credits.help'), items: [
				{ name: 'TMDB', desc: TMDB_NOTICE, render: renderTmdbCredit },
				{ name: t('creditsOthers'), desc: 'JustWatch, Wikidata, Wikiquote, Cinemeta, OMDb, TheTVDB, DoesTheDogDie, anime-lists', render: renderOtherCredits },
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
			label.createSpan({ text: `${ratingNumber(rating)} / ${outOf()}` });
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
