import { setIcon, Platform } from 'obsidian';
import { NOT_ESSENTIAL, presetOf } from '../domain/features';
import { languageLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import type { SeenAndNotedSettings } from '../settings';
import { TmdbError } from '../providers/tmdb';
import type { PluginSource } from '../domain/pluginImports';
import { findPluginSources } from '../services/pluginSources';
import { ImportModal } from './importModal';
import { iconButton } from './components';
import { renderInterests } from './interests';

export const KEY_PAGE = 'https://www.themoviedb.org/settings/api';

// The first steps, in the library itself while it is empty. With titles already there, only the key is asked for
// and the titles of another plugin are offered until the user answers.
export class Welcome {
	private drawn = '';
	private isChangingKey = false;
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

	// Drawn again only when something changed: a key being typed must stay
	refresh(): void {
		const { plugin, parent } = this;
		const { settings } = plugin;
		const isShown = plugin.needsWelcome();
		const isEmpty = plugin.library.all().length === 0;
		parent.parentElement?.toggleClass('is-welcome', isShown && isEmpty);
		const place = isShown ? isEmpty ? 'welcome' : '' : settings.apiKey ? 'library' : '';
		if (place !== this.lookedFor) this.look(place);
		const offered = place === 'library' ? this.sources.filter(({ name }) => !settings.answeredPlugins.includes(name)) : [];
		parent.toggleClass('is-hidden', !isShown);
		const state = isShown ? JSON.stringify([isEmpty, settings.apiKey !== '', this.isChangingKey, settings.hiddenFeatures, settings.folder, this.tracker !== null, this.sources]) : JSON.stringify(offered);
		if (state === this.drawn) return;
		this.drawn = state;
		parent.empty();
		this.offer.empty();
		if (!isShown) return this.renderOffer(offered);
		const hasKey = settings.apiKey !== '';
		const isReady = plugin.canSearch();
		parent.createEl('h2', { text: t(isEmpty ? 'welcome' : 'welcomeKeyMissing') });
		parent.createEl('p', { cls: 'seen-and-noted-muted', text: isEmpty ? t(isReady ? 'welcomeHelpReady' : 'welcomeHelp', { folder: settings.folder }) : t('welcomeKeyMissingHelp') });
		const steps = parent.createEl('ol');
		// What can be done now comes first, on a phone above all
		const start = () => this.renderStart(this.addStep(steps, t('welcomeStart'), false), isReady);
		if (isEmpty && isReady) start();
		// Titles of another plugin are already there: once the key is given, this page is gone
		if (!isEmpty && plugin.isNew) this.renderPresets(this.addStep(steps, t('welcomeFeatures'), false));
		this.renderKey(this.addStep(steps, t(isReady && !hasKey ? 'welcomeKeyOptional' : 'welcomeKey'), hasKey), hasKey);
		if (isEmpty) {
			this.renderPresets(this.addStep(steps, t('welcomeFeatures'), false));
			if (!isReady) start();
		}
		parent.createEl('button', { cls: 'seen-and-noted-link', text: t('welcomeHide'), attr: { type: 'button' } }).addEventListener('click', () => {
			settings.hidesWelcome = true;
			void plugin.answerPlugins(this.sources.map(({ name }) => name));
		});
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
		parent.createEl('a', { text: t('welcomeKeyLink'), href: KEY_PAGE });
		const form = parent.createEl('form', { cls: 'seen-and-noted-account' });
		const input = form.createEl('input', { type: 'password', attr: { placeholder: t('apiKey'), 'aria-label': t('apiKey'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' } });
		const button = form.createEl('button', { cls: tracker ? '' : 'mod-cta', text: t('welcomeKeySave'), attr: { type: 'submit' } });
		const status = parent.createEl('p', { cls: 'seen-and-noted-muted', text: t(settings.secretKeys ? 'keyInDevice' : 'keyInVault'), attr: { role: 'status' } });
		form.addEventListener('submit', event => {
			event.preventDefault();
			const typed = input.value.trim();
			if (!typed || button.disabled) return input.focus();
			button.disabled = true;
			status.setText(t('welcomeKeyChecking'));
			const before = settings.apiKey;
			settings.apiKey = typed;
			void plugin.tmdb.checkKey().then(async () => {
				this.isChangingKey = false;
				await plugin.saveSettings();
				plugin.offerCompletion();
			}).catch((error: unknown) => {
				// A key that does not work is not kept
				if (settings.apiKey === typed) settings.apiKey = before;
				status.setText(error instanceof TmdbError && error.code === 'invalid-key' ? t('welcomeKeyWrong') : plugin.describeError(error));
				status.addClass('seen-and-noted-welcome-error');
				input.focus();
			}).finally(() => { button.disabled = false; });
		});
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
