import { setIcon } from 'obsidian';
import { WATCHED_STATUSES } from '../domain/media';
import { t } from '../i18n';
import type { Entry, TitleList } from '../services/lists';
import type { ScreenModule } from '../module';
import { iconButton, openMedia, renderPoster } from './components';
import { ListAddModal } from './listModals';
import { ListNameModal } from './listPicker';
import { CopyListModal, PasteListModal } from './shareListModals';
import { renderStars } from './stars';

const FAN = 4;
// Lists most people make: the name is all that is needed to start
const STARTERS = [['starter.top', true], ['starter.two', false], ['starter.family', false], ['starter.best', false]] as const;

export class ListsTab {
	private path: string | null = null;
	private request = 0;
	private dragged: number | null = null;
	private isTrashing = false;

	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement) {
		this.refresh();
	}

	refresh(): void {
		void this.render();
	}

	destroy(): void {
		this.request++;
	}

	show(path: string | null): void {
		this.path = path;
		this.isTrashing = false;
		this.refresh();
	}

	private async render(): Promise<void> {
		const request = ++this.request;
		const lists = await this.plugin.lists.all();
		if (request !== this.request) return;
		const { parent } = this;
		// The arrows keep the focus while a title climbs
		const active = parent.contains(activeDocument.activeElement) ? activeDocument.activeElement as HTMLElement : null;
		const focus = active?.dataset['focus'];
		parent.empty();
		const list = lists.find(({ path }) => path === this.path);
		if (list) this.renderList(list);
		else this.renderAll(lists);
		if (!focus) return;
		const button = parent.querySelector<HTMLButtonElement>(`[data-focus="${CSS.escape(focus)}"]`);
		// At the top, only the other arrow is left
		(button?.disabled ? button.parentElement?.querySelector<HTMLButtonElement>('button:not(:disabled)') : button)?.focus();
	}

	private renderAll(lists: TitleList[]): void {
		const toolbar = this.parent.createDiv({ cls: 'seen-and-noted-toolbar' });
		toolbar.createEl('button', { cls: 'mod-cta', text: t('newList'), attr: { type: 'button' } })
			.addEventListener('click', () => new ListNameModal(this.plugin, null, path => this.show(path)).open());
		if (this.plugin.shows('shareLists')) toolbar.createEl('button', { text: t('pasteList'), attr: { type: 'button' } }).addEventListener('click', () => new PasteListModal(this.plugin, path => this.show(path)).open());
		if (lists.length === 0) {
			const empty = this.parent.createDiv({ cls: 'seen-and-noted-empty', text: t('noList') });
			const starters = empty.createDiv({ cls: 'seen-and-noted-chips' });
			for (const [key, isRanked] of STARTERS) {
				const button = starters.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
				setIcon(button.createSpan(), 'plus');
				button.appendText(t(key));
				button.addEventListener('click', () => void this.plugin.run(async () => {
					starters.querySelectorAll('button').forEach(other => { other.disabled = true; });
					this.show(await this.plugin.lists.create(t(key), isRanked));
				}));
			}
			return;
		}
		const grid = this.parent.createDiv({ cls: 'seen-and-noted-lists' });
		for (const list of lists) {
			const card = grid.createEl('button', { cls: 'seen-and-noted-list-card', attr: { type: 'button' } });
			const posters = card.createDiv({ cls: 'seen-and-noted-list-posters' });
			const known = list.entries.flatMap(({ media }) => media ?? []);
			const shown = known.slice(0, FAN);
			// Like cards in a hand
			shown.forEach((media, i) => renderPoster(posters, this.plugin.posters.source(media, 'w185'), media.title).style.setProperty('--turn', String(i - (shown.length - 1) / 2)));
			if (shown.length === 0) setIcon(posters.createSpan({ cls: 'seen-and-noted-list-nothing' }), 'list');
			if (list.entries.length > 0) card.createDiv({ cls: 'seen-and-noted-list-progress', attr: { 'aria-hidden': 'true' } }).style.setProperty('--size', String(this.seen(list) / list.entries.length));
			card.createDiv({ cls: 'seen-and-noted-card-title', text: list.name });
			card.createDiv({ cls: 'seen-and-noted-facts', text: this.summary(list) });
			card.addEventListener('click', () => this.show(list.path));
		}
	}

	private seen({ entries }: TitleList): number {
		return entries.filter(({ media }) => media && WATCHED_STATUSES.includes(media.status)).length;
	}

	private summary(list: TitleList): string {
		const { entries } = list;
		const seen = this.seen(list);
		return [t('count', { count: entries.length }), entries.length > 0 && seen < entries.length ? t('listSeen', { count: seen }) : ''].filter(Boolean).join(' · ');
	}

	private renderList(list: TitleList): void {
		const { parent, plugin } = this;
		const header = parent.createDiv({ cls: 'seen-and-noted-toolbar' });
		iconButton(header, 'arrow-left', t('back'), () => this.show(null));
		const title = header.createDiv({ cls: 'seen-and-noted-list-title' });
		title.createEl('h3', { text: list.name });
		title.createDiv({ cls: 'seen-and-noted-facts', text: this.summary(list) });
		header.createEl('button', { cls: 'mod-cta', text: t('addTitles'), attr: { type: 'button' } }).addEventListener('click', () => new ListAddModal(plugin, list).open());
		const ranked = iconButton(header, 'list-ordered', t('ranked'), () => void plugin.run(() => plugin.lists.setRanked(list.path, !list.isRanked)));
		ranked.setAttribute('aria-pressed', String(list.isRanked));
		ranked.toggleClass('is-active', list.isRanked);
		if (plugin.shows('shareLists') && list.entries.length > 0) iconButton(header, 'share-2', t('shareList'), () => new CopyListModal(plugin, list).open());
		iconButton(header, 'pencil', t('renameList'), () => new ListNameModal(plugin, list, path => this.show(path)).open());
		iconButton(header, 'file-text', t('openNote'), () => void this.plugin.app.workspace.openLinkText(list.path, '', 'tab'));
		if (this.isTrashing) {
			header.createEl('button', { cls: 'mod-warning', text: t('trashListConfirm'), attr: { type: 'button' } })
				.addEventListener('click', () => void plugin.run(async () => {
					await plugin.lists.trash(list.path);
					this.show(null);
				}));
		} else {
			iconButton(header, 'trash-2', t('trashList'), () => { this.isTrashing = true; this.refresh(); });
		}

		if (list.entries.length === 0) {
			parent.createDiv({ cls: 'seen-and-noted-empty', text: t('emptyList') });
			return;
		}
		const rows = parent.createDiv({ cls: 'seen-and-noted-list-rows' });
		list.entries.forEach((entry, i) => this.renderEntry(rows, list, entry, i));
	}

	private renderEntry(parent: HTMLElement, list: TitleList, entry: Entry, index: number): void {
		const { plugin } = this;
		const { media, number } = entry;
		const name = media?.title ?? entry.name;
		const move = (from: number, to: number) => void plugin.run(() => plugin.lists.move(list.path, from, to, list.entries[from]?.text ?? ''));
		const row = parent.createDiv({ cls: 'seen-and-noted-list-row', attr: { draggable: 'true' } });
		if (list.isRanked) row.createSpan({ cls: 'seen-and-noted-rank', text: String(index + 1) });
		const button = row.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
		renderPoster(button, media && plugin.posters.source(media, 'w185'), '');
		const text = button.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: name });
		const line = text.createDiv({ cls: 'seen-and-noted-facts', text: media ? (media.year ? `${media.year} ` : '') : t('notInLibrary') });
		if (media && media.rating !== null) renderStars(line, plugin, media.rating);
		if (entry.comment) {
			row.addClass('has-comment');
			text.createDiv({ cls: 'seen-and-noted-facts', text: entry.comment });
		}
		if (media) button.addEventListener('click', event => openMedia(plugin, media, event, list.entries.flatMap(({ media }) => media?.path ?? [])));
		else if (number) button.addEventListener('click', () => plugin.navigator.openSheet({ kind: 'title', ...number }));
		else button.disabled = true;

		const arrows = row.createDiv({ cls: 'seen-and-noted-list-arrows' });
		const arrow = (icon: string, label: string, to: number) => {
			const element = iconButton(arrows, icon, label, () => move(index, to));
			element.dataset['focus'] = `${icon} ${entry.text}`;
			element.disabled = to < 0 || to >= list.entries.length;
		};
		arrow('chevron-up', t('moveUp', { title: name }), index - 1);
		arrow('chevron-down', t('moveDown', { title: name }), index + 1);
		iconButton(row, 'x', t('removeFromList', { title: name }), () => void plugin.run(() => plugin.lists.remove(list.path, index, entry.text)));

		row.addEventListener('dragstart', event => {
			this.dragged = index;
			row.addClass('is-dragged');
			event.dataTransfer?.setData('text/plain', name);
		});
		row.addEventListener('dragend', () => { this.dragged = null; row.removeClass('is-dragged'); });
		const clear = () => row.removeClasses(['is-above', 'is-below']);
		row.addEventListener('dragover', event => {
			if (this.dragged === null) return;
			event.preventDefault();
			clear();
			if (this.dragged !== index) row.addClass(this.dragged > index ? 'is-above' : 'is-below');
		});
		row.addEventListener('dragleave', clear);
		row.addEventListener('drop', event => {
			clear();
			if (this.dragged === null) return;
			event.preventDefault();
			event.stopPropagation();
			if (this.dragged !== index) move(this.dragged, index);
		});
	}
}
