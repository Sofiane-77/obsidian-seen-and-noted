import { isStandIn, pictureUrl } from './poster';
import { ageRating, type RawAges } from './ageRating';
import type { RawOrder } from './episodeOrder';
import { latinTitle } from './latinTitle';
import type { ElsewhereSource } from './elsewhere';
import type { Episode } from './episodes';
import { seasonsText } from './noteShow';
import { DEFAULT_TAG, keepOwn, meaningOf, type Media, type MediaType } from './media';
import { toList, toText, type Frontmatter } from './frontmatter';

interface Named { name: string }
export interface CastMember extends Named { id: number; character?: string; profile_path?: string | null }
export interface CrewMember extends Named { id: number; job?: string }
export interface TmdbSeason { season_number: number; name?: string; episode_count?: number; air_date?: string | null }
export interface RawTitle {
	id: number;
	media_type?: string;
	title?: string;
	original_title?: string;
	name?: string;
	original_name?: string;
	release_date?: string;
	first_air_date?: string;
	poster_path?: string | null;
	overview?: string;
	genre_ids?: number[];
	vote_average?: number;
	vote_count?: number;
	character?: string;
	job?: string;
}
interface AlternativeTitle { iso_3166_1?: string; title: string; type?: string }
export interface TmdbDetails extends RawAges {
	id: number;
	title?: string;
	name?: string;
	original_title?: string;
	original_name?: string;
	original_language?: string;
	origin_country?: string[];
	production_countries?: { iso_3166_1: string }[];
	overview?: string;
	poster_path?: string | null;
	backdrop_path?: string | null;
	tagline?: string;
	status?: string;
	seasons?: TmdbSeason[];
	next_episode_to_air?: { season_number: number; episode_number: number; air_date?: string | null } | null;
	recommendations?: { results?: RawTitle[] };
	genres?: Named[];
	runtime?: number | null;
	episode_run_time?: number[];
	release_date?: string;
	first_air_date?: string;
	last_air_date?: string | null;
	last_episode_to_air?: { runtime?: number | null; season_number?: number; episode_number?: number } | null;
	in_production?: boolean;
	number_of_episodes?: number;
	number_of_seasons?: number;
	vote_average?: number;
	vote_count?: number;
	popularity?: number;
	budget?: number;
	revenue?: number;
	belongs_to_collection?: (Named & { id: number }) | null;
	// Not from TMDB as is: its place among the films of the saga, when a note is written
	saga_number?: number;
	// Not from TMDB: what the note knows, when TMDB does not answer
	note_episodes?: Map<number, Episode[]>;
	// Not from TMDB: the site that knows a title that TMDB does not have
	found_on?: ElsewhereSource;
	production_companies?: Named[];
	networks?: Named[];
	created_by?: (Named & { id: number })[];
	credits?: { cast?: CastMember[]; crew?: CrewMember[] };
	videos?: { results?: { type?: string; site?: string; key?: string; iso_639_1?: string }[] };
	// "titles" for a film, "results" for a show
	alternative_titles?: { titles?: AlternativeTitle[]; results?: AlternativeTitle[] };
	episode_groups?: { results?: RawOrder[] };
	imdb_id?: string | null;
	external_ids?: { imdb_id?: string | null; tvdb_id?: number | null };
	'watch/providers'?: { results?: Record<string, { flatrate?: { provider_name: string }[] }> };
}

// What is followed of a show: how far it is and what comes. Small enough to keep one for every show of a large library.
export type ShowProgress = Pick<TmdbDetails, 'id' | 'seasons' | 'next_episode_to_air' | 'in_production' | 'number_of_episodes' | 'note_episodes' | 'found_on'>;

export function progressOf({ id, seasons, next_episode_to_air: next, in_production, number_of_episodes }: TmdbDetails): ShowProgress {
	return {
		id, in_production, number_of_episodes,
		seasons: seasons?.map(({ season_number, episode_count, air_date }) => ({ season_number, episode_count, air_date })),
		next_episode_to_air: next && { season_number: next.season_number, episode_number: next.episode_number, air_date: next.air_date },
	};
}

// Who wrote the script. The story alone counts when TMDB names nobody else, the author of the book never does.
const SCRIPT = ['Screenplay', 'Writer', 'Teleplay', 'Author'];
export const isWriting = (job: string | undefined) => job === 'Story' || SCRIPT.includes(job ?? '');

// None for a show: its creators are already there, and TMDB only knows the writers of some episodes
export function writersOf(type: MediaType, { credits }: TmdbDetails): CrewMember[] {
	if (type === 'Series') return [];
	const crew = credits?.crew ?? [];
	const script = crew.filter(({ job }) => SCRIPT.includes(job ?? ''));
	// The same person can be there for the story and for the script
	return Array.from(new Map((script.length > 0 ? script : crew.filter(({ job }) => job === 'Story')).map(member => [member.id, member])).values()).slice(0, 5);
}

export const imdbIdOf = ({ imdb_id, external_ids }: TmdbDetails) => imdb_id || external_ids?.imdb_id || '';

const names = (items: Named[] | undefined, limit?: number) => (items ?? []).slice(0, limit).map(item => item.name).join(', ');

// Where a show was made for. A long list only names the channels of each region.
export const studiosOf = ({ production_companies: companies }: TmdbDetails): string[] => (companies ?? []).slice(0, 2).map(({ name }) => name);
export const networksOf = ({ networks }: TmdbDetails): string[] => (networks ?? []).slice(0, 3).map(({ name }) => name);

export function detailsTitle(details: TmdbDetails): string {
	return details.title || details.name || details.original_title || details.original_name || String(details.id);
}

// Where it comes from. The countries that only gave money come after, when TMDB knows nothing else.
export function originCountries({ origin_country = [], production_countries = [] }: TmdbDetails): string {
	return (origin_country.length > 0 ? origin_country : production_countries.map(({ iso_3166_1 }) => iso_3166_1)).join(', ');
}

function trailerUrl(details: TmdbDetails, language: string): string {
	const trailers = (details.videos?.results ?? []).filter(video => video.type === 'Trailer' && video.site === 'YouTube' && video.key);
	const trailer = trailers.find(video => video.iso_639_1 === language.slice(0, 2)) ?? trailers[0];
	return trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : '';
}

// What the name of a note can be made of
export function tmdbTitle(type: MediaType, details: TmdbDetails, language: string, country: string): Frontmatter {
	return { Title: detailsTitle(details), ...tmdbProperties(type, details, language, country) };
}

// Everything that comes from TMDB. What the user decides (rating, status, dates) is never in here.
export function tmdbProperties(type: MediaType, details: TmdbDetails, language: string, country: string): Frontmatter {
	const isMovie = type === 'Movie';
	const directors = (details.credits?.crew ?? []).filter(member => member.job === 'Director');
	const latin = latinTitle(details);
	const writers = names(writersOf(type, details));
	const imdbId = imdbIdOf(details);
	const age = ageRating(details, country);
	const seasons = isMovie ? '' : seasonsText(details.seasons);
	const network = isMovie ? '' : networksOf(details).join(', ');
	return {
		original_title: details.original_title ?? details.original_name ?? '',
		// Most titles do not need it: no empty property
		...(latin ? { latin_title: latin } : {}),
		Poster: details.poster_path ? pictureUrl(details.poster_path, 'original') : '',
		Genre: names(details.genres),
		...(isMovie ? { Duration: `${details.runtime ?? 0} minutes` } : { 'First Air Date': details.first_air_date ?? '' }),
		'Avg vote': details.vote_average ?? 0,
		Popularity: details.popularity ?? 0,
		Cast: names(details.credits?.cast, 10),
		Director: names(isMovie ? directors : details.created_by),
		...(writers ? { Writer: writers } : {}),
		original_language: details.original_language ?? '',
		origin_country: originCountries(details),
		overview: details.overview ?? '',
		trailer: trailerUrl(details, language),
		...(isMovie ? { budget: details.budget ?? 0, revenue: details.revenue ?? 0 } : {}),
		...(imdbId ? { imdb_id: imdbId } : {}),
		...(age ? { age_rating: age.age } : {}),
		belongs_to_collection: details.belongs_to_collection?.name ?? '',
		...(isMovie && details.saga_number ? { saga_number: details.saga_number } : {}),
		production_company: names(details.production_companies, 2),
		...(network ? { network } : {}),
		'Available On': (details['watch/providers']?.results?.[country]?.flatrate ?? []).map(provider => provider.provider_name).join(', '),
		...(isMovie ? { release_date: details.release_date ?? '' } : {
			total_episodes: details.number_of_episodes ?? 0,
			total_seasons: details.number_of_seasons ?? 0,
			...(seasons ? { season_episodes: seasons } : {}),
			episode_runtime: details.episode_run_time?.[0] ?? details.last_episode_to_air?.runtime ?? null,
			last_episode_date: details.last_air_date ?? '',
			in_production: details.in_production ? 'Yes' : 'No',
		}),
	};
}

export interface UserChoices {
	status: string;
	rating: number | null;
	watched: string[];
	// When it was not the same day
	started?: string;
	people?: string[];
	place?: string;
	// The day it will be watched
	planned?: string;
	// About the first viewing. Without a date, it goes in the text of the note
	comment?: string;
}

export function newNoteProperties(type: MediaType, details: TmdbDetails, choices: UserChoices, language: string, country: string): Frontmatter {
	const title = detailsTitle(details);
	const original = details.original_title || details.original_name;
	return {
		Title: title,
		...(original && original !== title ? { aliases: [original] } : {}),
		Rating: choices.rating ?? 0,
		Status: choices.status,
		watched: choices.watched,
		Type: type,
		'TMDB ID': details.id,
		tags: [DEFAULT_TAG, type],
		...tmdbProperties(type, details, language, country),
		...(type === 'Series' ? { episodes_seen: 0 } : {}),
	};
}

const isNothing = (value: unknown) => isEmpty(value) || value === 0 || value === '0 minutes';
const ALWAYS = ['Rating', 'watched', 'Poster'];

// From another site: no number of TMDB, its page there instead. What that site does not say is not written.
export function elsewhereProperties(type: MediaType, details: TmdbDetails, page: string, choices: UserChoices, language: string, country: string): Frontmatter {
	const { 'TMDB ID': _, episodes_seen: __, ...properties } = newNoteProperties(type, details, choices, language, country);
	const isDone = ['Watched', 'Complete'].includes(meaningOf(choices.status));
	return {
		...Object.fromEntries(Object.entries(properties).filter(([name, value]) => ALWAYS.includes(name) || !isNothing(value))),
		found_on: page,
		...(type === 'Series' ? { episodes_seen: isDone ? details.number_of_episodes ?? 0 : 0 } : {}),
	};
}

// What moves while a show goes on
export function showProgress(details: TmdbDetails): Frontmatter {
	const seasons = seasonsText(details.seasons);
	return seasons ? { season_episodes: seasons, total_episodes: details.number_of_episodes ?? 0, total_seasons: details.number_of_seasons ?? 0, last_episode_date: details.last_air_date ?? '', in_production: details.in_production ? 'Yes' : 'No' } : {};
}

// What the user typed about a title that TMDB does not know
export interface ByHand { type: MediaType; title: string; year: string; minutes: string; episodes: string; directors: string; genres: string }

export function handProperties({ type, title, year, minutes, episodes, directors, genres }: ByHand, choices: UserChoices): Frontmatter {
	const isMovie = type === 'Movie';
	const length = Math.floor(Number(minutes)) || 0;
	const total = Math.floor(Number(episodes)) || 0;
	return {
		Title: title,
		Rating: choices.rating ?? 0,
		Status: choices.status,
		watched: choices.watched,
		Type: type,
		tags: [DEFAULT_TAG, type],
		...(genres ? { Genre: genres } : {}),
		...(directors ? { Director: directors } : {}),
		// Only the year is known: no day is made up
		...(/^\d{4}$/.test(year) ? { [isMovie ? 'release_date' : 'First Air Date']: year } : {}),
		...(length > 0 ? isMovie ? { Duration: `${length} minutes` } : { episode_runtime: length } : {}),
		...(isMovie ? {} : { ...(total > 0 ? { total_episodes: total } : {}), episodes_seen: ['Watched', 'Complete'].includes(meaningOf(choices.status)) ? total : 0 }),
	};
}

// A show without a list of episodes: only how many were seen
export function handProgress({ statusText, episodesTotal }: Pick<Media, 'statusText' | 'episodesTotal'>, seen: number): Frontmatter {
	const count = Math.max(0, Math.min(Math.floor(seen) || 0, episodesTotal || Infinity));
	const isOver = Boolean(episodesTotal) && count === episodesTotal;
	const next = isOver ? 'Complete' : count > 0 && ['Watchlist', 'Watched', 'Complete', ''].includes(meaningOf(statusText)) ? 'In Progress' : statusText;
	return { episodes_seen: count, Status: keepOwn(statusText, next) };
}

export interface RefreshOptions {
	language: string;
	country: string;
	translateTitle: boolean;
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// Changes to apply to an existing note. TMDB never erases a value that the note already has.
export function refreshChanges(current: Frontmatter, type: MediaType, details: TmdbDetails, options: RefreshOptions): Frontmatter {
	const changes: Frontmatter = {};
	for (const [name, value] of Object.entries(tmdbProperties(type, details, options.language, options.country))) {
		// The poster can be a personal choice. An empty list of providers is real information.
		if (name === 'Poster' && !isEmpty(current[name]) && (!isStandIn(toText(current[name])) || isEmpty(value))) continue;
		if (name !== 'Available On' && (isEmpty(value) || (value === 0 && name !== 'age_rating') || value === '0 minutes') && !isEmpty(current[name])) continue;
		const isSame = Array.isArray(current[name]) ? toList(current[name]).join('\n') === toList(value).join('\n') : toText(current[name]) === toText(value);
		if (!isSame) changes[name] = value;
	}

	const oldTitle = toText(current['Title']);
	const newTitle = detailsTitle(details);
	if (newTitle !== oldTitle) {
		// The other title stays searchable, in the plugin and in the quick switcher
		const isReplaced = options.translateTitle || !oldTitle;
		if (isReplaced) changes['Title'] = newTitle;
		const title = isReplaced ? newTitle : oldTitle;
		const currentAliases = toList(Array.isArray(current['aliases']) ? current['aliases'] : [current['aliases']]);
		const aliases = Array.from(new Set([...currentAliases, isReplaced ? oldTitle : newTitle])).filter(alias => alias && alias !== title);
		if (aliases.join('\n') !== currentAliases.join('\n')) changes['aliases'] = aliases;
	}
	return changes;
}
