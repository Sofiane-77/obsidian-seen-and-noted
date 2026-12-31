import { toLocalDate } from '../domain/dates';
import type { Media } from '../domain/media';
import { rate, tasteOf } from '../domain/taste';
import { tonightPicks, withShown } from '../domain/tonight';
import { formatAgo } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import type { Idea } from './suggestions';

// Days in the watchlist worth a word
const LONG_WAIT = 60;
const DAY = 86_400_000;

// Notes are enough for the watchlist: this works offline
export async function libraryIdeas(plugin: SeenAndNotedPlugin, items: Media[]): Promise<Idea[]> {
	if (items.length === 0) return [];
	const key = await plugin.suggestions.genreKey();
	const taste = tasteOf(plugin.library.all(), key);
	return items.map(media => ({
		media,
		page: { kind: 'media' as const, path: media.path },
		title: media.title,
		year: media.year ? String(media.year) : '',
		poster: plugin.posters.source(media, 'w185'),
		runtime: media.runtime,
		providers: media.providers,
		...rate({ ...media, similarTo: [] }, taste, key),
	})).sort((a, b) => b.score - a.score);
}

// Three of the watchlist, others tomorrow. A look at the short films only is not the choice of the day.
export function dailyPicks(plugin: SeenAndNotedPlugin, ideas: Idea[], isUsual = true): Idea[] {
	const { settings, library } = plugin;
	const today = toLocalDate(new Date());
	const items = ideas.flatMap(idea => idea.media ? [{
		idea, id: idea.media.path, score: idea.score, runtime: idea.runtime, genres: idea.media.genres, planned: idea.media.planned,
		waited: Math.floor((Date.now() - (library.createdAt(idea.media) ?? Date.now())) / DAY),
	}] : []);
	const picks = tonightPicks(items, today, settings.tonightShown);
	if (picks.length > 0 && isUsual && !settings.tonightShown.some(({ date }) => date === today)) {
		settings.tonightShown = withShown(settings.tonightShown, today, picks.map(({ id }) => id));
		void plugin.keepSettings();
	}
	return picks.map(({ idea, waited }) => waited < LONG_WAIT ? idea : { ...idea, reasons: [...idea.reasons.slice(0, 1), { kind: 'waiting' as const, name: formatAgo(waited) }] });
}
