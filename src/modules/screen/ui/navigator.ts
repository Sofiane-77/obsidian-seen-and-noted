import { SendModal } from './sendModal';
import { ImportModal } from './importModal';
import type { AccountId } from '../providers/account';
import { SERVICES, type News } from '../services/autoSync';
import { type Media } from '../domain/media';
import { TABS } from '../domain/order';
import { withSeed, NO_ALIKE, type AlikeSeed } from '../domain/alike';
import { DailyReadModal } from './dailyReadModal';
import { AddModal } from './addModal';
import { HealthModal } from './healthModal';
import { PlatformsModal } from './platformsModal';
import { FriendsModal } from './friendModals';
import { PasteListModal } from './shareListModals';
import { RateModal } from './rateModal';
import { SheetModal, type Page } from './sheet';
import { RecapModal } from './recapModal';
import type { Source } from './tonightTab';
import { SIDE_VIEW } from './sideView';
import { LibraryView } from './view';
import { RefreshModal } from './refreshModal';
import { ResumeModal } from './resumeModal';
import { VIEW_TYPE } from '../viewTypes';
import type { ScreenModule } from '../module';

// Every screen and window that can be opened from somewhere else
export class Navigator {
	constructor(private readonly plugin: ScreenModule) {}

	openFriends(onDone: () => void = () => undefined): void {
		new FriendsModal(this.plugin, onDone).open();
	}

	choosePlatforms(onDone: () => void = () => undefined): void {
		if (this.plugin.hasKey()) new PlatformsModal(this.plugin, onDone).open();
	}

	openRefresh(): void {
		if (this.plugin.hasKey()) new RefreshModal(this.plugin).open();
	}

	async openLibrary(): Promise<void> {
		const { workspace } = this.plugin.app;
		const leaf = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? workspace.getLeaf('tab');
		await leaf.setViewState({ type: VIEW_TYPE, active: true });
		await workspace.revealLeaf(leaf);
	}

	async openSidebar(): Promise<void> {
		await this.plugin.app.workspace.ensureSideLeaf(SIDE_VIEW, 'right', { active: true, reveal: true });
	}

	openAdd(query = '', isShared = false): void {
		if (this.plugin.hasCatalog()) new AddModal(this.plugin, query, null, isShared).open();
	}

	openAddMany(text = ''): void {
		if (this.plugin.hasCatalog()) new PasteListModal(this.plugin, path => void this.openList(path), 'add', text).open();
	}

	openRecap(year: number | null = null, month: number | null = null): void {
		new RecapModal(this.plugin, year, month).open();
	}

	openRating(media: Media | null = null): void {
		new RateModal(this.plugin, media).open();
	}

	async openView(name: string): Promise<void> {
		await this.openLibrary();
		const view = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openSaved(name);
	}

	async openTab(name: typeof TABS[number]): Promise<void> {
		await this.openLibrary();
		const view = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openTab(name);
	}

	async openTonight(source: Source | null = null): Promise<void> {
		await this.openLibrary();
		const view = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openTonight(source);
	}

	// What a new user can choose, asked for again
	async openSteps(): Promise<void> {
		await this.openLibrary();
		const view = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openSteps();
	}

	openHealth(): void {
		new HealthModal(this.plugin).open();
	}

	// Not in the public API, but every plugin with a "settings" button relies on it
	openSettings(): void {
		const { setting } = this.plugin.app as unknown as { setting?: { open(): void; openTabById(id: string): void } };
		setting?.open();
		setting?.openTabById(this.plugin.manifest.id);
	}

	async openNote(media: Media, inNewTab: boolean): Promise<void> {
		const file = this.plugin.library.notes.file(media);
		if (file) await this.plugin.app.workspace.getLeaf(inNewTab ? 'tab' : false).openFile(file);
	}

	// The titles to start from, in “What to watch”
	async openAlike(seed: AlikeSeed): Promise<void> {
		this.plugin.settings.alike = withSeed(NO_ALIKE, seed);
		await this.plugin.keepSettings();
		await this.openTonight('alike');
	}

	openDailyRead(): void {
		new DailyReadModal(this.plugin).open();
	}

	// around: the titles on screen, by path, to go to the next one
	openSheet(page: Page, around: string[] = []): void {
		new SheetModal(this.plugin, page, this.plugin.shows('neighbours') ? around : []).open();
	}

	async searchLibrary(query: string): Promise<void> {
		await this.openLibrary();
		const view = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.search(query);
	}

	async openUpcoming(): Promise<void> {
		await this.openLibrary();
		const view = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openTab('upcoming');
	}

	async openList(path: string): Promise<void> {
		await this.openLibrary();
		const view = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openList(path);
	}

	openSend(service: AccountId): void {
		new SendModal(this.plugin, service).open();
	}

	// What a service has that the library does not
	openNews({ found, names, service }: News): void {
		new ImportModal(this.plugin, { found, name: SERVICES[service] }).open();
	}

	// Asked from the row itself, which the window shows as an example
	openResumeChoices(): void {
		new ResumeModal(this.plugin).open();
	}
}
