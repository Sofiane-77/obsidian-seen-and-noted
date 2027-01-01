import { ModuleModal } from '../../../core/modal';
import { Menu, setIcon, Setting } from 'obsidian';
import { menuStatuses, type Media } from '../domain/media';
import { statusLabel, t } from '../i18n';
import { writeField, type FieldValue, type OwnField } from '../domain/fields';
import { fieldLabel } from './fieldsModal';
import { renderControl } from './ownFields';
import type { ScreenModule } from '../module';
import { iconButton } from './components';
import { ListNameModal } from './listPicker';
import { ManyMoodsModal } from './moodModals';

// Several titles of the library, to change them together
export class SelectionBar {
	private readonly paths = new Set<string>();
	private last = '';
	isOn = false;

	// around: what the library shows, in its order
	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement, private readonly around: () => string[], private readonly onChange: () => void) {
		parent.addClass('seen-and-noted-selection');
		parent.hide();
	}

	has(path: string): boolean {
		return this.isOn && this.paths.has(path);
	}

	start(path = ''): void {
		this.isOn = true;
		if (path) this.paths.add(path);
		this.last = path;
		this.refresh();
		this.parent.querySelector('button')?.focus({ preventScroll: true });
	}

	stop(): void {
		if (!this.isOn) return;
		this.isOn = false;
		this.paths.clear();
		this.last = '';
		this.refresh();
	}

	// With Shift, all the ones since the last click
	toggle(path: string, isRange: boolean): void {
		const around = this.around();
		const [from, to] = [around.indexOf(this.last), around.indexOf(path)];
		if (isRange && from >= 0 && to >= 0) around.slice(Math.min(from, to), Math.max(from, to) + 1).forEach(other => this.paths.add(other));
		else if (!this.paths.delete(path)) this.paths.add(path);
		this.last = path;
		this.refresh();
	}

	private items(): Media[] {
		return this.plugin.library.all().filter(({ path }) => this.paths.has(path));
	}

	refresh(): void {
		const { parent, plugin } = this;
		if (this.isOn && !plugin.shows('selectMany')) return this.stop();
		// A note that was removed or renamed is no longer one of them
		const items = this.items();
		this.paths.clear();
		items.forEach(({ path }) => this.paths.add(path));
		const focused = parent.contains(parent.doc.activeElement) ? (parent.doc.activeElement as HTMLElement).dataset['action'] : undefined;
		parent.empty();
		parent.toggle(this.isOn);
		this.onChange();
		if (!this.isOn) return;
		const around = this.around();
		const shown = new Set(around);
		const away = items.filter(({ path }) => !shown.has(path)).length;
		const head = parent.createDiv({ cls: 'seen-and-noted-selection-head' });
		const count = head.createSpan({ attr: { 'aria-live': 'polite' } });
		count.createEl('strong', { text: items.length === 0 ? t('selectHelp') : t('selected', { count: items.length }) });
		if (away > 0) count.createSpan({ cls: 'seen-and-noted-muted', text: ` ${t('selectedAway', { count: away })}` });
		const hasAll = around.length > 0 && around.every(path => this.paths.has(path));
		const all = head.createEl('button', { cls: 'seen-and-noted-link', text: t(hasAll ? 'selectNone' : 'selectAll', { count: around.length }), attr: { type: 'button', 'data-action': 'all' } });
		all.addEventListener('click', () => {
			if (hasAll) this.paths.clear();
			else around.forEach(path => this.paths.add(path));
			this.refresh();
		});
		iconButton(head, 'x', t('selectStop'), () => this.stop()).dataset['action'] = 'stop';

		const actions = parent.createDiv({ cls: 'seen-and-noted-chips' });
		const add = (name: string, icon: string, text: string, help: string, onClick: (button: HTMLElement) => void) => {
			const button = actions.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button', 'data-action': name } });
			if (help !== text) button.setAttribute('aria-label', help);
			setIcon(button.createSpan(), icon);
			button.appendText(text);
			button.disabled = items.length === 0;
			button.addEventListener('click', () => onClick(button));
		};
		add('status', 'circle-check', t('status'), t('status'), button => this.chooseStatus(items, button));
		if (plugin.shows('heart')) {
			const isAll = items.length > 0 && items.every(({ isFavorite }) => isFavorite);
			add('heart', 'heart', t('favorites'), t(isAll ? 'favoriteRemove' : 'favoriteAdd'), () => {
				const changed = items.filter(({ isFavorite }) => isFavorite === isAll);
				void plugin.bulkRunner.changeMany(changed, count => t(isAll ? 'unlikedMany' : 'likedMany', { count }), media => plugin.titles.setFavorite(media, !isAll));
			});
		}
		if (plugin.shows('lists')) add('list', 'list-plus', t('listShort'), t('addToList'), () => new ManyToList(plugin, items).open());
		if (plugin.shows('ownFields') && plugin.settings.ownFields.length > 0) add('fields', 'text-cursor-input', t('fields'), t('fieldsMany'), () => new ManyFields(plugin, items).open());
		if (plugin.shows('moods')) add('moods', 'smile', t('moodShort'), t('moodsMany'), () => new ManyMoodsModal(plugin, items).open());
		if (plugin.shows('deleteTitle')) add('delete', 'trash-2', t('deleteTitle'), t('deleteTitle'), () => new DeleteMany(plugin, items).open());
		if (focused) parent.querySelector<HTMLElement>(`[data-action="${focused}"]`)?.focus({ preventScroll: true });
	}

	private chooseStatus(items: Media[], button: HTMLElement): void {
		const { plugin } = this;
		const menu = new Menu();
		// The ones made for shows only make sense for shows
		const like = items.find(({ type }) => type === 'Movie') ?? items[0];
		if (!like) return;
		const same = items.every(({ statusText }) => statusText === like.statusText) ? like.statusText : null;
		for (const status of menuStatuses(plugin.settings.hiddenStatuses, { type: like.type, statusText: same ?? 'Watchlist' })) {
			menu.addItem(item => item.setTitle(statusLabel(status) || '—').setChecked(status === same).onClick(() => {
				const statusFor = ({ type }: Media) => type === 'Series' && status === 'Watched' ? 'Complete' : status;
				// Many at once is a catch-up: today is not the day they were seen
				void plugin.bulkRunner.changeMany(items.filter(media => media.statusText !== statusFor(media)), count => `${t('count', { count })} · ${statusLabel(status)}`, media => plugin.titles.setStatus(media, statusFor(media), null));
			}));
		}
		const { left, bottom } = button.getBoundingClientRect();
		menu.showAtPosition({ x: left, y: bottom }, button.doc);
	}
}

class ManyFields extends ModuleModal {
	private field: OwnField;
	private value: FieldValue;

	constructor(private readonly plugin: ScreenModule, private readonly items: Media[]) {
		super(plugin);
		this.field = plugin.settings.ownFields[0] ?? { name: '', label: '', kind: 'text', options: [], type: '' };
		this.value = this.empty();
	}

	private empty = (): FieldValue => this.field.kind === 'yes' ? true : this.field.kind === 'list' ? [] : null;

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('fieldsMany'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin, field } = this;
		const { ownFields } = plugin.settings;
		const items = this.items.filter(({ type }) => field.type === '' || field.type === type);
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: `${t('selected', { count: items.length })} · ${t('fieldsManyHelp')}` });
		new Setting(contentEl).setName(t('fieldOne')).addDropdown(dropdown => {
			ownFields.forEach(one => { dropdown.addOption(one.name, fieldLabel(one)); });
			dropdown.setValue(field.name).onChange(name => {
				this.field = ownFields.find(one => one.name === name) ?? field;
				this.value = this.empty();
				this.render();
			});
		});
		renderControl(new Setting(contentEl).setName(t('fieldValue')), field, this.value, value => { this.value = value; });
		new Setting(contentEl).addButton(button => button.setButtonText(t('fieldApply')).setCta().setDisabled(items.length === 0).onClick(() => {
			this.close();
			const value = writeField(this.value);
			void plugin.bulkRunner.changeMany(items, count => `${t('count', { count })} · ${fieldLabel(field)}`, media => plugin.userFields.setField(media, field, value));
		}));
	}
}

class ManyToList extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly items: Media[]) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, items, plugin } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('addToList'));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('selected', { count: items.length }) });
		void plugin.lists.all().then(lists => {
			for (const { name, path, entries } of lists) {
				const known = new Set(entries.map(({ media }) => media?.path));
				const count = items.filter(media => !known.has(media.path)).length;
				new Setting(contentEl).setName(name).setDesc(t('count', { count: entries.length })).addButton(button => button.setButtonText(t(count === 0 ? 'inList' : 'addShort')).setDisabled(count === 0).onClick(() => void plugin.run(async () => {
					this.close();
					const added = await plugin.lists.addAll(path, items);
					const label = t('addedToList', { count: added.length, name });
					if (added.length > 0) plugin.changes.record(label, async () => { await plugin.lists.removeAll(path, added); return true; }, { always: true, name });
				})));
			}
			new Setting(contentEl).addButton(button => button.setButtonText(t('newList')).setCta().onClick(() => {
				this.close();
				new ListNameModal(plugin, null, path => void plugin.navigator.openList(path), items).open();
			}));
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

class DeleteMany extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly items: Media[]) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, items, plugin } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('deleteMany', { count: items.length }));
		contentEl.createEl('p', { text: t('deleteManyHelp') });
		new Setting(contentEl).addButton(button => button.setButtonText(t('stopEditing')).onClick(() => this.close())).addButton(button => button.setButtonText(t('deleteTitle')).setClass('mod-warning').onClick(() => {
			this.close();
			void plugin.bulkRunner.changeMany(items, count => t('deletedMany', { count }), media => plugin.titles.deleteTitle(media));
		}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
