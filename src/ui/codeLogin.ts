import { Modal, Notice } from 'obsidian';
import { SERVICES } from '../autoSync';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { PlayerError } from '../pairing';

export type Player = 'stremio' | 'nuvio';

// The code is accepted on the site of the app, then this place notices it by itself
export function renderCodeLogin(parent: HTMLElement, plugin: SeenAndNotedPlugin, player: Player, onDone: () => void, message = ''): void {
	const name = SERVICES[player];
	parent.empty();
	const place = parent.createDiv({ cls: 'seen-and-noted-pairing' });
	const button = place.createEl('button', { cls: 'mod-cta', text: t('playerConnect', { name }), attr: { type: 'button' } });
	const problem = place.createDiv({ cls: 'seen-and-noted-problem', text: message, attr: { role: 'alert' } });
	place.createEl('p', { cls: 'seen-and-noted-muted', text: t('playerCodeHelp', { name }) });

	button.addEventListener('click', () => {
		button.disabled = true;
		problem.empty();
		void (async () => {
			try {
				const pairing = await plugin.pair(player);
				if (!place.isConnected) return;
				place.empty();
				place.createEl('p', { text: t('playerCode', { name }) });
				place.createEl('strong', { cls: 'seen-and-noted-pairing-code', text: pairing.code });
				const open = place.createEl('button', { cls: 'mod-cta', text: t('playerOpen', { name }), attr: { type: 'button' } });
				open.addEventListener('click', () => window.open(pairing.link));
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

export class PlayerModal extends Modal {
	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly player: Player, private readonly onDone: () => void) {
		super(plugin.app);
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
