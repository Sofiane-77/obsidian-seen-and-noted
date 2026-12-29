import { Modal, Notice, Setting } from 'obsidian';
import { outOf } from '../domain/rating';
import { newTitle } from '../domain/imports';
import { mediaKey, NEEDED_STATUSES, type MediaType } from '../domain/media';
import { notedKey } from '../domain/noted';
import { detailsTitle } from '../domain/properties';
import { parseSharedList, writeShared, type SharedItem, type SharedList } from '../domain/shareList';
import { ratingNumber, statusLabel, t } from '../i18n';
import { findOnTmdb, type ImportReport } from '../importer';
import type { TitleList } from '../lists';
import type SeenAndNotedPlugin from '../main';
import { runPool } from '../pool';
import { AddModal } from './addModal';
import { iconButton, typeLabel } from './components';

// The list as a text to send. Ratings and comments are left out unless asked for.
export class CopyListModal extends Modal {
	private hasRatings = false;
	private hasComments = false;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly list: TitleList) {
		super(plugin.app);
	}

	onOpen(): void {
		const { contentEl, list } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('shareList'));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('shareListHelp') });
		const area = createEl('textarea', { cls: 'seen-and-noted-share-text', attr: { readonly: '', rows: '10', 'aria-label': list.name } });
		const update = () => { area.value = this.text(); };
		if (list.entries.some(({ media }) => media?.rating)) {
			new Setting(contentEl).setName(t('shareRatings')).addToggle(toggle => toggle.onChange(value => { this.hasRatings = value; update(); }));
		}
		if (list.entries.some(({ comment }) => comment)) {
			new Setting(contentEl).setName(t('shareComments')).addToggle(toggle => toggle.onChange(value => { this.hasComments = value; update(); }));
		}
		contentEl.append(area);
		update();
		new Setting(contentEl).addButton(button => button.setButtonText(t('copyList')).setCta().onClick(() => void this.plugin.run(async () => {
			await navigator.clipboard.writeText(this.text());
			new Notice(t('listCopied'));
			this.close();
		})));
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private text(): string {
		const { entries, isRanked, name } = this.list;
		return writeShared({
			name, isRanked, items: entries.map(({ media, name: written, number, comment }) => {
				const dated = /^(.*\S) \((\d{4})\)$/.exec(written);
				return {
					title: media?.title ?? dated?.[1] ?? written,
					year: media ? String(media.year ?? '') : dated?.[2] ?? '',
					type: media?.type ?? number?.type ?? null,
					id: media?.tmdbId ?? number?.id ?? null,
					comment: [this.hasRatings && media?.rating ? `${ratingNumber(media.rating)}/${outOf()}` : '', this.hasComments ? comment : ''].filter(Boolean).join(' · '),
				};
			}),
		});
	}
}

// The text of someone else becomes a list. The titles are added to the library only when asked for.
const named = (title: string, year: string) => year && title ? `${title} (${year})` : title;

type Target = 'list' | 'add';

// Several titles at once, from any text: to make a list or only to add them
export class PasteListModal extends Modal {
	private isClosed = false;
	// What TMDB calls the titles found by their name, to check them before adding
	private readonly found = new Map<SharedItem, string>();
	private readonly keys = new Map<SharedItem, string>();

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly onDone: (path: string) => void, private target: Target = 'list', private readonly text = '') {
		super(plugin.app);
	}

	onOpen(): void {
		const { contentEl } = this;
		const isAdding = this.target === 'add';
		const title = t(isAdding ? 'addMany' : 'pasteList');
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(title);
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t(isAdding ? 'addManyHelp' : 'pasteListHelp') });
		const area = contentEl.createEl('textarea', { cls: 'seen-and-noted-share-text', attr: { rows: '10', placeholder: t(isAdding ? 'addManyExample' : 'pasteListExample'), 'aria-label': title } });
		area.value = this.text;
		new Setting(contentEl).addButton(button => button.setButtonText(t('continue')).setCta().onClick(() => {
			const list = parseSharedList(area.value, isAdding);
			if (list.items.length === 0) return void new Notice(t('pasteNothing'));
			void this.identify(list);
		}));
		area.focus();
	}

	onClose(): void {
		this.isClosed = true;
		this.contentEl.empty();
	}

	// The titles without a TMDB address are looked for by name. Only a sure match is kept.
	private async identify(list: SharedList): Promise<void> {
		// A link alone has no name to show
		const unknown = list.items.filter(({ id, title }) => id === null || (this.target === 'add' && !title));
		let problem: unknown = null;
		// As they are in a note, before TMDB names them
		for (const item of list.items) this.keys.set(item, notedKey(item));
		if (unknown.length > 0) {
			this.contentEl.empty();
			const message = this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('searching') });
			let done = 0;
			const { failed } = await runPool(unknown, 4, async item => {
				const title = newTitle({ title: item.title, year: Number(item.year) || null });
				// Written in the language of the user, or in English
				const found = item.type && item.id !== null ? { type: item.type, id: item.id }
					: await findOnTmdb(this.plugin, { ...title, language: this.plugin.language() }) ?? await findOnTmdb(this.plugin, title);
				if (found) Object.assign(item, found);
				// Read again when the title is added, from memory
				if (found && this.target === 'add') await this.nameFound(item, found).catch(() => { /* The words of the user are enough */ });
				message.setText(t('progress', { done: ++done, total: unknown.length }));
			}, () => this.isClosed);
			problem = failed[0]?.error ?? null;
		}
		if (!this.isClosed) this.renderCheck(list, problem);
	}

	private async nameFound(item: SharedItem, { type, id }: { type: MediaType; id: number }): Promise<void> {
		const known = this.plugin.library.find(type, id);
		if (known) return void this.found.set(item, named(known.title, String(known.year ?? '')));
		const details = await this.plugin.tmdb.details(type, id);
		this.found.set(item, named(detailsTitle(details), (details.release_date || details.first_air_date || '').slice(0, 4)));
	}

	private renderCheck(list: SharedList, problem: unknown): void {
		const { contentEl, plugin } = this;
		contentEl.empty();
		let { name, isRanked } = list;
		let isAdding = false;
		let status = 'Watchlist';
		const isKnown = ({ type, id }: SharedItem) => type !== null && id !== null && plugin.library.find(type, id) !== undefined;
		const countMissing = () => new Set(list.items.flatMap(item => item.type && item.id !== null && !isKnown(item) ? mediaKey(item.type, item.id) : [])).size;

		// Without one of the two features, there is nothing to choose
		if (plugin.shows('shareLists') && plugin.shows('addMany')) {
			new Setting(contentEl).setName(t('pasteTarget')).addDropdown(dropdown => dropdown.addOption('add', t('pasteTarget.add')).addOption('list', t('pasteTarget.list'))
				.setValue(this.target).onChange(value => { this.target = value as Target; render(); }));
		}
		const options = contentEl.createDiv();
		if (problem) contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: plugin.describeError(problem) });
		const rows = contentEl.createDiv({ cls: 'seen-and-noted-list-rows' });
		const end = contentEl.createDiv();

		const renderOptions = () => {
			options.empty();
			const missing = countMissing();
			if (this.target === 'add') {
				if (missing > 0) new Setting(options).setName(t('status')).setDesc(t('addManyStatusHelp')).addDropdown(dropdown => {
					Array.from(NEEDED_STATUSES).reverse().forEach(value => { dropdown.addOption(value, statusLabel(value)); });
					dropdown.setValue(status).onChange(value => { status = value; });
				});
				return;
			}
			new Setting(options).setName(t('listName')).addText(text => text.setValue(name).setPlaceholder(t('listExample')).onChange(value => name = value));
			new Setting(options).setName(t('ranked')).setDesc(t('rankedDescription')).addToggle(toggle => toggle.setValue(isRanked).onChange(value => isRanked = value));
			if (missing > 0) new Setting(options).setName(t('pasteAdd', { count: missing })).setDesc(t('pasteAddHelp')).addToggle(toggle => toggle.setValue(isAdding).onChange(value => isAdding = value));
		};
		const renderRow = (item: SharedItem, i: number) => {
			const row = rows.createDiv({ cls: 'seen-and-noted-list-row seen-and-noted-paste-row' });
			if (this.target === 'list') row.createSpan({ cls: 'seen-and-noted-rank', text: String(i + 1) });
			const text = row.createDiv({ cls: 'seen-and-noted-result-text' });
			const label = this.found.get(item) ?? (named(item.title, item.year) || t('untitled'));
			text.createDiv({ cls: 'seen-and-noted-card-title', text: label });
			const state = item.id === null ? 'pasteNoMatch' : isKnown(item) ? 'inLibrary' : this.target === 'add' ? null : 'notInLibrary';
			text.createDiv({ cls: 'seen-and-noted-facts', text: [item.type && item.id !== null ? typeLabel({ type: item.type }) : '', state && t(state), this.target === 'list' ? item.comment : ''].filter(Boolean).join(' · ') });
			const actions = row.createDiv({ cls: 'seen-and-noted-list-state' });
			const choose = () => new AddModal(plugin, item.title, { type: null, acceptsKnown: true, onPick: (id, { type, title, year }) => {
				this.found.delete(item);
				Object.assign(item, { id, type, title, year });
				render();
			} }).open();
			if (item.id === null) actions.createEl('button', { text: t('pasteChoose'), attr: { type: 'button', 'aria-label': `${t('pasteChoose')} ${label}` } }).addEventListener('click', choose);
			else iconButton(actions, 'replace', t('pasteOther', { title: label }), choose);
			iconButton(actions, 'x', t('pasteRemove', { title: label }), () => {
				list.items.splice(i, 1);
				render();
				// The next one takes its place
				(rows.children[Math.min(i, rows.children.length - 1)]?.querySelector<HTMLElement>('button:last-of-type') ?? end.querySelector('button'))?.focus();
			});
		};
		const render = () => {
			const isList = this.target === 'list';
			this.setTitle(t(isList ? 'pasteList' : 'addMany'));
			renderOptions();
			rows.empty();
			list.items.forEach(renderRow);
			end.empty();
			const missing = countMissing();
			const left = list.items.some(({ id }) => id === null) ? t(isList ? 'pasteUnknown' : 'addManyUnknown') : !isList && missing === 0 ? t('addManyNone') : '';
			const action = new Setting(end).setDesc(left);
			if (isList || missing > 0) action.addButton(button => button.setButtonText(isList ? t('createList') : t('addManyButton', { count: missing })).setCta()
				.setDisabled(list.items.length === 0).onClick(() => {
					button.setDisabled(true);
					void plugin.run(() => isList ? this.create({ name, isRanked, items: list.items }, isAdding) : this.add(list.items, status)).then(() => { button.setDisabled(false); });
				}));
		};
		render();
	}

	// Null: something else is running, or everything stopped
	private async addMissing(items: SharedItem[], status: string): Promise<{ count: number; report: ImportReport | null }> {
		const missing = items.flatMap(({ type, id, title }) => type && id !== null && !this.plugin.library.find(type, id) ? newTitle({ type, tmdbId: id, title, status }) : []);
		return { count: missing.length, report: missing.length > 0 ? await this.plugin.importTitles(missing) : null };
	}

	// Those already there are not touched
	private async add(items: SharedItem[], status: string): Promise<void> {
		const { report } = await this.addMissing(items, status);
		if (!report) return;
		for (const item of items) {
			if (!item.type || item.id === null) continue;
			const title = mediaKey(item.type, item.id);
			if (this.plugin.library.find(item.type, item.id) || report.paths.has(title)) await this.plugin.noted.settle(this.keys.get(item) ?? '', title);
		}
		const failed = report.failed.length + report.notFound.length;
		new Notice([t('addManyDone', { count: report.created }), failed > 0 ? t('addManyFailed', { count: failed }) : t('addManyUndo', { command: t('undo') })].join(' '), 10_000);
		// What is left can be tried again
		if (failed === 0 && !report.isStopped) this.close();
	}

	private async create({ name, isRanked, items }: SharedList, isAdding: boolean): Promise<void> {
		const { library, lists } = this.plugin;
		// Before anything is added
		lists.checkName(name);
		const { count, report } = await this.addMissing(isAdding ? items : [], 'Watchlist');
		// The list can still be made after
		if (count > 0 && !report) return;
		const path = await lists.createShared(name, isRanked, items.map(item => ({
			...item, media: item.type && item.id !== null ? library.find(item.type, item.id) ?? report?.paths.get(mediaKey(item.type, item.id)) ?? null : null,
		})));
		const notAdded = (report?.failed.length ?? 0) + (report?.notFound.length ?? 0);
		new Notice(notAdded > 0 ? t('pasteNotAdded', { count: notAdded }) : t('pasteDone', { name }));
		this.close();
		this.onDone(path);
	}
}
