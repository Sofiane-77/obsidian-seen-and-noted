import { ItemView, Menu, Scope, setIcon, type WorkspaceLeaf } from 'obsidian';
import { TABS, type TabName } from '../domain/order';
import { inOrder } from '../domain/inOrder';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { CUSTOMIZE_ICON } from './components';
import { FeaturesModal } from './featuresModal';
import { shownGames } from './games/games';
import { GamesTab } from './gamesTab';
import { HelpModal } from './helpModal';
import { HistoryModal } from './historyModal';
import { JournalTab } from './journalTab';
import { LanguageOffer } from './languageOffer';
import { LibraryTab } from './libraryTab';
import { ListsTab } from './listsTab';
import { StatsTab } from './statsTab';
import { TonightTab, type Source } from './tonightTab';
import { UpcomingTab } from './upcomingTab';
import { Welcome } from './welcome';
import { DailyOffer } from './dailyReadModal';
import { VIEW_TYPE } from '../viewTypes';
import { drawWhenShown } from './whenShown';


const TAB_ICONS: Record<TabName, string> = { library: 'layout-grid', tonight: 'popcorn', upcoming: 'calendar-clock', journal: 'book-open', lists: 'list', games: 'gamepad-2', statistics: 'bar-chart-3' };

export class LibraryView extends ItemView {
	private tabs = new Map<TabName, { button: HTMLElement; panel: HTMLElement; content: LibraryTab | TonightTab | UpcomingTab | JournalTab | ListsTab | GamesTab | StatsTab | null }>();
	private current: TabName = 'library';
	// They share what scrolls
	private readonly tops = new Map<TabName, number>();
	private bar: HTMLElement | null = null;
	private row: HTMLElement | null = null;
	private more: HTMLElement | null = null;
	private welcome: Welcome | null = null;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: ScreenModule) {
		super(leaf);
	}

	getViewType() { return VIEW_TYPE; }
	getDisplayText() { return 'Seen & Noted'; }
	getIcon() { return 'clapperboard'; }

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('seen-and-noted');
		const first = this.contentEl.createDiv({ cls: 'seen-and-noted-welcome' });
		this.row = this.contentEl.createDiv({ cls: 'seen-and-noted-tabs-row' });
		this.bar = this.row.createDiv({ cls: 'seen-and-noted-tabs', attr: { role: 'tablist' } });
		for (const name of TABS) {
			// Not aria-label on the panel: Obsidian would show it as a tooltip
			const button = this.bar.createEl('button', { text: t(name), attr: { role: 'tab', type: 'button', id: `seen-and-noted-tab-${name}` } });
			button.addEventListener('click', () => this.show(name));
			this.tabs.set(name, { button, panel: this.contentEl.createDiv({ attr: { role: 'tabpanel', 'aria-labelledby': `seen-and-noted-tab-${name}` } }), content: null });
		}
		const welcome = this.welcome = new Welcome(this.plugin, first, createDiv());
		const daily = new DailyOffer(this.plugin, createDiv());
		const language = new LanguageOffer(this.plugin, createDiv());
		this.tabs.get('library')?.panel.append(welcome.offer, language.element, daily.element);
		this.register(this.plugin.daily.onFound(() => daily.refresh()));
		const more = this.row.createEl('button', { cls: 'seen-and-noted-more-tabs', text: t('moreTabs'), attr: { type: 'button', 'aria-label': t('allTabs'), 'aria-haspopup': 'menu' } });
		setIcon(more.createSpan(), 'chevron-down');
		more.addEventListener('click', () => this.openTabMenu(more));
		this.more = more;
		this.bar.addEventListener('scroll', () => this.fadeBar());
		this.scope = new Scope(this.app.scope);
		this.scope.register(['Mod'], 'f', () => {
			this.show('library');
			this.libraryTab()?.focusSearch();
			return false;
		});
		this.registerEvent(this.plugin.library.on('changed', drawWhenShown(this, () => {
			welcome.refresh();
			daily.refresh();
			language.refresh();
			this.updateTabs();
			if (this.isHidden(this.current)) this.show(this.firstTab());
			else this.tabs.get(this.current)?.content?.refresh();
		})));
		welcome.refresh();
		daily.refresh();
		language.refresh();
		this.updateTabs();
		this.show(this.firstTab());
	}

	onResize(): void {
		this.centerTab();
	}

	// The ones out of sight are one touch away
	private openTabMenu(button: HTMLElement): void {
		const menu = new Menu();
		for (const name of this.order()) {
			if (this.isHidden(name)) continue;
			menu.addItem(item => { item.setTitle(t(name)).setIcon(TAB_ICONS[name]).setChecked(name === this.current).onClick(() => this.show(name)); });
		}
		menu.addSeparator();
		menu.addItem(item => { item.setTitle(t('arrangeTabs')).setIcon(CUSTOMIZE_ICON).onClick(() => new FeaturesModal(this.plugin, () => {}, 'tabs').open()); });
		const { right, bottom } = button.getBoundingClientRect();
		menu.showAtPosition({ x: right, y: bottom, left: true }, button.doc);
	}

	// On a narrow screen the bar slides: the open tab stays in sight and the edges say there is more
	private centerTab(): void {
		const { bar } = this;
		const button = this.tabs.get(this.current)?.button;
		if (!bar || !button) return;
		this.fadeBar();
		const [outer, inner] = [bar.getBoundingClientRect(), button.getBoundingClientRect()];
		bar.scrollLeft += inner.left + inner.width / 2 - outer.left - outer.width / 2;
		this.fadeBar();
	}

	private fadeBar(): void {
		const { bar } = this;
		if (!bar) return;
		// Compared with the whole row: the button must not be the reason it is needed
		if (this.row) this.more?.toggle(bar.scrollWidth > this.row.clientWidth + 1);
		bar.toggleClass('has-before', bar.scrollLeft > 1);
		bar.toggleClass('has-after', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1);
	}

	onPaneMenu(menu: Menu, source: string): void {
		super.onPaneMenu(menu, source);
		if (this.plugin.shows('history')) menu.addItem(item => { item.setSection('action').setTitle(t('history')).setIcon('history').onClick(() => new HistoryModal(this.plugin).open()); });
		if (this.plugin.shows('sidebar')) menu.addItem(item => { item.setSection('action').setTitle(t('openSidebar')).setIcon('panel-right').onClick(() => void this.plugin.navigator.openSidebar()); });
		menu.addItem(item => { item.setSection('action').setTitle(t('help')).setIcon('help-circle').onClick(() => new HelpModal(this.plugin).open()); });
	}

	async onClose(): Promise<void> {
		for (const { content } of this.tabs.values()) if (content instanceof LibraryTab || content instanceof TonightTab || content instanceof UpcomingTab || content instanceof ListsTab || content instanceof JournalTab) content.destroy();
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
		this.row?.toggle(TABS.some(name => name !== 'library' && !this.isHidden(name)));
		this.fadeBar();
	}

	openTab(name: TabName): void {
		this.show(this.isHidden(name) ? 'library' : name);
	}

	openSteps(): void {
		this.show('library');
		this.welcome?.open();
		this.contentEl.scrollTop = 0;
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

	openSaved(name: string): void {
		this.show('library');
		this.libraryTab()?.openSaved(name);
		this.contentEl.scrollTop = 0;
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
		this.welcome?.leave();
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
