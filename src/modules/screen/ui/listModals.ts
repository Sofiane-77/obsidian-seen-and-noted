import { ModuleModal } from '../../../core/modal';
import { debounce, Setting } from 'obsidian';
import type { Media } from '../domain/media';
import { parseSearch } from '../domain/search';
import { sortMedia } from '../domain/sort';
import { t } from '../i18n';
import type { TitleList } from '../services/lists';
import type { ScreenModule } from '../module';
import { renderPoster } from './components';
import { renderStars } from './stars';

const SHOWN = 60;

// Creates a list, or renames one
export class ListNameModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly list: TitleList | null, private readonly onDone: (path: string) => void, private readonly titles: Media[] = []) {
		super(plugin);
	}

	onOpen(): void {
		const { list, plugin } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t(list ? 'renameList' : 'newList'));
		let name = list?.name ?? '';
		let isRanked = false;
		const save = () => void plugin.run(async () => {
			const path = list ? await plugin.lists.rename(list.path, name) : await plugin.lists.create(name, isRanked, this.titles);
			this.close();
			this.onDone(path);
		});
		new Setting(this.contentEl).setName(t('listName')).addText(text => {
			text.setValue(name).setPlaceholder(t('listExample')).onChange(value => name = value);
			text.inputEl.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) save(); });
			window.setTimeout(() => text.inputEl.focus());
		});
		if (!list) {
			new Setting(this.contentEl).setName(t('ranked')).setDesc(t('rankedDescription')).addToggle(toggle => toggle.onChange(value => isRanked = value));
		}
		new Setting(this.contentEl).addButton(button => button.setButtonText(t(list ? 'renameList' : 'createList')).setCta().onClick(save));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

// The lists that have a title, ticked
export class ListPicker extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly media: Media) {
		super(plugin);
	}

	onOpen(): void {
		const { media, plugin } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('addToList'));
		void plugin.lists.all().then(lists => {
			this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: media.title });
			for (const list of lists) {
				new Setting(this.contentEl).setName(list.name).setDesc(t('count', { count: list.entries.length })).addToggle(toggle => toggle
					.setValue(list.entries.some(entry => entry.media?.path === media.path))
					.onChange(value => void plugin.run(() => value ? plugin.lists.add(list.path, media) : plugin.lists.removeTitle(list.path, media))));
			}
			new Setting(this.contentEl).addButton(button => button.setButtonText(t('newList')).onClick(() => {
				this.close();
				new ListNameModal(plugin, null, () => {}, [media]).open();
			}));
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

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
