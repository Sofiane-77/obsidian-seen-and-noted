// The keys of the user, out of data.json when they want it: that file is copied by syncs and backups.
export interface SecretStore {
	getSecret(id: string): string | null;
	setSecret(id: string, secret: string): void;
}
export interface Keys {
	apiKey: string;
	omdbKey: string;
	tvdbKey: string;
	tvdbPinKey: string;
	dogDieKey: string;
	jellyfinToken: string;
	stremioToken: string;
	nuvioToken: string;
	traktToken: string;
	simklToken: string;
	malToken: string;
	anilistToken: string;
	secretKeys: boolean;
}

const IDS = { apiKey: 'seen-and-noted-tmdb', omdbKey: 'seen-and-noted-omdb', tvdbKey: 'seen-and-noted-thetvdb', tvdbPinKey: 'seen-and-noted-thetvdb-pin', dogDieKey: 'seen-and-noted-doesthedogdie', jellyfinToken: 'seen-and-noted-jellyfin', stremioToken: 'seen-and-noted-stremio', nuvioToken: 'seen-and-noted-nuvio', traktToken: 'seen-and-noted-trakt', simklToken: 'seen-and-noted-simkl', malToken: 'seen-and-noted-myanimelist', anilistToken: 'seen-and-noted-anilist' } as const;
const NAMES = Object.keys(IDS) as (keyof typeof IDS)[];

function store(secrets: SecretStore, id: string, value: string): boolean {
	try {
		if ((secrets.getSecret(id) ?? '') !== value) secrets.setSecret(id, value);
		return (secrets.getSecret(id) ?? '') === value;
	} catch {
		return false;
	}
}

// What goes in data.json. A key leaves it only once it is surely kept elsewhere.
export function toSave<T extends Keys>(settings: T, secrets: SecretStore | null): T {
	if (!settings.secretKeys || !secrets) return settings;
	const saved = { ...settings };
	for (const name of NAMES) if (store(secrets, IDS[name], settings[name])) saved[name] = '';
	return saved;
}

// Puts the keys back in what was just read. "known": the ones this device had until now,
// when another device has just moved its own out of the shared file.
export function fillKeys(settings: Keys, secrets: SecretStore | null, known: Partial<Keys> = {}): void {
	if (!settings.secretKeys) return;
	for (const name of NAMES) {
		if (settings[name]) continue;
		let kept: string | null = null;
		try {
			kept = secrets?.getSecret(IDS[name]) ?? null;
		} catch {
			// Asked again to the user
		}
		settings[name] = kept || known[name] || '';
		if (!kept && settings[name] && secrets) store(secrets, IDS[name], settings[name]);
	}
}

// Back in data.json: nothing is left behind
export function forgetKeys(secrets: SecretStore | null): void {
	if (secrets) for (const name of NAMES) if (secrets.getSecret(IDS[name])) store(secrets, IDS[name], '');
}
