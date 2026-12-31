import { toLocalDate } from '../domain/dates';
import { favoritePeople, nextTitles, type NextTitle } from '../domain/follow';
import { normalize } from '../domain/search';
import type SeenAndNotedPlugin from '../../../main';
import { runPool } from '../../../core/pool';

export interface FollowIdea {
	id: number;
	name: string;
	photoPath: string | null;
	// Titles of the library
	count: number;
	next: NextTitle | null;
}

const ASKED = 14;
const SHOWN = 6;

// The people the user likes the most. Their number comes from the cast of a title they are in: a name alone could be someone else.
export async function followIdeas(plugin: SeenAndNotedPlugin, isCancelled: () => boolean): Promise<FollowIdea[]> {
	const { library, settings, tmdb } = plugin;
	const today = toLocalDate(new Date());
	const people = favoritePeople(library.all(), ASKED);
	const ideas: (FollowIdea & { order: number })[] = [];
	const { done, failed } = await runPool(people.map((person, order) => ({ ...person, order })), 4, async ({ name, count, title, order }) => {
		const details = await tmdb.details(title.type, title.tmdbId ?? 0, true, false);
		const id = [...details.credits?.crew ?? [], ...details.created_by ?? [], ...details.credits?.cast ?? []].find(member => normalize(member.name) === normalize(name))?.id;
		if (id === undefined || settings.followed.some(followed => followed.id === id)) return;
		const person = await tmdb.person(id);
		// Nothing new to expect
		if (person.died) return;
		const next = nextTitles([person], today).filter(({ type, id }) => !library.find(type, id)).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
		ideas.push({ id, name: person.name, photoPath: person.photoPath, count, next, order });
	}, isCancelled);
	if (done === 0 && failed[0]) throw failed[0].error;
	return ideas.sort((a, b) => Number(b.next !== null) - Number(a.next !== null) || a.order - b.order).slice(0, SHOWN);
}
