import { backgroundDetails, keptChanges, tmdbDetails, type KeptDetails } from './domain/keptDetails';
import { detailsFromNote, episodesBlock, readEpisodes, seasonsToRead, writeEpisodes, type KnownEpisodes } from './domain/noteShow';
import { isStandIn } from './domain/poster';
import { base64ToArrayBuffer, Notice, parseFrontMatterAliases, type Plugin, requestUrl, TFile, type EventRef, type Menu, type RequestUrlParam } from 'obsidian';
import { platformNames } from './domain/names';
import { findBookNote } from './domain/bookNote';
import { dayBefore, isValidDate, parseDate, toLocalDate } from './domain/dates';
import { changeEpisodeDate, episodeDateProperties, newEpisodeDates, type WatchedEpisode } from './domain/episodeDates';
import { countSeen, formatSeen, hasAired, joinEpisodes, parseSeen, readSeen, skippedProperty, showStatus, withEpisodes, type Episode, type SeenEpisodes } from './domain/episodes';
import { keepOwn, meaningOf, ratingOf, useOwnStatuses, STOPPED_STATUSES, WATCHED_STATUSES, type Media, type MediaType } from './domain/media';
import { toDates, toText, type Frontmatter } from './domain/frontmatter';
import { elsewhereProperties, showProgress, imdbIdOf, detailsTitle, handProperties, originCountries, newNoteProperties, refreshChanges, tmdbTitle, type ByHand, type TmdbDetails, type UserChoices } from './domain/properties';
import { normalize } from './domain/search';
import { TABS } from './domain/order';
import { NotedTitles } from './services/noted';
import { linesOf, onlyNew, parseRun, readRuns } from './domain/runs';
import { restartProperties, rewatched } from './domain/restart';
import { titleOfLink } from './domain/titleLink';
import { episodeKey, episodeNoteProperties, parseEpisodeNotes, seasonRating, type EpisodeNote } from './domain/episodeNotes';
import { isStartOf, keepRating, parseViewings, viewingProperties, type Viewing } from './domain/viewings';
import { defaultLanguage, formatDate, formatDuration, formatRating, moodName, nameStatuses, statusLabel, t } from './i18n';
import { cleanFields } from './domain/fields';
import { useOwnWords } from './domain/search';
import { allMoods, cleanMoods, isInMood, moodKey } from './domain/moods';
import { PERSON_PARTS } from './domain/personPages';
import { bareDetails, cleanSources, type Found } from './domain/elsewhere';
import { ElsewhereClient } from './providers/elsewhere';
import { PersonPages } from './services/personPages';
import { cleanExtras, type SheetExtra } from './domain/sheetExtras';
import { timesSeen, undatedOf, undatedProperty, undatedTimes } from './domain/timesSeen';
import { History } from './services/history';
import { OfflineSheets } from './services/offline';
import { markOf, packEntry } from './domain/history';
import { HelpModal } from './ui/helpModal';
import { cleanLanguage } from './domain/languages';
import { HistoryModal } from './ui/historyModal';
import { Library } from './library';
import { type CreatedNote, type UndoEntry } from './services/noteStore';
import { writeInDailyNote, type SeenTitle } from './services/dailyNote';
import { DailyReader, type DailyFound } from './services/dailyReader';
import { formatEpisodes, isViewingKnown, missingFrom } from './domain/dailyRead';
import { Changes } from './services/changes';
import { Availability } from './services/availability';
import { EpisodePages } from './services/episodePages';
import { Lists } from './services/lists';
import { isObject } from './domain/imports';
import type { SentLines } from './domain/exportDiff';
import { JsonFile, type Unreadable } from './services/jsonFile';
import { readMerge, undoMerge, type MergeLog } from './services/merger';
import { attempt } from '../../core/attempt';
import { runPool } from '../../core/pool';
import { Posters } from './services/posters';
import { followedNews, type FollowedNews } from './services/followed';
import { releases, type Schedule } from './services/schedule';
import { ShowKeeper } from './services/showKeeper';
import { canBeElsewhere, matchElsewhere, ON_ITS_OWN, searchesElsewhere } from './services/elsewhereMatch';
import { matchTitles, withoutListed, writeMatches, type ImportOptions, type ImportReport, type MatchResult } from './services/importer';
import type { ImportedTitle } from './domain/imports';
import { quoteBlock } from './domain/importPreview';
import { hasFeature, type Feature } from './domain/features';
import { UserError } from '../../core/userError';
import { withoutRefused, withRefused, type Refused } from './domain/refused';
import { isPlanDone, NO_PLAN } from './domain/plan';
import { endStart, isFinished, NO_START, startOnStatus } from './domain/started';
import { seasonNews, stillWanted, withoutSkipped, type RefreshPreview, type SeasonNews } from './domain/refreshPreview';
import type { SecretStore } from '../../core/settings/secretKeys';
import { MediaModule, type ModuleContext } from '../../core/module';
import { gated, StoppedError } from '../../core/http';
import type { Themes } from '../../core/theme/themes';
import type { SettingGroup } from '../../core/settings/settingGroups';
import { ScreenSettings } from './ui/settingGroups';
import type { SettingsStore } from '../../core/settings/settingsStore';
import { episodeCode } from './domain/schedule';
import { fillGaps, replaceChanges } from './domain/health';
import { noteFileName } from './domain/filename';
import { ratingMeaning, useScale } from './domain/rating';
import type { SeenAndNotedSettings } from './settings';
import { JellyfinClient, JellyfinError, type HttpSend } from './providers/jellyfin';
import { AutoSync } from './services/autoSync';
import { MAL_PROTOCOL, MalClient } from './providers/mal';
import { Sender } from './services/sender';
import { SimklClient } from './providers/simkl';
import { TraktClient } from './providers/trakt';
import { PlayerError } from './providers/pairing';
import { NuvioClient, readSession } from './providers/nuvio';
import { StremioClient } from './providers/stremio';
import { CinemetaClient } from './providers/cinemeta';
import { isImdbId, OmdbClient, OmdbError } from './providers/omdb';
import { DogDieClient, DogDieError } from './providers/dogDie';
import { SensCritiqueClient, SensCritiqueError } from './providers/sensCritique';
import { WikidataClient } from './providers/wikidata';
import { WikiquoteClient, WikiquoteError } from './providers/wikiquote';
import { AnilistClient } from './providers/anilist';
import type { AnimeHelp } from './providers/animeAccount';
import { AnimeListClient } from './providers/animeList';
import type { AnimeSite } from './domain/anime';
import { TvdbClient, TvdbError } from './providers/tvdb';
import type { SearchResult } from './domain/searchResult';
import { TmdbClient, TmdbError, type HttpGet, type HttpResponse } from './providers/tmdb';
import { AddModal } from './ui/addModal';
import { BASES_VIEW, createBase, registerBases, refreshBases } from './ui/basesView';
import { Suggestions } from './services/suggestions';
import { openGames, shownGames } from './ui/games/games';
import { EpisodeLinkModal } from './ui/episodeLink';
import { CalendarModal } from './ui/calendarModal';
import { ExportModal } from './ui/exportModal';
import { GuessDatesModal } from './ui/bulkModals';
import { EpisodeDaysModal } from './ui/episodeDaysModal';
import { RefreshModal } from './ui/refreshModal';
import { InsertQuoteModal } from './ui/insertQuote';
import { ImportModal } from './ui/importModal';
import { Friends } from './services/friends';
import { PasteListModal } from './ui/shareListModals';
import { TemplateModal } from './ui/templateModal';
import { templateFor } from './domain/template';
import { SideView, SIDE_VIEW } from './ui/sideView';
import { LibraryView, VIEW_TYPE } from './ui/view';
import { Widget, WidgetPicker } from './ui/widget';
import { WarningVotes } from './services/warningVotes';
import { BulkRunner, type Progress } from './services/bulkRunner';
import { Accounts } from './services/accounts';
import { Navigator } from './ui/navigator';
import { DailyChecks } from './services/dailyChecks';
import { Pictures } from './services/pictures';
import { UserFields } from './services/userFields';

interface EditOptions {
	isQuiet?: boolean;
	// Also goes in the daily note of that day
	seenOn?: () => string | null;
	onUndo?: (before: Frontmatter) => void;
}

// A server at home does not answer from elsewhere, and Obsidian would wait for minutes
const ANSWER_LIMIT = 30_000;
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

export class ScreenModule extends MediaModule {
	private readonly store: SettingsStore<SeenAndNotedSettings>;
	private readonly folder: string;
	readonly themes: Themes;
	private readonly screens = new ScreenSettings(this);
	// Waiting a moment before what a sheet read is written
	private readonly keeping = new Set<number>();
	// The bases that are open, with their posters
	readonly posterViews = new Set<{ leave(): void }>();
	readonly warningVotes = new WarningVotes(this);
	readonly bulkRunner = new BulkRunner(this);
	readonly accounts = new Accounts(this);
	readonly navigator = new Navigator(this);
	readonly dailyChecks = new DailyChecks(this);
	readonly pictures = new Pictures(this);
	readonly userFields = new UserFields(this);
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
	constructor(host: Plugin, { settings, folder, themes }: ModuleContext & { settings: SettingsStore<SeenAndNotedSettings> }) {
		super(host);
		this.store = settings;
		this.folder = folder;
		this.themes = themes;
	}

	get settings(): SeenAndNotedSettings {
		return this.store.current;
	}

	// Installed today: nothing was saved yet when it started
	get isDamaged(): boolean {
		return this.store.isDamaged;
	}

	get isNew(): boolean {
		return this.store.isNew;
	}

	// One of the files of the plugin, next to data.json
	private file<T>(name: string, isValid: (value: unknown) => boolean = isObject): JsonFile<T> {
		return new JsonFile(this.app.vault.adapter, `${this.folder}/${name}.json`, isValid, this.sayUnreadable, work => this.track(work));
	}

	private readonly sayUnreadable = ({ name, copy }: Unreadable): void => {
		// Not kept: the last save of a module that leaves can be the one that finds it
		new Notice(copy ? t('fileKept', { name, path: copy }) : t('fileHeld', { name }), 20_000);
	};

	protected start(): void {
		cleanLists(this.settings);
		const { folder } = this;
		this.changes = new Changes(this);
		this.sent = this.file('exports');
		this.mergeLog = this.file('merge', value => isObject(value) && Number(value['at']) > 0 && Array.isArray(value['removed']) && Array.isArray(value['changed']));
		this.history = new History(this, this.file('history', value => isObject(value) && Array.isArray(value['items'])));
		this.library = new Library(this.app, () => this.settings, `${folder}/undo.json`, this.sayUnreadable, work => this.track(work));
		this.lists = new Lists(this.app, this.library, () => this.settings);
		this.friends = new Friends(this.app, this);
		this.episodePages = new EpisodePages(this.app, this.library, () => this.settings);
		this.personPages = new PersonPages(this.app, this.library, () => this.settings);
		this.availability = new Availability(this, this.file('availability'));
		this.posters = new Posters(this.app, this.library, () => this.settings, gated(this.stopped, requestUrl));
		this.offline = new OfflineSheets(() => this.shows('offlineSheets'), () => this.settings.offlineSize);
		this.register(() => this.offline.close());
		this.tmdb = new TmdbClient(gated(this.stopped, async (url: string, headers: Record<string, string>) => {
			const response = await requestUrl({ url, headers, throw: false });
			// The body of an error is not always JSON
			return { status: response.status, headers: response.headers, json: response.status < 300 ? response.json as unknown : null };
		}), () => ({ apiKey: this.settings.apiKey, language: this.language(), latinTitles: this.shows('latinTitles'), sagaNumbers: this.wantsSagaNumbers(), country: this.settings.country, isKeyless: this.shows('keyless'), imdbIdOf: (type, id) => this.library.find(type, id)?.imdbId ?? '' }), undefined, this.offline);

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
		// For the sites that inform. The connected accounts are not cut off: a send that was accepted would be forgotten.
		const ask = gated(this.stopped, send);
		const get: HttpGet = (url, headers) => ask({ url, headers });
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
		this.dogDie = new DogDieClient(get, this.file('doesthedogdie', value => isObject(value) && isObject(value['titles']) && isObject(value['names'])), () => this.settings.dogDieKey, () => this.settings.dogDiePages);
		this.sensCritique = new SensCritiqueClient((url, body, headers) => ask({ url, method: 'POST', contentType: 'application/json', body, headers }));
		const sendJson: HttpSend = ({ body, contentType, ...request }) => withLimit(send({ ...request, ...(body ? { body, contentType: contentType ?? 'application/json' } : {}) }));
		const askJson = gated(this.stopped, sendJson);
		this.tvdb = new TvdbClient(askJson, () => ({ key: this.settings.tvdbKey, pin: this.settings.tvdbPinKey }));
		this.elsewhere = new ElsewhereClient(get, askJson, this.animeList, this.tmdb, this.tvdb, () => ({ sources: this.settings.elsewhereSources, hasTmdbKey: this.settings.apiKey !== '', language: this.language() }));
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
		this.trakt = new TraktClient(sendJson, this.accounts.accountStore('trakt'));
		this.simkl = new SimklClient(sendJson, this.accounts.accountStore('simkl'), this.manifest.version);
		const animeHelp = (site: AnimeSite): AnimeHelp => ({
			list: () => this.animeList.load(site), seasons: id => this.seasonsOf(id),
			seasonRating: ({ type, tmdbId }, season) => {
				const media = this.library.find(type, tmdbId);
				const found = media ? seasonRating(parseEpisodeNotes(this.library.notes.frontmatter(media)['episode_notes']), season) : null;
				return found && !found.isAverage ? Math.round(found.rating * 2) : null;
			},
		});
		this.mal = new MalClient(sendJson, this.accounts.accountStore('mal'), animeHelp('mal_id'));
		this.anilist = new AnilistClient(sendJson, this.accounts.accountStore('anilist'), animeHelp('anilist_id'));
		this.daily = new DailyReader(this);
		this.register(() => this.daily.stop());
		this.sender = new Sender(this, this.file('accounts'));
		this.registerEvent(this.library.on('changed', () => this.sender.onChange()));
		this.register(() => this.sender.stop());
		this.obsidian.registerObsidianProtocolHandler(MAL_PROTOCOL, values => { this.mal.receive(values); });
		this.autoSync = new AutoSync(this, this.file('sync'));
		this.wikiquote = new WikiquoteClient(get);
		this.wikidata = new WikidataClient(get, () => this.language());

		this.obsidian.registerView(VIEW_TYPE, leaf => new LibraryView(leaf, this));
		this.obsidian.registerView(SIDE_VIEW, leaf => new SideView(leaf, this));
		this.obsidian.addRibbonIcon('clapperboard', t('open'), () => void this.navigator.openLibrary());
		this.obsidian.addCommand({ id: 'open', name: t('open'), callback: () => void this.navigator.openLibrary() });
		this.obsidian.addCommand({ id: 'open-sidebar', name: t('openSidebar'), checkCallback: isCheck => this.ifShown('sidebar', isCheck, () => void this.navigator.openSidebar()) });
		this.obsidian.addCommand({ id: 'add', name: t('add'), callback: () => this.navigator.openAdd() });
		this.obsidian.addCommand({ id: 'add-by-hand', name: t('byHand'), checkCallback: isCheck => this.ifShown('byHand', isCheck, () => new AddModal(this, '', null, false, true).open()) });
		this.obsidian.addCommand({ id: 'read-daily-notes', name: t('dailyRead'), checkCallback: isCheck => {
			if (this.settings.dailyRead && !isCheck) this.navigator.openDailyRead();
			return this.settings.dailyRead;
		} });
		this.obsidian.addCommand({ id: 'fill-dates', name: t('guessDates'), callback: () => new GuessDatesModal(this).open() });
		this.obsidian.addCommand({ id: 'refresh', name: t('refresh'), callback: () => { if (this.hasKey()) new RefreshModal(this).open(); } });
		this.obsidian.addCommand({ id: 'download-posters', name: t('downloadPosters'), callback: () => void this.pictures.downloadPosters() });
		this.obsidian.addCommand({ id: 'download-banners', name: t('downloadBanners'), checkCallback: isCheck => this.ifShown('backdrop', isCheck, () => void this.pictures.downloadBanners()) });
		this.obsidian.addCommand({ id: 'check-library', name: t('health'), checkCallback: isCheck => this.ifShown('health', isCheck, () => this.navigator.openHealth()) });
		this.obsidian.addCommand({ id: 'year-in-review', name: t('recap'), checkCallback: isCheck => this.ifShown('recap', isCheck, () => this.navigator.openRecap()) });
		this.obsidian.addCommand({ id: 'month-in-review', name: t('recapOfMonth'), checkCallback: isCheck => this.ifShown('recap', isCheck, () => {
			// In the first days, the month to look back on is the one that has just ended
			const day = new Date();
			day.setDate(day.getDate() - 7);
			this.navigator.openRecap(day.getFullYear(), day.getMonth());
		}) });
		this.obsidian.addCommand({ id: 'fill-episode-dates', name: t('episodeDays'), checkCallback: isCheck => this.ifShown('episodeDates', isCheck, () => new EpisodeDaysModal(this).open()) });
		this.obsidian.addCommand({ id: 'check-platforms', name: t('checkPlatforms'), callback: () => void this.dailyChecks.checkPlatforms(true) });
		this.obsidian.addCommand({
			id: 'check-services', name: t('checkServices'),
			checkCallback: isCheck => {
				if (this.accounts.connected().length === 0) return false;
				if (!isCheck) void this.dailyChecks.checkServices(true);
				return true;
			},
		});
		this.obsidian.addCommand({ id: 'template', name: t('template'), callback: () => new TemplateModal(this).open() });
		this.obsidian.addCommand({ id: 'journal', name: t('openJournal'), checkCallback: isCheck => this.ifShown('journal', isCheck, () => void this.navigator.openTab('journal')) });
		for (const tab of TABS) {
			if (tab === 'journal') continue;
			this.obsidian.addCommand({ id: `open-${tab}`, name: t('openTab', { name: t(tab) }), checkCallback: isCheck => {
				if (tab !== 'library' && !this.shows(tab)) return false;
				if (!isCheck) void this.navigator.openTab(tab);
				return true;
			} });
		}
		this.updateViewCommands();
		this.obsidian.addCommand({ id: 'rate-seen', name: t('rateSeen'), checkCallback: isCheck => this.ifShown('rateQueue', isCheck, () => this.navigator.openRating()) });
		this.obsidian.addCommand({ id: 'undo', name: t('undo'), callback: () => void this.undo() });
		this.obsidian.addCommand({ id: 'help', name: t('helpCommand'), callback: () => new HelpModal(this).open() });
		this.obsidian.addCommand({ id: 'history', name: t('history'), checkCallback: isCheck => this.ifShown('history', isCheck, () => new HistoryModal(this).open()) });

		this.obsidian.addCommand({ id: 'import', name: t('importLibrary'), callback: () => new ImportModal(this).open() });
		this.obsidian.addCommand({ id: 'export', name: t('export'), callback: () => new ExportModal(this).open() });
		this.obsidian.addCommand({ id: 'calendar', name: t('calendar'), checkCallback: isCheck => this.ifShown('calendar', isCheck, () => new CalendarModal(this).open()) });
		this.obsidian.addCommand({ id: 'duel', name: t('features.games'), checkCallback: isCheck => this.ifShown(shownGames(this)[0] ?? 'duel', isCheck, () => openGames(this)) });
		this.obsidian.addCommand({ id: 'together', name: t('together'), checkCallback: isCheck => this.ifShown('together', isCheck, () => this.navigator.openFriends()) });
		this.obsidian.addCommand({ id: 'paste-list', name: t('pasteList'), checkCallback: isCheck => this.ifShown('shareLists', isCheck, () => new PasteListModal(this, path => void this.navigator.openList(path)).open()) });
		this.obsidian.addCommand({ id: 'add-many', name: t('addMany'), checkCallback: isCheck => this.ifShown('addMany', isCheck, () => this.navigator.openAddMany()) });
		this.obsidian.addCommand({
			id: 'insert-episode', name: t('insertEpisode'),
			editorCheckCallback: (isCheck, editor, { file }) => this.ifShown('episodePages', isCheck, () => new EpisodeLinkModal(this, editor, file?.path ?? '').open()),
		});
		this.obsidian.addCommand({ id: 'insert-quote', name: t('insertQuote'), editorCheckCallback: (isCheck, editor, { file }) => this.ifShown('insertQuote', isCheck, () => new InsertQuoteModal(this, editor, file?.path ?? '').open()) });
		this.obsidian.addCommand({ id: 'open-note-sheet', name: t('openSheetOfNote'), checkCallback: isCheck => {
			const person = this.personOf(this.app.workspace.getActiveFile());
			if (person === null) return this.withOpenNote(isCheck, media => this.navigator.openSheet({ kind: 'media', path: media.path }));
			if (!isCheck) this.navigator.openSheet({ kind: 'person', id: person });
			return true;
		} });
		this.obsidian.addCommand({ id: 'refresh-note', name: t('refreshNote'), checkCallback: isCheck => this.withOpenNote(isCheck, media => void this.run(() => this.refreshNote(media)), true) });
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			const media = this.shows('noteMenu') ? this.library.at(file.path) : undefined;
			const person = this.shows('noteMenu') && file instanceof TFile ? this.personOf(file) : null;
			if (person !== null) menu.addItem(item => item.setSection('open').setTitle(t('openSheetMenu')).setIcon('clapperboard').onClick(() => this.navigator.openSheet({ kind: 'person', id: person })));
			if (media) menu.addItem(item => item.setSection('open').setTitle(t('openSheetMenu')).setIcon('clapperboard').onClick(() => this.navigator.openSheet({ kind: 'media', path: media.path })));
		}));
		this.receiveTitles();
		this.obsidian.addCommand({ id: 'create-base', name: t('createBase'), callback: () => void this.run(() => createBase(this)) });
		this.obsidian.addCommand({ id: 'insert-widget', name: t('insertWidget'), editorCallback: (editor, { file }) => new WidgetPicker(this, editor, file?.path ?? '').open() });
		this.obsidian.registerMarkdownCodeBlockProcessor('seen-and-noted', (source, element, context) => {
			context.addChild(new Widget(element, this, source, context.sourcePath));
		});
		registerBases(this.obsidian, this, BASES_VIEW);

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
		this.register(() => this.keeping.forEach(timer => window.clearTimeout(timer)));
		this.app.workspace.onLayoutReady(() => {
			// Turned off before Obsidian was ready: nothing is plugged in
			if (this.stopped.aborted) return;
			attempt(() => refreshBases(this.app));
			this.library.invalidate();
			if (this.shows('history')) void this.history.load();
			this.dailyChecks.watch();
			this.registerEvent(this.app.vault.on('create', file => onChange(file.path)));
			this.app.vault.getMarkdownFiles().filter(file => this.lists.isList(file)).forEach(({ path }) => listPaths.add(path));
			this.registerEvent(this.app.vault.on('delete', file => { onChange(file.path); onListChange(file.path, null); }));
			this.registerEvent(this.app.vault.on('rename', (file, oldPath) => { onChange(file.path); onChange(oldPath); void this.track(this.history.renamed(oldPath, file.path)); onListChange(oldPath, null); onListChange(file.path, file); }));
		});
	}

	// "Share" of a phone, obsidian://seen-and-noted?open=movie-949 and obsidian://seen-and-noted?add=… for shortcuts and bookmarks
	private receiveTitles(): void {
		this.obsidian.registerObsidianProtocolHandler(this.manifest.id, ({ add, open }) => {
			const title = titleOfLink(open);
			// A link can be what starts Obsidian
			if (title) this.app.workspace.onLayoutReady(() => { if (!this.stopped.aborted && (this.library.find(title.type, title.id) || this.hasCatalog())) this.navigator.openSheet({ kind: 'title', ...title }); });
			else if (add) this.navigator.openAdd(add, true);
			else void this.navigator.openLibrary();
		});
		// Used by the daily notes of Obsidian, but missing from its public types
		const workspace = this.app.workspace as unknown as { on(name: 'receive-text-menu', callback: (menu: Menu, text: string) => void): EventRef };
		this.registerEvent(workspace.on('receive-text-menu', (menu, text) => {
			if (!this.shows('share')) return;
			menu.addItem(item => item.setSection('options').setTitle(t('addShared')).setIcon('clapperboard').onClick(() => this.navigator.openAdd(text.trim(), true)));
		}));
	}

	// Read again from data.json: the screens follow
	onSettingsReplaced(): void {
		cleanLists(this.settings);
		this.updateViewCommands();
		this.library.invalidate();
	}

	onunload(): void {
		this.changes.hide();
		void this.track(this.history.stop());
		this.library.dispose();
		// Their posters would not follow anymore
		this.posterViews.forEach(view => view.leave());
		this.posterViews.clear();
	}

	settingGroups(refresh: () => void): SettingGroup[] {
		return this.screens.groups(refresh);
	}

	onSettingsHidden(): void {
		this.screens.left();
	}

	isBusy(): boolean {
		return this.bulkRunner.isBusy();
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

	secrets(): SecretStore | null {
		return this.store.secrets();
	}

	moveKeys(isSecret: boolean): Promise<void> {
		return this.store.moveKeys(isSecret);
	}

	// How many episodes each season has on TMDB
	async seasonsOf(id: number): Promise<{ season: number; episodes: number }[]> {
		return ((await this.tmdb.details('Series', id)).seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
	}

	async saveSettings(): Promise<void> {
		await this.store.write();
		// Turned off meanwhile: its commands are gone
		if (this.stopped.aborted) return;
		this.updateViewCommands();
		this.library.invalidate();
	}

	// For a choice that changes nothing else on screen
	async keepSettings(): Promise<void> {
		await this.store.write();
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

	// The lines already sent to other sites
	sent!: JsonFile<SentLines>;
	mergeLog!: JsonFile<MergeLog>;

	// Titles can be looked for, with or without a key
	canSearch(): boolean {
		return this.settings.apiKey !== '' || this.shows('keyless');
	}

	// The titles added before there was a key: TMDB has their picture and the rest in the language of the user
	offerCompletion(): void {
		const waiting = this.library.all().filter(({ poster, tmdbId }) => tmdbId !== null && isStandIn(poster));
		if (waiting.length === 0) return;
		const notice = this.keep(new Notice(createFragment(fragment => {
			fragment.append(t('keylessComplete', { count: waiting.length }));
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('keylessCompleteYes'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				void this.refreshAll(waiting);
			});
		}), 30_000));
	}

	hasCatalog(): boolean {
		return this.canSearch() || this.hasKey();
	}

	hasKey(): boolean {
		if (this.settings.apiKey) return true;
		new Notice(t('error.missing-key'));
		if (this.needsWelcome()) void this.navigator.openLibrary();
		else this.navigator.openSettings();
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
		if (this.needsWelcome()) void this.navigator.openLibrary();
	}

	// A command for each saved view, for a shortcut or the command palette
	private viewCommands = new Set<string>();
	private updateViewCommands(): void {
		const names = this.shows('savedViews') ? this.settings.views.map(({ name }) => name) : [];
		for (const name of this.viewCommands) if (!names.includes(name)) this.obsidian.removeCommand(`view-${name}`);
		for (const name of names) if (!this.viewCommands.has(name)) this.obsidian.addCommand({ id: `view-${name}`, name: t('openView', { name }), callback: () => void this.navigator.openView(name) });
		this.viewCommands = new Set(names);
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
	run(action: () => Promise<unknown>): Promise<boolean> {
		return this.track((async () => {
			try {
				await action();
				return true;
			} catch (error) {
				if (!(error instanceof StoppedError)) new Notice(this.describeError(error));
				return false;
			}
		})());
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
		this.dropIfStopped();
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
		await this.pictures.keepBanner({ path: file.path, type, tmdbId: id, banner: '' } as Media);
		const title = toText(properties['Title']);
		const daily: UndoEntry[] = [];
		for (const date of choices.watched) daily.push(...await this.writeDaily({ path: file.path, type, tmdbId: id, title, properties }, date));
		const { vault } = this.app;
		const content = await vault.read(file);
		const step = { kind: 'added' as const, path: file.path, mark: markOf(content), daily: daily.map(packEntry) };
		this.addedNotes.set(file.path, step);
		this.changes.record(t('added', { title }), async () => {
			// Written in since then: it is no longer only a mistake to take back
			if (!this.library.notes.file(file) || markOf(await vault.read(file)) !== step.mark) return false;
			await this.library.notes.trash(file);
			for (const entry of daily) await this.library.notes.restore(entry);
			return true;
		}, { always: true, name: title, path: file.path, steps: [step], undone: t('addUndone', { title }) });
		return title;
	}

	// The note goes where Obsidian puts what is deleted. Undoing writes it again as it was.
	async deleteTitle(media: Media): Promise<void> {
		const file = this.library.notes.file(media);
		if (!file) return;
		const content = await this.app.vault.read(file);
		const { path, stat: { ctime, mtime } } = file;
		await this.library.notes.trash(file);
		this.changes.record(t('deleted', { title: media.title }), () => this.library.notes.bringBack(path, content, { ctime, mtime }), { always: true, name: media.title, path, steps: [{ kind: 'deleted', path, content, ctime, mtime }], undone: t('deleteUndone', { title: media.title }) });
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

	// One change by the user, with a way back
	edit(media: Media, what: string, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), options: EditOptions = {}): Promise<UndoEntry | null> {
		return this.track(this.editNow(media, what, changes, options));
	}

	private async editNow(media: Media, what: string, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), { isQuiet = false, seenOn = () => null, onUndo = () => {} }: EditOptions): Promise<UndoEntry | null> {
		const entry = await this.library.notes.update(media, changes);
		if (!entry) return null;
		const file = this.library.notes.file(media);
		const day = seenOn();
		const daily = day ? await this.writeDaily({ ...media, properties: this.library.notes.frontmatter(media) }, day) : [];
		this.changes.record(`${media.title} · ${what}`, async () => {
			// The note may have been renamed since
			const isDone = await this.library.notes.restore({ ...entry, path: file?.path ?? entry.path });
			if (isDone) for (const line of daily) await this.library.notes.restore(line);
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

	hasExtra(name: SheetExtra): boolean {
		return this.settings.sheetExtras.includes(name);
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
		await this.bulkRunner.exclusive(({ update, isCancelled }) => this.changes.together(count => t('dailyReadAdded', { count }), async () => {
			let done = 0;
			// Oldest first: the rating of a title is the one of its last viewing
			for (const item of [...items].sort((a, b) => a.date.localeCompare(b.date))) {
				if (isCancelled()) break;
				await this.addOneFromDaily(item).catch((error: unknown) => { failed.push({ item: item.media, error }); });
				update(++done, items.length);
			}
			this.bulkRunner.reportFailures(failed);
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
		const known = parseViewings(this.library.notes.frontmatter(media));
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
		if (this.stopped.aborted) return Promise.reject(new StoppedError());
		const read = async () => {
			const file = this.library.notes.file({ path });
			return file ? markOf(await this.app.vault.read(file)) : '';
		};
		const next = this.track(this.writing.then(async () => {
			// Its turn comes after the stop
			this.dropIfStopped();
			const step = this.addedNotes.get(path);
			const isUntouched = step !== undefined && await read() === step.mark;
			const result = await write();
			if (isUntouched) {
				step.mark = await read();
				if (this.shows('history')) await this.history.trim();
			}
			return result;
		}));
		this.writing = next.catch(() => {});
		return next;
	}

	// What a sheet has just read elsewhere, when the note does not say it yet. The answers come one by one: written together, a moment later.
	keepDetails(media: Pick<Media, 'path'>, found: Partial<KeptDetails>): void {
		if (this.stopped.aborted || !this.shows('keepDetails')) return;
		if (!this.toKeep.has(media.path)) {
			const timer = window.setTimeout(() => {
				this.keeping.delete(timer);
			const all = this.toKeep.get(media.path) ?? {};
			this.toKeep.delete(media.path);
			// Deleted or renamed in the meantime
			if (!this.library.at(media.path)) return;
				this.complete(media, () => this.library.notes.update(media, note => keptChanges(note, all), true)).catch(error => console.warn('Seen & Noted: details not kept', error));
			}, 2500);
			this.keeping.add(timer);
		}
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
		const file = this.library.notes.file(media);
		if (!file || media.type !== 'Series') return null;
		return detailsFromNote(media, this.library.notes.frontmatter(media), readEpisodes(await this.app.vault.cachedRead(file)));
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
		const current = this.library.notes.frontmatter(media);
		const changes = Object.fromEntries(Object.entries(showProgress(details)).filter(([name, value]) => toText(current[name]) !== toText(value)));
		if (Object.keys(changes).length > 0) await this.complete(media, () => this.library.notes.update(media, changes, true));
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
		const file = this.library.notes.file(media);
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
			const file = this.library.notes.file(media);
			return file && episodesBlock(await this.app.vault.cachedRead(file)) ? this.library.writeEpisodes(media.path, null) : null;
		});
		if (count !== null) new Notice(count > 0 ? t('refreshed', { count }) : t('refreshNothing'));
	}

	// Between an answer and the note it would change
	dropIfStopped(): void {
		if (this.stopped.aborted) throw new StoppedError();
	}

	// How many notes changed. null: stopped.
	private async eachNote(items: Media[], change: (media: Media) => Promise<unknown>): Promise<number | null> {
		return this.bulkRunner.exclusive(async progress => {
			let count = 0;
			let done = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					if (await change(media)) count++;
				} finally {
					progress.update(++done, items.length);
				}
			}, progress.isCancelled);
			this.bulkRunner.reportFailures(failed);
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
		const changes = await this.refreshedAndKept(media, details);
		this.dropIfStopped();
		let entry = await this.library.notes.update(media, changes, true);
		const block = media.type === 'Series' ? await this.keepEpisodes(media, details, true).catch(error => void console.warn('Seen & Noted: episodes not kept', error)) : null;
		if (block) entry = { ...entry ?? { path: media.path, before: {}, after: {} }, block };
		if (entry) await this.library.notes.saveUndo([entry]);
		return entry;
	}

	// The note was about another film: everything from TMDB changes, what the user wrote stays
	async replaceTitle(media: Media, id: number): Promise<string> {
		if (this.library.find(media.type, id)) throw new UserError(t('error.exists'));
		const details = await this.tmdb.noteDetails(media.type, id);
		const title = detailsTitle(details);
		const oldName = media.tmdbId === null ? '' : this.library.fileName(media.type, media.tmdbId, this.library.notes.frontmatter(media));
		const entry = await this.library.notes.update(media, current => replaceChanges(current, media, details, this.language(), this.settings.country));
		if (!entry) return title;
		// They are the ones of the wrong show
		const block = await this.library.writeEpisodes(media.path, null);
		if (block) entry.block = block;

		const after = this.library.properties().read(entry.after);
		const poster = toText(after['Poster']);
		const pairs: [string, string][] = [[media.poster, poster], [media.trailer, toText(after['trailer'])]];
		entry.links = await this.library.notes.replaceLinks(media.path, pairs.filter(([before, after]) => /^https:/.test(before) && after));
		// Only the names made by the plugin
		const name = media.path.split('/').pop() ?? '';
		const oldNumber = media.tmdbId === null ? null : noteFileName('', media.type, media.tmdbId).slice('Untitled'.length);
		if (oldNumber !== null && (name === `${oldName}.md` || name.endsWith(`${oldNumber}.md`))) {
			const newName = this.library.fileName(media.type, id, tmdbTitle(media.type, details, this.language(), this.settings.country));
			const newPath = `${media.path.slice(0, -name.length)}${newName}.md`;
			if (await this.library.notes.rename(media.path, newPath)) Object.assign(entry, { path: newPath, oldPath: media.path });
		}
		await this.library.notes.saveUndo([entry]);
		if (this.settings.offlinePosters && poster) {
			await this.posters.download({ ...media, path: entry.path, tmdbId: id, poster }).catch(error => console.warn('Seen & Noted: poster not saved', error));
		}
		await this.pictures.keepBanner({ ...media, path: entry.path, tmdbId: id, banner: 'banner' in after ? toText(after['banner']) : media.banner });
		return title;
	}

	async convertNotes(): Promise<number | null> {
		return this.bulkRunner.bulkEntries(this.library.all(), 4, media => this.library.notes.convert(media));
	}

	// Notes made before Seen & Noted kept the country, or by another plugin
	async fillCountries(items: Media[]): Promise<number | null> {
		return this.bulkRunner.bulk(items, 4, async media => {
			const countries = originCountries(await this.tmdb.details(media.type, media.tmdbId ?? 0));
			return countries ? { origin_country: countries } : {};
		});
	}

	async fillAll(items: Media[]): Promise<number | null> {
		return this.bulkRunner.bulk(items, 4, async media => {
			const details = await this.tmdb.noteDetails(media.type, media.tmdbId ?? 0);
			return current => fillGaps(current, media, details, this.language(), this.settings.country);
		});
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
		const count = await this.bulkRunner.bulk(items, 4, async media => this.refreshedAndKept(media, await this.tmdb.noteDetails(media.type, media.tmdbId ?? 0)), entries => this.announceSeasons(entries));
		if (count !== null) new Notice(t('refreshed', { count }));
	}

	// Everything an update would change, even what is usually skipped. Nothing is written. Null: stopped.
	async previewRefresh(items: Media[]): Promise<RefreshPreview[] | null> {
		return this.bulkRunner.exclusive(async progress => {
			const previews: RefreshPreview[] = [];
			let done = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					const preview = this.library.notes.preview(media, this.refreshed(media, await this.tmdb.noteDetails(media.type, media.tmdbId ?? 0), []));
					if (Object.keys(preview.after).length > 0) previews.push({ media, ...preview });
				} finally {
					progress.update(++done, items.length);
				}
			}, progress.isCancelled);
			if (progress.isCancelled()) return null;
			this.bulkRunner.reportFailures(failed);
			return previews.sort((a, b) => a.media.title.localeCompare(b.media.title));
		});
	}

	async applyRefresh(previews: RefreshPreview[]): Promise<void> {
		const chosen = new Map(previews.map(preview => [preview.media, preview]));
		const count = await this.bulkRunner.bulk(Array.from(chosen.keys()), 4, async media => {
			const preview = chosen.get(media);
			return current => preview ? stillWanted(current, preview, this.settings.refreshSkipped) : {};
		}, entries => this.announceSeasons(entries));
		if (count !== null) new Notice(t('refreshed', { count }));
	}

	// Before a journey: what is to watch and what is in progress, as if each sheet had been opened
	async keepSheets(): Promise<void> {
		const items = this.library.all().filter(({ status, tmdbId }) => tmdbId !== null && ['In Progress', 'Watchlist'].includes(status))
			.sort((a, b) => a.status.localeCompare(b.status)).slice(0, this.settings.offlineSize);
		await this.bulkRunner.exclusive(async progress => {
			let count = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					await this.keepSheet(media);
				} finally {
					progress.update(++count, items.length);
				}
			}, progress.isCancelled);
			this.bulkRunner.reportFailures(failed);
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
		const seen = readSeen(this.library.notes.frontmatter(media), seasons);
		const current = seasons.find(({ season, episodes }) => (seen.get(season)?.size ?? 0) < episodes);
		if (current) await this.tmdb.season(details.id, current.season);
		await this.countAired(details);
	}

	// Null when it was stopped: half a list would look complete
	async matchTitles(titles: ImportedTitle[], { skipsListed }: ImportOptions = {}): Promise<MatchResult | null> {
		return this.bulkRunner.exclusive(async progress => {
			const result = await this.matchAll(titles, progress);
			return progress.isCancelled() ? null : skipsListed ? withoutListed(this, result) : result;
		});
	}

	async importTitles(titles: ImportedTitle[], options: ImportOptions = {}): Promise<ImportReport | null> {
		return this.bulkRunner.exclusive(async progress => {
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
		return this.bulkRunner.exclusive(progress => matchElsewhere(this, found, progress));
	}

	async importMatches(found: MatchResult, options: ImportOptions = {}): Promise<ImportReport | null> {
		return this.bulkRunner.exclusive(progress => this.writeImport(found, options, progress));
	}

	private async writeImport(found: MatchResult, options: ImportOptions, progress: Progress): Promise<ImportReport | null> {
		if (!await this.bulkRunner.canBeUndone(this.library.notes.undoFile)) return null;
		const entries: UndoEntry[] = [];
		const created: CreatedNote[] = [];
		try {
			return await writeMatches(this, found, options, progress, entries, created);
		} finally {
			// Even when it stops halfway
			if (!await this.library.notes.saveUndo(entries, created, options.isMore)) this.bulkRunner.sayNoWayBack();
		}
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

	schedule(): Promise<Schedule> {
		return releases(this, () => this.stopped.aborted);
	}

	followedNews(): Promise<FollowedNews> {
		return followedNews(this, () => this.stopped.aborted);
	}

	async undo(): Promise<void> {
		const last = this.changes.last() ?? await this.history.last();
		const bulk = await this.library.notes.bulkDate();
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
		const count = await this.bulkRunner.exclusive(({ update, isCancelled }) => this.library.notes.undo(update, isCancelled));
		if (count !== null) new Notice(count > 0 ? t('undone', { count }) : t('nothingToUndo'));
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
