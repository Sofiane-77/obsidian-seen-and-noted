import { type Media } from './media';
import { toText, type Frontmatter } from './frontmatter';
import type { Episode } from './episodes';
import type { TmdbDetails, TmdbSeason } from './properties';

// What a note knows of its show: enough to tick its episodes the day TMDB no longer has it, or without a connection.

export interface SeasonCount { season: number; episodes: number }
const specialsLast = (a: number, b: number) => (a || Infinity) - (b || Infinity);

// "S1 (25), S2 (12), S0 (8)"
export function seasonsText(seasons: readonly TmdbSeason[] | undefined): string {
	return (seasons ?? []).filter(({ episode_count: count }) => (count ?? 0) > 0).sort((a, b) => specialsLast(a.season_number, b.season_number))
		.map(({ season_number: season, episode_count: count }) => `S${season} (${count})`).join(', ');
}

// Written by hand, it can also be "S1: 25" or "s1 25"
export function readSeasons(value: unknown): SeasonCount[] {
	const text = (Array.isArray(value) ? value : [value]).map(toText).join(', ');
	const found = new Map<number, number>();
	for (const [, season = '', episodes = ''] of text.matchAll(/\bS\s*(\d{1,4})[\s:(=]+(\d{1,4})\b/gi)) if (Number(episodes) > 0) found.set(Number(season), Number(episodes));
	return Array.from(found, ([season, episodes]) => ({ season, episodes })).sort((a, b) => specialsLast(a.season, b.season));
}

// ---- Names and dates, in a folded block of the note ----

export type KnownEpisodes = Map<number, Episode[]>;
// The word after the bar is not shown by Obsidian: it tells our block from the ones of the user
const BLOCK = /^> ?\[!episodes\|seen-and-noted\][-+]?.*(?:\r?\n>.*)*/gm;
const LINE = /^> ?- S(\d+)E(\d+)(?: · (\d{4}-\d{2}-\d{2}))?(?: · (.*))?$/;
// A name must not become a tag, a link or a heading
const escapeName = (name: string) => name.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>#$~|]/g, '\\$&');
const unescapeName = (name: string) => name.replace(/\\([\\`*_[\]<>#$~|])/g, '$1');

export const episodesBlock = (content: string): string => content.match(BLOCK)?.[0] ?? '';
export const withoutEpisodes = (content: string): string => content.replace(BLOCK, '');

export function readEpisodes(content: string): KnownEpisodes {
	const known: KnownEpisodes = new Map();
	for (const line of episodesBlock(content).split(/\r?\n/)) {
		const [, season, number, date, name = ''] = LINE.exec(line.trimEnd()) ?? [];
		if (season === undefined || number === undefined) continue;
		const episodes = known.get(Number(season)) ?? [];
		episodes.push({ season: Number(season), number: Number(number), name: unescapeName(name), airDate: date ?? null, runtime: null, overview: '' });
		known.set(Number(season), episodes);
	}
	return known;
}

export function writeEpisodes(known: KnownEpisodes, heading: string, seasonName: (season: number) => string): string {
	const seasons = Array.from(known).filter(([, episodes]) => episodes.length > 0).sort(([a], [b]) => specialsLast(a, b));
	if (seasons.length === 0) return '';
	return [`> [!episodes|seen-and-noted]- ${heading}`, ...seasons.flatMap(([season, episodes], i) => [
		...(i > 0 ? ['>'] : []), `> **${seasonName(season)}**`, '>',
		...episodes.map(({ number, airDate, name }) => `> - ${[`S${season}E${number}`, airDate, escapeName(name)].filter(Boolean).join(' · ')}`),
	])].join('\n');
}

// The seasons worth asking for again: new, incomplete, or whose last names came not long ago
export function seasonsToRead(seasons: readonly TmdbSeason[] | undefined, known: KnownEpisodes, recent: string, isAll = false): number[] {
	return (seasons ?? []).filter(({ season_number: season, episode_count: count }) => {
		if (!count) return false;
		const episodes = known.get(season) ?? [];
		return isAll || episodes.length < count || episodes.some(({ name, airDate }) => !name || airDate === null || airDate >= recent);
	}).map(({ season_number: season }) => season);
}

// ---- The show, as TMDB would tell it ----

// Without a name nor a date, an episode is taken as already out: it can be ticked.
export function detailsFromNote({ tmdbId, title, episodesTotal, runtime }: Pick<Media, 'tmdbId' | 'title' | 'episodesTotal' | 'runtime'>, note: Frontmatter, known: KnownEpisodes): TmdbDetails | null {
	const written = readSeasons(note['season_episodes']);
	const seasons = written.length > 0 ? written : Array.from(known, ([season, episodes]) => ({ season, episodes: episodes.length })).sort((a, b) => specialsLast(a.season, b.season));
	// One season only: its number of episodes is the one of the show
	if (seasons.length === 0 && toText(note['total_seasons']) === '1' && episodesTotal) seasons.push({ season: 1, episodes: episodesTotal });
	if (seasons.length === 0) return null;
	const firstDay = toText(note['First Air Date']) || '1900-01-01';
	return {
		// 0: a title that TMDB does not have
		id: tmdbId ?? 0, name: title,
		seasons: seasons.map(({ season, episodes }) => ({ season_number: season, episode_count: episodes, air_date: firstDay })),
		number_of_episodes: seasons.reduce((total, { season, episodes }) => season > 0 ? total + episodes : total, 0),
		in_production: toText(note['in_production']) !== 'No',
		...(runtime ? { episode_run_time: [runtime] } : {}),
		note_episodes: new Map(seasons.map(({ season, episodes: count }) => {
			const own = known.get(season) ?? [];
			const numbers = new Set(own.map(({ number }) => number));
			const missing = Array.from({ length: count }, (_, i) => i + 1).filter(number => !numbers.has(number)).slice(0, Math.max(0, count - own.length));
			return [season, [...own, ...missing.map((number): Episode => ({ season, number, name: '', airDate: '', runtime: null, overview: '' }))].sort((a, b) => a.number - b.number)];
		})),
	};
}
