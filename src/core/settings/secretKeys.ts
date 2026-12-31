// The keys of the user, out of data.json when they want it: that file is copied by syncs and backups.
export interface SecretStore {
	getSecret(id: string): string | null;
	setSecret(id: string, secret: string): void;
}
// Which setting is kept under which name. Each module gives its own.
export type SecretIds = Readonly<Record<string, string>>;
export interface SecretSettings { secretKeys: boolean }

const keysOf = (settings: object) => settings as Record<string, string>;

function store(secrets: SecretStore, id: string, value: string): boolean {
	try {
		if ((secrets.getSecret(id) ?? '') !== value) secrets.setSecret(id, value);
		return (secrets.getSecret(id) ?? '') === value;
	} catch {
		return false;
	}
}

// What goes in data.json. A key leaves it only once it is surely kept elsewhere.
export function toSave<T extends SecretSettings>(settings: T, secrets: SecretStore | null, ids: SecretIds): T {
	if (!settings.secretKeys || !secrets) return settings;
	const saved = { ...settings };
	for (const [name, id] of Object.entries(ids)) if (store(secrets, id, keysOf(settings)[name] ?? '')) keysOf(saved)[name] = '';
	return saved;
}

// Puts the keys back in what was just read. "known": the ones this device had until now,
// when another device has just moved its own out of the shared file.
export function fillKeys(settings: SecretSettings, secrets: SecretStore | null, ids: SecretIds, known: object = {}): void {
	if (!settings.secretKeys) return;
	const values = keysOf(settings);
	for (const [name, id] of Object.entries(ids)) {
		if (values[name]) continue;
		let kept: string | null = null;
		try {
			kept = secrets?.getSecret(id) ?? null;
		} catch {
			// Asked again to the user
		}
		values[name] = kept || keysOf(known)[name] || '';
		if (!kept && values[name] && secrets) store(secrets, id, values[name]);
	}
}

// Back in data.json: nothing is left behind
export function forgetKeys(secrets: SecretStore | null, ids: SecretIds): void {
	if (secrets) for (const id of Object.values(ids)) if (secrets.getSecret(id)) store(secrets, id, '');
}
