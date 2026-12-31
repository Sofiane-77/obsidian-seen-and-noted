import { setIcon } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { quoteOfDay, type Memory } from '../domain/memories';
import type { Media } from '../domain/media';
import { formatDate, t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { openMedia, renderBadge, renderPoster } from './components';

export function renderMemories(parent: HTMLElement, plugin: SeenAndNotedPlugin, items: Memory[]): void {
	const strip = parent.createDiv({ cls: 'seen-and-noted-strip' });
	for (const { media, date, years } of items) {
		const tile = strip.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
		renderBadge(renderPoster(tile, plugin.posters.source(media, 'w185'), media.title), plugin, media);
		tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
		tile.createDiv({ cls: 'seen-and-noted-card-line', text: t('yearsAgo', { count: years }), attr: { title: media.isDateEstimated ? t('noteCreated', { date: formatDate(date) }) : formatDate(date) } });
		tile.addEventListener('click', event => openMedia(plugin, media, event));
	}
}

export function renderQuote(parent: HTMLElement, plugin: SeenAndNotedPlugin, items: Media[], skip = 0): void {
	parent.empty();
	const quote = quoteOfDay(items, toLocalDate(new Date()), skip);
	if (!quote) return void parent.createDiv({ cls: 'seen-and-noted-muted', text: t('noQuote') });
	const { media, text } = quote;
	const figure = parent.createEl('figure', { cls: 'seen-and-noted-quote' });
	figure.createEl('blockquote', { text });
	const caption = figure.createEl('figcaption');
	caption.createEl('button', { cls: 'seen-and-noted-link', text: media.year ? `${media.title} (${media.year})` : media.title, attr: { type: 'button' } })
		.addEventListener('click', event => openMedia(plugin, media, event));
	if (items.reduce((total, { quotes }) => total + quotes.length, 0) < 2) return;
	const next = caption.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': t('nextQuote') } });
	setIcon(next, 'shuffle');
	next.addEventListener('click', () => {
		renderQuote(parent, plugin, items, skip + 1);
		parent.querySelector<HTMLElement>('.clickable-icon')?.focus();
	});
}
