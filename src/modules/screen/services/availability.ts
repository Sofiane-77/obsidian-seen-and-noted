import { arrivals, checkTitle, type TitleState } from '../domain/availability';
import { toLocalDate } from '../domain/dates';
import { mediaKey, type Media } from '../domain/media';
import { platformNames } from '../domain/names';
import type { ScreenModule } from '../module';
import type { Library } from '../library';
import type { SeenAndNotedSettings } from '../settings';
import type { JsonFile } from './jsonFile';
import { runPool } from '../../../core/pool';
import { TmdbError } from '../providers/tmdb';

export interface State {
	// Day of the last complete check
	date: string;
	country: string;
	titles: Record<string, TitleState>;
}
export interface Arrival { media: Media; platforms: string[]; since: string }

export interface AvailabilityNeeds extends Pick<ScreenModule, 'myPlatforms' | 'tmdb'> {
	library: Pick<Library, 'all'>;
	settings: Pick<SeenAndNotedSettings, 'apiKey' | 'country' | 'platformAlerts' | 'platforms' | 'hiddenFeatures' | 'mergeChannels'>;
}

// Its memory is a file of the plugin: the notes are never changed
export class Availability {
	private state: State | null = null;
	private running: Promise<Arrival[]> | null = null;

	constructor(private readonly plugin: AvailabilityNeeds, private readonly file: JsonFile<Partial<State>>) {}

	private readonly nameOf = (name: string) => platformNames([name], this.plugin.settings)[0] ?? name;

	private async load(): Promise<State> {
		if (this.state) return this.state;
		// Unreadable: start again
		const saved = await this.file.read();
		return this.state ??= { date: saved?.date ?? '', country: saved?.country ?? '', titles: saved?.titles ?? {} };
	}

	private async save(state: State): Promise<void> {
		this.state = state;
		await this.file.write(state);
	}

	private watchlist(): Media[] {
		return this.plugin.library.all().filter(({ status, tmdbId }) => status === 'Watchlist' && tmdbId !== null);
	}

	async isDue(): Promise<boolean> {
		const { settings } = this.plugin;
		if (!settings.platformAlerts || !settings.apiKey || settings.platforms.length === 0 || this.watchlist().length === 0) return false;
		const { date, country } = await this.load();
		return date !== toLocalDate(new Date()) || country !== settings.country;
	}

	// Returns what has just arrived
	check(isCancelled: () => boolean): Promise<Arrival[]> {
		return this.running ??= this.run(isCancelled).finally(() => { this.running = null; });
	}

	private async run(isCancelled: () => boolean): Promise<Arrival[]> {
		const { settings, tmdb } = this.plugin;
		const { country } = settings;
		const old = await this.load();
		const known = old.country === country ? old.titles : {};
		const today = toLocalDate(new Date());
		const items = this.watchlist();
		const titles: Record<string, TitleState> = {};
		const found: Arrival[] = [];
		// Without a connection or a valid key, the other titles would fail too
		let fatal: TmdbError | null = null;
		const { failed } = await runPool(items, 4, async media => {
			const key = mediaKey(media.type, media.tmdbId ?? 0);
			const before = known[key];
			if (before) titles[key] = before;
			try {
				const platforms = await tmdb.platforms(media.type, media.tmdbId ?? 0, country);
				const after = titles[key] = checkTitle(before, platforms, today);
				const mine = this.plugin.myPlatforms();
				const known = before && before.checked === today ? arrivals(before, mine, today, this.nameOf)?.platforms ?? [] : [];
				const added = mine.filter(name => !known.includes(name) && arrivals(after, [name], today, this.nameOf)?.since === today);
				if (added.length > 0) found.push({ media, platforms: added, since: today });
			} catch (error) {
				if (error instanceof TmdbError && ['offline', 'invalid-key', 'missing-key'].includes(error.code)) fatal ??= error;
				// Removed from TMDB: it would fail every day
				if (!(error instanceof TmdbError && error.code === 'not-found')) throw error;
			}
		}, () => fatal !== null || isCancelled());
		if (isCancelled()) return [];
		// Titles that were not reached keep what was known
		for (const { type, tmdbId } of items) {
			const key = mediaKey(type, tmdbId ?? 0);
			const before = known[key];
			if (before) titles[key] ??= before;
		}
		await this.save({ date: failed.length === 0 ? today : old.date, country, titles });
		if (failed[0] && failed.length === items.length) throw failed[0].error;
		return found.sort((a, b) => a.media.title.localeCompare(b.media.title));
	}

	async news(): Promise<Arrival[]> {
		const { titles, country } = await this.load();
		const { settings } = this.plugin;
		if (country !== settings.country) return [];
		const today = toLocalDate(new Date());
		return this.watchlist().flatMap(media => {
			const state = titles[mediaKey(media.type, media.tmdbId ?? 0)];
			const arrival = state && arrivals(state, this.plugin.myPlatforms(), today, this.nameOf);
			return arrival ? [{ media, ...arrival }] : [];
		}).sort((a, b) => b.since.localeCompare(a.since) || a.media.title.localeCompare(b.media.title));
	}

	async dismiss(media: Media): Promise<void> {
		const state = await this.load();
		const title = state.titles[mediaKey(media.type, media.tmdbId ?? 0)];
		if (!title) return;
		title.news = {};
		await this.save(state);
	}
}
