import { ModuleModal } from '../../../core/modal';
import { Notice, normalizePath, Setting, type ButtonComponent } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { sanitizeFileName } from '../domain/filename';
import type { FriendList } from '../domain/together';
import { readText, type Friend } from '../services/friends';
import { formatDate, t } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';

const summary = ({ watchlist, seen, updated }: FriendList) => [t('friendWants', { count: watchlist.length }), t('friendSeen', { count: seen.length }), updated ? t('friendUpdated', { date: formatDate(updated) }) : ''].filter(Boolean).join(' · ');

// The people to watch with
export class FriendsModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly onDone: () => void) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('together'));
		void this.render();
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone();
	}

	private async render(): Promise<void> {
		const { contentEl, plugin } = this;
		const friends = await plugin.friends.all();
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('togetherHelp') });
		for (const friend of friends) {
			new Setting(contentEl).setName(friend.name).setDesc(summary(friend))
				.addButton(button => button.setButtonText(t('friendUpdate')).onClick(() => this.receive(friend)))
				.addExtraButton(button => button.setIcon('trash-2').setTooltip(t('friendRemove', { name: friend.name })).onClick(() => void plugin.run(async () => {
					await plugin.friends.remove(friend.path);
					plugin.company.watchWith(friend.path, false);
					new Notice(t('friendRemoved', { name: friend.name }));
					// Obsidian tells it a little later
					window.setTimeout(() => void this.render(), 100);
				})));
		}
		new Setting(contentEl).setName(t('friendAdd')).setDesc(t('friendAddHelp')).addButton(button => {
			button.setButtonText(t('friendAddButton')).onClick(() => this.receive(null));
			if (friends.length === 0) button.setCta();
		});
		new Setting(contentEl).setName(t('friendSend')).setDesc(t('friendSendHelp')).addButton(button => button.setButtonText(t('friendSendButton')).onClick(() => new SendModal(plugin).open()));
	}

	private receive(friend: Friend | null): void {
		new ReceiveModal(this.plugin, friend, path => {
			if (!friend) this.plugin.company.watchWith(path, true);
			// The new note is known a little later
			window.setTimeout(() => void this.render(), 300);
		}).open();
	}
}

// What the user sends. They see all of it before, and can take lines out.
class SendModal extends ModuleModal {
	private hasSeen = true;
	private hasRatings = true;

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('friendSend'));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('friendSendText') });
		const area = createEl('textarea', { cls: 'seen-and-noted-share-text', attr: { rows: '9', spellcheck: 'false', 'aria-label': t('friendSend') } });
		const update = () => void plugin.friends.mine({ name: settings.myName, hasSeen: this.hasSeen, hasRatings: this.hasRatings && plugin.shows('ratings') }).then(text => { area.value = text; });
		new Setting(contentEl).setName(t('myName')).setDesc(t('myNameHelp')).addText(input => input.setValue(settings.myName).onChange(value => {
			settings.myName = value.trim();
			void plugin.keepSettings();
			update();
		}));
		new Setting(contentEl).setName(t('friendSendSeen')).setDesc(t('friendSendSeenHelp')).addToggle(toggle => toggle.setValue(true).onChange(value => {
			this.hasSeen = value;
			ratings.settingEl.toggle(value && plugin.shows('ratings'));
			update();
		}));
		const ratings = new Setting(contentEl).setName(t('friendSendRatings')).setDesc(t('friendSendRatingsHelp')).addToggle(toggle => toggle.setValue(true).onChange(value => { this.hasRatings = value; update(); }));
		ratings.settingEl.toggle(plugin.shows('ratings'));
		contentEl.append(area);
		update();
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('friendFile')).onClick(() => void plugin.run(async () => {
				const folder = normalizePath(`${settings.folder || '/'}/Export`);
				await plugin.library.notes.ensureFolder(folder);
				const name = sanitizeFileName(`Seen and Noted ${settings.myName} ${toLocalDate(new Date())}`.replace(/\s+/g, ' '));
				// Not a note: it would be one of the people to watch with
				const path = `${folder}/${name}.txt`;
				await this.app.vault.adapter.write(path, area.value);
				new Notice(t('friendFileDone', { path }), 10_000);
			})))
			.addButton(button => button.setButtonText(t('copyList')).setCta().onClick(() => void plugin.run(async () => {
				await navigator.clipboard.writeText(area.value);
				new Notice(t('friendCopied'));
				this.close();
			})));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

// A text or a file someone sent
class ReceiveModal extends ModuleModal {
	private isClosed = false;

	constructor(private readonly plugin: ScreenModule, private readonly friend: Friend | null, private readonly onSaved: (path: string) => void) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, friend } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(friend ? t('friendUpdateTitle', { name: friend.name }) : t('friendAdd'));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('friendReceiveHelp') });
		const file = contentEl.createEl('input', { type: 'file', attr: { accept: '.txt,.md', 'aria-label': t('friendChooseFile') } });
		file.addClass('is-hidden');
		new Setting(contentEl).setName(t('friendChooseFile')).addButton(button => button.setButtonText(t('chooseFiles')).onClick(() => file.click()));
		const area = contentEl.createEl('textarea', { cls: 'seen-and-noted-share-text', attr: { rows: '7', placeholder: t('friendPaste'), spellcheck: 'false', 'aria-label': t('friendPaste') } });
		let name = friend?.name ?? '';
		let isNameTyped = friend !== null;
		let found: FriendList | null = null;
		let save: ButtonComponent | null = null;
		const status = contentEl.createEl('p', { cls: 'seen-and-noted-muted', attr: { role: 'status' } });
		const check = () => { save?.setDisabled(!found || found.watchlist.length + found.seen.length === 0 || name.trim() === ''); };
		const nameSetting = new Setting(contentEl).setName(t('friendName')).setDesc(t('friendNameHelp')).addText(input => {
			input.setValue(name).onChange(value => { name = value; isNameTyped = true; check(); });
			const read = () => {
				found = area.value.trim() ? readText(area.value) : null;
				if (found?.name && !isNameTyped) input.setValue(name = found.name);
				status.setText(!found ? '' : found.watchlist.length + found.seen.length > 0 ? summary({ ...found, updated: '' }) : t('pasteNothing'));
				check();
			};
			area.addEventListener('input', read);
			file.addEventListener('change', () => void file.files?.[0]?.text().then(text => { area.value = text; read(); }));
		});
		nameSetting.settingEl.toggle(friend === null);
		buttonLine(contentEl).addButton(button => {
			save = button.setButtonText(t('ownStatusSave')).setCta().setDisabled(true).onClick(() => void this.plugin.run(async () => {
				if (!found) return;
				button.setDisabled(true);
				await this.plugin.friends.identify(found, (done, total) => status.setText(t('progress', { done, total })), () => this.isClosed);
				if (this.isClosed) return;
				const path = await this.plugin.friends.save({ ...found, name: name.trim() }, friend?.path ?? null);
				this.close();
				this.onSaved(path);
			}));
		});
	}

	onClose(): void {
		this.isClosed = true;
		this.contentEl.empty();
	}
}
