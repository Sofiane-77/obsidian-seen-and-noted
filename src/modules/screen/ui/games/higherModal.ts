import { ModuleModal } from '../../../../core/modal';
import { Setting } from 'obsidian';
import { answerOf, makeQuestion, type Question } from '../../domain/games';
import { WATCHED_STATUSES, type Media } from '../../domain/media';
import { formatDate, formatDuration, formatNumber, t } from '../../i18n';
import type { ScreenModule } from '../../module';
import { renderDuelSide } from '../duelModal';

export function answerText(media: Media, question: Question): string {
	if (question === 'average') return `TMDB ${formatNumber(media.average ?? 0)}`;
	return question === 'runtime' ? formatDuration(media.runtime ?? 0) : formatDate(media.releaseDate ?? '');
}

// One mistake ends the run. Only the best run is kept, in the settings, as soon as it is beaten:
// closing the window in the middle of a run must not lose it.
export class HigherModal extends ModuleModal {
	private streak = 0;
	private isRecord = false;
	private last = '';

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('feature.higher'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const titles = plugin.library.all().filter(({ status }) => WATCHED_STATUSES.includes(status));
		contentEl.empty();
		// Not twice the same question in a row
		let next = makeQuestion(titles);
		for (let i = 0; i < 5 && next && `${next.question} ${next.left.path}` === this.last; i++) next = makeQuestion(titles);
		if (!next) return void contentEl.createEl('p', { text: t('gameTooFew', { count: 2 }) });
		const { question, left, right } = next;
		this.last = `${question} ${left.path}`;
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('higherStreak', { count: this.streak, best: plugin.settings.bestStreak }) });
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t(`question.${question}`), attr: { 'aria-live': 'polite' } });
		const pair = contentEl.createDiv({ cls: 'seen-and-noted-duel' });
		const isRight = (media: Media, other: Media) => (answerOf(media, question) ?? 0) > (answerOf(other, question) ?? 0);
		let isAnswered = false;
		const answer = (media: Media, other: Media) => {
			if (isAnswered) return;
			isAnswered = true;
			this.reveal(pair, [left, right].map(shown => ({ text: answerText(shown, question), isBest: isRight(shown, shown === left ? right : left) })), isRight(media, other));
		};
		renderDuelSide(pair, plugin, left, () => answer(left, right), false);
		renderDuelSide(pair, plugin, right, () => answer(right, left), false);
	}

	private reveal(pair: HTMLElement, answers: { text: string; isBest: boolean }[], isRight: boolean): void {
		const { contentEl, plugin } = this;
		Array.from(pair.children).forEach((side, i) => {
			const answer = answers[i];
			if (!answer) return;
			side.createDiv({ cls: 'seen-and-noted-higher-answer', text: answer.text });
			side.toggleClass('is-best', answer.isBest);
		});
		pair.addClass('is-answered');
		const line = contentEl.createEl('p', { cls: 'seen-and-noted-game-line', attr: { role: 'status' } });
		if (isRight) {
			this.streak++;
			if (this.streak > plugin.settings.bestStreak) {
				this.isRecord = true;
				plugin.settings.bestStreak = this.streak;
				void plugin.saveSettings();
			}
			line.setText(t('higherRight'));
		} else {
			line.setText(t(this.isRecord ? 'higherRecord' : this.streak > 0 ? 'higherWrong' : 'higherMissed', { count: this.streak }));
			this.streak = 0;
			this.isRecord = false;
		}
		new Setting(contentEl).addButton(button => {
			button.setButtonText(t(isRight ? 'next' : 'playAgain')).setCta().onClick(() => this.render());
			button.buttonEl.focus();
		});
	}
}
