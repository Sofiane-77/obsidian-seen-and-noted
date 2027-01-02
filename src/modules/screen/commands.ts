import { TFile, type EventRef, type Menu } from 'obsidian';
import { type Media } from './domain/media';
import { TABS } from './domain/order';
import { titleOfLink } from './domain/titleLink';
import { t } from './i18n';
import { HelpModal } from './ui/helpModal';
import { HistoryModal } from './ui/historyModal';
import { type Feature } from './domain/features';
import { AddModal } from './ui/addModal';
import { BASES_VIEW, createBase, registerBases } from './ui/basesView';
import { openGames, shownGames } from './ui/games/games';
import { EpisodeLinkModal } from './ui/episodeLink';
import { CalendarModal } from './ui/calendarModal';
import { ExportModal } from './ui/exportModal';
import { GuessDatesModal } from './ui/bulkModals';
import { EpisodeDaysModal } from './ui/episodeDaysModal';
import { InsertQuoteModal } from './ui/insertQuote';
import { ImportModal } from './ui/importModal';
import { PasteListModal } from './ui/shareListModals';
import { TemplateModal } from './ui/templateModal';
import { Widget, WidgetPicker } from './ui/widget';
import type { Registrations } from '../../core/module';
import type { ScreenModule } from './module';

// Everything that leads to the module from Obsidian: commands, menus, links, code blocks
export class Commands {
	constructor(private readonly plugin: ScreenModule, private readonly obsidian: Registrations) {}

	// In the order the palette had them
	add(): void {
		this.obsidian.addRibbonIcon('clapperboard', t('open'), () => void this.plugin.navigator.openLibrary());
		this.obsidian.addCommand({ id: 'open', name: t('open'), callback: () => void this.plugin.navigator.openLibrary() });
		this.obsidian.addCommand({ id: 'open-sidebar', name: t('openSidebar'), checkCallback: isCheck => this.ifShown('sidebar', isCheck, () => void this.plugin.navigator.openSidebar()) });
		this.obsidian.addCommand({ id: 'add', name: t('add'), callback: () => this.plugin.navigator.openAdd() });
		this.obsidian.addCommand({ id: 'add-by-hand', name: t('byHand'), checkCallback: isCheck => this.ifShown('byHand', isCheck, () => new AddModal(this.plugin, '', null, false, true).open()) });
		this.obsidian.addCommand({ id: 'read-daily-notes', name: t('dailyRead'), checkCallback: isCheck => {
			if (this.plugin.settings.dailyRead && !isCheck) this.plugin.navigator.openDailyRead();
			return this.plugin.settings.dailyRead;
		} });
		this.obsidian.addCommand({ id: 'fill-dates', name: t('guessDates'), callback: () => new GuessDatesModal(this.plugin).open() });
		this.obsidian.addCommand({ id: 'refresh', name: t('refresh'), callback: () => this.plugin.navigator.openRefresh() });
		this.obsidian.addCommand({ id: 'download-posters', name: t('downloadPosters'), callback: () => void this.plugin.pictures.downloadPosters() });
		this.obsidian.addCommand({ id: 'download-banners', name: t('downloadBanners'), checkCallback: isCheck => this.ifShown('backdrop', isCheck, () => void this.plugin.pictures.downloadBanners()) });
		this.obsidian.addCommand({ id: 'check-library', name: t('health'), checkCallback: isCheck => this.ifShown('health', isCheck, () => this.plugin.navigator.openHealth()) });
		this.obsidian.addCommand({ id: 'year-in-review', name: t('recap'), checkCallback: isCheck => this.ifShown('recap', isCheck, () => this.plugin.navigator.openRecap()) });
		this.obsidian.addCommand({ id: 'month-in-review', name: t('recapOfMonth'), checkCallback: isCheck => this.ifShown('recap', isCheck, () => {
			// In the first days, the month to look back on is the one that has just ended
			const day = new Date();
			day.setDate(day.getDate() - 7);
			this.plugin.navigator.openRecap(day.getFullYear(), day.getMonth());
		}) });
		this.obsidian.addCommand({ id: 'fill-episode-dates', name: t('episodeDays'), checkCallback: isCheck => this.ifShown('episodeDates', isCheck, () => new EpisodeDaysModal(this.plugin).open()) });
		this.obsidian.addCommand({ id: 'check-platforms', name: t('checkPlatforms'), callback: () => void this.plugin.dailyChecks.checkPlatforms(true) });
		this.obsidian.addCommand({
			id: 'check-services', name: t('checkServices'),
			checkCallback: isCheck => {
				if (this.plugin.accounts.connected().length === 0) return false;
				if (!isCheck) void this.plugin.dailyChecks.checkServices(true);
				return true;
			},
		});
		this.obsidian.addCommand({ id: 'template', name: t('template'), callback: () => new TemplateModal(this.plugin).open() });
		this.obsidian.addCommand({ id: 'journal', name: t('openJournal'), checkCallback: isCheck => this.ifShown('journal', isCheck, () => void this.plugin.navigator.openTab('journal')) });
		for (const tab of TABS) {
			if (tab === 'journal') continue;
			this.obsidian.addCommand({ id: `open-${tab}`, name: t('openTab', { name: t(tab) }), checkCallback: isCheck => {
				if (tab !== 'library' && !this.plugin.shows(tab)) return false;
				if (!isCheck) void this.plugin.navigator.openTab(tab);
				return true;
			} });
		}
		this.updateViews();
		this.obsidian.addCommand({ id: 'rate-seen', name: t('rateSeen'), checkCallback: isCheck => this.ifShown('rateQueue', isCheck, () => this.plugin.navigator.openRating()) });
		this.obsidian.addCommand({ id: 'undo', name: t('undo'), callback: () => void this.plugin.undoing.undo() });
		this.obsidian.addCommand({ id: 'help', name: t('helpCommand'), callback: () => new HelpModal(this.plugin).open() });
		this.obsidian.addCommand({ id: 'first-steps', name: t('welcomeAgain'), callback: () => void this.plugin.navigator.openSteps() });
		this.obsidian.addCommand({ id: 'history', name: t('history'), checkCallback: isCheck => this.ifShown('history', isCheck, () => new HistoryModal(this.plugin).open()) });

		this.obsidian.addCommand({ id: 'import', name: t('importLibrary'), callback: () => new ImportModal(this.plugin).open() });
		this.obsidian.addCommand({ id: 'export', name: t('export'), callback: () => new ExportModal(this.plugin).open() });
		this.obsidian.addCommand({ id: 'calendar', name: t('calendar'), checkCallback: isCheck => this.ifShown('calendar', isCheck, () => new CalendarModal(this.plugin).open()) });
		this.obsidian.addCommand({ id: 'duel', name: t('features.games'), checkCallback: isCheck => this.ifShown(shownGames(this.plugin)[0] ?? 'duel', isCheck, () => openGames(this.plugin)) });
		this.obsidian.addCommand({ id: 'together', name: t('together'), checkCallback: isCheck => this.ifShown('together', isCheck, () => this.plugin.navigator.openFriends()) });
		this.obsidian.addCommand({ id: 'paste-list', name: t('pasteList'), checkCallback: isCheck => this.ifShown('shareLists', isCheck, () => new PasteListModal(this.plugin, path => void this.plugin.navigator.openList(path)).open()) });
		this.obsidian.addCommand({ id: 'add-many', name: t('addMany'), checkCallback: isCheck => this.ifShown('addMany', isCheck, () => this.plugin.navigator.openAddMany()) });
		this.obsidian.addCommand({
			id: 'insert-episode', name: t('insertEpisode'),
			editorCheckCallback: (isCheck, editor, { file }) => this.ifShown('episodePages', isCheck, () => new EpisodeLinkModal(this.plugin, editor, file?.path ?? '').open()),
		});
		this.obsidian.addCommand({ id: 'insert-quote', name: t('insertQuote'), editorCheckCallback: (isCheck, editor, { file }) => this.ifShown('insertQuote', isCheck, () => new InsertQuoteModal(this.plugin, editor, file?.path ?? '').open()) });
		this.obsidian.addCommand({ id: 'open-note-sheet', name: t('openSheetOfNote'), checkCallback: isCheck => {
			const person = this.personOf(this.plugin.app.workspace.getActiveFile());
			if (person === null) return this.withOpenNote(isCheck, media => this.plugin.navigator.openSheet({ kind: 'media', path: media.path }));
			if (!isCheck) this.plugin.navigator.openSheet({ kind: 'person', id: person });
			return true;
		} });
		this.obsidian.addCommand({ id: 'refresh-note', name: t('refreshNote'), checkCallback: isCheck => this.withOpenNote(isCheck, media => void this.plugin.run(() => this.plugin.updates.refreshNote(media)), true) });
		this.plugin.registerEvent(this.plugin.app.workspace.on('file-menu', (menu, file) => {
			const media = this.plugin.shows('noteMenu') ? this.plugin.library.at(file.path) : undefined;
			const person = this.plugin.shows('noteMenu') && file instanceof TFile ? this.personOf(file) : null;
			if (person !== null) menu.addItem(item => item.setSection('open').setTitle(t('openSheetMenu')).setIcon('clapperboard').onClick(() => this.plugin.navigator.openSheet({ kind: 'person', id: person })));
			if (media) menu.addItem(item => item.setSection('open').setTitle(t('openSheetMenu')).setIcon('clapperboard').onClick(() => this.plugin.navigator.openSheet({ kind: 'media', path: media.path })));
		}));
		this.receiveTitles();
		this.obsidian.addCommand({ id: 'create-base', name: t('createBase'), callback: () => void this.plugin.run(() => createBase(this.plugin)) });
		this.obsidian.addCommand({ id: 'insert-widget', name: t('insertWidget'), editorCallback: (editor, { file }) => new WidgetPicker(this.plugin, editor, file?.path ?? '').open() });
		this.obsidian.registerMarkdownCodeBlockProcessor('seen-and-noted', (source, element, context) => {
			context.addChild(new Widget(element, this.plugin, source, context.sourcePath));
		});
		registerBases(this.obsidian, this.plugin, BASES_VIEW);
	}

	// A command for each saved view, for a shortcut or the command palette
	private viewCommands = new Set<string>();
	updateViews(): void {
		const names = this.plugin.shows('savedViews') ? this.plugin.settings.views.map(({ name }) => name) : [];
		for (const name of this.viewCommands) if (!names.includes(name)) this.obsidian.removeCommand(`view-${name}`);
		for (const name of names) if (!this.viewCommands.has(name)) this.obsidian.addCommand({ id: `view-${name}`, name: t('openView', { name }), callback: () => void this.plugin.navigator.openView(name) });
		this.viewCommands = new Set(names);
	}

	// "Share" of a phone, obsidian://seen-and-noted?open=movie-949 and obsidian://seen-and-noted?add=… for shortcuts and bookmarks
	private receiveTitles(): void {
		this.obsidian.registerObsidianProtocolHandler(this.plugin.manifest.id, ({ add, open }) => {
			const title = titleOfLink(open);
			// A link can be what starts Obsidian
			if (title) this.plugin.app.workspace.onLayoutReady(() => { if (!this.plugin.stopped.aborted && (this.plugin.library.find(title.type, title.id) || this.plugin.hasCatalog())) this.plugin.navigator.openSheet({ kind: 'title', ...title }); });
			else if (add) this.plugin.navigator.openAdd(add, true);
			else void this.plugin.navigator.openLibrary();
		});
		// Used by the daily notes of Obsidian, but missing from its public types
		const workspace = this.plugin.app.workspace as unknown as { on(name: 'receive-text-menu', callback: (menu: Menu, text: string) => void): EventRef };
		this.plugin.registerEvent(workspace.on('receive-text-menu', (menu, text) => {
			if (!this.plugin.shows('share')) return;
			menu.addItem(item => item.setSection('options').setTitle(t('addShared')).setIcon('clapperboard').onClick(() => this.plugin.navigator.openAdd(text.trim(), true)));
		}));
	}

	private personOf(file: TFile | null): number | null {
		return file && this.plugin.shows('personPages') ? this.plugin.personPages.idOf(file) : null;
	}

	// A command of a hidden feature is not in the palette
	private ifShown(feature: Feature, isCheck: boolean, action: () => void): boolean {
		if (!this.plugin.shows(feature)) return false;
		if (!isCheck) action();
		return true;
	}

	// Only in the palette when the note on screen is a title
	private withOpenNote(isCheck: boolean, action: (media: Media) => void, needsTmdb = false): boolean {
		const media = this.plugin.library.at(this.plugin.app.workspace.getActiveFile()?.path ?? '');
		if (!media || (needsTmdb && media.tmdbId === null)) return false;
		if (!isCheck) action(media);
		return true;
	}
}
