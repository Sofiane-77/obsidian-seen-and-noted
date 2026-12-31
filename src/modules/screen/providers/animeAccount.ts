import { AccountClient, type AccountStore } from './account';
import type { AnimeIds, AnimeList } from '../domain/anime';
import { malIndex, takesRating } from '../domain/malSend';
import { remoteKey, type LocalTitle } from '../domain/remote';
import type { HttpSend } from './jellyfin';

export interface AnimeHelp {
	list(): Promise<AnimeList>;
	seasons(tmdbId: number): Promise<{ season: number; episodes: number }[]>;
	seasonRating(title: LocalTitle, season: number): number | null;
}

// A site that only has anime, one title per season
export abstract class AnimeAccountClient extends AccountClient {
	readonly rules = { countsAgain: false, statuses: { Movie: ['Watchlist', 'Incomplete'], Series: ['Watchlist', 'In Progress', 'Paused', 'Incomplete', 'Watched'] } };
	private index: Map<string, { id: number; ids: AnimeIds }[]> | null = null;

	constructor(http: HttpSend, store: AccountStore, protected readonly help: AnimeHelp) {
		super(http, store);
	}

	// Its titles for one of the library. Empty: not an anime it has
	async partsOf(title: LocalTitle): Promise<{ id: number; ids: AnimeIds }[]> {
		this.index ??= malIndex(await this.help.list());
		return this.index.get(remoteKey(title)) ?? [];
	}

	// The rating of a whole show has no place where each season has its own
	async takesRating(title: LocalTitle): Promise<boolean> {
		return takesRating(title, await this.partsOf(title), season => this.help.seasonRating(title, season));
	}
}
