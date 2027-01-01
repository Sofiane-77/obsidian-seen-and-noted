import { pictureUrl } from '../domain/poster';
import { Menu, Notice, setIcon, Setting } from 'obsidian';
import { isSeen } from '../domain/stats';
import { COUNTRIES } from '../domain/countries';
import { LANGUAGES } from '../domain/languages';
import { toLocalDate } from '../domain/dates';
import { titleLink } from '../domain/titleLink';
import { menuStatuses, WATCHED_STATUSES, type Media, type MediaType } from '../domain/media';
import { countryLabel, defaultLanguage, languageLabel, formatDate, formatDuration, formatNumber, statusLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import { LIST_INFO, type CardInfo, type ListInfo } from '../settings';
import type { SearchResult } from '../domain/searchResult';
import { ListPicker } from './listPicker';
import { PlanModal } from './planModal';
import { renderStars } from './stars';

export function renderPoster(parent: HTMLElement, source: string | null, title: string): HTMLElement {
	const holder = parent.createDiv({ cls: 'seen-and-noted-poster' });
	const showTitle = () => { holder.empty(); holder.createSpan({ text: title }); };
	if (!source) {
		showTitle();
		return holder;
	}
	const image = holder.createEl('img', { attr: { src: source, alt: '', loading: 'lazy', decoding: 'async' } });
	image.addEventListener('error', showTitle, { once: true });
	return holder;
}

export function section(parent: HTMLElement, title: string, detail = ''): HTMLElement {
	const element = parent.createEl('section', { cls: 'seen-and-noted-section' });
	const heading = element.createEl('h3', { text: title });
	if (detail) heading.createSpan({ cls: 'seen-and-noted-muted', text: detail });
	return element;
}

// Same place everywhere the country matters: one setting, for the cinemas, the platforms and the ages
export function countrySelect(parent: HTMLElement, plugin: ScreenModule): HTMLSelectElement {
	const { settings } = plugin;
	const select = parent.createEl('select', { cls: 'dropdown seen-and-noted-country', attr: { 'aria-label': t('country') } });
	const codes = COUNTRIES.includes(settings.country) ? COUNTRIES : [settings.country, ...COUNTRIES];
	codes.map(code => ({ code, name: code ? countryLabel(code) : t('noCountry') })).sort((a, b) => a.name.localeCompare(b.name))
		.forEach(({ code, name }) => select.createEl('option', { value: code, text: name }));
	select.value = settings.country;
	select.addEventListener('change', () => { settings.country = select.value; void plugin.saveSettings(); });
	return select;
}

// Chosen from a list: a code typed by hand and wrong gives English titles
export function languageSelect(parent: HTMLElement, plugin: ScreenModule): HTMLSelectElement {
	const { settings } = plugin;
	const select = parent.createEl('select', { cls: 'dropdown seen-and-noted-language', attr: { 'aria-label': t('language') } });
	select.createEl('option', { value: '', text: t('languageAuto', { language: languageLabel(defaultLanguage()) }) });
	const codes = !settings.language || LANGUAGES.includes(settings.language) ? LANGUAGES : [settings.language, ...LANGUAGES];
	codes.map(code => ({ code, name: capitalized(languageLabel(code)) })).sort((a, b) => a.name.localeCompare(b.name))
		.forEach(({ code, name }) => select.createEl('option', { value: code, text: name }));
	select.value = settings.language;
	select.addEventListener('change', () => { settings.language = select.value; void plugin.saveSettings(); });
	return select;
}

const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

// A number and what it counts
export function renderFigure(parent: HTMLElement, value: string, label: string): void {
	const tile = parent.createDiv();
	tile.createDiv({ cls: 'seen-and-noted-figure', text: value });
	tile.createDiv({ cls: 'seen-and-noted-muted', text: label });
}

// The same everywhere: the filters have their own
export const CUSTOMIZE_ICON = 'settings';

export function iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLButtonElement {
	const button = parent.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': label } });
	setIcon(button, icon);
	button.addEventListener('click', onClick);
	return button;
}

// To the watchlist without leaving the screen
export function quickAddButton(parent: HTMLElement, plugin: ScreenModule, { type, id, title }: { type: MediaType; id: number; title: string }, onDone: () => void = () => {}): HTMLButtonElement {
	const button = iconButton(parent, 'bookmark-plus', t('quickAdd', { title }), () => {
		button.disabled = true;
		void plugin.run(() => plugin.titles.addTitle(type, id, { status: 'Watchlist', rating: null, watched: [] })).then(isAdded => {
			button.disabled = isAdded;
			if (isAdded) onDone();
		});
	});
	button.addClass('seen-and-noted-quick-add');
	return button;
}

// Several buttons without a name: on a phone they share the width
export const buttonLine = (parent: HTMLElement) => new Setting(parent).setClass('seen-and-noted-buttons');

export async function copyTitleLink(plugin: ScreenModule, type: MediaType, id: number, title: string): Promise<void> {
	await plugin.run(async () => {
		await navigator.clipboard.writeText(titleLink(plugin.manifest.id, type, id, title));
		new Notice(t('linkCopied'));
	});
}

// What the user did with a title: their rating, or the status when there is none
export function renderBadge(parent: HTMLElement, plugin: ScreenModule, media: Media | undefined): void {
	if (!media) return;
	const badge = parent.createDiv({ cls: 'seen-and-noted-badge' });
	if (media.rating !== null) renderStars(badge, plugin, media.rating);
	else badge.setText(statusLabel(media.statusText));
}

export function renderTile(parent: HTMLElement, plugin: ScreenModule, title: SearchResult, subtitle: string, onClick: () => void): HTMLElement {
	const media = plugin.library.find(title.type, title.id);
	const tile = parent.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
	const source = media ? plugin.posters.source(media, 'w185') : title.posterPath && pictureUrl(title.posterPath, 'w185');
	renderBadge(renderPoster(tile, source, title.title), plugin, media);
	tile.createDiv({ cls: 'seen-and-noted-card-title', text: title.title, attr: { title: title.title } });
	if (subtitle) tile.createDiv({ cls: 'seen-and-noted-card-line', text: subtitle, attr: { title: subtitle } });
	tile.addEventListener('click', onClick);
	return tile;
}

// How many warnings a title has, beside it. Under a small poster there is only room for the number.
export function renderWarningsCount(parent: HTMLElement, count: number, isShort = false): void {
	const line = parent.createDiv({ cls: 'seen-and-noted-idea-warning' });
	setIcon(line.createSpan(), 'triangle-alert');
	const text = t('warningsCount', { count });
	line.createSpan({ text: isShort ? String(count) : text });
	if (isShort) line.setAttribute('aria-label', text);
}

// A title that seems to be missing has its reason
export function renderWarned(parent: HTMLElement, count: number, isShown: boolean, onToggle: () => void): void {
	const line = parent.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-warned', text: `${t(isShown ? 'warnedShown' : 'warnedHidden', { count })} ` });
	line.createEl('button', { cls: 'seen-and-noted-link', text: t(isShown ? 'warnedHide' : 'warnedShow', { count }), attr: { type: 'button' } }).addEventListener('click', onToggle);
}

export function typeLabel(title: Pick<SearchResult, 'type'>): string {
	return t(title.type === 'Movie' ? 'movie' : 'show');
}

export function renderCard(parent: Node, plugin: ScreenModule, media: Media, rank: number | null = null, date: string = lastEvent(media), around: string[] = []): void {
	const card = parent.createEl('button', { cls: 'seen-and-noted-card', attr: { type: 'button', 'data-path': media.path } });
	const poster = renderPoster(card, plugin.posters.source(media, 'w342'), media.title);
	card.toggleClass('has-motion', plugin.shows('cardMotion'));
	if (rank !== null) poster.createDiv({ cls: 'seen-and-noted-poster-rank', text: String(rank) });
	if (rank === null && media.isFavorite) setIcon(poster.createDiv({ cls: 'seen-and-noted-poster-heart', attr: { 'aria-label': t('favorite') } }), 'heart');
	const status = statusLabel(media.statusText);
	const hasMark = plugin.shows('cardStatus') && status !== '' && !WATCHED_STATUSES.includes(media.statusText);
	if (hasMark) poster.createDiv({ cls: 'seen-and-noted-poster-mark', text: status });
	const { episodesSeen, episodesTotal } = media;
	if (media.type === 'Series' && plugin.shows('cardProgress') && episodesTotal && episodesSeen > 0 && episodesSeen < episodesTotal) {
		poster.createDiv({ cls: 'seen-and-noted-poster-progress', attr: { 'aria-hidden': 'true' } }).style.setProperty('--size', String(episodesSeen / episodesTotal));
	}
	const { cardInfo } = plugin.settings;
	const has = (name: CardInfo) => cardInfo.includes(name) && (name !== 'rating' || plugin.shows('ratings'));
	const info = card.createDiv({ cls: 'seen-and-noted-card-info' });
	if (has('title')) info.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
	else card.setAttribute('aria-label', media.title);
	const facts = [has('year') ? String(media.year ?? '—') : '', has('runtime') && media.runtime ? formatDuration(media.runtime) : '', has('average') && media.average ? `TMDB ${formatNumber(media.average)}` : ''].filter(Boolean);
	// Next to the rating there is room for one
	const beside = has('rating') ? facts.splice(0, 1) : facts.splice(0);
	const hasStars = has('rating') && media.rating !== null;
	if (beside.length > 0 || hasStars) {
		const line = info.createDiv({ cls: 'seen-and-noted-card-line' });
		line.createSpan({ text: beside.join(' · ') });
		if (hasStars) renderStars(line, plugin, media.rating ?? 0);
	}
	const more = (text: string) => { if (text) info.createDiv({ cls: 'seen-and-noted-card-more', text, attr: { title: text } }); };
	more(facts.join(' · '));
	if (has('director')) more(media.directors.join(', '));
	if (has('genres')) more(media.genres.slice(0, 2).join(', '));
	// The label already says it
	if (has('date') && date && !(hasMark && date === status)) info.createDiv({ cls: 'seen-and-noted-card-date', text: date });
	if (!info.hasChildNodes()) info.remove();
	card.addEventListener('click', event => openMedia(plugin, media, event, around));
	card.addEventListener('contextmenu', event => openMediaMenu(plugin, media, event));
}

const LIST_WIDTHS: Record<ListInfo, string> = {
	year: '3em', director: 'minmax(0, 2fr)', genres: 'minmax(0, 2fr)', runtime: '5em', average: '5em', rating: '6em', date: 'minmax(0, 11em)',
};

// The same title on one line, for the compact list
export function renderRow(parent: Node, plugin: ScreenModule, media: Media, date: string = lastEvent(media), around: string[] = []): void {
	const row = parent.createEl('button', { cls: 'seen-and-noted-row', attr: { type: 'button', 'data-path': media.path } });
	renderPoster(row, plugin.posters.source(media, 'w185'), '');
	const text = row.createDiv({ cls: 'seen-and-noted-row-text' });
	const title = text.createDiv({ cls: 'seen-and-noted-row-title' });
	title.createSpan({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
	if (media.isFavorite) setIcon(title.createSpan({ cls: 'seen-and-noted-row-heart', attr: { 'aria-label': t('favorite') } }), 'heart');
	const { listInfo } = plugin.settings;
	const has = (name: ListInfo) => listInfo.includes(name) && (name !== 'rating' || plugin.shows('ratings'));
	const texts: Record<Exclude<ListInfo, 'rating'>, string> = {
		year: media.year ? String(media.year) : '',
		director: media.directors.join(', '),
		genres: media.genres.slice(0, 2).join(', '),
		runtime: media.runtime ? formatDuration(media.runtime) : '',
		average: media.average ? `TMDB ${formatNumber(media.average)}` : '',
		date,
	};
	const shown = LIST_INFO.filter(has);
	row.style.setProperty('--seen-and-noted-columns', shown.map(name => LIST_WIDTHS[name]).join(' '));
	for (const name of shown) {
		if (name === 'rating') {
			const rating = row.createSpan({ cls: 'seen-and-noted-row-rating' });
			if (media.rating !== null) renderStars(rating, plugin, media.rating);
		} else row.createSpan({ cls: `seen-and-noted-row-extra is-${name}`, text: texts[name], attr: { title: texts[name] } });
	}
	// Without the room for columns: under the title
	const more = shown.map(name => name === 'rating' ? '' : texts[name]).filter(Boolean).join(' · ');
	if (more) text.createDiv({ cls: 'seen-and-noted-row-more', text: more });
	row.addEventListener('click', event => openMedia(plugin, media, event, around));
	row.addEventListener('contextmenu', event => openMediaMenu(plugin, media, event));
}

export function openMedia(plugin: ScreenModule, media: Media, event: MouseEvent, around: string[] = []): void {
	if ((event.ctrlKey || event.metaKey) !== (plugin.settings.clickOpens === 'note')) void plugin.navigator.openNote(media, true);
	else plugin.navigator.openSheet({ kind: 'media', path: media.path }, around);
}

// Last viewing, progress of a show, or status
export function lastEvent(media: Media): string {
	if (media.planned && media.status === 'Watchlist') return t('plannedFor', { date: formatDate(media.planned) });
	const last = media.watched[media.watched.length - 1];
	if (last && media.isDateEstimated) return t('noteCreated', { date: formatDate(last) });
	if (last) return `${formatDate(last)}${media.watched.length > 1 ? ` · ×${media.watched.length}` : ''}`;
	if (media.type === 'Series' && media.episodesSeen > 0) {
		return `${statusLabel(media.statusText)} · ${media.episodesSeen}${media.episodesTotal ? ` / ${media.episodesTotal}` : ''}`;
	}
	return media.statusText === 'Watched' ? '' : statusLabel(media.statusText);
}

export function openMediaMenu(plugin: ScreenModule, media: Media, event: MouseEvent, onSelect?: () => void): void {
	event.preventDefault();
	const menu = new Menu();
	for (const status of menuStatuses(plugin.settings.hiddenStatuses, media)) {
		menu.addItem(item => item.setTitle(statusLabel(status) || '—').setChecked(media.statusText === status)
			.onClick(() => void plugin.run(() => plugin.titles.setStatus(media, status, toLocalDate(new Date())))));
	}
	menu.addSeparator();
	if (onSelect) menu.addItem(item => item.setTitle(t('selectOne')).setIcon('copy-check').onClick(onSelect));
	if (plugin.settings.clickOpens === 'note') menu.addItem(item => item.setTitle(t('openSheet')).setIcon('clapperboard').onClick(() => plugin.navigator.openSheet({ kind: 'media', path: media.path })));
	menu.addItem(item => item.setTitle(t('openNote')).setIcon('file-text').onClick(() => void plugin.navigator.openNote(media, true)));
	if (plugin.shows('ratings') && media.status !== 'Watchlist') menu.addItem(item => item.setTitle(t('rate')).setIcon('star').onClick(() => plugin.navigator.openRating(media)));
	if (plugin.shows('heart')) menu.addItem(item => item.setTitle(t(media.isFavorite ? 'favoriteRemove' : 'favoriteAdd')).setIcon('heart').onClick(() => void plugin.run(() => plugin.titles.setFavorite(media, !media.isFavorite))));
	if (plugin.shows('rewatch') && (media.isRewatch || isSeen(media))) menu.addItem(item => item.setTitle(t(media.isRewatch ? 'rewatchRemove' : 'rewatchAdd')).setIcon('repeat').onClick(() => void plugin.run(() => plugin.titles.setRewatch(media, !media.isRewatch))));
	if (plugin.shows('lists')) menu.addItem(item => item.setTitle(t('addToList')).setIcon('list-plus').onClick(() => new ListPicker(plugin, media).open()));
	if (plugin.shows('plan')) menu.addItem(item => item.setTitle(t('plan')).setIcon('calendar-plus').onClick(() => new PlanModal(plugin, media).open()));
	const { tmdbId } = media;
	if (plugin.shows('titleLinks') && tmdbId !== null) menu.addItem(item => item.setTitle(t('copyLink')).setIcon('link').onClick(() => void copyTitleLink(plugin, media.type, tmdbId, media.title)));
	if (plugin.shows('deleteTitle')) {
		menu.addSeparator();
		menu.addItem(item => item.setTitle(t('deleteTitle')).setIcon('trash-2').onClick(() => void plugin.run(() => plugin.titles.deleteTitle(media))));
	}
	menu.showAtMouseEvent(event);
}
