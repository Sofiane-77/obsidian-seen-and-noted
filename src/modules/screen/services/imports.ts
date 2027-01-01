import { type CreatedNote, type UndoEntry } from './noteStore';
import { canBeElsewhere, matchElsewhere, ON_ITS_OWN, searchesElsewhere } from './elsewhereMatch';
import { matchTitles, withoutListed, writeMatches, type ImportOptions, type ImportReport, type MatchResult } from './importer';
import type { ImportedTitle } from '../domain/importedTitle';
import { type Progress } from './bulkRunner';
import type { ScreenModule } from '../module';

// Titles from elsewhere into the library: found first then written, with one way back for all of them
export class Imports {
	constructor(private readonly plugin: ScreenModule) {}

	// Null when it was stopped: half a list would look complete
	async matchTitles(titles: ImportedTitle[], { skipsListed }: ImportOptions = {}): Promise<MatchResult | null> {
		return this.plugin.bulkRunner.exclusive(async progress => {
			const result = await this.matchAll(titles, progress);
			return progress.isCancelled() ? null : skipsListed ? withoutListed(this.plugin, result) : result;
		});
	}

	async importTitles(titles: ImportedTitle[], options: ImportOptions = {}): Promise<ImportReport | null> {
		return this.plugin.bulkRunner.exclusive(async progress => {
			const all = await this.matchAll(titles, progress);
			const found = options.skipsListed ? withoutListed(this.plugin, all) : all;
			if (!progress.isCancelled() && await options.takesOver?.(found)) return null;
			return this.writeImport(found, options, progress);
		});
	}

	// What TMDB does not find is looked for on the other sites, unless the file has too many of them
	private async matchAll(titles: ImportedTitle[], progress: Progress): Promise<MatchResult> {
		const all = await matchTitles(this.plugin, titles, progress);
		const count = all.notFound.filter(canBeElsewhere).length;
		return count > 0 && count <= ON_ITS_OWN && this.plugin.settings.elsewhereAuto && searchesElsewhere(this.plugin) && !progress.isCancelled() ? matchElsewhere(this.plugin, all, progress) : all;
	}

	matchElsewhere(found: MatchResult): Promise<MatchResult | null> {
		return this.plugin.bulkRunner.exclusive(progress => matchElsewhere(this.plugin, found, progress));
	}

	async importMatches(found: MatchResult, options: ImportOptions = {}): Promise<ImportReport | null> {
		return this.plugin.bulkRunner.exclusive(progress => this.writeImport(found, options, progress));
	}

	private async writeImport(found: MatchResult, options: ImportOptions, progress: Progress): Promise<ImportReport | null> {
		if (!await this.plugin.bulkRunner.canBeUndone(this.plugin.library.notes.undoFile)) return null;
		const entries: UndoEntry[] = [];
		const created: CreatedNote[] = [];
		return this.plugin.library.notes.journaled(async () => {
			try {
				return await writeMatches(this.plugin, found, options, progress, entries, created);
			} finally {
				// Even when it stops halfway
				if (!await this.plugin.library.notes.saveUndo(entries, created, options.isMore)) this.plugin.bulkRunner.sayNoWayBack();
			}
		}, { isMore: options.isMore });
	}
}
