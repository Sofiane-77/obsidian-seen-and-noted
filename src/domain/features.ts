// Everything that can be turned off. Only what is hidden is saved, so a new feature starts visible.
// Hiding never touches the notes: what was written comes back with the feature.
export const FEATURE_GROUPS = {
	tabs: ['tonight', 'upcoming', 'journal', 'lists', 'games', 'statistics'],
	sheet: ['backdrop', 'posterTint', 'ownPoster', 'latinTitles', 'tagline', 'otherRatings', 'titleFacts', 'ageRating', 'writers', 'networks', 'awards', 'sourceBook', 'whereToWatch', 'trailer', 'overview', 'viewingNotes', 'company', 'quotes', 'quoteSearch', 'episodeNotes', 'episodeDates', 'skipEpisodes', 'episodePages', 'episodeLinks', 'episodeOrders', 'restartShow', 'mentions', 'cast', 'selfRoles', 'follow', 'followIdeas', 'saga', 'sagaNumber', 'releaseDates', 'boxOffice', 'similar'],
	figures: ['goal', 'watchlistTime', 'memories', 'dayGrid', 'rankings', 'littleFacts', 'surprises', 'recap'],
	games: ['bingo', 'wheel', 'lastOne', 'guess', 'link', 'higher', 'timeline', 'who', 'favorite', 'duel', 'blindRank', 'rerate', 'tierList', 'grid'],
	extras: ['cardMotion', 'cardStatus', 'cardProgress', 'heart', 'byHand', 'noted', 'addIdeas', 'moment', 'dailyPicks', 'alike', 'quickAdd', 'undoNotice', 'monthView', 'plan', 'planPlace', 'refuse', 'rateQueue', 'sortAdded', 'deleteTitle', 'insertQuote', 'titleLinks', 'meanings', 'oneGenreName', 'onePlatformName', 'shortSagas', 'shareLists', 'addMany', 'health', 'share', 'calendar', 'stremio', 'nuvio', 'jellyfin', 'noteMenu'],
} as const;
export type FeatureGroup = keyof typeof FEATURE_GROUPS;
export type Game = typeof FEATURE_GROUPS.games[number];

// The menu of the games, by mood, under the bingo of the month. Games on the same line are two ways to play the same one.
export const GAME_MENU: Record<'tonight' | 'guess' | 'taste' | 'share', Game[][]> = {
	tonight: [['wheel'], ['lastOne']],
	guess: [['guess', 'link'], ['higher', 'timeline'], ['who']],
	taste: [['favorite'], ['duel', 'blindRank'], ['rerate']],
	share: [['tierList'], ['grid']],
};
export type Feature = typeof FEATURE_GROUPS[FeatureGroup][number];

export const FEATURES: readonly Feature[] = Object.values(FEATURE_GROUPS).flat();
// Makes no sense without the other one
export const NEEDS: Partial<Record<Feature, Feature>> = { duel: 'lists', link: 'guess', timeline: 'higher', shareLists: 'lists', sagaNumber: 'saga', monthView: 'journal', planPlace: 'plan', refuse: 'tonight', moment: 'tonight', dailyPicks: 'tonight', alike: 'tonight', insertQuote: 'quotes', quoteSearch: 'quotes', follow: 'upcoming', calendar: 'upcoming', followIdeas: 'follow', dayGrid: 'statistics', rankings: 'statistics', surprises: 'statistics', watchlistTime: 'statistics', littleFacts: 'statistics' };
const ESSENTIAL: readonly Feature[] = ['tonight', 'moment', 'upcoming', 'statistics', 'rankings', 'backdrop', 'posterTint', 'cardMotion', 'cardStatus', 'cardProgress', 'heart', 'byHand', 'noted', 'addIdeas', 'whereToWatch', 'trailer', 'overview', 'cast', 'quickAdd', 'deleteTitle', 'meanings', 'oneGenreName', 'onePlatformName', 'shortSagas', 'share', 'undoNotice'];
export const NOT_ESSENTIAL: readonly Feature[] = FEATURES.filter(feature => !ESSENTIAL.includes(feature));

export type Preset = 'essential' | 'all' | 'own';
export function presetOf(hidden: readonly string[]): Preset {
	const known = FEATURES.filter(feature => hidden.includes(feature));
	if (known.length === 0) return 'all';
	return known.length === NOT_ESSENTIAL.length && known.every(feature => NOT_ESSENTIAL.includes(feature)) ? 'essential' : 'own';
}

export function hasFeature(hidden: readonly string[], feature: Feature): boolean {
	const needed = NEEDS[feature];
	return !hidden.includes(feature) && (!needed || hasFeature(hidden, needed));
}

export function setFeature(hidden: readonly string[], feature: Feature, isOn: boolean): string[] {
	const others = hidden.filter(name => name !== feature);
	return isOn ? others : [...others, feature];
}
