import type { StatsBlock } from './order';

// Everything that can be turned off. Only what is hidden is saved, so a new feature starts visible.
// Hiding never touches the notes: what was written comes back with the feature.
export const FEATURE_GROUPS = {
	tabs: ['tonight', 'upcoming', 'journal', 'lists', 'games', 'statistics'],
	library: ['resume', 'ratings', 'heart', 'rewatch', 'listLayout', 'rateQueue', 'rateAfter', 'health', 'selectMany', 'cardStatus', 'cardProgress', 'cardMotion'],
	finding: ['searchIdeas', 'moreFilters', 'animeFilter', 'savedViews', 'grouping', 'sortAdded', 'rememberLibrary'],
	choosing: ['moods', 'moment', 'dailyPicks', 'alike', 'timeTonight', 'together', 'refuse', 'plan', 'planPlace', 'monthView', 'follow', 'followIdeas', 'calendar'],
	adding: ['keyless', 'quickAdd', 'addIdeas', 'searchElsewhere', 'byHand', 'addMany', 'noted', 'share'],
	sheet: ['sheetShortcuts', 'neighbours', 'swipe', 'backdrop', 'posterTint', 'ownPoster', 'latinTitles', 'tagline', 'otherRatings', 'keepDetails', 'titleFacts', 'ageRating', 'writers', 'sheetStudios', 'networks', 'awards', 'sourceBook', 'whereToWatch', 'trailer', 'overview', 'viewingNotes', 'viewingStart', 'stoppedAt', 'company', 'quotes', 'quoteSearch', 'showTime', 'episodeGrid', 'episodeNotes', 'episodeDates', 'skipEpisodes', 'episodePages', 'seasonPages', 'episodeLinks', 'episodeOrders', 'restartShow', 'ownFields', 'mentions', 'cast', 'personPages', 'selfRoles', 'saga', 'sagaNumber', 'releaseDates', 'boxOffice', 'similar', 'comments'],
	figures: ['goal', 'watchlistTime', 'memories', 'dayGrid', 'rankings', 'littleFacts', 'surprises', 'recap'],
	games: ['bingo', 'wheel', 'lastOne', 'guess', 'link', 'higher', 'timeline', 'who', 'favorite', 'duel', 'blindRank', 'rerate', 'tierList', 'grid'],
	services: ['trakt', 'simkl', 'mal', 'anilist', 'stremio', 'nuvio', 'jellyfin'],
	extras: ['undoNotice', 'history', 'offlineSheets', 'sidebar', 'deleteTitle', 'noteMenu', 'titleLinks', 'insertQuote', 'shareLists', 'meanings', 'oneGenreName', 'onePlatformName', 'shortSagas'],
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
type GroupFeature = typeof FEATURE_GROUPS[FeatureGroup][number];

// The parts of the statistics that have no other switch
const STATS_PARTS = ['months', 'ratings', 'criteria', 'genres', 'directors', 'writers', 'actors', 'countries', 'sagas', 'studios', 'boxOfficeHits', 'networks', 'episodesByShow', 'companions', 'places', 'decades'] as const satisfies readonly StatsBlock[];
type StatsPart = typeof STATS_PARTS[number];
export type Feature = GroupFeature | `stats.${StatsPart}`;
const isStatsPart = (name: StatsBlock): name is StatsPart => (STATS_PARTS as readonly string[]).includes(name);
export const statsFeature = (name: StatsBlock): Feature => isStatsPart(name) ? `stats.${name}` : name;

export const FEATURES: readonly Feature[] = [...Object.values(FEATURE_GROUPS).flat(), ...STATS_PARTS.map(statsFeature)];
// Makes no sense without the other one
const NEEDS: Partial<Record<Feature, GroupFeature | GroupFeature[]>> = { rateQueue: 'ratings', rateAfter: 'ratings', swipe: 'neighbours', timeTonight: 'tonight', rerate: 'ratings', meanings: 'ratings', 'stats.months': 'statistics', 'stats.ratings': ['statistics', 'ratings'], 'stats.criteria': ['statistics', 'ratings'], 'stats.companions': 'statistics', 'stats.places': 'statistics', duel: 'lists', link: 'guess', timeline: 'higher', shareLists: 'lists', sagaNumber: 'saga', monthView: 'journal', planPlace: 'plan', refuse: 'tonight', moods: 'tonight', moment: 'tonight', dailyPicks: 'tonight', alike: 'tonight', together: 'tonight', insertQuote: 'quotes', quoteSearch: 'quotes', follow: 'upcoming', calendar: 'upcoming', followIdeas: 'follow', dayGrid: 'statistics', rankings: 'statistics', surprises: ['statistics', 'ratings'], watchlistTime: 'statistics', littleFacts: 'statistics' };
const ESSENTIAL: readonly Feature[] = ['keyless', 'searchElsewhere', 'keepDetails', 'sheetShortcuts', 'sheetStudios', 'resume', 'rateAfter', 'swipe', 'timeTonight', 'selectMany', 'moreFilters', 'searchIdeas', 'sidebar', 'viewingStart', 'stoppedAt', 'animeFilter', 'ratings', 'tonight', 'moods', 'moment', 'upcoming', 'statistics', 'rankings', 'backdrop', 'posterTint', 'cardMotion', 'cardStatus', 'cardProgress', 'rememberLibrary', 'neighbours', 'heart', 'byHand', 'noted', 'addIdeas', 'whereToWatch', 'trailer', 'overview', 'cast', 'quickAdd', 'deleteTitle', 'meanings', 'oneGenreName', 'onePlatformName', 'shortSagas', 'share', 'undoNotice', 'history', 'offlineSheets',
	...STATS_PARTS.filter(name => name !== 'studios' && name !== 'boxOfficeHits').map(statsFeature)];
export const NOT_ESSENTIAL: readonly Feature[] = FEATURES.filter(feature => !ESSENTIAL.includes(feature));

// What people do with it. Together they are all that the essentials leave out: with none it is the essentials, with all of them it is everything.
export const INTERESTS = {
	diary: ['journal', 'monthView', 'dayGrid', 'memories', 'recap', 'viewingNotes', 'company', 'rewatch', 'goal', 'quotes', 'quoteSearch', 'insertQuote', 'watchlistTime', 'littleFacts', 'surprises'],
	shows: ['showTime', 'episodeGrid', 'episodeNotes', 'episodeDates', 'skipEpisodes', 'episodePages', 'seasonPages', 'episodeLinks', 'episodeOrders', 'restartShow', 'follow', 'followIdeas', 'calendar', 'networks'],
	choosing: ['dailyPicks', 'alike', 'together', 'refuse', 'plan', 'planPlace', 'similar', 'ageRating', 'releaseDates'],
	lists: ['lists', 'shareLists', 'savedViews', 'grouping', 'listLayout', 'sortAdded', 'rateQueue', 'health', 'addMany', 'noteMenu', 'titleLinks', 'mentions'],
	details: ['ownFields', 'personPages', 'ownPoster', 'latinTitles', 'tagline', 'otherRatings', 'titleFacts', 'writers', 'awards', 'sourceBook', 'selfRoles', 'saga', 'sagaNumber', 'boxOffice', 'comments', 'stats.studios', 'stats.boxOfficeHits'],
	games: ['games', ...FEATURE_GROUPS.games],
	services: FEATURE_GROUPS.services,
} as const satisfies Record<string, readonly Feature[]>;
export type Interest = keyof typeof INTERESTS;

export function hasInterest(hidden: readonly string[], interest: Interest): boolean {
	return !INTERESTS[interest].some(feature => hidden.includes(feature));
}

export function setInterest(hidden: readonly string[], interest: Interest, isOn: boolean): string[] {
	const features: readonly string[] = INTERESTS[interest];
	const others = hidden.filter(name => !features.includes(name));
	return isOn ? others : [...others, ...features];
}

export type Preset = 'essential' | 'all' | 'own';
export function presetOf(hidden: readonly string[]): Preset {
	const known = FEATURES.filter(feature => hidden.includes(feature));
	if (known.length === 0) return 'all';
	return known.length === NOT_ESSENTIAL.length && known.every(feature => NOT_ESSENTIAL.includes(feature)) ? 'essential' : 'own';
}

export function hasFeature(hidden: readonly string[], feature: Feature): boolean {
	return !hidden.includes(feature) && missingFor(hidden, feature) === undefined;
}

// The feature to turn on first
export function missingFor(hidden: readonly string[], feature: Feature): GroupFeature | undefined {
	return [NEEDS[feature] ?? []].flat().find(needed => !hasFeature(hidden, needed));
}

const RANKINGS: readonly StatsBlock[] = ['genres', 'directors', 'writers', 'actors', 'countries', 'sagas', 'studios', 'boxOfficeHits', 'networks', 'episodesByShow', 'decades'];
// These come from what the sheet asks for
const FROM_SHEET: Partial<Record<StatsBlock, Feature>> = { writers: 'writers', networks: 'networks', companions: 'company', places: 'company' };

// Whether it has something to show: its own switch makes sense
export function canShowStats(name: StatsBlock, shows: (feature: Feature) => boolean): boolean {
	const source = FROM_SHEET[name];
	return (source === undefined || shows(source)) && (!RANKINGS.includes(name) || shows('rankings'));
}

export const isStatsBlockShown = (name: StatsBlock, shows: (feature: Feature) => boolean): boolean => canShowStats(name, shows) && shows(statsFeature(name));

export function setFeature(hidden: readonly string[], feature: Feature, isOn: boolean): string[] {
	const others = hidden.filter(name => name !== feature);
	return isOn ? others : [...others, feature];
}
