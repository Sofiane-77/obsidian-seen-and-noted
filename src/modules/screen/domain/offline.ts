import type { RawTitle, TmdbDetails } from './properties';

// What a sheet needs to be drawn again without a connection, and nothing else: the answers of TMDB are ten times bigger.
export const OFFLINE_SIZES = [100, 300, 1000] as const;
// TMDB asks not to keep its data longer than six months
export const KEPT_DAYS = 180;
const DAY = 86_400_000;
export const isTooOld = (at: number, now: number) => now - at > KEPT_DAYS * DAY || at > now + DAY;

const CAST = 80;
const SIMILAR = 15;
// They are the ones the sheet falls back on, for the age
const AGE_COUNTRIES = ['US', 'GB', 'FR', 'DE'];

const only = <T extends { iso_3166_1?: string }>(list: T[] | undefined, country: string) => (list ?? []).filter(({ iso_3166_1: code }) => code === country || AGE_COUNTRIES.includes(code ?? ''));
const smallTitle = ({ id, media_type, title, name, release_date, first_air_date, poster_path, genre_ids, vote_average, vote_count, character, job }: RawTitle): RawTitle =>
	({ id, media_type, title, name, release_date, first_air_date, poster_path, genre_ids, vote_average, vote_count, character, job });

export function smallDetails(details: TmdbDetails, country: string): TmdbDetails {
	const { credits, recommendations, release_dates, content_ratings, videos, 'watch/providers': providers } = details;
	const mine = providers?.results?.[country];
	return {
		...details,
		credits: {
			cast: (credits?.cast ?? []).slice(0, CAST).map(({ id, name, character, profile_path }) => ({ id, name, character, profile_path })),
			crew: (credits?.crew ?? []).filter(({ job }) => ['Director', 'Screenplay', 'Writer', 'Teleplay', 'Author', 'Story'].includes(job ?? '')).map(({ id, name, job }) => ({ id, name, job })),
		},
		recommendations: { results: (recommendations?.results ?? []).slice(0, SIMILAR).map(smallTitle) },
		videos: { results: (videos?.results ?? []).filter(({ type }) => type === 'Trailer').slice(0, 5) },
		...(release_dates ? { release_dates: { results: only(release_dates.results, country) } } : {}),
		...(content_ratings ? { content_ratings: { results: only(content_ratings.results, country) } } : {}),
		'watch/providers': { results: mine ? { [country]: { flatrate: (mine.flatrate ?? []).map(({ provider_name }) => ({ provider_name })) } } : {} },
	};
}

export interface Kept { key: string; at: number; isMain: boolean }

// The ones to let go: too old, then the oldest above the size. Seasons and sagas are small and come with a sheet.
export function toForget(all: readonly Kept[], size: number, now: number): string[] {
	const old = all.filter(({ at }) => isTooOld(at, now));
	const left = all.filter(kept => !old.includes(kept)).sort((a, b) => b.at - a.at);
	return [...old, ...left.filter(({ isMain }) => isMain).slice(size), ...left.filter(({ isMain }) => !isMain).slice(size * 4)].map(({ key }) => key);
}
