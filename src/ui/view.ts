import { ItemView, Scope, type WorkspaceLeaf } from 'obsidian';
import { inOrder, TABS, type TabName } from '../domain/order';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { shownGames } from './games/games';
import { GamesTab } from './gamesTab';
import { JournalTab } from './journalTab';
import { LibraryTab } from './libraryTab';
import { ListsTab } from './listsTab';
import { StatsTab } from './statsTab';
import { TonightTab, type Source } from './tonightTab';
import { UpcomingTab } from './upcomingTab';
import { Welcome } from './welcome';

export const VIEW_TYPE = 'seen-and-noted-library';

export class LibraryView extends ItemView {
	private tabs = new Map<TabName, { button: HTMLElement; panel: HTMLElement; content: LibraryTab | TonightTab | UpcomingTab | JournalTab | ListsTab | GamesTab | StatsTab | null }>();
	private current: TabName = 'library';
	// They share what scrolls
	private readonly tops = new Map<TabName, number>();
	private bar: HTMLElement | null = null;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: SeenAndNotedPlugin) {
		super(leaf);
	}

	getViewType() { return VIEW_TYPE; }
	getDisplayText() { return 'Seen & Noted'; }
	getIcon() { return 'clapperboard'; }

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('seen-and-noted');
		const welcome = new Welcome(this.plugin, this.contentEl.createDiv({ cls: 'seen-and-noted-welcome' }));
		this.bar = this.contentEl.createDiv({ cls: 'seen-and-noted-tabs', attr: { role: 'tablist' } });
		for (const name of TABS) {
			// Not aria-label on the panel: Obsidian would show it as a tooltip
			const button = this.bar.createEl('button', { text: t(name), attr: { role: 'tab', type: 'button', id: `seen-and-noted-tab-${name}` } });
			button.addEventListener('click', () => this.show(name));
			this.tabs.set(name, { button, panel: this.contentEl.createDiv({ attr: { role: 'tabpanel', 'aria-labelledby': `seen-and-noted-tab-${name}` } }), content: null });
		}
		this.bar.addEventListener('scroll', () => this.fadeBar());
		this.scope = new Scope(this.app.scope);
		this.scope.register(['Mod'], 'f', () => {
			this.show('library');
			this.libraryTab()?.focusSearch();
			return false;
		});
		this.registerEvent(this.plugin.library.on('changed', () => {
			welcome.refresh();
			this.updateTabs();
			if (this.isHidden(this.current)) this.show(this.firstTab());
			else this.tabs.get(this.current)?.content?.refresh();
		}));
		welcome.refresh();
		this.updateTabs();
		this.show(this.firstTab());
	}

	onResize(): void {
		this.centerTab();
	}

	// On a narrow screen the bar slides: the open tab stays in sight and the edges say there is more
	private centerTab(): void {
		const { bar } = this;
		const button = this.tabs.get(this.current)?.button;
		if (!bar || !button) return;
		const [outer, inner] = [bar.getBoundingClientRect(), button.getBoundingClientRect()];
		bar.scrollLeft += inner.left + inner.width / 2 - outer.left - outer.width / 2;
		this.fadeBar();
	}

	private fadeBar(): void {
		const { bar } = this;
		if (!bar) return;
		bar.toggleClass('has-before', bar.scrollLeft > 1);
		bar.toggleClass('has-after', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1);
	}

	async onClose(): Promise<void> {
		for (const { content } of this.tabs.values()) if (content instanceof TonightTab || content instanceof UpcomingTab || content instanceof ListsTab || content instanceof JournalTab) content.destroy();
	}

	private isHidden(name: TabName): boolean {
		return name !== 'library' && (!this.plugin.shows(name) || (name === 'games' && shownGames(this.plugin).length === 0));
	}

	private order(): TabName[] {
		return inOrder(TABS, this.plugin.settings.tabOrder);
	}

	private firstTab(): TabName {
		return this.order().find(name => !this.isHidden(name)) ?? 'library';
	}

	private updateTabs(): void {
		for (const [name, { button }] of this.tabs) button.toggle(!this.isHidden(name));
		const buttons = this.order().flatMap(name => this.tabs.get(name)?.button ?? []);
		// Only when it changed: moving a button takes the focus away
		if (buttons.some((button, i) => this.bar?.children[i] !== button)) this.bar?.append(...buttons);
		// One tab alone is not a choice
		this.bar?.toggle(TABS.some(name => name !== 'library' && !this.isHidden(name)));
	}

	openTab(name: TabName): void {
		this.show(this.isHidden(name) ? 'library' : name);
	}

	openTonight(source: Source | null): void {
		this.openTab('tonight');
		const content = this.tabs.get('tonight')?.content;
		if (source && content instanceof TonightTab) content.open(source);
	}

	openList(path: string): void {
		this.show('lists');
		const content = this.tabs.get('lists')?.content;
		if (content instanceof ListsTab) content.show(path);
	}

	search(query: string): void {
		this.show('library');
		this.libraryTab()?.search(query);
		this.contentEl.scrollTop = 0;
	}

	private libraryTab(): LibraryTab | null {
		const { content } = this.tabs.get('library') ?? {};
		return content instanceof LibraryTab ? content : null;
	}

	private show(name: TabName): void {
		const isOther = name !== this.current;
		if (isOther) this.tops.set(this.current, this.contentEl.scrollTop);
		this.current = name;
		for (const [other, { button, panel }] of this.tabs) {
			button.toggleClass('is-active', other === name);
			button.setAttribute('aria-selected', String(other === name));
			panel.toggle(other === name);
		}
		const tab = this.tabs.get(name);
		if (!tab) return;
		tab.button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		// A hidden tab is not updated: do it when it comes back
		if (tab.content) tab.content.refresh();
		else if (name === 'library') tab.content = new LibraryTab(this.plugin, tab.panel);
		else if (name === 'tonight') tab.content = new TonightTab(this.plugin, tab.panel);
		else if (name === 'upcoming') tab.content = new UpcomingTab(this.plugin, tab.panel);
		else if (name === 'journal') tab.content = new JournalTab(this.plugin, tab.panel);
		else if (name === 'lists') tab.content = new ListsTab(this.plugin, tab.panel);
		else if (name === 'games') tab.content = new GamesTab(this.plugin, tab.panel);
		else tab.content = new StatsTab(this.plugin, tab.panel);
		// Once filled: a scrollbar makes the row of tabs narrower
		this.centerTab();
		if (isOther) this.contentEl.scrollTop = this.tops.get(name) ?? 0;
	}
}
