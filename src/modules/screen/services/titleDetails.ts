import { backgroundDetails, keptChanges, tmdbDetails, type KeptDetails } from '../domain/keptDetails';
import { detailsFromNote, episodesBlock, readEpisodes, seasonsToRead, writeEpisodes, type KnownEpisodes } from '../domain/noteShow';
import { Notice } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { readSeen, type Episode } from '../domain/episodes';
import { type Media, type MediaType } from '../domain/media';
import { toText } from '../domain/frontmatter';
import { showProgress, imdbIdOf, type ShowProgress, type TmdbDetails } from '../domain/properties';
import { t } from '../i18n';
import { runPool } from '../../../core/pool';
import { UserError } from '../../../core/userError';
import { isImdbId } from '../providers/omdb';
import type { SearchResult } from '../domain/searchResult';
import { TmdbError } from '../providers/tmdb';
import type { ScreenModule } from '../module';

// What is known of a title: read from the sites or from its note, and kept there
export class TitleDetails {
	constructor(private readonly plugin: ScreenModule) {}

	// What was waiting to be written is not
	stop(): void {
		this.keeping.forEach(timer => window.clearTimeout(timer));
	}

	// Waiting a moment before what a sheet read is written
	private readonly keeping = new Set<number>();

	private readonly askedAgain = new Map<string, Promise<SearchResult | null>>();

	// How many episodes each season has on TMDB
	async seasonsOf(id: number): Promise<{ season: number; episodes: number }[]> {
		return ((await this.plugin.tmdb.details('Series', id)).seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
	}

	private readonly toKeep = new Map<string, Partial<KeptDetails>>();

	// What a sheet has just read elsewhere, when the note does not say it yet. The answers come one by one: written together, a moment later.
	keepDetails(media: Pick<Media, 'path'>, found: Partial<KeptDetails>): void {
		if (this.plugin.stopped.aborted || !this.plugin.shows('keepDetails')) return;
		if (!this.toKeep.has(media.path)) {
			const timer = window.setTimeout(() => {
				this.keeping.delete(timer);
			const all = this.toKeep.get(media.path) ?? {};
			this.toKeep.delete(media.path);
			// Deleted or renamed in the meantime
			if (!this.plugin.library.at(media.path)) return;
				this.plugin.completion.write(media, () => this.plugin.library.notes.update(media, note => keptChanges(note, all), true)).catch(error => console.warn('Seen & Noted: details not kept', error));
			}, 2500);
			this.keeping.add(timer);
		}
		this.toKeep.set(media.path, { ...this.toKeep.get(media.path), ...found });
	}

	// For a title that was just added, without its sheet
	async gatherDetails(media: Pick<Media, 'path' | 'type'>, details: TmdbDetails): Promise<void> {
		if (!this.plugin.shows('keepDetails')) return;
		const [ratings, background] = await Promise.all([this.quickDetails(media.type, details), this.plugin.shows('awards') || this.plugin.shows('sourceBook') ? this.plugin.wikidata.background(media.type, details.id) : null]);
		this.keepDetails(media, { ...ratings, ...(background ? backgroundDetails(background) : {}) });
		if (media.type === 'Series') await this.keepEpisodes(media, details).catch(error => console.warn('Seen & Noted: episodes not kept', error));
	}

	async showFromNote(media: Media): Promise<TmdbDetails | null> {
		const file = this.plugin.library.notes.file(media);
		if (!file || media.type !== 'Series') return null;
		return detailsFromNote(media, this.plugin.library.notes.frontmatter(media), readEpisodes(await this.plugin.app.vault.cachedRead(file)));
	}

	// A show that TMDB does not have: from the site where it was found, else from its note
	async unlinkedDetails(media: Media): Promise<TmdbDetails | null> {
		const fresh = media.foundOn && this.plugin.shows('searchElsewhere') ? await this.plugin.elsewhere.details(media.type, media.foundOn).catch(() => null) : null;
		if (!fresh || (media.type === 'Series' && (fresh.seasons ?? []).length === 0)) return this.showFromNote(media);
		void this.keepProgress(media, fresh).catch(error => console.warn('Seen & Noted: episodes not kept', error));
		return fresh;
	}

	// New episodes of a show that TMDB does not have
	private async keepProgress(media: Media, details: TmdbDetails): Promise<void> {
		if (media.type !== 'Series') return;
		const current = this.plugin.library.notes.frontmatter(media);
		const changes = Object.fromEntries(Object.entries(showProgress(details)).filter(([name, value]) => toText(current[name]) !== toText(value)));
		if (Object.keys(changes).length > 0) await this.plugin.completion.write(media, () => this.plugin.library.notes.update(media, changes, true));
		await this.keepEpisodes(media, details);
	}

	// Asked once until Obsidian is closed. Null: TMDB still does not have it.
	nowOnTmdb(media: Media): Promise<SearchResult | null> {
		const { type, title, year, imdbId, foundOn, path } = media;
		if (!this.plugin.settings.apiKey || !this.plugin.shows('searchElsewhere') || (!foundOn && !imdbId)) return Promise.resolve(null);
		const asked = this.askedAgain.get(path);
		if (asked) return asked;
		const answer = (async () => {
			const details = !imdbId && foundOn ? await this.plugin.elsewhere.details(type, foundOn) : null;
			const found = await this.plugin.elsewhere.onTmdb({ type, title, others: [media.originalTitle, ...media.aliases].filter(Boolean), page: foundOn, year: year === null ? '' : String(year), imdbId: imdbId || (details ? imdbIdOf(details) : ''), tvdbId: details?.external_ids?.tvdb_id ?? null }, null, true);
			return found?.type === type && !this.plugin.library.find(type, found.id) ? found : null;
		})();
		this.askedAgain.set(path, answer);
		// Offline: another time
		answer.catch(() => this.askedAgain.delete(path));
		return answer;
	}

	// From TMDB, else from the note
	async showDetails(media: Media, { isFull = false } = {}): Promise<TmdbDetails> {
		if (media.tmdbId === null) return this.ownDetails(media);
		try {
			return await this.plugin.tmdb.details(media.type, media.tmdbId, isFull, true);
		} catch (error) {
			return this.fromNote(media, error);
		}
	}

	// Where a show stands, for the lists of what comes next: the note answers only when TMDB no longer has it
	async followDetails(media: Media): Promise<ShowProgress> {
		if (media.tmdbId === null) return this.ownDetails(media);
		try {
			return await this.plugin.tmdb.progress(media.tmdbId, true);
		} catch (error) {
			if (!(error instanceof TmdbError) || error.code !== 'not-found') throw error;
			return this.fromNote(media, error);
		}
	}

	// A show that TMDB does not have
	private async ownDetails(media: Media): Promise<TmdbDetails> {
		const own = await this.unlinkedDetails(media);
		if (!own) throw new UserError(t('widgetNoEpisodes', { title: media.title }));
		return own;
	}

	private async fromNote(media: Media, error: unknown): Promise<TmdbDetails> {
		const known = error instanceof TmdbError ? await this.showFromNote(media) : null;
		if (!known) throw error;
		return known;
	}

	async season(details: ShowProgress, number: number): Promise<Episode[]> {
		return details.note_episodes ? details.note_episodes.get(number) ?? [] : this.plugin.tmdb.season(details.id, number);
	}

	private keepsEpisodes(): boolean {
		return this.plugin.shows('keepDetails') && this.plugin.settings.keepEpisodes;
	}

	// The names and dates of the episodes, in the folded block of the note. Only the seasons that can have changed are read again.
	async keepEpisodes(media: Pick<Media, 'path'>, details: TmdbDetails, isAll = false): Promise<[string, string] | null> {
		const file = this.plugin.library.notes.file(media);
		if (!file || !this.keepsEpisodes() || (details.note_episodes && !details.found_on)) return null;
		const recent = toLocalDate(new Date(Date.now() - 30 * 86_400_000));
		const wanted = seasonsToRead(details.seasons, readEpisodes(await this.plugin.app.vault.cachedRead(file)), recent, isAll);
		if (wanted.length === 0) return null;
		const found: KnownEpisodes = new Map();
		for (const season of wanted) found.set(season, await this.season(details, season));
		// Turned off or removed in the meantime
		if (!this.keepsEpisodes()) return null;
		return this.plugin.completion.write(media, () => this.plugin.library.writeEpisodes(media.path, known => {
			found.forEach((episodes, season) => { if (episodes.length > 0) known.set(season, episodes); });
			return writeEpisodes(known, t('episodes'), season => season === 0 ? t('specials') : t('season', { number: season }));
		}));
	}

	async keepAllEpisodes(): Promise<void> {
		const items = this.plugin.library.all().filter(({ type, tmdbId }) => type === 'Series' && tmdbId !== null);
		const count = await this.eachNote(items, async media => {
			try {
				return await this.keepEpisodes(media, await this.plugin.tmdb.details('Series', media.tmdbId ?? 0));
			} catch (error) {
				// Its note is all there is
				if (error instanceof TmdbError && error.code === 'not-found') return null;
				throw error;
			}
		});
		if (count !== null) new Notice(count > 0 ? t('refreshed', { count }) : t('refreshNothing'));
	}

	async removeEpisodes(): Promise<void> {
		const count = await this.eachNote(this.plugin.library.all().filter(({ type }) => type === 'Series'), async media => {
			const file = this.plugin.library.notes.file(media);
			return file && episodesBlock(await this.plugin.app.vault.cachedRead(file)) ? this.plugin.library.writeEpisodes(media.path, null) : null;
		});
		if (count !== null) new Notice(count > 0 ? t('refreshed', { count }) : t('refreshNothing'));
	}

	// How many notes changed. null: stopped.
	private async eachNote(items: Media[], change: (media: Media) => Promise<unknown>): Promise<number | null> {
		return this.plugin.bulkRunner.exclusive(async progress => {
			let count = 0;
			let done = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					if (await change(media)) count++;
				} finally {
					progress.update(++done, items.length);
				}
			}, progress.isCancelled);
			this.plugin.bulkRunner.reportFailures(failed);
			return count;
		});
	}

	// Cinemeta only: OMDb counts its answers
	async quickDetails(type: MediaType, details: TmdbDetails): Promise<Partial<KeptDetails>> {
		if (!this.plugin.shows('keepDetails')) return {};
		const imdbId = imdbIdOf(details);
		return { ...tmdbDetails(details, this.plugin.settings.keepRoles), imdb: this.plugin.shows('otherRatings') && isImdbId(imdbId) ? await this.plugin.cinemeta.imdbRating(type, imdbId) : null };
	}

	// Before a journey: what is to watch and what is in progress, as if each sheet had been opened
	async keepSheets(): Promise<void> {
		const items = this.plugin.library.all().filter(({ status, tmdbId }) => tmdbId !== null && ['In Progress', 'Watchlist'].includes(status))
			.sort((a, b) => a.status.localeCompare(b.status)).slice(0, this.plugin.settings.offlineSize);
		await this.plugin.bulkRunner.exclusive(async progress => {
			let count = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					await this.keepSheet(media);
				} finally {
					progress.update(++count, items.length);
				}
			}, progress.isCancelled);
			this.plugin.bulkRunner.reportFailures(failed);
			new Notice(t('offlineReady', { count: Math.max(0, count - failed.length) }));
		});
	}

	private async keepSheet(media: Media): Promise<void> {
		const details = await this.plugin.tmdb.details(media.type, media.tmdbId ?? 0, true, false);
		if (details.belongs_to_collection) await this.plugin.tmdb.collection(details.belongs_to_collection.id);
		if (media.type === 'Series') await this.keepSeasons(media, details);
	}

	// The season being watched and the last one: an episode can then be ticked without a connection
	async keepSeasons(media: Media, details: TmdbDetails): Promise<void> {
		if (!this.plugin.shows('offlineSheets')) return;
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })).filter(({ season }) => season > 0).sort((a, b) => a.season - b.season);
		const seen = readSeen(this.plugin.library.notes.frontmatter(media), seasons);
		const current = seasons.find(({ season, episodes }) => (seen.get(season)?.size ?? 0) < episodes);
		if (current) await this.plugin.tmdb.season(details.id, current.season);
		await this.plugin.episodes.countAired(details);
	}
}
