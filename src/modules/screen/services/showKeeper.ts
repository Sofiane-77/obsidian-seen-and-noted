import { Notice } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { isRunning, onlyCounts } from '../domain/refreshPreview';
import { t } from '../i18n';
import { packEntry } from '../domain/history';
import type { UndoEntry } from './noteStore';
import type { ScreenModule } from '../module';
import { notBack, takeBack } from './takeBack';
import { runPool } from '../../../core/pool';
import { TmdbError } from '../providers/tmdb';

type ShowKeeperNeeds = Pick<ScreenModule, 'app' | 'changes' | 'describeError' | 'library' | 'settings' | 'stopped' | 'tmdb' | 'updates'>;

// Day of the last complete check, on this device
const MEMORY = 'seen-and-noted-shows';
const NAMED = 4;

// Once a day, when the user asked for it: the number of episodes and seasons of the shows that have not ended
export class ShowKeeper {
	private isWorking = false;

	constructor(private readonly plugin: ShowKeeperNeeds) {}

	isDue(): boolean {
		const { app, settings } = this.plugin;
		return settings.keepShows && settings.apiKey !== '' && app.loadLocalStorage(MEMORY) !== toLocalDate(new Date());
	}

	// In the background, a problem stays silent: the next hour tries again
	async check(isAsked: boolean): Promise<void> {
		if (this.isWorking || (!isAsked && !this.isDue())) return;
		this.isWorking = true;
		try {
			await this.run(isAsked);
		} finally {
			this.isWorking = false;
		}
	}

	private async run(isAsked: boolean): Promise<void> {
		const { app, library, settings, tmdb } = this.plugin;
		const today = toLocalDate(new Date());
		const isStopped = () => this.plugin.stopped.aborted || !settings.keepShows;
		const items = library.all().filter(media => isRunning(media, library.notes.frontmatter(media)));
		const entries: UndoEntry[] = [];
		// Without a connection or a valid key, the other shows would fail too
		let fatal: TmdbError | null = null;
		const { failed } = await runPool(items, 4, async media => {
			try {
				const details = await tmdb.details('Series', media.tmdbId ?? 0);
				if (isStopped()) return;
				const changes = this.plugin.updates.refreshed(media, details);
				const entry = await library.notes.update(media, current => onlyCounts(changes(current)), true);
				if (entry) entries.push(entry);
			} catch (error) {
				if (error instanceof TmdbError && ['offline', 'invalid-key', 'missing-key'].includes(error.code)) fatal ??= error;
				// Removed from TMDB: it would fail every day
				if (!(error instanceof TmdbError && error.code === 'not-found')) throw error;
			}
		}, () => fatal !== null || isStopped());
		// What was written can be undone, even when the rest failed
		if (entries.length > 0) this.announce(entries);
		if (isStopped()) return;
		if (failed.length === 0) app.saveLocalStorage(MEMORY, today);
		if (!isAsked) return;
		if (failed[0]) new Notice(this.plugin.describeError(failed[0].error));
		else if (entries.length === 0) new Notice(t('refreshNothing'));
	}

	// Its own undo: the one of an import made just before must stay
	private announce(entries: UndoEntry[]): void {
		const { changes, library } = this.plugin;
		const titles = entries.map(({ path }) => (library.at(path))?.title ?? '').filter(Boolean).sort((a, b) => a.localeCompare(b));
		const names = titles.slice(0, NAMED).join(', ') + (titles.length > NAMED ? '…' : '');
		changes.record(t('showsKept', { names }), async () => {
			let isDone = false;
			const { failed } = await takeBack(entries, ({ path }) => [path], async entry => { if (await library.notes.restore(entry)) isDone = true; });
			if (failed.length > 0) throw notBack(failed, error => this.plugin.describeError(error));
			return isDone;
		}, { always: true, steps: entries.map(entry => ({ kind: 'note', entry: packEntry(entry) })), undone: t('undone', { count: entries.length }) });
		this.plugin.updates.announceSeasons(entries);
	}
}
