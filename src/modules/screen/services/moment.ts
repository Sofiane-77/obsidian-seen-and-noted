import { toLocalDate } from '../domain/dates';
import { isSeen } from '../domain/stats';
import type SeenAndNotedPlugin from '../../../main';
import type { DatedResult, MomentList } from '../providers/tmdb';

export const MOMENT_LISTS: readonly MomentList[] = ['films', 'shows', 'cinema', 'soon'];

const SHOWN = 20;
const MORE_PAGES = 3;

// What everybody watches: the only ideas that need no rating
export async function momentTitles(plugin: SeenAndNotedPlugin, list: MomentList): Promise<DatedResult[]> {
	const { tmdb, settings, suggestions, library } = plugin;
	const isWanted = ({ type, id }: DatedResult) => {
		const media = settings.hideSeenMoment ? library.find(type, id) : undefined;
		return !suggestions.isRefused(type, id) && !(media && (isSeen(media) || media.rating !== null));
	};
	// Further pages replace what was left out. The pages already read come from the cache.
	const first = list === 'soon' ? 2 : 1;
	for (let pages = first; ; pages++) {
		const titles = await tmdb.moment(list, settings.country, toLocalDate(new Date()), pages);
		const wanted = titles.filter(isWanted);
		if (wanted.length >= SHOWN || wanted.length === titles.length || pages >= first + MORE_PAGES) return wanted.slice(0, SHOWN);
	}
}
