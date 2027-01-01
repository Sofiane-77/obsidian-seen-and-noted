import type { Episode } from './episodes';
import { sanitizeFileName } from './filename';
import { toNumber, toText, type Frontmatter } from './frontmatter';

// The note of an episode or of a whole season (number: null), made only when it is asked for. It can be renamed and moved: its
// properties say what it is about. What was seen and rated stays in the note of the show.
export interface EpisodeId { show: number; season: number; number: number | null }

export const pageKey = ({ show, season, number }: EpisodeId) => `${show} S${season}${number === null ? '' : `E${number}`}`;

export function parsePage(properties: Frontmatter | undefined): EpisodeId | null {
	const kind = properties?.['seen-and-noted'];
	if (!properties || (kind !== 'episode' && kind !== 'season')) return null;
	const [show, season, number] = [properties['show_id'], properties['season'], properties['episode']].map(toNumber);
	if (kind === 'season') return show && season !== null && season !== undefined ? { show, season, number: null } : null;
	return show && number && season !== null && season !== undefined ? { show, season, number } : null;
}

export const pageName = (title: string, { season, number }: Pick<Episode, 'season' | 'number'>) => sanitizeFileName(`${sanitizeFileName(title, 100)} S${season}E${number}`);
export const tmdbEpisodeUrl = (show: number, { season, number }: Pick<Episode, 'season' | 'number'>) => `https://www.themoviedb.org/tv/${show}/season/${season}/episode/${number}`;

export function pageProperties(show: number, link: string, episode: Episode): Frontmatter {
	return {
		'seen-and-noted': 'episode', title: episode.name, show: link, show_id: show, season: episode.season, episode: episode.number,
		...(episode.airDate ? { aired: episode.airDate } : {}), url: tmdbEpisodeUrl(show, episode),
	};
}

export function pageBody({ overview }: Pick<Episode, 'overview'>): string {
	const text = toText(overview).replace(/\s+/g, ' ');
	return text ? `> ${text}\n\n` : '';
}

export interface SeasonInfo { season: number; name: string; episodes: Pick<Episode, 'airDate'>[] }
export const seasonPageName = (title: string, season: number) => sanitizeFileName(`${sanitizeFileName(title, 100)} S${season}`);

// Its rating is not copied: it stays with the show, where it can change
export function seasonPageProperties(show: number, link: string, { season, name, episodes }: SeasonInfo): Frontmatter {
	const aired = episodes.map(({ airDate }) => airDate).filter(Boolean).sort()[0];
	return {
		'seen-and-noted': 'season', title: name, show: link, show_id: show, season, episodes: episodes.length,
		...(aired ? { aired } : {}), url: `https://www.themoviedb.org/tv/${show}/season/${season}`,
	};
}
