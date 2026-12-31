import type { ModuleEntry } from '../../core/module';
import type { SettingsStore } from '../../core/settings/settingsStore';
import { NOT_ESSENTIAL } from './domain/features';
import { ScreenModule } from './module';
import { DEFAULT_SETTINGS, SECRET_IDS, type SeenAndNotedSettings } from './settings';

export const screen = {
	id: 'screen',
	defaults: DEFAULT_SETTINGS,
	// Everything at once is a lot for a first day. The first page asks what to add.
	firstSettings: { hiddenFeatures: [...NOT_ESSENTIAL] },
	secretIds: SECRET_IDS,
	create: (host, { settings, folder }) => new ScreenModule(host, { settings: settings as SettingsStore<SeenAndNotedSettings>, folder }),
} satisfies ModuleEntry;
