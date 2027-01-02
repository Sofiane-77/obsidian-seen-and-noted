import { ELSEWHERE, type ElsewhereSource } from './domain/elsewhere';
import type { OwnStatus } from './domain/media';
import type { Grouping, SavedView } from './domain/libraryView';
import type { Rounding } from './domain/exportRatings';
import type { RatingScale } from './domain/rating';
import type { CriteriaAverage } from './domain/criteria';
import type { OwnField } from './domain/fields';
import { PERSON_PARTS, type PersonPart, type PersonTitles } from './domain/personPages';
import type { Mood } from './domain/moods';
import type { Goals } from './domain/goal';
import { guessCountry } from './domain/countries';
import type { AccountId } from './providers/account';
import type { Service } from './services/autoSync';
import type { NuvioAccount } from './domain/nuvio';
import type { PictureChoices } from './domain/pictures';
import type { AlikeSearch } from './domain/alike';
import type { QuoteStyle } from './domain/quote';
import type { ShownTonight } from './domain/tonight';
import type { CalendarChoices } from './domain/calendar';
import type { BingoCard, OwnChallenge } from './domain/bingo';
import type { Conditions } from './domain/conditions';
import type { Topic } from './domain/dogDie';
import type { Game } from './domain/features';
import type { Followed } from './domain/follow';
import type { PropertyOptions } from './domain/propertyMap';
import type { SheetExtra } from './domain/sheetExtras';
import type { PluginSettings } from '../../core/settings/pluginSettings';
import type { Refused } from './domain/refused';
import type { JellyfinAccount } from './domain/jellyfin';
import type { Sort } from './domain/sort';
import type { QuoteLanguage } from './domain/wikiquote';
import type { TonightWarnings } from './domain/warnings';
import type { RecapKind } from './domain/recap';
import type { YearTitleChoice } from './domain/yearTitle';

// What was chosen the last time, so that a game starts in one click
export interface GameChoice {
	source?: string;
	// 0: all the titles
	count?: number;
	conditions?: Partial<Conditions>;
	atOnce?: number;
	// On the slices of the wheel
	posters?: boolean;
	players?: number;
}

export const CARD_INFO = ['title', 'year', 'runtime', 'average', 'rating', 'director', 'genres', 'date'] as const;
export type CardInfo = typeof CARD_INFO[number];
// On a line, the title is always there
export const LIST_INFO = ['year', 'director', 'genres', 'runtime', 'average', 'rating', 'date'] as const satisfies readonly CardInfo[];
export type ListInfo = typeof LIST_INFO[number];
// The row of what is being watched, at the top of the library
export const RESUME_LAYOUTS = ['rows', 'posters'] as const;
export type ResumeLayout = typeof RESUME_LAYOUTS[number];
export const RESUME_PARTS = ['episode', 'bar', 'count', 'seen', 'films'] as const;
export type ResumePart = typeof RESUME_PARTS[number];

export interface SeenAndNotedSettings extends PropertyOptions, PluginSettings {
	apiKey: string;
	// Optional, for the ratings of other sites. Empty: OMDb is never contacted
	omdbKey: string;
	tvdbKey: string;
	// Only for some of its keys
	tvdbPinKey: string;
	// Kept by Obsidian on this device, not in the vault
	// null: not connected, and no server is ever contacted
	jellyfin: JellyfinAccount | null;
	jellyfinToken: string;
	// Counts as one of the platforms of the user, in "What to watch"
	jellyfinTonight: boolean;
	// Empty: not connected
	stremioToken: string;
	nuvio: NuvioAccount | null;
	nuvioToken: string;
	// Tells once a day what is new on these services. Nothing is added without the user.
	autoSync: boolean;
	// Whether what was not watched there goes to the watchlist
	addUnseen: Partial<Record<Service, boolean>>;
	traktToken: string;
	simklToken: string;
	malToken: string;
	anilistToken: string;
	// The number of the app on each site, when the user has their own
	accountIds: Record<AccountId, string>;
	// What a change in a note sends by itself
	autoSend: string[];
	sendParts: { viewings: boolean; ratings: boolean; statuses: boolean };
	// A film played for less than this was only opened
	openedMinutes: number;
	folder: string;
	posterFolder: string;
	bannerFolder: string;
	isSharedFolder: boolean;
	// Empty: the language of Obsidian
	language: string;
	country: string;
	offlinePosters: boolean;
	offlineBanners: boolean;
	sort: Sort;
	descending: boolean;
	posterWidth: number;
	// Under the posters
	cardInfo: CardInfo[];
	listInfo: ListInfo[];
	resumeLayout: ResumeLayout;
	resumeParts: ResumePart[];
	isResumeFolded: boolean;
	// What a click on a title opens. Ctrl or Cmd opens the other one.
	clickOpens: 'sheet' | 'note';
	libraryLayout: 'grid' | 'list';
	libraryGroup: Grouping;
	views: SavedView[];
	// What is seen of it above the title
	bannerHeight: number;
	// Streaming platforms of the user, for "What to watch"
	platforms: string[];
	// “HBO Max Amazon Channel” is “HBO Max”
	mergeChannels: boolean;
	// Tells when a title of the watchlist arrives on one of them
	platformAlerts: boolean;
	// Once a day, tells which episodes and films of the library came out
	releaseAlerts: boolean;
	// Once a day, writes the new numbers of episodes and seasons in the notes
	keepShows: boolean;
	// What an import finds and has no place here goes in a folded block of the note
	keepsImported: boolean;
	// The sheet shows this block too
	showsImported: boolean;
	// Films to watch this year. 0: no goal
	goal: number;
	// The same, year by year, also the one chosen ahead for the next
	goals: Goals;
	// What each rating means, when the user changed it: { '3.5': 'Good' }
	ratingMeanings: Record<string, string>;
	ratingScale: RatingScale;
	// For the sites that do not take 8.7
	exportRounding: Rounding;
	// Names chosen by the user, by status: { 'Incomplete': 'Dropped for good' }
	statusNames: Record<string, string>;
	// Not proposed any more. The titles that have them keep them
	hiddenStatuses: string[];
	ownStatuses: OwnStatus[];
	// Content warnings, only for who asks for them. Off: they stay in the notes and are shown nowhere
	warnings: boolean;
	// The ones offered first, ours or the words of the user. Empty: all of ours
	warningSubjects: string[];
	// On the sheet without a click
	warningsOpen: boolean;
	warningsTonight: TonightWarnings;
	// Optional. Empty: DoesTheDogDie is never contacted
	dogDieKey: string;
	// Their own subjects, added to the ones above
	dogDieTopics: Topic[];
	// The votes are written in the notes, and read there
	dogDieNotes: boolean;
	// The day the subjects changed: notes read before lack some
	dogDieSubjectsOn: string;
	// The page of a title, when the wrong one was found. 0: none is right
	dogDiePages: Record<string, number>;
	// Right answers in a row, in “Higher or lower”
	// In “What to watch”. null: the usual ones
	moods: Mood[] | null;
	// The same title rated piece by piece, only for who asks for it
	usesCriteria: boolean;
	criteria: string[];
	criteriaAverage: CriteriaAverage;
	// Properties of the user on the sheet
	ownFields: OwnField[];
	// What the sheet only shows to who asks for it
	sheetExtras: SheetExtra[];
	// With the essentials kept in the note
	// Where to look for what TMDB does not find, in this order
	elsewhereSources: ElsewhereSource[];
	// Without a click, when TMDB finds nothing
	elsewhereAuto: boolean;
	keepRoles: boolean;
	keepEpisodes: boolean;
	// The note of a person. Empty: a folder in the one of the library
	personFolder: string;
	personParts: PersonPart[];
	personTitles: PersonTitles;
	// On the sheet of a show
	episodeLayout: 'list' | 'grid';
	// Written in the squares
	episodeNumbers: boolean;
	// Sheets kept for the moments without a connection
	offlineSize: number;
	// Changes kept in the history
	historySize: number;
	bestStreak: number;
	gameChoices: Partial<Record<Game, GameChoice>>;
	// The card of the month, and what the user changed about it
	bingo: BingoCard | null;
	bingoSize: number;
	bingoOnce: boolean;
	bingoChallenges: OwnChallenge[];
	// The picture of favourites. An empty path is an empty place
	grid: { name: string; size: number; paths: string[] } | null;
	// What goes in the file for a calendar
	calendar: CalendarChoices;
	// Style and layout of the pictures
	pictures: PictureChoices;
	// Lists of “Right now” the user does not want
	hiddenMoment: string[];
	// Only what was not seen yet in these lists
	hideSeenMoment: boolean;
	// The journal: a list or the calendar of a month, without some kinds of titles
	journalView: 'list' | 'month';
	monthHidden: string[];
	weekStart: 'monday' | 'sunday';
	// Trailers in a window of Obsidian. False: in the browser
	trailerWindow: boolean;
	// Left out of the long year in review
	hiddenRecapBlocks: string[];
	// The title of each year, when it is not the automatic one
	yearTitles: Record<string, YearTitleChoice>;
	// The picture of the year: everything, the movies or the shows
	recapKind: RecapKind;
	// The favourites chosen by hand, for each picture: 2026, 2026-03, 2026-Series…
	recapPicks: Record<string, string[]>;
	recapOneBySaga: boolean;
	// Titles follow the chosen language too. The original one stays in original_title.
	translateTitles: boolean;
	// Left alone by an update from TMDB
	refreshSkipped: string[];
	// Watched titles without a date count on the day their note was created
	useCreationDate: boolean;
	// Writes each viewing in the daily note. Empty line: the default one. Empty heading: end of the note.
	dailyNote: boolean;
	dailyLine: string;
	dailyHeading: string;
	// What the user types in the daily notes, offered to the library. Days: 0 for all of them.
	dailyRead: boolean;
	dailyReadDays: number;
	dailyReadNotice: boolean;
	// The ones not wanted
	dailyIgnored: string[];
	// Titles confirmed during a check of the library
	verified: string[];
	// New notes. Empty: the default ones
	fileName: string;
	tags: string;
	templatePath: string;
	// Shows can have their own content. Off: the same as movies
	hasShowTemplate: boolean;
	showTemplatePath: string;
	// Features the user turned off
	hiddenFeatures: string[];
	// The same, chosen one by one: kept when a ready-made set takes its place
	ownFeatures: string[] | null;
	// How the user signs what they send to someone
	myName: string;
	// The filters of the library stay as the user left them
	filtersOpen: boolean;
	// Parts of the statistics folded by the user
	foldedStats: string[];
	// Names of tabs and of blocks of the sheet. Empty: the usual order. The first tab is the one that opens.
	tabOrder: string[];
	sheetOrder: string[];
	statsOrder: string[];
	// Awards written on the sheet, the others being one click away
	awardsShown: number;
	// Where to look for quotes. Empty: both, the language of the titles first
	quoteLanguage: '' | QuoteLanguage;
	// The way to cut a show, by TMDB id. None: its seasons
	episodeOrders: Record<string, string>;
	// Their next titles are in "Coming up"
	followed: Followed[];
	// Never proposed again in the new ideas
	refused: Refused[];
	// Of the titles written in any note. Empty: the usual ones
	notedTag: string;
	// What became of them: a title of the library, or empty when ignored
	notedAs: Record<string, string>;
	// The last “Something like…” and the ones to find again
	alike: AlikeSearch | null;
	alikeSaved: AlikeSearch[];
	// The three titles of the last evenings, so that they change
	tonightShown: ShownTonight[];
	// How a quote is written in a note
	quoteStyle: QuoteStyle;
	// Shows that had ended, looked at once a week: TMDB ids of the ones that come back
	ended: { checkedOn: string; back: number[] };
	// The first steps were put away before a first title
	hidesWelcome: boolean;
	// A line above the library leads back to the steps that are left. Only after a first installation.
	offersSteps: boolean;
	// Other plugins whose titles were offered once: imported or refused
	answeredPlugins: string[];
	// The language for which the update of the library was offered once: 'en', 'fr' or nothing yet
	answeredLanguage: string;
}

// The names of the keys in the secret storage of Obsidian
export const SECRET_IDS = {
	apiKey: 'seen-and-noted-tmdb', omdbKey: 'seen-and-noted-omdb', tvdbKey: 'seen-and-noted-thetvdb', tvdbPinKey: 'seen-and-noted-thetvdb-pin', dogDieKey: 'seen-and-noted-doesthedogdie',
	jellyfinToken: 'seen-and-noted-jellyfin', stremioToken: 'seen-and-noted-stremio', nuvioToken: 'seen-and-noted-nuvio',
	traktToken: 'seen-and-noted-trakt', simklToken: 'seen-and-noted-simkl', malToken: 'seen-and-noted-myanimelist', anilistToken: 'seen-and-noted-anilist',
} as const satisfies Partial<Record<keyof SeenAndNotedSettings, string>>;

export const DEFAULT_SETTINGS: SeenAndNotedSettings = {
	apiKey: '',
	omdbKey: '',
	tvdbKey: '',
	tvdbPinKey: '',
	secretKeys: false,
	jellyfin: null,
	jellyfinToken: '',
	jellyfinTonight: false,
	stremioToken: '',
	nuvio: null,
	nuvioToken: '',
	autoSync: false,
	addUnseen: { stremio: true, nuvio: true, jellyfin: false },
	traktToken: '',
	simklToken: '',
	malToken: '',
	anilistToken: '',
	accountIds: { trakt: '', simkl: '', mal: '', anilist: '' },
	autoSend: [],
	sendParts: { viewings: true, ratings: true, statuses: true },
	openedMinutes: 5,
	folder: 'Seen & Noted',
	posterFolder: '',
	bannerFolder: '',
	isSharedFolder: false,
	language: '',
	country: guessCountry(new Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language),
	offlinePosters: true,
	// Much heavier than posters
	offlineBanners: false,
	sort: 'watched',
	descending: true,
	posterWidth: 150,
	cardInfo: ['title', 'year', 'rating', 'date'],
	listInfo: ['year', 'director', 'runtime', 'rating', 'date'],
	resumeLayout: 'rows',
	resumeParts: [...RESUME_PARTS],
	isResumeFolded: false,
	clickOpens: 'sheet',
	libraryLayout: 'grid',
	libraryGroup: '',
	views: [],
	bannerHeight: 130,
	platforms: [],
	mergeChannels: true,
	platformAlerts: true,
	releaseAlerts: false,
	keepShows: false,
	keepsImported: true,
	showsImported: false,
	goal: 0,
	goals: {},
	ratingMeanings: {},
	ratingScale: 'five',
	exportRounding: 'nearest',
	statusNames: {},
	hiddenStatuses: [],
	ownStatuses: [],
	warnings: false,
	warningSubjects: [],
	warningsOpen: false,
	warningsTonight: 'mark',
	dogDieKey: '',
	dogDieTopics: [],
	dogDieNotes: false,
	dogDieSubjectsOn: '',
	dogDiePages: {},
	moods: null,
	usesCriteria: false,
	criteria: [],
	criteriaAverage: 'suggest',
	ownFields: [],
	sheetExtras: [],
	elsewhereSources: [...ELSEWHERE],
	elsewhereAuto: true,
	keepRoles: false,
	keepEpisodes: false,
	personFolder: '',
	personParts: [...PERSON_PARTS],
	personTitles: 'posters',
	episodeLayout: 'list',
	episodeNumbers: true,
	offlineSize: 300,
	historySize: 200,
	bestStreak: 0,
	gameChoices: {},
	bingo: null,
	bingoSize: 3,
	bingoOnce: true,
	bingoChallenges: [],
	grid: null,
	calendar: { films: true, episodes: true, reminder: 'none' },
	pictures: {},
	hiddenMoment: [],
	hideSeenMoment: false,
	journalView: 'list',
	monthHidden: [],
	weekStart: 'monday',
	trailerWindow: true,
	hiddenRecapBlocks: [],
	yearTitles: {},
	recapKind: '',
	recapPicks: {},
	recapOneBySaga: true,
	translateTitles: true,
	refreshSkipped: [],
	useCreationDate: true,
	dailyNote: false,
	dailyLine: '',
	dailyHeading: '',
	dailyRead: false,
	dailyReadDays: 30,
	dailyReadNotice: true,
	dailyIgnored: [],
	verified: [],
	fileName: '',
	tags: '',
	templatePath: '',
	hasShowTemplate: false,
	showTemplatePath: '',
	hiddenFeatures: [],
	ownFeatures: null,
	myName: '',
	filtersOpen: false,
	foldedStats: [],
	tabOrder: [],
	sheetOrder: [],
	statsOrder: [],
	awardsShown: 2,
	quoteLanguage: '',
	episodeOrders: {},
	followed: [],
	refused: [],
	notedTag: '',
	notedAs: {},
	alike: null,
	alikeSaved: [],
	tonightShown: [],
	quoteStyle: 'block',
	ended: { checkedOn: '', back: [] },
	modules: {},
	theme: 'obsidian',
	customTheme: null,
	hidesWelcome: false,
	offersSteps: false,
	answeredPlugins: [],
	answeredLanguage: '',
	propertyOrder: [],
	propertyNames: {},
	formerNames: {},
	hiddenProperties: [],
	listFormat: 'text',
};
