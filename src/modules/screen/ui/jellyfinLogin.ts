import { ModuleModal } from '../../../core/modal';
import { Notice } from 'obsidian';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

// In its own window from the settings, or in the one of the import
export function renderLogin(parent: HTMLElement, plugin: ScreenModule, onDone: () => void, message = ''): void {
	const form = parent.createEl('form', { cls: 'seen-and-noted-login' });
	const field = (label: string, type: string, placeholder = '', value = '') => {
		const holder = form.createEl('label');
		holder.createSpan({ text: label });
		return holder.createEl('input', { type, value, attr: { placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' } });
	};
	const known = plugin.settings.jellyfin;
	const address = field(t('jellyfinAddress'), 'text', '192.168.1.10:8096', known?.url ?? '');
	const name = field(t('jellyfinUser'), 'text', '', known?.userName ?? '');
	const password = field(t('jellyfinPassword'), 'password');
	const problem = form.createDiv({ cls: 'seen-and-noted-problem', text: message, attr: { role: 'alert' } });
	const button = form.createEl('button', { cls: 'mod-cta', text: t('jellyfinConnect'), attr: { type: 'submit' } });
	parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('jellyfinPasswordHelp') });
	form.addEventListener('submit', event => {
		event.preventDefault();
		if (button.disabled) return;
		const missing = [address, name].find(input => !input.value.trim());
		if (missing) return missing.focus();
		button.disabled = true;
		button.setText(t('jellyfinConnecting'));
		problem.empty();
		void (async () => {
			try {
				await plugin.accounts.connectJellyfin(address.value, name.value.trim(), password.value);
				if (!form.isConnected) return;
				onDone();
			} catch (error) {
				problem.setText(plugin.describeError(error));
			} finally {
				button.disabled = false;
				button.setText(t('jellyfinConnect'));
			}
		})();
	});
	(known ? password : address).focus();
}

export class JellyfinModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly onDone: () => void) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle('Jellyfin');
		renderLogin(this.contentEl, this.plugin, () => {
			const { jellyfin } = this.plugin.settings;
			if (jellyfin) new Notice(t('jellyfinConnected', { server: jellyfin.serverName, name: jellyfin.userName }));
			this.close();
		});
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone();
	}
}
