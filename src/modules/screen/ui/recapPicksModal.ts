import { ModuleModal } from '../../../core/modal';
import { debounce } from 'obsidian';
import type { Media } from '../domain/media';
import { FAVOURITES, pickId } from '../domain/recap';
import { parseSearch } from '../domain/search';
import { sortMedia } from '../domain/sort';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { renderPoster } from './components';
import { renderStars } from './stars';

const SHOWN = 60;

// The titles that go first in the picture, in the order they are chosen
export class RecapPicksModal extends ModuleModal {
	private render = () => {};

	constructor(private readonly plugin: ScreenModule, private readonly titles: Media[], private picks: string[], private readonly onChange: (picks: string[]) => void) {
		super(plugin);
		// A title that is not in this picture any more would take a place
		const known = new Set(titles.map(pickId));
		this.picks = picks.filter(id => known.has(id));
	}

	onOpen(): void {
		const { contentEl } = this;
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('recapPicks'));
		const help = contentEl.createEl('p', { text: `${t(this.plugin.shows('heart') ? 'recapPicksHelpHearts' : 'recapPicksHelp', { count: FAVOURITES })} ` });
		const reset = help.createEl('button', { cls: 'seen-and-noted-link', text: t('recapPicksReset'), attr: { type: 'button' } });
		reset.addEventListener('click', () => { this.change([]); this.render(); input.focus(); });
		const input = contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', placeholder: t('recapPicksSearch'), attr: { 'aria-label': t('recapPicksSearch') } });
		const results = contentEl.createDiv({ cls: 'seen-and-noted-results' });
		// The chosen ones stay where they were while the window is open
		const first = [...this.picks];
		const place = (media: Media) => { const i = first.indexOf(pickId(media)); return i < 0 ? first.length : i; };
		const sorted = sortMedia(this.titles, 'rating', true).sort((a, b) => place(a) - place(b));
		this.render = () => {
			reset.toggleClass('is-hidden', this.picks.length === 0);
			results.empty();
			const found = sorted.filter(parseSearch(input.value));
			if (found.length === 0) results.createDiv({ cls: 'seen-and-noted-muted', text: t('noResult') });
			const paints = found.slice(0, SHOWN).map(media => this.renderTitle(results, media, () => { paints.forEach(paint => paint()); reset.toggleClass('is-hidden', this.picks.length === 0); }));
			paints.forEach(paint => paint());
			if (found.length > SHOWN) results.createDiv({ cls: 'seen-and-noted-muted', text: t('moreResults', { count: found.length - SHOWN }) });
		};
		input.addEventListener('input', debounce(() => this.render(), 150, true));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private change(picks: string[]): void {
		this.picks = picks;
		this.onChange(picks);
	}

	private renderTitle(parent: HTMLElement, media: Media, repaint: () => void): () => void {
		const id = pickId(media);
		const row = parent.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
		renderPoster(row, this.plugin.posters.source(media, 'w185'), '');
		const text = row.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
		const line = text.createDiv({ cls: 'seen-and-noted-facts', text: [media.year, media.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ') });
		if (media.rating !== null) renderStars(line.createSpan({ text: ' ' }), this.plugin, media.rating);
		const state = row.createSpan({ cls: 'seen-and-noted-list-state' });
		row.addEventListener('click', () => {
			this.change(this.picks.includes(id) ? this.picks.filter(one => one !== id) : [...this.picks, id]);
			repaint();
		});
		return () => {
			const place = this.picks.indexOf(id);
			const isFull = place < 0 && this.picks.length >= FAVOURITES;
			row.setAttribute('aria-pressed', String(place >= 0));
			row.disabled = isFull;
			state.setText(place >= 0 ? t('recapPickPlace', { place: place + 1 }) : isFull ? '' : t('recapPick'));
			state.toggleClass('is-on', place >= 0);
		};
	}
}
