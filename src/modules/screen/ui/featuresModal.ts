import { ModuleModal } from '../../../core/modal';
import { ELSEWHERE, ELSEWHERE_NAMES, type ElsewhereSource } from '../domain/elsewhere';
import { TemplateModal } from './templateModal';
import { normalizePath, Notice, Platform, Setting } from 'obsidian';
import { canShowStats, FEATURE_GROUPS, hasFeature, missingFor, NOT_ESSENTIAL, presetOf, setFeature, statsFeature, type Feature, type FeatureGroup, type Preset } from '../domain/features';
import { HISTORY_SIZES } from '../domain/history';
import { OFFLINE_SIZES } from '../domain/offline';
import { move, PHONE_SHEET_BLOCKS, SHEET_BLOCKS, STATS_BLOCKS, TABS, type SheetBlock, type StatsBlock, type TabName } from '../domain/order';
import { inOrder } from '../domain/inOrder';
import { QUOTE_STYLES, type QuoteStyle } from '../domain/quote';
import { QUOTE_LANGUAGES, type QuoteLanguage } from '../domain/wikiquote';
import { normalize } from '../domain/search';
import { ownLanguageName, t, weekdayName } from '../i18n';
import { MOMENT_LISTS } from '../services/moment';
import type { ScreenModule } from '../module';
import { PERSON_PARTS, PERSON_TITLES, type PersonTitles } from '../domain/personPages';
import { isPriority } from '../domain/priority';
import { SHEET_EXTRAS } from '../domain/sheetExtras';
import { CriteriaModal } from './criteriaModal';
import { FieldsModal } from './fieldsModal';
import { MoodsModal } from './moodModals';
import { renderInterests } from './interests';
import { statsBlockName } from './statsNames';

const AWARDS_SHOWN = [1, 2, 3, 5, 10];

export class FeaturesModal extends ModuleModal {
	// With a group: opened from the screen it changes, so straight to it
	constructor(private readonly plugin: ScreenModule, private readonly onDone: (hasChanged: boolean) => void, private readonly start?: FeatureGroup) {
		super(plugin);
		if (start) this.opened.add(start);
	}

	private hasChanged = false;

	private query = '';
	// Where the lines go: the group being drawn
	private list!: HTMLElement;
	private groups: HTMLDetailsElement[] = [];
	private readonly opened = new Set<string>();

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal', 'seen-and-noted-features');
		this.setTitle(t('features'));
		this.render();
		if (this.start) this.groups.find(({ dataset }) => dataset['group'] === this.start)?.scrollIntoView({ block: 'start' });
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone(this.hasChanged);
	}

	private keep(): void {
		this.hasChanged = true;
		void this.plugin.saveSettings();
	}

	private save(): void {
		this.keep();
		const { scrollTop } = this.contentEl;
		this.render();
		this.contentEl.scrollTop = scrollTop;
	}

	private change(hidden: string[]): void {
		this.plugin.settings.hiddenFeatures = hidden;
		this.save();
	}

	// A ready-made set never loses what was chosen one by one
	private choose(hidden: string[]): void {
		const { settings } = this.plugin;
		if (presetOf(settings.hiddenFeatures) === 'own') settings.ownFeatures = settings.hiddenFeatures;
		this.change(hidden);
	}

	private renderPresets(parent: HTMLElement): void {
		const { hiddenFeatures, ownFeatures } = this.plugin.settings;
		const preset = presetOf(hiddenFeatures);
		const line = parent.createDiv({ cls: 'seen-and-noted-segments seen-and-noted-presets' });
		const add = (name: Preset, text: string, hidden: string[] | null) => {
			const button = line.createEl('button', { text, attr: { type: 'button', 'aria-pressed': String(preset === name), 'data-preset': name } });
			button.toggleClass('is-active', preset === name);
			button.disabled = hidden === null;
			button.addEventListener('click', () => {
				if (preset === name || !hidden) return;
				this.choose(hidden);
				this.contentEl.querySelector<HTMLElement>(`[data-preset="${name}"]`)?.focus();
			});
		};
		add('essential', t('featuresEssential'), [...NOT_ESSENTIAL]);
		add('all', t('featuresAll'), []);
		add('own', t('featuresOwn'), preset === 'own' ? hiddenFeatures : ownFeatures);
		if (preset !== 'own' && !ownFeatures) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('featuresOwnHelp') });
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		const hidden = settings.hiddenFeatures;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('featuresHelp') });
		this.renderPresets(contentEl);
		contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-interests-title', text: t('interests') });
		renderInterests(contentEl, settings, (features, interest) => {
			this.change(features);
			contentEl.querySelector<HTMLElement>(`[data-interest="${interest}"]`)?.focus({ preventScroll: true });
		});
		const search = contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', value: this.query, placeholder: t('featuresSearch'), attr: { 'aria-label': t('featuresSearch') } });
		const nothing = contentEl.createEl('p', { cls: 'seen-and-noted-empty', text: t('featuresNothing') });
		this.groups = [];
		const filter = () => { this.query = search.value; nothing.toggleClass('is-hidden', this.filter() > 0); };
		search.addEventListener('input', filter);
		for (const group of Object.keys(FEATURE_GROUPS) as FeatureGroup[]) {
			const features = FEATURE_GROUPS[group];
			const stats = group === 'figures' ? STATS_BLOCKS.filter(name => canShowStats(name, feature => hasFeature(hidden, feature))) : [];
			const switches = new Set<Feature>([...features, ...stats.map(statsFeature)]);
			const details = contentEl.createEl('details', { cls: 'seen-and-noted-feature-group' });
			this.groups.push(details);
			const summary = details.createEl('summary');
			summary.createSpan({ text: t(`features.${group}`) });
			summary.createSpan({ cls: 'seen-and-noted-muted', text: t('featuresOn', { count: [...switches].filter(feature => hasFeature(hidden, feature)).length, total: switches.size }) });
			details.open = this.opened.has(group);
			// The search opens and closes them too: only the clicks are remembered
			summary.addEventListener('click', () => {
				if (this.query.trim()) return;
				if (details.open) this.opened.delete(group);
				else this.opened.add(group);
			});
			details.dataset['group'] = group;
			this.list = details.createDiv();
			for (const feature of features) {
				// With its place, further down
				if (stats.some(name => name === feature)) continue;
				const needed = missingFor(hidden, feature);
				const isBlocked = needed !== undefined;
				new Setting(this.list).setName(t(`feature.${feature}`)).setDesc(isBlocked ? t('featureNeeds', { name: t(`feature.${needed}`) }) : t(`feature.${feature}.help`)).addToggle(toggle => toggle
					.setValue(hasFeature(hidden, feature)).setDisabled(isBlocked)
					.onChange(value => this.change(setFeature(settings.hiddenFeatures, feature, value))));
				if (hasFeature(hidden, feature)) this.renderOptions(feature);
			}
			if (group === 'sheet') this.renderExtras();
			if (group === 'tabs') {
				this.renderOrder('tabOrder', TABS, name => name === 'library' || hasFeature(hidden, name), (name: TabName) => t(name), order => settings.tabOrder = order);
			} else if (group === 'sheet') {
				this.renderOrder('sheetOrder', Platform.isPhone ? PHONE_SHEET_BLOCKS : SHEET_BLOCKS, name => name === 'opinion' || name === 'episodes' || (name === 'fields' ? hasFeature(hidden, 'ownFields') && settings.ownFields.length > 0 : name === 'facts' ? hasFeature(hidden, 'releaseDates') || hasFeature(hidden, 'boxOffice') : name === 'about' ? (['networks', 'awards', 'sourceBook', 'titleFacts'] as const).some(feature => hasFeature(hidden, feature)) : hasFeature(hidden, name)), (name: SheetBlock) => t(`block.${name}`), order => settings.sheetOrder = order);
			} else if (group === 'figures') {
				this.renderOrder('statsOrder', STATS_BLOCKS, name => stats.includes(name), statsBlockName, order => settings.statsOrder = order, (row, name) => this.addStatsSwitch(row, name));
			}
		}
		filter();
	}

	// A switch comes with its options and a group with its name. Returns how many switches are left.
	private filter(): number {
		const words = normalize(this.query).split(/\s+/).filter(Boolean);
		let total = 0;
		for (const group of this.groups) {
			const parts: HTMLElement[][] = [];
			for (const row of Array.from(group.lastElementChild?.children ?? []) as HTMLElement[]) {
				if (row.hasClass('seen-and-noted-option') && !row.hasClass('seen-and-noted-own-switch') && parts.length > 0) parts[parts.length - 1]?.push(row);
				else parts.push([row]);
			}
			let count = 0;
			for (const part of parts) {
				const text = normalize(part.map(row => row.textContent ?? '').join(' '));
				const isShown = words.every(word => text.includes(word));
				part.forEach(row => row.toggleClass('is-hidden', !isShown));
				if (isShown) count++;
			}
			total += count;
			group.toggleClass('is-hidden', count === 0);
			group.open = words.length > 0 ? count > 0 : this.opened.has(group.dataset['group'] ?? '');
		}
		return total;
	}

	// Not in the ready-made sets: these start turned off, whatever the choice
	private renderExtras(): void {
		const { plugin } = this;
		const { settings } = plugin;
		new Setting(this.list).setClass('seen-and-noted-order-heading').setName(t('sheetExtras')).setDesc(t('sheetExtrasHelp'));
		const isOn = plugin.shows('ownFields') && settings.ownFields.some(isPriority);
		new Setting(this.list).setClass('seen-and-noted-option').setClass('seen-and-noted-own-switch').setName(t('extra.priority')).setDesc(t('sheetExtra.priority.help')).addToggle(toggle => toggle.setValue(isOn).onChange(value => {
			if (value) settings.hiddenFeatures = setFeature(settings.hiddenFeatures, 'ownFields', true);
			void plugin.run(() => value ? plugin.userFields.addPriority() : plugin.userFields.removePriority()).then(() => { if (this.contentEl.isConnected) this.save(); });
		}));
		for (const name of SHEET_EXTRAS) {
			if (name === 'shortcutsEverywhere' && !plugin.shows('sheetShortcuts')) continue;
			new Setting(this.list).setClass('seen-and-noted-option').setClass('seen-and-noted-own-switch').setName(t(`sheetExtra.${name}`))
				.setDesc(t(name === 'imdbVotes' && !settings.omdbKey.trim() ? 'sheetExtra.imdbVotes.key' : `sheetExtra.${name}.help`)).addToggle(toggle => toggle.setValue(settings.sheetExtras.includes(name)).onChange(value => {
					settings.sheetExtras = SHEET_EXTRAS.filter(other => other === name ? value : settings.sheetExtras.includes(other));
					this.keep();
				}));
		}
	}

	private addStatsSwitch(row: Setting, name: StatsBlock): void {
		const { settings } = this.plugin;
		const feature = statsFeature(name);
		const needed = missingFor(settings.hiddenFeatures, feature);
		const isBlocked = needed !== undefined;
		const own = FEATURE_GROUPS.figures.find(other => other === feature);
		// Found one by one by the search, unlike the options of a feature
		row.setClass('seen-and-noted-own-switch');
		if (isBlocked) row.setDesc(t('featureNeeds', { name: t(`feature.${needed}`) }));
		else if (own) row.setDesc(t(`feature.${own}.help`));
		row.addToggle(toggle => {
			toggle.setValue(hasFeature(settings.hiddenFeatures, feature)).setDisabled(isBlocked).onChange(value => {
				this.change(setFeature(settings.hiddenFeatures, feature, value));
				this.contentEl.querySelector<HTMLElement>(`[data-switch="${name}"] input`)?.focus();
			});
			toggle.toggleEl.dataset['switch'] = name;
		});
	}

	// What can be adjusted in a feature, right under its switch
	private renderElsewhere(): void {
		const { plugin, list } = this;
		const { settings } = plugin;
		const row = (name: string, help: string) => new Setting(list).setClass('seen-and-noted-option').setName(name).setDesc(help);
		row(t('elsewhereAuto'), t('elsewhereAutoHelp')).addToggle(toggle => toggle.setValue(settings.elsewhereAuto).onChange(value => { settings.elsewhereAuto = value; this.keep(); }));
		row(t('elsewhereSources'), t('elsewhereSourcesHelp'));
		const on = settings.elsewhereSources;
		const change = (sources: ElsewhereSource[], focus: string) => {
			settings.elsewhereSources = sources;
			this.save();
			this.contentEl.querySelector<HTMLElement>(`[data-elsewhere="${focus}"]`)?.focus();
		};
		for (const source of [...on, ...ELSEWHERE.filter(name => !on.includes(name))]) {
			const name = ELSEWHERE_NAMES[source];
			const line = row(name, [t(`elsewhereSource.${source}`), source === 'tvdb' && !plugin.tvdb.hasKey() ? t('elsewhereNoKey') : ''].filter(Boolean).join(' '));
			const place = on.indexOf(source);
			if (place >= 0 && on.length > 1) for (const step of [-1, 1] as const) line.addExtraButton(button => {
				button.setIcon(step < 0 ? 'arrow-up' : 'arrow-down').setTooltip(t(step < 0 ? 'moveUp' : 'moveDown', { title: name })).setDisabled(on[place + step] === undefined)
					.onClick(() => change(move(on, source, step, () => true), `${source}${step}`));
				button.extraSettingsEl.dataset['elsewhere'] = `${source}${step}`;
				button.extraSettingsEl.tabIndex = 0;
			});
			line.addToggle(toggle => {
				toggle.setValue(place >= 0).onChange(value => change(value ? [...on, source] : on.filter(other => other !== source), source));
				toggle.toggleEl.dataset['elsewhere'] = source;
				toggle.toggleEl.setAttribute('aria-label', name);
			});
		}
	}

	private renderOptions(feature: Feature): void {
		const { settings } = this.plugin;
		const customize = (onClick: () => void) => new Setting(this.list).setClass('seen-and-noted-option').addButton(button => button.setButtonText(t('customize')).onClick(onClick));
		if (feature === 'moods') customize(() => new MoodsModal(this.plugin).open());
		else if (feature === 'ownFields') customize(() => new FieldsModal(this.plugin, () => this.save()).open());
		else if (feature === 'ratings') customize(() => new CriteriaModal(this.plugin, () => { this.hasChanged = true; }).open()).setName(t('criteria')).setDesc(t('criteriaSetting'));
		else if (feature === 'keepDetails') {
			customize(() => new TemplateModal(this.plugin).open()).setDesc(t('keepDetailsOption'));
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('keepRoles')).setDesc(t('keepRolesHelp')).addToggle(toggle => toggle
				.setValue(settings.keepRoles).onChange(value => { settings.keepRoles = value; this.keep(); }));
			const all = (row: Setting, name: 'keepEpisodesAll' | 'keepEpisodesRemove', act: () => Promise<void>) => row.addButton(button => button.setButtonText(t(name)).onClick(async () => {
				button.setDisabled(true);
				await this.plugin.run(act);
				button.setDisabled(false);
			}));
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('keepEpisodes')).setDesc(t('keepEpisodesHelp')).addToggle(toggle => toggle
				.setValue(settings.keepEpisodes).onChange(value => { settings.keepEpisodes = value; line.settingEl.toggle(value); this.keep(); }));
			// The one to remove stays: the blocks are there even when it is off
			const line = all(new Setting(this.list).setClass('seen-and-noted-option').setDesc(t('keepEpisodesAllHelp')), 'keepEpisodesAll', () => this.plugin.details.keepAllEpisodes());
			line.settingEl.toggle(settings.keepEpisodes);
			all(new Setting(this.list).setClass('seen-and-noted-option').setDesc(t('keepEpisodesRemoveHelp')), 'keepEpisodesRemove', () => this.plugin.details.removeEpisodes());
		}
		else if (feature === 'searchElsewhere') this.renderElsewhere();
		else if (feature === 'personPages') {
			for (const part of PERSON_PARTS) new Setting(this.list).setClass('seen-and-noted-option').setName(t(`personPart.${part}`)).addToggle(toggle => toggle
				.setValue(settings.personParts.includes(part)).onChange(value => { settings.personParts = PERSON_PARTS.filter(other => other === part ? value : settings.personParts.includes(other)); this.keep(); }));
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('personTitles')).addDropdown(dropdown => {
				PERSON_TITLES.forEach(choice => { dropdown.addOption(choice, t(`personTitles.${choice}`)); });
				dropdown.setValue(settings.personTitles).onChange(value => { settings.personTitles = value as PersonTitles; this.keep(); });
			});
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('personFolderName')).addText(text => text.setValue(settings.personFolder)
				.setPlaceholder(normalizePath(`${settings.folder || '/'}/${t('personFolder')}`)).onChange(value => { settings.personFolder = value.trim() ? normalizePath(value.trim()) : ''; this.keep(); }));
		}
		else if (feature === 'history') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('historySize')).addDropdown(dropdown => {
				HISTORY_SIZES.forEach(size => { dropdown.addOption(String(size), t('historySizeOption', { count: size })); });
				dropdown.setValue(String(settings.historySize)).onChange(value => {
					settings.historySize = Number(value);
					this.keep();
					void this.plugin.history.trim();
				});
			}).addButton(button => button.setButtonText(t('historyClear')).onClick(async () => {
				await this.plugin.history.clear();
				new Notice(t('historyCleared'));
			}));
		} else if (feature === 'offlineSheets') {
			const { offline } = this.plugin;
			const size = new Setting(this.list).setClass('seen-and-noted-option').setName(t('offlineSize')).addDropdown(dropdown => {
				OFFLINE_SIZES.forEach(count => { dropdown.addOption(String(count), t('offlineSizeOption', { count })); });
				dropdown.setValue(String(settings.offlineSize)).onChange(value => {
					settings.offlineSize = Number(value);
					this.keep();
					void offline.trim().then(tell, () => {});
				});
			}).addButton(button => button.setButtonText(t('historyClear')).onClick(async () => {
				if (await this.plugin.run(() => offline.clear())) tell();
			}));
			const tell = () => void offline.count().then(count => { size.setDesc(t('offlineCount', { count })); }, () => {});
			tell();
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('offlinePrepare')).setDesc(t('offlinePrepareHelp')).addButton(button => button.setButtonText(t('offlinePrepareButton')).onClick(async () => {
				button.setDisabled(true);
				await this.plugin.details.keepSheets();
				button.setDisabled(false);
				tell();
			}));
		} else if (feature === 'episodeGrid') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('episodeLayout')).addDropdown(dropdown => dropdown.addOption('list', t('cardLayout.list')).addOption('grid', t('episodeLayout.grid'))
				.setValue(settings.episodeLayout).onChange(value => { settings.episodeLayout = value === 'grid' ? 'grid' : 'list'; this.keep(); }));
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('episodeNumbers')).addToggle(toggle => toggle
				.setValue(settings.episodeNumbers).onChange(value => { settings.episodeNumbers = value; this.keep(); }));
		} else if (feature === 'awards') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('awardsShown')).setDesc(t('awardsShownHelp')).addDropdown(dropdown => {
				AWARDS_SHOWN.forEach(count => { dropdown.addOption(String(count), String(count)); });
				dropdown.setValue(String(settings.awardsShown)).onChange(value => { settings.awardsShown = Number(value); this.keep(); });
			});
		} else if (feature === 'onePlatformName') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('mergeChannels')).setDesc(t('mergeChannelsHelp')).addToggle(toggle => toggle
				.setValue(settings.mergeChannels).onChange(value => { settings.mergeChannels = value; this.keep(); }));
		} else if (feature === 'trailer') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('trailerWindow')).setDesc(t('trailerWindowHelp')).addToggle(toggle => toggle
				.setValue(settings.trailerWindow).onChange(value => { settings.trailerWindow = value; this.keep(); }));
		} else if (feature === 'moment') {
			for (const list of MOMENT_LISTS) {
				new Setting(this.list).setClass('seen-and-noted-option').setName(t(`moment.${list}`)).addToggle(toggle => toggle
					.setValue(!settings.hiddenMoment.includes(list)).onChange(value => {
						const others = settings.hiddenMoment.filter(name => name !== list);
						settings.hiddenMoment = value ? others : [...others, list];
						this.keep();
					}));
			}
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('hideSeenMoment')).setDesc(t('hideSeenMomentHelp')).addToggle(toggle => toggle
				.setValue(settings.hideSeenMoment).onChange(value => { settings.hideSeenMoment = value; this.keep(); }));
		} else if (feature === 'monthView') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('weekStart')).addDropdown(dropdown => dropdown
				.addOption('monday', weekdayName(0, 'long')).addOption('sunday', weekdayName(6, 'long'))
				.setValue(settings.weekStart).onChange(value => { settings.weekStart = value === 'sunday' ? 'sunday' : 'monday'; this.keep(); }));
		} else if (feature === 'insertQuote') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('quoteStyle')).addDropdown(dropdown => {
				QUOTE_STYLES.forEach(style => { dropdown.addOption(style, t(`quoteStyle.${style}`)); });
				dropdown.setValue(settings.quoteStyle).onChange(value => { settings.quoteStyle = value as QuoteStyle; this.keep(); });
			});
		} else if (feature === 'quoteSearch') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('quoteLanguage')).setDesc(t('quoteLanguageHelp')).addDropdown(dropdown => {
				dropdown.addOption('', t('quoteLanguageAuto'));
				QUOTE_LANGUAGES.forEach(code => { dropdown.addOption(code, ownLanguageName(code)); });
				dropdown.setValue(settings.quoteLanguage).onChange(value => { settings.quoteLanguage = value as '' | QuoteLanguage; this.keep(); });
			});
		}
	}

	private renderOrder<T extends string>(setting: 'tabOrder' | 'sheetOrder' | 'statsOrder', all: readonly T[], isShown: (name: T) => boolean, label: (name: T) => string, set: (order: T[]) => void, decorate?: (row: Setting, name: T) => void): void {
		const order = inOrder(all, this.plugin.settings[setting]);
		const shown = order.filter(isShown);
		if (shown.length < 2) return;
		const heading = new Setting(this.list).setClass('seen-and-noted-order-heading').setName(t(setting)).setDesc(t(`${setting}Help`));
		if (order.some((name, i) => name !== all[i])) heading.addButton(button => button.setButtonText(t('usualOrder')).onClick(() => { set([]); this.save(); }));
		shown.forEach((name, i) => {
			const row = new Setting(this.list).setClass('seen-and-noted-option').setName(label(name));
			// A long list: to the top in one click
			if (shown.length > 10) row.addExtraButton(button => {
				button.setIcon('chevrons-up').setTooltip(t('moveFirst', { title: label(name) })).setDisabled(i === 0).onClick(() => {
					set([name, ...order.filter(other => other !== name)]);
					this.save();
					this.contentEl.querySelector<HTMLElement>(`[data-move="${name}1"]`)?.focus();
				});
			});
			for (const step of [-1, 1] as const) {
				row.addExtraButton(button => {
					button.setIcon(step < 0 ? 'arrow-up' : 'arrow-down').setTooltip(t(step < 0 ? 'moveUp' : 'moveDown', { title: label(name) }))
						.setDisabled(shown[i + step] === undefined)
						.onClick(() => {
							set(move(order, name, step, isShown));
							this.save();
							// The row moved: a second press must move the same one
							this.contentEl.querySelector<HTMLElement>(`[data-move="${name}${step}"]`)?.focus();
						});
					button.extraSettingsEl.dataset['move'] = `${name}${step}`;
					button.extraSettingsEl.tabIndex = 0;
				});
			}
			decorate?.(row, name);
		});
	}
}
