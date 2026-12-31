import { pictureUrl } from '../domain/poster';
import { debounce, Modal } from 'obsidian';
import { mediaKey, type MediaType } from '../domain/media';
import { hasLink, parseShared } from '../domain/sharedLink';
import { hasSeveralTitles, titleUrl, type SharedItem } from '../domain/shareList';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { momentTitles } from '../moment';
import type { NotedTitle } from '../noted';
import type { SearchResult } from '../tmdb';
import { renderAddForm } from './addForm';
import { iconButton, quickAddButton, renderPoster, renderTile, section, typeLabel } from './components';
import { renderHandForm } from './handForm';

// Instead of adding a title, choose the one that a note should be about
export interface TitlePick {
	// Null: a movie or a show
	type: MediaType | null;
	// The titles of the library can be chosen too
	acceptsKnown?: boolean;
	onPick: (id: number, result: SearchResult) => void;
}

const RECENT = 12;
const NOTED = 5;

export class AddModal extends Modal {
	// Answers can arrive out of order: only the last request counts
	private request = 0;
	// The title of a note that is being looked for
	private noted: { key: string; query: string } | null = null;

	constructor(private readonly plugin: SeenAndNotedPlugin, private query = '', private readonly pick: TitlePick | null = null, private isShared = false, private readonly startsByHand = false) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		if (this.startsByHand) this.renderHand();
		else this.renderSearch();
	}

	onClose(): void {
		this.request++;
		this.contentEl.empty();
	}

	private renderSearch(): void {
		this.setTitle(t(this.pick ? 'pickTitle' : 'add'));
		this.contentEl.empty();
		const input = this.contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', value: this.query, placeholder: t('addPlaceholder'), attr: { 'aria-label': t('addPlaceholder') } });
		if (!this.pick && this.plugin.shows('addMany')) {
			const addMany = (text = '') => {
				this.close();
				this.plugin.openAddMany(text);
			};
			this.contentEl.createEl('button', { cls: 'seen-and-noted-link seen-and-noted-add-many', text: t('addMany'), attr: { type: 'button' } }).addEventListener('click', () => addMany(input.value.trim()));
			// A field of one line would glue the titles together
			input.addEventListener('paste', event => {
				const text = event.clipboardData?.getData('text/plain') ?? '';
				if (!hasSeveralTitles(text)) return;
				event.preventDefault();
				addMany(text);
			});
		}
		const results = this.contentEl.createDiv({ cls: 'seen-and-noted-results' });
		const search = async () => {
			const request = ++this.request;
			this.query = input.value.trim();
			if (!this.query) return this.renderIdle(results);
			if (!results.hasChildNodes()) results.setText(t('searching'));
			try {
				const { results: all, isSure } = await this.find(this.query);
				const found = all.filter(({ type }) => !this.pick?.type || type === this.pick.type);
				if (request !== this.request) return;
				const [only] = found;
				// Shared from another app: straight to the form
				const isDirect = this.isShared && isSure;
				this.isShared = false;
				if (isDirect && only) return this.choose(only);
				results.empty();
				if (found.length === 0) results.setText(t('noTmdbResult'));
				found.forEach(result => this.renderResult(results, result));
				this.renderHandLink(results);
			} catch (error) {
				if (request === this.request) {
					results.setText(this.plugin.describeError(error));
					this.renderHandLink(results);
				}
			}
		};
		input.addEventListener('input', debounce(() => void search(), 300, true));
		input.addEventListener('keydown', event => {
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				results.querySelector<HTMLElement>('button')?.focus();
			}
		});
		input.focus();
		if (this.query) void search();
		else void this.renderIdle(results);
	}

	// Before anything is typed: what everybody watches or, without a connection, the last ones added
	private async renderIdle(parent: HTMLElement): Promise<void> {
		const { plugin, request } = this;
		parent.empty();
		if (this.pick || this.isShared) return;
		const noted = await plugin.noted.find().catch(() => []);
		if (request !== this.request) return;
		if (noted.length > 0) this.renderNoted(section(parent, t('notedTitles'), String(noted.length)), noted);
		if (!plugin.shows('addIdeas')) return;
		const list = (['films', 'shows'] as const).find(name => !plugin.settings.hiddenMoment.includes(name));
		const titles = list && plugin.shows('moment') && plugin.settings.apiKey ? await momentTitles(plugin, list).catch(() => []) : [];
		if (request !== this.request) return;
		const news = titles.filter(({ type, id }) => !plugin.library.find(type, id));
		if (list && news.length > 0) {
			const strip = section(parent, t(`moment.${list}`)).createDiv({ cls: 'seen-and-noted-strip' });
			for (const title of news) renderTile(strip, plugin, title, title.year, () => this.choose(title));
			return;
		}
		const recent = plugin.library.all().map(media => ({ media, at: plugin.library.createdAt(media) ?? 0 })).sort((a, b) => b.at - a.at).slice(0, RECENT);
		if (recent.length === 0) return;
		const strip = section(parent, t('recentlyAdded')).createDiv({ cls: 'seen-and-noted-strip' });
		for (const { media } of recent) {
			const tile = strip.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
			renderPoster(tile, plugin.posters.source(media, 'w185'), media.title);
			tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
			tile.addEventListener('click', () => {
				this.close();
				plugin.openSheet({ kind: 'media', path: media.path });
			});
		}
	}

	// Written in the notes of the user, which are only read
	private renderNoted(parent: HTMLElement, noted: NotedTitle[]): void {
		const { plugin } = this;
		const named = ({ title, year }: SharedItem) => year ? `${title} (${year})` : title;
		const list = parent.createDiv({ cls: 'seen-and-noted-noted' });
		const draw = (count: number) => {
			list.empty();
			for (const title of noted.slice(0, count)) {
				const { item, key, path } = title;
				const name = named(item) || t('untitled');
				const holder = list.createDiv({ cls: 'seen-and-noted-result-holder' });
				const row = holder.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
				const text = row.createDiv({ cls: 'seen-and-noted-result-text' });
				text.createDiv({ cls: 'seen-and-noted-card-title', text: name });
				text.createDiv({ cls: 'seen-and-noted-facts', text: t('notedIn', { note: (path.split('/').pop() ?? '').replace(/\.md$/, '') }) });
				row.addEventListener('click', () => {
					this.query = item.type && item.id !== null ? titleUrl(item.type, item.id) : [item.title, item.year].filter(Boolean).join(' ');
					this.noted = { key, query: this.query };
					this.renderSearch();
				});
				iconButton(holder, 'x', t('notedIgnore', { title: name }), () => {
					noted.splice(noted.indexOf(title), 1);
					draw(count);
					list.querySelector<HTMLElement>('button')?.focus();
					void plugin.noted.settle(key, '');
				});
			}
			if (noted.length > count) list.createEl('button', { cls: 'seen-and-noted-link', text: t('reviewMore', { count: noted.length - count }), attr: { type: 'button' } }).addEventListener('click', () => draw(noted.length));
		};
		draw(NOTED);
		if (noted.length > 1 && plugin.shows('addMany')) {
			parent.createEl('button', { cls: 'seen-and-noted-link', text: t('notedAll'), attr: { type: 'button' } }).addEventListener('click', () => {
				this.close();
				plugin.openAddMany(noted.map(({ item }) => item.type && item.id !== null ? `${named(item)} ${titleUrl(item.type, item.id)}`.trim() : named(item)).join('\n'));
			});
		}
	}

	// The search may have been changed since the title was chosen
	private settleNoted({ type, id }: Pick<SearchResult, 'type' | 'id'>): void {
		if (this.noted?.query === this.query) void this.plugin.noted.settle(this.noted.key, mediaKey(type, id));
	}

	private renderHandLink(parent: HTMLElement): void {
		if (this.pick || !this.plugin.shows('byHand')) return;
		parent.createEl('button', { cls: 'seen-and-noted-link seen-and-noted-by-hand', text: t('byHandLink'), attr: { type: 'button' } }).addEventListener('click', () => this.renderHand());
	}

	private renderHand(): void {
		this.request++;
		this.setTitle(t('byHand'));
		this.contentEl.empty();
		renderHandForm(this.contentEl, this.plugin, hasLink(this.query) ? '' : this.query, () => this.startsByHand ? this.close() : this.renderSearch(), () => this.close());
	}

	// Sure when a link gives the number of the title, not only its name
	private async find(text: string): Promise<{ results: SearchResult[]; isSure: boolean }> {
		if (!hasLink(text) && !this.isShared) return { results: await this.plugin.tmdb.search(text), isSure: false };
		const link = parseShared(text);
		const title = await this.plugin.tmdb.fromLink(link);
		if (title) return { results: [title], isSure: true };
		return { results: link.query ? await this.plugin.tmdb.search(link.query) : [], isSure: false };
	}

	private choose(result: SearchResult): void {
		const existing = this.plugin.library.find(result.type, result.id);
		if (!existing && !this.pick) return this.renderForm(result);
		this.close();
		if (existing && !this.pick) this.settleNoted(result);
		if (existing && !this.pick?.acceptsKnown) this.plugin.openSheet({ kind: 'media', path: existing.path });
		else this.pick?.onPick(result.id, result);
	}

	private renderResult(parent: HTMLElement, result: SearchResult): void {
		const existing = this.plugin.library.find(result.type, result.id);
		const holder = parent.createDiv({ cls: 'seen-and-noted-result-holder' });
		const row = holder.createEl('button', { cls: 'seen-and-noted-result' });
		renderPoster(row, result.posterPath && pictureUrl(result.posterPath, 'w185'), '');
		const text = row.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: result.title });
		const facts = text.createDiv({ cls: 'seen-and-noted-facts', text: [result.year, typeLabel(result), existing ? t('inLibrary') : ''].filter(Boolean).join(' · ') });
		text.createDiv({ cls: 'seen-and-noted-result-overview', text: result.overview });
		row.addEventListener('click', () => this.choose(result));
		if (existing || this.pick || !this.plugin.shows('quickAdd')) return;
		// The window stays open: several titles can be added in a row
		const later = quickAddButton(holder, this.plugin, result, () => {
			facts.setText([result.year, typeLabel(result), t('quickAdded')].filter(Boolean).join(' · '));
			this.settleNoted(result);
			row.focus();
			later.remove();
		});
		later.addClass('has-name');
		later.createSpan({ text: t('quickAddShort') });
		row.addEventListener('keydown', event => {
			if (event.key !== 'Enter' || !event.shiftKey) return;
			event.preventDefault();
			later.click();
		});
	}

	private renderForm(result: SearchResult): void {
		this.request++;
		this.setTitle(result.year ? `${result.title} (${result.year})` : result.title);
		this.contentEl.empty();
		renderAddForm(this.contentEl, this.plugin, result.type, choices => this.plugin.addTitle(result.type, result.id, choices), () => this.renderSearch(), () => {
			this.settleNoted(result);
			this.close();
		});
	}
}
