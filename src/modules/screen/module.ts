import { isStandIn } from './domain/poster';
import { Notice, parseFrontMatterAliases, type Plugin, requestUrl, TFile } from 'obsidian';
import { platformNames } from './domain/names';
import { findBookNote } from './domain/bookNote';
import { useOwnStatuses } from './domain/media';
import { NotedTitles } from './services/noted';
import { defaultLanguage, languageLabel, moodName, nameStatuses, statusLabel, t } from './i18n';
import { useOwnWords } from './domain/search';
import { allMoods, formerNames, isInMood, moodKey } from './domain/moods';
import { ElsewhereClient } from './providers/elsewhere';
import { PersonPages } from './services/personPages';
import { type SheetExtra } from './domain/sheetExtras';
import { History } from './services/history';
import { OfflineSheets } from './services/offline';
import { Library } from './library';
import { DailyReader } from './services/dailyReader';
import { Changes } from './services/changes';
import { starInput } from './ui/stars';
import { Availability } from './services/availability';
import { EpisodePages } from './services/episodePages';
import { Lists } from './services/lists';
import { isObject } from './domain/json';
import type { SentLines } from './domain/exportDiff';
import { JsonFile, type Unreadable } from './services/jsonFile';
import { type MergeLog } from './services/merger';
import { Posters } from './services/posters';
import { followedNews, type FollowedNews } from './services/followed';
import { releases, type Schedule } from './services/schedule';
import { ShowKeeper } from './services/showKeeper';
import { hasFeature, type Feature } from './domain/features';
import { UserError } from '../../core/userError';
import type { SecretStore } from '../../core/settings/secretKeys';
import { MediaModule, type ModuleContext } from '../../core/module';
import { gated, StoppedError } from '../../core/http';
import type { Themes } from '../../core/theme/themes';
import type { SettingGroup } from '../../core/settings/settingGroups';
import { ScreenSettings } from './ui/settingGroups';
import type { SettingsStore } from '../../core/settings/settingsStore';
import { ratingMeaning, useScale } from './domain/rating';
import type { SeenAndNotedSettings } from './settings';
import { JellyfinClient, JellyfinError } from './providers/jellyfin';
import { AutoSync } from './services/autoSync';
import { MAL_PROTOCOL, MalClient } from './providers/mal';
import { Sender } from './services/sender';
import { SimklClient } from './providers/simkl';
import { TraktClient } from './providers/trakt';
import { PlayerError } from './providers/pairing';
import { NuvioClient } from './providers/nuvio';
import { StremioClient } from './providers/stremio';
import { CinemetaClient } from './providers/cinemeta';
import { OmdbClient, OmdbError } from './providers/omdb';
import { DogDieClient, DogDieError } from './providers/dogDie';
import { SensCritiqueClient, SensCritiqueError } from './providers/sensCritique';
import { WikidataClient } from './providers/wikidata';
import { WikiquoteClient, WikiquoteError } from './providers/wikiquote';
import { AnilistClient } from './providers/anilist';
import { AnimeListClient } from './providers/animeList';
import { TvdbClient, TvdbError } from './providers/tvdb';
import type { SearchResult } from './domain/searchResult';
import { TmdbClient, TmdbError } from './providers/tmdb';
import { AddModal } from './ui/addModal';
import { Suggestions } from './services/suggestions';
import { Friends } from './services/friends';
import { SideView, SIDE_VIEW } from './ui/sideView';
import { LibraryView } from './ui/view';
import { VIEW_TYPE } from './viewTypes';
import { WarningVotes } from './services/warningVotes';
import { BulkRunner } from './services/bulkRunner';
import { Accounts } from './services/accounts';
import { Navigator } from './ui/navigator';
import { DailyChecks } from './services/dailyChecks';
import { Pictures } from './services/pictures';
import { UserFields } from './services/userFields';
import { Completion } from './services/completion';
import { TitleDetails } from './services/titleDetails';
import { Updates } from './services/updates';
import { Titles } from './services/titles';
import { EpisodeTracking } from './services/episodeTracking';
import { Commands } from './commands';
import { Imports } from './services/imports';
import { Undoing } from './services/undoing';
import { connectSites } from './sites';
import { Company } from './services/company';
import { cleanLists, SettingsCopy } from './services/settingsCopy';
import { watchVault } from './watch';
export class ScreenModule extends MediaModule {
	private readonly store: SettingsStore<SeenAndNotedSettings>;
	private readonly folder: string;
	readonly themes: Themes;
	private readonly screens = new ScreenSettings(this);
	// The bases that are open, with their posters
	readonly posterViews = new Set<{ leave(): void }>();
	readonly completion = new Completion(this);
	readonly details = new TitleDetails(this);
	readonly updates = new Updates(this);
	readonly titles = new Titles(this);
	readonly episodes = new EpisodeTracking(this);
	readonly imports = new Imports(this);
	readonly undoing = new Undoing(this);
	readonly company = new Company(this);
	readonly settingsCopy = new SettingsCopy(this);
	readonly warningVotes = new WarningVotes(this);
	readonly bulkRunner = new BulkRunner(this);
	readonly accounts = new Accounts(this);
	readonly navigator = new Navigator(this);
	readonly dailyChecks = new DailyChecks(this);
	readonly pictures = new Pictures(this);
	readonly userFields = new UserFields(this);
	private commands!: Commands;
	library!: Library;
	posters!: Posters;
	tmdb!: TmdbClient;
	elsewhere!: ElsewhereClient;
	availability!: Availability;
	lists!: Lists;
	friends!: Friends;
	readonly noted = new NotedTitles(this);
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

	// Obsidian closed while it was writing them
	async repairNotes(): Promise<void> {
		const paths = await this.library.notes.recover();
		if (paths.length > 0) this.keep(new Notice(t('notesRepaired', { count: paths.length, titles: paths.map(path => path.replace(/^.*\/|\.md$/g, '')).join(', ') }), 20_000));
	}

	protected start(): void {
		cleanLists(this.settings);
		const { folder } = this;
		this.commands = new Commands(this, this.obsidian);
		this.changes = new Changes(this, (holder, onChange) => starInput(holder, this, null, onChange));
		this.sent = this.file('exports');
		this.mergeLog = this.file<MergeLog>('merge', value => isObject(value) && Number(value['at']) > 0 && Array.isArray(value['removed']) && Array.isArray(value['changed'])).withSpare();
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
		connectSites(this, (name, isValid) => this.file(name, isValid));
		useOwnStatuses(() => this.settings.ownStatuses);
		nameStatuses(() => this.settings.statusNames);
		useScale(() => this.settings.ratingScale);
		useOwnWords(() => {
			const moods = allMoods(this.settings.moods);
			return { statusName: statusLabel, fields: this.settings.ownFields, criteria: this.settings.criteria, moods: media => moods.filter(mood => isInMood(mood, media)).flatMap(mood => [moodName(mood), moodKey(mood), ...formerNames(mood)]) };
		});
		this.suggestions = new Suggestions(this);
		this.daily = new DailyReader(this);
		this.register(() => this.daily.stop());
		this.sender = new Sender(this, this.file('accounts'));
		this.registerEvent(this.library.on('changed', () => this.sender.onChange()));
		this.register(() => this.sender.stop());
		this.obsidian.registerObsidianProtocolHandler(MAL_PROTOCOL, values => { this.mal.receive(values); });
		this.autoSync = new AutoSync(this, this.file('sync'));

		this.obsidian.registerView(VIEW_TYPE, leaf => new LibraryView(leaf, this));
		this.obsidian.registerView(SIDE_VIEW, leaf => new SideView(leaf, this));
		this.commands.add();

		watchVault(this);
	}

	// Read again from data.json: the screens follow
	onSettingsReplaced(): void {
		cleanLists(this.settings);
		this.commands.updateViews();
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

	secrets(): SecretStore | null {
		return this.store.secrets();
	}

	moveKeys(isSecret: boolean): Promise<void> {
		return this.store.moveKeys(isSecret);
	}

	async saveSettings(): Promise<void> {
		await this.store.write();
		// Turned off meanwhile: its commands are gone
		if (this.stopped.aborted) return;
		this.commands.updateViews();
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

	// The lines already sent to other sites
	sent!: JsonFile<SentLines>;
	mergeLog!: JsonFile<MergeLog>;

	// Titles can be looked for, with or without a key
	canSearch(): boolean {
		return this.settings.apiKey !== '' || this.shows('keyless');
	}

	private languageNotice: Notice | null = null;
	// The language before the changes that were not followed by an update
	private languageBefore: string | null = null;

	// The titles already there stay in the other language until they are updated: nothing is asked to TMDB without a yes
	async chooseLanguage(code: string): Promise<void> {
		const before = this.languageBefore ?? this.language();
		this.settings.language = code;
		this.languageNotice?.hide();
		this.languageNotice = null;
		this.languageBefore = this.language() === before ? null : before;
		await this.saveSettings();
		// Another one was chosen meanwhile
		if (this.settings.language !== code) return;
		const count = this.library.all().filter(({ tmdbId }) => tmdbId !== null).length;
		if (this.languageBefore === null || count === 0 || !this.settings.apiKey) return;
		const notice = this.languageNotice = this.keep(new Notice(createFragment(fragment => {
			fragment.append(t('languageChanged', { language: languageLabel(this.language()), count }));
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('refresh'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				this.languageBefore = null;
				void this.answerLanguage();
				this.navigator.openRefresh();
			});
		}), 30_000));
	}

	// The line above the library is not shown again for this language
	async answerLanguage(): Promise<void> {
		this.settings.answeredLanguage = this.language().slice(0, 2);
		await this.saveSettings();
	}

	// The titles added before there was a key: TMDB has their picture and the rest in the language of the user
	offerCompletion(): void {
		const waiting = this.library.all().filter(({ poster, tmdbId }) => tmdbId !== null && isStandIn(poster));
		if (waiting.length === 0) return;
		const notice = this.keep(new Notice(createFragment(fragment => {
			fragment.append(t('keylessComplete', { count: waiting.length }));
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('keylessCompleteYes'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				void this.updates.refreshAll(waiting);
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

	hasExtra(name: SheetExtra): boolean {
		return this.settings.sheetExtras.includes(name);
	}

	pickTitle(onPick: (id: number, title: SearchResult) => void): void {
		if (this.hasCatalog()) new AddModal(this, '', { type: null, acceptsKnown: true, onPick }).open();
	}

	// Between an answer and the note it would change
	dropIfStopped(): void {
		if (this.stopped.aborted) throw new StoppedError();
	}

	schedule(): Promise<Schedule> {
		return releases(this, () => this.stopped.aborted);
	}

	followedNews(): Promise<FollowedNews> {
		return followedNews(this, () => this.stopped.aborted);
	}

	// Settings of the plugin this one replaces, when it is installed in the same vault
	ratingMeaning(rating: number): string {
		return ratingMeaning(rating, this.settings.ratingMeanings, value => t(`meaning.${value}`));
	}

}
