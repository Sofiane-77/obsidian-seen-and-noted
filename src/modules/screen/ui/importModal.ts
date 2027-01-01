import { ModuleModal } from '../../../core/modal';
import { Platform, setIcon, Setting, type ButtonComponent } from 'obsidian';
import { mediaKey } from '../domain/media';
import { readImport, withMarkedDate, type ImportOptions } from '../domain/imports';
import { EXTRAS, type ImportedTitle, type TextFile } from '../domain/importedTitle';
import { OWN_EXPORT, WITH_TOOL, type Site } from '../domain/sites';
import { readJellyfin, type JellyfinLibrary } from '../domain/jellyfin';
import type { Thumb, ThumbValues } from '../domain/netflix';
import { failedTitles } from '../domain/failures';
import { setInterest } from '../domain/features';
import { formatNumber, formatRating, t } from '../i18n';
import type { Found } from '../domain/elsewhere';
import { canBeElsewhere, searchesElsewhere } from '../services/elsewhereMatch';
import { nameOf, pickFor, type ImportReport, type Match, type MatchResult } from '../services/importer';
import type { SearchResult } from '../domain/searchResult';
import { readPluginFile, type PluginSource } from '../domain/pluginImports';
import { JellyfinError } from '../providers/jellyfin';
import type { ScreenModule } from '../module';
import { PlayerError } from '../providers/pairing';
import { readUsername } from '../providers/sensCritique';
import { findPluginSources } from '../services/pluginSources';
import { isMalXml } from '../domain/anime';
import { gunzip, readZip } from '../services/zip';
import { UserError } from '../../../core/userError';
import { AddModal } from './addModal';
import { FieldsModal } from './fieldsModal';
import { buttonLine } from './components';
import { findNewLists, findQuestions, readNotes, renderQuestions, renderReview, type Choices, type Known, type Question } from './importReview';
import { renderLogin } from './jellyfinLogin';
import { renderCodeLogin, type Player } from './codeLogin';
import { COLUMN_CHOICES, isOtherMedia, type ColumnChoice, type TableColumn } from '../domain/table';
import { readWorkbook, WORKBOOK_PARTS } from '../domain/workbook';
import { isAccount, SERVICES, type Service } from '../services/autoSync';
import { OPENED_MINUTES, readPlayer, wasOpened, wasSeen, type PlayerTitle } from '../domain/player';

const EXCEL = /\.(xlsx|xlsm|xls|xlsb)$/i;

// A sheet of an Excel file. The user chooses the ones to read.
interface ImportedFile extends TextFile { sheet?: { name: string; count: number; isRead: boolean } }

async function readExcel(file: File): Promise<ImportedFile[]> {
	const base = file.name.replace(/\.\w+$/, '');
	const sheets = await file.arrayBuffer().then(buffer => readZip(buffer, WORKBOOK_PARTS)).then(readWorkbook).catch(() => { throw new UserError(t('excelUnreadable', { name: file.name })); });
	if (sheets.length === 0) throw new UserError(t('excelEmpty', { name: file.name }));
	// "To watch" says what its titles are, "Sheet1" says nothing: the name of the file does
	const nameOfSheet = (name: string) => sheets.length === 1 || /^\p{L}+ ?\d+$/u.test(name) ? base : name;
	return sheets.map(({ name, csv, count, isGuess }) => {
		const text = { name: `${nameOfSheet(name).replace(/\//g, '-')}.csv`, text: csv };
		// The other sheets are often totals or notes
		const isRead = sheets.length === 1 || (!isGuess && !isOtherMedia(name) && readImport([text]).titles.length > 0);
		return { ...text, sheet: { name, count, isRead } };
	});
}

// The folder tells a file of a zip from a file chosen by the user
async function readFiles(files: File[]): Promise<ImportedFile[]> {
	const contents = await Promise.all(files.map(async file => EXCEL.test(file.name) ? readExcel(file) : /\.zip$/i.test(file.name)
		? (await readZip(await file.arrayBuffer())).map(({ name, text }) => ({ name: `zip/${name}`, text }))
		: /\.gz$/i.test(file.name) ? [{ name: file.name.replace(/\.gz$/i, ''), text: await gunzip(file) }]
		: [{ name: file.name, text: await file.text() }]));
	return contents.flat();
}

// Counted when the lines of the file do not say it
type Unsure = 'seen' | 'watchlist';

const NO_CHOICE: { usesMarkedDate: boolean; writesComments: boolean; addsListed: boolean | null } = { usesMarkedDate: false, writesComments: false, addsListed: null };
const STEPS = ['source', 'found', 'titles', 'done'] as const;
type Step = typeof STEPS[number];
// Chosen on TMDB, or on another site when TMDB does not have it
type Picked = Pick<SearchResult, 'type' | 'id' | 'title' | 'year'> & { elsewhere?: Found };
const bothWays = (onPick: (result: Picked) => void) => ({
	onPick: (_: number, result: SearchResult) => onPick(result),
	onElsewhere: (elsewhere: Found) => onPick({ type: elsewhere.type, id: 0, title: elsewhere.title, year: elsewhere.year, elsewhere }),
});

const joined = (first: ImportReport, more: ImportReport): ImportReport => ({
	...first, created: first.created + more.created, updated: first.updated + more.updated, same: first.same + more.same,
	failed: [...first.failed, ...more.failed], lostEpisodes: [...first.lostEpisodes, ...more.lostEpisodes],
});

const titleOf = (title: ImportedTitle) => title.year ? `${nameOf(title)} (${title.year})` : nameOf(title);
// Chosen in the menu for a table that comes from no site
const TABLE = 'table';
const NOTHING_KNOWN: Known = { texts: new Map(), newLists: new Set() };

export class ImportModal extends ModuleModal {
	// A second file dropped while the first is still being read
	private reading = 0;
	private areColumnsOpen = false;
	private step: Step | null = null;
	// Chosen in the menu, still there after a step back
	private site = '';
	// The other plugin being imported
	private source = '';
	// Kept when the window is drawn again. addsListed: null until the user says it.
	private choices = NO_CHOICE;

	// news: what was found on a service, to review at once
	// from: the plugin whose titles are wanted, to skip the first screen
	constructor(private readonly plugin: ScreenModule, private readonly news: { found: MatchResult; name: string } | null = null, private readonly from: string | null = null) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClasses(['seen-and-noted-modal', 'seen-and-noted-import']);
		this.setTitle(this.news ? t('syncTitle', { name: this.news.name }) : t('importTitle'));
		if (this.news) this.renderReview(this.news.found, false, NOTHING_KNOWN, null);
		else if (this.from) void this.openSource(this.from);
		else this.renderStart();
	}

	// Read again: the other plugin may have changed since
	private async openSource(name: string): Promise<void> {
		const reading = this.reading;
		let source: PluginSource | undefined;
		await this.plugin.run(async () => { source = (await findPluginSources(this.plugin)).find(found => found.name === name); });
		if (reading !== this.reading) return;
		if (source) this.renderSource(source, source.scale);
		else this.renderStart();
	}

	onClose(): void {
		this.reading++;
		this.contentEl.empty();
	}

	// The place where the user is. A window that only reviews what is new has a single step.
	private show(step: Step): HTMLElement {
		const { contentEl } = this;
		const isNew = step !== this.step;
		this.step = step;
		contentEl.empty();
		if (!this.news) {
			const steps = contentEl.createEl('ol', { cls: 'seen-and-noted-steps' });
			const current = STEPS.indexOf(step);
			STEPS.forEach((name, i) => {
				const item = steps.createEl('li', { cls: i === current ? 'is-current' : i < current ? 'is-done' : '', attr: i === current ? { 'aria-current': 'step' } : {} });
				const mark = item.createSpan({ cls: 'seen-and-noted-step-mark', attr: { 'aria-hidden': 'true' } });
				if (i < current) setIcon(mark, 'check');
				else mark.setText(String(i + 1));
				item.createSpan({ text: t(`importStep.${name}`) });
			});
		}
		if (isNew) for (const element of this.scrollers()) element.scrollTop = 0;
		return contentEl;
	}

	// The whole window on a computer, its content on a phone
	private scrollers(): HTMLElement[] {
		return [this.contentEl, this.modalEl];
	}

	private renderStart(): void {
		const contentEl = this.show('source');
		this.source = '';
		this.choices = NO_CHOICE;
		// Read from an account: there is no file to drop
		const own: Partial<Record<typeof OWN_EXPORT[number]['id'], (parent: HTMLElement, site: Site) => void>> = {
			senscritique: (parent, site) => this.renderSensCritique(parent, site),
			stremio: parent => this.renderPlayer(parent, 'stremio'), nuvio: parent => this.renderPlayer(parent, 'nuvio'), jellyfin: parent => this.renderJellyfin(parent),
		};
		const sites = OWN_EXPORT.filter(({ id }) => !(id in own) || !(id in SERVICES) || this.plugin.shows(id as Service));
		contentEl.createEl('h4', { text: t('importWhere') });
		const select = contentEl.createEl('select', { cls: 'dropdown seen-and-noted-site', attr: { 'aria-label': t('importWhere') } });
		select.createEl('option', { value: '', text: t('importChoose') });
		const group = (label: string, options: readonly { id: string; name: string }[]) => {
			const parent = select.createEl('optgroup', { attr: { label } });
			options.forEach(({ id, name }) => parent.createEl('option', { value: id, text: name }));
		};
		group(t('importByFile'), sites.filter(({ id }) => !own[id]));
		group(t('importByAccount'), sites.filter(({ id }) => own[id]));
		group(t('importByTool'), WITH_TOOL);
		group(t('importByTable'), [{ id: TABLE, name: t('importTable') }]);

		const help = contentEl.createDiv({ cls: 'seen-and-noted-site-help', attr: { 'aria-live': 'polite' } });
		const drop = this.renderDrop(contentEl);
		const showSite = () => {
			this.site = select.value;
			help.empty();
			const site: Site | undefined = sites.find(({ id }) => id === this.site) ?? WITH_TOOL.find(({ id }) => id === this.site);
			const render = site && own[site.id as keyof typeof own];
			drop.toggleClass('is-hidden', render !== undefined);
			if (this.site === TABLE) help.createEl('p', { text: t('importOwnTable') });
			if (!site) return;
			const accounts = { trakt: 'trakt', simkl: 'simkl', myanimelist: 'mal', anilist: 'anilist' } as const;
			const account = accounts[site.id as keyof typeof accounts];
			const hasAccount = Boolean(account) && this.plugin.shows(account);
			// No export of its own: the account first, the tool of someone else after
			if (hasAccount && WITH_TOOL.includes(site)) {
				this.renderPlayer(help.createDiv(), account);
				const tool = help.createEl('details', { cls: 'seen-and-noted-direct' });
				tool.createEl('summary', { text: t('importWithTool') });
				tool.createEl('p', { text: t('importHelpTool', { name: site.name }) });
				tool.createEl('p').createEl('a', { text: t('openPage', { name: new URL(site.url).hostname }), href: site.url });
				return;
			}
			help.createEl('p', { text: WITH_TOOL.includes(site) ? t('importHelpTool', { name: site.name }) : t(`importHelp.${site.id as typeof OWN_EXPORT[number]['id']}`) });
			if (render) return render(help, site);
			if (site.url) help.createEl('p').createEl('a', { text: t('openPage', { name: new URL(site.url).hostname.replace(/^www\./, '') }), href: site.url });
			if (site.more) help.createEl('p').createEl('a', { text: t('openAllData'), href: site.more });
			// Or without a file
			if (hasAccount) {
				const direct = help.createEl('details', { cls: 'seen-and-noted-direct' });
				direct.createEl('summary', { text: t('importFromAccount', { name: site.name }) });
				const place = direct.createDiv();
				direct.addEventListener('toggle', () => { place.empty(); if (direct.open) this.renderPlayer(place, account); });
			}
		};
		select.addEventListener('change', () => {
			// What was being read is no longer wanted
			this.reading++;
			showSite();
		});
		// Back from the next step
		select.value = this.site;
		if (this.site) showSite();

		const plugins = contentEl.createDiv();
		void this.plugin.run(async () => this.renderPlugins(plugins, await findPluginSources(this.plugin)));
	}

	private renderDrop(parent: HTMLElement): HTMLElement {
		const drop = parent.createEl('label', { cls: 'seen-and-noted-drop' });
		setIcon(drop.createSpan({ cls: 'seen-and-noted-drop-icon' }), 'file-up');
		drop.createEl('strong', { text: t(Platform.isMobile ? 'touchFiles' : 'dropFiles') });
		drop.createSpan({ cls: 'seen-and-noted-muted', text: t('dropFilesHelp') });
		const input = drop.createEl('input', { type: 'file', attr: { multiple: true, accept: '.zip,.xlsx,.xlsm,.csv,.json,.txt,.tsv,.xml,.gz,.bak', 'aria-label': t('chooseFiles') } });
		input.addEventListener('change', () => this.receive(Array.from(input.files ?? [])));
		drop.addEventListener('dragover', event => { event.preventDefault(); drop.addClass('is-over'); });
		drop.addEventListener('dragleave', () => drop.removeClass('is-over'));
		drop.addEventListener('drop', event => {
			event.preventDefault();
			drop.removeClass('is-over');
			this.receive(Array.from(event.dataTransfer?.files ?? []));
		});
		return drop;
	}

	private renderSensCritique(parent: HTMLElement, site: Site): void {
		const form = parent.createEl('form', { cls: 'seen-and-noted-account' });
		const input = form.createEl('input', { type: 'text', attr: { placeholder: t('sensCritiqueName'), 'aria-label': t('sensCritiqueName'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' } });
		const button = form.createEl('button', { cls: 'mod-cta', text: t('sensCritiqueRead'), attr: { type: 'submit' } });
		const status = parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('sensCritiqueHelp') });
		parent.createEl('a', { text: t('sensCritiqueTool'), href: site.url });
		form.addEventListener('submit', event => {
			event.preventDefault();
			const username = readUsername(input.value);
			if (!username || button.disabled) return input.focus();
			const reading = ++this.reading;
			const isCancelled = () => reading !== this.reading;
			button.disabled = true;
			status.setText(t('sensCritiqueReading'));
			void this.plugin.run(async () => {
				try {
					const titles = await this.plugin.sensCritique.collection(username, { isCancelled, onProgress: (done, total) => status.setText(t('sensCritiqueProgress', { done, total })) });
					if (titles && !isCancelled()) this.renderFound(titles, () => {});
				} catch (error) {
					if (!isCancelled()) throw error;
				} finally {
					button.disabled = false;
					status.setText(t('sensCritiqueHelp'));
				}
			});
		});
		input.focus();
	}

	private renderJellyfin(parent: HTMLElement): void {
		const { jellyfin } = this.plugin.settings;
		const place = parent.createDiv();
		const login = (message = '') => {
			place.empty();
			renderLogin(place, this.plugin, () => { place.empty(); this.renderJellyfin(place); }, message);
		};
		if (!jellyfin || !this.plugin.jellyfin.isConnected()) return login();
		place.createEl('p', { cls: 'seen-and-noted-muted', text: t('jellyfinConnected', { server: jellyfin.serverName, name: jellyfin.userName }) });
		const button = place.createEl('button', { cls: 'mod-cta', text: t('jellyfinRead'), attr: { type: 'button' } });
		const status = place.createEl('p', { cls: 'seen-and-noted-muted', attr: { role: 'status' } });
		button.addEventListener('click', () => {
			const reading = ++this.reading;
			const isCancelled = () => reading !== this.reading;
			button.disabled = true;
			status.setText(t('jellyfinReading'));
			void (async () => {
				try {
					const library = await this.plugin.jellyfin.library({ isCancelled, onProgress: (done, total) => status.setText(t('sensCritiqueProgress', { done, total })) });
					if (library && !isCancelled()) this.renderLibrary(library, this.plugin.settings.addUnseen.jellyfin === true, false);
				} catch (error) {
					if (isCancelled()) return;
					if (error instanceof JellyfinError && error.code === 'expired') return login(t('connectAgain', { name: SERVICES.jellyfin }));
					status.setText(this.plugin.describeError(error));
				} finally {
					button.disabled = false;
				}
			})();
		});
		button.focus();
	}

	private renderLibrary(library: JellyfinLibrary, withUnseen: boolean, withFavorites: boolean): void {
		const read = (unseen: boolean, favorites: boolean) => readJellyfin(library, { withUnseen: unseen, favorites: favorites ? t('jellyfinFavorites') : '', language: this.plugin.language() });
		const titles = read(withUnseen, withFavorites);
		const unseen = read(true, false).length - read(false, false).length;
		const favorites = read(withUnseen, true).filter(({ lists }) => lists.length > 0).length;
		this.renderFound(titles, parent => {
			const ticked = titles.filter(({ type, isWatched, viewings }) => type === 'Movie' && isWatched && viewings.length === 0).length;
			if (ticked > 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('jellyfinTicked', { count: ticked }) });
			if (unseen > 0) {
				new Setting(parent).setName(t('jellyfinUnseen', { count: unseen })).setDesc(t('jellyfinUnseenDescription'))
					.addToggle(toggle => toggle.setValue(withUnseen).onChange(value => { this.keepUnseen('jellyfin', value); this.renderLibrary(library, value, withFavorites); }));
			}
			if (favorites > 0 && this.plugin.shows('lists')) {
				new Setting(parent).setName(t('jellyfinFavoritesName', { count: favorites })).setDesc(t('jellyfinFavoritesDescription', { name: t('jellyfinFavorites') }))
					.addToggle(toggle => toggle.setValue(withFavorites).onChange(value => this.renderLibrary(library, withUnseen, value)));
			}
		});
	}

	// The daily check reads with the same choices
	private keepUnseen(service: Service, value: boolean): void {
		const { settings } = this.plugin;
		settings.addUnseen = { ...settings.addUnseen, [service]: value };
		void this.plugin.keepSettings();
	}

	private renderPlayer(parent: HTMLElement, player: Player): void {
		const { plugin } = this;
		const name = SERVICES[player];
		const place = parent.createDiv();
		const login = (message = '') => renderCodeLogin(place, plugin, player, () => { place.empty(); this.renderPlayer(place, player); }, message);
		if (!plugin[player].isConnected()) return login();
		place.createEl('p', { cls: 'seen-and-noted-muted', text: t('playerConnected', { name }) });
		const { nuvio } = plugin.settings;
		if (player === 'nuvio' && nuvio && nuvio.profiles.length > 1) {
			new Setting(place).setName(t('playerProfile')).addDropdown(dropdown => {
				nuvio.profiles.forEach(({ index, name }) => { dropdown.addOption(String(index), name || String(index)); });
				dropdown.setValue(String(nuvio.profile)).onChange(value => { nuvio.profile = Number(value); void plugin.keepSettings(); void plugin.autoSync.forget('nuvio'); });
			});
		}
		const button = place.createEl('button', { cls: 'mod-cta', text: t('jellyfinRead'), attr: { type: 'button' } });
		const status = place.createEl('p', { cls: 'seen-and-noted-muted', attr: { role: 'status' } });
		button.addEventListener('click', () => {
			const reading = ++this.reading;
			const isCancelled = () => reading !== this.reading;
			const options = { isCancelled, onProgress: (done: number, total: number) => status.setText(t('sensCritiqueProgress', { done, total })) };
			button.disabled = true;
			status.setText(t('jellyfinReading'));
			void (async () => {
				try {
					if (isAccount(player)) {
						const reading = await plugin[player].library(options);
						if (reading && !isCancelled()) this.renderFound(reading.titles, () => {});
						return;
					}
					const titles = player === 'stremio' ? (await plugin.stremio.library(options))?.titles : await plugin.nuvio.library(options);
					if (titles && !isCancelled()) this.renderPlayed(titles, player);
				} catch (error) {
					if (isCancelled()) return;
					if (error instanceof PlayerError && error.code === 'expired') return login(t('connectAgain', { name }));
					status.setText(plugin.describeError(error));
				} finally {
					button.disabled = false;
				}
			})();
		});
		button.focus();
	}

	private renderPlayed(played: PlayerTitle[], player: 'stremio' | 'nuvio'): void {
		const { settings } = this.plugin;
		const name = SERVICES[player];
		const withUnseen = settings.addUnseen[player] !== false;
		const minutes = settings.openedMinutes;
		const read = (withUnseen: boolean) => readPlayer(played, { withUnseen, minutes, language: this.plugin.language() });
		const titles = read(withUnseen);
		const unseen = read(true).length - read(false).length;
		const opened = played.filter(title => wasOpened(title, minutes)).length;
		const undated = titles.filter(({ type, isWatched, viewings }) => type === 'Movie' && isWatched && viewings.length === 0).length;
		const unreadable = played.filter(title => title.isUnreadable || (title.type === 'Series' && title.isSeen && title.episodes.length === 0)).map(({ title }) => title);
		this.renderFound(titles, parent => {
			if (undated > 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('playerUndated', { count: undated }) });
			if (unreadable.length > 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('playerUnreadable', { count: unreadable.length, name, titles: unreadable.slice(0, 5).join(', ') + (unreadable.length > 5 ? '…' : '') }) });
			if (player === 'stremio' && played.some(title => title.type === 'Series' && wasSeen(title))) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('stremioDates') });
			if (played.some(title => wasOpened(title, Math.max(...OPENED_MINUTES)))) {
				new Setting(parent).setName(t('openedMinutes')).setDesc(minutes > 0 ? t('openedLeft', { count: opened }) : t('openedKept')).addDropdown(dropdown => {
					OPENED_MINUTES.forEach(value => { dropdown.addOption(String(value), value === 0 ? t('openedNone') : t('openedOption', { minutes: value })); });
					dropdown.setValue(String(minutes)).onChange(value => { settings.openedMinutes = Number(value); void this.plugin.keepSettings(); this.renderPlayed(played, player); });
				});
			}
			if (unseen > 0) {
				new Setting(parent).setName(t('jellyfinUnseen', { count: unseen })).setDesc(t('jellyfinUnseenDescription'))
					.addToggle(toggle => toggle.setValue(withUnseen).onChange(value => { this.keepUnseen(player, value); this.renderPlayed(played, player); }));
			}
		});
	}

	private receive(files: File[]): void {
		if (files.length === 0) return;
		const reading = ++this.reading;
		void this.plugin.run(async () => {
			const texts = await readFiles(files);
			if (reading !== this.reading) return;
			const source = texts.map(({ name, text }) => /\.json$/i.test(name) ? readPluginFile(text) : null).find(source => source !== null);
			if (source) return this.renderSource(source, source.scale);
			this.areColumnsOpen = false;
			const animeList = texts.some(({ text }) => isMalXml(text)) ? await this.plugin.animeList.load() : undefined;
			if (reading === this.reading) this.renderFiles(texts, { animeList }, 'seen');
		});
	}

	private renderPlugins(parent: HTMLElement, sources: PluginSource[]): void {
		if (sources.length === 0) return;
		parent.createEl('h4', { text: t('importPlugins') });
		const list = parent.createDiv({ cls: 'seen-and-noted-sources' });
		for (const source of sources) {
			const button = list.createEl('button', { attr: { type: 'button' } });
			button.createSpan({ text: source.name });
			button.createSpan({ cls: 'seen-and-noted-muted', text: t('count', { count: source.count }) });
			setIcon(button.createSpan({ cls: 'seen-and-noted-source-arrow' }), 'chevron-right');
			button.addEventListener('click', () => this.renderSource(source, source.scale));
		}
	}

	private renderFiles(files: ImportedFile[], options: ImportOptions, unsure: Unsure): void {
		const sheets = files.flatMap(({ sheet }) => sheet ?? []);
		const { titles, ignored, guessedScale, profiles, thumbs, columns, averaged, owned } = readImport(files.filter(({ sheet }) => sheet?.isRead !== false), options);
		// Without titles, the user can still say which column has them
		const isLost = titles.length === 0 && profiles.length < 2 && owned === 0;
		if (isLost && columns.length === 0 && sheets.length < 2) throw new UserError(t('importUnreadable'));
		const again = (changes: ImportOptions) => this.renderFiles(files, { ...options, ...changes }, unsure);
		const count = titles.filter(({ isUnsure }) => isUnsure).length;
		// The files of a zip that are not about films are not worth a word
		const refused = ignored.filter(name => !name.startsWith('zip/')).map(name => files.find(file => file.name === name)?.sheet?.name ?? name);
		this.renderFound(titles.map(title => title.isUnsure && unsure === 'watchlist' ? { ...title, isWatched: false, markedOn: null } : title), parent => {
			if (sheets.length > 1) this.addSheets(parent, sheets, () => this.renderFiles(files, options, unsure));
			if (isLost) parent.createEl('p', { text: t(columns.length > 0 ? 'columnsNoTitle' : 'sheetsNoTitle') });
			else if (refused.length > 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('importIgnored', { names: refused.join(', ') }) });
			if (columns.length > 0) this.addColumns(parent, columns, isLost, (name, field) => again({ columns: { ...options.columns, [name]: field } }));
			if (profiles.length > 1) {
				new Setting(parent).setName(t('importProfile')).setDesc(t('importProfileDescription')).addDropdown(dropdown => {
					dropdown.addOption('', t('importProfileAll'));
					profiles.forEach(name => { dropdown.addOption(name, name); });
					dropdown.setValue(options.profile ?? '').onChange(value => again({ profile: value || undefined }));
				});
			}
			if (thumbs.length > 0) this.addThumbs(parent, thumbs, options.thumbs ?? {}, values => again({ thumbs: values }));
			if (averaged > 0) {
				new Setting(parent).setName(t('importAverage', { count: averaged })).setDesc(t('importAverageDescription'))
					.addToggle(toggle => toggle.setValue(options.ratesShow !== false).onChange(ratesShow => again({ ratesShow })));
			}
			if (owned > 0) {
				new Setting(parent).setName(t('importOwned', { count: owned })).setDesc(t('importOwnedDescription'))
					.addToggle(toggle => toggle.setValue(options.listsOwned !== false).onChange(listsOwned => again({ listsOwned })));
			}
			if (count > 0) {
				new Setting(parent).setName(t('importUnsure', { count })).setDesc(t('importUnsureDescription')).addDropdown(dropdown => dropdown
					.addOption('seen', t('importUnsureSeen')).addOption('watchlist', t('importUnsureWatchlist'))
					.setValue(unsure).onChange(value => this.renderFiles(files, options, value as Unsure)));
			}
			if (guessedScale !== null) this.addScale(parent, t('importFileScale'), options.scale ?? guessedScale, scale => again({ scale }));
		}, columns.filter(({ isKept }) => isKept).map(({ name }) => name));
	}

	private addSheets(parent: HTMLElement, sheets: NonNullable<ImportedFile['sheet']>[], onChange: () => void): void {
		parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('sheetsHelp') });
		const chips = parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-sheets', attr: { role: 'group', 'aria-label': t('sheetsHelp') } });
		sheets.forEach((sheet, i) => {
			const button = chips.createEl('button', { cls: sheet.isRead ? 'is-active' : '', text: `${sheet.name} · ${t('sheetLines', { count: sheet.count })}`, attr: { type: 'button', 'aria-pressed': String(sheet.isRead) } });
			button.addEventListener('click', () => {
				sheet.isRead = !sheet.isRead;
				onChange();
				// The window was drawn again
				this.contentEl.querySelectorAll<HTMLElement>('.seen-and-noted-sheets button')[i]?.focus();
			});
		});
	}

	private addColumns(parent: HTMLElement, columns: TableColumn[], isOpen: boolean, onChange: (name: string, field: ColumnChoice | '') => void): void {
		const { keepsImported } = this.plugin.settings;
		const unread = columns.filter(({ field, isKept }) => !field && (isKept || !keepsImported)).map(({ name }) => name);
		const details = parent.createEl('details', { cls: 'seen-and-noted-file-columns', attr: isOpen || this.areColumnsOpen ? { open: '' } : {} });
		details.addEventListener('toggle', () => this.areColumnsOpen = details.open);
		details.createEl('summary', { text: unread.length > 0 ? t(keepsImported ? 'columnsKept' : 'columnsUnread', { count: unread.length, names: unread.slice(0, 5).join(', ') + (unread.length > 5 ? '…' : '') }) : t('columnsRead') });
		details.createEl('p', { cls: 'seen-and-noted-muted', text: t('columnsHelp') });
		for (const { name, field, example, isKept } of columns) {
			const setting = new Setting(details).setClass('seen-and-noted-option').setName(name).addDropdown(dropdown => {
				dropdown.addOption('', t(keepsImported && (isKept || field) ? 'columnKept' : 'columnNone'));
				COLUMN_CHOICES.forEach(choice => { dropdown.addOption(choice, t(`column.${choice}`)); });
				dropdown.setValue(field).onChange(value => {
					this.areColumnsOpen = true;
					onChange(name, value as ColumnChoice | '');
					// The window was drawn again: the next column is one Tab away
					Array.from(this.contentEl.querySelectorAll<HTMLElement>('.seen-and-noted-file-columns select')).find(select => select.dataset['column'] === name)?.focus();
				});
				dropdown.selectEl.dataset['column'] = name;
				dropdown.selectEl.setAttribute('aria-label', name);
			});
			if (example) setting.setDesc(t('columnExample', { example: example.length > 60 ? `${example.slice(0, 60)}…` : example }));
		}
	}

	private addThumbs(parent: HTMLElement, thumbs: Thumb[], values: ThumbValues, onChange: (values: ThumbValues) => void): void {
		parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('importThumbs') });
		for (const thumb of thumbs) {
			new Setting(parent).setName(t(`thumb.${thumb}`)).addDropdown(dropdown => {
				dropdown.addOption('', t('thumbNone'));
				for (let rating = 5; rating > 0; rating -= 0.5) dropdown.addOption(String(rating), formatRating(rating));
				dropdown.setValue(String(values[thumb] ?? '')).onChange(value => onChange({ ...values, [thumb]: value ? Number(value) : undefined }));
			});
		}
	}

	private renderSource(source: PluginSource, scale: number): void {
		this.source = source.name;
		const titles = source.read(scale).map(title => ({ ...title, from: source.name }));
		const hasRatings = titles.some(({ rating, episodeNotes }) => rating !== null || episodeNotes.length > 0);
		this.renderFound(titles, parent => {
			if (hasRatings) this.addScale(parent, t('importScale', { name: source.name }), scale, value => this.renderSource(source, value));
		});
	}

	private addScale(parent: HTMLElement, name: string, scale: number, onChange: (scale: number) => void): void {
		new Setting(parent).setName(name).setDesc(t('importScaleDescription')).addDropdown(dropdown => {
			[5, 10, 100].forEach(value => { dropdown.addOption(String(value), t('importScaleOption', { scale: value })); });
			dropdown.setValue(String(scale)).onChange(value => onChange(Number(value)));
		});
	}

	// named: what the window already says it keeps
	private renderFound(titles: ImportedTitle[], addChoices: (parent: HTMLElement) => void, named: string[] = []): void {
		const { contentEl } = this;
		const isAgain = this.step === 'found';
		const places = this.scrollers().map(({ scrollTop }) => scrollTop);
		// Drawn again after a choice: the same control keeps the focus
		const controls = () => Array.from(contentEl.querySelectorAll<HTMLElement>('select, input, button, .checkbox-container'));
		const focused = isAgain ? controls().indexOf(contentEl.doc.activeElement as HTMLElement) : -1;
		this.show('found');
		const choose = (choice: Partial<typeof NO_CHOICE>) => { this.choices = { ...this.choices, ...choice }; };
		const sure = titles.filter(({ isOnlyListed }) => !isOnlyListed);
		const listed = titles.length - sure.length;
		// A file with only a list: its titles are what the user wants
		const addsListed = () => this.choices.addsListed ?? sure.length === 0;
		const watched = sure.filter(({ isWatched }) => isWatched).length;
		const started = sure.filter(({ status }) => ['In Progress', 'Paused', 'Incomplete'].includes(status)).length;
		const samples = sure.length > 0 ? sure : titles;
		const names = Array.from(new Set(titles.map(({ from }) => from).filter(Boolean)));
		const head = contentEl.createDiv({ cls: 'seen-and-noted-found', text: t('importFound', { count: samples.length }) });
		if (names.length > 0 && names.length < 4) head.createSpan({ cls: 'seen-and-noted-muted', text: names.join(' · ') });
		const tiles = contentEl.createDiv({ cls: 'seen-and-noted-import-tiles' });
		if (sure.length > 0) for (const [key, count] of [['importSeen', watched], ['importStarted', started], ['importToWatch', sure.length - watched - started]] as const) {
			if (count === 0 && key === 'importStarted') continue;
			const tile = tiles.createDiv();
			tile.createEl('strong', { text: formatNumber(count) });
			tile.createSpan({ text: t(key, { count }) });
		}
		const sample = samples.slice(0, 5).map(title => title.year ? `${nameOf(title)} (${title.year})` : nameOf(title)).join(', ');
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: samples.length > 5 ? `${sample}…` : sample });
		const options = contentEl.createDiv({ cls: 'seen-and-noted-import-options' });
		addChoices(options);
		if (listed > 0) {
			new Setting(options).setName(t('addListed', { count: listed })).setDesc(`${t('addListedDescription')} ${t(titles.some(({ isOnlyListed, lists }) => isOnlyListed && lists.length > 0) ? 'addListedLists' : 'addListedNone')}`)
				.addToggle(toggle => toggle.setValue(addsListed()).onChange(value => choose({ addsListed: value })));
		}
		const dated = titles.map(withMarkedDate);
		const comments = new Setting(options).setDesc(t(this.plugin.settings.keepsImported ? 'importCommentsKept' : 'importCommentsDescription')).addToggle(toggle => toggle.setValue(this.choices.writesComments).onChange(value => choose({ writesComments: value })));
		const showComments = () => {
			const count = (this.choices.usesMarkedDate ? dated : titles).filter(({ comment }) => comment).length;
			comments.setName(t('importComments', { count }));
			comments.settingEl.toggleClass('is-hidden', count === 0);
		};
		if (dated.some((title, i) => title !== titles[i])) {
			const setting = new Setting(options).setName(t('useMarkedDate')).setDesc(t('useMarkedDateDescription')).addToggle(toggle => toggle.setValue(this.choices.usesMarkedDate).onChange(value => { choose({ usesMarkedDate: value }); showComments(); }));
			setting.settingEl.after(comments.settingEl);
		}
		showComments();
		const rest = this.describeRest(titles, named);
		const facts = contentEl.createEl('ul', { cls: 'seen-and-noted-import-facts' });
		const addFact = (icon: string, text: string) => {
			const fact = facts.createEl('li');
			setIcon(fact.createSpan(), icon);
			fact.createSpan({ text });
		};
		if (rest) addFact(this.plugin.settings.keepsImported ? 'archive' : 'archive-x', t(this.plugin.settings.keepsImported ? 'importKept' : 'importNotKept', { names: rest }));
		if (this.source) addFact('files', t('importPluginsHelp'));
		addFact('shield-check', t('importExisting'));
		addFact('undo-2', t('importUndoable'));
		const chosen = () => {
			const { usesMarkedDate } = this.choices;
			return usesMarkedDate ? dated : titles;
		};
		const optionsOf = () => ({ writesComments: this.choices.writesComments, skipsListed: listed > 0 && !addsListed() });
		const start = async (task: () => Promise<boolean>) => {
			buttons.forEach(other => { other.setDisabled(true); });
			if (!await task()) buttons.forEach(other => { other.setDisabled(false); });
		};
		// isAll: the titles are not to be chosen, only what nobody else can settle
		const review = async (found: MatchResult, texts: Known['texts'], isAll: boolean) => {
			const { writesComments } = optionsOf();
			const newLists = await findNewLists(this.plugin, found);
			// Closed meanwhile: nothing was written, nothing to say
			if (!contentEl.isConnected) return;
			const back = () => this.renderFound(titles, addChoices, named);
			const known = { texts, newLists };
			const choices: Choices = { refused: new Set(), answers: new Map() };
			const questions = findQuestions(this.plugin, found, writesComments, texts);
			const list = (onBack: () => void) => this.renderReview(found, writesComments, known, onBack, choices);
			const ask = () => this.renderQuestions(questions, choices, back, isAll ? null : () => list(ask), () => this.plugin.imports.importMatches(found, { writesComments, answers: choices.answers }), writesComments);
			if (questions.length > 0) ask();
			else list(back);
		};
		const buttons: ButtonComponent[] = [];
		buttonLine(contentEl)
			.addButton(button => buttons.push(button.setButtonText(t('back')).onClick(() => this.renderStart())))
			.addButton(button => buttons.push(button.setButtonText(t('reviewOpen')).setDisabled(titles.length === 0).onClick(() => start(async () => {
				const found = await this.plugin.imports.matchTitles(chosen(), optionsOf());
				if (found) await review(found, await readNotes(this.plugin, found), false);
				return found !== null;
			}))))
			.addButton(button => buttons.push(button.setButtonText(t('importEverything')).setCta().setDisabled(titles.length === 0).onClick(() => start(async () => {
				const options = optionsOf();
				let isAsking = false;
				const report = await this.plugin.imports.importTitles(chosen(), { ...options, takesOver: async found => {
					const texts = await readNotes(this.plugin, found);
					// Only when the user has something to settle
					if (!contentEl.isConnected || findQuestions(this.plugin, found, options.writesComments, texts).length === 0) return false;
					await review(found, texts, true);
					return isAsking = true;
				} });
				return isAsking || this.finish(report, options.writesComments);
			}))));
		if (!isAgain) return;
		this.scrollers().forEach((element, i) => element.scrollTop = places[i] ?? 0);
		controls()[focused]?.focus({ preventScroll: true });
	}

	private renderQuestions(questions: Question[], { answers }: Choices, onBack: () => void, onNext: (() => void) | null, write: () => Promise<ImportReport | null>, writesComments: boolean): void {
		const contentEl = this.show('titles');
		contentEl.createDiv({ cls: 'seen-and-noted-found', text: t('conflicts', { count: questions.length }) });
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('conflictsHelp') });
		renderQuestions(contentEl, questions, answers);
		buttonLine(contentEl).setClass('seen-and-noted-review-end')
			.addButton(button => button.setButtonText(t('back')).onClick(onBack))
			.addButton(button => button.setButtonText(t(onNext ? 'importNext' : 'importEverything')).setCta().onClick(onNext ?? (async () => {
				button.setDisabled(true);
				if (!this.finish(await write(), writesComments)) button.setDisabled(false);
			})));
	}

	// "priority (12), mood (3), text of the note (5)"
	private describeRest(titles: ImportedTitle[], named: string[]): string {
		const counts = new Map<string, number>();
		const add = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
		for (const { extras, text } of titles) {
			new Set(extras.map(({ name }) => name).filter(name => !named.includes(name))).forEach(name => { const known = EXTRAS.find(extra => extra === name); add(known ? t(`extra.${known}`).toLowerCase() : name); });
			if (text) add(t('extraText'));
		}
		const all = Array.from(counts).sort(([, a], [, b]) => b - a).map(([name, count]) => `${name} (${count})`);
		return all.slice(0, 6).join(', ') + (all.length > 6 ? '…' : '');
	}

	private finish(report: ImportReport | null, writesComments: boolean): boolean {
		if (!report) return false;
		if (this.source && !this.plugin.settings.answeredPlugins.includes(this.source)) void this.plugin.answerPlugins([this.source]);
		// The window may have been closed meanwhile: the result still matters
		if (!this.contentEl.isConnected) this.open();
		this.renderReport(report, writesComments);
		return true;
	}

	private renderReview(found: MatchResult, writesComments: boolean, known: Known, onBack: (() => void) | null, choices: Choices = { refused: new Set(), answers: new Map() }, focusOn = ''): void {
		const contentEl = this.show('titles');
		const help = contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('reviewHelp') });
		let submit: ButtonComponent | null = null;
		let count = 0;
		const show = () => submit?.setButtonText(t('reviewImport', { count })).setDisabled(count === 0);
		this.renderFailed(found.failed);
		this.renderUnsure(found.notFound, title => result => {
			found.notFound = found.notFound.filter(other => other !== title);
			this.renderReview(found, writesComments, known, onBack, choices, pickFor(found.matches, title, result));
		}, found.isSearched === true, async () => {
			const more = await this.plugin.imports.matchElsewhere(found);
			if (more && this.contentEl.isConnected) this.renderReview({ ...found, ...more }, writesComments, known, onBack, choices);
			return more !== null;
		});
		const onReplace = (key: string, { line }: NonNullable<Match['taken']>) => new AddModal(this.plugin, titleOf(line), {
			type: null, acceptsKnown: true, ...bothWays(result => {
				if ((result.elsewhere?.page ?? mediaKey(result.type, result.id)) === key) return;
				found.matches.delete(key);
				choices.refused.delete(key);
				this.renderReview(found, writesComments, known, onBack, choices, pickFor(found.matches, line, result));
			}),
		}).open();
		renderReview(contentEl, this.plugin, found, writesComments, known, choices, { onReplace, focusOn }, value => { count = value; show(); });
		help.toggleClass('is-hidden', !contentEl.querySelector('.seen-and-noted-review'));
		buttonLine(contentEl).setClass('seen-and-noted-review-end')
			.addButton(button => button.setButtonText(t(onBack ? 'back' : 'close')).onClick(onBack ?? (() => this.close())))
			.addButton(button => {
				submit = button.setCta().onClick(async () => {
					button.setDisabled(true);
					const matches = new Map(Array.from(found.matches).filter(([key]) => !choices.refused.has(key)));
					if (!this.finish(await this.plugin.imports.importMatches({ ...found, matches }, { writesComments, answers: choices.answers }), writesComments)) button.setDisabled(false);
				});
				show();
			});
	}

	private renderFailed(failed: ImportReport['failed']): void {
		if (failed.length === 0) return;
		this.contentEl.createEl('p', { text: t('failed', { count: failed.length, titles: failedTitles(failed.map(({ title, error }) => ({ title, reason: this.plugin.describeError(error) }))) }) });
	}

	// What the file knows of the title goes with the one that is chosen
	private renderUnsure(titles: ImportedTitle[], onPick: (title: ImportedTitle) => (result: Picked) => void, isSearched: boolean, onSearch: () => Promise<boolean>): void {
		if (titles.length === 0) return;
		this.contentEl.createEl('p', { text: t('importNotFound', { count: titles.length }) });
		const list = this.contentEl.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-not-found' });
		for (const title of titles) {
			const name = titleOf(title);
			list.createEl('button', { text: name, attr: { type: 'button' } })
				.addEventListener('click', () => new AddModal(this.plugin, name, { type: null, acceptsKnown: true, ...bothWays(onPick(title)) }).open());
		}
		const count = titles.filter(canBeElsewhere).length;
		if (count === 0 || !searchesElsewhere(this.plugin)) return;
		if (isSearched) return void this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('importElsewhereDone') });
		const button = this.contentEl.createEl('p').createEl('button', { cls: 'seen-and-noted-link', text: t('importElsewhere', { count }), attr: { type: 'button' } });
		button.addEventListener('click', () => {
			button.disabled = true;
			void onSearch().then(isDone => { if (!isDone) button.disabled = false; });
		});
	}

	// The fields that went in the folded blocks can be on the sheet too
	private offerFields(parent: HTMLElement): void {
		const { plugin } = this;
		if (!plugin.settings.keepsImported || !plugin.shows('ownFields')) return;
		// Obsidian reads the new notes a little later
		window.setTimeout(() => void plugin.userFields.importedFields().then(found => {
			if (!parent.isConnected || found.length === 0) return;
			parent.createEl('p', { text: t('importFields', { names: found.slice(0, 4).map(({ name }) => name).join(', ') }) }).createEl('button', { cls: 'seen-and-noted-link', text: t('importFieldsChoose'), attr: { type: 'button' } }).addEventListener('click', () => new FieldsModal(plugin).open());
		}).catch(() => {}), 1500);
	}

	private renderReport(report: ImportReport, writesComments: boolean): void {
		const { created, updated, same, notFound, failed, lostEpisodes, isStopped } = report;
		const contentEl = this.show('done');
		const isDone = created + updated > 0;
		const result = contentEl.createDiv({ cls: 'seen-and-noted-import-done' });
		setIcon(result.createSpan({ cls: isDone ? 'is-done' : '' }), isDone ? 'circle-check' : 'circle-minus');
		result.createDiv({ cls: 'seen-and-noted-found', text: isDone ? [created > 0 ? t('importAdded', { count: created }) : '', updated > 0 ? t('importCompleted', { count: updated }) : ''].filter(Boolean).join(' · ') : t('importNothing') });
		if (same > 0) result.createDiv({ cls: 'seen-and-noted-muted', text: t('reviewSame', { count: same }) });
		if (isStopped) contentEl.createEl('p', { text: t('importStopped') });
		this.renderFailed(failed);
		this.renderUnsure(notFound, title => result => void this.addPicked(report, title, result, writesComments), report.isSearched === true, async () => {
			const more = await this.plugin.imports.matchElsewhere({ matches: new Map(), notFound, failed: [], isSearched: false });
			if (!more) return false;
			const written = more.matches.size > 0 ? await this.plugin.imports.importMatches({ ...more, notFound: [] }, { writesComments, isMore: isDone }) : null;
			if (more.matches.size > 0 && !written) return false;
			this.finish({ ...(written ? joined(report, written) : report), notFound: [...more.notFound, ...(written?.notFound ?? [])], isSearched: more.isSearched }, writesComments);
			return true;
		});
		if (lostEpisodes.length > 0) {
			contentEl.createEl('p', { text: t('importLostEpisodes', { count: lostEpisodes.reduce((sum, { names }) => sum + names.length, 0) }) });
			for (const { path, title, names } of lostEpisodes) {
				const show = contentEl.createEl('details', { cls: 'seen-and-noted-lost' });
				show.createEl('summary', { text: `${title} · ${names.length}` });
				const list = show.createEl('ul');
				names.forEach(({ season, name }) => list.createEl('li', { text: season === null ? name : `${t('season', { number: season })} · ${name}` }));
				show.createEl('button', { text: t('openPageOf', { title }), attr: { type: 'button' } }).addEventListener('click', () => this.plugin.navigator.openSheet({ kind: 'media', path }));
			}
		}
		if (isDone) {
			void this.renderHidden(contentEl.createDiv());
			this.offerFields(contentEl.createDiv());
		}
		const buttons = buttonLine(contentEl);
		if (isDone) {
			buttons.addButton(button => button.setButtonText(t('importUndo')).onClick(() => {
				this.close();
				// Not the fields put on the sheet since
				void this.plugin.undoing.undoBulk();
			}));
		}
		if (!this.news) buttons.addButton(button => button.setButtonText(t('importMore')).onClick(() => this.renderStart()));
		buttons.addButton(button => button.setButtonText(t('importSeeLibrary')).setCta().onClick(() => {
			this.close();
			void this.plugin.navigator.openLibrary();
		}));
	}

	// Imported and nowhere to be seen, with the essentials
	private async renderHidden(parent: HTMLElement): Promise<void> {
		const { plugin } = this;
		const all = plugin.library.all();
		const hidden = ([['diary', 'journal', all.some(({ watched }) => watched.length > 0)], ['lists', 'lists', (await plugin.lists.all()).length > 0]] as const)
			.filter(([, feature, isThere]) => isThere && !plugin.shows(feature));
		for (const [interest, feature] of hidden) {
			const line = parent.createEl('p', { text: `${t(`importHidden.${feature}`)} ` });
			line.createEl('button', { cls: 'seen-and-noted-link', text: t('importShow'), attr: { type: 'button' } }).addEventListener('click', () => {
				plugin.settings.hiddenFeatures = setInterest(plugin.settings.hiddenFeatures, interest, true);
				void plugin.saveSettings();
				line.setText(t(`importShown.${feature}`));
			});
		}
	}

	private async addPicked(report: ImportReport, title: ImportedTitle, { type, id, elsewhere }: Picked, writesComments: boolean): Promise<void> {
		const more = await this.plugin.imports.importTitles([{ ...title, type, maybeEpisode: elsewhere ? null : title.maybeEpisode, ...(elsewhere ? { elsewhere } : { tmdbId: id }) }], { writesComments, isMore: report.created + report.updated > 0 });
		if (!more) return;
		this.finish({
			...joined(report, more), notFound: [...report.notFound.filter(other => other !== title), ...more.notFound],
		}, writesComments);
	}
}
