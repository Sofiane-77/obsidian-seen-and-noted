import { FriendIndex, scoreTogether, withWish } from '../domain/together';
import type { Friend } from './friends';
import type SeenAndNotedPlugin from '../../../main';
import type { Idea } from './suggestions';

export interface Opinion { name: string; score: number | null; wants: boolean }
export interface SharedIdea extends Idea { mine: number; friends: Opinion[]; isWantedByAll: boolean }
export interface TogetherIdeas { ideas: SharedIdea[]; seenCount: number; problem: unknown }

// Of the titles only they want to watch: each one is a request
const THEIRS = 24;
// Nothing says what they would think of it: after what they chose themselves
const UNKNOWN = 3;

// What the user and the others would like, the ones they all chose first
export async function findTogether(plugin: SeenAndNotedPlugin, friends: Friend[], ideas: Idea[], source: 'watchlist' | 'rewatch' | 'discover' | 'alike', isCancelled: () => boolean): Promise<TogetherIdeas> {
	const { library, suggestions } = plugin;
	const indexes = friends.map(friend => new FriendIndex(friend));
	let problem: unknown = null;
	let all = ideas;
	if (source === 'watchlist') {
		const wanted = new Map(friends.flatMap(({ watchlist }) => watchlist).flatMap(({ type, id, title, year }) =>
			type && id !== null && !library.find(type, id) && !suggestions.isRefused(type, id) ? [[`${type}-${id}`, { type, id, title, year }] as const] : []));
		// Wanted by several of them first
		const count = (key: string) => friends.filter(({ watchlist }) => watchlist.some(({ type, id }) => `${type}-${id}` === key)).length;
		const known = Array.from(wanted).filter(([, { type, id, title, year }]) => !indexes.some(index => index.hasSeen({ type, tmdbId: id, title, originalTitle: title, year: Number(year) || null })))
			.sort(([a], [b]) => count(b) - count(a)).slice(0, THEIRS).map(([, title]) => title);
		// Without a connection, the titles of the user are still there
		const theirs = await suggestions.describeByNumber(known, isCancelled).catch((error: unknown) => {
			problem = error;
			return [];
		});
		all = [...ideas, ...theirs];
	}
	const key = await suggestions.genreKey();
	let seenCount = 0;
	const shared = all.flatMap((idea): SharedIdea[] => {
		const { media } = idea;
		if (!media) return [];
		// Watching again is the point of the other list
		if (source !== 'rewatch' && indexes.some(index => index.hasSeen(media))) {
			seenCount++;
			return [];
		}
		const isMine = idea.page.kind === 'media' && media.status === 'Watchlist';
		const mine = source === 'rewatch' ? media.rating ?? idea.score : isMine ? withWish(idea.score) : idea.score;
		const opinions = indexes.map(index => ({ name: index.friend.name, score: index.score(media, key), wants: index.wants(media) }));
		return [{ ...idea, mine, friends: opinions, isWantedByAll: isMine && opinions.every(({ wants }) => wants), score: scoreTogether([mine, ...opinions.map(({ score }) => score ?? UNKNOWN)]) }];
	});
	return { ideas: shared.sort((a, b) => Number(b.isWantedByAll) - Number(a.isWantedByAll) || b.score - a.score), seenCount, problem };
}
