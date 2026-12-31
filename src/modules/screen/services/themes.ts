import { getLanguage } from 'obsidian';
import { THEMES } from '../../../../themes';
import { isTheme, themeVariables, type Palette, type Theme } from '../domain/theme';
import type SeenAndNotedPlugin from '../../../main';

// The colours of Obsidian, nothing to change
export const NO_THEME = 'obsidian';
export const CUSTOM_THEME = 'custom';

export const themeName = ({ name }: Theme) => (getLanguage() === 'fr' && name.fr) || name.en;

export class Themes {
	// The main window, and the ones opened apart
	private readonly documents = new Set<Document>();

	constructor(private readonly plugin: SeenAndNotedPlugin) {}

	list(): [string, Theme][] {
		return Object.entries(THEMES);
	}

	get(id: string): Theme | null {
		if (id === CUSTOM_THEME) return isTheme(this.plugin.settings.customTheme) ? this.plugin.settings.customTheme : null;
		return this.list().find(([name]) => name === id)?.[1] ?? null;
	}

	start(): void {
		this.add(activeDocument);
		this.add(this.plugin.app.workspace.containerEl.ownerDocument);
		this.plugin.registerEvent(this.plugin.app.workspace.on('window-open', ({ doc }) => this.add(doc)));
		this.plugin.registerEvent(this.plugin.app.workspace.on('window-close', ({ doc }) => this.documents.delete(doc)));
	}

	add(doc: Document): void {
		this.documents.add(doc);
		this.paint(doc);
	}

	apply(): void {
		this.documents.forEach(doc => this.paint(doc));
	}

	stop(): void {
		this.documents.forEach(doc => this.clean(doc));
		this.documents.clear();
	}

	private clean({ body }: Document): void {
		body.removeClass('seen-and-noted-theme');
		for (const name of Array.from(body.style)) if (/^--seen-and-noted-(light|dark)-/.test(name)) body.style.removeProperty(name);
	}

	private paint(doc: Document): void {
		const theme = this.get(this.plugin.settings.theme);
		this.clean(doc);
		if (!theme) return;
		doc.body.setCssProps(themeVariables(theme));
		doc.body.addClass('seen-and-noted-theme');
	}

	// For pictures, which have no CSS
	palette(doc: Document): Palette | null {
		return this.get(this.plugin.settings.theme)?.[doc.body.hasClass('theme-dark') ? 'dark' : 'light'] ?? null;
	}
}
