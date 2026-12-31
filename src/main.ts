import { backgroundDetails, keptChanges, readKept, tmdbDetails, type KeptDetails } from './modules/screen/domain/keptDetails';
import { detailsFromNote, episodesBlock, readEpisodes, seasonsToRead, writeEpisodes, type KnownEpisodes } from './modules/screen/domain/noteShow';
import { isStandIn, pictureUrl } from './modules/screen/domain/poster';
import { base64ToArrayBuffer, Notice, parseFrontMatterAliases, Plugin, requestUrl, requireApiVersion, TFile, type EventRef, type Menu, type RequestUrlParam } from 'obsidian';
import { platformNames } from './modules/screen/domain/names';
import { findBookNote } from './modules/screen/domain/bookNote';
import { failedTitles } from './modules/screen/domain/failures';
import { dayBefore, isValidDate, parseDate, toLocalDate } from './modules/screen/domain/dates';
import { changeEpisodeDate, episodeDateProperties, newEpisodeDates, type WatchedEpisode } from './modules/screen/domain/episodeDates';
import { countSeen, formatSeen, hasAired, joinEpisodes, parseSeen, readSeen, skippedProperty, showStatus, withEpisodes, type Episode, type SeenEpisodes } from './modules/screen/domain/episodes';
import { isKnownStatus, isSameStatus, keepOwn, meaningOf, type OwnStatus, ratingOf, toDates, toText, useOwnStatuses, STOPPED_STATUSES, WATCHED_STATUSES, type Frontmatter, type Media, type MediaType } from './modules/screen/domain/media';
import { elsewhereProperties, showProgress, imdbIdOf, detailsTitle, handProperties, originCountries, newNoteProperties, refreshChanges, tmdbTitle, type ByHand, type TmdbDetails, type UserChoices } from './modules/screen/domain/properties';
import { normalize } from './modules/screen/domain/search';
import { TABS } from './modules/screen/domain/order';
import type { PictureMove } from './modules/screen/ui/movePicturesModal';
import { NotedTitles } from './modules/screen/services/noted';
import { linesOf, onlyNew, parseRun, readRuns } from './modules/screen/domain/runs';
import { restartProperties, rewatched } from './modules/screen/domain/restart';
import { withSeed, NO_ALIKE, type AlikeSeed } from './modules/screen/domain/alike';
import { titleOfLink } from './modules/screen/domain/titleLink';
import { episodeKey, episodeNoteProperties, parseEpisodeNotes, seasonRating, type EpisodeNote } from './modules/screen/domain/episodeNotes';
import { isStartOf, keepRating, parseViewings, viewingProperties, type Viewing } from './modules/screen/domain/viewings';
import { defaultLanguage, formatDate, formatDuration, formatRating, inEveryLanguage, moodName, nameStatuses, statusLabel, t } from './modules/screen/i18n';
import { criteriaAverage as averageOfCriteria, criteriaProperty, isSameCriterion, parseCriteria, withCriterionRenamed } from './modules/screen/domain/criteria';
import { cleanFields, fieldKey, foundFields, fieldRenamed, fieldRenamedBack, withRenamedOptions, type OwnField } from './modules/screen/domain/fields';
import { importedFields, importedValue, type ImportedField } from './modules/screen/domain/importedFields';
import { readBlocks } from './modules/screen/domain/kept';
import { useOwnWords, withWord, wordIn } from './modules/screen/domain/search';
import { allMoods, cleanMoods, isInMood, moodKey } from './modules/screen/domain/moods';
import { PERSON_PARTS } from './modules/screen/domain/personPages';
import { bareDetails, cleanSources, type Found } from './modules/screen/domain/elsewhere';
import { ElsewhereClient } from './modules/screen/providers/elsewhere';
import { PersonPages } from './modules/screen/services/personPages';
import { isPriority, priorityField, priorityWord } from './modules/screen/domain/priority';
import { cleanExtras, type SheetExtra } from './modules/screen/domain/sheetExtras';
import { timesSeen, undatedOf, undatedProperty, undatedTimes } from './modules/screen/domain/timesSeen';
import { History } from './modules/screen/services/history';
import { OfflineSheets } from './modules/screen/services/offline';
import { markOf, packEntry, type SettingStep } from './modules/screen/domain/history';
import { HelpModal } from './modules/screen/ui/helpModal';
import { cleanLanguage } from './modules/screen/domain/languages';
import { HistoryModal } from './modules/screen/ui/historyModal';
import { Library, type CreatedNote, type UndoEntry } from './modules/screen/library';
import { writeInDailyNote, type SeenTitle } from './modules/screen/services/dailyNote';
import { DailyReader, type DailyFound } from './modules/screen/services/dailyReader';
import { formatEpisodes, isViewingKnown, missingFrom } from './modules/screen/domain/dailyRead';
import { DailyReadModal } from './modules/screen/ui/dailyReadModal';
import { Changes } from './modules/screen/services/changes';
import { Availability, type Arrival } from './modules/screen/services/availability';
import { EpisodePages } from './modules/screen/services/episodePages';
import { Lists } from './modules/screen/services/lists';
import { readMerge, undoMerge } from './modules/screen/services/merger';
import { Themes } from './modules/screen/services/themes';
import { runPool } from './core/pool';
import { Posters } from './modules/screen/services/posters';
import { followedNews, type FollowedNews } from './modules/screen/services/followed';
import { releases, type Schedule } from './modules/screen/services/schedule';
import { ShowKeeper } from './modules/screen/services/showKeeper';
import { canBeElsewhere, matchElsewhere, ON_ITS_OWN, searchesElsewhere } from './modules/screen/services/elsewhereMatch';
import { matchTitles, withoutListed, writeMatches, type ImportOptions, type ImportReport, type MatchResult } from './modules/screen/services/importer';
import type { ImportedTitle } from './modules/screen/domain/imports';
import { quoteBlock } from './modules/screen/domain/importPreview';
import { hasFeature, NOT_ESSENTIAL, type Feature } from './modules/screen/domain/features';
import { UserError } from './core/userError';
import { withoutRefused, withRefused, type Refused } from './modules/screen/domain/refused';
import { isPlanDone, NO_PLAN } from './modules/screen/domain/plan';
import { endStart, isFinished, NO_START, startOnStatus } from './modules/screen/domain/started';
import { seasonNews, stillWanted, withoutSkipped, type RefreshPreview, type SeasonNews } from './modules/screen/domain/refreshPreview';
import { readSaved } from './core/settings/savedSettings';
import { fillKeys, forgetKeys, toSave, type SecretStore } from './core/settings/secretKeys';
import { episodeCode } from './modules/screen/domain/schedule';
import { newsSince, releaseNews } from './modules/screen/domain/releaseNews';
import { fillGaps, replaceChanges } from './modules/screen/domain/health';
import { noteFileName } from './modules/screen/domain/filename';
import { givable, ratingMeaning, useScale } from './modules/screen/domain/rating';
import { DEFAULT_SETTINGS, type SeenAndNotedSettings } from './modules/screen/settings';
import { JellyfinClient, JellyfinError, type HttpSend } from './modules/screen/providers/jellyfin';
import { CLIENT_IDS, type AccountId, type AccountStore } from './modules/screen/providers/account';
import { AutoSync, isAccount, SERVICES, SERVICE_NAMES, type News, type Service } from './modules/screen/services/autoSync';
import { MAL_PROTOCOL, MalClient } from './modules/screen/providers/mal';
import { Sender } from './modules/screen/services/sender';
import { SimklClient } from './modules/screen/providers/simkl';
import { TraktClient } from './modules/screen/providers/trakt';
import type { Outgoing } from './modules/screen/domain/remote';
import { SendModal } from './modules/screen/ui/sendModal';
import { PlayerError, type Pairing } from './modules/screen/providers/pairing';
import { NuvioClient, readSession } from './modules/screen/providers/nuvio';
import { StremioClient } from './modules/screen/providers/stremio';
import { itemOf, pageUrl, type HomeTitle } from './modules/screen/domain/jellyfin';
import { CinemetaClient } from './modules/screen/providers/cinemeta';
import { isImdbId, OmdbClient, OmdbError } from './modules/screen/providers/omdb';
import { DogDieClient, DogDieError, dogDieKey, type TitleVotes, wantedTitle, type WantedTitle } from './modules/screen/providers/dogDie';
import { isNoteOld, readNotedVotes, type SubjectVotes, toldBySubject, VOTES_PROPERTIES, votesBySubject, writeVotes } from './modules/screen/domain/dogDie';
import { SensCritiqueClient, SensCritiqueError } from './modules/screen/providers/sensCritique';
import { WikidataClient } from './modules/screen/providers/wikidata';
import { WikiquoteClient, WikiquoteError } from './modules/screen/providers/wikiquote';
import { AnilistClient } from './modules/screen/providers/anilist';
import type { AnimeHelp } from './modules/screen/providers/animeAccount';
import { AnimeListClient } from './modules/screen/providers/animeList';
import type { AnimeSite } from './modules/screen/domain/anime';
import { TvdbClient, TvdbError } from './modules/screen/providers/tvdb';
import type { SearchResult } from './modules/screen/domain/searchResult';
import { TmdbClient, TmdbError, type HttpGet, type HttpResponse } from './modules/screen/providers/tmdb';
import { AddModal } from './modules/screen/ui/addModal';
import { BASES_VIEW, createBase, registerBases } from './modules/screen/ui/basesView';
import { Suggestions } from './modules/screen/services/suggestions';
import { openGames, shownGames } from './modules/screen/ui/games/games';
import { EpisodeLinkModal } from './modules/screen/ui/episodeLink';
import { CalendarModal } from './modules/screen/ui/calendarModal';
import { ExportModal } from './modules/screen/ui/exportModal';
import { GuessDatesModal } from './modules/screen/ui/bulkModals';
import { EpisodeDaysModal } from './modules/screen/ui/episodeDaysModal';
import { RefreshModal } from './modules/screen/ui/refreshModal';
import { HealthModal } from './modules/screen/ui/healthModal';
import { InsertQuoteModal } from './modules/screen/ui/insertQuote';
import { ImportModal } from './modules/screen/ui/importModal';
import { PlatformsModal } from './modules/screen/ui/platformsModal';
import { FriendsModal } from './modules/screen/ui/friendModals';
import { Friends } from './modules/screen/services/friends';
import { PasteListModal } from './modules/screen/ui/shareListModals';
import { SeenAndNotedSettingTab } from './modules/screen/ui/settingsTab';
import { RateModal } from './modules/screen/ui/rateModal';
import { SheetModal, type Page } from './modules/screen/ui/sheet';
import { RecapModal } from './modules/screen/ui/recapModal';
import type { Source } from './modules/screen/ui/tonightTab';
import { TemplateModal } from './modules/screen/ui/templateModal';
import { templateFor } from './modules/screen/domain/template';
import { SideView, SIDE_VIEW } from './modules/screen/ui/sideView';
import { LibraryView, VIEW_TYPE } from './modules/screen/ui/view';
import { Widget, WidgetPicker } from './modules/screen/ui/widget';

export interface Progress {
	update: (done: number, total: number) => void;
	isCancelled: () => boolean;
}

// A server at home does not answer from elsewhere, and Obsidian would wait for minutes
const ANSWER_LIMIT = 30_000;
// The day of the last message about what came out
const LAST_NEWS = 'seen-and-noted-news';
const shortList = (names: string[]) => names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '');
// An evening
const COMPANY_LASTS = 12 * 60 * 60 * 1000;
async function withLimit<T>(answer: Promise<T>): Promise<T> {
	let timer = 0;
	const limit = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('No answer')), ANSWER_LIMIT); });
	try {
		return await Promise.race([answer, limit]);
	} finally {
		window.clearTimeout(timer);
	}
}

const NO_VOTES = Object.fromEntries(VOTES_PROPERTIES.map(name => [name, undefined]));

const isEmptyValue = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// A file changed by hand must not break the screens
function cleanLists(settings: SeenAndNotedSettings): void {
	settings.language = cleanLanguage(settings.language);
	settings.moods = cleanMoods(settings.moods);
	settings.ownFields = cleanFields(settings.ownFields);
	settings.sheetExtras = cleanExtras(settings.sheetExtras);
	settings.criteria = Array.isArray(settings.criteria) ? settings.criteria.filter(name => typeof name === 'string' && name.trim() !== '') : [];
	settings.elsewhereSources = cleanSources(settings.elsewhereSources);
	settings.personParts = Array.isArray(settings.personParts) ? settings.personParts : [...PERSON_PARTS];
}

export default class SeenAndNotedPlugin extends Plugin {
	settings: SeenAndNotedSettings = { ...DEFAULT_SETTINGS };
	// Installed today: nothing was saved yet when it started
	isNew = false;
	library!: Library;
	posters!: Posters;
	tmdb!: TmdbClient;
	elsewhere!: ElsewhereClient;
	availability!: Availability;
	lists!: Lists;
	friends!: Friends;
	// Who is there tonight: the paths of their notes, until Obsidian is closed
	private readonly company = { paths: new Set<string>(), names: [] as string[], at: 0 };
	readonly noted = new NotedTitles(this);
	private readonly askedAgain = new Map<string, Promise<SearchResult | null>>();
	themes!: Themes;
	episodePages!: EpisodePages;
	personPages!: PersonPages;
	omdb!: OmdbClient;
	tvdb!: TvdbClient;
	dogDie!: DogDieClient;
	animeList!: AnimeListClient;
	cinemeta!: CinemetaClient;
	sensCritique!: SensCritiqueClient;
	jellyfin!: JellyfinClient;
	stremio!: StremioClient;
	nuvio!: NuvioClient;
	trakt!: TraktClient;
	simkl!: SimklClient;
	mal!: MalClient;
	anilist!: AnilistClient;
	sender!: Sender;
	daily!: DailyReader;
	autoSync!: AutoSync;
	readonly showKeeper = new ShowKeeper(this);
	wikiquote!: WikiquoteClient;
	wikidata!: WikidataClient;
	suggestions!: Suggestions;
	changes!: Changes;
	history!: History;
	offline!: OfflineSheets;
	// The settings on the disk could not be read: nothing is written over them
	private isDamaged = false;
	private damagedNotice: Notice | null = null;
	private isBusy = false;
	// Said once until Obsidian is opened again
	private readonly toldLost = new Set<string>();
	isUnloaded = false;

	async onload(): Promise<void> {
		const saved = readSaved(DEFAULT_SETTINGS, await this.loadData().catch(() => undefined) as unknown);
		this.settings = saved.settings;
		cleanLists(this.settings);
		this.isDamaged = saved.isDamaged;
		this.isNew = saved.isNew;
		// Everything at once is a lot for a first day. The first page asks what to add.
		if (saved.isNew) this.settings.hiddenFeatures = [...NOT_ESSENTIAL];
		fillKeys(this.settings, this.secrets());
		this.changes = new Changes(this);
		const folder = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		this.sentPath = `${folder}/exports.json`;
		this.mergePath = `${folder}/merge.json`;
		this.history = new History(this, `${folder}/history.json`);
		this.library = new Library(this.app, () => this.settings, `${folder}/undo.json`);
		this.lists = new Lists(this.app, this.library, () => this.settings);
		this.friends = new Friends(this.app, this);
		this.episodePages = new EpisodePages(this.app, this.library, () => this.settings);
		this.personPages = new PersonPages(this.app, this.library, () => this.settings);
		this.availability = new Availability(this, `${folder}/availability.json`);
		this.posters = new Posters(this.app, this.library, () => this.settings);
		this.offline = new OfflineSheets(() => this.shows('offlineSheets'), () => this.settings.offlineSize);
		this.register(() => this.offline.close());
		this.tmdb = new TmdbClient(async (url, headers) => {
			const response = await requestUrl({ url, headers, throw: false });
			// The body of an error is not always JSON
			return { status: response.status, headers: response.headers, json: response.status < 300 ? response.json as unknown : null };
		}, () => ({ apiKey: this.settings.apiKey, language: this.language(), latinTitles: this.shows('latinTitles'), sagaNumbers: this.wantsSagaNumbers(), country: this.settings.country, isKeyless: this.shows('keyless'), imdbIdOf: (type, id) => this.library.find(type, id)?.imdbId ?? '' }), undefined, this.offline);

		const send = async (request: RequestUrlParam): Promise<HttpResponse> => {
			const response = await requestUrl({ ...request, throw: false });
			let json: unknown = null;
			try {
				json = response.json as unknown;
			} catch {
				// An error page
			}
			return { status: response.status, headers: response.headers, json };
		};
		const get: HttpGet = (url, headers) => send({ url, headers });
		useOwnStatuses(() => this.settings.ownStatuses);
		nameStatuses(() => this.settings.statusNames);
		useScale(() => this.settings.ratingScale);
		useOwnWords(() => {
			const moods = allMoods(this.settings.moods);
			return { fields: this.settings.ownFields, criteria: this.settings.criteria, moods: media => moods.filter(mood => isInMood(mood, media)).flatMap(mood => [moodName(mood), moodKey(mood)]) };
		});
		this.suggestions = new Suggestions(this);
		this.cinemeta = new CinemetaClient(get);
		this.animeList = new AnimeListClient(get);
		this.omdb = new OmdbClient(get, () => this.settings.omdbKey);
		const votesPath = `${folder}/doesthedogdie.json`;
		const { adapter } = this.app.vault;
		this.dogDie = new DogDieClient(get, {
			read: async () => await adapter.exists(votesPath) ? JSON.parse(await adapter.read(votesPath)) as unknown : null,
			write: data => adapter.write(votesPath, JSON.stringify(data)),
			remove: async () => { if (await adapter.exists(votesPath)) await adapter.remove(votesPath); },
		}, () => this.settings.dogDieKey, () => this.settings.dogDiePages);
		this.sensCritique = new SensCritiqueClient((url, body, headers) => send({ url, method: 'POST', contentType: 'application/json', body, headers }));
		const sendJson: HttpSend = ({ body, contentType, ...request }) => withLimit(send({ ...request, ...(body ? { body, contentType: contentType ?? 'application/json' } : {}) }));
		this.tvdb = new TvdbClient(sendJson, () => ({ key: this.settings.tvdbKey, pin: this.settings.tvdbPinKey }));
		this.elsewhere = new ElsewhereClient(get, sendJson, this.animeList, this.tmdb, this.tvdb, () => ({ sources: this.settings.elsewhereSources, hasTmdbKey: this.settings.apiKey !== '', language: this.language() }));
		this.jellyfin = new JellyfinClient(sendJson, () => {
			const { jellyfin: account, jellyfinToken: token } = this.settings;
			return account && token ? { account, token } : null;
		}, this.manifest.version);
		this.stremio = new StremioClient(sendJson, () => this.settings.stremioToken, base64ToArrayBuffer);
		this.nuvio = new NuvioClient(sendJson, () => {
			const { nuvio: account, nuvioToken } = this.settings;
			const session = readSession(nuvioToken);
			return account && session ? { account, session } : null;
		}, async session => {
			this.settings.nuvioToken = JSON.stringify(session);
			await this.keepSettings();
		});
		this.trakt = new TraktClient(sendJson, this.accountStore('trakt'));
		this.simkl = new SimklClient(sendJson, this.accountStore('simkl'), this.manifest.version);
		const animeHelp = (site: AnimeSite): AnimeHelp => ({
			list: () => this.animeList.load(site), seasons: id => this.seasonsOf(id),
			seasonRating: ({ type, tmdbId }, season) => {
				const media = this.library.find(type, tmdbId);
				const found = media ? seasonRating(parseEpisodeNotes(this.library.frontmatter(media)['episode_notes']), season) : null;
				return found && !found.isAverage ? Math.round(found.rating * 2) : null;
			},
		});
		this.mal = new MalClient(sendJson, this.accountStore('mal'), animeHelp('mal_id'));
		this.anilist = new AnilistClient(sendJson, this.accountStore('anilist'), animeHelp('anilist_id'));
		this.daily = new DailyReader(this);
		this.register(() => this.daily.stop());
		this.sender = new Sender(this, `${folder}/accounts.json`);
		this.registerEvent(this.library.on('changed', () => this.sender.onChange()));
		this.register(() => this.sender.stop());
		this.registerObsidianProtocolHandler(MAL_PROTOCOL, values => { this.mal.receive(values); });
		this.autoSync = new AutoSync(this, `${folder}/sync.json`);
		this.wikiquote = new WikiquoteClient(get);
		this.wikidata = new WikidataClient(get, () => this.language());

		this.themes = new Themes(this);
		if (this.isDamaged) this.app.workspace.onLayoutReady(() => this.warnDamaged());
		this.themes.start();
		this.registerView(VIEW_TYPE, leaf => new LibraryView(leaf, this));
		this.registerView(SIDE_VIEW, leaf => new SideView(leaf, this));
		this.addSettingTab(new SeenAndNotedSettingTab(this));
		this.addRibbonIcon('clapperboard', t('open'), () => void this.openLibrary());
		this.addCommand({ id: 'open', name: t('open'), callback: () => void this.openLibrary() });
		this.addCommand({ id: 'open-sidebar', name: t('openSidebar'), checkCallback: isCheck => this.ifShown('sidebar', isCheck, () => void this.openSidebar()) });
		this.addCommand({ id: 'add', name: t('add'), callback: () => this.openAdd() });
		this.addCommand({ id: 'add-by-hand', name: t('byHand'), checkCallback: isCheck => this.ifShown('byHand', isCheck, () => new AddModal(this, '', null, false, true).open()) });
		this.addCommand({ id: 'read-daily-notes', name: t('dailyRead'), checkCallback: isCheck => {
			if (this.settings.dailyRead && !isCheck) this.openDailyRead();
			return this.settings.dailyRead;
		} });
		this.addCommand({ id: 'fill-dates', name: t('guessDates'), callback: () => new GuessDatesModal(this).open() });
		this.addCommand({ id: 'refresh', name: t('refresh'), callback: () => { if (this.hasKey()) new RefreshModal(this).open(); } });
		this.addCommand({ id: 'download-posters', name: t('downloadPosters'), callback: () => void this.downloadPosters() });
		this.addCommand({ id: 'download-banners', name: t('downloadBanners'), checkCallback: isCheck => this.ifShown('backdrop', isCheck, () => void this.downloadBanners()) });
		this.addCommand({ id: 'check-library', name: t('health'), checkCallback: isCheck => this.ifShown('health', isCheck, () => this.openHealth()) });
		this.addCommand({ id: 'year-in-review', name: t('recap'), checkCallback: isCheck => this.ifShown('recap', isCheck, () => this.openRecap()) });
		this.addCommand({ id: 'month-in-review', name: t('recapOfMonth'), checkCallback: isCheck => this.ifShown('recap', isCheck, () => {
			// In the first days, the month to look back on is the one that has just ended
			const day = new Date();
			day.setDate(day.getDate() - 7);
			this.openRecap(day.getFullYear(), day.getMonth());
		}) });
		this.addCommand({ id: 'fill-episode-dates', name: t('episodeDays'), checkCallback: isCheck => this.ifShown('episodeDates', isCheck, () => new EpisodeDaysModal(this).open()) });
		this.addCommand({ id: 'check-platforms', name: t('checkPlatforms'), callback: () => void this.checkPlatforms(true) });
		this.addCommand({
			id: 'check-services', name: t('checkServices'),
			checkCallback: isCheck => {
				if (this.connected().length === 0) return false;
				if (!isCheck) void this.checkServices(true);
				return true;
			},
		});
		this.addCommand({ id: 'template', name: t('template'), callback: () => new TemplateModal(this).open() });
		this.addCommand({ id: 'journal', name: t('openJournal'), checkCallback: isCheck => this.ifShown('journal', isCheck, () => void this.openTab('journal')) });
		for (const tab of TABS) {
			if (tab === 'journal') continue;
			this.addCommand({ id: `open-${tab}`, name: t('openTab', { name: t(tab) }), checkCallback: isCheck => {
				if (tab !== 'library' && !this.shows(tab)) return false;
				if (!isCheck) void this.openTab(tab);
				return true;
			} });
		}
		this.updateViewCommands();
		this.addCommand({ id: 'rate-seen', name: t('rateSeen'), checkCallback: isCheck => this.ifShown('rateQueue', isCheck, () => this.openRating()) });
		this.addCommand({ id: 'undo', name: t('undo'), callback: () => void this.undo() });
		this.addCommand({ id: 'help', name: t('helpCommand'), callback: () => new HelpModal(this).open() });
		this.addCommand({ id: 'history', name: t('history'), checkCallback: isCheck => this.ifShown('history', isCheck, () => new HistoryModal(this).open()) });

		this.addCommand({ id: 'import', name: t('importLibrary'), callback: () => new ImportModal(this).open() });
		this.addCommand({ id: 'export', name: t('export'), callback: () => new ExportModal(this).open() });
		this.addCommand({ id: 'calendar', name: t('calendar'), checkCallback: isCheck => this.ifShown('calendar', isCheck, () => new CalendarModal(this).open()) });
		this.addCommand({ id: 'duel', name: t('features.games'), checkCallback: isCheck => this.ifShown(shownGames(this)[0] ?? 'duel', isCheck, () => openGames(this)) });
		this.addCommand({ id: 'together', name: t('together'), checkCallback: isCheck => this.ifShown('together', isCheck, () => this.openFriends()) });
		this.addCommand({ id: 'paste-list', name: t('pasteList'), checkCallback: isCheck => this.ifShown('shareLists', isCheck, () => new PasteListModal(this, path => void this.openList(path)).open()) });
		this.addCommand({ id: 'add-many', name: t('addMany'), checkCallback: isCheck => this.ifShown('addMany', isCheck, () => this.openAddMany()) });
		this.addCommand({
			id: 'insert-episode', name: t('insertEpisode'),
			editorCheckCallback: (isCheck, editor, { file }) => this.ifShown('episodePages', isCheck, () => new EpisodeLinkModal(this, editor, file?.path ?? '').open()),
		});
		this.addCommand({ id: 'insert-quote', name: t('insertQuote'), editorCheckCallback: (isCheck, editor, { file }) => this.ifShown('insertQuote', isCheck, () => new InsertQuoteModal(this, editor, file?.path ?? '').open()) });
		this.addCommand({ id: 'open-note-sheet', name: t('openSheetOfNote'), checkCallback: isCheck => {
			const person = this.personOf(this.app.workspace.getActiveFile());
			if (person === null) return this.withOpenNote(isCheck, media => this.openSheet({ kind: 'media', path: media.path }));
			if (!isCheck) this.openSheet({ kind: 'person', id: person });
			return true;
		} });
		this.addCommand({ id: 'refresh-note', name: t('refreshNote'), checkCallback: isCheck => this.withOpenNote(isCheck, media => void this.run(() => this.refreshNote(media)), true) });
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			const media = this.shows('noteMenu') ? this.library.at(file.path) : undefined;
			const person = this.shows('noteMenu') && file instanceof TFile ? this.personOf(file) : null;
			if (person !== null) menu.addItem(item => item.setSection('open').setTitle(t('openSheetMenu')).setIcon('clapperboard').onClick(() => this.openSheet({ kind: 'person', id: person })));
			if (media) menu.addItem(item => item.setSection('open').setTitle(t('openSheetMenu')).setIcon('clapperboard').onClick(() => this.openSheet({ kind: 'media', path: media.path })));
		}));
		this.receiveTitles();
		this.addCommand({ id: 'create-base', name: t('createBase'), callback: () => void this.run(() => createBase(this)) });
		this.addCommand({ id: 'insert-widget', name: t('insertWidget'), editorCallback: (editor, { file }) => new WidgetPicker(this, editor, file?.path ?? '').open() });
		this.registerMarkdownCodeBlockProcessor('seen-and-noted', (source, element, context) => {
			context.addChild(new Widget(element, this, source, context.sourcePath));
		});
		registerBases(this, BASES_VIEW);

		const onChange = (path: string) => {
			if (this.library.contains(path) || [this.posters.folder(), this.posters.bannerFolder()].some(folder => path.startsWith(`${folder}/`))) this.library.invalidate(true);
		};
		// A list can be anywhere, and may just have stopped being one
		const listPaths = new Set<string>();
		const onListChange = (path: string, file: unknown) => {
			const isList = this.lists.isList(file);
			if (isList || listPaths.has(path)) this.library.invalidate(true);
			if (isList) listPaths.add(path);
			else listPaths.delete(path);
		};
		this.registerEvent(this.app.metadataCache.on('changed', file => { onChange(file.path); onListChange(file.path, file); this.daily.touch(file.path); }));
		this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => this.daily.leave(leaf)));
		this.app.workspace.onLayoutReady(() => {
			this.library.invalidate();
			if (this.shows('history')) void this.history.load();
			// Once a day, after the start of Obsidian has calmed down
			const start = window.setTimeout(() => void this.checkDaily(), 10_000);
			this.register(() => window.clearTimeout(start));
			this.registerInterval(window.setInterval(() => void this.checkDaily(), 60 * 60 * 1000));
			this.registerEvent(this.app.vault.on('create', file => onChange(file.path)));
			this.app.vault.getMarkdownFiles().filter(file => this.lists.isList(file)).forEach(({ path }) => listPaths.add(path));
			this.registerEvent(this.app.vault.on('delete', file => { onChange(file.path); onListChange(file.path, null); }));
			this.registerEvent(this.app.vault.on('rename', (file, oldPath) => { onChange(file.path); onChange(oldPath); void this.history.renamed(oldPath, file.path); onListChange(oldPath, null); onListChange(file.path, file); }));
		});
	}

	// "Share" of a phone, obsidian://seen-and-noted?open=movie-949 and obsidian://seen-and-noted?add=… for shortcuts and bookmarks
	private receiveTitles(): void {
		this.registerObsidianProtocolHandler(this.manifest.id, ({ add, open }) => {
			const title = titleOfLink(open);
			// A link can be what starts Obsidian
			if (title) this.app.workspace.onLayoutReady(() => { if (this.library.find(title.type, title.id) || this.hasCatalog()) this.openSheet({ kind: 'title', ...title }); });
			else if (add) this.openAdd(add, true);
			else void this.openLibrary();
		});
		// Used by the daily notes of Obsidian, but missing from its public types
		const workspace = this.app.workspace as unknown as { on(name: 'receive-text-menu', callback: (menu: Menu, text: string) => void): EventRef };
		this.registerEvent(workspace.on('receive-text-menu', (menu, text) => {
			if (!this.shows('share')) return;
			menu.addItem(item => item.setSection('options').setTitle(t('addShared')).setIcon('clapperboard').onClick(() => this.openAdd(text.trim(), true)));
		}));
	}

	// Another device changed them, through a sync. Without this, the next save here would erase its changes.
	async onExternalSettingsChange(): Promise<void> {
		const data = await this.loadData().catch(() => undefined) as unknown;
		const { settings, isDamaged } = readSaved(DEFAULT_SETTINGS, data);
		// Missing or half written: what is known here is better
		if (isDamaged || data === null) return;
		this.isDamaged = false;
		this.damagedNotice?.hide();
		cleanLists(settings);
		fillKeys(settings, this.secrets(), this.settings);
		// The same object: windows already open use it
		Object.assign(this.settings, settings);
		this.themes.apply();
		this.updateViewCommands();
		this.library.invalidate();
	}

	onunload(): void {
		this.isUnloaded = true;
		this.changes.hide();
		this.history.stop();
		this.damagedNotice?.hide();
		this.themes.stop();
		this.library.dispose();
	}

	shows(feature: Feature): boolean {
		return hasFeature(this.settings.hiddenFeatures, feature);
	}

	private personOf(file: TFile | null): number | null {
		return file && this.shows('personPages') ? this.personPages.idOf(file) : null;
	}

	// A command of a hidden feature is not in the palette
	private ifShown(feature: Feature, isCheck: boolean, action: () => void): boolean {
		if (!this.shows(feature)) return false;
		if (!isCheck) action();
		return true;
	}

	// Only in the palette when the note on screen is a title
	private withOpenNote(isCheck: boolean, action: (media: Media) => void, needsTmdb = false): boolean {
		const media = this.library.at(this.app.workspace.getActiveFile()?.path ?? '');
		if (!media || (needsTmdb && media.tmdbId === null)) return false;
		if (!isCheck) action(media);
		return true;
	}

	private async writeSettings(): Promise<void> {
		if (this.isDamaged) return this.warnDamaged();
		await this.saveData(toSave(this.settings, this.secrets()));
	}

	// Since Obsidian 1.11.4
	secrets(): SecretStore | null {
		return requireApiVersion('1.11.4') ? this.app.secretStorage : null;
	}

	async moveKeys(isSecret: boolean): Promise<void> {
		this.settings.secretKeys = isSecret;
		await this.keepSettings();
		if (!isSecret && !this.isDamaged) forgetKeys(this.secrets());
	}

	async connectJellyfin(address: string, name: string, password: string): Promise<void> {
		const { account, token } = await this.jellyfin.connect(address, name, password);
		this.settings.jellyfin = account;
		this.settings.jellyfinToken = token;
		this.jellyfin.forget();
		await this.autoSync.forget('jellyfin');
		await this.saveSettings();
	}

	async disconnectJellyfin(): Promise<void> {
		const goodbye = this.jellyfin.disconnect();
		this.settings.jellyfin = null;
		this.settings.jellyfinToken = '';
		this.settings.jellyfinTonight = false;
		await this.saveSettings();
		await goodbye;
	}

	usesDogDie(): boolean {
		return this.settings.warnings && this.settings.dogDieKey.trim() !== '';
	}

	// With the votes in the notes, they are still there without a key
	showsDogDie(): boolean {
		return this.usesDogDie() || (this.settings.warnings && this.settings.dogDieNotes);
	}

	private notedVotes(title: WantedTitle, media: Media | null): TitleVotes | null {
		if (!media || !this.settings.warnings || !this.settings.dogDieNotes) return null;
		const noted = readNotedVotes(this.library.frontmatter(media));
		const page = this.settings.dogDiePages[dogDieKey(title)];
		// Another page was chosen since
		if (!noted || (page !== undefined && page !== noted.id)) return null;
		// The numbers, as long as they are still here
		const known = this.usesDogDie() ? this.dogDie.known(title) : null;
		return known?.id === noted.id && known.checkedOn >= noted.checkedOn ? known : { ...noted, name: '', year: null, votes: [] };
	}

	subjectsOf({ told, votes }: TitleVotes): SubjectVotes[] {
		const { warningSubjects, dogDieTopics } = this.settings;
		return told ? toldBySubject({ told }, warningSubjects, dogDieTopics) : votesBySubject(votes, warningSubjects, dogDieTopics);
	}

	knownVotes(title: WantedTitle, media: Media | null): TitleVotes | null {
		return this.notedVotes(title, media) ?? (this.usesDogDie() ? this.dogDie.known(title) : null);
	}

	// The note first, when the user keeps them there. Their site is asked once, then only for a recent title, other subjects or "Update".
	async readVotes(title: WantedTitle, media: Media | null, isAgain = false): Promise<TitleVotes | null> {
		const { settings } = this;
		const noted = this.notedVotes(title, media);
		if (noted && !isAgain && (!this.usesDogDie() || !isNoteOld(noted, title.year, settings.dogDieSubjectsOn, Date.now()))) return noted;
		let votes: TitleVotes | null;
		try {
			votes = await this.dogDie.votes(title, isAgain);
		} catch (error) {
			if (noted && !isAgain) return noted;
			throw error;
		}
		if (media && settings.warnings && settings.dogDieNotes) {
			const isRefused = settings.dogDiePages[dogDieKey(title)] === 0;
			// Gone from their site: what was read stays
			if (!votes && noted && !isRefused) return noted;
			// The votes are shown even if the note cannot be written
			await this.library.update(media, votes ? writeVotes(votes.id, votes.checkedOn, this.subjectsOf(votes)) : NO_VOTES, true).catch(error => console.warn('Seen & Noted: votes not written', error));
		}
		return votes;
	}

	notesWithVotes(): Media[] {
		return this.library.all().filter(media => VOTES_PROPERTIES.some(name => name in this.library.frontmatter(media)));
	}

	async removeVotes(): Promise<void> {
		const entries: { entry: UndoEntry; file: TFile | null }[] = [];
		for (const media of this.notesWithVotes()) {
			const entry = await this.library.update(media, NO_VOTES);
			if (entry) entries.push({ entry, file: this.library.file(media) });
		}
		if (entries.length === 0) return;
		this.changes.record(t('dogDieNotesRemoved', { count: entries.length }), async () => {
			let isDone = false;
			for (const { entry, file } of entries) isDone = await this.library.restore({ ...entry, path: file?.path ?? entry.path }) === true || isDone;
			return isDone;
		}, { always: true, steps: entries.map(({ entry }) => ({ kind: 'note', entry: packEntry(entry) })) });
	}

	// The warnings of the user, then the votes already read: nothing is asked for a list
	warningsOf(media: Media | undefined, title: Pick<WantedTitle, 'type' | 'tmdbId'>): { count: number; isFromSite: boolean } {
		const own = media?.warnings ?? [];
		const votes = this.knownVotes(media ? wantedTitle(media) : { ...title, imdbId: '', titles: [], year: null }, media ?? null);
		const told = votes ? this.subjectsOf(votes).filter(({ verdict, subject }) => verdict === 'yes' && !own.includes(subject)) : [];
		return { count: own.length + told.length, isFromSite: told.length > 0 };
	}

	usesJellyfin(): boolean {
		return this.uses('jellyfin');
	}

	uses(service: Service): boolean {
		return this.shows(service) && this[service].isConnected();
	}

	connected(): Service[] {
		return SERVICE_NAMES.filter(service => this.uses(service));
	}

	// The access is kept as soon as the code is accepted
	async pair(player: Exclude<Service, 'jellyfin'>): Promise<Pairing<true>> {
		const keep = async () => {
			await this.autoSync.forget(player);
			await this.saveSettings();
			return true as const;
		};
		if (isAccount(player)) {
			const pairing = await this[player].pair();
			return Object.assign(pairing, { check: this.kept(pairing, async session => {
				this.settings[`${player}Token`] = JSON.stringify(session);
				await this.sender.forget(player);
				await keep();
			}) });
		}
		if (player === 'stremio') {
			const pairing = await this.stremio.pair();
			return { ...pairing, check: async () => {
				const token = await pairing.check();
				if (!token) return null;
				this.settings.stremioToken = token;
				return keep();
			} };
		}
		const pairing = await this.nuvio.pair();
		return { ...pairing, check: async () => {
			const accepted = await pairing.check();
			if (!accepted) return null;
			this.settings.nuvio = accepted.account;
			this.settings.nuvioToken = JSON.stringify(accepted.session);
			return keep();
		} };
	}

	private kept<T>(pairing: Pairing<T>, keep: (accepted: T) => Promise<void>): () => Promise<true | null> {
		const check = pairing.check.bind(pairing);
		return async () => {
			const accepted = await check();
			if (!accepted) return null;
			await keep(accepted);
			return true;
		};
	}

	private accountStore(service: AccountId): AccountStore {
		return {
			clientId: () => this.settings.accountIds[service]?.trim() || CLIENT_IDS[service],
			token: () => this.settings[`${service}Token`],
			keep: async token => {
				this.settings[`${service}Token`] = token;
				await this.keepSettings();
			},
		};
	}

	needsAppId(service: Service): boolean {
		return isAccount(service) && !this.accountStore(service).clientId();
	}

	// How many episodes each season has on TMDB
	async seasonsOf(id: number): Promise<{ season: number; episodes: number }[]> {
		return ((await this.tmdb.details('Series', id)).seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
	}

	async sendTo(service: AccountId, items: Outgoing[]): Promise<void> {
		const report = await this.exclusive(progress => this.sender.send(service, items, progress));
		if (!report) return;
		const { sent, unknown } = report;
		new Notice([t('sent', { count: sent, name: SERVICES[service] }), unknown.length > 0 ? t('sentUnknown', { count: unknown.length, titles: shortList(unknown) }) : ''].filter(Boolean).join('\n'), unknown.length > 0 ? 12_000 : undefined);
	}

	// Too much at once to leave without the user
	announceSending(service: AccountId, count: number): void {
		const notice = new Notice(createFragment(fragment => {
			fragment.createDiv({ text: t('sendWaiting', { count, name: SERVICES[service] }) });
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('see'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				new SendModal(this, service).open();
			});
		}), 20_000);
	}

	// In the background, only what the user can do something about is said, once
	tellLost(error: unknown): void {
		if (!(error instanceof PlayerError) || !['expired', 'full'].includes(error.code)) return console.warn('Seen & Noted: not sent', error);
		const text = this.describeError(error);
		if (this.toldLost.has(text)) return;
		this.toldLost.add(text);
		new Notice(text, 10_000);
	}

	async disconnect(service: Service): Promise<void> {
		if (service === 'jellyfin') return this.disconnectJellyfin();
		if (isAccount(service)) {
			await this[service].disconnect();
			this.settings[`${service}Token`] = '';
			this.settings.autoSend = this.settings.autoSend.filter(name => name !== service);
			await this.saveSettings();
			await this.sender.forget(service);
			return this.autoSync.forget(service);
		}
		const goodbye = service === 'nuvio' ? this.nuvio.disconnect() : null;
		if (service === 'nuvio') Object.assign(this.settings, { nuvio: null, nuvioToken: '' });
		else this.settings.stremioToken = '';
		await this.saveSettings();
		await goodbye;
	}

	// Its page on the server of the user, when it is there
	async jellyfinPage(title: HomeTitle): Promise<string | null> {
		const { jellyfin } = this.settings;
		if (!this.usesJellyfin() || !jellyfin) return null;
		const id = itemOf(await this.jellyfin.titles(), title);
		return id === undefined ? null : pageUrl(jellyfin, id);
	}

	// Often a sync that has not finished: trying again is enough
	private warnDamaged(): void {
		if (this.isUnloaded || this.damagedNotice?.messageEl.isConnected) return;
		const notice = this.damagedNotice = new Notice(createFragment(fragment => {
			fragment.append(t('damaged'));
			const actions = fragment.createDiv({ cls: 'seen-and-noted-notice-actions' });
			actions.createEl('button', { text: t('tryAgain'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				void this.onExternalSettingsChange().then(() => {
					if (this.isDamaged) this.warnDamaged();
					else new Notice(t('damagedFixed'));
				});
			});
			actions.createEl('button', { text: t('newSettings'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				void this.run(() => this.startAgain());
			});
		}), 0);
	}

	// The damaged file is kept next to the new one: a key can still be read in it
	private async startAgain(): Promise<void> {
		const { adapter } = this.app.vault;
		const folder = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		const copy = `${folder}/data-damaged.json`;
		if (await adapter.exists(`${folder}/data.json`)) await adapter.write(copy, await adapter.read(`${folder}/data.json`));
		this.isDamaged = false;
		await this.saveSettings();
		new Notice(t('damagedKept', { path: copy }), 20_000);
	}

	async saveSettings(): Promise<void> {
		await this.writeSettings();
		this.updateViewCommands();
		this.library.invalidate();
	}

	// For a choice that changes nothing else on screen
	async keepSettings(): Promise<void> {
		await this.writeSettings();
	}

	language(): string {
		return this.settings.language || defaultLanguage();
	}

	// Chosen before some names were shown as one
	myPlatforms(): string[] {
		return platformNames(this.settings.platforms, this.settings);
	}

	// True when it is now one of theirs
	togglePlatform(name: string): boolean {
		const mine = this.myPlatforms();
		const isOn = !mine.includes(name);
		this.settings.platforms = isOn ? [...mine, name] : mine.filter(other => other !== name);
		void this.saveSettings();
		return isOn;
	}

	isWith(path: string): boolean {
		return this.company.paths.has(path);
	}

	watchWith(path: string, isThere: boolean): void {
		if (isThere) this.company.paths.add(path);
		else this.company.paths.delete(path);
	}

	// Told by the screen that reads their notes
	setCompany(names: string[]): void {
		Object.assign(this.company, { names, at: Date.now() });
	}

	// For a viewing of this evening, even noted after midnight
	companyOn(date: string): string[] {
		const { names, at } = this.company;
		const isTonight = date === toLocalDate(new Date()) || date === toLocalDate(new Date(at));
		return this.shows('together') && this.shows('company') && isTonight && Date.now() - at < COMPANY_LASTS ? names : [];
	}

	openFriends(onDone: () => void = () => undefined): void {
		new FriendsModal(this, onDone).open();
	}

	choosePlatforms(onDone: () => void = () => undefined): void {
		if (this.hasKey()) new PlatformsModal(this, onDone).open();
	}

	async openLibrary(): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? workspace.getLeaf('tab');
		await leaf.setViewState({ type: VIEW_TYPE, active: true });
		await workspace.revealLeaf(leaf);
	}

	async openSidebar(): Promise<void> {
		await this.app.workspace.ensureSideLeaf(SIDE_VIEW, 'right', { active: true, reveal: true });
	}

	// The lines already sent to other sites
	sentPath = '';
	mergePath = '';

	// Titles can be looked for, with or without a key
	canSearch(): boolean {
		return this.settings.apiKey !== '' || this.shows('keyless');
	}

	// The titles added before there was a key: TMDB has their picture and the rest in the language of the user
	offerCompletion(): void {
		const waiting = this.library.all().filter(({ poster, tmdbId }) => tmdbId !== null && isStandIn(poster));
		if (waiting.length === 0) return;
		const notice = new Notice(createFragment(fragment => {
			fragment.append(t('keylessComplete', { count: waiting.length }));
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('keylessCompleteYes'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				void this.refreshAll(waiting);
			});
		}), 30_000);
	}

	private hasCatalog(): boolean {
		return this.canSearch() || this.hasKey();
	}

	private hasKey(): boolean {
		if (this.settings.apiKey) return true;
		new Notice(t('error.missing-key'));
		if (this.needsWelcome()) void this.openLibrary();
		else this.openSettings();
		return false;
	}

	// Their titles are not offered again. The import window still has them.
	async answerPlugins(names: string[]): Promise<void> {
		this.settings.answeredPlugins = Array.from(new Set([...this.settings.answeredPlugins, ...names]));
		await this.saveSettings();
	}

	needsWelcome(): boolean {
		return !this.settings.hidesWelcome && (!this.canSearch() || this.library.all().length === 0);
	}

	// Just turned on by the user, not at each start
	onUserEnable(): void {
		if (this.needsWelcome()) void this.openLibrary();
	}

	openAdd(query = '', isShared = false): void {
		if (this.hasCatalog()) new AddModal(this, query, null, isShared).open();
	}

	openAddMany(text = ''): void {
		if (this.hasCatalog()) new PasteListModal(this, path => void this.openList(path), 'add', text).open();
	}

	openRecap(year: number | null = null, month: number | null = null): void {
		new RecapModal(this, year, month).open();
	}

	openRating(media: Media | null = null): void {
		new RateModal(this, media).open();
	}

	// A command for each saved view, for a shortcut or the command palette
	private viewCommands = new Set<string>();
	private updateViewCommands(): void {
		const names = this.shows('savedViews') ? this.settings.views.map(({ name }) => name) : [];
		for (const name of this.viewCommands) if (!names.includes(name)) this.removeCommand(`view-${name}`);
		for (const name of names) if (!this.viewCommands.has(name)) this.addCommand({ id: `view-${name}`, name: t('openView', { name }), callback: () => void this.openView(name) });
		this.viewCommands = new Set(names);
	}

	private async openView(name: string): Promise<void> {
		await this.openLibrary();
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openSaved(name);
	}

	async openTab(name: typeof TABS[number]): Promise<void> {
		await this.openLibrary();
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openTab(name);
	}

	async openTonight(source: Source | null = null): Promise<void> {
		await this.openLibrary();
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openTonight(source);
	}

	openHealth(): void {
		new HealthModal(this).open();
	}

	// Not in the public API, but every plugin with a "settings" button relies on it
	openSettings(): void {
		const { setting } = this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } };
		setting?.open();
		setting?.openTabById(this.manifest.id);
	}

	async openNote(media: Media, inNewTab: boolean): Promise<void> {
		const file = this.library.file(media);
		if (file) await this.app.workspace.getLeaf(inNewTab ? 'tab' : false).openFile(file);
	}

	// A note of the user about a book. The film often has the same name: its note does not count.
	bookNote(title: string, authors: string[]): TFile | null {
		const { metadataCache, vault } = this.app;
		const films = new Set(this.library.all().map(({ path }) => path));
		const notes = vault.getMarkdownFiles().filter(({ path }) => !films.has(path)).map(file => {
			const frontmatter = metadataCache.getFileCache(file)?.frontmatter;
			return { path: file.path, name: file.basename, aliases: frontmatter ? parseFrontMatterAliases(frontmatter) ?? [] : [] };
		});
		const path = findBookNote(title, authors, notes);
		return path === null ? null : vault.getFileByPath(path);
	}

	// It costs a request: not when nobody reads it. A template or a file name can use it without the property.
	private wantsSagaNumbers(): boolean {
		const { hiddenProperties, fileName } = this.settings;
		return !hiddenProperties.includes('saga_number') || templateFor(this.settings, 'Movie') !== '' || /saga/i.test(fileName);
	}

	describeError(error: unknown): string {
		if (error instanceof TmdbError) return t(`error.${error.code}`);
		if (error instanceof DogDieError) return t(`dogDie.${error.code}`);
		if (error instanceof TvdbError) return t(`tvdb.${error.code}`);
		if (error instanceof OmdbError) return t(`omdb.${error.code}`);
		if (error instanceof SensCritiqueError) return t(`senscritique.${error.code}`);
		if (error instanceof PlayerError) return t(`player.${error.code}`, { name: error.player });
		if (error instanceof JellyfinError) return t(`jellyfin.${error.code}`);
		if (error instanceof WikiquoteError) return t(`wikiquote.${error.code}`);
		if (error instanceof UserError) return error.message;
		return t('error.unknown', { message: error instanceof Error ? error.message : String(error) });
	}

	// Shows the errors of a user action. Returns whether it worked.
	async run(action: () => Promise<unknown>): Promise<boolean> {
		try {
			await action();
			return true;
		} catch (error) {
			new Notice(this.describeError(error));
			return false;
		}
	}

	async addTitle(type: MediaType, id: number, choices: UserChoices): Promise<string> {
		if (this.library.find(type, id)) throw new UserError(t('error.exists'));
		const details = await this.tmdb.noteDetails(type, id);
		const properties = newNoteProperties(type, details, choices, this.language(), this.settings.country);
		const title = await this.saveNew(type, id, properties, choices);
		const added = this.library.find(type, id);
		if (added) void this.gatherDetails(added, details);
		if (this.settings.refused.length > 0) await this.takeBack(type, id);
		return title;
	}

	// A title that TMDB does not know
	async addByHand(values: ByHand, choices: UserChoices, image: File | null): Promise<string> {
		const { type, title, year } = values;
		if (this.library.all().some(media => media.type === type && normalize(media.title) === normalize(title) && (media.year === null || !year || media.year === Number(year)))) throw new UserError(t('error.exists'));
		const properties = handProperties(values, choices);
		if (image) properties['Poster'] = `[[${await this.posters.saveOwn({ type, tmdbId: null }, await image.arrayBuffer())}]]`;
		return this.saveNew(type, null, properties, choices);
	}

	// A title that TMDB does not have, with what another site says of it
	async addElsewhere({ type, title, year, page, imdbId, poster, overview }: Found, choices: UserChoices): Promise<string> {
		if (this.unlinkedNote({ type, title, year, page, imdbId })) throw new UserError(t('error.exists'));
		// The site no longer answers: what the search said is enough for a note
		const known = await this.elsewhere.details(type, page).catch(() => null);
		const details = known ? { ...known, imdb_id: imdbIdOf(known) || imdbId } : bareDetails({ type, title, year, imdbId, poster, overview });
		const result = await this.saveNew(type, null, elsewhereProperties(type, details, page, choices, this.language(), this.settings.country), choices);
		const added = this.library.all().find(({ foundOn }) => foundOn === page);
		if (added) void this.quickDetails(type, details).then(async found => {
			this.keepDetails(added, found);
			if (type === 'Series') await this.keepEpisodes(added, details);
		}).catch(error => console.warn('Seen & Noted: details not kept', error));
		return result;
	}

	// The note that is already about it
	unlinkedNote({ type, title, year, page, imdbId }: Pick<Found, 'type' | 'title' | 'year' | 'page' | 'imdbId'>): Media | undefined {
		return this.library.all().find(media => media.type === type && (media.foundOn === page || (imdbId !== '' && media.imdbId === imdbId)
			|| (media.tmdbId === null && normalize(media.title) === normalize(title) && (media.year === null || !year || media.year === Number(year)))));
	}

	private async saveNew(type: MediaType, id: number | null, properties: Frontmatter, choices: UserChoices): Promise<string> {
		if (choices.planned) properties['planned'] = choices.planned;
		if (type === 'Movie') Object.assign(properties, startOnStatus(properties, choices.status, choices.started ?? toLocalDate(new Date()), this.shows('viewingStart')));
		const [date] = choices.watched;
		const comment = choices.comment?.trim() ?? '';
		if (date && (choices.started || choices.people?.length || choices.place || comment)) Object.assign(properties, viewingProperties([{ date, started: choices.started, rating: null, comment, people: choices.people, place: choices.place }], properties));
		const { file, problem } = await this.library.create(type, id, properties, comment && !date ? quoteBlock(comment) : '');
		if (problem) new Notice(problem, 10000);
		if (id === null) {
			// Chosen by the user: not a title to check
			this.settings.verified = [...this.settings.verified, `title|${file.path}|${type}|null`];
			await this.keepSettings();
		} else if (this.settings.offlinePosters && properties['Poster']) {
			// The title is saved: a missing poster must not look like a failure
			await this.posters.download({ path: file.path, type, tmdbId: id, poster: toText(properties['Poster']) } as Media)
				.catch(error => console.warn('Seen & Noted: poster not saved', error));
		}
		await this.keepBanner({ path: file.path, type, tmdbId: id, banner: '' } as Media);
		const title = toText(properties['Title']);
		const daily: UndoEntry[] = [];
		for (const date of choices.watched) daily.push(...await this.writeDaily({ path: file.path, type, tmdbId: id, title, properties }, date));
		const { vault } = this.app;
		const content = await vault.read(file);
		const step = { kind: 'added' as const, path: file.path, mark: markOf(content), daily: daily.map(packEntry) };
		this.addedNotes.set(file.path, step);
		this.changes.record(t('added', { title }), async () => {
			// Written in since then: it is no longer only a mistake to take back
			if (!this.library.file(file) || markOf(await vault.read(file)) !== step.mark) return false;
			await this.library.trash(file);
			for (const entry of daily) await this.library.restore(entry);
			return true;
		}, { always: true, name: title, path: file.path, steps: [step], undone: t('addUndone', { title }) });
		return title;
	}

	// The note goes where Obsidian puts what is deleted. Undoing writes it again as it was.
	async deleteTitle(media: Media): Promise<void> {
		const file = this.library.file(media);
		if (!file) return;
		const content = await this.app.vault.read(file);
		const { path, stat: { ctime, mtime } } = file;
		await this.library.trash(file);
		this.changes.record(t('deleted', { title: media.title }), () => this.library.bringBack(path, content, { ctime, mtime }), { always: true, name: media.title, path, steps: [{ kind: 'deleted', path, content, ctime, mtime }], undone: t('deleteUndone', { title: media.title }) });
	}

	// The show starts again at its first episode, and what was seen is kept
	async restartShow(media: Media): Promise<void> {
		const details = await this.showDetails(media);
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
		await this.edit(media, t('change.restarted'), current => restartProperties(current, seasons));
	}

	async removeRun(media: Media, index: number): Promise<void> {
		await this.edit(media, t('change.runRemoved'), current => {
			// A line typed by hand that cannot be read stays
			let place = -1;
			const lines = linesOf(current['earlier_runs']).filter(line => parseRun(line) === null || ++place !== index);
			return { earlier_runs: lines.length > 0 ? lines : undefined };
		});
	}

	// The titles to start from, in “What to watch”
	async openAlike(seed: AlikeSeed): Promise<void> {
		this.settings.alike = withSeed(NO_ALIKE, seed);
		await this.keepSettings();
		await this.openTonight('alike');
	}

	// The viewing is saved: a problem with the daily note must not look like a failure
	private async writeDaily(seen: SeenTitle, date: string): Promise<UndoEntry[]> {
		if (!this.settings.dailyNote) return [];
		try {
			const entry = await writeInDailyNote(this.app, this.library, this.settings, seen, date);
			return entry ? [entry] : [];
		} catch (error) {
			new Notice(t('dailyFailed', { message: this.describeError(error) }));
			return [];
		}
	}

	// One change by the user, with a way back. "seenOn": also goes in the daily note of that day.
	async edit(media: Media, what: string, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), { isQuiet = false, seenOn = () => null as string | null, onUndo = (_before: Frontmatter) => {} } = {}): Promise<UndoEntry | null> {
		const entry = await this.library.update(media, changes);
		if (!entry) return null;
		const file = this.library.file(media);
		const day = seenOn();
		const daily = day ? await this.writeDaily({ ...media, properties: this.library.frontmatter(media) }, day) : [];
		this.changes.record(`${media.title} · ${what}`, async () => {
			// The note may have been renamed since
			const isDone = await this.library.restore({ ...entry, path: file?.path ?? entry.path });
			if (isDone) for (const line of daily) await this.library.restore(line);
			if (isDone) onUndo(this.library.properties().read(entry.before));
			return isDone === true;
		}, { isQuiet, path: media.path, steps: [{ kind: 'note', entry: packEntry(entry), daily: daily.map(packEntry) }], toRate: this.toRate(media, this.library.properties().read(entry.after)) });
		return entry;
	}

	// Seen just now and not rated yet. Its sheet has the stars already.
	// written: the properties that changed, the cache of Obsidian being late
	private toRate(before: Media, written: Frontmatter): Media | null {
		if (!this.shows('rateAfter') || this.app.workspace.containerEl.doc.querySelector('.seen-and-noted-sheet')) return null;
		const isOver = (status: string) => ['Watched', 'Complete'].includes(meaningOf(status, before.type));
		return isOver(toText(written['Status'])) && !isOver(before.status) && before.rating === null && ratingOf(written) === null ? before : null;
	}

	async setRating(media: Media, rating: number | null, isQuiet = false): Promise<void> {
		await this.edit(media, rating === null ? t('ratingRemoved') : formatRating(rating), { Rating: rating ?? 0 }, { isQuiet });
	}

	async setRewatch(media: Media, isRewatch: boolean): Promise<void> {
		await this.edit(media, t(isRewatch ? 'change.rewatch' : 'change.notRewatch'), { rewatch: isRewatch || undefined });
	}

	async setWarnings(media: Media, warnings: string[]): Promise<void> {
		await this.edit(media, t('change.warnings'), { content_warnings: warnings.length > 0 ? warnings : undefined });
	}

	// Null takes the rating of this criterion away
	async setCriterion(media: Media, name: string, rating: number | null): Promise<void> {
		const { criteria, criteriaAverage } = this.settings;
		await this.edit(media, rating === null ? t('change.criterion', { name }) : `${name} · ${formatRating(rating)}`, current => {
			const lines = criteriaProperty(current['rating_details'], name, rating, criteria);
			const average = criteriaAverage === 'auto' ? averageOfCriteria(parseCriteria(lines)) : null;
			return { rating_details: lines, ...(average === null ? {} : { Rating: givable(average) }) };
		});
	}

	// A property of the user, under its own name
	async setField(media: Media, field: OwnField, value: unknown): Promise<void> {
		await this.edit(media, field.label || field.name, { [field.name]: value });
	}

	// Its property has another name now, or one of its choices: the notes follow
	async changeField(before: OwnField, next: OwnField, renames: [string, string][] = []): Promise<void> {
		const { name: from } = before;
		const { name: to } = next;
		const moved = (value: unknown) => withRenamedOptions(value, renames);
		const titles = this.library.all().filter(({ own }) => !isEmptyValue(own?.[from]) && (from !== to || JSON.stringify(moved(own?.[from])) !== JSON.stringify(own?.[from])));
		const what = [...(from === to ? [] : [[from, to]]), ...renames].map(([old, now]) => `${old} → ${now}`).join(' · ');
		await this.changeWithSetting(titles, what, () => current => from === to ? { [from]: moved(current[from]) } : isEmptyValue(current[to]) ? { [to]: moved(current[from]), [from]: undefined } : {},
			{ kind: 'setting', what: 'field', from, to, options: before.options, renames }, () => {
				this.settings.ownFields = this.settings.ownFields.map(field => field.name !== from ? field : from === to ? next : fieldRenamed(before, next));
				this.moveField(next, from, to, renames);
			});
	}

	// The sort, the groups and the saved views that used it
	private moveField(field: OwnField, from: string, to: string, renames: [string, string][]): void {
		const { settings } = this;
		const names = [field.name, field.label, from, to, ...field.was ?? []].filter(Boolean);
		const key = <T extends string>(value: T) => value === fieldKey(from) ? fieldKey(to) : value;
		const queried = (query: string) => {
			for (const name of names) for (const [old, now] of renames) if (normalize(wordIn(query, name)) === normalize(old)) return withWord(query, name, now);
			return query;
		};
		settings.sort = key(settings.sort);
		settings.libraryGroup = key(settings.libraryGroup);
		settings.views = settings.views.map(view => ({ ...view, sort: key(view.sort), group: key(view.group), query: queried(view.query) }));
	}

	async renameCriterion(from: string, to: string): Promise<void> {
		const titles = this.library.all().filter(media => parseCriteria(this.library.frontmatter(media)['rating_details']).some(({ name }) => isSameCriterion(name, from)));
		await this.changeWithSetting(titles, `${from} → ${to}`, () => current => ({ rating_details: withCriterionRenamed(current['rating_details'], from, to) }),
			{ kind: 'setting', what: 'criterion', from, to }, () => { this.settings.criteria = this.settings.criteria.map(name => name === from ? to : name); });
	}

	// The notes and the setting that goes with them, undone together
	private async changeWithSetting(titles: Media[], what: string, change: (media: Media) => (current: Frontmatter) => Frontmatter, step: SettingStep | null, apply: () => void): Promise<void> {
		const label = titles.length > 0 ? `${t('count', { count: titles.length })} · ${what}` : what;
		await this.changeMany(titles, () => label, media => this.edit(media, what, change(media)), async () => {
			if (!step) return;
			apply();
			await this.saveSettings();
			this.changes.record(what, () => this.settingBack(step), { steps: [step] });
		});
	}

	// False: it was changed again since
	async settingBack({ what, from, to, options, renames = [] }: SettingStep): Promise<boolean> {
		const { settings } = this;
		if (what === 'field') {
			const field = settings.ownFields.find(({ name }) => name === to);
			if (!field) return false;
			const back = { ...(from === to ? field : fieldRenamedBack(field, from)), ...(options && { options }) };
			settings.ownFields = settings.ownFields.flatMap(other => other !== field ? [other] : from ? [back] : []);
			if (from) this.moveField(back, to, from, renames.map(([old, now]): [string, string] => [now, old]));
		} else {
			if (!settings.criteria.includes(to)) return false;
			settings.criteria = settings.criteria.map(name => name === to ? from : name);
		}
		await this.saveSettings();
		return true;
	}

	// The folded blocks of the imports, field by field. Only the notes that have a callout are read.
	async importedFields(): Promise<ImportedField[]> {
		const { vault, metadataCache } = this.app;
		const files = this.library.all().flatMap(media => {
			const file = this.library.file(media);
			return file && metadataCache.getFileCache(file)?.sections?.some(({ type }) => type === 'callout') ? [file] : [];
		});
		const notes: { path: string; blocks: ReturnType<typeof readBlocks> }[] = [];
		await runPool(files, 16, async file => { notes.push({ path: file.path, blocks: readBlocks(await vault.cachedRead(file)) }); });
		const tags = inEveryLanguage('extra.tags').map(name => name.toLowerCase());
		return importedFields(notes, name => tags.includes(name.toLowerCase()));
	}

	// The notes where this field has nothing yet
	fillable(field: OwnField, { values }: ImportedField): Media[] {
		const { name } = field;
		return this.library.all().filter(({ path, own }) => { const text = values.get(path); return text !== undefined && isEmptyValue(own?.[name]) && !isEmptyValue(this.valueFor(field, text)); });
	}

	// What the user already wrote is never replaced. isNew: the sheet gets the field too
	async fillField(field: OwnField, found: ImportedField, isNew: boolean): Promise<void> {
		const { name, label } = field;
		await this.library.asPartOfImport(() => this.changeWithSetting(this.fillable(field, found), label || name, ({ path }) => current => isEmptyValue(current[name]) ? { [name]: this.valueFor(field, found.values.get(path) ?? '') } : {},
			isNew ? { kind: 'setting', what: 'field', from: '', to: name } : null, () => { this.settings.ownFields = [...this.settings.ownFields, field]; }));
	}

	hasExtra(name: SheetExtra): boolean {
		return this.settings.sheetExtras.includes(name);
	}

	// The word of another plugin can be in another language
	private valueFor(field: OwnField, text: string): ReturnType<typeof importedValue> {
		return importedValue(field.kind, field.kind === 'choice' && isPriority(field) ? priorityWord(field.options, text) : text);
	}

	// Ready in one click. The notes that already have one keep it, with their words.
	async addPriority(): Promise<void> {
		const { ownFields, propertyNames, formerNames } = this.settings;
		const levels = (['high', 'medium', 'low'] as const).map(level => t(`priority.${level}`));
		const known = foundFields(this.library.all().map(media => this.library.frontmatter(media)), propertyNames, formerNames).find(isPriority);
		const words = known ? known.options.filter(word => !levels.some(level => priorityWord(levels, word) === level)) : [];
		const field = priorityField(t('extra.priority'), known && words.length > 0 ? known.options : levels, known?.name);
		if (!ownFields.some(isPriority)) this.settings.ownFields = [field, ...ownFields];
		await this.saveSettings();
		const own = this.settings.ownFields.find(isPriority) ?? field;
		const imported = (await this.importedFields()).find(isPriority);
		if (imported && this.fillable(own, imported).length > 0) await this.fillField(own, imported, false);
	}

	// Off the sheet. The notes keep it.
	async removePriority(): Promise<void> {
		this.settings.ownFields = this.settings.ownFields.filter(field => !isPriority(field));
		await this.saveSettings();
	}

	// Seen one more time, nobody knows when
	async addUndated(media: Media): Promise<void> {
		await this.edit(media, t('change.undatedAdded'), current => ({
			...undatedProperty(undatedOf(current, media.type, timesSeen(current, media.type) + 1)),
			...(media.type === 'Movie' && media.status === 'Watchlist' ? { Status: keepOwn(toText(current['Status']), 'Watched') } : {}),
		}));
	}

	async removeUndated(media: Media): Promise<void> {
		await this.edit(media, t('change.undatedRemoved'), current => undatedProperty(undatedTimes(current) - 1));
	}

	// null: what its genres say is right
	async setMoods(media: Media, moods: string[] | null): Promise<void> {
		await this.edit(media, t('change.moods'), { moods: moods ?? undefined });
	}

	async setFavorite(media: Media, isFavorite: boolean): Promise<void> {
		await this.edit(media, t(isFavorite ? 'change.favorite' : 'change.notFavorite'), { favorite: isFavorite || undefined });
	}

	// Never proposed again, until it is taken back
	async refuse(title: Refused): Promise<void> {
		this.settings.refused = withRefused(this.settings.refused, title);
		await this.saveSettings();
		this.changes.record(t('refused', { title: title.title }), async () => {
			await this.takeBack(title.type, title.id);
			return true;
		}, { always: true, name: title.title, steps: [{ kind: 'refused', type: title.type, id: title.id }], undone: t('refuseUndone', { title: title.title }) });
	}

	async takeBack(type: MediaType, id: number): Promise<void> {
		this.settings.refused = withoutRefused(this.settings.refused, type, id);
		await this.saveSettings();
	}

	async setStatus(media: Media, status: string, watchedOn: string | null): Promise<void> {
		const today = toLocalDate(new Date());
		const isMovie = media.type === 'Movie';
		let isFirst = false;
		let seenOn = watchedOn;
		const isStartShown = this.shows('viewingStart');
		await this.edit(media, statusLabel(status) || '—', current => {
			if (isMovie && (isStartShown || watchedOn) && isFinished(current, media.status, status, today)) {
				isFirst = !toDates(current['watched']).includes(today);
				seenOn = today;
				return { ...(isFirst ? this.viewingAdded(media, current, today) : NO_START), Status: status };
			}
			// Marking a title of the watchlist as watched is a first viewing. Without a date, the empty
			// list tells that the creation of the note is not the day it was seen.
			isFirst = WATCHED_STATUSES.includes(meaningOf(status)) && !WATCHED_STATUSES.includes(media.status) && toDates(current['watched']).length === 0;
			const start = isMovie ? startOnStatus(current, status, today, isStartShown) : {};
			if (!isFirst) return { Status: status, ...start };
			return { Status: status, ...start, ...NO_PLAN, ...(watchedOn ? viewingProperties([{ date: watchedOn, rating: null, comment: '', place: this.plannedPlace(current), people: this.companyOn(watchedOn) }], current) : { watched: [] }) };
		}, { seenOn: () => isFirst ? seenOn : null });
	}

	// What was typed in the daily notes. All of it is undone at once. Returns what could not be found on TMDB.
	async addFromDaily(items: DailyFound[]): Promise<void> {
		const failed: { item: Media; error: unknown }[] = [];
		await this.exclusive(({ update, isCancelled }) => this.changes.together(count => t('dailyReadAdded', { count }), async () => {
			let done = 0;
			// Oldest first: the rating of a title is the one of its last viewing
			for (const item of [...items].sort((a, b) => a.date.localeCompare(b.date))) {
				if (isCancelled()) break;
				await this.addOneFromDaily(item).catch((error: unknown) => { failed.push({ item: item.media, error }); });
				update(++done, items.length);
			}
			this.reportFailures(failed);
		}));
	}

	private async addOneFromDaily({ media, date, episodes, rating: given, comment, isRest }: DailyFound): Promise<void> {
		const rating = this.shows('ratings') ? given : null;
		if (media.type === 'Movie') {
			// The note may have changed while the window was open: what it says wins
			if (isRest) return void await this.edit(media, t('change.viewing', { date: formatDate(date) }), current => {
				const rest = missingFrom(current, date, { rating, comment });
				if (!rest) return {};
				return {
					...(rest.comment ? viewingProperties(parseViewings(current).map(viewing => viewing.date === date ? { ...viewing, comment: rest.comment } : viewing), current) : {}),
					...(rest.rating === null ? {} : { Rating: rest.rating }),
				};
			});
			await this.edit(media, t('change.viewingAdded', { date: formatDate(date) }), current => isViewingKnown(current, date) ? {} : this.viewingAdded(media, current, date, { rating, comment: this.shows('viewingNotes') ? comment : '' }));
			return;
		}
		const details = await this.tmdb.details('Series', media.tmdbId ?? 0);
		// An episode that was not out yet is a typing mistake. One day more, for the other side of the world.
		const aired = new Map<number, Set<number>>();
		for (const season of new Set(episodes.map(({ season }) => season))) {
			if (!details.seasons?.some(({ season_number }) => season_number === season)) continue;
			const all = await this.tmdb.season(details.id, season);
			aired.set(season, new Set(all.filter(({ airDate }) => !airDate || dayBefore(airDate) <= date).map(({ number }) => number)));
		}
		const known = episodes.filter(({ season, number }) => aired.get(season)?.has(number));
		if (known.length === 0) throw new UserError(t('dailyReadNoEpisode', { code: formatEpisodes(episodes) }));
		const changes = await this.episodeChanges(details, known.map(episode => ({ ...episode, dates: [date] })), true);
		const [only] = known;
		await this.edit(media, t('change.seen', { episodes: this.nameEpisodes(known) }), current => {
			const note = only && known.length === 1 ? parseEpisodeNotes(current['episode_notes']).get(episodeKey(only)) : undefined;
			// What is in the note already wins
			const own = { rating: note?.rating ?? rating, comment: note?.comment || comment };
			const isNoted = only && known.length === 1 && this.shows('episodeNotes') && (own.rating !== null || own.comment);
			return { ...changes(current), ...(isNoted ? episodeNoteProperties(current, [{ ...only, ...own }]) : {}) };
		});
		if (known.length < episodes.length) throw new UserError(t('dailyReadNoEpisode', { code: formatEpisodes(episodes.filter(episode => !known.includes(episode))) }));
	}

	openDailyRead(): void {
		new DailyReadModal(this).open();
	}

	async addViewing(media: Media, date: string, started = ''): Promise<void> {
		if (!isValidDate(date)) return;
		if (started > date) throw new UserError(t('startTooLate', { date: formatDate(date) }));
		const today = toLocalDate(new Date());
		if (date > today) throw new UserError(t('futureDate'));
		let isNew = true;
		await this.edit(media, t('change.viewingAdded', { date: formatDate(date) }), current => {
			isNew = !toDates(current['watched']).includes(date);
			if (isNew) return this.viewingAdded(media, current, date, { started });
			return isPlanDone(parseDate(current['planned']), date, today) ? NO_PLAN : {};
		}, { seenOn: () => isNew ? date : null });
	}

	// The movie in progress is finished with this viewing, unless it is an older one
	private viewingAdded(media: Media, current: Frontmatter, date: string, { started = '', rating = null as number | null, comment = '' } = {}): Frontmatter {
		const today = toLocalDate(new Date());
		const viewings = parseViewings(current);
		const plan = isPlanDone(parseDate(current['planned']), date, today) ? NO_PLAN : null;
		const isMovie = media.type === 'Movie';
		const known = isMovie ? endStart(current, date) : null;
		const start = isStartOf(started, date) ? { started } : known;
		const isLast = viewings.every(viewing => viewing.date < date);
		return {
			...plan,
			...(known ? NO_START : {}),
			...viewingProperties([...(this.shows('viewingNotes') ? keepRating(viewings, date, ratingOf(current)) : viewings), { date, ...start, rating: isLast ? null : rating, comment, place: plan ? this.plannedPlace(current) : '', people: this.companyOn(date) }], current),
			...(isMovie && (media.status === 'Watchlist' || start) ? { Status: keepOwn(toText(current['Status']), 'Watched') } : {}),
			...(isLast && rating !== null ? { Rating: rating } : {}),
			...rewatched(current, date, today),
		};
	}

	// A movie not finished yet. Null: the day is not kept
	async setMovieStart(media: Media, date: string | null): Promise<void> {
		if (date !== null && !isValidDate(date)) return;
		if (date !== null && date > toLocalDate(new Date())) throw new UserError(t('futureDate'));
		await this.edit(media, date === null ? t('change.notStarted') : t('change.started', { date: formatDate(date) }), date === null ? NO_START : { started: date });
	}

	// Null: not known any more
	async setStop(media: Media, minutes: number | null): Promise<void> {
		if (minutes !== null && media.runtime && minutes >= media.runtime) throw new UserError(t('stopTooLate', { time: formatDuration(media.runtime) }));
		await this.edit(media, minutes === null ? t('change.notStopped') : t('change.stopped', { time: formatDuration(minutes) }), { stopped_at: minutes ?? undefined });
	}

	// Null: no longer planned
	// place: null leaves it as it is
	async plan(media: Media, date: string | null, place: string | null = null): Promise<void> {
		if (date !== null && !isValidDate(date)) return;
		if (date !== null && date < toLocalDate(new Date())) throw new UserError(t('pastDate'));
		await this.edit(media, date === null ? t('change.unplanned') : t('change.planned', { date: formatDate(date) }), date === null ? NO_PLAN : { planned: date, ...(place === null ? {} : { planned_at: place || undefined }) });
	}

	async planPlace(media: Media, place: string): Promise<void> {
		await this.edit(media, t('change.planPlace'), { planned_at: place || undefined });
	}

	// The place chosen in advance becomes the one of the viewing
	private plannedPlace(current: Frontmatter): string {
		return this.shows('planPlace') && this.shows('company') ? toText(current['planned_at']) : '';
	}

	async moveViewing(media: Media, from: string, to: string): Promise<void> {
		if (!isValidDate(to) || from === to) return;
		if (to > toLocalDate(new Date())) throw new UserError(t('futureDate'));
		const known = parseViewings(this.library.frontmatter(media));
		// Only the day of the note was known: this is the first real date
		if (!known.some(({ date }) => date === from)) return this.addViewing(media, to);
		if (known.some(({ date }) => date === to)) throw new UserError(t('dateTaken', { title: media.title, date: formatDate(to) }));
		await this.edit(media, t('change.viewingMoved', { date: formatDate(to) }), current =>
			viewingProperties(parseViewings(current).map(viewing => viewing.date === from ? { ...viewing, date: to } : viewing), current));
	}

	pickTitle(onPick: (id: number, title: SearchResult) => void): void {
		if (this.hasCatalog()) new AddModal(this, '', { type: null, acceptsKnown: true, onPick }).open();
	}

	async editViewing(media: Media, date: string, changes: Partial<Omit<Viewing, 'date'>>): Promise<void> {
		await this.edit(media, t('change.viewing', { date: formatDate(date) }), current => {
			const viewings = parseViewings(current).map(viewing => viewing.date === date ? { ...viewing, ...changes } : viewing);
			// The rating of the title is the one of the last viewing
			const isLast = viewings[viewings.length - 1]?.date === date;
			return { ...viewingProperties(viewings, current), ...(isLast && changes.rating ? { Rating: changes.rating } : {}) };
		});
	}

	// Null: started and finished the same day
	async setStart(media: Media, date: string, started: string | null): Promise<void> {
		if (started !== null && !isStartOf(started, date)) throw new UserError(t('startTooLate', { date: formatDate(date) }));
		await this.editViewing(media, date, { started: started ?? undefined });
	}

	async removeViewing(media: Media, date: string): Promise<void> {
		await this.edit(media, t('change.viewingRemoved', { date: formatDate(date) }), current => viewingProperties(parseViewings(current).filter(viewing => viewing.date !== date), current));
	}

	async setEpisodes(media: Media, details: TmdbDetails, episodes: Pick<Episode, 'season' | 'number'>[], isSeen: boolean): Promise<void> {
		const today = toLocalDate(new Date());
		const changes = await this.episodeChanges(details, episodes, isSeen, today);
		await this.edit(media, t(isSeen ? 'change.seen' : 'change.unseen', { episodes: this.nameEpisodes(episodes) }), current => ({
			...changes(current), ...(isSeen && isPlanDone(parseDate(current['planned']), today, today) ? NO_PLAN : {}),
		}));
	}

	private nameEpisodes(episodes: Pick<Episode, 'season' | 'number'>[]): string {
		return episodes.length === 1 ? episodeCode(episodes) : t('episodeTotal', { count: episodes.length });
	}

	// Null: seen, but nobody knows when
	async setEpisodeDate(media: Media, episode: Pick<Episode, 'season' | 'number'>, date: string | null): Promise<void> {
		if (date !== null && !isValidDate(date)) return;
		if (date !== null && date > toLocalDate(new Date())) throw new UserError(t('futureDate'));
		await this.edit(media, t('change.episodeDate', { code: episodeCode([episode]) }), current => changeEpisodeDate(current, episode, date));
	}

	// Someone who rates an episode has seen it
	async noteEpisode(media: Media, details: TmdbDetails, note: EpisodeNote, isSeen: boolean): Promise<void> {
		const { season, number } = note;
		const seen = isSeen || number === null || note.rating === null ? () => ({}) : await this.episodeChanges(details, [{ season, number }], true, toLocalDate(new Date()));
		const name = number === null ? t('season', { number: season }) : episodeCode([{ season, number }]);
		await this.edit(media, note.rating === null ? t('change.note', { name }) : `${name} · ${formatRating(note.rating)}`, current => {
			// Hidden ratings stay in the note
			const rating = this.shows('ratings') ? note.rating : parseEpisodeNotes(current['episode_notes']).get(episodeKey(note))?.rating ?? null;
			return { ...seen(current), ...episodeNoteProperties(current, [{ ...note, rating }]) };
		});
	}

	// day: when the user ticked them. Only a single episode was surely watched that day: several at once are a catch-up.
	async episodeChanges(details: TmdbDetails, all: WatchedEpisode[], isSeen: boolean, day: string | null = null): Promise<(current: Frontmatter) => Frontmatter> {
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
		const aired = await this.countAired(details);
		return current => {
			const old = readSeen(current, seasons);
			const episodes = day === null && isSeen ? onlyNew(current, all) : all;
			const seen = withEpisodes(old, episodes, isSeen);
			const fresh = episodes.filter(({ season, number }) => !old.get(season)?.has(number));
			const added = !isSeen || !this.shows('episodeDates') ? [] : day === null ? newEpisodeDates(current, episodes) : fresh.length === 1 ? fresh.map(episode => ({ ...episode, dates: [day] })) : [];
			const before = this.skipped(current);
			const skipped = isSeen ? withEpisodes(before, episodes, false) : before;
			return this.progressChanges(current, details, seen, skipped, aired, isSeen, added);
		};
	}

	// Skipped is not seen: neither counted nor waited for
	async setSkipped(media: Media, details: TmdbDetails, episodes: Pick<Episode, 'season' | 'number'>[], isSkipped: boolean): Promise<void> {
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
		const aired = await this.countAired(details);
		await this.edit(media, t(isSkipped ? 'change.skipped' : 'change.unskipped', { episodes: this.nameEpisodes(episodes) }), current => {
			const seen = readSeen(current, seasons);
			return this.progressChanges(current, details, isSkipped ? withEpisodes(seen, episodes, false) : seen, withEpisodes(this.skipped(current), episodes, isSkipped), aired, false);
		});
	}

	// None when the feature is off, since there would be no way to change them
	skipped(current: Frontmatter): SeenEpisodes {
		return this.shows('skipEpisodes') ? parseSeen(current['skipped_episodes']) : new Map<number, Set<number>>();
	}

	private progressChanges(current: Frontmatter, details: TmdbDetails, seen: SeenEpisodes, skipped: SeenEpisodes, aired: number, isSeen: boolean, added: WatchedEpisode[] = []): Frontmatter {
		const count = countSeen(seen);
		// Started again: without any episode yet, it is still not a title to discover
		const isAgain = count === 0 && readRuns(current).length > 0;
		const left = Math.max(aired - countSeen(joinEpisodes(seen, skipped)), 0);
		return {
			...(this.shows('skipEpisodes') ? skippedProperty(this.skipped(current), skipped) : {}),
			...episodeDateProperties(current, seen, added),
			seen_episodes: formatSeen(seen),
			episodes_seen: count,
			total_episodes: details.number_of_episodes ?? current['total_episodes'] ?? 0,
			// Unticking an episode is not starting again
			Status: isAgain || (!isSeen && count > 0 && STOPPED_STATUSES.includes(meaningOf(toText(current['Status'])))) ? current['Status'] : showStatus(toText(current['Status']), count, left, aired, details.in_production === false),
		};
	}

	// Episodes are numbered from 1 in every season
	async airedEpisodes(details: TmdbDetails): Promise<Pick<Episode, 'season' | 'number'>[]> {
		let left = await this.countAired(details);
		return (details.seasons ?? []).filter(({ season_number }) => season_number > 0).sort((a, b) => a.season_number - b.season_number).flatMap(season => {
			const count = Math.min(left, season.episode_count ?? 0);
			left -= count;
			return Array.from({ length: count }, (_, i) => ({ season: season.season_number, number: i + 1 }));
		});
	}

	async countAired(details: TmdbDetails): Promise<number> {
		const today = toLocalDate(new Date());
		const seasons = (details.seasons ?? []).filter(season => season.season_number > 0 && season.air_date && season.air_date <= today)
			.sort((a, b) => a.season_number - b.season_number);
		const last = seasons.pop();
		if (!last) return 0;
		// Only the last season can be partly aired
		const episodes = await this.season(details, last.season_number);
		return seasons.reduce((total, season) => total + (season.episode_count ?? 0), 0) + episodes.filter(episode => hasAired(episode, today)).length;
	}

	setPoster(media: Media, path: string): Promise<void> {
		return this.setPicture(media, 'poster', pictureUrl(path, 'original'));
	}

	async setOwnPoster(media: Media, data: ArrayBuffer): Promise<void> {
		await this.setPicture(media, 'poster', `[[${await this.posters.saveOwn(media, data)}]]`);
	}

	// Without a path, the picture of TMDB comes back
	setBanner(media: Media, path: string | null): Promise<void> {
		return this.setPicture(media, 'banner', path ? pictureUrl(path, 'original') : '');
	}

	async setOwnBanner(media: Media, data: ArrayBuffer): Promise<void> {
		await this.setPicture(media, 'banner', `[[${await this.posters.saveOwn(media, data, 'banner')}]]`);
	}

	async setBannerPosition(media: Media, position: number): Promise<void> {
		await this.edit(media, t('change.bannerPosition'), { banner_position: position }, { isQuiet: true });
	}

	private async setPicture(media: Media, kind: 'poster' | 'banner', picture: string): Promise<void> {
		const name = kind === 'poster' ? 'Poster' : 'banner';
		// The position was chosen for the picture before
		const changes = kind === 'poster' ? { Poster: picture } : { banner: picture || undefined, banner_position: undefined };
		await this.edit(media, t(`change.${kind}`), changes, {
			onUndo: before => { if (name in before) void this.settle(media, kind, toText(before[name])); },
		});
		await this.settle(media, kind, picture);
	}

	// The last picture chosen for each title: trying several quickly leaves only the copy of this one
	private readonly pictures = new Map<string, string>();
	private async settle(media: Media, kind: 'poster' | 'banner', picture: string): Promise<void> {
		const key = `${kind}|${media.path}`;
		this.pictures.set(key, picture);
		if (kind === 'banner') await this.keepBanner({ ...media, banner: picture });
		else if (this.settings.offlinePosters) await this.posters.download({ ...media, poster: picture }).catch(error => console.warn('Seen & Noted: poster not saved', error));
		await this.posters.tidy({ ...media, [kind]: this.pictures.get(key) ?? picture }, kind).catch(error => console.warn('Seen & Noted: old pictures not removed', error));
	}

	// A picture that came back with the history
	async settlePictures({ path, before }: UndoEntry): Promise<void> {
		const known = this.library.properties().read(before);
		const media = this.library.at(path);
		if (!media) return;
		if ('Poster' in known) await this.settle(media, 'poster', toText(known['Poster']));
		if ('banner' in known) await this.settle(media, 'banner', toText(known['banner']));
	}

	// In the vault, when the user wants it. The change is saved: a missing picture must not look like a failure
	private async keepBanner(media: Media): Promise<void> {
		if (!this.settings.offlineBanners || !this.shows('backdrop') || media.tmdbId === null) return;
		await this.downloadBanner(media).catch(error => console.warn('Seen & Noted: banner not saved', error));
	}

	private async downloadBanner(media: Media): Promise<boolean> {
		if (!this.posters.isBannerMissing(media)) return false;
		const path = media.banner || media.tmdbId === null ? '' : await this.tmdb.details(media.type, media.tmdbId).then(details => details.backdrop_path, (error: unknown) => {
			// Gone from TMDB: its picture can still be there, at the address the note kept
			const { banner } = readKept(this.library.frontmatter(media));
			if (!banner || !(error instanceof TmdbError && error.code === 'not-found')) throw error;
			return banner;
		});
		// TMDB has none for some titles
		if (!media.banner && !path) return false;
		await this.posters.downloadBanner(media, pictureUrl(path ?? '', 'original'));
		return true;
	}

	// Says what happened, for the commands and the menus
	async refreshNote(media: Media): Promise<void> {
		const entry = await this.refreshOne(media);
		new Notice(t('upToDate'));
		this.announceSeasons(entry ? [entry] : []);
	}

	private readonly toKeep = new Map<string, Partial<KeptDetails>>();
	// The notes added since Obsidian is open, and what they contained
	private readonly addedNotes = new Map<string, { mark: string }>();
	private writing: Promise<unknown> = Promise.resolve();

	// What the plugin completes by itself in a note that was just added is not a change of the user: the addition can still be undone.
	private complete<T>({ path }: Pick<Media, 'path'>, write: () => Promise<T>): Promise<T> {
		const read = async () => {
			const file = this.library.file({ path });
			return file ? markOf(await this.app.vault.read(file)) : '';
		};
		const next = this.writing.then(async () => {
			const step = this.addedNotes.get(path);
			const isUntouched = step !== undefined && await read() === step.mark;
			const result = await write();
			if (isUntouched) {
				step.mark = await read();
				if (this.shows('history')) await this.history.trim();
			}
			return result;
		});
		this.writing = next.catch(() => {});
		return next;
	}

	// What a sheet has just read elsewhere, when the note does not say it yet. The answers come one by one: written together, a moment later.
	keepDetails(media: Pick<Media, 'path'>, found: Partial<KeptDetails>): void {
		if (!this.shows('keepDetails')) return;
		if (!this.toKeep.has(media.path)) window.setTimeout(() => {
			const all = this.toKeep.get(media.path) ?? {};
			this.toKeep.delete(media.path);
			// Deleted or renamed in the meantime
			if (!this.library.at(media.path)) return;
			this.complete(media, () => this.library.update(media, note => keptChanges(note, all), true)).catch(error => console.warn('Seen & Noted: details not kept', error));
		}, 2500);
		this.toKeep.set(media.path, { ...this.toKeep.get(media.path), ...found });
	}

	// For a title that was just added, without its sheet
	private async gatherDetails(media: Pick<Media, 'path' | 'type'>, details: TmdbDetails): Promise<void> {
		if (!this.shows('keepDetails')) return;
		const [ratings, background] = await Promise.all([this.quickDetails(media.type, details), this.shows('awards') || this.shows('sourceBook') ? this.wikidata.background(media.type, details.id) : null]);
		this.keepDetails(media, { ...ratings, ...(background ? backgroundDetails(background) : {}) });
		if (media.type === 'Series') await this.keepEpisodes(media, details).catch(error => console.warn('Seen & Noted: episodes not kept', error));
	}

	// ---- What the note knows of a show ----

	async showFromNote(media: Media): Promise<TmdbDetails | null> {
		const file = this.library.file(media);
		if (!file || media.type !== 'Series') return null;
		return detailsFromNote(media, this.library.frontmatter(media), readEpisodes(await this.app.vault.cachedRead(file)));
	}

	// A show that TMDB does not have: from the site where it was found, else from its note
	async unlinkedDetails(media: Media): Promise<TmdbDetails | null> {
		const fresh = media.foundOn && this.shows('searchElsewhere') ? await this.elsewhere.details(media.type, media.foundOn).catch(() => null) : null;
		if (!fresh || (media.type === 'Series' && (fresh.seasons ?? []).length === 0)) return this.showFromNote(media);
		void this.keepProgress(media, fresh).catch(error => console.warn('Seen & Noted: episodes not kept', error));
		return fresh;
	}

	// New episodes of a show that TMDB does not have
	private async keepProgress(media: Media, details: TmdbDetails): Promise<void> {
		if (media.type !== 'Series') return;
		const current = this.library.frontmatter(media);
		const changes = Object.fromEntries(Object.entries(showProgress(details)).filter(([name, value]) => toText(current[name]) !== toText(value)));
		if (Object.keys(changes).length > 0) await this.complete(media, () => this.library.update(media, changes, true));
		await this.keepEpisodes(media, details);
	}

	// Asked once until Obsidian is closed. Null: TMDB still does not have it.
	nowOnTmdb(media: Media): Promise<SearchResult | null> {
		const { type, title, year, imdbId, foundOn, path } = media;
		if (!this.settings.apiKey || !this.shows('searchElsewhere') || (!foundOn && !imdbId)) return Promise.resolve(null);
		const asked = this.askedAgain.get(path);
		if (asked) return asked;
		const answer = (async () => {
			const details = !imdbId && foundOn ? await this.elsewhere.details(type, foundOn) : null;
			const found = await this.elsewhere.onTmdb({ type, title, others: [media.originalTitle, ...media.aliases].filter(Boolean), page: foundOn, year: year === null ? '' : String(year), imdbId: imdbId || (details ? imdbIdOf(details) : ''), tvdbId: details?.external_ids?.tvdb_id ?? null }, null, true);
			return found?.type === type && !this.library.find(type, found.id) ? found : null;
		})();
		this.askedAgain.set(path, answer);
		// Offline: another time
		answer.catch(() => this.askedAgain.delete(path));
		return answer;
	}

	// From TMDB, else from the note. isGoneOnly: without a connection, the caller has something better.
	async showDetails(media: Media, { isFull = false, isGoneOnly = false } = {}): Promise<TmdbDetails> {
		if (media.tmdbId === null) {
			const own = await this.unlinkedDetails(media);
			if (!own) throw new UserError(t('widgetNoEpisodes', { title: media.title }));
			return own;
		}
		try {
			return await this.tmdb.details(media.type, media.tmdbId, isFull, true);
		} catch (error) {
			const isMissing = error instanceof TmdbError && (!isGoneOnly || error.code === 'not-found');
			const known = isMissing ? await this.showFromNote(media) : null;
			if (!known) throw error;
			return known;
		}
	}

	async season(details: TmdbDetails, number: number): Promise<Episode[]> {
		return details.note_episodes ? details.note_episodes.get(number) ?? [] : this.tmdb.season(details.id, number);
	}

	private keepsEpisodes(): boolean {
		return this.shows('keepDetails') && this.settings.keepEpisodes;
	}

	// The names and dates of the episodes, in the folded block of the note. Only the seasons that can have changed are read again.
	async keepEpisodes(media: Pick<Media, 'path'>, details: TmdbDetails, isAll = false): Promise<[string, string] | null> {
		const file = this.library.file(media);
		if (!file || !this.keepsEpisodes() || (details.note_episodes && !details.found_on)) return null;
		const recent = toLocalDate(new Date(Date.now() - 30 * 86_400_000));
		const wanted = seasonsToRead(details.seasons, readEpisodes(await this.app.vault.cachedRead(file)), recent, isAll);
		if (wanted.length === 0) return null;
		const found: KnownEpisodes = new Map();
		for (const season of wanted) found.set(season, await this.season(details, season));
		// Turned off or removed in the meantime
		if (!this.keepsEpisodes()) return null;
		return this.complete(media, () => this.library.writeEpisodes(media.path, known => {
			found.forEach((episodes, season) => { if (episodes.length > 0) known.set(season, episodes); });
			return writeEpisodes(known, t('episodes'), season => season === 0 ? t('specials') : t('season', { number: season }));
		}));
	}

	async keepAllEpisodes(): Promise<void> {
		const items = this.library.all().filter(({ type, tmdbId }) => type === 'Series' && tmdbId !== null);
		const count = await this.eachNote(items, async media => {
			try {
				return await this.keepEpisodes(media, await this.tmdb.details('Series', media.tmdbId ?? 0));
			} catch (error) {
				// Its note is all there is
				if (error instanceof TmdbError && error.code === 'not-found') return null;
				throw error;
			}
		});
		if (count !== null) new Notice(count > 0 ? t('refreshed', { count }) : t('refreshNothing'));
	}

	async removeEpisodes(): Promise<void> {
		const count = await this.eachNote(this.library.all().filter(({ type }) => type === 'Series'), async media => {
			const file = this.library.file(media);
			return file && episodesBlock(await this.app.vault.cachedRead(file)) ? this.library.writeEpisodes(media.path, null) : null;
		});
		if (count !== null) new Notice(count > 0 ? t('refreshed', { count }) : t('refreshNothing'));
	}

	// How many notes changed. null: stopped.
	private async eachNote(items: Media[], change: (media: Media) => Promise<unknown>): Promise<number | null> {
		return this.exclusive(async progress => {
			let count = 0;
			let done = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					if (await change(media)) count++;
				} finally {
					progress.update(++done, items.length);
				}
			}, progress.isCancelled);
			this.reportFailures(failed);
			return count;
		});
	}

	// Cinemeta only: OMDb counts its answers
	private async quickDetails(type: MediaType, details: TmdbDetails): Promise<Partial<KeptDetails>> {
		if (!this.shows('keepDetails')) return {};
		const imdbId = imdbIdOf(details);
		return { ...tmdbDetails(details, this.settings.keepRoles), imdb: this.shows('otherRatings') && isImdbId(imdbId) ? await this.cinemeta.imdbRating(type, imdbId) : null };
	}

	private async refreshedAndKept(media: Media, details: TmdbDetails): Promise<(current: Frontmatter) => Frontmatter> {
		const found = await this.quickDetails(media.type, details);
		const refresh = this.refreshed(media, details);
		return current => ({ ...refresh(current), ...withoutSkipped(keptChanges(current, found, true), this.settings.refreshSkipped) });
	}

	private async refreshOne(media: Media): Promise<UndoEntry | null> {
		if (media.tmdbId === null) return null;
		// What comes without a key says less than a note that already exists
		if (!this.settings.apiKey) throw new UserError(t('error.missing-key'));
		const details = await this.tmdb.noteDetails(media.type, media.tmdbId);
		let entry = await this.library.update(media, await this.refreshedAndKept(media, details), true);
		const block = media.type === 'Series' ? await this.keepEpisodes(media, details, true).catch(error => void console.warn('Seen & Noted: episodes not kept', error)) : null;
		if (block) entry = { ...entry ?? { path: media.path, before: {}, after: {} }, block };
		if (entry) await this.library.saveUndo([entry]);
		return entry;
	}

	// The note was about another film: everything from TMDB changes, what the user wrote stays
	async replaceTitle(media: Media, id: number): Promise<string> {
		if (this.library.find(media.type, id)) throw new UserError(t('error.exists'));
		const details = await this.tmdb.noteDetails(media.type, id);
		const title = detailsTitle(details);
		const oldName = media.tmdbId === null ? '' : this.library.fileName(media.type, media.tmdbId, this.library.frontmatter(media));
		const entry = await this.library.update(media, current => replaceChanges(current, media, details, this.language(), this.settings.country));
		if (!entry) return title;
		// They are the ones of the wrong show
		const block = await this.library.writeEpisodes(media.path, null);
		if (block) entry.block = block;

		const after = this.library.properties().read(entry.after);
		const poster = toText(after['Poster']);
		const pairs: [string, string][] = [[media.poster, poster], [media.trailer, toText(after['trailer'])]];
		entry.links = await this.library.replaceLinks(media.path, pairs.filter(([before, after]) => /^https:/.test(before) && after));
		// Only the names made by the plugin
		const name = media.path.split('/').pop() ?? '';
		const oldNumber = media.tmdbId === null ? null : noteFileName('', media.type, media.tmdbId).slice('Untitled'.length);
		if (oldNumber !== null && (name === `${oldName}.md` || name.endsWith(`${oldNumber}.md`))) {
			const newName = this.library.fileName(media.type, id, tmdbTitle(media.type, details, this.language(), this.settings.country));
			const newPath = `${media.path.slice(0, -name.length)}${newName}.md`;
			if (await this.library.rename(media.path, newPath)) Object.assign(entry, { path: newPath, oldPath: media.path });
		}
		await this.library.saveUndo([entry]);
		if (this.settings.offlinePosters && poster) {
			await this.posters.download({ ...media, path: entry.path, tmdbId: id, poster }).catch(error => console.warn('Seen & Noted: poster not saved', error));
		}
		await this.keepBanner({ ...media, path: entry.path, tmdbId: id, banner: 'banner' in after ? toText(after['banner']) : media.banner });
		return title;
	}

	async convertNotes(): Promise<number | null> {
		return this.bulkEntries(this.library.all(), 4, media => this.library.convert(media));
	}

	// Notes made before Seen & Noted kept the country, or by another plugin
	async fillCountries(items: Media[]): Promise<number | null> {
		return this.bulk(items, 4, async media => {
			const countries = originCountries(await this.tmdb.details(media.type, media.tmdbId ?? 0));
			return countries ? { origin_country: countries } : {};
		});
	}

	async fillAll(items: Media[]): Promise<number | null> {
		return this.bulk(items, 4, async media => {
			const details = await this.tmdb.noteDetails(media.type, media.tmdbId ?? 0);
			return current => fillGaps(current, media, details, this.language(), this.settings.country);
		});
	}

	// around: the titles on screen, by path, to go to the next one
	openSheet(page: Page, around: string[] = []): void {
		new SheetModal(this, page, this.shows('neighbours') ? around : []).open();
	}

	async searchLibrary(query: string): Promise<void> {
		await this.openLibrary();
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.search(query);
	}

	private withStatus(status: string): Media[] {
		return this.library.all().filter(({ statusText }) => isSameStatus(statusText, status));
	}

	// Words written by hand, or left by a status removed since
	foundStatuses(): Map<string, number> {
		const found = new Map<string, number>();
		for (const { statusText } of this.library.all()) if (statusText && !isKnownStatus(statusText)) found.set(statusText, (found.get(statusText) ?? 0) + 1);
		return found;
	}

	countStatus(status: string): number {
		return this.withStatus(status).length;
	}

	// Null for one of them: added, or removed. False: nothing was done
	async saveOwnStatus(before: OwnStatus | null, after: OwnStatus | null, isReplaced = true): Promise<boolean> {
		const { settings } = this;
		const isRenamed = before !== null && after !== null && before.name !== after.name;
		if (before && (isRenamed || (!after && isReplaced))) {
			const titles = this.withStatus(before.name);
			// The notes first: they can be busy, and the status is needed until they are done
			const count = titles.length === 0 ? 0 : await this.bulk(titles, 4, async ({ type }) => ({ Status: after?.name ?? meaningOf(before.name, type) }));
			if (count === null) return false;
			if (count > 0) new Notice(t('refreshed', { count }));
		}
		const { ownStatuses } = settings;
		settings.ownStatuses = !before ? [...ownStatuses, ...(after ? [after] : [])] : ownStatuses.flatMap(status => status.name !== before.name ? status : after ?? []);
		if (before) {
			settings.hiddenStatuses = settings.hiddenStatuses.flatMap(name => name !== before.name ? name : after?.name ?? []);
			if (after) settings.views = settings.views.map(view => view.status === before.name ? { ...view, status: after.name } : view);
		}
		await this.saveSettings();
		this.library.invalidate();
		return true;
	}

	// Changes many notes, with progress and undo. Returns the number of changed notes.
	async bulk(items: Media[], size: number, changesFor: (media: Media) => Promise<Frontmatter | ((current: Frontmatter) => Frontmatter)>, onDone: (entries: UndoEntry[]) => void = () => {}): Promise<number | null> {
		return this.bulkEntries(items, size, async media => this.library.update(media, await changesFor(media), true), onDone);
	}

	private async bulkEntries(items: Media[], size: number, change: (media: Media) => Promise<UndoEntry | null>, onDone: (entries: UndoEntry[]) => void = () => {}): Promise<number | null> {
		return this.exclusive(async progress => {
			const entries: UndoEntry[] = [];
			let done = 0;
			const { failed } = await runPool(items, size, async media => {
				try {
					const entry = await change(media);
					if (entry) entries.push(entry);
				} finally {
					progress.update(++done, items.length);
				}
			}, progress.isCancelled);
			await this.library.saveUndo(entries);
			this.reportFailures(failed);
			onDone(entries);
			return entries.length;
		});
	}

	// By hand, on the titles chosen in the library: one button takes it all back
	async changeMany(items: Media[], label: (count: number) => string, change: (media: Media) => Promise<unknown>, after?: () => Promise<void>): Promise<void> {
		await this.exclusive(({ update, isCancelled }) => this.changes.together(label, async () => {
			const failed: { item: Media; error: unknown }[] = [];
			let done = 0;
			for (const item of items) {
				if (isCancelled()) break;
				await change(item).catch((error: unknown) => { failed.push({ item, error }); });
				update(++done, items.length);
			}
			await after?.();
			this.reportFailures(failed);
		}));
	}

	refreshed(media: Media, details: TmdbDetails, skipped = this.settings.refreshSkipped): (current: Frontmatter) => Frontmatter {
		const options = { language: this.language(), country: this.settings.country, translateTitle: this.settings.translateTitles };
		return current => withoutSkipped(refreshChanges(current, media.type, details, options), skipped);
	}

	announceSeasons(entries: UndoEntry[]): void {
		const map = this.library.properties();
		const news = entries.map(({ path, before, after }) => seasonNews(this.library.at(path)?.title ?? '', map.read(before), map.read(after)))
			.filter((item): item is SeasonNews => item !== null).sort((a, b) => a.title.localeCompare(b.title));
		if (news.length === 0) return;
		new Notice(createFragment(fragment => {
			fragment.createEl('strong', { text: t('newSeasons', { count: news.length }) });
			news.slice(0, 10).forEach(item => fragment.createDiv({ text: t('seasonChange', { ...item }) }));
			if (news.length > 10) fragment.createDiv({ text: '…' });
		}), 20_000);
	}

	async refreshAll(items: Media[]): Promise<void> {
		const count = await this.bulk(items, 4, async media => this.refreshedAndKept(media, await this.tmdb.noteDetails(media.type, media.tmdbId ?? 0)), entries => this.announceSeasons(entries));
		if (count !== null) new Notice(t('refreshed', { count }));
	}

	// Everything an update would change, even what is usually skipped. Nothing is written. Null: stopped.
	async previewRefresh(items: Media[]): Promise<RefreshPreview[] | null> {
		return this.exclusive(async progress => {
			const previews: RefreshPreview[] = [];
			let done = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					const preview = this.library.preview(media, this.refreshed(media, await this.tmdb.noteDetails(media.type, media.tmdbId ?? 0), []));
					if (Object.keys(preview.after).length > 0) previews.push({ media, ...preview });
				} finally {
					progress.update(++done, items.length);
				}
			}, progress.isCancelled);
			if (progress.isCancelled()) return null;
			this.reportFailures(failed);
			return previews.sort((a, b) => a.media.title.localeCompare(b.media.title));
		});
	}

	async applyRefresh(previews: RefreshPreview[]): Promise<void> {
		const chosen = new Map(previews.map(preview => [preview.media, preview]));
		const count = await this.bulk(Array.from(chosen.keys()), 4, async media => {
			const preview = chosen.get(media);
			return current => preview ? stillWanted(current, preview, this.settings.refreshSkipped) : {};
		}, entries => this.announceSeasons(entries));
		if (count !== null) new Notice(t('refreshed', { count }));
	}

	// Before a journey: what is to watch and what is in progress, as if each sheet had been opened
	async keepSheets(): Promise<void> {
		const items = this.library.all().filter(({ status, tmdbId }) => tmdbId !== null && ['In Progress', 'Watchlist'].includes(status))
			.sort((a, b) => a.status.localeCompare(b.status)).slice(0, this.settings.offlineSize);
		await this.exclusive(async progress => {
			let count = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					await this.keepSheet(media);
				} finally {
					progress.update(++count, items.length);
				}
			}, progress.isCancelled);
			this.reportFailures(failed);
			new Notice(t('offlineReady', { count: Math.max(0, count - failed.length) }));
		});
	}

	private async keepSheet(media: Media): Promise<void> {
		const details = await this.tmdb.details(media.type, media.tmdbId ?? 0, true, false);
		if (details.belongs_to_collection) await this.tmdb.collection(details.belongs_to_collection.id);
		if (media.type === 'Series') await this.keepSeasons(media, details);
	}

	// The season being watched and the last one: an episode can then be ticked without a connection
	async keepSeasons(media: Media, details: TmdbDetails): Promise<void> {
		if (!this.shows('offlineSheets')) return;
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })).filter(({ season }) => season > 0).sort((a, b) => a.season - b.season);
		const seen = readSeen(this.library.frontmatter(media), seasons);
		const current = seasons.find(({ season, episodes }) => (seen.get(season)?.size ?? 0) < episodes);
		if (current) await this.tmdb.season(details.id, current.season);
		await this.countAired(details);
	}

	async downloadPosters(): Promise<void> {
		const items = this.library.all().filter(media => this.posters.isMissing(media));
		if (items.length === 0) {
			new Notice(t('postersReady'));
			return;
		}
		await this.exclusive(async progress => {
			await this.library.ensureFolder(this.posters.folder());
			let count = 0;
			const { done, failed } = await runPool(items, 4, async media => {
				try {
					await this.posters.download(media);
				} finally {
					progress.update(++count, items.length);
				}
			}, progress.isCancelled);
			this.reportFailures(failed);
			new Notice(t('postersDownloaded', { count: done }));
		});
	}

	async movePictures(moves: PictureMove[]): Promise<void> {
		const files = moves.flatMap(({ files, from, to }) => files.map(file => ({ file, from, to })));
		const moved: typeof files = [];
		await this.exclusive(async progress => {
			try {
				for (const [i, item] of files.entries()) {
					if (progress.isCancelled()) break;
					if (await this.posters.move(item.file, item.to)) moved.push(item);
					progress.update(i + 1, files.length);
				}
			} finally {
				this.library.invalidate();
				if (moved.length > 0) this.changes.record(t('picturesMoved', { count: moved.length }), async () => {
					let count = 0;
					for (const { file, from } of moved) if (await this.posters.move(file, from)) count++;
					this.library.invalidate();
					return count > 0;
				}, { always: true, undone: t('moveUndone') });
			}
			if (!progress.isCancelled() && moved.length < files.length) new Notice(t('picturesStayed', { count: files.length - moved.length }));
		});
	}

	async downloadBanners(): Promise<void> {
		const items = this.library.all().filter(media => this.posters.isBannerMissing(media));
		if (items.length === 0) {
			new Notice(t('bannersReady'));
			return;
		}
		await this.exclusive(async progress => {
			await this.library.ensureFolder(this.posters.bannerFolder());
			let count = 0;
			let saved = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					if (await this.downloadBanner(media)) saved++;
				} finally {
					progress.update(++count, items.length);
				}
			}, progress.isCancelled);
			this.reportFailures(failed);
			new Notice(saved === 0 && failed.length === 0 ? t('bannersReady') : t('bannersDownloaded', { count: saved }));
		});
	}

	// Null when it was stopped: half a list would look complete
	async matchTitles(titles: ImportedTitle[], { skipsListed }: ImportOptions = {}): Promise<MatchResult | null> {
		return this.exclusive(async progress => {
			const result = await this.matchAll(titles, progress);
			return progress.isCancelled() ? null : skipsListed ? withoutListed(this, result) : result;
		});
	}

	async importTitles(titles: ImportedTitle[], options: ImportOptions = {}): Promise<ImportReport | null> {
		return this.exclusive(async progress => {
			const all = await this.matchAll(titles, progress);
			const found = options.skipsListed ? withoutListed(this, all) : all;
			if (!progress.isCancelled() && await options.takesOver?.(found)) return null;
			return this.writeImport(found, options, progress);
		});
	}

	// What TMDB does not find is looked for on the other sites, unless the file has too many of them
	private async matchAll(titles: ImportedTitle[], progress: Progress): Promise<MatchResult> {
		const all = await matchTitles(this, titles, progress);
		const count = all.notFound.filter(canBeElsewhere).length;
		return count > 0 && count <= ON_ITS_OWN && this.settings.elsewhereAuto && searchesElsewhere(this) && !progress.isCancelled() ? matchElsewhere(this, all, progress) : all;
	}

	matchElsewhere(found: MatchResult): Promise<MatchResult | null> {
		return this.exclusive(progress => matchElsewhere(this, found, progress));
	}

	async importMatches(found: MatchResult, options: ImportOptions = {}): Promise<ImportReport | null> {
		return this.exclusive(progress => this.writeImport(found, options, progress));
	}

	private async writeImport(found: MatchResult, options: ImportOptions, progress: Progress): Promise<ImportReport> {
		const entries: UndoEntry[] = [];
		const created: CreatedNote[] = [];
		try {
			return await writeMatches(this, found, options, progress, entries, created);
		} finally {
			// Even when it stops halfway
			await this.library.saveUndo(entries, created, options.isMore);
		}
	}

	// In the background, a problem stays silent: the next hour tries again
	private async checkDaily(): Promise<void> {
		await this.checkPlatforms(false);
		await this.checkReleases(false);
		if (!this.isBusy && !this.isDamaged) await this.showKeeper.check(false).catch(error => console.warn('Seen & Noted: shows not updated', error));
		if (this.settings.autoSync && this.canSearch() && !this.isBusy) await this.checkServices(false);
	}

	// Only tells what is new: the user chooses what to add
	async checkServices(isAsked: boolean): Promise<void> {
		const result = isAsked
			? await this.exclusive(progress => this.autoSync.check(true, progress))
			: await this.autoSync.check(false, { update: () => {}, isCancelled: () => this.isUnloaded }).catch(() => null);
		if (!result || this.isUnloaded) return;
		const { news, errors } = result;
		news.forEach(item => this.announceNews(item));
		if (!isAsked) {
			// Being away or offline is not worth a word, but an access taken back never comes back by itself
			const lost = errors.filter(error => (error instanceof PlayerError || error instanceof JellyfinError) && error.code === 'expired').map(error => this.describeError(error));
			lost.filter(text => !this.toldLost.has(text)).forEach(text => { this.toldLost.add(text); new Notice(text, 10_000); });
			return;
		}
		errors.forEach(error => new Notice(this.describeError(error)));
		if (news.length === 0 && errors.length === 0) new Notice(t('syncNothing', { names: this.connected().map(service => SERVICES[service]).join(', ') }));
	}

	private announceNews({ service, found, names, settle }: News): void {
		const name = SERVICES[service];
		const notice = new Notice(createFragment(fragment => {
			fragment.createEl('strong', { text: t('syncNews', { count: names.length, name }) });
			fragment.createDiv({ text: names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '') });
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('see'), attr: { type: 'button' } })
				.addEventListener('click', () => new ImportModal(this, { found, name }).open());
		}), 30_000);
		// Seen or closed by the user. One that went away by itself comes back the next day.
		notice.messageEl.parentElement?.addEventListener('click', () => {
			notice.hide();
			void settle();
		}, { once: true });
	}

	async checkPlatforms(isAsked: boolean): Promise<void> {
		try {
			if (isAsked && this.settings.platforms.length === 0) return this.choosePlatforms();
			if (!isAsked && !await this.availability.isDue()) return;
			const found = await this.availability.check(() => this.isUnloaded);
			if (this.isUnloaded) return;
			if (found.length > 0) {
				this.announce(found);
				this.library.invalidate();
			} else if (isAsked) new Notice(t('noArrival'));
		} catch (error) {
			if (isAsked) new Notice(this.describeError(error));
		}
	}

	// Once a day on this device. Without a connection, it is asked again an hour later.
	async checkReleases(isAsked: boolean): Promise<void> {
		const today = toLocalDate(new Date());
		const last: unknown = this.app.loadLocalStorage(LAST_NEWS);
		if (!this.settings.releaseAlerts || !this.settings.apiKey || (!isAsked && last === today)) return;
		try {
			const since = newsSince(isAsked ? null : last, today);
			const { releases: dates, waiting, failed, error } = await releases(this, () => this.isUnloaded, since);
			if (this.isUnloaded || !this.settings.releaseAlerts) return;
			const news = releaseNews(dates, waiting, since, today);
			if (news.length === 0 && failed > 0) throw error;
			this.app.saveLocalStorage(LAST_NEWS, today);
			if (news.length > 0) this.tellNews(t('released', { titles: shortList(news.map(({ media, what }) => what ? `${media.title} ${what}` : media.title)) }), news.map(({ media }) => media), 0);
			else if (isAsked) new Notice(t('noRelease'));
		} catch (error) {
			if (isAsked) new Notice(this.describeError(error));
		}
	}

	private announce(found: Arrival[]): void {
		this.tellNews(t('arrived', { titles: shortList(found.map(({ media, platforms }) => `${media.title} (${platforms.join(', ')})`)) }), found.map(({ media }) => media), 20_000);
	}

	// One title leads to its sheet, several to the tab where they are. Time 0: until it is read
	private tellNews(text: string, items: Media[], time: number): void {
		const [only] = items;
		const notice = new Notice(createFragment(fragment => {
			const row = fragment.createDiv({ cls: 'seen-and-noted-notice' });
			row.createSpan({ text });
			if (!only || (items.length > 1 && !this.shows('upcoming'))) return;
			row.createEl('button', { text: t('see'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				if (items.length === 1) this.openSheet({ kind: 'media', path: only.path });
				else void this.openUpcoming();
			});
		}), time);
		notice.messageEl.addClass('seen-and-noted-message');
	}

	// From another vault. What that file does not say stays as it is.
	async applySettings(changes: Partial<SeenAndNotedSettings>): Promise<void> {
		const { settings } = this;
		const names = Object.keys(changes) as (keyof SeenAndNotedSettings)[];
		const before = structuredClone(Object.fromEntries(names.map(name => [name, settings[name]])));
		const put = async (values: object) => {
			Object.assign(settings, structuredClone(values));
			cleanLists(settings);
			this.themes.apply();
			await this.saveSettings();
		};
		await put(changes);
		this.changes.record(t('settingsCopied'), async () => {
			await put(before);
			return true;
		}, { always: true, undone: t('settingsBack') });
	}

	async openUpcoming(): Promise<void> {
		await this.openLibrary();
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openTab('upcoming');
	}

	async openList(path: string): Promise<void> {
		await this.openLibrary();
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (view instanceof LibraryView) view.openList(path);
	}

	schedule(): Promise<Schedule> {
		return releases(this, () => this.isUnloaded);
	}

	followedNews(): Promise<FollowedNews> {
		return followedNews(this, () => this.isUnloaded);
	}

	async undo(): Promise<void> {
		const last = this.changes.last() ?? await this.history.last();
		const bulk = await this.library.bulkDate();
		// Kept in a file: still there after Obsidian was closed
		const merge = await readMerge(this);
		if (last && last.at > bulk && last.at >= (merge?.at ?? 0)) return this.changes.undo(last);
		if (merge && merge.at > bulk) {
			await this.run(async () => {
				const isDone = await undoMerge(this, merge);
				new Notice(isDone ? t('mergeUndone', { title: merge.title }) : t('undoTooLate', { name: merge.title }));
			});
			return;
		}
		await this.undoBulk();
	}

	// The last import or update of many notes
	async undoBulk(): Promise<void> {
		const count = await this.exclusive(({ update, isCancelled }) => this.library.undo(update, isCancelled));
		if (count !== null) new Notice(count > 0 ? t('undone', { count }) : t('nothingToUndo'));
	}

	// Two bulk changes at once would mix up their undo
	private async exclusive<T>(task: (progress: Progress) => Promise<T>): Promise<T | null> {
		if (this.isBusy) {
			new Notice(t('busy'));
			return null;
		}
		this.isBusy = true;
		const notice = new Notice('…', 0);
		let isStopped = false;
		const text = createSpan();
		const stop = createEl('button', { text: t('stop'), attr: { type: 'button' } });
		stop.addEventListener('click', () => { isStopped = true; stop.disabled = true; });
		try {
			return await task({
				update: (done, total) => {
					text.setText(t('progress', { done, total }));
					if (text.isConnected) return;
					notice.messageEl.addClass('seen-and-noted-message');
					notice.setMessage(createFragment(fragment => fragment.createDiv({ cls: 'seen-and-noted-notice' }).append(text, stop)));
				},
				isCancelled: () => isStopped || this.isUnloaded,
			});
		} catch (error) {
			new Notice(this.describeError(error));
			return null;
		} finally {
			this.isBusy = false;
			notice.hide();
		}
	}

	private reportFailures(failed: { item: Media; error: unknown }[]): void {
		if (failed.length === 0) return;
		new Notice(t('failed', { count: failed.length, titles: failedTitles(failed.map(({ item, error }) => ({ title: item.title, reason: this.describeError(error) }))) }), 15000);
	}

	// Settings of the plugin this one replaces, when it is installed in the same vault
	ratingMeaning(rating: number): string {
		return ratingMeaning(rating, this.settings.ratingMeanings, value => t(`meaning.${value}`));
	}

	async readTrackerSettings(): Promise<Partial<SeenAndNotedSettings> | null> {
		const path = `${this.app.vault.configDir}/plugins/tv-tracker/data.json`;
		try {
			if (!await this.app.vault.adapter.exists(path)) return null;
			const data = JSON.parse(await this.app.vault.adapter.read(path)) as Record<string, unknown>;
			const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
			const settings = { apiKey: text(data['apiKey']), folder: text(data['movieFolderPath']), posterFolder: text(data['imageFolderPath']), country: text(data['countryAvailableOn']) };
			return Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined));
		} catch {
			return null;
		}
	}
}
