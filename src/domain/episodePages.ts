import type { Episode } from './episodes';
import { sanitizeFileName } from './filename';
import { toNumber, toText, type Frontmatter } from './media';

// The note of an episode, made only when it is asked for. It can be renamed and moved: its
// properties say what it is about. What was seen and rated stays in the note of the show.
export interface EpisodeId { show: number; season: number; number: number }

export const pageKey = ({ show, season, number }: EpisodeId) => `${show} S${season}E${number}`;

export function parsePage(properties: Frontmatter | undefined): EpisodeId | null {
	if (properties?.['seen-and-noted'] !== 'episode') return null;
	const [show, season, number] = [properties['show_id'], properties['season'], properties['episode']].map(toNumber);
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
