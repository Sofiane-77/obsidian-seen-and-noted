export const TABS = ['library', 'tonight', 'upcoming', 'journal', 'lists', 'games', 'statistics'] as const;
export type TabName = typeof TABS[number];

// Ticking an episode is what a show is opened for. A film has none: its sheet starts with the opinion.
// "about" is what is nice to know, like the awards: the opinion and the overview come first.
export const SHEET_BLOCKS = ['episodes', 'opinion', 'fields', 'mentions', 'overview', 'about', 'cast', 'saga', 'facts', 'similar', 'comments'] as const;
// On a phone the seasons fill the screen: the opinion comes before them. The next episode stays above it.
export const PHONE_SHEET_BLOCKS: readonly SheetBlock[] = ['opinion', 'episodes', ...SHEET_BLOCKS.slice(2)];
export type SheetBlock = typeof SHEET_BLOCKS[number];

export const STATS_BLOCKS = ['goal', 'watchlistTime', 'memories', 'dayGrid', 'months', 'ratings', 'criteria', 'genres', 'directors', 'writers', 'actors', 'countries', 'sagas', 'studios', 'boxOfficeHits', 'networks', 'episodesByShow', 'companions', 'places', 'decades', 'littleFacts', 'surprises'] as const;
export type StatsBlock = typeof STATS_BLOCKS[number];

// Trades places with the previous (-1) or next (1) one on screen. The hidden ones do not count.
export function move<T extends string>(order: readonly T[], name: T, step: -1 | 1, isShown: (name: T) => boolean): T[] {
	const shown = order.filter(isShown);
	const other = shown[shown.indexOf(name) + step];
	if (!shown.includes(name) || other === undefined) return [...order];
	return order.map(current => current === name ? other : current === other ? name : current);
}
