import { isFieldKey } from './fields';

// What belongs to a vault and to its titles, or to a device: copied elsewhere, it would hide notes or erase what is there.
const NOT_COPIED: readonly string[] = [
	'modules', 'secretKeys', 'jellyfin', 'jellyfinTonight', 'nuvio', 'autoSync', 'autoSend',
	'folder', 'personFolder', 'posterFolder', 'bannerFolder', 'isSharedFolder', 'templatePath', 'hasShowTemplate', 'showTemplatePath', 'propertyNames', 'formerNames',
	'goal', 'goals', 'yearTitles', 'recapPicks', 'verified', 'refreshSkipped', 'notedAs', 'dailyIgnored', 'followed', 'refused', 'episodeOrders', 'dogDiePages', 'dogDieSubjectsOn',
	'tonightShown', 'ended', 'bingo', 'grid', 'bestStreak', 'alike', 'alikeSaved', 'hidesWelcome', 'offersSteps', 'answeredPlugins', 'answeredLanguage', 'filtersOpen',
];
const LISTS_OF_OBJECTS: readonly string[] = ['views', 'ownStatuses', 'dogDieTopics', 'bingoChallenges', 'ownFields'];

const BY_FIELD: readonly string[] = ['sort', 'libraryGroup'];

// The choices of the user, for another vault. Never a key nor an account, whatever is added to the settings later:
// a name that looks like one is left out too.
const KIND = 'seen-and-noted-settings';
const SECRET = /key|token|secret|password|account/i;

export function isCopied(name: string): boolean {
	return !NOT_COPIED.includes(name) && !SECRET.test(name);
}

export function writeSettingsFile<T extends object>(settings: T, defaults: T): string {
	const copied = Object.entries(settings).filter(([name]) => name in defaults && isCopied(name));
	return `${JSON.stringify({ kind: KIND, version: 1, settings: Object.fromEntries(copied) }, null, '\t')}\n`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// Whether a value can take the place of the default one: a file changed by hand must not break anything
function fits(name: string, value: unknown, base: unknown, choices: readonly unknown[] | undefined): boolean {
	if (choices) return choices.includes(value) || (BY_FIELD.includes(name) && isFieldKey(value));
	if (base === null) return value === null || typeof value === 'object';
	if (Array.isArray(base)) return Array.isArray(value) && value.every(item => LISTS_OF_OBJECTS.includes(name) ? isObject(item) && typeof (item['name'] ?? '') === 'string' : typeof item === 'string');
	if (isObject(base)) return isObject(value) && Object.entries(base).every(([part, example]) => !(part in value) || typeof value[part] === typeof example);
	return typeof value === typeof base && (typeof value !== 'number' || Number.isFinite(value));
}

// Null: not a file of settings. The names it does not know are left out.
export function readSettingsFile<T extends object>(text: string, defaults: T, choices: Record<string, readonly unknown[]> = {}): Partial<T> | null {
	let file: unknown;
	try {
		file = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return null;
	}
	if (!isObject(file) || file['kind'] !== KIND || !isObject(file['settings'])) return null;
	const base = defaults as Record<string, unknown>;
	return Object.fromEntries(Object.entries(file['settings']).filter(([name, value]) =>
		Object.prototype.hasOwnProperty.call(base, name) && isCopied(name) && fits(name, value, base[name], choices[name]))
		// A part the file does not have keeps its usual value
		.map(([name, value]) => [name, isObject(base[name]) && isObject(value) ? { ...base[name], ...value } : value])) as Partial<T>;
}
