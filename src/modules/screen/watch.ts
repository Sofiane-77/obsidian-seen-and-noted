import { attempt } from '../../core/attempt';
import { refreshBases } from './ui/basesView';
import type { ScreenModule } from './module';

// What changes in the vault, for the screens and what keeps an eye on it
export function watchVault(plugin: ScreenModule): void {
	const onChange = (path: string) => {
		if (plugin.library.contains(path) || [plugin.posters.folder(), plugin.posters.bannerFolder()].some(folder => path.startsWith(`${folder}/`))) plugin.library.invalidate();
	};
	// A list can be anywhere, and may just have stopped being one
	const listPaths = new Set<string>();
	const onListChange = (path: string, file: unknown) => {
		const isList = plugin.lists.isList(file);
		if (isList || listPaths.has(path)) plugin.library.invalidate();
		if (isList) listPaths.add(path);
		else listPaths.delete(path);
	};
	plugin.registerEvent(plugin.app.metadataCache.on('changed', file => { onChange(file.path); onListChange(file.path, file); plugin.daily.touch(file.path); }));
	plugin.registerEvent(plugin.app.workspace.on('active-leaf-change', leaf => plugin.daily.leave(leaf)));
	plugin.register(() => plugin.details.stop());
	plugin.app.workspace.onLayoutReady(() => {
		// Turned off before Obsidian was ready: nothing is plugged in
		if (plugin.stopped.aborted) return;
		attempt(() => refreshBases(plugin.app));
		void plugin.track(plugin.repairNotes());
		// Obsidian knows them all: the ones it did not know yet are read now
		plugin.library.invalidate();
		if (plugin.shows('history')) void plugin.history.load();
		plugin.dailyChecks.watch();
		plugin.registerEvent(plugin.app.vault.on('create', file => onChange(file.path)));
		plugin.app.vault.getMarkdownFiles().filter(file => plugin.lists.isList(file)).forEach(({ path }) => listPaths.add(path));
		plugin.registerEvent(plugin.app.vault.on('delete', file => { onChange(file.path); onListChange(file.path, null); }));
		plugin.registerEvent(plugin.app.vault.on('rename', (file, oldPath) => { onChange(file.path); onChange(oldPath); void plugin.track(plugin.history.renamed(oldPath, file.path)); onListChange(oldPath, null); onListChange(file.path, file); }));
	});
}
