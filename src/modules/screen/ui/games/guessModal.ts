import { Setting } from 'obsidian';
import { choicesFor } from '../../domain/games';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import { renderPoster } from '../components';
import { GameModal } from './gameModal';

// From unreadable to clear, in pixels. The sooner the answer, the more points.
const BLURS = [26, 18, 12, 7, 3];
const STEP = 2500;
const QUOTE_POINTS = 3;
const CHOICES = 4;

export class GuessModal extends GameModal {
	protected readonly game = 'guess';
	protected readonly sizes = [5, 10, 20];
	protected readonly usualSize = 10;
	protected readonly hasAll = false;
	protected readonly minimum = CHOICES;
	private titles: Media[] = [];
	private all: Media[] = [];
	private round = 0;
	private score = 0;
	private most = 0;
	private timer = 0;

	protected isUsable(media: Media): boolean {
		return this.plugin.posters.source(media, 'w342') !== null;
	}

	protected begin(titles: Media[], source: { titles: Media[] }): void {
		this.titles = titles;
		this.all = source.titles;
		this.round = this.score = this.most = 0;
		this.render();
	}

	onClose(): void {
		window.clearInterval(this.timer);
		super.onClose();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const answer = this.titles[this.round];
		window.clearInterval(this.timer);
		contentEl.empty();
		if (!answer) return this.renderEnd();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('guessProgress', { done: this.round + 1, total: this.titles.length, score: this.score }) });
		const clue = contentEl.createDiv({ cls: 'seen-and-noted-guess' });
		const quotes = plugin.shows('quotes') ? answer.quotes : [];
		const quote = quotes.length > 0 && Math.random() < 0.5 ? quotes[Math.floor(Math.random() * quotes.length)] : undefined;
		let points = BLURS.length;
		if (quote) {
			points = QUOTE_POINTS;
			clue.createEl('blockquote', { cls: 'seen-and-noted-quote-text', text: quote });
		} else {
			const poster = clue.createDiv({ cls: 'seen-and-noted-poster is-hidden-title' });
			// No name: it would be the answer
			const image = poster.createEl('img', { attr: { src: plugin.posters.source(answer, 'w342') ?? '', alt: t('guessPoster') } });
			const paint = () => { image.style.setProperty('--seen-and-noted-blur', `${BLURS[BLURS.length - points] ?? 0}px`); };
			paint();
			image.addEventListener('error', () => { poster.setText(t('guessNoPoster')); }, { once: true });
			image.addEventListener('load', () => {
				if (!image.isConnected) return;
				this.timer = window.setInterval(() => {
					if (points > 1) points--;
					else window.clearInterval(this.timer);
					paint();
				}, STEP);
			}, { once: true });
		}
		this.most += points;
		const choices = contentEl.createDiv({ cls: 'seen-and-noted-guess-choices' });
		for (const media of choicesFor(answer, this.all, CHOICES)) {
			choices.createEl('button', { text: media.title, attr: { type: 'button' } }).addEventListener('click', () => {
				const isRight = media.title === answer.title;
				if (isRight) this.score += points;
				this.renderAnswer(answer, isRight ? points : 0);
			});
		}
	}

	private renderAnswer(answer: Media, points: number): void {
		const { contentEl, plugin } = this;
		window.clearInterval(this.timer);
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: points > 0 ? t('guessRight', { count: points }) : t('guessWrong', { title: answer.title }), attr: { role: 'status' } });
		renderPoster(contentEl.createDiv({ cls: 'seen-and-noted-guess' }), plugin.posters.source(answer, 'w342'), answer.title);
		contentEl.createEl('p', { cls: 'seen-and-noted-game-line', text: answer.year ? `${answer.title} (${answer.year})` : answer.title });
		new Setting(contentEl).addButton(button => {
			button.setButtonText(t('next')).setCta().onClick(() => { this.round++; this.render(); });
			button.buttonEl.focus();
		});
	}

	private renderEnd(): void {
		this.contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('guessScore', { score: this.score, most: this.most }), attr: { role: 'status' } });
		new Setting(this.contentEl).addButton(button => button.setButtonText(t('playAgain')).setCta().onClick(() => this.playAgain()));
	}
}
