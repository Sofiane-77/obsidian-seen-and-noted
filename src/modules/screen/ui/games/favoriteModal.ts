import { Setting } from 'obsidian';
import { keep, matchCount, startMatch, type Match } from '../../domain/favorite';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import type { GameChoice } from '../../settings';
import { buttonLine } from '../components';
import { renderDuelSide } from '../duelModal';
import { GameModal } from './gameModal';

const AT_ONCE = [2, 3, 4];

// Several titles, one stays, until the last one. Nothing is written.
export class FavoriteModal extends GameModal {
	protected readonly game = 'favorite';
	private atOnce = this.choice.atOnce ?? 2;
	private total = 0;
	private match: Match<Media> | null = null;
	private past: Match<Media>[] = [];

	onOpen(): void {
		super.onOpen();
		this.scope.register([], 'ArrowLeft', event => this.press(event, 0));
		this.scope.register([], 'ArrowRight', event => this.press(event, 1));
		for (let i = 0; i < Math.max(...AT_ONCE); i++) this.scope.register([], String(i + 1), event => this.press(event, i));
	}

	// The keys keep their usual job in the fields of the first screen
	private press(event: KeyboardEvent, place: number): boolean {
		if (!this.match || (event.key.startsWith('Arrow') && this.match.shown.length > 2)) return true;
		event.preventDefault();
		if (!event.repeat) this.answer(place);
		return false;
	}

	protected renderOptions(parent: HTMLElement): void {
		new Setting(parent).setName(t('favoriteAtOnce')).addDropdown(dropdown => {
			AT_ONCE.forEach(count => { dropdown.addOption(String(count), String(count)); });
			dropdown.setValue(String(this.atOnce)).onChange(value => { this.atOnce = Number(value); });
		});
	}

	protected saveOptions(choice: GameChoice): void {
		choice.atOnce = this.atOnce;
	}

	protected begin(titles: Media[]): void {
		this.total = matchCount(titles.length, this.atOnce);
		this.past = [];
		this.match = startMatch(titles, this.atOnce);
		this.render();
	}

	private answer(place: number): void {
		const result = this.match && keep(this.match, place);
		if (!this.match || !result) return;
		this.past.push(this.match);
		if ('favorite' in result) {
			this.match = null;
			this.renderFavorite(result.favorite);
			return;
		}
		this.match = result.match;
		this.render();
	}

	private goBack(): void {
		this.match = this.past.pop() ?? this.match;
		this.render();
	}

	private render(): void {
		const { contentEl, match, plugin } = this;
		contentEl.empty();
		if (!match) return;
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('favoriteProgress', { done: this.past.length + 1, total: this.total }), attr: { 'aria-live': 'polite' } });
		const row = contentEl.createDiv({ cls: match.shown.length > 2 ? 'seen-and-noted-duel is-many' : 'seen-and-noted-duel' });
		match.shown.forEach((media, i) => renderDuelSide(row, plugin, media, () => this.answer(i)));
		new Setting(contentEl).addButton(button => button.setButtonText(t('undoChoice')).setDisabled(this.past.length === 0).onClick(() => this.goBack()));
	}

	private renderFavorite(media: Media): void {
		const { contentEl, plugin } = this;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('favoriteWinner'), attr: { role: 'status' } });
		renderDuelSide(contentEl.createDiv({ cls: 'seen-and-noted-duel is-alone' }), plugin, media, () => this.openSheet(media));
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('undoChoice')).onClick(() => this.goBack()))
			.addButton(button => button.setButtonText(t('openSheet')).onClick(() => this.openSheet(media)))
			.addButton(button => button.setButtonText(t('playAgain')).setCta().onClick(() => this.playAgain()));
	}
}
