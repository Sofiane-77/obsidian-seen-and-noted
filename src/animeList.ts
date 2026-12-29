import { readAnimeList, type AnimeList } from './domain/anime';
import { t } from './i18n';
import type { HttpGet } from './tmdb';
import { UserError } from './userError';

// Says which title of TMDB is behind each one of MyAnimeList. Open data (ODbL), asked only to read such a file.
const URL = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json';

export class AnimeListClient {
	private list: AnimeList | null = null;

	constructor(private readonly get: HttpGet) {}

	// Kept until Obsidian is closed
	async load(): Promise<AnimeList> {
		if (this.list) return this.list;
		const response = await this.get(URL, {}).catch(() => null);
		const list = response?.status === 200 ? readAnimeList(response.json) : null;
		if (!list || list.size === 0) throw new UserError(t('animeListMissing'));
		return this.list = list;
	}
}
