import { setIcon, Platform } from 'obsidian';
import { NOT_ESSENTIAL, presetOf } from '../domain/features';
import { languageLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import type { SeenAndNotedSettings } from '../settings';
import type { PluginSource } from '../domain/pluginImports';
import { findPluginSources } from '../services/pluginSources';
import { ImportModal } from './importModal';
import { iconButton } from './components';
import { renderInterests } from './interests';
import { renderKeyForm } from './keyForm';

// The first steps, in the library itself while it is empty. With titles already there, only the key is asked for
// and the titles of another plugin are offered until the user answers. After a first title, one line leads back to
// the steps that are left, until it is closed.
export class Welcome {
	private drawn = '';
	private isChangingKey = false;
	// Asked for by the user, with titles or not
	private isAsked = false;
	private tracker: Partial<SeenAndNotedSettings> | null = null;
	// Titles kept in this vault by other plugins
	private sources: Pick<PluginSource, 'name' | 'count'>[] = [];
	private lookedFor: '' | 'welcome' | 'library' = '';

	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement, readonly offer: HTMLElement) {
		void plugin.settingsCopy.readTrackerSettings().then(tracker => {
			this.tracker = tracker?.apiKey ? tracker : null;
			this.refresh();
		});
	}

	open(): void {
		this.isAsked = true;
		this.refresh();
	}

	// Another page was asked for
	leave(): void {
		if (!this.isAsked) return;
		this.isAsked = false;
		this.refresh();
	}

	// Drawn again only when something changed: a key being typed must stay
	refresh(): void {
		const { plugin, parent } = this;
		const { settings } = plugin;
		const isShown = plugin.needsWelcome() || this.isAsked;
		const isEmpty = plugin.library.all().length === 0;
		parent.parentElement?.toggleClass('is-welcome', isShown && (isEmpty || this.isAsked));
		const place = isShown ? isEmpty ? 'welcome' : '' : settings.apiKey ? 'library' : '';
		if (place !== this.lookedFor) this.look(place);
		const offered = place === 'library' ? this.sources.filter(({ name }) => !settings.answeredPlugins.includes(name)) : [];
		parent.toggleClass('is-hidden', !isShown);
		const left = isEmpty ? null : this.stepLeft();
		const state = isShown ? JSON.stringify([this.isAsked, isEmpty, settings.apiKey !== '', this.isChangingKey, settings.hiddenFeatures, settings.folder, this.tracker !== null, this.sources]) : JSON.stringify([offered, left]);
		if (state === this.drawn) return;
		this.drawn = state;
		parent.empty();
		this.offer.empty();
		if (!isShown) {
			// One line at a time
			if (offered.length > 0) this.renderOffer(offered);
			else if (left) this.renderLeft(left);
			return;
		}
		const hasKey = settings.apiKey !== '';
		const isReady = plugin.canSearch();
		// Without any way to search, the key comes first
		const isLeft = !isEmpty && isReady;
		parent.createEl('h2', { text: t(isEmpty ? 'welcome' : isLeft ? 'stepsLeft' : 'welcomeKeyMissing') });
		parent.createEl('p', { cls: 'seen-and-noted-muted', text: isEmpty ? t(isReady ? 'welcomeHelpReady' : 'welcomeHelp', { folder: settings.folder }) : t(isLeft ? 'stepsLeftHelp' : 'welcomeKeyMissingHelp') });
		const steps = parent.createEl('ol');
		// What can be done now comes first, on a phone above all
		const start = () => this.renderStart(this.addStep(steps, t('welcomeStart'), false), isReady);
		if (isEmpty && isReady) start();
		// Titles of another plugin are already there: once the key is given, this page is gone
		if (!isEmpty && (plugin.isNew || this.isAsked)) this.renderPresets(this.addStep(steps, t('welcomeFeatures'), false));
		this.renderKey(this.addStep(steps, t(isReady && !hasKey ? 'welcomeKeyOptional' : 'welcomeKey'), hasKey), hasKey);
		if (isEmpty) {
			this.renderPresets(this.addStep(steps, t('welcomeFeatures'), false));
			if (!isReady) start();
		}
		if (isLeft) {
			// What is chosen is already saved
			parent.createEl('button', { cls: 'mod-cta', text: t('stepsDone'), attr: { type: 'button' } }).addEventListener('click', () => this.putAway());
			return;
		}
		parent.createEl('button', { cls: 'seen-and-noted-link', text: t('welcomeHide'), attr: { type: 'button' } }).addEventListener('click', () => {
			settings.hidesWelcome = true;
			settings.offersSteps = false;
			this.isAsked = false;
			void plugin.answerPlugins(this.sources.map(({ name }) => name));
		});
	}

	// What a new user has not chosen yet. Someone who had the plugin before is never asked.
	private stepLeft(): 'stepFeatures' | 'stepKey' | null {
		const { settings } = this.plugin;
		if (!settings.offersSteps) return null;
		return presetOf(settings.hiddenFeatures) === 'essential' ? 'stepFeatures' : settings.apiKey ? null : 'stepKey';
	}

	private renderLeft(step: 'stepFeatures' | 'stepKey'): void {
		const line = this.offer.createDiv({ cls: 'seen-and-noted-offer' });
		line.createSpan({ text: t(step) });
		line.createEl('button', { cls: 'seen-and-noted-link', text: t(`${step}Open`), attr: { type: 'button' } }).addEventListener('click', () => this.open());
		iconButton(line, 'x', t('stepsRefuse'), () => this.putAway());
	}

	// For good. The command and the settings still lead there.
	private putAway(): void {
		this.isAsked = false;
		this.plugin.settings.offersSteps = false;
		void this.plugin.saveSettings();
		this.refresh();
	}

	private look(place: Welcome['lookedFor']): void {
		const { plugin } = this;
		this.lookedFor = place;
		if (!place) return;
		plugin.app.workspace.onLayoutReady(async () => {
			const sources = await findPluginSources(plugin, false).catch(() => []);
			this.sources = sources.map(({ name, count }) => ({ name, count }));
			this.refresh();
		});
	}

	private renderOffer(sources: Welcome['sources']): void {
		const { plugin, offer } = this;
		const [first] = sources;
		if (!first) return;
		// Only one message, however many there are: the import window tells them apart
		const isOnlyOne = sources.length === 1;
		const count = sources.reduce((total, source) => total + source.count, 0);
		const line = offer.createDiv({ cls: 'seen-and-noted-offer' });
		line.createSpan({ text: isOnlyOne ? t('offerFound', { count, name: first.name }) : t(Platform.isPhone ? 'offerFoundShort' : 'offerFoundMany', { count, plugins: sources.length }), attr: isOnlyOne ? {} : { 'aria-label': sources.map(({ name }) => name).join(', ') } });
		line.createEl('button', { cls: 'seen-and-noted-link', text: t('welcomeFoundImport', { count }), attr: { type: 'button' } }).addEventListener('click', () => new ImportModal(plugin, null, isOnlyOne ? first.name : null).open());
		iconButton(line, 'x', t('offerRefuse'), () => void plugin.answerPlugins(sources.map(({ name }) => name)));
	}

	private addStep(parent: HTMLElement, name: string, isDone: boolean): HTMLElement {
		const step = parent.createEl('li', { cls: isDone ? 'is-done' : '' });
		step.createEl('h3', { text: name });
		return step;
	}

	private renderKey(parent: HTMLElement, hasKey: boolean): void {
		const { plugin } = this;
		const { settings } = plugin;
		if (hasKey && !this.isChangingKey) {
			const line = parent.createEl('p', { cls: 'seen-and-noted-welcome-done' });
			setIcon(line.createSpan(), 'check');
			line.createSpan({ text: t('welcomeKeyDone') });
			line.createEl('button', { cls: 'seen-and-noted-link', text: t('welcomeKeyChange'), attr: { type: 'button' } }).addEventListener('click', () => {
				this.isChangingKey = true;
				this.refresh();
				this.parent.querySelector('input')?.focus();
			});
			return;
		}
		const { tracker } = this;
		if (tracker) {
			parent.createEl('p', { text: t('welcomeTracker') });
			parent.createEl('button', { cls: 'mod-cta seen-and-noted-welcome-copy', text: t('welcomeCopy'), attr: { type: 'button' } }).addEventListener('click', () => {
				Object.assign(settings, tracker);
				this.isChangingKey = false;
				void plugin.saveSettings();
			});
		}
		parent.createEl('p', { text: t(plugin.canSearch() ? 'welcomeKeyOptionalHelp' : 'welcomeKeyHelp') });
		renderKeyForm(parent, plugin, !tracker, () => { this.isChangingKey = false; });
	}

	private renderPresets(parent: HTMLElement): void {
		const { plugin } = this;
		const { settings } = plugin;
		const preset = presetOf(settings.hiddenFeatures);
		const line = parent.createDiv({ cls: 'seen-and-noted-welcome-presets' });
		const add = (name: 'essential' | 'all', text: string, help: string, hidden: string[]) => {
			const button = line.createEl('button', { cls: preset === name ? 'is-active' : '', attr: { type: 'button', 'aria-pressed': String(preset === name), 'data-preset': name } });
			button.createEl('strong', { text });
			button.createSpan({ text: help });
			button.addEventListener('click', () => {
				if (preset === name) return;
				// Made by hand in the settings: it stays there, under "My way"
				if (preset === 'own') settings.ownFeatures = settings.hiddenFeatures;
				settings.hiddenFeatures = hidden;
				void plugin.saveSettings().then(() => { this.refresh(); this.parent.querySelector<HTMLElement>(`[data-preset="${name}"]`)?.focus(); });
			});
		};
		add('essential', t('featuresEssential'), t('welcomeEssential'), [...NOT_ESSENTIAL]);
		add('all', t('featuresAll'), t('welcomeAll'), []);
		parent.createEl('p', { cls: 'seen-and-noted-interests-title', text: t('interests') });
		renderInterests(parent, settings, (features, interest) => {
			settings.hiddenFeatures = features;
			void plugin.saveSettings().then(() => { this.refresh(); this.parent.querySelector<HTMLElement>(`[data-interest="${interest}"]`)?.focus({ preventScroll: true }); });
		});
		parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('welcomeFeaturesHelp') });
	}

	private renderStart(parent: HTMLElement, hasKey: boolean): void {
		const { plugin } = this;
		const { settings } = plugin;
		const { sources } = this;
		// With one plugin found, its titles are the obvious way to start
		const isOnlyOne = sources.length === 1;
		for (const { name, count } of sources) {
			const found = parent.createDiv({ cls: 'seen-and-noted-welcome-found' });
			found.createSpan({ text: t('welcomeFound', { count, name }) });
			const button = found.createEl('button', { cls: hasKey && isOnlyOne ? 'mod-cta' : '', text: t('welcomeFoundImport', { count }), attr: { type: 'button' } });
			button.disabled = !hasKey;
			button.addEventListener('click', () => new ImportModal(plugin, null, name).open());
		}
		if (sources.length > 0) parent.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-welcome-found-help', text: t('welcomeFoundHelp') });
		const line = parent.createDiv({ cls: 'seen-and-noted-welcome-start' });
		const add = line.createEl('button', { cls: hasKey && !isOnlyOne ? 'mod-cta' : '', text: t('add'), attr: { type: 'button' } });
		const load = line.createEl('button', { text: t('importLibrary'), attr: { type: 'button' } });
		add.disabled = load.disabled = !hasKey;
		add.addEventListener('click', () => plugin.navigator.openAdd());
		load.addEventListener('click', () => new ImportModal(plugin).open());
		parent.createEl('p', { cls: 'seen-and-noted-muted', text: !hasKey ? t('welcomeStartNoKey') : settings.apiKey ? t('welcomeStartHelp', { language: languageLabel(plugin.language()) }) : t('welcomeStartKeyless') });
	}
}
