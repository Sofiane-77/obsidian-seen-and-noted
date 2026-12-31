import { ModuleModal } from '../../../core/modal';
import { Notice } from 'obsidian';
import { APP_PAGES } from '../providers/account';
import { isAccount, SERVICES, type Service } from '../services/autoSync';
import { ANILIST_REDIRECT } from '../providers/anilist';
import { MAL_REDIRECT } from '../providers/mal';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { PlayerError, type Pairing } from '../providers/pairing';

export type Player = Exclude<Service, 'jellyfin'>;

// The code is accepted on the site of the app, then this place notices it by itself
export function renderCodeLogin(parent: HTMLElement, plugin: ScreenModule, player: Player, onDone: () => void, message = ''): void {
	const name = SERVICES[player];
	parent.empty();
	if (isAccount(player) && plugin.accounts.needsAppId(player)) return renderAppId(parent, plugin, player, onDone);
	const place = parent.createDiv({ cls: 'seen-and-noted-pairing' });
	const button = place.createEl('button', { cls: 'mod-cta', text: t('playerConnect', { name }), attr: { type: 'button' } });
	const problem = place.createDiv({ cls: 'seen-and-noted-problem', text: message, attr: { role: 'alert' } });
	place.createEl('p', { cls: 'seen-and-noted-muted', text: t(player === 'mal' ? 'playerLinkHelp' : player === 'anilist' ? 'playerPasteHelp' : 'playerCodeHelp', { name }) });
	// Their own number, to correct it
	if (isAccount(player) && plugin.settings.accountIds[player]) place.createEl('button', { cls: 'seen-and-noted-link', text: t('appIdChange'), attr: { type: 'button' } }).addEventListener('click', () => renderAppId(parent, plugin, player, onDone));

	button.addEventListener('click', () => {
		button.disabled = true;
		problem.empty();
		void (async () => {
			try {
				const pairing = await plugin.accounts.pair(player);
				if (!place.isConnected) return;
				place.empty();
				place.createEl('p', { text: t(pairing.paste ? 'playerPaste' : pairing.code ? 'playerCode' : 'playerLink', { name }) });
				if (pairing.code) place.createEl('strong', { cls: 'seen-and-noted-pairing-code', text: pairing.code });
				const open = place.createEl('button', { cls: 'mod-cta', text: t('playerOpen', { name }), attr: { type: 'button' } });
				open.addEventListener('click', () => window.open(pairing.link));
				if (pairing.paste) return renderPaste(place, plugin, pairing, pairing.paste, onDone);
				place.createEl('p', { cls: 'seen-and-noted-muted', text: t('playerWaiting'), attr: { role: 'status' } });
				open.focus();
				const { ownerDocument: page } = place;
				while (place.isConnected) {
					if (await pairing.check()) break;
					// Back from the site: no need to wait for the end of the pause
					await new Promise<void>(resolve => {
						const end = () => { window.clearTimeout(timer); page.removeEventListener('visibilitychange', end); resolve(); };
						const timer = window.setTimeout(end, pairing.interval);
						page.addEventListener('visibilitychange', end);
					});
				}
				if (place.isConnected) onDone();
			} catch (error) {
				if (!place.isConnected) return;
				// Refused before being connected: there is nothing to disconnect
				const shown = error instanceof PlayerError && error.code === 'expired' ? new PlayerError('unavailable', error.player) : error;
				renderCodeLogin(parent, plugin, player, onDone, plugin.describeError(shown));
			}
		})();
	});
	button.focus();
}

// The site shows a long code: it is brought back here by hand
function renderPaste(place: HTMLElement, plugin: ScreenModule, pairing: Pairing<true>, paste: (text: string) => boolean, onDone: () => void): void {
	const form = place.createEl('form', { cls: 'seen-and-noted-account' });
	const input = form.createEl('input', { type: 'password', attr: { placeholder: t('playerPasteHere'), 'aria-label': t('playerPasteHere'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' } });
	const button = form.createEl('button', { text: t('continue'), attr: { type: 'submit' } });
	const problem = place.createDiv({ cls: 'seen-and-noted-problem', attr: { role: 'alert' } });
	form.addEventListener('submit', event => {
		event.preventDefault();
		if (button.disabled) return;
		problem.empty();
		if (!input.value.trim()) return input.focus();
		if (!paste(input.value)) return problem.setText(t('playerPasteWrong'));
		button.disabled = true;
		void pairing.check().then(isAccepted => { if (isAccepted && place.isConnected) onDone(); }).catch((error: unknown) => {
			problem.setText(error instanceof PlayerError && error.code === 'refused' ? t('playerPasteWrong') : plugin.describeError(error));
		}).finally(() => { button.disabled = false; });
	});
	place.querySelector('button')?.focus();
}

// These sites give a number to each app. Until Seen & Noted has its own there, the user makes one: it is free and takes a minute.
function renderAppId(parent: HTMLElement, plugin: ScreenModule, player: keyof typeof APP_PAGES, onDone: () => void): void {
	const name = SERVICES[player];
	parent.empty();
	const form = parent.createEl('form', { cls: 'seen-and-noted-app-id' });
	form.createEl('p', { text: t('appIdHelp', { name }) });
	const steps = form.createEl('ol');
	steps.createEl('li').createEl('a', { text: t('appIdOpen', { name }), href: APP_PAGES[player] });
	const redirect = player === 'mal' ? MAL_REDIRECT : player === 'anilist' ? ANILIST_REDIRECT : 'https://github.com/Sofiane-77/obsidian-seen-and-noted';
	steps.createEl('li', { text: t(`appId.${player}`) });
	if (player !== 'simkl') steps.createEl('li', { text: `${t('appIdRedirect')} ` }).createEl('code', { text: redirect });
	steps.createEl('li', { text: t('appIdPaste') });
	const line = form.createDiv({ cls: 'seen-and-noted-account' });
	const input = line.createEl('input', { type: 'text', value: plugin.settings.accountIds[player], attr: { placeholder: 'Client ID', 'aria-label': 'Client ID', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' } });
	line.createEl('button', { cls: 'mod-cta', text: t('continue'), attr: { type: 'submit' } });
	const problem = form.createDiv({ cls: 'seen-and-noted-problem', attr: { role: 'alert' } });
	form.addEventListener('submit', event => {
		event.preventDefault();
		const id = input.value.trim();
		if (!id) return input.focus();
		// The secret is just below it on the page
		if (player === 'anilist' && !/^\d+$/.test(id)) return problem.setText(t('appIdNumber', { name }));
		plugin.settings.accountIds = { ...plugin.settings.accountIds, [player]: id };
		void plugin.keepSettings().then(() => { if (form.isConnected) renderCodeLogin(parent, plugin, player, onDone); });
	});
	input.focus();
}

export class PlayerModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly player: Player, private readonly onDone: () => void) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(SERVICES[this.player]);
		renderCodeLogin(this.contentEl, this.plugin, this.player, () => {
			new Notice(t('playerConnected', { name: SERVICES[this.player] }));
			this.close();
		});
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone();
	}
}
