import { Setting } from 'obsidian';
import { answerOf, makeOrder, rightOrder, type Question } from '../../domain/games';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import { buttonLine, renderPoster } from '../components';
import { answerText } from './higherModal';
import { GameModal } from './gameModal';

const COUNT = 5;

// Five titles to touch in the right order
export class TimelineModal extends GameModal {
	protected readonly game = 'timeline';
	protected readonly sizes = [];
	protected readonly minimum = COUNT;
	private all: Media[] = [];

	protected isUsable(media: Media): boolean {
		return answerOf(media, 'release') !== null;
	}

	protected begin(titles: Media[]): void {
		this.all = titles;
		this.render();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		contentEl.empty();
		const order = makeOrder(this.all, COUNT);
		if (!order) {
			contentEl.createEl('p', { text: t('gameTooFew', { count: COUNT }) });
			new Setting(contentEl).addButton(button => button.setButtonText(t('changeTitles')).onClick(() => this.playAgain()));
			return;
		}
		const { question, titles } = order;
		const chosen: Media[] = [];
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t(`order.${question}`) });
		contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: t('orderHelp') });
		const grid = contentEl.createDiv({ cls: 'seen-and-noted-tiles is-order' });
		const tiles = titles.map(media => {
			const tile = grid.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
			renderPoster(tile, plugin.posters.source(media, 'w342'), media.title);
			const place = tile.createSpan({ cls: 'seen-and-noted-order-place' });
			tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
			tile.addEventListener('click', () => {
				const at = chosen.indexOf(media);
				if (at < 0) chosen.push(media);
				else chosen.splice(at, 1);
				paint();
			});
			return { media, tile, place };
		});
		const actions = new Setting(contentEl);
		let check: HTMLButtonElement | null = null;
		const paint = () => {
			for (const { media, tile, place } of tiles) {
				const at = chosen.indexOf(media);
				place.setText(at < 0 ? '' : String(at + 1));
				tile.setAttribute('aria-pressed', String(at >= 0));
			}
			if (check) check.disabled = chosen.length < COUNT;
		};
		actions.addButton(button => {
			check = button.setButtonText(t('orderCheck')).setCta().onClick(() => this.renderAnswer(question, chosen)).buttonEl;
		});
		paint();
	}

	private renderAnswer(question: Question, chosen: Media[]): void {
		const { contentEl, plugin } = this;
		const right = rightOrder(chosen, question);
		const score = right.filter((media, i) => chosen[i] === media).length;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: score === COUNT ? t('orderPerfect') : t('orderScore', { score, most: COUNT }), attr: { role: 'status' } });
		const grid = contentEl.createDiv({ cls: 'seen-and-noted-tiles is-order' });
		right.forEach((media, i) => {
			const tile = grid.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
			const isRight = chosen[i] === media;
			renderPoster(tile, plugin.posters.source(media, 'w342'), media.title);
			tile.createSpan({ cls: `seen-and-noted-order-place ${isRight ? 'is-good' : 'is-bad'}`, text: isRight ? '✓' : String(chosen.indexOf(media) + 1) });
			tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
			tile.createDiv({ cls: 'seen-and-noted-card-line', text: answerText(media, question) });
			tile.addEventListener('click', () => this.openSheet(media));
		});
		if (score < COUNT) contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: t('orderLegend') });
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('changeTitles')).onClick(() => this.playAgain()))
			.addButton(button => {
				button.setButtonText(t('next')).setCta().onClick(() => this.render());
				button.buttonEl.focus();
			});
	}
}
