import { keptChanges } from '../domain/keptDetails';
import { Notice } from 'obsidian';
import { type Media } from '../domain/media';
import { toText, type Frontmatter } from '../domain/frontmatter';
import { detailsTitle, originCountries, refreshChanges, tmdbTitle, type TmdbDetails } from '../domain/properties';
import { t } from '../i18n';
import { type UndoEntry } from './noteStore';
import { runPool } from '../../../core/pool';
import { UserError } from '../../../core/userError';
import { seasonNews, stillWanted, withoutSkipped, type RefreshPreview, type SeasonNews } from '../domain/refreshPreview';
import { fillGaps, replaceChanges } from '../domain/health';
import { noteFileName } from '../domain/filename';
import type { ScreenModule } from '../module';

// Titles brought up to date with their sites, one or many
export class Updates {
	constructor(private readonly plugin: ScreenModule) {}

	// Says what happened, for the commands and the menus
	async refreshNote(media: Media): Promise<void> {
		const entry = await this.refreshOne(media);
		new Notice(t('upToDate'));
		this.announceSeasons(entry ? [entry] : []);
	}

	private async refreshedAndKept(media: Media, details: TmdbDetails): Promise<(current: Frontmatter) => Frontmatter> {
		const found = await this.plugin.details.quickDetails(media.type, details);
		const refresh = this.refreshed(media, details);
		return current => ({ ...refresh(current), ...withoutSkipped(keptChanges(current, found, true), this.plugin.settings.refreshSkipped) });
	}

	private async refreshOne(media: Media): Promise<UndoEntry | null> {
		if (media.tmdbId === null) return null;
		// What comes without a key says less than a note that already exists
		if (!this.plugin.settings.apiKey) throw new UserError(t('error.missing-key'));
		const details = await this.plugin.tmdb.noteDetails(media.type, media.tmdbId);
		const changes = await this.refreshedAndKept(media, details);
		this.plugin.dropIfStopped();
		return this.plugin.library.notes.journaled(isByHand => this.writeRefresh(media, details, changes, isByHand), { ifFree: true });
	}

	private async writeRefresh(media: Media, details: TmdbDetails, changes: (current: Frontmatter) => Frontmatter, isByHand: boolean): Promise<UndoEntry | null> {
		let entry = await this.plugin.library.notes.update(media, changes, true, isByHand);
		const block = media.type === 'Series' ? await this.plugin.details.keepEpisodes(media, details, true).catch(error => void console.warn('Seen & Noted: episodes not kept', error)) : null;
		if (block) entry = { ...entry ?? { path: media.path, before: {}, after: {} }, block };
		if (entry) await this.plugin.library.notes.saveUndo([entry]);
		return entry;
	}

	// The note was about another film: everything from TMDB changes, what the user wrote stays
	async replaceTitle(media: Media, id: number): Promise<string> {
		if (this.plugin.library.find(media.type, id)) throw new UserError(t('error.exists'));
		const details = await this.plugin.tmdb.noteDetails(media.type, id);
		const title = detailsTitle(details);
		const oldName = media.tmdbId === null ? '' : this.plugin.library.fileName(media.type, media.tmdbId, this.plugin.library.notes.frontmatter(media));
		const replaced = await this.plugin.library.notes.journaled(isByHand => this.writeReplacement(media, id, details, oldName, isByHand), { ifFree: true });
		if (!replaced) return title;
		const { entry, after, poster } = replaced;
		if (this.plugin.settings.offlinePosters && poster) {
			await this.plugin.posters.download({ ...media, path: entry.path, tmdbId: id, poster }).catch(error => console.warn('Seen & Noted: poster not saved', error));
		}
		await this.plugin.pictures.keepBanner({ ...media, path: entry.path, tmdbId: id, banner: 'banner' in after ? toText(after['banner']) : media.banner });
		return title;
	}

	// The note and the way back. Null: nothing changed
	private async writeReplacement(media: Media, id: number, details: TmdbDetails, oldName: string, isByHand: boolean): Promise<{ entry: UndoEntry; after: Frontmatter; poster: string } | null> {
		const entry = await this.plugin.library.notes.update(media, current => replaceChanges(current, media, details, this.plugin.language(), this.plugin.settings.country), false, isByHand);
		if (!entry) return null;
		// They are the ones of the wrong show
		const block = await this.plugin.library.writeEpisodes(media.path, null, isByHand);
		if (block) entry.block = block;

		const after = this.plugin.library.properties().read(entry.after);
		const poster = toText(after['Poster']);
		const pairs: [string, string][] = [[media.poster, poster], [media.trailer, toText(after['trailer'])]];
		entry.links = await this.plugin.library.notes.replaceLinks(media.path, pairs.filter(([before, after]) => /^https:/.test(before) && after), isByHand);
		// Only the names made by the plugin
		const name = media.path.split('/').pop() ?? '';
		const oldNumber = media.tmdbId === null ? null : noteFileName('', media.type, media.tmdbId).slice('Untitled'.length);
		if (oldNumber !== null && (name === `${oldName}.md` || name.endsWith(`${oldNumber}.md`))) {
			const newName = this.plugin.library.fileName(media.type, id, tmdbTitle(media.type, details, this.plugin.language(), this.plugin.settings.country));
			const newPath = `${media.path.slice(0, -name.length)}${newName}.md`;
			if (await this.plugin.library.notes.rename(media.path, newPath, isByHand)) Object.assign(entry, { path: newPath, oldPath: media.path });
		}
		await this.plugin.library.notes.saveUndo([entry]);
		return { entry, after, poster };
	}

	async convertNotes(): Promise<number | null> {
		return this.plugin.bulkRunner.bulkEntries(this.plugin.library.all(), 4, media => this.plugin.library.notes.convert(media));
	}

	// Notes made before Seen & Noted kept the country, or by another plugin
	async fillCountries(items: Media[]): Promise<number | null> {
		return this.plugin.bulkRunner.bulk(items, 4, async media => {
			const countries = originCountries(await this.plugin.tmdb.details(media.type, media.tmdbId ?? 0));
			return countries ? { origin_country: countries } : {};
		});
	}

	async fillAll(items: Media[]): Promise<number | null> {
		return this.plugin.bulkRunner.bulk(items, 4, async media => {
			const details = await this.plugin.tmdb.noteDetails(media.type, media.tmdbId ?? 0);
			return current => fillGaps(current, media, details, this.plugin.language(), this.plugin.settings.country);
		});
	}

	refreshed(media: Media, details: TmdbDetails, skipped = this.plugin.settings.refreshSkipped): (current: Frontmatter) => Frontmatter {
		const options = { language: this.plugin.language(), country: this.plugin.settings.country, translateTitle: this.plugin.settings.translateTitles };
		return current => withoutSkipped(refreshChanges(current, media.type, details, options), skipped);
	}

	announceSeasons(entries: UndoEntry[]): void {
		const map = this.plugin.library.properties();
		const news = entries.map(({ path, before, after }) => seasonNews(this.plugin.library.at(path)?.title ?? '', map.read(before), map.read(after)))
			.filter((item): item is SeasonNews => item !== null).sort((a, b) => a.title.localeCompare(b.title));
		if (news.length === 0) return;
		new Notice(createFragment(fragment => {
			fragment.createEl('strong', { text: t('newSeasons', { count: news.length }) });
			news.slice(0, 10).forEach(item => fragment.createDiv({ text: t('seasonChange', { ...item }) }));
			if (news.length > 10) fragment.createDiv({ text: '…' });
		}), 20_000);
	}

	async refreshAll(items: Media[]): Promise<void> {
		const count = await this.plugin.bulkRunner.bulk(items, 4, async media => this.refreshedAndKept(media, await this.plugin.tmdb.noteDetails(media.type, media.tmdbId ?? 0)), entries => this.announceSeasons(entries));
		if (count !== null) new Notice(t('refreshed', { count }));
	}

	// Everything an update would change, even what is usually skipped. Nothing is written. Null: stopped.
	async previewRefresh(items: Media[]): Promise<RefreshPreview[] | null> {
		return this.plugin.bulkRunner.exclusive(async progress => {
			const previews: RefreshPreview[] = [];
			let done = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					const preview = this.plugin.library.notes.preview(media, this.refreshed(media, await this.plugin.tmdb.noteDetails(media.type, media.tmdbId ?? 0), []));
					if (Object.keys(preview.after).length > 0) previews.push({ media, ...preview });
				} finally {
					progress.update(++done, items.length);
				}
			}, progress.isCancelled);
			if (progress.isCancelled()) return null;
			this.plugin.bulkRunner.reportFailures(failed);
			return previews.sort((a, b) => a.media.title.localeCompare(b.media.title));
		});
	}

	async applyRefresh(previews: RefreshPreview[]): Promise<void> {
		const chosen = new Map(previews.map(preview => [preview.media, preview]));
		const count = await this.plugin.bulkRunner.bulk(Array.from(chosen.keys()), 4, async media => {
			const preview = chosen.get(media);
			return current => preview ? stillWanted(current, preview, this.plugin.settings.refreshSkipped) : {};
		}, entries => this.announceSeasons(entries));
		if (count !== null) new Notice(t('refreshed', { count }));
	}
}
