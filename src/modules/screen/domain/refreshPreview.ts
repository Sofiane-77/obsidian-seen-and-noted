import { type Media } from './media';
import { toNumber, toText, type Frontmatter } from './frontmatter';

// What an update from TMDB would write in one note, under the names of the plugin
export interface RefreshPreview {
	media: Media;
	before: Frontmatter;
	after: Frontmatter;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// The old title goes to the aliases: both are one choice
export const choiceOf = (name: string, changes: Frontmatter) => name === 'aliases' && 'Title' in changes ? 'Title' : name;

export function withoutSkipped(changes: Frontmatter, skipped: readonly string[]): Frontmatter {
	return Object.fromEntries(Object.entries(changes).filter(([name]) => !skipped.includes(choiceOf(name, changes))));
}

// The information that would change, the one in the most notes first
export function countChanges(previews: RefreshPreview[]): { name: string; count: number }[] {
	const counts = new Map<string, number>();
	for (const { after } of previews) {
		for (const name of new Set(Object.keys(after).map(name => choiceOf(name, after)))) counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// The daily update of the shows writes nothing else
const COUNTS: readonly string[] = ['total_episodes', 'total_seasons', 'season_episodes', 'in_production'];
export const onlyCounts = (changes: Frontmatter): Frontmatter => Object.fromEntries(Object.entries(changes).filter(([name]) => COUNTS.includes(name)));

// Nothing changes any more for a show that has ended. When a note does not say it, better ask.
export const isRunning = ({ type, tmdbId }: Pick<Media, 'type' | 'tmdbId'>, frontmatter: Frontmatter): boolean =>
	type === 'Series' && tmdbId !== null && toText(frontmatter['in_production']) !== 'No';

// "4 to 5 seasons". A show without a number of seasons until now has no news.
export interface SeasonNews { title: string; from: number; to: number }
export function seasonNews(title: string, before: Frontmatter, after: Frontmatter): SeasonNews | null {
	const from = toNumber(before['total_seasons']) ?? 0;
	const to = toNumber(after['total_seasons']) ?? 0;
	return from > 0 && to > from ? { title, from, to } : null;
}

// A note can change while the window is open: what is newer than the preview stays
export function stillWanted(current: Frontmatter, { before, after }: RefreshPreview, skipped: readonly string[]): Frontmatter {
	return Object.fromEntries(Object.entries(withoutSkipped(after, skipped)).filter(([name]) => same(current[name], before[name])));
}
