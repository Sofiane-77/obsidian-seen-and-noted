import { parseDate } from './dates';
import type { EpisodeGroup } from './episodeOrder';
import type { Episode } from './episodes';
import { isObject, toObjects, type Json } from './imports';
import { toNumber, toText } from './frontmatter';
import { normalize } from './search';

// The orders of TheTVDB, in the order they are proposed
export const TVDB_ORDERS = ['official', 'dvd', 'absolute', 'alternate', 'regional', 'altdvd', 'alttwo'] as const;
export type TvdbOrder = typeof TVDB_ORDERS[number];
export const isTvdbOrder = (value: string): value is TvdbOrder => (TVDB_ORDERS as readonly string[]).includes(value);

// How it is written in the settings, next to the orders of TMDB
const PREFIX = 'tvdb:';
export const tvdbOrderId = (order: TvdbOrder) => `${PREFIX}${order}`;
export function tvdbOrderOf(id: string | undefined): TvdbOrder | null {
	const order = id?.startsWith(PREFIX) ? id.slice(PREFIX.length) : '';
	return isTvdbOrder(order) ? order : null;
}

export interface TvdbEpisode { id: number; season: number; number: number; name: string; aired: string | null }

export function readTvdbOrders(json: unknown): TvdbOrder[] {
	const data = isObject(json) && isObject(json['data']) ? json['data'] : {};
	const typeOf = (value: unknown) => isObject(value) ? toText(value['type']) : '';
	// The specials alone make no order
	const inSeasons = toObjects(data['seasons']).filter(({ number }) => toNumber(number) !== 0).map(({ type }) => typeOf(type));
	const found = new Set(inSeasons.length > 0 ? inSeasons : toObjects(data['seasonTypes']).map(typeOf));
	return TVDB_ORDERS.filter(order => found.has(order));
}

export function readTvdbEpisodes(json: unknown): { episodes: TvdbEpisode[]; hasMore: boolean } {
	const data = isObject(json) && isObject(json['data']) ? json['data'] : {};
	const links = isObject(json) && isObject(json['links']) ? json['links'] : {};
	return {
		hasMore: toText(links['next']) !== '',
		episodes: toObjects(data['episodes']).flatMap((episode: Json): TvdbEpisode[] => {
			const id = toNumber(episode['id']), season = toNumber(episode['seasonNumber']), number = toNumber(episode['number']);
			return id === null || season === null || number === null ? [] : [{ id, season, number, name: toText(episode['name']), aired: parseDate(episode['aired']) }];
		}),
	};
}

const inOrder = (a: { season: number; number: number }, b: { season: number; number: number }) => a.season - b.season || a.number - b.number;
const DAY = 86_400_000;
const movedBy = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

// The same episode on both sites. Each one numbers in its own way: the day it was aired says more than its number.
// Better none than a wrong one: a tick would go to another episode.
export function matchTvdb(aired: readonly TvdbEpisode[], own: readonly Episode[]): Map<number, Episode> {
	const found = new Map<number, Episode>();
	const theirs = [...aired].sort(inOrder), ours = [...own].sort(inOrder);
	const taken = new Set<Episode>();
	const pair = (a: TvdbEpisode, b: Episode) => { found.set(a.id, b); taken.add(b); };
	const byDay = <T extends { season: number }>(items: readonly T[], dayOf: (item: T) => string | null) => {
		const days = new Map<string, T[]>();
		for (const item of items) {
			const day = dayOf(item);
			// A special aired with an episode is another one
			if (day) days.set(`${item.season === 0} ${day}`, [...days.get(`${item.season === 0} ${day}`) ?? [], item]);
		}
		return days;
	};
	// One site can write the day of the country and the other one the day after midnight
	const shifts = [0, 1, -1].map(shift => {
		const there = byDay(theirs, ({ aired }) => aired && movedBy(aired, shift));
		const here = byDay(ours, ({ airDate }) => airDate);
		return { there, here, count: Array.from(there).filter(([day, items]) => here.get(day)?.length === items.length).length };
	});
	const best = shifts.reduce((a, b) => b.count > a.count ? b : a);
	for (const [day, items] of best.there) {
		const same = best.here.get(day) ?? [];
		if (same.length === items.length) items.forEach((item, i) => { const other = same[i]; if (other) pair(item, other); });
	}
	const left = () => theirs.filter(({ id }) => !found.has(id));
	const isClose = (a: string | null, b: string | null) => !a || !b || Math.abs(Date.parse(a) - Date.parse(b)) <= 7 * DAY;
	for (const item of left()) {
		const other = ours.find(({ season, number }) => season === item.season && number === item.number);
		if (other && !taken.has(other) && isClose(item.aired, other.airDate)) pair(item, other);
	}
	for (const item of left()) {
		const name = normalize(item.name);
		const same = name ? ours.filter(other => !taken.has(other) && normalize(other.name) === name) : [];
		if (same.length === 1 && same[0] && isClose(item.aired, same[0].airDate)) pair(item, same[0]);
	}
	return found;
}

export interface TvdbNames { season: (number: number) => string; specials: string; others: string }
const LONG = 100;

// Null: the two sites are too far apart to say anything
export function tvdbGroups(order: TvdbOrder, wanted: readonly TvdbEpisode[], aired: readonly TvdbEpisode[], own: readonly Episode[], names: TvdbNames): EpisodeGroup[] | null {
	const known = matchTvdb(aired, own);
	const regular = wanted.filter(({ season }) => season > 0);
	if (regular.length === 0 || regular.filter(({ id }) => known.has(id)).length < regular.length * 0.6) return null;
	const last = Math.max(...regular.map(({ number }) => number));
	const groups = new Map<string, EpisodeGroup & { places: number[] }>();
	const placed = new Set<Episode>();
	const add = (id: string, name: string, episode: Episode, place: number) => {
		const group = groups.get(id) ?? { id, name, episodes: [], places: [] };
		group.episodes.push(episode);
		group.places.push(place);
		groups.set(id, group);
	};
	for (const { id, season, number } of [...wanted].sort((a, b) => (a.season || Infinity) - (b.season || Infinity) || a.number - b.number)) {
		const episode = known.get(id);
		if (!episode || placed.has(episode)) continue;
		placed.add(episode);
		// Hundreds of episodes in one list are hard to read
		const part = order === 'absolute' && season > 0 ? Math.floor((number - 1) / LONG) : -1;
		if (part >= 0) add(`tvdb-${season}-${part}`, `${part * LONG + 1}–${Math.min((part + 1) * LONG, last)}`, episode, number);
		else add(`tvdb-${season}`, season === 0 ? names.specials : names.season(season), episode, number);
	}
	// What TheTVDB does not have in this order can still be ticked
	const rest = own.filter(episode => !placed.has(episode)).sort((a, b) => (a.season || Infinity) - (b.season || Infinity) || a.number - b.number);
	rest.forEach((episode, i) => add('tvdb-others', names.others, episode, i + 1));
	return Array.from(groups.values());
}
