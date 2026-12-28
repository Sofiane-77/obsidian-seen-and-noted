import { Menu, Notice, setIcon } from 'obsidian';
import { COUNTRIES } from '../domain/countries';
import { toLocalDate } from '../domain/dates';
import { titleLink } from '../domain/titleLink';
import { menuStatuses, WATCHED_STATUSES, type Media, type MediaType } from '../domain/media';
import { countryLabel, formatDate, statusLabel, t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import type { SearchResult } from '../tmdb';
import { ListPicker } from './listModals';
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
export function countrySelect(parent: HTMLElement, plugin: SeenAndNotedPlugin): HTMLSelectElement {
	const { settings } = plugin;
	const select = parent.createEl('select', { cls: 'dropdown seen-and-noted-country', attr: { 'aria-label': t('country') } });
	const codes = COUNTRIES.includes(settings.country) ? COUNTRIES : [settings.country, ...COUNTRIES];
	codes.map(code => ({ code, name: code ? countryLabel(code) : t('noCountry') })).sort((a, b) => a.name.localeCompare(b.name))
		.forEach(({ code, name }) => select.createEl('option', { value: code, text: name }));
	select.value = settings.country;
	select.addEventListener('change', () => { settings.country = select.value; void plugin.saveSettings(); });
	return select;
}

// A number and what it counts
export function renderFigure(parent: HTMLElement, value: string, label: string): void {
	const tile = parent.createDiv();
	tile.createDiv({ cls: 'seen-and-noted-figure', text: value });
	tile.createDiv({ cls: 'seen-and-noted-muted', text: label });
}

export function iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLButtonElement {
	const button = parent.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': label } });
	setIcon(button, icon);
	button.addEventListener('click', onClick);
	return button;
}

// To the watchlist without leaving the screen
export function quickAddButton(parent: HTMLElement, plugin: SeenAndNotedPlugin, { type, id, title }: { type: MediaType; id: number; title: string }, onDone: () => void = () => {}): HTMLButtonElement {
	const button = iconButton(parent, 'bookmark-plus', t('quickAdd', { title }), () => {
		button.disabled = true;
		void plugin.run(() => plugin.addTitle(type, id, { status: 'Watchlist', rating: null, watched: [] })).then(isAdded => {
			button.disabled = isAdded;
			if (isAdded) onDone();
		});
	});
	button.addClass('seen-and-noted-quick-add');
	return button;
}

export async function copyTitleLink(plugin: SeenAndNotedPlugin, type: MediaType, id: number, title: string): Promise<void> {
	await plugin.run(async () => {
		await navigator.clipboard.writeText(titleLink(plugin.manifest.id, type, id, title));
		new Notice(t('linkCopied'));
	});
}

// What the user did with a title: their rating, or the status when there is none
export function renderBadge(parent: HTMLElement, plugin: SeenAndNotedPlugin, media: Media | undefined): void {
	if (!media) return;
	const badge = parent.createDiv({ cls: 'seen-and-noted-badge' });
	if (media.rating !== null) renderStars(badge, plugin, media.rating);
	else badge.setText(statusLabel(media.status));
}

export function renderTile(parent: HTMLElement, plugin: SeenAndNotedPlugin, title: SearchResult, subtitle: string, onClick: () => void): HTMLElement {
	const media = plugin.library.find(title.type, title.id);
	const tile = parent.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
	const source = media ? plugin.posters.source(media, 'w185') : title.posterPath && `https://image.tmdb.org/t/p/w185${title.posterPath}`;
	renderBadge(renderPoster(tile, source, title.title), plugin, media);
	tile.createDiv({ cls: 'seen-and-noted-card-title', text: title.title, attr: { title: title.title } });
	if (subtitle) tile.createDiv({ cls: 'seen-and-noted-card-line', text: subtitle, attr: { title: subtitle } });
	tile.addEventListener('click', onClick);
	return tile;
}

export function typeLabel(title: Pick<SearchResult, 'type'>): string {
	return t(title.type === 'Movie' ? 'movie' : 'show');
}

export function renderCard(parent: Node, plugin: SeenAndNotedPlugin, media: Media, rank: number | null = null, date: string = lastEvent(media)): void {
	const card = parent.createEl('button', { cls: 'seen-and-noted-card', attr: { type: 'button' } });
	const poster = renderPoster(card, plugin.posters.source(media, 'w342'), media.title);
	card.toggleClass('has-motion', plugin.shows('cardMotion'));
	if (rank !== null) poster.createDiv({ cls: 'seen-and-noted-poster-rank', text: String(rank) });
	if (rank === null && media.isFavorite) setIcon(poster.createDiv({ cls: 'seen-and-noted-poster-heart', attr: { 'aria-label': t('favorite') } }), 'heart');
	const status = statusLabel(media.status);
	const hasMark = plugin.shows('cardStatus') && status !== '' && !WATCHED_STATUSES.includes(media.status);
	if (hasMark) poster.createDiv({ cls: 'seen-and-noted-poster-mark', text: status });
	const { episodesSeen, episodesTotal } = media;
	if (media.type === 'Series' && plugin.shows('cardProgress') && episodesTotal && episodesSeen > 0 && episodesSeen < episodesTotal) {
		poster.createDiv({ cls: 'seen-and-noted-poster-progress', attr: { 'aria-hidden': 'true' } }).style.setProperty('--size', String(episodesSeen / episodesTotal));
	}
	const info = card.createDiv({ cls: 'seen-and-noted-card-info' });
	info.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
	const line = info.createDiv({ cls: 'seen-and-noted-card-line' });
	line.createSpan({ text: media.year ? String(media.year) : '—' });
	if (media.rating !== null) renderStars(line, plugin, media.rating);
	// The label already says it
	if (date && !(hasMark && date === status)) info.createDiv({ cls: 'seen-and-noted-card-date', text: date });
	card.addEventListener('click', event => openMedia(plugin, media, event));
	card.addEventListener('contextmenu', event => openMediaMenu(plugin, media, event));
}

export function openMedia(plugin: SeenAndNotedPlugin, media: Media, event: MouseEvent): void {
	if (event.ctrlKey || event.metaKey) void plugin.openNote(media, true);
	else plugin.openSheet({ kind: 'media', path: media.path });
}

// Last viewing, progress of a show, or status
export function lastEvent(media: Media): string {
	if (media.planned && media.status === 'Watchlist') return t('plannedFor', { date: formatDate(media.planned) });
	const last = media.watched[media.watched.length - 1];
	if (last && media.isDateEstimated) return t('noteCreated', { date: formatDate(last) });
	if (last) return `${formatDate(last)}${media.watched.length > 1 ? ` · ×${media.watched.length}` : ''}`;
	if (media.type === 'Series' && media.episodesSeen > 0) {
		return `${statusLabel(media.status)} · ${media.episodesSeen}${media.episodesTotal ? ` / ${media.episodesTotal}` : ''}`;
	}
	return media.status === 'Watched' ? '' : statusLabel(media.status);
}

export function openMediaMenu(plugin: SeenAndNotedPlugin, media: Media, event: MouseEvent): void {
	event.preventDefault();
	const menu = new Menu();
	for (const status of menuStatuses(plugin.settings.hiddenStatuses, media)) {
		menu.addItem(item => item.setTitle(statusLabel(status) || '—').setChecked(media.status === status)
			.onClick(() => void plugin.run(() => plugin.setStatus(media, status, toLocalDate(new Date())))));
	}
	menu.addSeparator();
	menu.addItem(item => item.setTitle(t('openNote')).setIcon('file-text').onClick(() => void plugin.openNote(media, true)));
	if (plugin.shows('heart')) menu.addItem(item => item.setTitle(t(media.isFavorite ? 'favoriteRemove' : 'favoriteAdd')).setIcon('heart').onClick(() => void plugin.run(() => plugin.setFavorite(media, !media.isFavorite))));
	if (plugin.shows('lists')) menu.addItem(item => item.setTitle(t('addToList')).setIcon('list-plus').onClick(() => new ListPicker(plugin, media).open()));
	if (plugin.shows('plan')) menu.addItem(item => item.setTitle(t('plan')).setIcon('calendar-plus').onClick(() => new PlanModal(plugin, media).open()));
	const { tmdbId } = media;
	if (plugin.shows('titleLinks') && tmdbId !== null) menu.addItem(item => item.setTitle(t('copyLink')).setIcon('link').onClick(() => void copyTitleLink(plugin, media.type, tmdbId, media.title)));
	if (plugin.shows('deleteTitle')) {
		menu.addSeparator();
		menu.addItem(item => item.setTitle(t('deleteTitle')).setIcon('trash-2').onClick(() => void plugin.run(() => plugin.deleteTitle(media))));
	}
	menu.showAtMouseEvent(event);
}
