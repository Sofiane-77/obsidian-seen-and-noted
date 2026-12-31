import { debounce, Modal, Notice, Setting, type App } from 'obsidian';
import { formatNumber } from '../i18n/formats';
import { hostText as t } from '../i18n/hostTexts';
import type { PluginSettings } from '../settings/pluginSettings';
import type { SettingsStore } from '../settings/settingsStore';
import { COLORS, hardToRead, VARIANTS, writeTheme, type Palette, type Theme, type Variant } from './theme';
import { CUSTOM_THEME, NO_THEME, themeName, type Themes } from './themes';

const START = 'dark-theater';

export class ThemeModal extends Modal {
	private variant: Variant = 'light';
	private readonly save = debounce(() => void this.store.write(), 400, true);

	constructor(app: App, private readonly themes: Themes, private readonly store: SettingsStore<PluginSettings>) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('colors'));
		this.themes.add(this.contentEl.ownerDocument);
		this.variant = this.currentVariant();
		this.render();
	}

	onClose(): void {
		this.save.run();
		this.contentEl.empty();
	}

	private currentVariant(): Variant {
		return this.contentEl.ownerDocument.body.hasClass('theme-dark') ? 'dark' : 'light';
	}

	private choose(id: string): void {
		const { themes } = this;
		const settings = this.store.current;
		// "My colours" starts from the theme that was on screen
		if (id === CUSTOM_THEME && !themes.get(id)) settings.customTheme = this.copy(themes.get(settings.theme) ?? themes.get(START));
		settings.theme = id;
		themes.apply();
		this.save();
		const { scrollTop } = this.contentEl;
		this.render();
		this.contentEl.scrollTop = scrollTop;
		this.contentEl.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
	}

	private copy(theme: Theme | null): Theme | null {
		return theme && { name: { en: t('myTheme') }, author: '', light: { ...theme.light }, dark: { ...theme.dark } };
	}

	// Read on the body, where the theme on screen changes nothing
	private vaultColors(): Palette {
		const style = getComputedStyle(this.contentEl.ownerDocument.body);
		const read = (name: string) => style.getPropertyValue(name).trim();
		return {
			background: read('--background-primary'),
			cards: read('--background-secondary'),
			text: read('--text-normal'),
			muted: read('--text-muted'),
			accent: read('--interactive-accent') || read('--text-normal'),
			stars: read('--color-yellow'),
			charts: read('--interactive-accent') || read('--text-normal'),
		};
	}

	private render(): void {
		const { contentEl, themes } = this;
		const settings = this.store.current;
		const variant = this.currentVariant();
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('colorsHelp') });
		const grid = contentEl.createDiv({ cls: 'seen-and-noted-themes' });
		const custom = themes.get(CUSTOM_THEME);
		const active = themes.get(settings.theme) ? settings.theme : NO_THEME;
		this.renderCard(grid, NO_THEME, t('themeObsidian'), t('themeObsidianHelp'), this.vaultColors(), active);
		for (const [id, theme] of themes.list()) this.renderCard(grid, id, themeName(theme), t('themeBy', { author: theme.author }), theme[variant], active);
		this.renderCard(grid, CUSTOM_THEME, t('myColors'), t('myColorsHelp'), (custom ?? themes.get(active) ?? themes.get(START))?.[variant] ?? null, active);
		if (active === CUSTOM_THEME && custom) this.renderEditor(contentEl.createDiv(), custom);
	}

	private renderCard(parent: HTMLElement, id: string, name: string, detail: string, palette: Palette | null, active: string): void {
		const card = parent.createEl('button', { cls: 'seen-and-noted-theme-card', attr: { type: 'button', 'aria-pressed': String(id === active) } });
		const sample = card.createDiv({ cls: 'seen-and-noted-theme-sample', attr: { 'aria-hidden': 'true' } });
		if (palette) COLORS.forEach(color => sample.style.setProperty(`--sample-${color}`, palette[color]));
		sample.createDiv({ cls: 'seen-and-noted-theme-poster' });
		const text = sample.createDiv();
		text.createDiv({ cls: 'seen-and-noted-theme-title', text: 'Aa' });
		text.createDiv({ cls: 'seen-and-noted-theme-muted', text: '1995' });
		text.createDiv({ cls: 'seen-and-noted-theme-stars', text: '★★★★' });
		text.createDiv({ cls: 'seen-and-noted-theme-bar' });
		card.createDiv({ cls: 'seen-and-noted-card-title', text: name });
		card.createDiv({ cls: 'seen-and-noted-facts', text: detail });
		card.addEventListener('click', () => this.choose(id));
	}

	private renderEditor(parent: HTMLElement, theme: Theme): void {
		const { themes } = this;
		parent.empty();
		new Setting(parent).setName(t('myColors')).setHeading();
		const tabs = parent.createDiv({ cls: 'seen-and-noted-segments' });
		for (const variant of VARIANTS) {
			const button = tabs.createEl('button', { text: t(`variant.${variant}`), attr: { type: 'button', 'aria-pressed': String(variant === this.variant) } });
			button.toggleClass('is-active', variant === this.variant);
			button.addEventListener('click', () => { this.variant = variant; this.renderEditor(parent, theme); });
		}
		if (this.variant !== this.currentVariant()) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('otherVariant') });
		const warnings = createDiv({ cls: 'seen-and-noted-theme-warnings', attr: { role: 'status' } });
		const check = () => {
			warnings.empty();
			for (const { variant, color, on, ratio, needed } of hardToRead(theme)) {
				warnings.createDiv({ text: t('hardToRead', { variant: t(`variant.${variant}`), color: t(`color.${color}`), on: t(`color.${on}`), ratio: formatNumber(ratio), needed: formatNumber(needed) }) });
			}
		};
		const colors = parent.createDiv({ cls: 'seen-and-noted-properties seen-and-noted-theme-colors' });
		for (const color of COLORS) {
			new Setting(colors).setName(t(`color.${color}`)).addColorPicker(picker => picker.setValue(theme[this.variant][color]).onChange(value => {
				theme[this.variant][color] = value;
				themes.apply();
				this.save();
				check();
			}));
		}
		parent.append(warnings);
		check();

		const change = (write: () => void) => { write(); this.save(); };
		new Setting(parent).setName(t('themeTitle')).addText(text => text.setValue(theme.name.en).onChange(value => change(() => { theme.name = { en: value.trim() || t('myTheme') }; })));
		new Setting(parent).setName(t('themeAuthor')).setDesc(t('themeAuthorHelp')).addText(text => text.setValue(theme.author).onChange(value => change(() => { theme.author = value.trim(); })));
		new Setting(parent).setName(t('startAgain')).addDropdown(dropdown => {
			dropdown.addOption('', t('startAgainChoose'));
			themes.list().forEach(([id, listed]) => { dropdown.addOption(id, themeName(listed)); });
			dropdown.onChange(id => {
				const chosen = themes.get(id);
				if (!chosen) return;
				Object.assign(theme, { light: { ...chosen.light }, dark: { ...chosen.dark } });
				this.choose(CUSTOM_THEME);
			});
		});
		new Setting(parent).setName(t('shareTheme')).setDesc(t('shareThemeHelp')).addButton(button => button.setButtonText(t('copyTheme')).onClick(() => void navigator.clipboard.writeText(writeTheme(theme)).then(
			() => new Notice(t('themeCopied')),
			(error: unknown) => new Notice(t('error.unknown', { message: error instanceof Error ? error.message : String(error) })),
		)));
	}
}
