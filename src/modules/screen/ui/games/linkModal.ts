import { Setting } from 'obsidian';
import { makeLinks, type Link } from '../../domain/games';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import { renderDuelSide } from '../duelModal';
import { GameModal } from './gameModal';

const ROUNDS = 10;

// Two films, one person in both
export class LinkModal extends GameModal {
	protected readonly game = 'link';
	protected readonly sizes = [];
	private links: Link<Media>[] = [];
	private round = 0;
	private score = 0;

	protected isUsable({ cast, directors }: Media): boolean {
		return cast.length + directors.length > 0;
	}

	protected begin(titles: Media[]): void {
		this.links = makeLinks(titles, ROUNDS);
		this.round = this.score = 0;
		this.render();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const link = this.links[this.round];
		contentEl.empty();
		if (this.links.length === 0) {
			contentEl.createEl('p', { text: t('linkNone') });
			new Setting(contentEl).addButton(button => button.setButtonText(t('changeTitles')).onClick(() => this.playAgain()));
			return;
		}
		if (!link) {
			contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('linkScore', { score: this.score, most: this.links.length }), attr: { role: 'status' } });
			new Setting(contentEl).addButton(button => button.setButtonText(t('playAgain')).setCta().onClick(() => this.playAgain()));
			return;
		}
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('linkProgress', { done: this.round + 1, total: this.links.length, score: this.score }) });
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('linkQuestion') });
		const pair = contentEl.createDiv({ cls: 'seen-and-noted-duel is-shown' });
		for (const media of [link.left, link.right]) {
			renderDuelSide(pair, plugin, media, () => { /* Only shown */ }, false);
			pair.lastElementChild?.setAttribute('disabled', '');
		}
		const choices = contentEl.createDiv({ cls: 'seen-and-noted-guess-choices' });
		const buttons = link.choices.map(person => {
			const button = choices.createEl('button', { text: person, attr: { type: 'button' } });
			button.addEventListener('click', () => {
				const isRight = person === link.person;
				if (isRight) this.score++;
				buttons.forEach((other, i) => {
					other.disabled = true;
					other.toggleClass('is-best', link.choices[i] === link.person);
				});
				contentEl.createEl('p', { cls: 'seen-and-noted-game-line', text: isRight ? t('higherRight') : t('guessWrong', { title: link.person }), attr: { role: 'status' } });
				new Setting(contentEl).addButton(next => {
					next.setButtonText(t('next')).setCta().onClick(() => { this.round++; this.render(); });
					next.buttonEl.focus();
				});
			});
			return button;
		});
	}
}
