import type { ModuleEntry } from '../../core/module';
import type { SettingsStore } from '../../core/settings/settingsStore';
import { NOT_ESSENTIAL } from './domain/features';
import { t } from './i18n';
import { ScreenModule } from './module';
import { DEFAULT_SETTINGS, SECRET_IDS, type SeenAndNotedSettings } from './settings';
import { SIDE_VIEW } from './ui/sideView';
import { VIEW_TYPE } from './viewTypes';

export const screen = {
	id: 'screen',
	name: () => t('moduleName'),
	description: () => t('moduleDescription'),
	isOnByDefault: true,
	views: [VIEW_TYPE, SIDE_VIEW],
	defaults: DEFAULT_SETTINGS,
	// Everything at once is a lot for a first day. The first page asks what to add.
	firstSettings: { hiddenFeatures: [...NOT_ESSENTIAL], offersSteps: true },
	secretIds: SECRET_IDS,
	create: (host, context) => new ScreenModule(host, { ...context, settings: context.settings as SettingsStore<SeenAndNotedSettings> }),
} satisfies ModuleEntry;
