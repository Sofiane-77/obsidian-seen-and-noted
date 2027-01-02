import { ItemView, setIcon, type WorkspaceLeaf } from 'obsidian';
import { plansOf } from '../domain/plan';
import { dailyPicks, libraryIdeas } from '../services/evening';
import { formatDuration, t } from '../i18n';
import type { ScreenModule } from '../module';
import { section } from './components';
import { renderPlan, renderRow, renderWhen, ScheduleLoader } from './upcoming';

export const SIDE_VIEW = 'seen-and-noted-side';
const SHOWN = 5;

// Beside the notes: what to watch next, without leaving what is being written
export class SideView extends ItemView {
	private loader: ScheduleLoader | null = null;
	private plans!: HTMLElement;
	private coming!: HTMLElement;
	private picks!: HTMLElement;
	private request = 0;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: ScreenModule) {
		super(leaf);
	}

	getViewType() { return SIDE_VIEW; }
	getDisplayText() { return t('sidebar'); }
	getIcon() { return 'clapperboard'; }

	async onOpen(): Promise<void> {
		const { contentEl, plugin } = this;
		contentEl.empty();
		contentEl.addClass('seen-and-noted', 'seen-and-noted-side');
		const bar = contentEl.createDiv({ cls: 'seen-and-noted-chips' });
		const add = (icon: string, text: string, onClick: () => void) => {
			const button = bar.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
			setIcon(button.createSpan(), icon);
			button.appendText(text);
			button.addEventListener('click', onClick);
		};
		add('plus', t('addShort'), () => plugin.navigator.openAdd());
		add('layout-grid', t('library'), () => void plugin.navigator.openLibrary());
		this.plans = contentEl.createDiv();
		this.coming = contentEl.createDiv();
		this.picks = contentEl.createDiv();
		this.registerEvent(plugin.library.on('changed', () => this.refresh()));
		// Closed at the start of Obsidian: drawn once it is opened
		this.registerEvent(plugin.app.workspace.on('layout-change', () => { if (!this.loader) this.refresh(); }));
		plugin.app.workspace.onLayoutReady(() => this.refresh());
	}

	async onClose(): Promise<void> {
		this.request++;
		this.loader?.destroy();
	}

	private refresh(): void {
		const { plugin } = this;
		if (!plugin.shows('sidebar')) return this.leaf.detach();
		if (!this.contentEl.isShown()) {
			// Out of date now
			this.loader?.destroy();
			this.loader = null;
			return;
		}
		this.renderPlans();
		if (plugin.shows('upcoming')) void (this.loader ??= new ScheduleLoader(plugin, this.coming, SHOWN)).refresh();
		else this.coming.empty();
		void this.renderPicks();
	}

	private renderPlans(): void {
		const { plans: parent, plugin } = this;
		parent.empty();
		const plans = plugin.shows('plan') ? plansOf(plugin.library.all()).slice(0, SHOWN) : [];
		if (plans.length === 0) return;
		const list = section(parent, t('plannedTitles')).createDiv({ cls: 'seen-and-noted-waiting seen-and-noted-coming is-planned' });
		for (const { date, media } of plans) renderWhen(renderPlan(list, plugin, media, date), date);
	}

	// The same three as in "What to watch"
	private async renderPicks(): Promise<void> {
		const { picks: parent, plugin } = this;
		const request = ++this.request;
		const mine = plugin.myPlatforms();
		const ideas = plugin.shows('dailyPicks') ? await libraryIdeas(plugin, plugin.library.all().filter(({ status }) => status === 'Watchlist')) : [];
		if (request !== this.request) return;
		const isLeftOut = plugin.settings.warningsTonight === 'hide';
		const picks = dailyPicks(plugin, ideas.filter(({ media, providers }) => (mine.length === 0 || providers.some(name => mine.includes(name))) && !(isLeftOut && media && plugin.warningVotes.warningsOf(media, media).count > 0)));
		parent.empty();
		if (picks.length === 0) return;
		const list = section(parent, t('picksTonight')).createDiv({ cls: 'seen-and-noted-waiting' });
		for (const { media } of picks) if (media) renderRow(list, plugin, media, [media.runtime ? formatDuration(media.runtime) : '', media.providers.slice(0, 2).join(', ')].filter(Boolean).join(' · '));
		parent.createEl('button', { cls: 'seen-and-noted-link', text: t('sidebarMore'), attr: { type: 'button' } }).addEventListener('click', () => void plugin.navigator.openTonight());
	}
}
