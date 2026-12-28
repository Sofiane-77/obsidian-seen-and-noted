import { Modal, Setting } from 'obsidian';
import { FEATURE_GROUPS, hasFeature, NEEDS, NOT_ESSENTIAL, presetOf, setFeature, type Feature, type FeatureGroup, type Preset } from '../domain/features';
import { inOrder, move, SHEET_BLOCKS, TABS, type SheetBlock, type TabName } from '../domain/order';
import { QUOTE_STYLES, type QuoteStyle } from '../domain/quote';
import type { QuoteLanguage } from '../domain/wikiquote';
import { normalize } from '../domain/search';
import { t, weekdayName } from '../i18n';
import { MOMENT_LISTS } from '../moment';
import type SeenAndNotedPlugin from '../main';

const AWARDS_SHOWN = [1, 2, 3, 5, 10];

export class FeaturesModal extends Modal {
	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly onDone: () => void) {
		super(plugin.app);
	}

	private query = '';
	// Where the lines go: the group being drawn
	private list!: HTMLElement;
	private groups: HTMLDetailsElement[] = [];
	private readonly opened = new Set<string>();

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('features'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone();
	}

	private save(): void {
		void this.plugin.saveSettings();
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
		const search = contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', value: this.query, placeholder: t('featuresSearch'), attr: { 'aria-label': t('featuresSearch') } });
		const nothing = contentEl.createEl('p', { cls: 'seen-and-noted-empty', text: t('featuresNothing') });
		this.groups = [];
		const filter = () => { this.query = search.value; nothing.toggleClass('is-hidden', this.filter() > 0); };
		search.addEventListener('input', filter);
		for (const group of Object.keys(FEATURE_GROUPS) as FeatureGroup[]) {
			const features = FEATURE_GROUPS[group];
			const details = contentEl.createEl('details', { cls: 'seen-and-noted-feature-group' });
			this.groups.push(details);
			const summary = details.createEl('summary');
			summary.createSpan({ text: t(`features.${group}`) });
			summary.createSpan({ cls: 'seen-and-noted-muted', text: t('featuresOn', { count: features.filter(feature => hasFeature(hidden, feature)).length, total: features.length }) });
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
				const needed = NEEDS[feature];
				const isBlocked = needed !== undefined && !hasFeature(hidden, needed);
				new Setting(this.list).setName(t(`feature.${feature}`)).setDesc(isBlocked ? t('featureNeeds', { name: t(`feature.${needed}`) }) : t(`feature.${feature}.help`)).addToggle(toggle => toggle
					.setValue(hasFeature(hidden, feature)).setDisabled(isBlocked)
					.onChange(value => this.change(setFeature(settings.hiddenFeatures, feature, value))));
				if (hasFeature(hidden, feature)) this.renderOptions(feature);
			}
			if (group === 'tabs') {
				this.renderOrder('tabOrder', TABS, name => name === 'library' || hasFeature(hidden, name), (name: TabName) => t(name), order => settings.tabOrder = order);
			} else if (group === 'sheet') {
				this.renderOrder('sheetOrder', SHEET_BLOCKS, name => name === 'opinion' || name === 'episodes' || (name === 'facts' ? hasFeature(hidden, 'releaseDates') || hasFeature(hidden, 'boxOffice') : hasFeature(hidden, name)), (name: SheetBlock) => t(`block.${name}`), order => settings.sheetOrder = order);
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
				if (row.hasClass('seen-and-noted-option') && parts.length > 0) parts[parts.length - 1]?.push(row);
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

	// What can be adjusted in a feature, right under its switch
	private renderOptions(feature: Feature): void {
		const { settings } = this.plugin;
		if (feature === 'awards') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('awardsShown')).setDesc(t('awardsShownHelp')).addDropdown(dropdown => {
				AWARDS_SHOWN.forEach(count => { dropdown.addOption(String(count), String(count)); });
				dropdown.setValue(String(settings.awardsShown)).onChange(value => { settings.awardsShown = Number(value); void this.plugin.saveSettings(); });
			});
		} else if (feature === 'onePlatformName') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('mergeChannels')).setDesc(t('mergeChannelsHelp')).addToggle(toggle => toggle
				.setValue(settings.mergeChannels).onChange(value => { settings.mergeChannels = value; void this.plugin.saveSettings(); }));
		} else if (feature === 'trailer') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('trailerWindow')).setDesc(t('trailerWindowHelp')).addToggle(toggle => toggle
				.setValue(settings.trailerWindow).onChange(value => { settings.trailerWindow = value; void this.plugin.saveSettings(); }));
		} else if (feature === 'moment') {
			for (const list of MOMENT_LISTS) {
				new Setting(this.list).setClass('seen-and-noted-option').setName(t(`moment.${list}`)).addToggle(toggle => toggle
					.setValue(!settings.hiddenMoment.includes(list)).onChange(value => {
						const others = settings.hiddenMoment.filter(name => name !== list);
						settings.hiddenMoment = value ? others : [...others, list];
						void this.plugin.saveSettings();
					}));
			}
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('hideSeenMoment')).setDesc(t('hideSeenMomentHelp')).addToggle(toggle => toggle
				.setValue(settings.hideSeenMoment).onChange(value => { settings.hideSeenMoment = value; void this.plugin.saveSettings(); }));
		} else if (feature === 'monthView') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('weekStart')).addDropdown(dropdown => dropdown
				.addOption('monday', weekdayName(0, 'long')).addOption('sunday', weekdayName(6, 'long'))
				.setValue(settings.weekStart).onChange(value => { settings.weekStart = value === 'sunday' ? 'sunday' : 'monday'; void this.plugin.saveSettings(); }));
		} else if (feature === 'insertQuote') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('quoteStyle')).addDropdown(dropdown => {
				QUOTE_STYLES.forEach(style => { dropdown.addOption(style, t(`quoteStyle.${style}`)); });
				dropdown.setValue(settings.quoteStyle).onChange(value => { settings.quoteStyle = value as QuoteStyle; void this.plugin.saveSettings(); });
			});
		} else if (feature === 'quoteSearch') {
			new Setting(this.list).setClass('seen-and-noted-option').setName(t('quoteLanguage')).addDropdown(dropdown => dropdown
				.addOption('', t('quoteLanguageBoth')).addOption('fr', 'Français').addOption('en', 'English')
				.setValue(settings.quoteLanguage).onChange(value => { settings.quoteLanguage = value as '' | QuoteLanguage; void this.plugin.saveSettings(); }));
		}
	}

	private renderOrder<T extends string>(setting: 'tabOrder' | 'sheetOrder', all: readonly T[], isShown: (name: T) => boolean, label: (name: T) => string, set: (order: T[]) => void): void {
		const order = inOrder(all, this.plugin.settings[setting]);
		const shown = order.filter(isShown);
		if (shown.length < 2) return;
		const heading = new Setting(this.list).setClass('seen-and-noted-order-heading').setName(t(setting)).setDesc(t(`${setting}Help`));
		if (order.some((name, i) => name !== all[i])) heading.addButton(button => button.setButtonText(t('usualOrder')).onClick(() => { set([]); this.save(); }));
		shown.forEach((name, i) => {
			const row = new Setting(this.list).setClass('seen-and-noted-option').setName(label(name));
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
		});
	}
}
