import type { Episode } from './episodes';
import type { Media } from './media';

export interface Release {
	date: string;
	media: Media;
	// Empty for a film
	episodes: Episode[];
	// Chosen by the user, not announced
	isPlanned?: boolean;
}

// A season released at once is one line
export function groupReleases(media: Media, episodes: Episode[], today: string): Release[] {
	const days = new Map<string, Episode[]>();
	for (const episode of episodes) {
		if (episode.airDate !== null && episode.airDate >= today) days.set(episode.airDate, [...(days.get(episode.airDate) ?? []), episode]);
	}
	return Array.from(days, ([date, group]) => ({ date, media, episodes: group }));
}

const CHECK_DAYS = 7;
// A show can come back years after its end, but asking about all of them each time would be slow
export function isCheckDue(checkedOn: string, today: string): boolean {
	const days = (Date.parse(today) - Date.parse(checkedOn)) / 86_400_000;
	return !(days >= 0 && days < CHECK_DAYS);
}

export function episodeCode(episodes: Pick<Episode, 'season' | 'number'>[]): string {
	const [first] = episodes;
	const last = episodes[episodes.length - 1];
	if (!first || !last) return '';
	return `S${first.season}E${first.number}${last === first ? '' : `-${last.number}`}`;
}

interface CountryReleases {
	iso_3166_1: string;
	release_dates: { type: number; release_date: string }[];
}
// Types of TMDB: 2 and 3 are cinemas, 4 is online. Premieres (1) are not for the public.
export function releaseDateIn(countries: CountryReleases[], country: string): string | null {
	const dates = countries.find(({ iso_3166_1 }) => iso_3166_1 === country)?.release_dates ?? [];
	const earliest = (types: number[]) => dates.filter(({ type }) => types.includes(type)).map(({ release_date }) => release_date.slice(0, 10)).sort()[0];
	return earliest([2, 3]) ?? earliest([4]) ?? null;
}
