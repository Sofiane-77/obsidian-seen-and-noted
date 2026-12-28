import { Setting } from 'obsidian';
import { agreement } from '../../domain/games';
import type { Media } from '../../domain/media';
import { formatPercent, t } from '../../i18n';
import { renderPoster } from '../components';
import { renderStars } from '../stars';
import { GameModal, SaveListModal } from './gameModal';

// The titles come one by one, and a place is never given back
export class BlindRankModal extends GameModal {
	protected readonly game = 'blindRank';
	protected readonly sizes = [5, 10];
	protected readonly usualSize = 10;
	protected readonly hasAll = false;
	private titles: Media[] = [];
	private places: (Media | null)[] = [];

	protected begin(titles: Media[]): void {
		this.titles = titles;
		this.places = titles.map(() => null);
		this.render();
	}

	private render(focus = -1): void {
		const { contentEl, plugin } = this;
		const done = this.places.filter(Boolean).length;
		const current = this.titles[done];
		contentEl.empty();
		if (!current) return this.renderEnd();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('blindProgress', { done: done + 1, total: this.titles.length }) });
		const layout = contentEl.createDiv({ cls: 'seen-and-noted-blind' });
		const card = layout.createDiv({ cls: 'seen-and-noted-blind-title', attr: { 'aria-live': 'polite' } });
		renderPoster(card, plugin.posters.source(current, 'w342'), current.title);
		card.createDiv({ cls: 'seen-and-noted-card-title', text: current.title });
		card.createDiv({ cls: 'seen-and-noted-facts', text: String(current.year ?? '') });
		const list = layout.createDiv({ cls: 'seen-and-noted-blind-places' });
		this.places.forEach((media, i) => {
			const place = list.createEl('button', { attr: { type: 'button', 'aria-label': media ? `${i + 1}. ${media.title}` : t('blindPlace', { place: i + 1 }) } });
			place.createSpan({ cls: 'seen-and-noted-rank', text: String(i + 1) });
			place.createSpan({ text: media?.title ?? '' });
			place.disabled = media !== null;
			place.addEventListener('click', () => {
				this.places[i] = current;
				this.render(i);
			});
		});
		if (focus >= 0) list.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
	}

	private renderEnd(): void {
		const { contentEl, plugin } = this;
		const titles = this.places.flatMap(media => media ?? []);
		const share = agreement(titles.map(({ rating }) => rating));
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('blindDone'), attr: { role: 'status' } });
		if (share !== null) contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: t('blindAgreement', { share: formatPercent(Math.round(share * 100)) }) });
		const rows = contentEl.createDiv({ cls: 'seen-and-noted-list-rows' });
		titles.forEach((media, i) => {
			const row = rows.createDiv({ cls: 'seen-and-noted-list-row' });
			row.createSpan({ cls: 'seen-and-noted-rank', text: String(i + 1) });
			const button = row.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
			renderPoster(button, plugin.posters.source(media, 'w185'), '');
			const text = button.createDiv({ cls: 'seen-and-noted-result-text' });
			text.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
			const line = text.createDiv({ cls: 'seen-and-noted-facts', text: media.year ? `${media.year} ` : '' });
			if (media.rating !== null) renderStars(line, plugin, media.rating);
			button.addEventListener('click', () => this.openSheet(media));
		});
		const actions = new Setting(contentEl);
		if (plugin.shows('lists')) actions.addButton(button => button.setButtonText(t('saveAsList')).onClick(() => new SaveListModal(plugin, t('feature.blindRank'), titles.map(media => ({ media }))).open()));
		actions.addButton(button => button.setButtonText(t('playAgain')).setCta().onClick(() => this.playAgain()));
	}
}
