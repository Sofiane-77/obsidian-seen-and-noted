import { ModuleModal } from '../../../core/modal';
import { renderComments } from './comments';
import { backgroundDetails, readKept, splitRole, tmdbDetails, type KeptDetails } from '../domain/keptDetails';
import { ELSEWHERE_NAMES, readPage } from '../domain/elsewhere';
import { isUnnumbered } from '../domain/keyless';
import { pictureUrl, posterUrl } from '../domain/poster';
import { addJustWatch, addTvdb } from './credits';
import { Component, MarkdownRenderer, Menu, Notice, Platform, Scope, setIcon, Setting, type EventRef } from 'obsidian';
import { FeaturesModal } from './featuresModal';
import { dayBefore, toLocalDate } from '../domain/dates';
import { parseMedia, readQuotes, replaceQuote, shownStatuses, type Media, type MediaType } from '../domain/media';
import { toList, toText } from '../domain/frontmatter';
import { timesSeen, UNDATED, undatedTimes } from '../domain/timesSeen';
import { latinTitle } from '../domain/latinTitle';
import { ageRating } from '../domain/ageRating';
import { detailsTitle, handProgress, imdbIdOf, networksOf, studiosOf, tmdbProperties, writersOf, type TmdbDetails } from '../domain/properties';
import type { HomeTitle } from '../domain/jellyfin';
import { isSeen } from '../domain/stats';
import { minutesLeft } from '../domain/stopped';
import { boxOffice, releaseDays } from '../domain/releases';
import { findMentions } from '../services/mentions';
import { platformNames, sagaName } from '../domain/names';
import { jobOf, toggleFollowed } from '../domain/follow';
import { readBlocks } from '../domain/kept';
import { PHONE_SHEET_BLOCKS, SHEET_BLOCKS, type SheetBlock } from '../domain/order';
import { inOrder } from '../domain/inOrder';
import { hasOwnRating, parseViewings, type Viewing } from '../domain/viewings';
import { ageLabel, countryLabel, formatCount, formatDate, formatDates, formatDay, formatDollars, formatDuration, formatNumber, formatPercent, formatRating, ratingText, statusLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import { isImdbId, OmdbError, type OtherRatings } from '../providers/omdb';
import type { SearchResult } from '../domain/searchResult';
import { TmdbError, toResult } from '../providers/tmdb';
import { renderAddForm } from './addForm';
import { copyTitleLink, CUSTOMIZE_ICON, iconButton, renderPoster, renderTile, section, typeLabel } from './components';
import { Shortcuts } from './shortcuts';
import { onSwipe } from './swipe';
import { posterTint } from '../services/tint';
import { AddModal } from './addModal';
import { acceptPictures, type PictureKind } from './dropPicture';
import { AwardsModal } from './awardsModal';
import { EpisodesSection } from './episodes';
import { HistoryModal } from './historyModal';
import { ListPicker } from './listPicker';
import { companyInputs } from './nameSuggest';
import { TitleMoodsModal } from './moodModals';
import { FieldsModal } from './fieldsModal';
import { fieldsOf, renderOwnFields } from './ownFields';
import { criteriaAverage, criteriaOf, isSameCriterion, parseCriteria } from '../domain/criteria';
import { givable } from '../domain/rating';
import { PlanModal } from './planModal';
import { QuoteModal } from './quoteModal';
import { starInput } from './stars';
import { renderTitleFact } from './titleFact';
import { openTrailer } from './trailerModal';
import { WarningPanel } from './warningPanel';
import { wantedTitle } from '../providers/dogDie';

export type Page =
	| { kind: 'media'; path: string }
	| { kind: 'title'; type: MediaType; id: number }
	| { kind: 'person'; id: number };

const MENTIONS = 5;
// A little under the top, where faces are
const BANNER_POSITION = 20;
const CREDITS = 60;
const CAST = 20;

// Where the user was on a page, to find it again with "back"
interface Place {
	scroll: number;
	strips: number[];
	// Parts of a filmography the user unfolded
	opened: Set<string>;
}
// The end of a page can take this long to arrive
const SETTLE = 5000;

// One window for titles and people: links open in it and "back" goes through the history
export class SheetModal extends ModuleModal {
	private readonly history: { page: Page; place: Place }[] = [];
	private opened = new Set<string>();
	private stopReturning: () => void = () => {};
	private event: EventRef | null = null;
	// Answers for a page that was left are ignored
	private visit = 0;
	// Viewings whose "with" and "where" were asked for
	private detailsShown = new Set<string>();
	// Viewings whose first day is being written
	private startsShown = new Set<string>();
	// A start day chosen and not saved yet
	private typedStart: { path: string; value: string } | null = null;
	// Quotes being corrected and not saved yet: what the note has, then what is typed
	private readonly editedQuotes = new Map<string, string>();
	// Gives the Escape key back to the window
	private releaseQuote: () => void = () => {};
	// Where a movie was left, being typed
	private keepStop: () => void = () => {};
	// The field for a quote was asked for
	private isQuoteShown = false;
	// The same for the date of a new viewing
	private isDateShown = false;
	private isCriteriaShown = false;
	private onLibraryChange: () => void = () => {};
	// The window to choose a poster or a banner stays open: it follows the note
	private paintPictures: (media: Media) => void = () => {};
	private backButton: HTMLElement | null = null;
	// From the note, or from TMDB for the notes made before
	private imdbId = '';
	// The text of the imported notes lives as long as the window
	private readonly drawn = new Component();

	private pager: HTMLElement | null = null;
	private bar: HTMLElement | null = null;
	private shortcuts: Shortcuts | null = null;

	constructor(private readonly plugin: ScreenModule, private page: Page, private readonly around: string[] = []) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal', 'seen-and-noted-sheet');
		this.modalEl.style.setProperty('--seen-and-noted-banner', `${this.plugin.settings.bannerHeight}px`);
		// Outside of what scrolls, like the close button: both stay within reach
		this.backButton = iconButton(this.modalEl, 'arrow-left', t('back'), () => {
			const previous = this.history.pop();
			if (previous) this.show(previous.page, previous.place);
		});
		this.backButton.addClass('seen-and-noted-back');
		this.contentEl.before(this.backButton);
		if (this.around.length > 1) {
			this.pager = createDiv({ cls: 'seen-and-noted-pager' });
			this.contentEl.before(this.pager);
			for (const [key, step] of [['ArrowLeft', -1], ['ArrowRight', 1]] as const) this.scope.register([], key, event => {
				// The arrows already do something there
				if ((event.target as Element | null)?.closest('input, textarea, select, [contenteditable], .seen-and-noted-strip')) return;
				if (this.pager?.isShown()) this.turn(step);
			});
		}
		if (this.around.length > 1) onSwipe(this.contentEl, step => {
			if (!this.plugin.shows('swipe') || !this.pager?.isShown() || !this.neighbour(step)) return;
			this.turn(step);
			this.contentEl.removeClasses(['is-from-left', 'is-from-right']);
			// Read again, so that the same movement can start twice in a row
			void this.contentEl.offsetWidth;
			this.contentEl.addClass(step === 1 ? 'is-from-right' : 'is-from-left');
		});
		// Already said by the title of the page
		this.bar = createDiv({ cls: 'seen-and-noted-sheet-bar', attr: { 'aria-hidden': 'true' } });
		this.contentEl.before(this.bar);
		this.contentEl.addEventListener('scroll', () => {
			this.placeBar();
			this.shortcuts?.follow();
		}, { passive: true });
		this.event = this.plugin.library.on('changed', () => this.onLibraryChange());
		this.show(this.page);
	}

	onClose(): void {
		// What is being typed is saved when it loses the focus
		const active = this.contentEl.doc.activeElement as HTMLElement | null;
		if (active && this.contentEl.contains(active)) active.blur();
		this.drawn.unload();
		this.keepStop();
		this.releaseQuote();
		this.visit++;
		this.shortcuts?.stop();
		this.stopReturning();
		if (this.event) this.plugin.library.offref(this.event);
		this.contentEl.empty();
	}

	// Once the title goes under the buttons of the top, it moves between them: nothing of the page is hidden by a button
	private placeBar(): void {
		const { bar, contentEl } = this;
		const title = contentEl.querySelector('h2');
		if (!bar) return;
		const isShown = title !== null && contentEl.scrollTop > 4 && title.getBoundingClientRect().top < bar.getBoundingClientRect().bottom;
		bar.toggleClass('is-shown', isShown);
		if (isShown && bar.textContent !== title.textContent) bar.setText(title.textContent ?? '');
	}

	private go(page: Page): void {
		this.history.push({ page: this.page, place: this.place() });
		this.show(page);
	}

	private place(): Place {
		return { scroll: this.contentEl.scrollTop, strips: this.strips().map(({ scrollLeft }) => scrollLeft), opened: this.opened };
	}

	// The title before or after this one, in the order of the screen it was opened from
	private neighbour(step: -1 | 1): Media | null {
		if (this.page.kind !== 'media') return null;
		const place = this.around.indexOf(this.page.path);
		if (place < 0) return null;
		for (let i = place + step; i >= 0 && i < this.around.length; i += step) {
			const media = this.plugin.library.at(this.around[i] ?? '');
			if (media) return media;
		}
		return null;
	}

	private turn(step: -1 | 1): void {
		const media = this.neighbour(step);
		if (!media) return;
		const hadFocus = this.pager?.contains(this.pager.doc.activeElement);
		this.show({ kind: 'media', path: media.path });
		if (hadFocus) (this.pager?.querySelector<HTMLElement>(`[data-step="${step}"]:not(:disabled)`) ?? this.pager?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
	}

	private renderPager(): void {
		const { pager, page } = this;
		if (!pager) return;
		pager.empty();
		pager.toggle(this.plugin.shows('neighbours') && page.kind === 'media' && this.around.includes(page.path));
		for (const [step, icon, key] of [[-1, 'chevron-left', 'previousTitle'], [1, 'chevron-right', 'followingTitle']] as const) {
			const media = this.neighbour(step);
			const button = iconButton(pager, icon, media ? t(key, { title: media.title }) : '', () => this.turn(step));
			button.dataset['step'] = String(step);
			button.disabled = !media;
		}
	}

	private openTitle = (title: SearchResult) => this.go({ kind: 'title', type: title.type, id: title.id });

	private strips(): HTMLElement[] {
		return Array.from(this.contentEl.querySelectorAll<HTMLElement>('.seen-and-noted-strip'));
	}

	// The page fills up little by little: the place is found again at each step, until the user moves
	private returnTo({ scroll, strips }: Place): void {
		const { contentEl, modalEl } = this;
		const move = () => {
			contentEl.scrollTop = scroll;
			this.strips().forEach((strip, i) => { strip.scrollLeft = strips[i] ?? 0; });
		};
		const observer = new MutationObserver(move);
		const moves = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
		const timer = window.setTimeout(() => this.stopReturning(), SETTLE);
		this.stopReturning = () => {
			this.stopReturning = () => {};
			observer.disconnect();
			window.clearTimeout(timer);
			moves.forEach(name => modalEl.removeEventListener(name, this.onMove));
		};
		moves.forEach(name => modalEl.addEventListener(name, this.onMove, { passive: true }));
		observer.observe(contentEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
		move();
	}

	private onMove = () => this.stopReturning();

	private show(page: Page, place?: Place): void {
		this.stopReturning();
		this.shortcuts?.stop();
		this.shortcuts = null;
		this.modalEl.removeClass('has-shortcuts');
		this.opened = place?.opened ?? new Set();
		this.page = page;
		this.visit++;
		this.backButton?.toggle(this.history.length > 0);
		this.renderPager();
		this.modalEl.toggleClass('has-back', this.history.length > 0);
		this.modalEl.toggleClass('has-pager', this.pager?.isShown() ?? false);
		this.detailsShown.clear();
		this.startsShown.clear();
		this.typedStart = null;
		this.keepStop();
		this.releaseQuote();
		this.editedQuotes.clear();
		this.isQuoteShown = false;
		this.isDateShown = false;
		this.isCriteriaShown = false;
		this.setTint(null);
		this.onLibraryChange = () => {};
		this.paintPictures = () => {};
		this.placeBanner(null);
		this.contentEl.empty();
		this.modalEl.scrollTop = 0;
		this.contentEl.scrollTop = 0;
		this.placeBar();
		if (place) this.returnTo(place);
		if (page.kind === 'person') {
			void this.showPerson(page.id);
			return;
		}
		const media = page.kind === 'media' ? this.plugin.library.all().find(({ path }) => path === page.path) : this.plugin.library.find(page.type, page.id);
		if (media) this.showMedia(media);
		else if (page.kind === 'title') void this.showPreview(page.type, page.id);
		else this.close();
	}

	private placeBanner(position: number | null): void {
		this.modalEl.style.setProperty('--seen-and-noted-banner-at', `${position ?? BANNER_POSITION}%`);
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

	// ---------- Titles

	private renderHeader(title: string, poster: string | null): { header: HTMLElement; text: HTMLElement; setBackdrop: (source: string | null) => void } {
		this.setTitle('');
		const header = this.contentEl.createDiv({ cls: 'seen-and-noted-header' });
		const backdrop = header.createDiv({ cls: 'seen-and-noted-backdrop' });
		const posterSlot = header.createDiv({ cls: 'seen-and-noted-header-poster' });
		renderPoster(posterSlot, poster, title);
		const text = header.createDiv({ cls: 'seen-and-noted-header-text' });
		text.createEl('h2', { text: title });
		let wanted: string | null = null;
		return {
			header: posterSlot, text,
			setBackdrop: source => {
				if (source === wanted || !this.plugin.shows('backdrop')) return;
				wanted = source;
				if (!source) {
					backdrop.empty();
					header.removeClass('has-backdrop');
					return;
				}
				// The one before stays until the new one is there
				const image = createEl('img', { attr: { alt: '' } });
				image.addEventListener('load', () => {
					if (source !== wanted) return;
					backdrop.empty();
					backdrop.append(image);
					header.addClass('has-backdrop');
				}, { once: true });
				image.src = source;
			},
		};
	}

	private showMedia(media: Media): void {
		const { plugin } = this;
		const visit = this.visit;
		const { header, text, setBackdrop } = this.renderHeader(media.title, plugin.posters.source(media, 'w500'));
		void this.loadTint(plugin.posters.source(media, 'w185'), () => plugin.posters.bitmap(media, 'w185'));
		if (plugin.shows('ownPoster') && header.parentElement) acceptPictures(header.parentElement, [
			{ element: header, kind: 'poster', label: t('changePoster') },
			...(plugin.shows('backdrop') ? [{ element: header.parentElement, kind: 'banner' as const, label: t('changeBanner') }] : []),
		], (kind, file) => void plugin.run(() => this.useOwnPicture(plugin.library.at(media.path) ?? media, kind, file)));
		const original = text.createDiv();
		this.renderOriginalTitle(original, media.title, media.originalTitle, media.latinTitle);
		const saved = readKept(plugin.library.notes.frontmatter(media));
		const tagline = text.createDiv({ cls: 'seen-and-noted-tagline', text: plugin.shows('tagline') ? saved.tagline : '' });
		this.imdbId = media.imdbId;
		const facts = text.createDiv();
		const showFacts = (age: string) => {
			facts.empty();
			this.renderPills(facts, [
				media.year, media.runtime ? formatDuration(media.runtime) : null, plugin.shows('ageRating') ? age : null, ...media.genres,
			]);
		};
		const averages = this.renderAverages(text, media.average);
		this.paintRatings(averages, saved, media.imdbId);
		const warnings = new WarningPanel(plugin, text.createDiv(), wantedTitle(media), media);
		showFacts(media.age === null ? '' : ageLabel(media.age));
		const directors = text.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-crew', text: media.directors.join(', ') });
		const studios = text.createDiv({ cls: 'seen-and-noted-facts' });
		this.renderStudios(studios, media.companies, media.path);
		if (media.providers.length > 0 && plugin.shows('whereToWatch')) addJustWatch(text.createDiv({ cls: 'seen-and-noted-facts', text: `${t('whereToWatch')} ${media.providers.join(', ')}` }));

		const addedAt = plugin.hasExtra('addedDay') ? plugin.library.createdAt(media) : null;
		if (addedAt !== null) text.createDiv({ cls: 'seen-and-noted-facts', text: t('addedOn', { date: formatDate(toLocalDate(new Date(addedAt))) }) });

		const actions = text.createDiv({ cls: 'seen-and-noted-actions' });
		let showHeart = (_media: Media) => {};
		let showRewatch = (_media: Media) => {};
		void this.renderHome(actions, media);
		// On a phone, one row of icons with a word under each: there is no tooltip there
		const { isPhone } = Platform;
		const icons = createDiv({ cls: 'seen-and-noted-action-icons' });
		const tool = (icon: string, label: string, name: string, onClick: () => void) => {
			const button = iconButton(icons, icon, label, onClick);
			if (isPhone) button.createSpan({ cls: 'seen-and-noted-tool-name', text: name });
			return button;
		};
		const action = (icon: string, label: string, name: string, onClick: () => void) => {
			if (isPhone) tool(icon, label, name, onClick);
			else actions.createEl('button', { text: label, attr: { type: 'button' } }).addEventListener('click', onClick);
		};
		if (plugin.shows('trailer') && /^https:\/\//.test(media.trailer)) action('play', t('trailer'), t('trailer'), () => openTrailer(plugin, media.title, media.trailer));
		action('file-text', t('openNote'), t('openNote'), () => {
			this.close();
			void plugin.navigator.openNote(media, true);
		});
		if (plugin.shows('lists')) action('list-plus', t('addToList'), t('toolList'), () => new ListPicker(plugin, current).open());
		actions.append(icons);
		if (plugin.shows('heart')) {
			const heart = tool('heart', '', t('favorite'), () => void plugin.run(() => plugin.titles.setFavorite(current, !current.isFavorite)));
			heart.addClass('seen-and-noted-heart');
			showHeart = ({ isFavorite }) => {
				heart.toggleClass('is-active', isFavorite);
				heart.setAttribute('aria-pressed', String(isFavorite));
				heart.setAttribute('aria-label', t(isFavorite ? 'favoriteRemove' : 'favoriteAdd'));
			};
			showHeart(media);
		}
		if (plugin.shows('rewatch')) {
			const button = tool('repeat', '', t('toRewatch'), () => void plugin.run(() => plugin.titles.setRewatch(current, !current.isRewatch)));
			button.addClass('seen-and-noted-rewatch');
			showRewatch = updated => {
				// What was never seen is in the watchlist
				button.toggle(updated.isRewatch || isSeen(updated));
				button.toggleClass('is-active', updated.isRewatch);
				button.setAttribute('aria-pressed', String(updated.isRewatch));
				button.setAttribute('aria-label', t(updated.isRewatch ? 'rewatchRemove' : 'rewatchAdd'));
			};
			showRewatch(media);
		}
		{
			const more = tool('more-horizontal', t('moreActions'), t('toolMore'), () => {
				const { left, bottom } = more.getBoundingClientRect();
				this.moreActions(current, picker).showAtPosition({ x: left, y: bottom }, more.doc);
			});
			more.addClass('seen-and-noted-more-actions');
		}

		if (isPhone) this.contentEl.append(actions);
		const picker = this.contentEl.createDiv();
		const blocks = this.renderBlocks();
		const { opinion } = blocks;
		let nextHolder: HTMLElement | null = null;
		if (isPhone && !opinion.previousElementSibling?.hasAttribute('data-block')) {
			nextHolder = createDiv({ cls: 'seen-and-noted-next-holder' });
			opinion.before(nextHolder);
		}
		this.renderOpinion(opinion, media);
		renderOwnFields(blocks.fields, plugin, media);
		this.renderOverview(blocks.overview, media.overview);
		const network = this.renderAbout(blocks.about, media.type, media.tmdbId, media, media.networks);
		void this.renderMentions(blocks.mentions.createDiv(), media);
		void this.renderImported(blocks.mentions.createDiv(), media);
		const message = this.contentEl.createDiv();

		let current = media;
		// The one of the note at once, before TMDB answers or instead of it
		let usualBanner: string | null = saved.banner ? posterUrl(saved.banner, 'w1280') : null;
		const showBanner = () => {
			this.placeBanner(current.bannerPosition);
			setBackdrop(plugin.posters.banner(current, 'w1280') ?? usualBanner);
		};
		showBanner();
		let episodes: EpisodesSection | null = null;
		let state = this.stateOf(media);
		// Without a list of its episodes, they are only counted
		let isCounted = false;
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
			showBanner();
			this.paintPictures(updated);
			showHeart(updated);
			showRewatch(updated);
			warnings.update(updated);
			this.renderOpinion(opinion, updated);
			renderOwnFields(blocks.fields, plugin, updated);
			if (isCounted) this.renderHandEpisodes(blocks.episodes, updated);
			episodes?.update(updated);
		};

		if (media.tmdbId === null) {
			this.renderKeptCast(blocks.cast, media);
			this.renderFoundOn(message, media, visit);
			if (media.type !== 'Series') return;
			return void plugin.details.unlinkedDetails(media).catch(() => null).then(details => {
				if (visit !== this.visit) return;
				isCounted = details === null;
				if (details) episodes = new EpisodesSection(blocks.episodes, plugin, current, details, () => this.close(), null, this.opened, nextHolder);
				else this.renderHandEpisodes(blocks.episodes, current);
			});
		}
		message.createDiv({ cls: 'seen-and-noted-muted', text: t('loading') });
		void plugin.tmdb.details(media.type, media.tmdbId, true).then(details => {
			if (visit !== this.visit) return;
			usualBanner = details.backdrop_path ? pictureUrl(details.backdrop_path, 'w1280') : usualBanner;
			showBanner();
			this.imdbId = imdbIdOf(details) || this.imdbId;
			// Notes made before this property, until they are updated
			if (!media.latinTitle) {
				original.empty();
				this.renderOriginalTitle(original, media.title, media.originalTitle, latinTitle(details));
			}
			if (details.tagline && plugin.shows('tagline')) tagline.setText(details.tagline);
			// An old answer, read without a connection, says nothing new
			if (plugin.tmdb.keptOn(details) === null) {
				plugin.details.keepDetails(media, tmdbDetails(details, plugin.settings.keepRoles));
				if (media.type === 'Series') void plugin.details.keepEpisodes(media, details).catch(error => console.warn('Seen & Noted: episodes not kept', error));
			}
			const age = this.ageText(details);
			// The one of the note is the choice of the user, when it says something else
			if (age && (media.age === null || age.age === media.age)) showFacts(age.text);
			this.renderDirectors(directors, media.type, details);
			if (media.companies.length === 0) this.renderStudios(studios, studiosOf(details), media.path);
			// The ones of the note first: they can be a choice of the user
			if (media.networks.length === 0 && media.type === 'Series') this.renderNetworks(network, networksOf(details));
			void this.renderOtherRatings(averages, media.type, details, media);
			message.empty();
			this.tellOld(message, details);
			if (media.type === 'Series') void plugin.details.keepSeasons(current, details).catch(() => { /* The sheet is there */ });
			if (media.type === 'Series') episodes = new EpisodesSection(blocks.episodes, plugin, current, details, () => this.close(), null, this.opened, nextHolder);
			this.renderOnline(blocks, media.type, details, visit);
		}).catch(error => {
			if (visit !== this.visit) return;
			this.renderOffline(blocks.cast, message, media, error);
			if (media.type === 'Series') void plugin.details.showFromNote(current).then(details => {
				if (details && visit === this.visit) episodes = new EpisodesSection(blocks.episodes, plugin, current, details, () => this.close(), null, this.opened, nextHolder);
			});
		});
	}

	private moreActions(media: Media, picker: HTMLElement): Menu {
		const { plugin } = this;
		const menu = new Menu();
		const add = (icon: string, title: string, onClick: () => void) => menu.addItem(item => { item.setIcon(icon).setTitle(title).onClick(onClick); });
		const { tmdbId } = media;
		if (tmdbId !== null) this.linkedActions(media, picker, tmdbId, add);
		else {
			if (plugin.shows('ownPoster')) {
				add('image', t('changePoster'), () => void this.pickPicture(media, picker, 'poster'));
				if (plugin.shows('backdrop')) add('wallpaper', t('changeBanner'), () => void this.pickPicture(media, picker, 'banner'));
			}
			add('search', t('findOnTmdb'), () => this.replaceBy(media));
			const page = readPage(media.foundOn);
			if (page && page.source !== 'cinemeta') add('external-link', t('elsewhereSee', { name: ELSEWHERE_NAMES[page.source] }), () => window.open(media.foundOn));
			if (isImdbId(media.imdbId)) add('external-link', t('seeOnImdb'), () => window.open(`https://www.imdb.com/title/${media.imdbId}/`));
		}
		if (plugin.shows('ownFields')) add('text-cursor-input', t('fields'), () => new FieldsModal(plugin, () => this.show(this.page, this.place())).open());
		if (plugin.shows('moods')) add('smile', t('moodsChange'), () => new TitleMoodsModal(plugin, media).open());
		if (plugin.shows('history')) add('history', t('historyTitle'), () => new HistoryModal(plugin, media).open());
		menu.addSeparator();
		add(CUSTOMIZE_ICON, t('customizeSheet'), () => new FeaturesModal(plugin, hasChanged => {
			if (!hasChanged) return;
			this.show(this.page, this.place());
			this.contentEl.querySelector<HTMLElement>('.seen-and-noted-more-actions')?.focus({ preventScroll: true });
		}, 'sheet').open());
		if (plugin.shows('deleteTitle')) {
			menu.addSeparator();
			add('trash-2', t('deleteTitle'), () => void plugin.run(() => plugin.titles.deleteTitle(media)));
		}
		return menu;
	}

	private replaceBy(media: Media): void {
		const { plugin } = this;
		new AddModal(plugin, media.title, { type: media.type, onPick: id => void plugin.run(async () => {
			new Notice(t('replaced', { title: await plugin.updates.replaceTitle(media, id) }));
		}) }).open();
	}

	// TMDB does not know its episodes: they are only counted
	private renderHandEpisodes(parent: HTMLElement, media: Media): void {
		if (media.type !== 'Series') return;
		const { plugin } = this;
		const hadFocus = parent.contains(activeDocument.activeElement);
		const set = (seen: number) => void plugin.run(() => plugin.titles.edit(media, t('episodesSeen', { count: seen }), handProgress(media, seen)));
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
		if (media.type === 'Series' && media.episodesSeen > 0 && plugin.shows('restartShow')) add('rotate-ccw', t('restartShow'), () => void plugin.run(() => plugin.episodes.restartShow(media)));
		if (plugin.shows('titleLinks')) add('link', t('copyLink'), () => void copyTitleLink(plugin, media.type, tmdbId, media.title));
		add('image', t('changePoster'), () => void this.pickPicture(media, picker, 'poster'));
		if (plugin.shows('backdrop')) add('wallpaper', t('changeBanner'), () => void this.pickPicture(media, picker, 'banner'));
		add('refresh-cw', t('refreshOne'), () => void plugin.run(() => plugin.updates.refreshNote(media)));
		add('replace', t('wrongTitle'), () => this.replaceBy(media));
		add('external-link', t('seeOnTmdb'), () => window.open(`https://www.themoviedb.org/${media.type === 'Movie' ? 'movie' : 'tv'}/${tmdbId}`));
		const { imdbId } = this;
		if (isImdbId(imdbId)) add('external-link', t('seeOnImdb'), () => window.open(`https://www.imdb.com/title/${imdbId}/`));
	}

	// Everything the window shows about a title
	private stateOf(media: Media): string {
		return JSON.stringify([media, this.plugin.library.notes.frontmatter(media)['watch_notes'], this.plugin.library.notes.frontmatter(media)['seen_episodes'], this.plugin.library.notes.frontmatter(media)['skipped_episodes'], this.plugin.library.notes.frontmatter(media)['episode_notes'], this.plugin.library.notes.frontmatter(media)['episode_dates'], this.plugin.library.notes.frontmatter(media)['earlier_runs'], this.plugin.library.notes.frontmatter(media)['rating_details'], this.plugin.library.notes.frontmatter(media)[UNDATED], fieldsOf(this.plugin, media).map(({ name }) => this.plugin.library.notes.frontmatter(media)[name])]);
	}

	private async showPreview(type: MediaType, id: number): Promise<void> {
		const { plugin } = this;
		const visit = this.visit;
		const loading = this.contentEl.createDiv({ cls: 'seen-and-noted-sheet-loading' });
		this.setTitle('');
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
		const { text, setBackdrop } = this.renderHeader(detailsTitle(details), details.poster_path ? pictureUrl(details.poster_path, 'w500') : null);
		setBackdrop(details.backdrop_path ? pictureUrl(details.backdrop_path, 'w1280') : null);
		const small = details.poster_path ? pictureUrl(details.poster_path, 'w185') : null;
		void this.loadTint(small, () => plugin.posters.remoteBitmap(small ?? ''));
		this.renderOriginalTitle(text, detailsTitle(details), toText(properties['original_title']), toText(properties['latin_title']));
		if (details.tagline && plugin.shows('tagline')) text.createDiv({ cls: 'seen-and-noted-tagline', text: details.tagline });
		this.renderPills(text, [
			(details.release_date || details.first_air_date || '').slice(0, 4), details.runtime ? formatDuration(details.runtime) : null,
			plugin.shows('ageRating') ? this.ageText(details)?.text ?? null : null, ...toList(properties['Genre']),
		]);
		const averages = this.renderAverages(text, details.vote_average ?? null);
		const media = parseMedia('', { ...properties, Type: type, Title: detailsTitle(details), 'TMDB ID': id });
		// Before it is added: this is when it matters
		if (media && plugin.warningVotes.usesDogDie()) new WarningPanel(plugin, text.createDiv(), wantedTitle(media), null);
		void this.renderOtherRatings(averages, type, details);
		this.renderDirectors(text.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-crew' }), type, details);
		this.renderStudios(text.createDiv({ cls: 'seen-and-noted-facts' }), studiosOf(details), '');
		if (properties['Available On'] && plugin.shows('whereToWatch')) addJustWatch(text.createDiv({ cls: 'seen-and-noted-facts', text: `${t('whereToWatch')} ${platformNames(toList(properties['Available On']), plugin.settings).join(', ')}` }));

		const actions = text.createDiv({ cls: 'seen-and-noted-actions' });
		void this.renderHome(actions, { type, tmdbId: id, imdbId: imdbIdOf(details) });
		const form = this.contentEl.createDiv();
		const reload = () => { if (visit === this.visit) this.show(this.page); };
		// The new note is not in Obsidian's cache yet: the event brings the page back
		this.onLibraryChange = () => { if (plugin.library.find(type, id)) reload(); };
		actions.createEl('button', { cls: 'mod-cta', text: t('iWatchedIt'), attr: { type: 'button' } }).addEventListener('click', () => {
			actions.hide();
			renderAddForm(form, plugin, type, choices => plugin.titles.addTitle(type, id, choices), () => { form.empty(); actions.show(); }, () => form.empty());
		});
		const later = actions.createEl('button', { text: t('toWatchlist'), attr: { type: 'button' } });
		later.addEventListener('click', () => {
			later.disabled = true;
			void plugin.run(() => plugin.titles.addTitle(type, id, { status: 'Watchlist', rating: null, watched: [] })).then(isAdded => { later.disabled = isAdded; });
		});
		if (plugin.shows('refuse')) {
			const refuse = actions.createEl('button', { attr: { type: 'button' } });
			const paint = () => refuse.setText(t(plugin.suggestions.isRefused(type, id) ? 'takeBack' : 'refuse'));
			paint();
			refuse.addEventListener('click', () => void plugin.run(() => plugin.suggestions.isRefused(type, id) ? plugin.titles.takeBack(type, id) : plugin.titles.refuse({ type, id, title: detailsTitle(details) })).then(paint));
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
		if (media) this.renderAbout(blocks.about, type, id, media, networksOf(details));
		this.renderOnline(blocks, type, details, visit);
		this.tellOld(this.contentEl.createDiv(), details);
	}

	// Without a connection, it is the one of another day
	private tellOld(parent: HTMLElement, answer: object): void {
		const at = this.plugin.tmdb.keptOn(answer);
		if (at !== null) parent.createDiv({ cls: 'seen-and-noted-muted seen-and-noted-offline', text: t('offlineSince', { date: formatDate(toLocalDate(new Date(at))) }) });
	}

	// An empty place for each part, in the order of the user. They are filled as the answers come.
	private renderBlocks(): Record<SheetBlock, HTMLElement> {
		const blocks: Partial<Record<SheetBlock, HTMLElement>> = {};
		for (const name of inOrder(Platform.isPhone ? PHONE_SHEET_BLOCKS : SHEET_BLOCKS, this.plugin.settings.sheetOrder)) blocks[name] = this.contentEl.createDiv({ attr: { 'data-block': name } });
		const all = blocks as Record<SheetBlock, HTMLElement>;
		const first = Object.values(all)[0];
		if (first && this.plugin.shows('sheetShortcuts') && (Platform.isPhone || this.plugin.hasExtra('shortcutsEverywhere'))) {
			this.shortcuts = new Shortcuts(this.contentEl, all, first, this.bar);
			this.modalEl.addClass('has-shortcuts');
		}
		return all;
	}

	// Nice to know, under what is needed to decide. Returns the line of the channel, which can come later.
	private renderAbout(parent: HTMLElement, type: MediaType, id: number | null, media: Media, networks: string[]): HTMLElement {
		const about = parent.createDiv({ cls: 'seen-and-noted-about' });
		const network = about.createDiv({ cls: 'seen-and-noted-facts' });
		if (type === 'Series') this.renderNetworks(network, networks);
		void this.renderBackground(about.createDiv(), type, id, media);
		renderTitleFact(about, this.plugin, media);
		return network;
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

	// What an import kept for the user, if they want to see it here
	private async renderImported(parent: HTMLElement, media: Media): Promise<void> {
		const { plugin, visit } = this;
		const file = plugin.settings.showsImported ? plugin.library.notes.file(media) : null;
		if (!file) return;
		const blocks = readBlocks(await plugin.app.vault.cachedRead(file));
		if (visit !== this.visit) return;
		for (const { from, fields, text } of blocks) {
			const element = section(parent, t('importedFrom', { name: from }));
			element.addClass('seen-and-noted-imported');
			if (fields.length > 0) {
				const list = element.createEl('dl');
				for (const [name, value] of fields) {
					const row = list.createDiv();
					row.createEl('dt', { text: name });
					row.createEl('dd', { text: value });
				}
			}
			if (fields.length > 0 && plugin.shows('ownFields')) element.createEl('button', { cls: 'seen-and-noted-link', text: t('fieldsFromBlock'), attr: { type: 'button' } }).addEventListener('click', () => new FieldsModal(plugin, () => this.show(this.page, this.place())).open());
			if (!text) continue;
			const body = element.createDiv({ cls: 'markdown-rendered' });
			this.drawn.load();
			await MarkdownRenderer.render(plugin.app, text, body, file.path, this.drawn);
			// They are ticked in the note
			body.findAll('input').forEach(input => input.setAttribute('disabled', ''));
			body.addEventListener('click', event => {
				const link = (event.target as Element | null)?.closest('a.internal-link')?.getAttribute('data-href');
				if (!link) return;
				event.preventDefault();
				this.close();
				void plugin.app.workspace.openLinkText(link, file.path, 'tab');
			});
		}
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

	// What the others think, together and in the same style
	private renderAverages(parent: HTMLElement, tmdb: number | null): HTMLElement {
		const line = parent.createDiv({ cls: 'seen-and-noted-pills seen-and-noted-averages' });
		if (tmdb) line.createSpan({ text: `TMDB ${formatNumber(tmdb)}` });
		return line;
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
		if (!plugin.accounts.usesJellyfin()) return;
		const place = actions.createSpan({ cls: 'seen-and-noted-home' });
		const url = await plugin.accounts.jellyfinPage(title).catch(() => null);
		if (url && visit === this.visit) place.createEl('button', { text: t('jellyfinOpen'), attr: { type: 'button' } }).addEventListener('click', () => window.open(url));
	}

	// Only with a key of OMDb. The rest of the sheet does not wait for it.
	private paintRatings(parent: HTMLElement, { imdb, imdbVotes, rottenTomatoes, metacritic }: OtherRatings, imdbId: string): void {
		if (!this.plugin.shows('otherRatings')) return;
		parent.querySelectorAll('[data-other]').forEach(element => element.remove());
		const other = { attr: { 'data-other': '' } };
		if (imdb !== null) {
			const text = `IMDb ${formatNumber(imdb)}${imdbVotes && this.plugin.hasExtra('imdbVotes') ? ` (${formatCount(imdbVotes)})` : ''}`;
			if (isImdbId(imdbId)) parent.createEl('a', { ...other, text, href: `https://www.imdb.com/title/${imdbId}/` });
			else parent.createSpan({ ...other, text });
		}
		if (rottenTomatoes !== null) parent.createSpan({ ...other, text: `Rotten Tomatoes ${formatPercent(rottenTomatoes)}` });
		if (metacritic !== null) parent.createSpan({ ...other, text: `Metacritic ${metacritic}` });
	}

	private async renderOtherRatings(parent: HTMLElement, type: MediaType, details: TmdbDetails, media: Media | null = null): Promise<void> {
		const { plugin, visit } = this;
		const imdbId = imdbIdOf(details);
		if (!plugin.shows('otherRatings') || !isImdbId(imdbId)) return;
		try {
			const { imdb, imdbVotes = null, rottenTomatoes, metacritic }: OtherRatings = plugin.settings.omdbKey.trim() ? await plugin.omdb.ratings(imdbId)
				: { imdb: await plugin.cinemeta.imdbRating(type, imdbId), rottenTomatoes: null, metacritic: null };
			if (visit !== this.visit) return;
			// No answer for one of them: the one of the note stays
			const saved = media ? readKept(plugin.library.notes.frontmatter(media)) : null;
			this.paintRatings(parent, { imdb: imdb ?? saved?.imdb ?? null, imdbVotes, rottenTomatoes: rottenTomatoes ?? saved?.rottenTomatoes ?? null, metacritic: metacritic ?? saved?.metacritic ?? null }, imdbId);
			if (media) plugin.details.keepDetails(media, { imdb, rottenTomatoes, metacritic });
		} catch (error) {
			// The user can do something about these two. The others are not worth a message.
			if (visit === this.visit && error instanceof OmdbError && (error.code === 'invalid-key' || error.code === 'limit')) parent.createDiv({ cls: 'seen-and-noted-facts', text: plugin.describeError(error) });
		}
	}

	// The ones of the note, until Wikidata answers or when it does not
	private paintBackground(parent: HTMLElement, { awards, basedOn }: KeptDetails): void {
		const { plugin } = this;
		if (plugin.shows('sourceBook')) for (const book of basedOn) parent.createDiv({ cls: 'seen-and-noted-facts', text: `${t('basedOn')} ${book}` });
		if (!plugin.shows('awards') || awards.length === 0) return;
		const line = parent.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-awards' });
		setIcon(line.createSpan(), 'trophy');
		line.createDiv({ text: awards.slice(0, plugin.settings.awardsShown).join(' · ') });
	}

	// The awards and the book, from Wikidata. The sheet does not wait for them.
	private async renderBackground(parent: HTMLElement, type: MediaType, id: number | null, media: Media): Promise<void> {
		const { plugin, visit } = this;
		const { title, path } = media;
		// Empty: this title is not in the library
		const saved = path ? readKept(plugin.library.notes.frontmatter(media)) : null;
		if (saved) this.paintBackground(parent, saved);
		if (id === null || (!plugin.shows('awards') && !plugin.shows('sourceBook'))) return;
		const background = await plugin.wikidata.background(type, id);
		if (!background || visit !== this.visit) return;
		// It can miss what it said another day
		if (background.awards.length + background.books.length > 0) parent.empty();
		if (path) plugin.details.keepDetails(media, backgroundDetails(background));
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
				if (isUnnumbered(id)) element.appendText(name);
				else element.createEl('button', { cls: 'seen-and-noted-link', text: name, attr: { type: 'button' } }).addEventListener('click', () => this.go({ kind: 'person', id }));
			});
		};
		// One line is enough when the same people did both
		if (people.length > 0 && people.length === writers.length && people.every(({ id }) => writers.some(writer => writer.id === id))) return line(t('writtenAndDirectedBy'), people);
		line(t(type === 'Movie' ? 'directedBy' : 'createdBy'), people);
		line(t('writtenBy'), writers);
	}

	// A name leads to the other titles of the user, when there are some
	private renderStudios(parent: HTMLElement, names: string[], path: string): void {
		const { plugin } = this;
		if (names.length === 0 || !plugin.shows('sheetStudios')) return;
		parent.setText(`${t('studioLabel', { count: names.length })} `);
		names.forEach((name, i) => {
			if (i > 0) parent.appendText(', ');
			if (!plugin.library.all().some(other => other.path !== path && other.companies.includes(name))) return parent.appendText(name);
			parent.createEl('button', { cls: 'seen-and-noted-link', text: name, attr: { type: 'button', 'aria-label': t('studioOthers', { name }) } }).addEventListener('click', () => {
				this.close();
				void plugin.navigator.searchLibrary(`studio:"${name}"`);
			});
		});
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

		// A field that is removed does not always say that it lost the focus
		this.releaseQuote();
		this.keepStop = () => {};
		parent.empty();
		const element = section(parent, t('yourOpinion'));
		element.addClass('seen-and-noted-opinion');
		new Setting(element).setClass('seen-and-noted-line').setClass('has-status').setName(t('status')).addDropdown(dropdown => {
			shownStatuses(plugin.settings.hiddenStatuses, media.statusText, media.type).forEach(status => { dropdown.addOption(status, statusLabel(status) || '—'); });
			dropdown.setValue(media.statusText).onChange(status => void plugin.run(() => plugin.titles.setStatus(media, status, null)));
			dropdown.selectEl.dataset['field'] = 'status';
		});
		if (plugin.shows('ratings')) starInput(new Setting(element).setName(t('rating')).controlEl, plugin, media.rating, value => void plugin.run(() => plugin.titles.setRating(media, value)), true, undefined, 'rating');
		if (plugin.shows('ratings') && plugin.settings.usesCriteria) this.renderCriteria(element, media, () => this.renderOpinion(parent, plugin.library.at(media.path) ?? media));

		const note = plugin.library.notes.frontmatter(media);
		const viewings = parseViewings(note).reverse();
		const today = toLocalDate(new Date());
		if (media.type === 'Movie' && plugin.shows('viewingStart') && (media.started || media.status === 'In Progress')) this.renderMovieStart(element, media, today);
		if (media.type === 'Movie' && plugin.shows('stoppedAt') && (media.stoppedAt || ['In Progress', 'Paused'].includes(media.status))) this.renderStop(element, media);
		const undated = undatedTimes(note);
		const times = plugin.hasExtra('timesSeen') ? timesSeen(note, media.type) : 0;
		const estimate = media.isDateEstimated ? media.watched[0] : undefined;
		const add = new Setting(element).setClass('seen-and-noted-add-viewing').setName(t('viewings')).setDesc(viewings.length + undated > 0 ? '' : estimate ? t('estimatedViewing', { date: formatDate(estimate) }) : t('noViewing'));
		if (times > 0) add.nameEl.createSpan({ cls: 'seen-and-noted-muted seen-and-noted-times', text: t('seenTimes', { count: times }) });
		const showDate = (isShown: boolean) => {
			this.isDateShown = isShown;
			this.renderOpinion(parent, plugin.library.at(media.path) ?? media);
			parent.querySelector<HTMLElement>(`[data-field="${isShown ? 'date' : 'new-date'}"]`)?.focus();
		};
		// The date of today, always there, would look like the one of a viewing
		if (this.isDateShown) {
			// Begun one evening and finished another: both days are asked together
			const hasStart = media.type === 'Movie' && plugin.shows('viewingStart');
			if (hasStart) add.settingEl.addClass('has-start');
			const day = (label: string) => hasStart ? add.controlEl.createEl('label', { cls: 'seen-and-noted-viewing-day', text: label }) : add.controlEl;
			const start = hasStart ? day(t('startedOn')).createEl('input', { type: 'date', value: media.started ?? '', attr: { max: today, 'data-field': 'date-start' } }) : null;
			const input = day(t('finishedOn')).createEl('input', { type: 'date', value: today, attr: { max: today, 'aria-label': t(hasStart ? 'finishedOn' : 'viewingDate'), 'data-field': 'date' } });
			const save = () => void plugin.run(() => plugin.titles.addViewing(media, input.value, start?.value ?? '')).then(isAdded => { if (isAdded && input.isConnected) showDate(false); });
			for (const field of [start, input]) field?.addEventListener('keydown', event => { if (event.key === 'Enter') save(); });
			add.descEl.empty();
			add.descEl.createEl('button', { cls: 'seen-and-noted-link', text: t('dateUnknown'), attr: { type: 'button' } })
				.addEventListener('click', () => void plugin.run(() => plugin.titles.addUndated(media)).then(isAdded => { if (isAdded && add.settingEl.isConnected) showDate(false); }));
			add.addButton(button => button.setButtonText(t('save')).setCta().onClick(save));
			add.addExtraButton(button => button.setIcon('x').setTooltip(t('stopEditing')).onClick(() => showDate(false)));
		} else {
			// Beside the field, it would look like the button that saves the date being typed
			if (estimate) add.addButton(button => button.setButtonText(t('keepDate', { date: formatDate(estimate) })).onClick(() => void plugin.run(() => plugin.titles.addViewing(media, estimate))));
			add.addButton(button => {
				button.setButtonText(t('addViewing')).onClick(() => showDate(true));
				button.buttonEl.dataset['field'] = 'new-date';
			});
		}

		for (const viewing of viewings) {
			const row = element.createDiv({ cls: 'seen-and-noted-viewing is-dated' });
			const date = formatDate(viewing.date);
			const isStartOn = plugin.shows('viewingStart');
			const isStartOpen = isStartOn && this.startsShown.has(viewing.date);
			if (isStartOn) {
				// The date is where one looks to change it
				const days = viewing.started ? formatDates(viewing.started, viewing.date) : date;
				const button = row.createEl('button', { cls: 'seen-and-noted-viewing-date', attr: { type: 'button', 'aria-label': t(viewing.started ? 'editStart' : 'addStart', { date: days }), 'aria-expanded': String(isStartOpen), 'data-field': `day-${viewing.date}` } });
				// On two lines, the dash stays with the first day
				const label = button.createDiv();
				label.createSpan({ text: days.replace(' – ', '\u00a0– ') });
				// Said in words: a date alone does not look like something to click
				if (media.type === 'Movie' && !viewing.started && !isStartOpen) label.createSpan({ cls: 'seen-and-noted-start-hint', text: t('startHint') });
				button.addEventListener('click', () => {
					if (isStartOpen) this.startsShown.delete(viewing.date);
					else this.startsShown.add(viewing.date);
					this.renderOpinion(parent, media);
					parent.querySelector<HTMLElement>(`[data-field="${isStartOpen ? 'day' : 'from'}-${viewing.date}"]`)?.focus();
				});
			} else row.createSpan({ cls: 'seen-and-noted-viewing-date', text: date });
			if (plugin.shows('viewingNotes')) this.renderViewingNote(row, media, viewing, date, hasOwnRating(viewing, viewings));
			else row.addClass('is-plain');
			const people = viewing.people ?? [];
			const place = viewing.place ?? '';
			const hasCompany = people.length > 0 || place !== '';
			const isCompanyOn = plugin.shows('company');
			const isOpen = this.detailsShown.has(viewing.date);
			const needsCompany = isCompanyOn && !hasCompany;
			if (!isOpen && needsCompany) {
				iconButton(row, 'users', t('addCompany', { date }), () => {
					this.detailsShown.add(viewing.date);
					this.renderOpinion(parent, media);
					parent.querySelector<HTMLElement>(`[data-field="with-${viewing.date}"]`)?.focus();
				});
			}
			// Beside a date being chosen, it would look like the button that closes
			if (!isStartOpen) iconButton(row, 'x', t('removeDate', { date }), () => void plugin.run(() => plugin.titles.removeViewing(media, viewing.date)));
			if (isStartOpen) this.renderStart(row, media, viewing, () => this.renderOpinion(parent, plugin.library.at(media.path) ?? media));
			if (!isCompanyOn || (!hasCompany && !isOpen)) continue;
			const inputs = companyInputs(element.createDiv({ cls: 'seen-and-noted-viewing seen-and-noted-company-row' }), plugin, people, place);
			inputs.people.dataset['field'] = `with-${viewing.date}`;
			inputs.place.dataset['field'] = `at-${viewing.date}`;
			inputs.people.addEventListener('change', () => void plugin.run(() => plugin.titles.editViewing(media, viewing.date, { people: toList(inputs.people.value) })));
			inputs.place.addEventListener('change', () => void plugin.run(() => plugin.titles.editViewing(media, viewing.date, { place: inputs.place.value.trim() })));
		}
		// Under the dates: older, most of the time
		if (undated > 0) {
			const row = element.createDiv({ cls: 'seen-and-noted-viewing is-dated is-plain' });
			row.createSpan({ cls: 'seen-and-noted-viewing-date', text: t('undatedTimes', { count: undated }) });
			iconButton(row, 'x', t(undated > 1 ? 'removeOneUndated' : 'removeUndated'), () => void plugin.run(() => plugin.titles.removeUndated(media)));
		}
		// What is empty is one button beside the title: the line comes with something to show
		const heading = element.querySelector('h3');
		const shortcut = (icon: string, text: string, label: string, onClick: () => void) => {
			const button = createEl('button', { cls: 'seen-and-noted-heading-button seen-and-noted-pick', attr: { type: 'button', 'aria-label': label } });
			setIcon(button.createSpan(), icon);
			button.appendText(text);
			button.addEventListener('click', onClick);
			heading?.addClass('has-button');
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
				plan.addExtraButton(button => button.setIcon('x').setTooltip(t('unplan')).onClick(() => void plugin.run(() => plugin.titles.plan(media, null))));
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
		if ((field?.instanceOf(HTMLInputElement) || field?.instanceOf(HTMLTextAreaElement)) && typed !== null && field.value !== typed) {
			field.value = typed;
			field.dispatchEvent(new Event('input'));
		}
		field?.focus();
	}

	// Folded: what was given. Open: one line of stars for each criterion.
	private renderCriteria(parent: HTMLElement, media: Media, redraw: () => void): void {
		const { plugin } = this;
		const given = parseCriteria(plugin.library.notes.frontmatter(media)['rating_details']);
		const names = criteriaOf(plugin.settings.criteria, given);
		if (names.length === 0) return;
		const ratingOf = (name: string) => given.find(one => isSameCriterion(one.name, name))?.rating ?? null;
		const isOpen = this.isCriteriaShown;
		const summary = isOpen ? '' : names.flatMap(name => { const rating = ratingOf(name); return rating === null ? [] : `${name} ${formatRating(rating)}`; }).join(' · ');
		const box = parent.createDiv({ cls: 'seen-and-noted-criteria' });
		new Setting(box).setName(t('criteriaTitle')).setDesc(summary).addButton(button => {
			button.setButtonText(t(isOpen ? 'criteriaClose' : given.length > 0 ? 'criteriaEdit' : 'rate')).onClick(() => {
				this.isCriteriaShown = !isOpen;
				redraw();
				this.contentEl.querySelector<HTMLElement>('[data-field="criteria"]')?.focus();
			});
			button.buttonEl.dataset['field'] = 'criteria';
			button.buttonEl.setAttribute('aria-expanded', String(isOpen));
		});
		if (!isOpen) return;
		const rows = box.createDiv({ cls: 'seen-and-noted-columns-2' });
		for (const name of names) starInput(new Setting(rows).setClass('seen-and-noted-criterion').setName(name).controlEl, plugin, ratingOf(name), rating => void plugin.run(() => plugin.userFields.setCriterion(media, name, rating)), false, text => `${name} · ${text}`, `criterion-${name}`);
		const average = criteriaAverage(given);
		if (average === null || plugin.settings.criteriaAverage !== 'suggest') return;
		const line = box.createDiv({ cls: 'seen-and-noted-next' });
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('criteriaMean', { rating: formatRating(average) }) });
		const rounded = givable(average);
		if (rounded !== media.rating) line.createEl('button', { cls: 'seen-and-noted-link', text: t('criteriaTake', { rating: formatRating(rounded) }), attr: { type: 'button' } }).addEventListener('click', () => void plugin.run(() => plugin.titles.setRating(media, rounded)));
	}

	// The first day of a movie in progress
	private renderMovieStart(parent: HTMLElement, media: Media, today: string): void {
		const { plugin } = this;
		const saved = media.started ?? '';
		const typed = this.typedStart?.path === media.path ? this.typedStart.value : saved;
		const { controlEl } = new Setting(parent).setClass('seen-and-noted-movie-start').setName(t('startedOn'));
		const input = controlEl.createEl('input', { type: 'date', value: typed, attr: { max: today, 'aria-label': t('startedOn'), 'data-field': 'started' } });
		const set = (date: string | null) => void plugin.run(() => plugin.titles.setMovieStart(media, date)).then(isDone => {
			if (!isDone) return;
			this.typedStart = null;
			update();
		});
		const save = controlEl.createEl('button', { cls: 'mod-cta', text: t('episodeSaveDate'), attr: { type: 'button' } });
		save.addEventListener('click', () => set(input.value));
		const remove = saved ? iconButton(controlEl, 'x', t('removeStartDay'), () => set(null)) : null;
		// A date typed by hand is not whole before the end: the button to save it takes the place of the cross
		const update = () => {
			const isChanged = input.value !== '' && input.value !== saved && this.typedStart !== null;
			save.toggle(isChanged);
			remove?.toggle(!isChanged);
		};
		input.addEventListener('input', () => {
			// Kept when the rest of the sheet changes
			this.typedStart = input.value && input.value !== saved ? { path: media.path, value: input.value } : null;
			update();
		});
		input.addEventListener('keydown', event => { if (event.key === 'Enter' && this.typedStart) set(input.value); });
		update();
	}

	// Hours and minutes, like on the player. Saved when the user leaves them.
	private renderStop(parent: HTMLElement, media: Media): void {
		const { plugin } = this;
		const { stoppedAt } = media;
		const left = minutesLeft(media);
		const { controlEl } = new Setting(parent).setClass('seen-and-noted-movie-stop').setName(t('stoppedAt')).setDesc(left === null ? '' : t('movieLeft', { time: formatDuration(left) }));
		const field = (name: string, value: number, max: string, unit: string, label: string) => {
			const input = controlEl.createEl('input', { type: 'number', value: stoppedAt === null ? '' : String(value), attr: { min: '0', max, inputmode: 'numeric', placeholder: '0', 'aria-label': label, 'data-field': name } });
			controlEl.createSpan({ cls: 'seen-and-noted-muted', text: unit });
			return input;
		};
		const hours = field('stop-hours', Math.floor((stoppedAt ?? 0) / 60), '9', 'h', t('stopHours'));
		const minutes = field('stop-minutes', (stoppedAt ?? 0) % 60, '59', 'min', t('stopMinutes'));
		const save = () => {
			const typed = Math.max(0, Math.round(Number(hours.value) * 60 + Number(minutes.value))) || null;
			if (typed !== stoppedAt) void plugin.run(() => plugin.titles.setStop(media, typed));
		};
		this.keepStop = save;
		controlEl.addEventListener('focusout', ({ relatedTarget }) => {
			// From the hours to the minutes, or redrawn
			if (relatedTarget === hours || relatedTarget === minutes || !controlEl.isConnected) return;
			save();
		});
		controlEl.addEventListener('keydown', event => { if (event.key === 'Enter') save(); });
	}

	private renderStart(parent: HTMLElement, media: Media, { date, started }: Viewing, redraw: () => void): void {
		const { plugin } = this;
		// Right under the date, before a comment that can be long. Often a movie that went past midnight: the evening before is proposed.
		parent.addClass('is-start-open');
		const row = parent.createDiv({ cls: 'seen-and-noted-start-row' });
		const label = row.createEl('label', { text: t('startedOn') });
		const input = label.createEl('input', { type: 'date', value: started ?? dayBefore(date), attr: { max: dayBefore(date), 'data-field': `from-${date}` } });
		const close = () => {
			this.startsShown.delete(date);
			redraw();
			this.contentEl.querySelector<HTMLElement>(`[data-field="day-${date}"]`)?.focus();
		};
		const save = (value: string | null) => void plugin.run(() => plugin.titles.setStart(media, date, value)).then(isDone => { if (isDone) close(); });
		// A date typed by hand is not whole before the end: a button saves it, once it changed
		const buttons = row.createDiv({ cls: 'seen-and-noted-start-buttons' });
		const button = buttons.createEl('button', { text: t('episodeSaveDate'), attr: { type: 'button' } });
		button.addEventListener('click', () => save(input.value));
		const update = () => button.toggle(input.value !== '' && input.value !== started);
		input.addEventListener('input', update);
		update();
		buttons.createEl('button', { text: t('stopEditing'), attr: { type: 'button' } }).addEventListener('click', close);
		if (started) row.createEl('button', { cls: 'seen-and-noted-link', text: t('removeStart'), attr: { type: 'button' } }).addEventListener('click', () => save(null));
	}

	private renderViewingNote(row: HTMLElement, media: Media, viewing: Viewing, date: string, isRated: boolean): void {
		const { plugin } = this;
		if (isRated && plugin.shows('ratings')) starInput(row, plugin, viewing.rating, rating => void plugin.run(() => plugin.titles.editViewing(media, viewing.date, { rating })), false, rating => t('ratingThatDay', { rating }), `rating-${viewing.date}`);
		const comment = row.createEl('textarea', { cls: 'seen-and-noted-comment', text: viewing.comment, attr: { rows: '1', placeholder: t('comment'), 'aria-label': `${t('comment')} ${date}`, 'data-field': `comment-${viewing.date}` } });
		comment.addEventListener('change', () => void plugin.run(() => plugin.titles.editViewing(media, viewing.date, { comment: comment.value })));
	}

	private renderQuotes(parent: HTMLElement, media: Media): void {
		const { plugin } = this;
		const change = (what: 'change.quoteAdded' | 'change.quoteEdited' | 'change.quoteRemoved', edit: (quotes: string[]) => string[]) => plugin.run(() => plugin.titles.edit(media, t(what), current => ({ quotes: edit(readQuotes(current)) })));
		const setting = new Setting(parent).setName(t('quotes')).setClass('seen-and-noted-add-quote');
		const input = setting.controlEl.createEl('input', { type: 'text', placeholder: t('quoteExample'), attr: { 'aria-label': t('addQuote'), 'data-field': 'quote' } });
		const add = () => {
			const text = input.value.replace(/\s+/g, ' ').trim();
			input.value = '';
			if (text) void change('change.quoteAdded', quotes => quotes.includes(text) ? quotes : [...quotes, text]);
		};
		input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) add(); });
		setting.addExtraButton(button => button.setIcon('plus').setTooltip(t('addQuote')).onClick(add));
		if (plugin.shows('quoteSearch') && media.tmdbId !== null) setting.addButton(button => button.setButtonText(t('findQuotes')).onClick(() => new QuoteModal(plugin, media).open()));
		for (const text of media.quotes) {
			const row = parent.createDiv({ cls: 'seen-and-noted-viewing seen-and-noted-own-quote' });
			const show = () => {
				this.releaseQuote();
				row.empty();
				row.createEl('blockquote', { cls: 'seen-and-noted-quote-text', text });
				const pencil = iconButton(row, 'pencil', t('editQuote'), () => {
					this.editedQuotes.set(text, text);
					const field = edit(text);
					field.focus();
					field.setSelectionRange(text.length, text.length);
				});
				iconButton(row, 'x', t('removeQuote'), () => void change('change.quoteRemoved', quotes => quotes.filter(other => other !== text)));
				return pencil;
			};
			const edit = (value: string) => {
				row.empty();
				const field = row.createEl('textarea', { text: value, attr: { rows: '1', 'aria-label': t('editQuote'), 'data-field': `quote-${text}` } });
				const stop = () => {
					this.editedQuotes.delete(text);
					show().focus();
				};
				const store = () => {
					const after = field.value.replace(/[^\S\n]+/g, ' ').trim();
					if (!after) return;
					if (after === text) return stop();
					// Closed first: saving draws the sheet again
					this.editedQuotes.delete(text);
					void change('change.quoteEdited', quotes => replaceQuote(quotes, text, after)).then(isDone => { if (!isDone) this.editedQuotes.set(text, field.value); });
				};
				// Escape closes the correction, not the sheet
				const scope = new Scope(this.scope);
				scope.register([], 'Escape', () => {
					stop();
					return false;
				});
				field.addEventListener('focus', () => {
					this.releaseQuote();
					plugin.app.keymap.pushScope(scope);
					this.releaseQuote = () => plugin.app.keymap.popScope(scope);
				});
				field.addEventListener('blur', () => this.releaseQuote());
				const buttons = row.createDiv({ cls: 'seen-and-noted-quote-actions' });
				buttons.createEl('button', { text: t('stopEditing'), attr: { type: 'button' } }).addEventListener('click', stop);
				const save = buttons.createEl('button', { cls: 'mod-cta', text: t('episodeSaveDate'), attr: { type: 'button' } });
				save.addEventListener('click', store);
				field.addEventListener('input', () => {
					this.editedQuotes.set(text, field.value);
					save.disabled = !field.value.trim();
				});
				field.addEventListener('keydown', event => {
					if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
						event.preventDefault();
						store();
					}
				});
				save.disabled = !value.trim();
				return field;
			};
			const draft = this.editedQuotes.get(text);
			if (draft === undefined) show();
			else edit(draft);
		}
	}

	private renderOnline(blocks: Record<SheetBlock, HTMLElement>, type: MediaType, details: TmdbDetails, visit: number): void {
		this.renderReleases(blocks.facts, type, details);
		if (!isUnnumbered(details.id)) this.renderComments(blocks.comments, type, details.id);
		const cast = details.credits?.cast ?? [];
		// Without a key there is neither a photo nor a page: their names are enough
		if (cast.length > 0 && cast.every(({ id }) => isUnnumbered(id))) {
			if (this.plugin.shows('cast')) section(blocks.cast, t('cast')).createDiv({ cls: 'seen-and-noted-facts', text: cast.map(({ name }) => name).join(', ') });
		} else if (cast.length > 0 && this.plugin.shows('cast')) {
			const strip = section(blocks.cast, t('cast')).createDiv({ cls: 'seen-and-noted-strip' });
			const { opened } = this;
			const add = (member: typeof cast[number]) => {
				const person = strip.createEl('button', { cls: 'seen-and-noted-tile seen-and-noted-person', attr: { type: 'button' } });
				renderPoster(person, member.profile_path ? pictureUrl(member.profile_path, 'w185') : null, member.name);
				person.createDiv({ cls: 'seen-and-noted-card-title', text: member.name, attr: { title: member.name } });
				if (member.character) person.createDiv({ cls: 'seen-and-noted-card-line', text: member.character, attr: { title: member.character } });
				person.addEventListener('click', () => this.go({ kind: 'person', id: member.id }));
				return person;
			};
			cast.slice(0, opened.has('cast') ? cast.length : CAST).forEach(add);
			if (cast.length > CAST && !opened.has('cast')) {
				const more = strip.createEl('button', { cls: 'seen-and-noted-tile is-others', text: t('castOthers', { count: cast.length - CAST }), attr: { type: 'button' } });
				more.addEventListener('click', () => {
					opened.add('cast');
					more.remove();
					// The keyboard goes on from the first one that was hidden
					cast.slice(CAST).map(add)[0]?.focus({ preventScroll: true });
				});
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
				void this.plugin.navigator.openAlike({ type, id: details.id, title: detailsTitle(details) });
			});
		}
	}

	private renderComments(parent: HTMLElement, type: MediaType, id: number): void {
		const { plugin } = this;
		if (plugin.shows('comments') && plugin.trakt.hasComments()) renderComments(section(parent, t('comments')), plugin, type, id);
	}

	private renderKeptCast(cast: HTMLElement, media: Media): void {
		const roles = readKept(this.plugin.library.notes.frontmatter(media)).roles.map(splitRole);
		if (this.plugin.shows('cast') && roles.length > 0) {
			const list = section(cast, t('cast')).createEl('ul', { cls: 'seen-and-noted-roles' });
			const others = media.cast.filter(name => !roles.some(role => role.name === name)).map(name => ({ name, role: '' }));
			for (const { name, role } of [...roles, ...others]) {
				const item = list.createEl('li');
				item.createSpan({ text: name });
				if (role) item.createSpan({ cls: 'seen-and-noted-muted', text: role });
			}
		} else if (this.plugin.shows('cast') && media.cast.length > 0) section(cast, t('cast')).createDiv({ cls: 'seen-and-noted-facts', text: media.cast.join(', ') });
	}

	// The site that knows a title that TMDB does not have, until TMDB has it too
	private renderFoundOn(message: HTMLElement, media: Media, visit: number): void {
		const { plugin } = this;
		const page = readPage(media.foundOn);
		if (page?.source === 'tvdb') addTvdb(message);
		else if (page) message.createDiv({ cls: 'seen-and-noted-dogdie' }).createEl('a', { text: t('elsewhereFrom', { name: ELSEWHERE_NAMES[page.source] }), href: media.foundOn });
		void plugin.details.nowOnTmdb(media).catch(() => null).then(found => {
			if (!found || visit !== this.visit) return;
			const line = createDiv({ cls: 'seen-and-noted-now' });
			line.createDiv({ text: `${t('elsewhereNow')} ${t('elsewhereNowHelp')}` });
			const button = line.createEl('button', { text: t('elsewhereNowLink'), attr: { type: 'button' } });
			button.addEventListener('click', () => {
				button.disabled = true;
				void plugin.run(async () => { new Notice(t('replaced', { title: await plugin.updates.replaceTitle(media, found.id) })); }).then(isDone => { button.disabled = isDone; });
			});
			this.contentEl.querySelector('[data-block]')?.before(line);
		});
	}

	private renderOffline(cast: HTMLElement, message: HTMLElement, media: Media, error: unknown): void {
		message.empty();
		this.renderKeptCast(cast, media);
		const reason = this.plugin.describeError(error);
		// The connection is fine when TMDB says that it no longer has the title
		const isGone = error instanceof TmdbError && error.code === 'not-found';
		// Known before reading the rest: this will not come back with the connection
		if (isGone) this.contentEl.querySelector('[data-block]')?.before(message);
		message.createDiv({ cls: 'seen-and-noted-muted seen-and-noted-offline', text: isGone ? t('goneFromTmdb') : t('onlineUnavailable', { reason }) });
	}

	private async pickPicture(media: Media, parent: HTMLElement, kind: 'poster' | 'banner'): Promise<void> {
		const { plugin, visit } = this;
		const isOpen = parent.dataset['kind'] === kind && parent.hasChildNodes();
		const close = () => {
			parent.empty();
			this.paintPictures = () => {};
		};
		close();
		if (isOpen) return;
		parent.dataset['kind'] = kind;
		const isBanner = kind === 'banner';
		const label = t(isBanner ? 'changeBanner' : 'changePoster');
		const element = section(parent, label);
		const line = element.createDiv({ cls: 'seen-and-noted-next' });
		// Works offline too
		if (plugin.shows('ownPoster')) this.renderOwnPicture(line, media, kind);
		const paints: ((media: Media) => void)[] = [];
		if (isBanner) {
			const reset = line.createEl('button', { text: t(media.tmdbId === null ? 'bannerRemove' : 'bannerReset'), attr: { type: 'button' } });
			reset.addEventListener('click', () => void plugin.run(() => plugin.pictures.setBanner(media, null)));
			paints.push(({ banner }) => reset.toggle(banner !== ''));
			paints.push(this.renderPosition(element, media));
		}
		line.createEl('button', { cls: 'seen-and-noted-done', text: t('picturesDone'), attr: { type: 'button' } }).addEventListener('click', close);

		let shown = media;
		const paint = (updated: Media) => {
			shown = updated;
			paints.forEach(show => show(updated));
		};
		this.paintPictures = paint;
		paint(media);
		const id = media.tmdbId;
		if (id === null) return;
		const list = element.createDiv({ cls: 'seen-and-noted-strip', text: t('loading') });
		const isDone = await plugin.run(async () => {
			const usual = isBanner ? (await plugin.tmdb.details(media.type, id, true)).backdrop_path : null;
			const pictures = await plugin.tmdb.pictures(media.type, id, isBanner ? 'backdrops' : 'posters');
			// Closed or left while waiting
			if (visit !== this.visit || !list.isConnected) return;
			list.empty();
			if (pictures.length === 0) list.setText(t(isBanner ? 'noBanner' : 'noPoster'));
			const tiles = pictures.map((path, i) => {
				const tile = list.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button', 'aria-label': `${label} ${i + 1}` } });
				tile.toggleClass('is-wide', isBanner);
				renderPoster(tile, pictureUrl(path, isBanner ? 'w300' : 'w185'), '');
				tile.addEventListener('click', () => void plugin.run(() => isBanner ? plugin.pictures.setBanner(media, path === usual ? null : path) : plugin.pictures.setPoster(media, path)));
				return { tile, path };
			});
			paints.push(({ poster, banner }) => {
				const chosen = isBanner ? banner || usual || '' : poster;
				tiles.forEach(({ tile, path }) => {
					tile.toggleClass('is-current', chosen.endsWith(path));
					tile.setAttribute('aria-pressed', String(chosen.endsWith(path)));
				});
			});
			paint(shown);
		});
		if (!isDone) list.remove();
	}

	// Moves under the eyes of the user, written once the slider is let go
	private renderPosition(parent: HTMLElement, media: Media): (media: Media) => void {
		const { plugin } = this;
		const line = parent.createDiv({ cls: 'seen-and-noted-position' });
		line.createSpan({ text: t('bannerPosition') });
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('bannerTop') });
		const slider = line.createEl('input', { type: 'range', attr: { min: 0, max: 100, step: 5, 'aria-label': t('bannerPosition') } });
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('bannerBottom') });
		slider.addEventListener('input', () => this.placeBanner(Number(slider.value)));
		slider.addEventListener('change', () => void plugin.run(() => plugin.pictures.setBannerPosition(media, Number(slider.value))));
		return ({ bannerPosition }) => { slider.value = String(bannerPosition ?? BANNER_POSITION); };
	}

	private async useOwnPicture(media: Media, kind: PictureKind, file: File): Promise<void> {
		const data = await file.arrayBuffer();
		await (kind === 'banner' ? this.plugin.pictures.setOwnBanner(media, data) : this.plugin.pictures.setOwnPoster(media, data));
	}

	private renderOwnPicture(line: HTMLElement, media: Media, kind: 'poster' | 'banner'): void {
		const input = line.createEl('input', { type: 'file', cls: 'is-hidden', attr: { accept: 'image/*' } });
		const button = line.createEl('button', { text: t('ownPosterChoose'), attr: { type: 'button' } });
		button.addEventListener('click', () => input.click());
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('ownPosterHelp') });
		input.addEventListener('change', () => {
			const [file] = Array.from(input.files ?? []);
			if (!file) return;
			button.disabled = true;
			void this.plugin.run(async () => {
				await this.useOwnPicture(media, kind, file);
			}).then(() => {
				button.disabled = false;
				input.value = '';
			});
		});
	}


	// ---------- People

	private async showPerson(id: number): Promise<void> {
		const { plugin, contentEl } = this;
		const visit = this.visit;
		this.setTitle('');
		const header = contentEl.createDiv({ cls: 'seen-and-noted-header is-person' });
		const loading = contentEl.createDiv({ cls: 'seen-and-noted-muted', text: t('loading') });
		try {
			const person = await plugin.tmdb.person(id);
			if (visit !== this.visit) return;
			loading.remove();
			renderPoster(header.createDiv({ cls: 'seen-and-noted-header-poster' }), person.photoPath && pictureUrl(person.photoPath, 'w342'), person.name);
			const text = header.createDiv({ cls: 'seen-and-noted-header-text' });
			text.createEl('h2', { cls: 'seen-and-noted-person-name', text: person.name });
			this.renderFacts(text, [person.born && t('born', { date: formatDate(person.born) }), person.died && t('died', { date: formatDate(person.died) })]);
			const summary = text.createDiv({ cls: 'seen-and-noted-facts' });
			const isFollowed = () => plugin.settings.followed.some(followed => followed.id === id);
			// Nothing new to expect from the dead, except to stop following them
			const actions = text.createDiv({ cls: 'seen-and-noted-actions' });
			if (plugin.shows('follow') && person.name && (!person.died || isFollowed())) {
				const button = actions.createEl('button', { attr: { type: 'button' } });
				const update = () => button.setText(t(isFollowed() ? 'unfollow' : 'follow'));
				update();
				button.addEventListener('click', () => void plugin.run(async () => {
					plugin.settings.followed = toggleFollowed(plugin.settings.followed, person);
					update();
					await plugin.saveSettings();
					if (isFollowed()) new Notice(t('followDone'));
				}));
			}
			if (plugin.shows('personPages') && person.name) {
				const hasNote = plugin.personPages.find(person) !== null;
				actions.createEl('button', { text: t(hasNote ? 'personOpenNote' : 'personMakeNote'), attr: { type: 'button' } }).addEventListener('click', () => void plugin.run(async () => {
					const file = await plugin.personPages.create(person);
					this.close();
					await plugin.app.workspace.getLeaf('tab').openFile(file);
				}));
			}
			if (person.biography) contentEl.createEl('p', { cls: 'seen-and-noted-overview is-clamped', text: person.biography });

			const list = contentEl.createDiv();
			const { opened } = this;
			const render = () => {
				const known = person.credits.flatMap(credit => plugin.library.find(credit.type, credit.id) ?? []);
				const seen = known.filter(({ status }) => status !== 'Watchlist');
				const ratings = seen.flatMap(({ rating }) => rating === null ? [] : [rating]);
				summary.setText([t('personSeen', { count: seen.length }),
					ratings.length > 0 ? t('personAverage', { rating: ratingText(ratings.reduce((a, b) => a + b, 0) / ratings.length) }) : ''].filter(Boolean).join(' · '));
				list.empty();
				// Seen first, then the best known
				const isKnown = (credit: SearchResult) => plugin.library.find(credit.type, credit.id) ? 0 : 1;
				const tiles = (parent: HTMLElement, credits: typeof person.credits, part: string) => {
					const shown = opened.has(part) ? credits.length : CREDITS;
					const grid = parent.createDiv({ cls: 'seen-and-noted-tiles', attr: { 'data-part': part } });
					[...credits].sort((a, b) => isKnown(a) - isKnown(b)).slice(0, shown)
						.forEach(credit => renderTile(grid, plugin, credit, [credit.year, (credit.isCast ? credit.role : t(`job.${jobOf(credit.role)}`)) || typeLabel(credit)].filter(Boolean).join(' · '), () => this.openTitle(credit)));
					if (credits.length <= shown) return;
					const more = parent.createEl('button', { cls: 'seen-and-noted-more', text: t('showOthers', { count: credits.length - shown }), attr: { type: 'button' } });
					more.addEventListener('click', () => {
						opened.add(part);
						const { scrollTop } = contentEl;
						render();
						contentEl.scrollTop = scrollTop;
						// The keyboard goes on from the first one that was hidden
						list.querySelectorAll<HTMLElement>(`[data-part="${part}"] button`)[shown]?.focus({ preventScroll: true });
					});
				};
				// Talk shows and documentaries would hide the films. Someone who only does that has nothing to hide.
				const own = plugin.shows('selfRoles') ? person.credits.filter(({ isSelf }) => isSelf) : [];
				const parts = person.credits.filter(credit => !own.includes(credit));
				tiles(section(list, t('filmography'), String((parts.length > 0 ? parts : own).length)), parts.length > 0 ? parts : own, 'parts');
				if (parts.length === 0 || own.length === 0) return;
				const others = list.createEl('details', { cls: 'seen-and-noted-section seen-and-noted-own-roles' });
				others.open = opened.has('ownRoles');
				others.addEventListener('toggle', () => { opened[others.open ? 'add' : 'delete']('ownRoles'); });
				others.createEl('summary', { text: `${t('ownRoles')} (${own.length})` });
				tiles(others, own, 'own');
			};
			render();
			this.tellOld(contentEl.createDiv(), person);
			this.onLibraryChange = render;
		} catch (error) {
			if (visit === this.visit) loading.setText(plugin.describeError(error));
		}
	}
}
