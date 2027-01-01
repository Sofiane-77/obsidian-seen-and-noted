import { formatDate, t } from '../i18n';
import type { ScreenModule } from '../module';
import { MOMENT_LISTS, momentTitles } from '../services/moment';
import type { DatedResult, MomentList } from '../providers/tmdb';
import { countrySelect, iconButton, renderTile, renderWarned, renderWarningsCount, section } from './components';
import { addDogDie } from './credits';

interface Block { element: HTMLElement; shown: string }

// Popular this week, in cinemas and soon there. Each list comes on its own: one that fails does not hide the others.
export class MomentLists {
	private readonly blocks = new Map<MomentList, Block>();
	private request = 0;
	// Left out for their warnings, and asked for this time
	private showsWarned = false;

	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement) {}

	stop(): void {
		this.request++;
		this.blocks.clear();
	}

	async refresh(): Promise<void> {
		const { plugin, parent } = this;
		const request = ++this.request;
		const lists = MOMENT_LISTS.filter(list => !plugin.settings.hiddenMoment.includes(list));
		if (lists.some(list => !this.blocks.has(list)) || this.blocks.size !== lists.length) {
			parent.empty();
			this.blocks.clear();
			if (lists.length === 0) parent.createDiv({ cls: 'seen-and-noted-empty', text: t('momentNone') });
			for (const list of lists) {
				const element = parent.createDiv();
				this.renderHeading(element, list).createDiv({ cls: 'seen-and-noted-muted', text: t('loading') });
				this.blocks.set(list, { element, shown: '' });
			}
		}
		const answers = await Promise.allSettled(lists.map(async list => {
			const [titles] = await Promise.all([momentTitles(plugin, list), plugin.warningVotes.usesDogDie() ? plugin.dogDie.load() : null]);
			const block = this.blocks.get(list);
			if (request === this.request && block) this.renderList(block, list, titles);
		}));
		if (request !== this.request) return;
		const failed = lists.filter((_, i) => answers[i]?.status === 'rejected');
		const reason = answers.find(answer => answer.status === 'rejected')?.reason as unknown;
		if (failed.length === 0) return;
		// Without a connection, the same sentence four times would say no more
		if (failed.length === lists.length) return this.renderFailure(parent, reason, true);
		for (const list of failed) {
			const block = this.blocks.get(list);
			if (!block) continue;
			block.element.empty();
			block.shown = '';
			this.renderFailure(this.renderHeading(block.element, list), reason, false);
		}
	}

	private renderHeading(parent: HTMLElement, list: MomentList): HTMLElement {
		const element = section(parent, t(`moment.${list}`));
		// The wrong country is seen here: it can be changed here
		if (list === 'cinema' || list === 'soon') countrySelect(element.querySelector('h3') ?? element, this.plugin);
		return element;
	}

	private renderFailure(parent: HTMLElement, reason: unknown, isAll: boolean): void {
		if (isAll) {
			this.stop();
			parent.empty();
		}
		const empty = parent.createDiv({ cls: isAll ? 'seen-and-noted-empty' : 'seen-and-noted-next' });
		empty.createEl(isAll ? 'p' : 'span', { text: this.plugin.describeError(reason) });
		empty.createEl('button', { text: t('tryAgain'), attr: { type: 'button' } }).addEventListener('click', () => void this.refresh());
	}

	private renderList(block: Block, list: MomentList, titles: DatedResult[]): void {
		const { plugin } = this;
		const { library } = plugin;
		// Drawn again only when something changed: adding a title must not send the row back to its start
		const { country, warningsTonight } = plugin.settings;
		const warnings = new Map(warningsTonight === 'nothing' ? [] : titles.map(title => [title, plugin.warningVotes.warningsOf(library.find(title.type, title.id), { type: title.type, tmdbId: title.id })]));
		const countOf = (title: DatedResult) => warnings.get(title)?.count ?? 0;
		const shown = JSON.stringify([country, warningsTonight, this.showsWarned, ...titles.map(title => {
			const media = library.find(title.type, title.id);
			return [title.type, title.id, title.title, media?.path, media?.statusText, media?.rating, countOf(title)];
		})]);
		if (shown === block.shown) return;
		const { element } = block;
		const scrollLeft = element.querySelector('.seen-and-noted-strip')?.scrollLeft ?? 0;
		const focused = element.contains(activeDocument.activeElement) ? activeDocument.activeElement?.closest<HTMLElement>('[data-title]')?.dataset['title'] : undefined;
		const isOnCountry = element.contains(activeDocument.activeElement) && activeDocument.activeElement?.hasClass('seen-and-noted-country');
		block.shown = shown;
		element.empty();
		const content = this.renderHeading(element, list);
		if (isOnCountry) element.querySelector<HTMLElement>('.seen-and-noted-country')?.focus({ preventScroll: true });
		if (titles.length === 0) return void content.createDiv({ cls: 'seen-and-noted-muted', text: t('momentEmpty') });
		const warned = warningsTonight === 'hide' ? titles.filter(title => countOf(title) > 0).length : 0;
		if (warned > 0) {
			renderWarned(content, warned, this.showsWarned, () => {
				this.showsWarned = !this.showsWarned;
				void this.refresh().then(() => this.blocks.get(list)?.element.querySelector<HTMLElement>('.seen-and-noted-warned button')?.focus({ preventScroll: true }));
			});
		}
		// Theirs, for the titles shown and for the ones left out
		const credit = () => { if (Array.from(warnings.values()).some(({ isFromSite }) => isFromSite)) addDogDie(content); };
		const kept = warned > 0 && !this.showsWarned ? titles.filter(title => countOf(title) === 0) : titles;
		if (kept.length === 0) return credit();
		const strip = content.createDiv({ cls: 'seen-and-noted-strip' });
		for (const title of kept) {
			const name = `${title.type}-${title.id}`;
			const holder = strip.createDiv({ cls: 'seen-and-noted-tile-holder', attr: { 'data-title': name } });
			const tile = renderTile(holder, plugin, title, list === 'soon' && title.date ? formatDate(title.date) : title.year, () => plugin.navigator.openSheet({ kind: 'title', type: title.type, id: title.id }));
			if (countOf(title) > 0) renderWarningsCount(tile, countOf(title), true);
			if (!library.find(title.type, title.id)) {
				const add = iconButton(holder, 'plus', t('addToWatchlist', { title: title.title }), () => {
					add.disabled = true;
					void plugin.run(() => plugin.titles.addTitle(title.type, title.id, { status: 'Watchlist', rating: null, watched: [] })).then(isAdded => { add.disabled = isAdded; });
				});
			}
			if (name === focused) tile.focus({ preventScroll: true });
		}
		strip.scrollLeft = scrollLeft;
		credit();
	}
}
