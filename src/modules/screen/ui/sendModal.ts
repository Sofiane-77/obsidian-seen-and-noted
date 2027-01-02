import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import type { AccountId } from '../providers/account';
import { SERVICES } from '../services/autoSync';
import { countOf, remoteKey, type LocalTitle, type Outgoing, type ViewingDoubt } from '../domain/remote';
import { formatDate, formatRating, statusLabel, t } from '../i18n';
import type { ScreenModule } from '../module';

const SHOWN = 100;

// What is about to leave for an account, before it leaves
export class SendModal extends ModuleModal {
	private isOpen = false;
	private reading = 0;
	private doubts: { title: LocalTitle; doubts: ViewingDoubt[] }[] = [];
	// The ones the user says were seen once more
	private readonly seenAgain = new Set<string>();
	private isDoubtOpen = false;

	constructor(private readonly plugin: ScreenModule, private readonly service: AccountId, private readonly onDone: () => void = () => {}) {
		super(plugin);
	}

	onOpen(): void {
		this.isOpen = true;
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('sendTitle', { name: SERVICES[this.service] }));
		void this.look();
	}

	onClose(): void {
		this.isOpen = false;
		this.contentEl.empty();
		this.onDone();
	}

	private async look(): Promise<void> {
		const { contentEl, plugin, service } = this;
		const reading = ++this.reading;
		const isCurrent = () => this.isOpen && reading === this.reading;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('sendReading', { name: SERVICES[service] }), attr: { role: 'status' } });
		try {
			const items = await plugin.sender.plan(service, { update: () => {}, isCancelled: () => !isCurrent() }, { seenAgain: this.seenAgain });
			this.doubts = await plugin.sender.doubts(service);
			if (items && isCurrent()) this.render(items);
		} catch (error) {
			if (!isCurrent()) return;
			contentEl.empty();
			contentEl.createDiv({ cls: 'seen-and-noted-problem', text: plugin.describeError(error), attr: { role: 'alert' } });
			contentEl.createEl('button', { text: t('tryAgain'), attr: { type: 'button' } }).addEventListener('click', () => void this.look());
		}
	}

	// Another day than the one there: corrected, or seen once more
	private renderDoubts(): void {
		const { contentEl, doubts, service } = this;
		if (doubts.length === 0) return;
		const name = SERVICES[service];
		const details = contentEl.createEl('details', { cls: 'seen-and-noted-sending seen-and-noted-doubts' });
		details.open = this.isDoubtOpen;
		details.addEventListener('toggle', () => { this.isDoubtOpen = details.open; });
		details.createEl('summary', { text: t('sendDoubts', { count: doubts.length, name }) });
		details.createEl('p', { cls: 'seen-and-noted-muted', text: t('sendDoubtsHelp', { name }) });
		for (const { title, doubts: days } of doubts.slice(0, SHOWN)) {
			const key = remoteKey(title);
			const lines = days.slice(0, 3).map(({ season, number, day, there }) => `${season === undefined ? '' : `S${season}E${number} · `}${t('sendDoubt', { day: formatDate(day), there: there ? formatDate(there) : t('sendDoubtUndated'), name })}`);
			const more = days.length - lines.length;
			new Setting(details).setName(title.title).setDesc([...lines, more > 0 ? t('sendMore', { count: more }) : ''].filter(Boolean).join('\n')).setClass('seen-and-noted-doubt').addToggle(toggle => toggle.setTooltip(t('sendSeenAgain')).setValue(this.seenAgain.has(key)).onChange(value => {
				if (value) this.seenAgain.add(key);
				else this.seenAgain.delete(key);
				void this.look();
			}));
		}
		if (doubts.length > SHOWN) details.createEl('p', { cls: 'seen-and-noted-muted', text: t('sendMore', { count: doubts.length - SHOWN }) });
	}

	private render(items: Outgoing[]): void {
		const { contentEl, plugin, service } = this;
		const name = SERVICES[service];
		contentEl.empty();
		const count = countOf(items);
		if (items.length === 0) contentEl.createEl('p', { text: t('sendNothing', { name }) });
		else {
			contentEl.createEl('p', { text: t('sendCount', { count: items.length, name }) });
			const pills = contentEl.createDiv({ cls: 'seen-and-noted-pills' });
			(['movies', 'episodes', 'ratings', 'statuses'] as const).forEach(part => { if (count[part] > 0) pills.createSpan({ text: t(`send.${part}`, { count: count[part] }) }); });
			const details = contentEl.createEl('details', { cls: 'seen-and-noted-sending' });
			details.createEl('summary', { text: t('sendSee') });
			const list = details.createEl('ul');
			for (const item of items.slice(0, SHOWN)) {
				const said = [
					item.days.length > 0 || item.isUndated ? t('send.movies', { count: Math.max(1, item.days.length) }) : '', item.episodes.length > 0 ? t('send.episodes', { count: item.episodes.length }) : '',
					item.rating === null ? '' : formatRating(item.rating / 2), item.parts?.length ? t('send.parts', { count: item.parts.length }) : '', item.status ? statusLabel(item.status) : '',
				];
				list.createEl('li', { text: `${item.title.title} · ${said.filter(Boolean).join(' · ')}` });
			}
			if (items.length > SHOWN) list.createEl('li', { cls: 'seen-and-noted-muted', text: t('sendMore', { count: items.length - SHOWN }) });
		}
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t(service === 'mal' || service === 'anilist' ? 'sendSafeAnime' : 'sendSafe', { name }) });

		this.renderDoubts();

		const { settings } = plugin;
		for (const part of ['viewings', 'ratings', 'statuses'] as const) new Setting(contentEl).setName(t(`sendPart.${part}`)).setClass('seen-and-noted-send-part').addToggle(toggle => toggle.setValue(settings.sendParts[part]).onChange(value => {
			settings.sendParts = { ...settings.sendParts, [part]: value };
			void plugin.keepSettings().then(() => this.look());
		}));
		new Setting(contentEl).setName(t('autoSend')).setDesc(t('autoSendDescription', { name })).addToggle(toggle => toggle.setValue(settings.autoSend.includes(service)).onChange(value => {
			settings.autoSend = [...settings.autoSend.filter(other => other !== service), ...(value ? [service] : [])];
			void plugin.keepSettings();
		}));
		if (items.length === 0) return;
		const button = contentEl.createDiv({ cls: 'modal-button-container' }).createEl('button', { cls: 'mod-cta', text: t('sendNow', { count: items.length }), attr: { type: 'button' } });
		button.addEventListener('click', () => {
			this.close();
			void plugin.accounts.sendTo(service, items);
		});
	}
}
