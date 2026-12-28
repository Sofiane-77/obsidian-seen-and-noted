import { parseMedia } from './domain/media';
import { isObject, type Json } from './domain/imports';
import { isWatchSync, keepsReviews, readMediaVault, readNotes, readReelCalendar, readWatchLog, readWatchSync, readWatchSyncSettings, type Note, type PluginSource } from './domain/pluginImports';
import type SeenAndNotedPlugin from './main';

// Films saved in this vault by other plugins, even when they are turned off
export async function findPluginSources({ app, library }: SeenAndNotedPlugin): Promise<PluginSource[]> {
	const { adapter, configDir } = app.vault;
	const readJson = async (path: string): Promise<unknown> => {
		try {
			return await adapter.exists(path) ? JSON.parse(await adapter.read(path)) as unknown : null;
		} catch {
			return null;
		}
	};
	const folder = `${configDir}/plugins`;
	const vault: Json = {};
	const files = ['data', 'storage/media', 'storage/watch-history', 'storage/episodes', 'storage/lists'];
	for (const data of await Promise.all(files.map(name => readJson(`${folder}/mediavault/${name}.json`)))) if (isObject(data)) Object.assign(vault, data);

	// Its first name was Stremio Sync
	const watchSync = readWatchSyncSettings(await readJson(`${folder}/watch-sync/data.json`) ?? await readJson(`${folder}/stremio-sync/data.json`));
	const notes = (await Promise.all(app.vault.getMarkdownFiles().map(async (file): Promise<Note[]> => {
		const properties = library.raw(file);
		if (!properties || parseMedia(file.path, properties)) return [];
		return [{ path: file.path, properties, ...(keepsReviews(properties) || isWatchSync({ path: file.path, properties }, watchSync) ? { text: await app.vault.cachedRead(file) } : {}) }];
	}))).flat();
	return [readReelCalendar(await readJson(`${folder}/reel-calendar/data.json`), notes), readWatchLog(await readJson(`${folder}/watchlog/data.json`)), readMediaVault(vault), readWatchSync(watchSync, notes), ...readNotes(notes)].filter((source): source is PluginSource => source !== null);
}
