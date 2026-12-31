import { toLocalDate } from '../domain/dates';
import { byDate, nextTitles, type Followed, type NextTitle } from '../domain/follow';
import type SeenAndNotedPlugin from '../../../main';
import { runPool } from '../../../core/pool';
import type { Person } from '../providers/tmdb';

export interface FollowedNews {
	titles: NextTitle[];
	// Nobody answered for these people
	failed: Followed[];
	error: unknown;
}

// A film can come out in the country of the user some months after its first release
const MONTHS_BEFORE = 6;

// What the followed people are about to release. Titles of the library are left out: the calendar has them.
export async function followedNews(plugin: SeenAndNotedPlugin, isCancelled: () => boolean): Promise<FollowedNews> {
	const { library, settings, tmdb } = plugin;
	const now = new Date();
	const today = toLocalDate(now);
	const people: Person[] = [];
	const { failed } = await runPool(settings.followed, 4, async ({ id }) => { people.push(await tmdb.person(id)); }, isCancelled);

	const candidates = nextTitles(people, toLocalDate(new Date(now.getFullYear(), now.getMonth() - MONTHS_BEFORE, now.getDate())))
		.filter(({ type, id }) => !library.find(type, id));
	await runPool(candidates.filter(({ type }) => type === 'Movie'), 4, async title => {
		title.date = await tmdb.releaseDate(title.id, settings.country) ?? title.date;
	}, isCancelled);
	return { titles: candidates.filter(({ date }) => date >= today).sort(byDate), failed: failed.map(({ item }) => item), error: failed[0]?.error ?? null };
}
