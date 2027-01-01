import { pictureUrl } from '../domain/poster';
import { parseMedia, WATCHED_STATUSES, type Media, type MediaType } from '../domain/media';
import { toList } from '../domain/frontmatter';
import { platformNames, withShownNames } from '../domain/names';
import { tmdbProperties } from '../domain/properties';
import { isRefused } from '../domain/refused';
import { normalize } from '../domain/search';
import { rate, tasteOf, type Reason } from '../domain/taste';
import type { ScreenModule } from '../module';
import { runPool } from '../../../core/pool';
import type { SearchResult } from '../domain/searchResult';
import { TmdbError, toResult } from '../providers/tmdb';
import type { Page } from '../ui/sheet';

export interface Idea {
	page: Page;
	title: string;
	year: string;
	poster: string | null;
	runtime: number | null;
	providers: string[];
	score: number;
	reasons: Reason[];
	media?: Media | null;
}

export interface Found { title: SearchResult; similarTo: string[] }

const SEEDS = 10;
const DETAILED = 24;
const MIN_VOTES = 50;
const LASTS = 60 * 60 * 1000;
// Before the type and the number of a title without a note
const IDEA = 'tmdb:';

// The page of a title, with or without a note
// Whether the library says what the user likes: their ratings or, without them, what they have seen
export const hasTaste = (plugin: ScreenModule) => plugin.library.all().some(({ rating, status, isFavorite, tmdbId }) =>
	tmdbId !== null && (plugin.shows('ratings') ? rating !== null : isFavorite || WATCHED_STATUSES.includes(status)));

export function pageOf({ path, type, tmdbId }: Media): Page {
	return path.startsWith(IDEA) && tmdbId !== null ? { kind: 'title', type, id: tmdbId } : { kind: 'media', path };
}

// New titles, close to what the user likes. Shared by “What to watch” and the games.
export class Suggestions {
	private current: Promise<Idea[]> | null = null;
	private since = 0;
	private made = '';
	private draw = 0;

	constructor(private readonly plugin: ScreenModule) {}

	isReady(): boolean {
		return this.current !== null && this.made === this.context() && Date.now() - this.since < LASTS;
	}

	// Titles and platforms depend on them
	private context(): string {
		return `${this.plugin.language()} ${this.plugin.settings.country}`;
	}

	get(): Promise<Idea[]> {
		if (this.current && this.isReady()) return this.current;
		const draw = ++this.draw;
		// Replaced while it was loading: what it has is not complete, wait for the next one
		const found: Promise<Idea[]> = this.discover(() => draw !== this.draw).then(ideas => draw === this.draw ? ideas : this.get());
		this.current = found;
		this.since = Date.now();
		this.made = this.context();
		// Nothing found or no connection: try again next time
		const forget = () => { if (this.current === found) this.current = null; };
		found.then(ideas => { if (ideas.length === 0) forget(); }, forget);
		return found;
	}

	renew(): void {
		this.draw++;
		this.current = null;
	}

	// A title added since is no longer a new idea
	async titles(): Promise<Media[]> {
		const { library } = this.plugin;
		const ideas = await this.get();
		return ideas.flatMap(({ media }) => media && !library.find(media.type, media.tmdbId ?? 0) && !this.isRefused(media.type, media.tmdbId)
			? [withShownNames(media, this.plugin.settings, this.plugin.language())] : []);
	}

	isRefused(type: MediaType, id: number | null): boolean {
		return this.plugin.shows('refuse') && isRefused(this.plugin.settings.refused, type, id);
	}

	async genreKey(): Promise<(name: string) => string> {
		const keys = await this.plugin.tmdb.genreKeys().catch(() => new Map<string, string>());
		return name => keys.get(normalize(name)) ?? name;
	}

	private async discover(isCancelled: () => boolean): Promise<Idea[]> {
		const { library, tmdb } = this.plugin;
		const taste = tasteOf(library.all());
		const known = library.all().filter(({ tmdbId }) => tmdbId !== null);
		// Without ratings, the favourites say what the user likes, else what they have seen
		const favourites = known.filter(({ isFavorite }) => isFavorite);
		const liked = this.plugin.shows('ratings') ? known.filter(({ rating }) => rating !== null && rating >= Math.max(3, taste.mean))
			: favourites.length > 0 ? favourites : known.filter(({ status }) => WATCHED_STATUSES.includes(status));
		if (liked.length === 0) return [];
		// A different draw each time, the best rated first in line
		const seeds = liked.map(media => ({ media, order: (media.rating ?? 0) + Math.random() * 2 })).sort((a, b) => b.order - a.order).slice(0, SEEDS).map(({ media }) => media);

		const found = new Map<string, Found>();
		let isStopped = false;
		const seedResult = await runPool(seeds, 4, async media => {
			const details = await tmdb.details(media.type, media.tmdbId ?? 0, true, false).catch((error: unknown) => {
				// The other titles would fail too
				if (error instanceof TmdbError && ['offline', 'invalid-key', 'missing-key'].includes(error.code)) isStopped = true;
				throw error;
			});
			for (const raw of details.recommendations?.results ?? []) {
				const title = toResult(raw, media.type);
				if (title.votes < MIN_VOTES || library.find(title.type, title.id) || this.isRefused(title.type, title.id)) continue;
				const id = `${title.type}-${title.id}`;
				const entry = found.get(id) ?? { title, similarTo: [] };
				entry.similarTo.push(media.title);
				found.set(id, entry);
			}
		}, () => isStopped || isCancelled());
		if (seedResult.done === 0 && seedResult.failed[0]) throw seedResult.failed[0].error;

		return this.describe((await this.sorted(Array.from(found.values()))).slice(0, DETAILED), isCancelled);
	}

	// The ones the user should like first, from the little a search says
	async sorted(titles: Found[]): Promise<Found[]> {
		const taste = tasteOf(this.plugin.library.all(), await this.genreKey());
		return titles.map(entry => ({
			entry, score: rate({ genres: entry.title.genreIds.map(String), directors: [], cast: [], average: entry.title.average, similarTo: entry.similarTo }, taste).score,
		})).sort((a, b) => b.score - a.score).map(({ entry }) => entry);
	}

	// Titles known by their number only. Their details bring the rest.
	async describeByNumber(titles: { type: MediaType; id: number }[], isCancelled: () => boolean): Promise<Idea[]> {
		const found: Found[] = [];
		const { done, failed } = await runPool(titles, 4, async ({ type, id }) => {
			found.push({ title: toResult(await this.plugin.tmdb.details(type, id), type), similarTo: [] });
		}, isCancelled);
		if (done === 0 && failed[0]) throw failed[0].error;
		return this.describe(found, isCancelled);
	}

	async describe(titles: Found[], isCancelled: () => boolean): Promise<Idea[]> {
		const { library, tmdb, settings } = this.plugin;
		const key = await this.genreKey();
		const fullTaste = tasteOf(library.all(), key);
		// Length, platforms and people are only in the details
		const ideas: Idea[] = [];
		await runPool(titles, 4, async ({ title, similarTo }) => {
			const details = await tmdb.details(title.type, title.id);
			const properties = tmdbProperties(title.type, details, this.plugin.language(), settings.country);
			ideas.push({
				// As if it had a note, for the games
				media: parseMedia(`${IDEA}${title.type}-${title.id}`, { ...properties, Type: title.type, Title: title.title, 'TMDB ID': title.id }),
				page: { kind: 'title', type: title.type, id: title.id },
				title: title.title,
				year: title.year,
				poster: title.posterPath && pictureUrl(title.posterPath, 'w185'),
				runtime: details.runtime || details.episode_run_time?.[0] || details.last_episode_to_air?.runtime || null,
				providers: platformNames(toList(properties['Available On']), settings),
				...rate({
					genres: toList(properties['Genre']), directors: toList(properties['Director']), cast: toList(properties['Cast']),
					average: details.vote_average ?? null, similarTo,
				}, fullTaste, key),
			});
		}, isCancelled);
		return ideas.sort((a, b) => b.score - a.score);
	}
}
