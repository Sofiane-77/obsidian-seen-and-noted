import { normalizePath, Notice, type Setting } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { GROUPINGS } from '../domain/libraryView';
import { OPENED_MINUTES } from '../domain/player';
import { RATING_SCALES } from '../domain/rating';
import { CRITERIA_AVERAGE } from '../domain/criteria';
import { PERSON_TITLES } from '../domain/personPages';
import { readSettingsFile, writeSettingsFile } from '../domain/settingsFile';
import { SORTS } from '../domain/sort';
import { RECAP_KINDS } from '../domain/recap';
import { isTheme } from '../../../core/theme/theme';
import { TONIGHT_WARNINGS } from '../domain/warnings';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { DEFAULT_SETTINGS, RESUME_LAYOUTS } from '../settings';
import { UserError } from '../../../core/userError';

const CHOICES = {
	sort: SORTS, criteriaAverage: CRITERIA_AVERAGE, personTitles: PERSON_TITLES, episodeLayout: ['list', 'grid'], libraryGroup: GROUPINGS, ratingScale: RATING_SCALES, clickOpens: ['sheet', 'note'], libraryLayout: ['grid', 'list'], resumeLayout: RESUME_LAYOUTS,
	journalView: ['list', 'month'], recapKind: RECAP_KINDS, weekStart: ['monday', 'sunday'], warningsTonight: TONIGHT_WARNINGS, openedMinutes: OPENED_MINUTES,
} as const;

async function save(plugin: ScreenModule): Promise<void> {
	const { app, library, settings } = plugin;
	const folder = normalizePath(`${settings.folder || '/'}/Export`);
	await library.notes.ensureFolder(folder);
	const path = `${folder}/Seen and Noted ${t('settingsFile')} ${toLocalDate(new Date())}.json`;
	await app.vault.adapter.write(path, writeSettingsFile(settings, DEFAULT_SETTINGS));
	new Notice(t('friendFileDone', { path }), 10_000);
}

async function load(plugin: ScreenModule, file: File): Promise<void> {
	const found = readSettingsFile(await file.text(), DEFAULT_SETTINGS, CHOICES);
	if (!found || Object.keys(found).length === 0) throw new UserError(t('settingsUnreadable'));
	if (found.customTheme && !isTheme(found.customTheme)) delete found.customTheme;
	await plugin.settingsCopy.applySettings(found);
}

export function renderSettingsCopy(setting: Setting, plugin: ScreenModule, onDone: () => void): void {
	const input = setting.controlEl.createEl('input', { type: 'file', attr: { accept: '.json,application/json', 'aria-label': t('settingsLoad'), tabindex: '-1' } });
	input.hide();
	input.addEventListener('change', () => {
		const [file] = Array.from(input.files ?? []);
		input.value = '';
		if (file) void plugin.run(() => load(plugin, file)).then(onDone);
	});
	setting.addButton(button => button.setButtonText(t('settingsSave')).onClick(() => void plugin.run(() => save(plugin))))
		.addButton(button => button.setButtonText(t('settingsLoad')).onClick(() => input.click()));
}
