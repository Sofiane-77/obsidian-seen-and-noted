import { parseDate } from './dates';
import type { Episode, SeenEpisodes } from './episodes';

// Other ways to cut a show, from TMDB: story arcs, order of the DVDs… Only the display changes:
// an episode keeps its season and its number, and so does what is written in the note.
export interface EpisodeOrder {
	id: string;
	name: string;
	// 1 to 7, see https://developer.themoviedb.org/reference/tv-episode-group-details
	type: number;
}

export interface EpisodeGroup {
	id: string;
	name: string;
	episodes: Episode[];
	// Their numbers in this order, when they do not start from 1
	places?: number[];
}

export interface RawOrder { id?: string; name?: string; type?: number; group_count?: number; episode_count?: number }
export interface RawGroup {
	id?: string;
	name?: string;
	order?: number;
	episodes?: { season_number?: number; episode_number?: number; name?: string; air_date?: string | null; runtime?: number | null; overview?: string; order?: number }[];
}

export function readOrders(raw: RawOrder[] | undefined): EpisodeOrder[] {
	return (raw ?? []).flatMap(({ id, name, type, group_count: groups, episode_count: episodes }) =>
		id && groups && episodes ? [{ id, name: name?.trim() ?? '', type: type ?? 0 }] : []);
}

export function readGroups(raw: RawGroup[] | undefined): EpisodeGroup[] {
	const byOrder = (a: { order?: number }, b: { order?: number }) => (a.order ?? 0) - (b.order ?? 0);
	const groups = [...(raw ?? [])].sort(byOrder).map((group, i) => ({
		id: group.id ?? String(i),
		name: group.name?.trim() ?? '',
		episodes: [...(group.episodes ?? [])].sort(byOrder).flatMap((episode): Episode[] => episode.season_number === undefined || episode.episode_number === undefined ? [] : [{
			season: episode.season_number,
			number: episode.episode_number,
			name: episode.name ?? '',
			airDate: parseDate(episode.air_date),
			runtime: episode.runtime ?? null,
			overview: episode.overview ?? '',
		}]),
	})).filter(({ episodes }) => episodes.length > 0);
	// Specials last, as in the seasons
	const isSpecial = ({ episodes }: EpisodeGroup) => episodes.every(({ season }) => season === 0);
	return [...groups.filter(group => !isSpecial(group)), ...groups.filter(isSpecial)];
}

const isSeen = (seen: SeenEpisodes, { season, number }: Episode) => seen.get(season)?.has(number) ?? false;

export const countSeenIn = (episodes: Episode[], seen: SeenEpisodes) => episodes.filter(episode => isSeen(seen, episode)).length;

// Specials never block what comes next
export function nextInOrder(groups: EpisodeGroup[], seen: SeenEpisodes): { episode: Episode; group: EpisodeGroup } | null {
	for (const group of groups) {
		const episode = group.episodes.find(item => item.season > 0 && !isSeen(seen, item));
		if (episode) return { episode, group };
	}
	return null;
}

export function untilInOrder(groups: EpisodeGroup[], until: Episode): Episode[] {
	const all = groups.flatMap(({ episodes }) => episodes);
	const last = all.findIndex(({ season, number }) => season === until.season && number === until.number);
	return all.slice(0, last + 1).filter(({ season }) => season > 0);
}
