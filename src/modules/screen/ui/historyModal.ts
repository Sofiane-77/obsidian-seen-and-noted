
import { ModuleModal } from '../../../core/modal';
import type { EventRef } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { normalize } from '../domain/text';
import type { PastChange } from '../services/history';
import { formatDay, formatTime, t } from '../i18n';
import type { ScreenModule } from '../module';
import { CUSTOMIZE_ICON, iconButton } from './components';
import { FeaturesModal } from './featuresModal';

const SHOWN = 60;

interface Line { at: number; label: string; path?: string; state?: PastChange['state']; canUndo: boolean; undo: () => Promise<void> }

// What was changed, the last first, with a way back for each one
export class HistoryModal extends ModuleModal {
	private query = '';
	private shown = SHOWN;
	private events: EventRef[] = [];
	private list!: HTMLElement;
	private request = 0;

	// path: only what was changed on this title
	constructor(private readonly plugin: ScreenModule, private readonly about: { path: string; title: string } | null = null) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, plugin, about } = this;
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(about ? t('historyOf', { title: about.title }) : t('history'));
		if (!about) {
			const bar = contentEl.createDiv({ cls: 'seen-and-noted-history-bar' });
			const search = bar.createEl('input', { type: 'search', placeholder: t('historySearch'), attr: { 'aria-label': t('historySearch') } });
			search.addEventListener('input', () => { this.query = search.value; this.shown = SHOWN; void this.render(); });
			iconButton(bar, CUSTOMIZE_ICON, t('customize'), () => new FeaturesModal(plugin, () => { if (plugin.shows('history')) void this.render(); else this.close(); }, 'extras').open());
		}
		this.list = contentEl.createDiv({ cls: 'seen-and-noted-history' });
		const draw = () => void this.render();
		this.events = [plugin.library.on('changed', draw), plugin.library.on('history', draw)];
		draw();
	}

	onClose(): void {
		this.request++;
		this.events.forEach(event => this.plugin.library.offref(event));
		this.contentEl.empty();
	}

	private async lines(): Promise<Line[]> {
		const { plugin, about } = this;
		const { history, changes, library } = plugin;
		const lines = (await history.load()).map((item): Line => {
			const live = changes.find(item.id);
			return {
				at: item.at, label: item.label, path: item.path, state: item.state,
				canUndo: !item.state && (item.steps.length > 0 ? history.canUndo(item) : live !== undefined),
				undo: () => changes.undo(live ?? history.changeOf(item)),
			};
		});
		// An import and an update of many notes have their own way back
		for (const bulk of await library.notes.bulks()) {
			const only = bulk.paths.length === 1 ? library.at(bulk.paths[0] ?? '') : undefined;
			lines.push({ at: bulk.at, label: only ? `${only.title} · ${t('historyUpdated')}` : t('historyBulk', { count: bulk.paths.length }), path: only?.path, canUndo: true, undo: () => plugin.undoing.undoBulk(bulk.at) });
		}
		const words = normalize(this.query).split(/\s+/).filter(Boolean);
		return lines.filter(({ path, label }) => (!about || path === about.path) && words.every(word => normalize(label).includes(word))).sort((a, b) => b.at - a.at);
	}

	private async render(): Promise<void> {
		const { plugin, list } = this;
		const request = ++this.request;
		const lines = await this.lines();
		if (request !== this.request) return;
		const { scrollTop } = this.contentEl;
		const focused = list.contains(activeDocument.activeElement) ? Array.from(list.querySelectorAll('.seen-and-noted-history-undo')).indexOf(activeDocument.activeElement as HTMLElement) : -1;
		list.empty();
		if (lines.length === 0) {
			list.createDiv({ cls: 'seen-and-noted-empty', text: t(this.query.trim() ? 'noResult' : 'historyEmpty') });
			return;
		}
		let day = '';
		for (const { at, label, path, state, canUndo, undo } of lines.slice(0, this.shown)) {
			const time = new Date(at);
			const date = toLocalDate(time);
			if (date !== day) {
				day = date;
				list.createEl('h3', { text: formatDay(date) });
			}
			const row = list.createDiv({ cls: 'seen-and-noted-history-line' });
			row.toggleClass('is-undone', state === 'undone');
			row.createSpan({ cls: 'seen-and-noted-muted seen-and-noted-history-time', text: formatTime(time) });
			const media = path === undefined || this.about ? undefined : plugin.library.at(path);
			if (media) row.createEl('button', { cls: 'seen-and-noted-history-label is-title', text: label, attr: { type: 'button' } }).addEventListener('click', () => plugin.navigator.openSheet({ kind: 'media', path: media.path }));
			else row.createSpan({ cls: 'seen-and-noted-history-label', text: label });
			if (canUndo) {
				const button = row.createEl('button', { cls: 'seen-and-noted-history-undo', text: t('undoButton'), attr: { type: 'button', 'aria-label': `${t('undoButton')} ${label}` } });
				button.addEventListener('click', () => {
					button.disabled = true;
					void undo().finally(() => void this.render());
				});
			} else row.createSpan({ cls: 'seen-and-noted-muted', text: t(state === 'undone' ? 'historyUndone' : 'historyLate') });
		}
		if (lines.length > this.shown) list.createEl('button', { cls: 'seen-and-noted-more', text: t('showOthers', { count: lines.length - this.shown }), attr: { type: 'button' } }).addEventListener('click', () => {
			this.shown = lines.length;
			void this.render();
		});
		this.contentEl.scrollTop = scrollTop;
		if (focused >= 0) {
			const buttons = list.querySelectorAll<HTMLElement>('.seen-and-noted-history-undo');
			buttons[Math.min(focused, buttons.length - 1)]?.focus({ preventScroll: true });
		}
	}
}
