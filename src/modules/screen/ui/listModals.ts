import { ModuleModal } from '../../../core/modal';
import { debounce } from 'obsidian';
import type { Media } from '../domain/media';
import { parseSearch } from '../domain/search';
import { sortMedia } from '../domain/sort';
import { t } from '../i18n';
import type { TitleList } from '../services/lists';
import type { ScreenModule } from '../module';
import { renderPoster } from './components';
import { renderStars } from './stars';

const SHOWN = 60;

// Adds titles of the library, found with the same words as in it
export class ListAddModal extends ModuleModal {
	private readonly added: Set<string>;

	constructor(private readonly plugin: ScreenModule, private readonly list: TitleList) {
		super(plugin);
		this.added = new Set(list.entries.flatMap(({ media }) => media ? [media.path] : []));
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('addTo', { name: this.list.name }));
		const input = this.contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', placeholder: t('listSearch'), attr: { 'aria-label': t('listSearch') } });
		const results = this.contentEl.createDiv({ cls: 'seen-and-noted-results' });
		const render = () => {
			results.empty();
			const found = sortMedia(this.plugin.library.all().filter(parseSearch(input.value)), 'rating', true);
			if (found.length === 0) results.createDiv({ cls: 'seen-and-noted-muted', text: t('noResult') });
			found.slice(0, SHOWN).forEach(media => this.renderResult(results, media));
			if (found.length > SHOWN) results.createDiv({ cls: 'seen-and-noted-muted', text: t('moreResults', { count: found.length - SHOWN }) });
		};
		input.addEventListener('input', debounce(render, 150, true));
		render();
		input.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private renderResult(parent: HTMLElement, media: Media): void {
		const row = parent.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
		renderPoster(row, this.plugin.posters.source(media, 'w185'), '');
		const text = row.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
		const line = text.createDiv({ cls: 'seen-and-noted-facts', text: [media.year, media.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ') });
		if (media.rating !== null) renderStars(line.createSpan({ text: ' ' }), this.plugin, media.rating);
		const state = row.createSpan({ cls: 'seen-and-noted-list-state' });
		const paint = () => {
			const isAdded = this.added.has(media.path);
			row.setAttribute('aria-pressed', String(isAdded));
			state.setText(isAdded ? t('inList') : t('addShort'));
			state.toggleClass('is-on', isAdded);
		};
		paint();
		row.addEventListener('click', () => void this.plugin.run(async () => {
			const isAdded = this.added.has(media.path);
			if (isAdded) this.added.delete(media.path);
			else this.added.add(media.path);
			paint();
			await (isAdded ? this.plugin.lists.removeTitle(this.list.path, media) : this.plugin.lists.add(this.list.path, media));
		}));
	}
}
