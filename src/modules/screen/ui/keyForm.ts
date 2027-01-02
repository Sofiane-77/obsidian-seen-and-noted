import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { TmdbError } from '../providers/tmdb';

export const KEY_PAGE = 'https://www.themoviedb.org/settings/api';

// Where the TMDB key is typed, wherever it is asked for. Checked before it is kept.
export function renderKeyForm(parent: HTMLElement, plugin: ScreenModule, isMain: boolean, onSaved: () => void = () => undefined): void {
	const { settings } = plugin;
	parent.createEl('a', { text: t('welcomeKeyLink'), href: KEY_PAGE });
	const form = parent.createEl('form', { cls: 'seen-and-noted-account' });
	const input = form.createEl('input', { type: 'password', attr: { placeholder: t('apiKey'), 'aria-label': t('apiKey'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' } });
	const button = form.createEl('button', { cls: isMain ? 'mod-cta' : '', text: t('welcomeKeySave'), attr: { type: 'submit' } });
	const status = parent.createEl('p', { cls: 'seen-and-noted-muted', text: t(settings.secretKeys ? 'keyInDevice' : 'keyInVault'), attr: { role: 'status' } });
	form.addEventListener('submit', event => {
		event.preventDefault();
		const typed = input.value.trim();
		if (!typed || button.disabled) return input.focus();
		button.disabled = true;
		status.removeClass('seen-and-noted-welcome-error');
		status.setText(t('welcomeKeyChecking'));
		const before = settings.apiKey;
		settings.apiKey = typed;
		void plugin.tmdb.checkKey().then(async () => {
			onSaved();
			await plugin.saveSettings();
			plugin.offerCompletion();
		}).catch((error: unknown) => {
			// A key that does not work is not kept
			if (settings.apiKey === typed) settings.apiKey = before;
			status.setText(error instanceof TmdbError && error.code === 'invalid-key' ? t('welcomeKeyWrong') : plugin.describeError(error));
			status.addClass('seen-and-noted-welcome-error');
			input.focus();
		}).finally(() => { button.disabled = false; });
	});
}
