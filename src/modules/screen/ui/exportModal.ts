import { ModuleModal } from '../../../core/modal';
import { normalizePath, Platform, Setting } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { parseEpisodeDates } from '../domain/episodeDates';
import { parseEpisodeNotes } from '../domain/episodeNotes';
import { everSeen } from '../domain/runs';
import { fullExport, LETTERBOXD_BYTES, letterboxdFilms, letterboxdWatchlist } from '../domain/export';
import { lineKeys, onlyNew, splitBytes, splitLines, type SentLines } from '../domain/exportDiff';
import { ratingFor, RATING_RULES, ROUNDINGS, type RatedSite } from '../domain/exportRatings';
import { ratingOf } from '../domain/media';
import type { TitleList } from '../services/lists';
import { inScale, outOf } from '../domain/rating';
import { countOnly, leftOut, sensCritiqueFile, simklFile, toRound, TRAKT_LINES, traktFile, withEstimatedDay, withSiteStatus, yamtrackFile, type TitleToSend } from '../domain/siteExports';
import { undatedTimes } from '../domain/timesSeen';
import { parseViewings } from '../domain/viewings';
import { formatDate, formatNumber, t } from '../i18n';
import type { ScreenModule } from '../module';
import { UserError } from '../../../core/userError';
import { buttonLine } from './components';

const TARGETS = ['letterboxd', 'trakt', 'simkl', 'senscritique', 'yamtrack', 'all'] as const;
type Target = typeof TARGETS[number];
// Replaced when the file is written: the day of the export does not make a line new
const TODAY = '{today}';
const FILES: Record<Target, string> = { letterboxd: 'letterboxd', trakt: 'trakt', simkl: 'simkl', senscritique: 'senscritique', yamtrack: 'yamtrack', all: 'seen-and-noted' };
const WITH_DATES: readonly Target[] = ['letterboxd', 'trakt', 'simkl', 'yamtrack'];

const EXAMPLES = 3;
const NAMES = 10;
type LibraryTitle = TitleToSend & { lists: string[] };

export class ExportModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		void this.plugin.run(async () => {
			const lists = await this.plugin.lists.all();
			this.renderChoices(await this.readSent(), lists);
		});
	}

	private renderChoices(sent: SentLines, lists: TitleList[]): void {
		const { plugin, contentEl } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('export'));
		const listsOf = new Map<string, string[]>();
		for (const { name, entries } of lists) for (const { media } of entries) if (media) listsOf.set(media.path, [...(listsOf.get(media.path) ?? []), name]);
		const titles: LibraryTitle[] = plugin.library.all().map(media => {
			const current = plugin.library.notes.frontmatter(media);
			// With the ratings, even hidden: they are still in the notes
			return { media: { ...media, rating: ratingOf(current) }, viewings: parseViewings(current), seen: media.type === 'Series' ? everSeen(current) : new Map(), episodeDates: parseEpisodeDates(current['episode_dates']), episodeNotes: parseEpisodeNotes(current['episode_notes']), undated: undatedTimes(current), lists: listsOf.get(media.path) ?? [], raw: current };
		});
		const estimated = titles.filter(({ media }) => media.type === 'Movie' && media.isDateEstimated).length;
		const chosen = new Set<Target>();
		let useEstimated = true;
		let isOnlyNew = false;

		contentEl.createEl('p', { text: t('exportWhere') });
		for (const target of TARGETS) {
			new Setting(contentEl).setName(t(`exportTo.${target}`)).setDesc(t(`exportTo.${target}.description`)).addToggle(toggle => toggle.onChange(value => {
				if (value) chosen.add(target);
				else chosen.delete(target);
				dates?.settingEl.toggleClass('is-hidden', !WITH_DATES.some(target => chosen.has(target)));
				showNews();
				showRounding();
			}));
		}
		const dates = estimated > 0 ? new Setting(contentEl).setName(t('exportEstimated')).setDesc(t('exportEstimatedDescription', { count: estimated })).addToggle(toggle => toggle.setValue(useEstimated).onChange(value => useEstimated = value)) : null;
		dates?.settingEl.addClass('is-hidden');
		const news = new Setting(contentEl).setName(t('exportOnlyNew')).addToggle(toggle => toggle.onChange(value => isOnlyNew = value));
		const showNews = () => {
			const known = Array.from(chosen).filter(target => sent[target]);
			news.settingEl.toggleClass('is-hidden', known.length === 0);
			news.setDesc(t('exportOnlyNewDescription', { dates: known.map(target => `${t(`exportTo.${target}`)} (${formatDate(sent[target]?.date ?? '')})`).join(', ') }));
		};
		showNews();
		const rounding = contentEl.createDiv();
		const showRounding = () => this.renderRounding(rounding, titles, TARGETS.filter((target): target is RatedSite => target !== 'all' && chosen.has(target)));
		new Setting(contentEl).addButton(button => button.setButtonText(t('exportStart')).setCta().onClick(() => void plugin.run(async () => {
			if (chosen.size === 0) throw new UserError(t('exportChoose'));
			if (titles.length === 0) throw new UserError(t('exportNothing'));
			const targets = TARGETS.filter(target => chosen.has(target));
			const today = toLocalDate(new Date());
			const all = targets.flatMap(target => this.filesFor(target, titles, useEstimated).map(([name, text]) => ({ target, name, text })));
			const files = all.flatMap(({ target, name, text }) => {
				const known = sent[target];
				const wanted = isOnlyNew && known && target !== 'all' ? onlyNew(text, known.keys) : text;
				if (wanted === null) return [];
				// Two sites have a limit
				const parts = target === 'trakt' ? splitLines(wanted, TRAKT_LINES) : target === 'letterboxd' ? splitBytes(wanted, LETTERBOXD_BYTES) : [wanted];
				return parts.map((part, i): [string, string] => [i === 0 ? name : `${name}-${i + 1}`, part.split(TODAY).join(today)]);
			});
			if (files.length === 0) throw new UserError(t('exportNoNews'));
			const paths = await this.write(files);
			await this.saveSent(sent, targets.filter(target => target !== 'all'), all, today);
			this.renderDone(paths, targets.filter(target => files.some(([name]) => name.startsWith(FILES[target]))), countOnly(titles), titles);
		})));
	}

	// Only asked when a chosen site cannot take a rating as it is
	private renderRounding(parent: HTMLElement, titles: TitleToSend[], sites: RatedSite[]): void {
		const { settings } = this.plugin;
		const found = toRound(titles.map(withSiteStatus), sites);
		parent.empty();
		parent.toggleClass('seen-and-noted-rounding-part', found.length > 0);
		if (found.length === 0) return;
		const names = (all: readonly RatedSite[]) => all.map(site => t(`exportTo.${site}`)).join(', ');
		const examples = createDiv({ cls: 'seen-and-noted-rounding' });
		const draw = () => {
			examples.empty();
			for (const { title, rating, sites } of found.slice(0, EXAMPLES)) {
				// The sites that count the same way get the same rating
				const results = [5, 10].flatMap(scale => {
					const same = sites.filter(site => RATING_RULES[site].outOf === scale);
					return same[0] ? [`${formatNumber(ratingFor(same[0], rating, settings.exportRounding) ?? 0)}/${scale} (${names(same)})`] : [];
				});
				examples.createDiv({ text: t('exportRoundingExample', { title: title.media.title, rating: `${formatNumber(inScale(rating), 2)}/${outOf()}`, result: results.join(', ') }) });
			}
		};
		new Setting(parent).setName(t('exportRounding')).setDesc(t('exportRoundingDescription', { count: found.length, sites: names(sites.filter(site => found.some(({ sites }) => sites.includes(site)))) })).addDropdown(dropdown => {
			ROUNDINGS.forEach(value => { dropdown.addOption(value, t(`exportRounding.${value}`)); });
			dropdown.setValue(settings.exportRounding).onChange(value => {
				settings.exportRounding = ROUNDINGS.find(rounding => rounding === value) ?? 'nearest';
				void this.plugin.keepSettings();
				draw();
			});
		});
		draw();
		parent.append(examples);
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private filesFor(target: Target, library: LibraryTitle[], useEstimated: boolean): [string, string][] {
		const rounding = this.plugin.settings.exportRounding;
		const titles = library.map(withSiteStatus);
		const dated = useEstimated ? titles.map(withEstimatedDay) : titles;
		switch (target) {
			case 'letterboxd': return [
				['letterboxd', letterboxdFilms(titles, useEstimated, rounding)],
				...(titles.some(({ media }) => media.type === 'Movie' && media.status === 'Watchlist') ? [['letterboxd-watchlist', letterboxdWatchlist(titles)] as [string, string]] : []),
			];
			case 'trakt': return [['trakt', traktFile(dated, TODAY, rounding)]];
			case 'simkl': return [['simkl-tmdb', simklFile(dated, rounding)]];
			case 'senscritique': return [['senscritique', sensCritiqueFile(titles, rounding)]];
			case 'yamtrack': return [['yamtrack', yamtrackFile(dated, rounding)]];
			case 'all': return [['seen-and-noted', fullExport(library, this.plugin.settings.ownFields.map(({ name }) => name))]];
		}
	}

	private async readSent(): Promise<SentLines> {
		// Damaged: everything is new again
		return await this.plugin.sent.read() ?? {};
	}

	private async saveSent(sent: SentLines, targets: Target[], files: { target: Target; text: string }[], date: string): Promise<void> {
		for (const target of targets) {
			const keys = files.filter(file => file.target === target).flatMap(({ text }) => lineKeys(text));
			sent[target] = { date, keys: Array.from(new Set([...sent[target]?.keys ?? [], ...keys])) };
		}
		await this.plugin.sent.write(sent);
	}

	// Never over an older export
	private async write(files: [string, string][]): Promise<string[]> {
		const { app, library, settings } = this.plugin;
		const parent = normalizePath(`${settings.folder || '/'}/Export`);
		const day = toLocalDate(new Date());
		let folder = `${parent}/${day}`;
		for (let i = 2; await app.vault.adapter.exists(folder); i++) folder = `${parent}/${day} (${i})`;
		await library.notes.ensureFolder(folder);
		const paths: string[] = [];
		for (const [name, text] of files) paths.push((await app.vault.create(`${folder}/${name}.csv`, text)).path);
		return paths;
	}

	private renderDone(paths: string[], targets: Target[], withoutDetail: number, titles: LibraryTitle[]): void {
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: t('exportDone') });
		const list = this.contentEl.createEl('ul');
		paths.forEach(path => list.createEl('li', { text: path }));
		const sites = targets.filter(target => target !== 'all');
		if (sites.length > 0) {
			this.contentEl.createEl('h4', { text: t('exportNext') });
			const steps = this.contentEl.createEl('ul');
			sites.forEach(target => steps.createEl('li', { text: t(`exportTo.${target}.next`) }));
		}
		if (withoutDetail > 0 && targets.some(target => ['trakt', 'simkl', 'yamtrack'].includes(target))) this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('exportCountOnly', { count: withoutDetail }) });
		for (const [site, numbers] of [['trakt', 'TMDB / IMDb'], ['yamtrack', 'TMDB']] as const) {
			const missing = targets.includes(site) ? leftOut(site, titles.map(withSiteStatus)).map(({ media }) => media.title) : [];
			if (missing.length > 0) this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('exportLeftOut', { site: t(`exportTo.${site}`), count: missing.length, numbers, titles: missing.slice(0, NAMES).join(', ') + (missing.length > NAMES ? '…' : '') }) });
		}
		// Obsidian does not list .csv files. Not in the public API, so only when it is there.
		const { app } = this.plugin as unknown as { app: { showInFolder?(path: string): void } };
		const setting = buttonLine(this.contentEl);
		if (Platform.isDesktopApp && app.showInFolder && paths[0]) setting.addButton(button => button.setButtonText(t('exportShow')).onClick(() => app.showInFolder?.(paths[0] ?? '')));
		setting.addButton(button => button.setButtonText(t('close')).onClick(() => this.close()));
	}
}
