import { cleanLanguage } from '../domain/languages';
import { cleanMoods } from '../domain/moods';
import { cleanFields } from '../domain/fields';
import { cleanExtras } from '../domain/sheetExtras';
import { cleanSources } from '../domain/elsewhere';
import { PERSON_PARTS } from '../domain/personPages';
import { t } from '../i18n';
import type { SeenAndNotedSettings } from '../settings';
import type { ScreenModule } from '../module';

// A file changed by hand must not break the screens
export function cleanLists(settings: SeenAndNotedSettings): void {
	settings.language = cleanLanguage(settings.language);
	settings.moods = cleanMoods(settings.moods);
	settings.ownFields = cleanFields(settings.ownFields);
	settings.sheetExtras = cleanExtras(settings.sheetExtras);
	settings.criteria = Array.isArray(settings.criteria) ? settings.criteria.filter(name => typeof name === 'string' && name.trim() !== '') : [];
	settings.elsewhereSources = cleanSources(settings.elsewhereSources);
	settings.personParts = Array.isArray(settings.personParts) ? settings.personParts : [...PERSON_PARTS];
}

// Settings taken from elsewhere: a file of another vault or the plugin this one replaces
export class SettingsCopy {
	constructor(private readonly plugin: ScreenModule) {}

	// From another vault. What that file does not say stays as it is.
	async applySettings(changes: Partial<SeenAndNotedSettings>): Promise<void> {
		const { settings } = this.plugin;
		const names = Object.keys(changes) as (keyof SeenAndNotedSettings)[];
		const before = structuredClone(Object.fromEntries(names.map(name => [name, settings[name]])));
		const put = async (values: object) => {
			Object.assign(settings, structuredClone(values));
			cleanLists(settings);
			this.plugin.themes.apply();
			await this.plugin.saveSettings();
		};
		await put(changes);
		this.plugin.changes.record(t('settingsCopied'), async () => {
			await put(before);
			return true;
		}, { always: true, undone: t('settingsBack') });
	}

	async readTrackerSettings(): Promise<Partial<SeenAndNotedSettings> | null> {
		const path = `${this.plugin.app.vault.configDir}/plugins/tv-tracker/data.json`;
		try {
			if (!await this.plugin.app.vault.adapter.exists(path)) return null;
			const data = JSON.parse(await this.plugin.app.vault.adapter.read(path)) as Record<string, unknown>;
			const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
			const settings = { apiKey: text(data['apiKey']), folder: text(data['movieFolderPath']), posterFolder: text(data['imageFolderPath']), country: text(data['countryAvailableOn']) };
			return Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined));
		} catch {
			return null;
		}
	}
}
