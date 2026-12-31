import { readAnimeList, type AnimeList, type AnimeSite } from '../domain/anime';
import { t } from '../i18n';
import type { HttpGet } from './tmdb';
import { UserError } from '../../../core/userError';

// Says which title of TMDB is behind each one of MyAnimeList, AniList and Kitsu. Open data (ODbL), asked only for these sites.
const URL = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json';

export class AnimeListClient {
	private lists: Record<AnimeSite, AnimeList> | null = null;

	constructor(private readonly get: HttpGet) {}

	// Kept until Obsidian is closed
	async load(site: AnimeSite = 'mal_id'): Promise<AnimeList> {
		if (this.lists) return this.lists[site];
		const response = await this.get(URL, {}).catch(() => null);
		const json = response?.status === 200 ? response.json : null;
		const lists = { mal_id: readAnimeList(json), anilist_id: readAnimeList(json, 'anilist_id'), kitsu_id: readAnimeList(json, 'kitsu_id') };
		if (lists[site].size === 0) throw new UserError(t('animeListMissing'));
		this.lists = lists;
		return lists[site];
	}
}
