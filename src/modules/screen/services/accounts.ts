import { Notice } from 'obsidian';
import { shortList } from '../domain/text';
import { t } from '../i18n';
import { CLIENT_IDS, type AccountId, type AccountStore } from '../providers/account';
import { isAccount, SERVICES, SERVICE_NAMES, type Service } from './autoSync';
import type { Outgoing } from '../domain/remote';
import { PlayerError, type Pairing } from '../providers/pairing';
import { itemOf, pageUrl, type HomeTitle } from '../domain/jellyfin';
import type { ScreenModule } from '../module';

// The services the user is connected to: connecting, leaving and sending to them
export class Accounts {
	constructor(private readonly plugin: ScreenModule) {}

	async connectJellyfin(address: string, name: string, password: string): Promise<void> {
		const { account, token } = await this.plugin.jellyfin.connect(address, name, password);
		this.plugin.settings.jellyfin = account;
		this.plugin.settings.jellyfinToken = token;
		this.plugin.jellyfin.forget();
		await this.plugin.autoSync.forget('jellyfin');
		await this.plugin.saveSettings();
	}

	async disconnectJellyfin(): Promise<void> {
		const goodbye = this.plugin.jellyfin.disconnect();
		this.plugin.settings.jellyfin = null;
		this.plugin.settings.jellyfinToken = '';
		this.plugin.settings.jellyfinTonight = false;
		await this.plugin.saveSettings();
		await goodbye;
	}

	usesJellyfin(): boolean {
		return this.uses('jellyfin');
	}

	uses(service: Service): boolean {
		return this.plugin.shows(service) && this.plugin[service].isConnected();
	}

	connected(): Service[] {
		return SERVICE_NAMES.filter(service => this.uses(service));
	}

	// The access is kept as soon as the code is accepted
	async pair(player: Exclude<Service, 'jellyfin'>): Promise<Pairing<true>> {
		const keep = async () => {
			await this.plugin.autoSync.forget(player);
			await this.plugin.saveSettings();
			return true as const;
		};
		if (isAccount(player)) {
			const pairing = await this.plugin[player].pair();
			return Object.assign(pairing, { check: this.kept(pairing, async session => {
				this.plugin.settings[`${player}Token`] = JSON.stringify(session);
				await this.plugin.sender.forget(player);
				await keep();
			}) });
		}
		if (player === 'stremio') {
			const pairing = await this.plugin.stremio.pair();
			return { ...pairing, check: async () => {
				const token = await pairing.check();
				if (!token) return null;
				this.plugin.settings.stremioToken = token;
				return keep();
			} };
		}
		const pairing = await this.plugin.nuvio.pair();
		return { ...pairing, check: async () => {
			const accepted = await pairing.check();
			if (!accepted) return null;
			this.plugin.settings.nuvio = accepted.account;
			this.plugin.settings.nuvioToken = JSON.stringify(accepted.session);
			return keep();
		} };
	}

	private kept<T>(pairing: Pairing<T>, keep: (accepted: T) => Promise<void>): () => Promise<true | null> {
		const check = pairing.check.bind(pairing);
		return async () => {
			const accepted = await check();
			if (!accepted) return null;
			await keep(accepted);
			return true;
		};
	}

	accountStore(service: AccountId): AccountStore {
		return {
			clientId: () => this.plugin.settings.accountIds[service]?.trim() || CLIENT_IDS[service],
			token: () => this.plugin.settings[`${service}Token`],
			keep: async token => {
				this.plugin.settings[`${service}Token`] = token;
				await this.plugin.keepSettings();
			},
		};
	}

	needsAppId(service: Service): boolean {
		return isAccount(service) && !this.accountStore(service).clientId();
	}

	async sendTo(service: AccountId, items: Outgoing[]): Promise<void> {
		const report = await this.plugin.bulkRunner.exclusive(progress => this.plugin.sender.send(service, items, progress));
		if (!report) return;
		const { sent, unknown } = report;
		new Notice([t('sent', { count: sent, name: SERVICES[service] }), unknown.length > 0 ? t('sentUnknown', { count: unknown.length, titles: shortList(unknown) }) : ''].filter(Boolean).join('\n'), unknown.length > 0 ? 12_000 : undefined);
	}

	// Too much at once to leave without the user
	announceSending(service: AccountId, count: number): void {
		const notice = this.plugin.keep(new Notice(createFragment(fragment => {
			fragment.createDiv({ text: t('sendWaiting', { count, name: SERVICES[service] }) });
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('see'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				this.plugin.navigator.openSend(service);
			});
		}), 20_000));
	}

	// Said once until Obsidian is opened again
	private readonly toldLost = new Set<string>();

	// In the background, only what the user can do something about is said, once
	tellLost(error: unknown): void {
		if (!(error instanceof PlayerError) || !['expired', 'full'].includes(error.code)) return console.warn('Seen & Noted: not sent', error);
		this.sayOnce(this.plugin.describeError(error));
	}

	// An access taken back is said once
	sayOnce(text: string): void {
		if (this.toldLost.has(text)) return;
		this.toldLost.add(text);
		new Notice(text, 10_000);
	}

	async disconnect(service: Service): Promise<void> {
		if (service === 'jellyfin') return this.disconnectJellyfin();
		if (isAccount(service)) {
			await this.plugin[service].disconnect();
			this.plugin.settings[`${service}Token`] = '';
			this.plugin.settings.autoSend = this.plugin.settings.autoSend.filter(name => name !== service);
			await this.plugin.saveSettings();
			await this.plugin.sender.forget(service);
			return this.plugin.autoSync.forget(service);
		}
		const goodbye = service === 'nuvio' ? this.plugin.nuvio.disconnect() : null;
		if (service === 'nuvio') Object.assign(this.plugin.settings, { nuvio: null, nuvioToken: '' });
		else this.plugin.settings.stremioToken = '';
		await this.plugin.saveSettings();
		await goodbye;
	}

	// Its page on the server of the user, when it is there
	async jellyfinPage(title: HomeTitle): Promise<string | null> {
		const { jellyfin } = this.plugin.settings;
		if (!this.usesJellyfin() || !jellyfin) return null;
		const id = itemOf(await this.plugin.jellyfin.titles(), title);
		return id === undefined ? null : pageUrl(jellyfin, id);
	}
}
