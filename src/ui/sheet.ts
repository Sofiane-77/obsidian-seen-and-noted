import { Menu, Modal, Notice, setIcon, Setting, type EventRef } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { parseMedia, readQuotes, shownStatuses, toList, toText, type Media, type MediaType } from '../domain/media';
import { latinTitle } from '../domain/latinTitle';
import { posterUrl } from '../domain/poster';
import { ageRating } from '../domain/ageRating';
import { detailsTitle, handProgress, imdbIdOf, networksOf, tmdbProperties, writersOf, type TmdbDetails } from '../domain/properties';
import type { HomeTitle } from '../domain/jellyfin';
import { boxOffice, releaseDays } from '../domain/releases';
import { findMentions } from '../mentions';
import { platformNames, sagaName } from '../domain/names';
import { jobOf, toggleFollowed } from '../domain/follow';
import { inOrder, SHEET_BLOCKS, type SheetBlock } from '../domain/order';
import { hasOwnRating, parseViewings, type Viewing } from '../domain/viewings';
import { formatDate, formatDay, formatDollars, formatDuration, formatNumber, formatPercent, statusLabel, t, ageLabel, countryLabel } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { isImdbId, OmdbError } from '../omdb';
import { toResult, type SearchResult } from '../tmdb';
import { renderAddForm } from './addForm';
import { copyTitleLink, iconButton, renderPoster, renderTile, section, typeLabel } from './components';
import { posterTint } from '../tint';
import { AddModal } from './addModal';
import { AwardsModal } from './awardsModal';
import { EpisodesSection } from './episodes';
import { ListPicker } from './listModals';
import { companyInputs } from './nameSuggest';
import { PlanModal } from './planModal';
import { QuoteModal } from './quoteModal';
import { starInput } from './stars';
import { renderTitleFact } from './titleFact';
import { openTrailer } from './trailerModal';

export type Page =
	| { kind: 'media'; path: string }
	| { kind: 'title'; type: MediaType; id: number }
	| { kind: 'person'; id: number };

const IMAGE = 'https://image.tmdb.org/t/p';
const MENTIONS = 5;

// One window for titles and people: links open in it and "back" goes through the history
export class SheetModal extends Modal {
	private readonly history: Page[] = [];
	private event: EventRef | null = null;
	// Answers for a page that was left are ignored
	private visit = 0;
	// Viewings whose "with" and "where" were asked for
	private companyShown = new Set<string>();
	// The field for a quote was asked for
	private isQuoteShown = false;
	private onLibraryChange: () => void = () => {};
	// From the note, or from TMDB for the notes made before
	private imdbId = '';

	constructor(private readonly plugin: SeenAndNotedPlugin, private page: Page) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal', 'seen-and-noted-sheet');
		this.event = this.plugin.library.on('changed', () => this.onLibraryChange());
		this.show(this.page);
	}

	onClose(): void {
		this.visit++;
		if (this.event) this.plugin.library.offref(this.event);
		this.contentEl.empty();
	}

	private go(page: Page): void {
		this.history.push(this.page);
		this.show(page);
	}

	private openTitle = (title: SearchResult) => this.go({ kind: 'title', type: title.type, id: title.id });

	private show(page: Page): void {
		this.page = page;
		this.visit++;
		this.companyShown.clear();
		this.isQuoteShown = false;
		this.setTint(null);
		this.onLibraryChange = () => {};
		this.contentEl.empty();
		this.modalEl.scrollTop = 0;
		this.contentEl.scrollTop = 0;
		if (page.kind === 'person') {
			void this.showPerson(page.id);
			return;
		}
		const media = page.kind === 'media' ? this.plugin.library.all().find(({ path }) => path === page.path) : this.plugin.library.find(page.type, page.id);
		if (media) this.showMedia(media);
		else if (page.kind === 'title') void this.showPreview(page.type, page.id);
		else this.close();
	}

	private setTint(tint: string | null): void {
		this.modalEl.toggleClass('has-tint', tint !== null);
		if (tint) this.modalEl.style.setProperty('--seen-and-noted-tint', tint);
	}

	private async loadTint(key: string | null, load: () => Promise<ImageBitmap | null>): Promise<void> {
		const { visit } = this;
		if (!key || !this.plugin.shows('posterTint')) return this.setTint(null);
		const tint = await posterTint(key, load).catch(() => null);
		if (visit === this.visit) this.setTint(tint);
	}

	private renderBack(parent: HTMLElement): void {
		if (this.history.length === 0) return;
		iconButton(parent, 'arrow-left', t('back'), () => {
			const previous = this.history.pop();
			if (previous) this.show(previous);
		}).addClass('seen-and-noted-back');
	}

	// ---------- Titles

	private renderHeader(title: string, poster: string | null): { header: HTMLElement; text: HTMLElement; setBackdrop: (path?: string | null) => void } {
		this.setTitle('');
		const header = this.contentEl.createDiv({ cls: 'seen-and-noted-header' });
		const backdrop = header.createDiv({ cls: 'seen-and-noted-backdrop' });
		this.renderBack(header);
		const posterSlot = header.createDiv({ cls: 'seen-and-noted-header-poster' });
		renderPoster(posterSlot, poster, title);
		const text = header.createDiv({ cls: 'seen-and-noted-header-text' });
		text.createEl('h2', { text: title });
		return {
			header: posterSlot, text,
			setBackdrop: path => {
				if (!path || !this.plugin.shows('backdrop')) return;
				const image = backdrop.createEl('img', { attr: { src: `${IMAGE}/w1280${path}`, alt: '' } });
				image.addEventListener('load', () => header.addClass('has-backdrop'), { once: true });
				image.addEventListener('error', () => image.remove(), { once: true });
			},
		};
	}

	private showMedia(media: Media): void {
		const { plugin } = this;
		const visit = this.visit;
		const { header, text, setBackdrop } = this.renderHeader(media.title, plugin.posters.source(media, 'w500'));
		void this.loadTint(plugin.posters.source(media, 'w185'), () => plugin.posters.bitmap(media, 'w185'));
		const original = text.createDiv();
		this.renderOriginalTitle(original, media.title, media.originalTitle, media.latinTitle);
		const tagline = text.createDiv({ cls: 'seen-and-noted-tagline' });
		this.imdbId = media.imdbId;
		const facts = text.createDiv();
		const showFacts = (age: string) => {
			facts.empty();
			this.renderPills(facts, [
				media.year, media.runtime ? formatDuration(media.runtime) : null, plugin.shows('ageRating') ? age : null, ...media.genres, media.average ? `TMDB ${formatNumber(media.average)}` : null,
			]);
		};
		showFacts(media.age === null ? '' : ageLabel(media.age));
		const otherRatings = text.createDiv({ cls: 'seen-and-noted-facts' });
		const directors = text.createDiv({ cls: 'seen-and-noted-facts', text: media.directors.join(', ') });
		const network = text.createDiv({ cls: 'seen-and-noted-facts' });
		this.renderNetworks(network, media.networks);
		void this.renderBackground(text.createDiv(), media.type, media.tmdbId, media.title);
		if (media.providers.length > 0 && plugin.shows('whereToWatch')) text.createDiv({ cls: 'seen-and-noted-facts', text: `${t('whereToWatch')} ${media.providers.join(', ')}` });

		renderTitleFact(text, plugin, media);
		const actions = text.createDiv({ cls: 'seen-and-noted-actions' });
		let showHeart = (_media: Media) => {};
		void this.renderHome(actions, media);
		if (plugin.shows('trailer') && /^https:\/\//.test(media.trailer)) {
			actions.createEl('button', { text: t('trailer'), attr: { type: 'button' } }).addEventListener('click', () => openTrailer(plugin, media.title, media.trailer));
		}
		actions.createEl('button', { text: t('openNote'), attr: { type: 'button' } }).addEventListener('click', () => {
			this.close();
			void plugin.openNote(media, true);
		});
		if (plugin.shows('lists')) actions.createEl('button', { text: t('addToList'), attr: { type: 'button' } }).addEventListener('click', () => new ListPicker(plugin, current).open());
		if (plugin.shows('heart')) {
			const heart = iconButton(actions, 'heart', '', () => void plugin.run(() => plugin.setFavorite(current, !current.isFavorite)));
			heart.addClass('seen-and-noted-heart');
			showHeart = ({ isFavorite }) => {
				heart.toggleClass('is-active', isFavorite);
				heart.setAttribute('aria-pressed', String(isFavorite));
				heart.setAttribute('aria-label', t(isFavorite ? 'favoriteRemove' : 'favoriteAdd'));
			};
			showHeart(media);
		}
		{
			const more = iconButton(actions, 'more-horizontal', t('moreActions'), () => {
				const { left, bottom } = more.getBoundingClientRect();
				this.moreActions(current, picker).showAtPosition({ x: left, y: bottom }, more.doc);
			});
		}

		const picker = this.contentEl.createDiv();
		const blocks = this.renderBlocks();
		const { opinion } = blocks;
		this.renderOpinion(opinion, media);
		this.renderOverview(blocks.overview, media.overview);
		void this.renderMentions(blocks.mentions, media);
		const message = this.contentEl.createDiv();

		let current = media;
		let episodes: EpisodesSection | null = null;
		let state = this.stateOf(media);
		this.onLibraryChange = () => {
			const updated = plugin.library.all().find(({ path }) => path === current.path);
			// Deleted or moved while open
			if (!updated) return this.close();
			const newState = this.stateOf(updated);
			if (newState === state) return;
			state = newState;
			const isNewPage = updated.title !== current.title || updated.overview !== current.overview || updated.genres.join() !== current.genres.join() || updated.tmdbId !== current.tmdbId;
			const isNewPoster = updated.poster !== current.poster;
			current = updated;
			if (isNewPage) return this.show({ kind: 'media', path: updated.path });
			if (isNewPoster) {
				header.empty();
				renderPoster(header, plugin.posters.source(updated, 'w500'), updated.title);
				void this.loadTint(plugin.posters.source(updated, 'w185'), () => plugin.posters.bitmap(updated, 'w185'));
			}
			showHeart(updated);
			this.renderOpinion(opinion, updated);
			if (updated.tmdbId === null) this.renderHandEpisodes(blocks.episodes, updated);
			episodes?.update(updated);
		};

		if (media.tmdbId === null) return this.renderHandEpisodes(blocks.episodes, media);
		message.createDiv({ cls: 'seen-and-noted-muted', text: t('loading') });
		void plugin.tmdb.details(media.type, media.tmdbId, true).then(details => {
			if (visit !== this.visit) return;
			setBackdrop(details.backdrop_path);
			this.imdbId = imdbIdOf(details) || this.imdbId;
			// Notes made before this property, until they are updated
			if (!media.latinTitle) {
				original.empty();
				this.renderOriginalTitle(original, media.title, media.originalTitle, latinTitle(details));
			}
			if (details.tagline && plugin.shows('tagline')) tagline.setText(details.tagline);
			const age = this.ageText(details);
			// The one of the note is the choice of the user, when it says something else
			if (age && (media.age === null || age.age === media.age)) showFacts(age.text);
			this.renderDirectors(directors, media.type, details);
			// The ones of the note first: they can be a choice of the user
			if (media.networks.length === 0 && media.type === 'Series') this.renderNetworks(network, networksOf(details));
			void this.renderOtherRatings(otherRatings, media.type, details);
			message.empty();
			if (media.type === 'Series') episodes = new EpisodesSection(blocks.episodes, plugin, current, details, () => this.close());
			this.renderOnline(blocks, media.type, details, visit);
		}).catch(error => {
			if (visit === this.visit) this.renderOffline(blocks.cast, message, media, error);
		});
	}

	private moreActions(media: Media, picker: HTMLElement): Menu {
		const { plugin } = this;
		const menu = new Menu();
		const add = (icon: string, title: string, onClick: () => void) => menu.addItem(item => { item.setIcon(icon).setTitle(title).onClick(onClick); });
		const { tmdbId } = media;
		if (tmdbId !== null) this.linkedActions(media, picker, tmdbId, add);
		else {
			if (plugin.shows('ownPoster')) add('image', t('changePoster'), () => void this.pickPoster(media, picker));
			add('search', t('findOnTmdb'), () => this.replaceBy(media));
		}
		if (plugin.shows('deleteTitle')) {
			menu.addSeparator();
			add('trash-2', t('deleteTitle'), () => void plugin.run(() => plugin.deleteTitle(media)));
		}
		return menu;
	}

	private replaceBy(media: Media): void {
		const { plugin } = this;
		new AddModal(plugin, media.title, { type: media.type, onPick: id => void plugin.run(async () => {
			new Notice(t('replaced', { title: await plugin.replaceTitle(media, id) }));
		}) }).open();
	}

	// TMDB does not know its episodes: they are only counted
	private renderHandEpisodes(parent: HTMLElement, media: Media): void {
		if (media.type !== 'Series') return;
		const { plugin } = this;
		const hadFocus = parent.contains(activeDocument.activeElement);
		const set = (seen: number) => void plugin.run(() => plugin.edit(media, t('episodesSeen', { count: seen }), handProgress(media, seen)));
		parent.empty();
		const { episodesSeen, episodesTotal } = media;
		const setting = new Setting(section(parent, t('episodes'))).setName(t('handSeen')).setDesc(episodesTotal ? t('handTotal', { count: episodesTotal }) : '');
		setting.addText(input => {
			Object.assign(input.inputEl, { type: 'number', min: '0', max: episodesTotal ? String(episodesTotal) : '' });
			input.inputEl.setAttribute('aria-label', t('handSeen'));
			input.setValue(String(episodesSeen)).inputEl.addEventListener('change', () => set(Number(input.getValue())));
		});
		setting.addButton(button => {
			button.setButtonText('+1').setTooltip(t('handNext')).setDisabled(Boolean(episodesTotal) && episodesSeen >= (episodesTotal ?? 0)).onClick(() => set(episodesSeen + 1));
			if (hadFocus) button.buttonEl.focus();
		});
	}

	private linkedActions(media: Media, picker: HTMLElement, tmdbId: number, add: (icon: string, title: string, onClick: () => void) => void): void {
		const { plugin } = this;
		if (media.type === 'Series' && media.episodesSeen > 0 && plugin.shows('restartShow')) add('rotate-ccw', t('restartShow'), () => void plugin.run(() => plugin.restartShow(media)));
		if (plugin.shows('titleLinks')) add('link', t('copyLink'), () => void copyTitleLink(plugin, media.type, tmdbId, media.title));
		add('image', t('changePoster'), () => void this.pickPoster(media, picker));
		add('refresh-cw', t('refreshOne'), () => void plugin.run(() => plugin.refreshNote(media)));
		add('replace', t('wrongTitle'), () => this.replaceBy(media));
		add('external-link', t('seeOnTmdb'), () => window.open(`https://www.themoviedb.org/${media.type === 'Movie' ? 'movie' : 'tv'}/${tmdbId}`));
		const { imdbId } = this;
		if (isImdbId(imdbId)) add('external-link', t('seeOnImdb'), () => window.open(`https://www.imdb.com/title/${imdbId}/`));
	}

	// Everything the window shows about a title
	private stateOf(media: Media): string {
		return JSON.stringify([media, this.plugin.library.frontmatter(media)['watch_notes'], this.plugin.library.frontmatter(media)['seen_episodes'], this.plugin.library.frontmatter(media)['skipped_episodes'], this.plugin.library.frontmatter(media)['episode_notes'], this.plugin.library.frontmatter(media)['episode_dates'], this.plugin.library.frontmatter(media)['earlier_runs']]);
	}

	private async showPreview(type: MediaType, id: number): Promise<void> {
		const { plugin } = this;
		const visit = this.visit;
		const loading = this.contentEl.createDiv();
		this.setTitle('');
		this.renderBack(loading);
		loading.createDiv({ cls: 'seen-and-noted-muted', text: t('loading') });
		let details: TmdbDetails;
		try {
			details = await plugin.tmdb.details(type, id, true);
		} catch (error) {
			if (visit === this.visit) loading.createDiv({ text: plugin.describeError(error) });
			return;
		}
		if (visit !== this.visit) return;
		loading.remove();

		const properties = tmdbProperties(type, details, plugin.language(), plugin.settings.country);
		const { text, setBackdrop } = this.renderHeader(detailsTitle(details), details.poster_path ? `${IMAGE}/w500${details.poster_path}` : null);
		setBackdrop(details.backdrop_path);
		const small = details.poster_path ? `${IMAGE}/w185${details.poster_path}` : null;
		void this.loadTint(small, () => plugin.posters.remoteBitmap(small ?? ''));
		this.renderOriginalTitle(text, detailsTitle(details), toText(properties['original_title']), toText(properties['latin_title']));
		if (details.tagline && plugin.shows('tagline')) text.createDiv({ cls: 'seen-and-noted-tagline', text: details.tagline });
		this.renderPills(text, [
			(details.release_date || details.first_air_date || '').slice(0, 4), details.runtime ? formatDuration(details.runtime) : null,
			plugin.shows('ageRating') ? this.ageText(details)?.text ?? null : null, ...toList(properties['Genre']), details.vote_average ? `TMDB ${formatNumber(details.vote_average)}` : null,
		]);
		void this.renderOtherRatings(text.createDiv({ cls: 'seen-and-noted-facts' }), type, details);
		this.renderDirectors(text.createDiv({ cls: 'seen-and-noted-facts' }), type, details);
		if (type === 'Series') this.renderNetworks(text.createDiv({ cls: 'seen-and-noted-facts' }), networksOf(details));
		void this.renderBackground(text.createDiv(), type, id, detailsTitle(details));
		if (properties['Available On'] && plugin.shows('whereToWatch')) text.createDiv({ cls: 'seen-and-noted-facts', text: `${t('whereToWatch')} ${platformNames(toList(properties['Available On']), plugin.settings).join(', ')}` });

		const media = parseMedia('', { ...properties, Type: type, Title: detailsTitle(details), 'TMDB ID': id });
		if (media) renderTitleFact(text, plugin, media);
		const actions = text.createDiv({ cls: 'seen-and-noted-actions' });
		void this.renderHome(actions, { type, tmdbId: id, imdbId: imdbIdOf(details) });
		const form = this.contentEl.createDiv();
		const reload = () => { if (visit === this.visit) this.show(this.page); };
		// The new note is not in Obsidian's cache yet: the event brings the page back
		this.onLibraryChange = () => { if (plugin.library.find(type, id)) reload(); };
		actions.createEl('button', { cls: 'mod-cta', text: t('iWatchedIt'), attr: { type: 'button' } }).addEventListener('click', () => {
			actions.hide();
			renderAddForm(form, plugin, type, choices => plugin.addTitle(type, id, choices), () => { form.empty(); actions.show(); }, () => form.empty());
		});
		const later = actions.createEl('button', { text: t('toWatchlist'), attr: { type: 'button' } });
		later.addEventListener('click', () => {
			later.disabled = true;
			void plugin.run(() => plugin.addTitle(type, id, { status: 'Watchlist', rating: null, watched: [] })).then(isAdded => { later.disabled = isAdded; });
		});
		if (plugin.shows('refuse')) {
			const refuse = actions.createEl('button', { attr: { type: 'button' } });
			const paint = () => refuse.setText(t(plugin.suggestions.isRefused(type, id) ? 'takeBack' : 'refuse'));
			paint();
			refuse.addEventListener('click', () => void plugin.run(() => plugin.suggestions.isRefused(type, id) ? plugin.takeBack(type, id) : plugin.refuse({ type, id, title: detailsTitle(details) })).then(paint));
			this.onLibraryChange = () => {
				if (plugin.library.find(type, id)) reload();
				else paint();
			};
		}
		const trailer = String(properties['trailer']);
		if (trailer && plugin.shows('trailer')) actions.createEl('button', { text: t('trailer'), attr: { type: 'button' } }).addEventListener('click', () => openTrailer(plugin, detailsTitle(details), trailer));

		if (plugin.shows('titleLinks')) iconButton(actions, 'link', t('copyLink'), () => void copyTitleLink(plugin, type, id, detailsTitle(details)));

		const blocks = this.renderBlocks();
		this.renderOverview(blocks.overview, details.overview ?? '');
		this.renderOnline(blocks, type, details, visit);
	}

	// An empty place for each part, in the order of the user. They are filled as the answers come.
	private renderBlocks(): Record<SheetBlock, HTMLElement> {
		const blocks: Partial<Record<SheetBlock, HTMLElement>> = {};
		for (const name of inOrder(SHEET_BLOCKS, this.plugin.settings.sheetOrder)) blocks[name] = this.contentEl.createDiv({ attr: { 'data-block': name } });
		return blocks as Record<SheetBlock, HTMLElement>;
	}

	private renderOverview(parent: HTMLElement, text: string): void {
		if (text && this.plugin.shows('overview')) parent.createEl('p', { cls: 'seen-and-noted-overview', text });
	}

	// What was written about it elsewhere: daily notes, a diary, an essay…
	private async renderMentions(parent: HTMLElement, media: Media): Promise<void> {
		const { plugin, visit } = this;
		if (!plugin.shows('mentions')) return;
		const mentions = await findMentions(plugin, media).catch(() => []);
		if (mentions.length === 0 || visit !== this.visit) return;
		const element = section(parent, t('mentions'), String(mentions.length));
		const list = element.createDiv({ cls: 'seen-and-noted-mentions' });
		const render = (count: number) => {
			list.empty();
			for (const { file, line, text } of mentions.slice(0, count)) {
				const row = list.createEl('button', { cls: 'seen-and-noted-mention', attr: { type: 'button', 'aria-label': `${t('openNote')} ${file.basename}` } });
				row.createDiv({ cls: 'seen-and-noted-card-title', text: file.basename });
				row.createDiv({ cls: 'seen-and-noted-mention-text', text });
				row.addEventListener('click', () => {
					this.close();
					void plugin.app.workspace.getLeaf('tab').openFile(file, { eState: { line } });
				});
			}
			if (mentions.length > count) list.createEl('button', { cls: 'seen-and-noted-link', text: t('mentionsMore', { count: mentions.length - count }), attr: { type: 'button' } }).addEventListener('click', () => render(mentions.length));
		};
		render(MENTIONS);
	}

	private renderReleases(parent: HTMLElement, type: MediaType, details: TmdbDetails): void {
		if (type !== 'Movie') return;
		const { plugin } = this;
		const { country } = plugin.settings;
		const facts: [string, string][] = plugin.shows('releaseDates') ? releaseDays(details, country).map(({ kind, date }) => [t(`release.${kind}`), formatDate(date)]) : [];
		const hasDays = facts.length > 0;
		const money = plugin.shows('boxOffice') ? boxOffice(details) : null;
		if (money?.budget) facts.push([t('budget'), formatDollars(money.budget)]);
		if (money?.revenue) facts.push([t('revenue'), money.times === null ? formatDollars(money.revenue) : t('revenueTimes', { amount: formatDollars(money.revenue), times: formatNumber(money.times) })]);
		if (facts.length === 0) return;
		const list = section(parent, t(hasDays && money ? 'block.facts' : hasDays ? 'feature.releaseDates' : 'feature.boxOffice'), hasDays ? countryLabel(country) : '').createEl('dl', { cls: 'seen-and-noted-releases' });
		for (const [name, value] of facts) {
			const pair = list.createDiv();
			pair.createEl('dt', { text: name });
			pair.createEl('dd', { text: value });
		}
	}

	private renderOriginalTitle(parent: HTMLElement, title: string, original: string, latin: string): void {
		const names = [original, this.plugin.shows('latinTitles') ? latin : ''].filter(name => name && name !== title);
		if (names.length > 0) parent.createDiv({ cls: 'seen-and-noted-facts', text: names.join(' · ') });
	}

	private renderFacts(parent: HTMLElement, facts: (string | number | null)[]): void {
		parent.createDiv({ cls: 'seen-and-noted-facts', text: facts.filter(Boolean).join(' · ') });
	}

	private renderPills(parent: HTMLElement, facts: (string | number | null)[]): void {
		const line = parent.createDiv({ cls: 'seen-and-noted-pills' });
		for (const fact of facts) if (fact) line.createSpan({ text: String(fact) });
	}

	// Another country speaks when the one of the user says nothing: then its own mark is shown too
	private ageText(details: TmdbDetails): { age: number; text: string } | null {
		const { country } = this.plugin.settings;
		const rating = ageRating(details, country);
		if (!rating) return null;
		const label = ageLabel(rating.age);
		return { age: rating.age, text: rating.country === country ? label : `${label} (${rating.mark}, ${countryLabel(rating.country)})` };
	}

	// On the Jellyfin server of the user. The sheet does not wait for it and says nothing when it is out of reach.
	private async renderHome(actions: HTMLElement, title: HomeTitle): Promise<void> {
		const { plugin, visit } = this;
		if (!plugin.usesJellyfin()) return;
		const place = actions.createSpan({ cls: 'seen-and-noted-home' });
		const url = await plugin.jellyfinPage(title).catch(() => null);
		if (url && visit === this.visit) place.createEl('button', { text: t('jellyfinOpen'), attr: { type: 'button' } }).addEventListener('click', () => window.open(url));
	}

	// Only with a key of OMDb. The rest of the sheet does not wait for it.
	private async renderOtherRatings(parent: HTMLElement, type: MediaType, details: TmdbDetails): Promise<void> {
		const { plugin, visit } = this;
		const imdbId = imdbIdOf(details);
		if (!plugin.shows('otherRatings') || !isImdbId(imdbId)) return;
		try {
			const { imdb, rottenTomatoes, metacritic } = plugin.settings.omdbKey.trim() ? await plugin.omdb.ratings(imdbId)
				: { imdb: await plugin.cinemeta.imdbRating(type, imdbId), rottenTomatoes: null, metacritic: null };
			if (visit !== this.visit) return;
			if (imdb !== null) parent.createEl('a', { text: `IMDb ${formatNumber(imdb)}`, href: `https://www.imdb.com/title/${imdbId}/` });
			if (rottenTomatoes !== null) parent.createSpan({ text: `Rotten Tomatoes ${formatPercent(rottenTomatoes)}` });
			if (metacritic !== null) parent.createSpan({ text: `Metacritic ${metacritic}` });
			parent.addClass('seen-and-noted-other-ratings');
		} catch (error) {
			// The user can do something about these two. The others are not worth a message.
			if (visit === this.visit && error instanceof OmdbError && (error.code === 'invalid-key' || error.code === 'limit')) parent.setText(plugin.describeError(error));
		}
	}

	// The awards and the book, from Wikidata. The sheet does not wait for them.
	private async renderBackground(parent: HTMLElement, type: MediaType, id: number | null, title: string): Promise<void> {
		const { plugin, visit } = this;
		if (id === null || (!plugin.shows('awards') && !plugin.shows('sourceBook'))) return;
		const background = await plugin.wikidata.background(type, id);
		if (!background || visit !== this.visit) return;
		for (const { title: name, authors } of plugin.shows('sourceBook') ? background.books.slice(0, 2) : []) {
			const line = parent.createDiv({ cls: 'seen-and-noted-facts', text: `${t('basedOn')} ` });
			const label = t('bookTitle', { title: name });
			const note = plugin.bookNote(name, authors);
			if (note) {
				line.createEl('button', { cls: 'seen-and-noted-link', text: label, attr: { type: 'button', 'aria-label': t('openNote') } }).addEventListener('click', () => {
					this.close();
					void plugin.app.workspace.getLeaf('tab').openFile(note);
				});
			} else line.appendText(label);
			if (authors.length > 0) line.appendText(` (${authors.join(', ')})`);
		}
		const { awards } = background;
		if (!plugin.shows('awards') || awards.length === 0) return;
		const line = parent.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-awards' });
		setIcon(line.createSpan(), 'trophy');
		const shown = plugin.settings.awardsShown;
		const text = line.createDiv({ text: awards.slice(0, shown).join(' · ') });
		if (awards.length <= shown) return;
		text.appendText(' · ');
		text.createEl('button', { cls: 'seen-and-noted-link', text: t('moreAwards'), attr: { type: 'button' } }).addEventListener('click', () => new AwardsModal(plugin, title, awards).open());
	}

	private renderDirectors(parent: HTMLElement, type: MediaType, details: TmdbDetails): void {
		const people = type === 'Movie' ? (details.credits?.crew ?? []).filter(({ job }) => job === 'Director') : details.created_by ?? [];
		const writers = this.plugin.shows('writers') ? writersOf(type, details) : [];
		if (people.length + writers.length === 0) return;
		parent.empty();
		const line = (label: string, members: { id: number; name: string }[]) => {
			if (members.length === 0) return;
			const element = parent.createDiv({ text: `${label} ` });
			members.forEach(({ id, name }, i) => {
				if (i > 0) element.appendText(', ');
				element.createEl('button', { cls: 'seen-and-noted-link', text: name, attr: { type: 'button' } }).addEventListener('click', () => this.go({ kind: 'person', id }));
			});
		};
		// One line is enough when the same people did both
		if (people.length > 0 && people.length === writers.length && people.every(({ id }) => writers.some(writer => writer.id === id))) return line(t('writtenAndDirectedBy'), people);
		line(t(type === 'Movie' ? 'directedBy' : 'createdBy'), people);
		line(t('writtenBy'), writers);
	}

	private renderNetworks(parent: HTMLElement, names: string[]): void {
		if (names.length > 0 && this.plugin.shows('networks')) parent.setText(`${t('firstShownOn')} ${names.join(', ')}`);
	}

	private renderOpinion(parent: HTMLElement, media: Media): void {
		const { plugin } = this;
		// A comment being typed must survive the update caused by the previous field
		const active = parent.contains(activeDocument.activeElement) ? activeDocument.activeElement as HTMLElement : null;
		const focus = active?.dataset['field'];
		const typed = active?.instanceOf(HTMLInputElement) || active?.instanceOf(HTMLTextAreaElement) ? active.value : null;

		parent.empty();
		const element = section(parent, t('yourOpinion'));
		element.addClass('seen-and-noted-opinion');
		new Setting(element).setName(t('status')).addDropdown(dropdown => {
			shownStatuses(plugin.settings.hiddenStatuses, media.status).forEach(status => { dropdown.addOption(status, statusLabel(status) || '—'); });
			dropdown.setValue(media.status).onChange(status => void plugin.run(() => plugin.setStatus(media, status, null)));
			dropdown.selectEl.dataset['field'] = 'status';
		});
		starInput(new Setting(element).setName(t('rating')).controlEl, plugin, media.rating, value => void plugin.run(() => plugin.setRating(media, value)), true);

		const viewings = parseViewings(plugin.library.frontmatter(media)).reverse();
		const today = toLocalDate(new Date());
		const estimate = media.isDateEstimated ? media.watched[0] : undefined;
		const add = new Setting(element).setName(t('viewings')).setDesc(viewings.length > 0 ? '' : estimate ? t('estimatedViewing', { date: formatDate(estimate) }) : t('noViewing'));
		const input = add.controlEl.createEl('input', { type: 'date', value: today, attr: { max: today, 'aria-label': t('viewingDate'), 'data-field': 'date' } });
		add.addExtraButton(button => button.setIcon('plus').setTooltip(t('addDate')).onClick(() => void plugin.run(() => plugin.addViewing(media, input.value))));

		if (estimate) add.addExtraButton(button => button.setIcon('check').setTooltip(t('keepDate', { date: formatDate(estimate) })).onClick(() => void plugin.run(() => plugin.addViewing(media, estimate))));

		for (const viewing of viewings) {
			const row = element.createDiv({ cls: 'seen-and-noted-viewing' });
			const date = formatDate(viewing.date);
			row.createSpan({ cls: 'seen-and-noted-viewing-date', text: date });
			if (plugin.shows('viewingNotes')) this.renderViewingNote(row, media, viewing, date, hasOwnRating(viewing, viewings));
			else row.addClass('is-plain');
			const people = viewing.people ?? [];
			const place = viewing.place ?? '';
			const hasCompany = people.length > 0 || place !== '';
			const isCompanyOn = plugin.shows('company');
			if (isCompanyOn && !hasCompany && !this.companyShown.has(viewing.date)) {
				iconButton(row, 'users', t('addCompany', { date }), () => {
					this.companyShown.add(viewing.date);
					this.renderOpinion(parent, media);
					parent.querySelector<HTMLElement>(`[data-field="with-${viewing.date}"]`)?.focus();
				});
			}
			iconButton(row, 'x', t('removeDate', { date }), () => void plugin.run(() => plugin.removeViewing(media, viewing.date)));
			if (!isCompanyOn || (!hasCompany && !this.companyShown.has(viewing.date))) continue;
			const inputs = companyInputs(element.createDiv({ cls: 'seen-and-noted-viewing seen-and-noted-company-row' }), plugin, people, place);
			inputs.people.dataset['field'] = `with-${viewing.date}`;
			inputs.place.dataset['field'] = `at-${viewing.date}`;
			inputs.people.addEventListener('change', () => void plugin.run(() => plugin.editViewing(media, viewing.date, { people: toList(inputs.people.value) })));
			inputs.place.addEventListener('change', () => void plugin.run(() => plugin.editViewing(media, viewing.date, { place: inputs.place.value.trim() })));
		}
		// What is empty is one button beside the title: the line comes with something to show
		const heading = element.querySelector('h3');
		const shortcut = (icon: string, text: string, label: string, onClick: () => void) => {
			const button = createEl('button', { cls: 'seen-and-noted-heading-button seen-and-noted-pick', attr: { type: 'button', 'aria-label': label } });
			setIcon(button.createSpan(), icon);
			button.appendText(text);
			button.addEventListener('click', onClick);
			heading?.append(button);
			return button;
		};
		if (plugin.shows('plan')) {
			const { planned } = media;
			const openPlan = () => new PlanModal(plugin, media).open();
			if (planned) {
				const plan = new Setting(element).setClass('seen-and-noted-plan').setName(t('planned')).setDesc(plugin.shows('planPlace') ? media.plannedAt : '');
				plan.addButton(button => {
					button.setButtonText(formatDay(planned)).onClick(openPlan);
					button.buttonEl.dataset['field'] = 'plan';
				});
				plan.addExtraButton(button => button.setIcon('x').setTooltip(t('unplan')).onClick(() => void plugin.run(() => plugin.plan(media, null))));
			} else shortcut('calendar-plus', t('planShort'), t('plan'), openPlan).dataset['field'] = 'plan';
		}
		if (plugin.shows('quotes')) {
			if (media.quotes.length > 0 || this.isQuoteShown) this.renderQuotes(element, media);
			else shortcut('quote', t('quoteShort'), t('addQuote'), () => {
				this.isQuoteShown = true;
				this.renderOpinion(parent, media);
				parent.querySelector<HTMLElement>('[data-field="quote"]')?.focus();
			});
		}

		const field = focus ? parent.querySelector<HTMLElement>(`[data-field="${focus}"]`) : null;
		if ((field?.instanceOf(HTMLInputElement) || field?.instanceOf(HTMLTextAreaElement)) && typed !== null) field.value = typed;
		field?.focus();
	}

	private renderViewingNote(row: HTMLElement, media: Media, viewing: Viewing, date: string, isRated: boolean): void {
		const { plugin } = this;
		if (isRated) starInput(row, plugin, viewing.rating, rating => void plugin.run(() => plugin.editViewing(media, viewing.date, { rating })), false, rating => t('ratingThatDay', { rating }));
		const comment = row.createEl('textarea', { cls: 'seen-and-noted-comment', text: viewing.comment, attr: { rows: '1', placeholder: t('comment'), 'aria-label': `${t('comment')} ${date}`, 'data-field': `comment-${viewing.date}` } });
		comment.addEventListener('change', () => void plugin.run(() => plugin.editViewing(media, viewing.date, { comment: comment.value })));
	}

	private renderQuotes(parent: HTMLElement, media: Media): void {
		const { plugin } = this;
		const change = (what: 'change.quoteAdded' | 'change.quoteRemoved', edit: (quotes: string[]) => string[]) => void plugin.run(() => plugin.edit(media, t(what), current => ({ quotes: edit(readQuotes(current)) })));
		const setting = new Setting(parent).setName(t('quotes')).setClass('seen-and-noted-add-quote');
		const input = setting.controlEl.createEl('input', { type: 'text', placeholder: t('quoteExample'), attr: { 'aria-label': t('addQuote'), 'data-field': 'quote' } });
		const add = () => {
			const text = input.value.replace(/\s+/g, ' ').trim();
			input.value = '';
			if (text) change('change.quoteAdded', quotes => quotes.includes(text) ? quotes : [...quotes, text]);
		};
		input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) add(); });
		setting.addExtraButton(button => button.setIcon('plus').setTooltip(t('addQuote')).onClick(add));
		if (plugin.shows('quoteSearch') && media.tmdbId !== null) setting.addButton(button => button.setButtonText(t('findQuotes')).onClick(() => new QuoteModal(plugin, media).open()));
		for (const text of media.quotes) {
			const row = parent.createDiv({ cls: 'seen-and-noted-viewing' });
			row.createEl('blockquote', { cls: 'seen-and-noted-quote-text', text });
			iconButton(row, 'x', t('removeQuote'), () => change('change.quoteRemoved', quotes => quotes.filter(other => other !== text)));
		}
	}

	private renderOnline(blocks: Record<SheetBlock, HTMLElement>, type: MediaType, details: TmdbDetails, visit: number): void {
		this.renderReleases(blocks.facts, type, details);
		const cast = (details.credits?.cast ?? []).slice(0, 20);
		if (cast.length > 0 && this.plugin.shows('cast')) {
			const strip = section(blocks.cast, t('cast')).createDiv({ cls: 'seen-and-noted-strip' });
			for (const member of cast) {
				const person = strip.createEl('button', { cls: 'seen-and-noted-tile seen-and-noted-person', attr: { type: 'button' } });
				renderPoster(person, member.profile_path ? `${IMAGE}/w185${member.profile_path}` : null, member.name);
				person.createDiv({ cls: 'seen-and-noted-card-title', text: member.name, attr: { title: member.name } });
				if (member.character) person.createDiv({ cls: 'seen-and-noted-card-line', text: member.character, attr: { title: member.character } });
				person.addEventListener('click', () => this.go({ kind: 'person', id: member.id }));
			}
		}

		if (details.belongs_to_collection && this.plugin.shows('saga')) {
			const { id, name } = details.belongs_to_collection;
			void this.plugin.tmdb.collection(id).then(parts => {
				if (visit !== this.visit || parts.length < 2) return;
				const seen = parts.filter(part => ['Watched', 'Complete'].includes(this.plugin.library.find('Movie', part.id)?.status ?? '')).length;
				const place = parts.findIndex(part => part.id === details.id) + 1;
				const progress = t('sagaProgress', { seen, total: parts.length });
				const detail = place > 0 && this.plugin.shows('sagaNumber') ? `${t('sagaPlace', { place })} · ${progress}` : progress;
				const strip = section(blocks.saga, this.plugin.shows('shortSagas') ? sagaName(name) : name, detail).createDiv({ cls: 'seen-and-noted-strip' });
				parts.forEach(part => renderTile(strip, this.plugin, part, part.year, () => { if (part.id !== details.id) this.openTitle(part); }).toggleClass('is-current', part.id === details.id));
			}).catch(() => { /* The rest of the sheet is enough */ });
		}

		const similar = (details.recommendations?.results ?? []).slice(0, 15).map(raw => toResult(raw, type));
		if (similar.length > 0 && this.plugin.shows('similar')) {
			const strip = section(blocks.similar, t('similar')).createDiv({ cls: 'seen-and-noted-strip' });
			similar.forEach(title => renderTile(strip, this.plugin, title, title.year, () => this.openTitle(title)));
			if (this.plugin.shows('alike')) blocks.similar.createEl('button', { cls: 'seen-and-noted-link', text: t('alikeFromSheet'), attr: { type: 'button' } }).addEventListener('click', () => {
				this.close();
				void this.plugin.openAlike({ type, id: details.id, title: detailsTitle(details) });
			});
		}
	}

	private renderOffline(cast: HTMLElement, message: HTMLElement, media: Media, error: unknown): void {
		message.empty();
		if (media.cast.length > 0 && this.plugin.shows('cast')) section(cast, t('cast')).createDiv({ cls: 'seen-and-noted-facts', text: media.cast.join(', ') });
		message.createDiv({ cls: 'seen-and-noted-muted', text: t('onlineUnavailable', { reason: this.plugin.describeError(error) }) });
	}

	private async pickPoster(media: Media, parent: HTMLElement): Promise<void> {
		if (parent.hasChildNodes()) return parent.empty();
		const element = section(parent, t('changePoster'));
		// Works offline too
		if (this.plugin.shows('ownPoster')) this.renderOwnPoster(element, media, parent);
		if (media.tmdbId === null) return;
		const list = element.createDiv({ cls: 'seen-and-noted-strip', text: t('loading') });
		const isDone = await this.plugin.run(async () => {
			const posters = await this.plugin.tmdb.posters(media.type, media.tmdbId ?? 0);
			list.empty();
			if (posters.length === 0) list.setText(t('noPoster'));
			posters.forEach((path, i) => {
				const tile = list.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button', 'aria-label': `${t('changePoster')} ${i + 1}` } });
				renderPoster(tile, `${IMAGE}/w185${path}`, '');
				tile.toggleClass('is-current', posterUrl(media.poster, 'w500').endsWith(path));
				tile.addEventListener('click', () => {
					parent.empty();
					void this.plugin.run(() => this.plugin.setPoster(media, path));
				});
			});
		});
		if (!isDone) list.remove();
	}

	private renderOwnPoster(parent: HTMLElement, media: Media, picker: HTMLElement): void {
		const input = parent.createEl('input', { type: 'file', cls: 'is-hidden', attr: { accept: 'image/*' } });
		const line = parent.createDiv({ cls: 'seen-and-noted-next' });
		const button = line.createEl('button', { text: t('ownPosterChoose'), attr: { type: 'button' } });
		button.addEventListener('click', () => input.click());
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('ownPosterHelp') });
		input.addEventListener('change', () => {
			const [file] = Array.from(input.files ?? []);
			if (!file) return;
			button.disabled = true;
			void this.plugin.run(async () => this.plugin.setOwnPoster(media, await file.arrayBuffer())).then(isSaved => {
				button.disabled = false;
				input.value = '';
				if (isSaved) picker.empty();
			});
		});
	}

	// ---------- People

	private async showPerson(id: number): Promise<void> {
		const { plugin, contentEl } = this;
		const visit = this.visit;
		this.setTitle('');
		const header = contentEl.createDiv({ cls: 'seen-and-noted-header is-person' });
		this.renderBack(header);
		const loading = contentEl.createDiv({ cls: 'seen-and-noted-muted', text: t('loading') });
		try {
			const person = await plugin.tmdb.person(id);
			if (visit !== this.visit) return;
			loading.remove();
			renderPoster(header.createDiv({ cls: 'seen-and-noted-header-poster' }), person.photoPath && `${IMAGE}/w342${person.photoPath}`, person.name);
			const text = header.createDiv({ cls: 'seen-and-noted-header-text' });
			text.createEl('h2', { text: person.name });
			this.renderFacts(text, [person.born && t('born', { date: formatDate(person.born) }), person.died && t('died', { date: formatDate(person.died) })]);
			const summary = text.createDiv({ cls: 'seen-and-noted-facts' });
			const isFollowed = () => plugin.settings.followed.some(followed => followed.id === id);
			// Nothing new to expect from the dead, except to stop following them
			if (plugin.shows('follow') && person.name && (!person.died || isFollowed())) {
				const button = text.createDiv({ cls: 'seen-and-noted-actions' }).createEl('button', { attr: { type: 'button' } });
				const update = () => button.setText(t(isFollowed() ? 'unfollow' : 'follow'));
				update();
				button.addEventListener('click', () => void plugin.run(async () => {
					plugin.settings.followed = toggleFollowed(plugin.settings.followed, person);
					update();
					await plugin.saveSettings();
					if (isFollowed()) new Notice(t('followDone'));
				}));
			}
			if (person.biography) contentEl.createEl('p', { cls: 'seen-and-noted-overview is-clamped', text: person.biography });

			const list = contentEl.createDiv();
			let isOwnOpen = false;
			const render = () => {
				const known = person.credits.flatMap(credit => plugin.library.find(credit.type, credit.id) ?? []);
				const seen = known.filter(({ status }) => status !== 'Watchlist');
				const ratings = seen.flatMap(({ rating }) => rating === null ? [] : [rating]);
				summary.setText([t('personSeen', { count: seen.length }),
					ratings.length > 0 ? t('personAverage', { rating: formatNumber(ratings.reduce((a, b) => a + b, 0) / ratings.length) }) : ''].filter(Boolean).join(' · '));
				list.empty();
				// Seen first, then the best known
				const isKnown = (credit: SearchResult) => plugin.library.find(credit.type, credit.id) ? 0 : 1;
				const tiles = (parent: HTMLElement, credits: typeof person.credits) => {
					const grid = parent.createDiv({ cls: 'seen-and-noted-tiles' });
					[...credits].sort((a, b) => isKnown(a) - isKnown(b)).slice(0, 60)
						.forEach(credit => renderTile(grid, plugin, credit, [credit.year, (credit.isCast ? credit.role : t(`job.${jobOf(credit.role)}`)) || typeLabel(credit)].filter(Boolean).join(' · '), () => this.openTitle(credit)));
				};
				// Talk shows and documentaries would hide the films. Someone who only does that has nothing to hide.
				const own = plugin.shows('selfRoles') ? person.credits.filter(({ isSelf }) => isSelf) : [];
				const parts = person.credits.filter(credit => !own.includes(credit));
				tiles(section(list, t('filmography'), String((parts.length > 0 ? parts : own).length)), parts.length > 0 ? parts : own);
				if (parts.length === 0 || own.length === 0) return;
				const others = list.createEl('details', { cls: 'seen-and-noted-section seen-and-noted-own-roles' });
				others.open = isOwnOpen;
				others.addEventListener('toggle', () => { isOwnOpen = others.open; });
				others.createEl('summary', { text: `${t('ownRoles')} (${own.length})` });
				tiles(others, own);
			};
			render();
			this.onLibraryChange = render;
		} catch (error) {
			if (visit === this.visit) loading.setText(plugin.describeError(error));
		}
	}
}
