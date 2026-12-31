import { parseMedia } from '../domain/media';
import { isObject, toObjects, type Json } from '../domain/imports';
import { isWatchSync, isFromPlugin, readMediaVault, readNotes, readReelCalendar, readWatchLog, readWatchSync, readWatchSyncSettings, type Note, type PluginSource } from '../domain/pluginImports';
import type SeenAndNotedPlugin from '../../../main';

// Films saved in this vault by other plugins, even when they are turned off. The texts are of no use to count them.
export async function findPluginSources({ app, library }: SeenAndNotedPlugin, withText = true): Promise<PluginSource[]> {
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
	const files = ['data', 'storage/media', 'storage/watch-history', 'storage/episodes', 'storage/lists', 'storage/comfort'];
	for (const data of await Promise.all(files.map(name => readJson(`${folder}/mediavault/${name}.json`)))) if (isObject(data)) Object.assign(vault, data);

	// Its first name was Stremio Sync
	const watchSync = readWatchSyncSettings(await readJson(`${folder}/watch-sync/data.json`) ?? await readJson(`${folder}/stremio-sync/data.json`));
	const calendar = await readJson(`${folder}/reel-calendar/data.json`);
	const days = new Set(isObject(calendar) ? toObjects(calendar['viewings']).map(({ filePath }) => filePath) : []);
	const notes = (await Promise.all(app.vault.getMarkdownFiles().map(async (file): Promise<Note[]> => {
		const properties = library.raw(file);
		if (!properties || parseMedia(file.path, properties)) return [];
		return [{ path: file.path, properties, ...(withText && (isFromPlugin(properties) || properties['type'] === 'season' || days.has(file.path) || isWatchSync({ path: file.path, properties }, watchSync)) ? { text: await app.vault.cachedRead(file) } : {}) }];
	}))).flat();
	return [readReelCalendar(calendar, notes), readWatchLog(await readJson(`${folder}/watchlog/data.json`), notes), readMediaVault(vault, notes), readWatchSync(watchSync, notes), ...readNotes(notes)].filter((source): source is PluginSource => source !== null);
}
