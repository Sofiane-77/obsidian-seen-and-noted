import { getLanguage, type Plugin } from 'obsidian';
import { THEMES } from '../../../themes';
import type { PluginSettings } from '../settings/pluginSettings';
import { isTheme, themeVariables, type Palette, type Theme } from './theme';

// The colours of Obsidian, nothing to change
export const NO_THEME = 'obsidian';
export const CUSTOM_THEME = 'custom';

export const themeName = ({ name }: Theme) => (getLanguage() === 'fr' && name.fr) || name.en;

export class Themes {
	// The main window, and the ones opened apart
	private readonly documents = new Set<Document>();

	constructor(private readonly host: Plugin, private readonly settings: () => PluginSettings) {}

	list(): [string, Theme][] {
		return Object.entries(THEMES);
	}

	get(id: string): Theme | null {
		if (id === CUSTOM_THEME) return isTheme(this.settings().customTheme) ? this.settings().customTheme : null;
		return this.list().find(([name]) => name === id)?.[1] ?? null;
	}

	start(): void {
		this.add(activeDocument);
		const { workspace } = this.host.app;
		this.add(workspace.containerEl.ownerDocument);
		this.host.registerEvent(workspace.on('window-open', ({ doc }) => this.add(doc)));
		this.host.registerEvent(workspace.on('window-close', ({ doc }) => this.documents.delete(doc)));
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
		const theme = this.get(this.settings().theme);
		this.clean(doc);
		if (!theme) return;
		doc.body.setCssProps(themeVariables(theme));
		doc.body.addClass('seen-and-noted-theme');
	}

	// For pictures, which have no CSS
	palette(doc: Document): Palette | null {
		return this.get(this.settings().theme)?.[doc.body.hasClass('theme-dark') ? 'dark' : 'light'] ?? null;
	}
}
