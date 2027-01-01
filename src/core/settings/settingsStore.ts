import { keepCopy } from '../damagedCopy';
import { Notice, requireApiVersion, type Plugin } from 'obsidian';
import { hostText } from '../i18n/hostTexts';
import { messageOf } from '../attempt';
import { readSaved } from './savedSettings';
import { fillKeys, forgetKeys, toSave, type SecretIds, type SecretSettings, type SecretStore } from './secretKeys';

export interface SettingsOptions<T> {
	defaults: T;
	// Added once, to settings that were never saved
	firstSettings: Partial<T>;
	secretIds: SecretIds;
}

// The settings in data.json. Only this writes them.
export class SettingsStore<T extends SecretSettings = SecretSettings> {
	// Always the same object once loaded: windows that are open keep it
	current: T;
	// Installed today: nothing was saved yet when it started
	isNew = false;
	// The file could not be read: nothing is written over it
	isDamaged = false;
	private notice: Notice | null = null;
	private isStopped = false;
	private reading: Promise<void> = Promise.resolve();

	// folder: the one of the plugin. replaced: the settings were read again.
	constructor(private readonly plugin: Plugin, private readonly options: SettingsOptions<T>, private readonly folder: string, private readonly replaced: () => void) {
		this.current = { ...options.defaults };
	}

	private read(): Promise<unknown> {
		return this.plugin.loadData().catch(() => undefined) as Promise<unknown>;
	}

	async load(): Promise<void> {
		const saved = readSaved(this.options.defaults, await this.read());
		this.current = saved.settings;
		this.isDamaged = saved.isDamaged;
		this.isNew = saved.isNew;
		if (saved.isNew) Object.assign(this.current, structuredClone(this.options.firstSettings));
		fillKeys(this.current, this.secrets(), this.options.secretIds);
	}

	// Another device changed them, through a sync. Without this, the next save here would erase its changes.
	// One after the other: the last one received wins.
	reload(): Promise<void> {
		return this.reading = this.reading.catch(() => {}).then(() => this.readAgain());
	}

	private async readAgain(): Promise<void> {
		const here = structuredClone(this.current) as unknown as Record<string, unknown>;
		const data = await this.read();
		const { settings, isDamaged } = readSaved(this.options.defaults, data);
		// Missing or half written: what is known here is better
		if (isDamaged || data === null) return;
		this.isDamaged = false;
		this.notice?.hide();
		fillKeys(settings, this.secrets(), this.options.secretIds, this.current);
		// Changed here while the file was read: just chosen, what was read before must not take it back
		const current = this.current as unknown as Record<string, unknown>;
		const chosen = Object.keys(current).filter(key => JSON.stringify(current[key]) !== JSON.stringify(here[key]));
		for (const key of chosen) delete (settings as unknown as Record<string, unknown>)[key];
		Object.assign(this.current, settings);
		this.replaced();
		// The file gets both
		if (chosen.length > 0) await this.write();
	}

	async write(): Promise<void> {
		if (this.isDamaged) return this.warnDamaged();
		await this.plugin.saveData(toSave(this.current, this.secrets(), this.options.secretIds));
	}

	// Since Obsidian 1.11.4
	secrets(): SecretStore | null {
		return requireApiVersion('1.11.4') ? this.plugin.app.secretStorage : null;
	}

	async moveKeys(isSecret: boolean): Promise<void> {
		this.current.secretKeys = isSecret;
		await this.write();
		if (!isSecret && !this.isDamaged) forgetKeys(this.secrets(), this.options.secretIds);
	}

	// Often a sync that has not finished: trying again is enough
	warnDamaged(): void {
		if (this.isStopped || this.notice?.messageEl.isConnected) return;
		const notice = this.notice = new Notice(createFragment(fragment => {
			fragment.append(hostText('damaged'));
			const actions = fragment.createDiv({ cls: 'seen-and-noted-notice-actions' });
			actions.createEl('button', { text: hostText('tryAgain'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				void this.reload().then(() => {
					if (this.isDamaged) this.warnDamaged();
					else new Notice(hostText('damagedFixed'));
				});
			});
			actions.createEl('button', { text: hostText('newSettings'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				void this.startAgain().catch((error: unknown) => new Notice(hostText('error.unknown', { message: messageOf(error) })));
			});
		}), 0);
	}

	// The damaged file is kept next to the new one: a key can still be read in it
	private async startAgain(): Promise<void> {
		const { adapter } = this.plugin.app.vault;
		const path = `${this.folder}/data.json`;
		const kept = await adapter.exists(path) ? await keepCopy(adapter, path, await adapter.readBinary(path)) : null;
		// Nothing is written over what could not be kept
		if (!kept && await adapter.exists(path)) throw new Error(`${this.folder}/data-damaged.json: not written`);
		this.isDamaged = false;
		await this.write();
		this.replaced();
		if (kept) new Notice(hostText('damagedKept', { path: kept.copy }), 20_000);
	}

	stop(): void {
		this.isStopped = true;
		this.notice?.hide();
	}
}
