import { Setting } from 'obsidian';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import type { GameChoice } from '../../settings';
import { buttonLine, renderPoster } from '../components';
import { renderDuelSide } from '../duelModal';
import { GameModal } from './gameModal';

const MAX_PLAYERS = 8;

// Each player removes a title in turn. The last one is for tonight.
export class LastOneModal extends GameModal {
	protected readonly game = 'lastOne';
	protected readonly sizes = [5, 8, 12, 20];
	protected readonly usualSize = 8;
	protected readonly hasAll = false;
	protected readonly firstSource = 'watchlist';
	protected readonly hasLibrary = true;
	protected readonly hasConditions = true;
	protected readonly hasIdeas = true;
	private players = this.choice.players ?? 2;
	private titles: Media[] = [];
	private removed: string[] = [];

	protected renderOptions(parent: HTMLElement): void {
		new Setting(parent).setName(t('lastOnePlayers')).addDropdown(dropdown => {
			for (let count = 1; count <= MAX_PLAYERS; count++) dropdown.addOption(String(count), String(count));
			dropdown.setValue(String(this.players)).onChange(value => { this.players = Number(value); });
		});
	}

	protected saveOptions(choice: GameChoice): void {
		choice.players = this.players;
	}

	protected begin(titles: Media[]): void {
		this.titles = titles;
		this.removed = [];
		this.render();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const left = this.titles.filter(({ path }) => !this.removed.includes(path));
		const [last] = left;
		contentEl.empty();
		const actions = createDiv();
		const back = buttonLine(actions).addButton(button => button.setButtonText(t('undoChoice')).setDisabled(this.removed.length === 0).onClick(() => {
			this.removed.pop();
			this.render();
		}));
		if (last && left.length === 1) {
			contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('lastOneWinner'), attr: { role: 'status' } });
			renderDuelSide(contentEl.createDiv({ cls: 'seen-and-noted-duel is-alone' }), plugin, last, () => this.openSheet(last));
			this.renderFacts(contentEl, last);
			back.addButton(button => button.setButtonText(t('openSheet')).onClick(() => this.openSheet(last)))
				.addButton(button => button.setButtonText(t('playAgain')).setCta().onClick(() => this.playAgain()));
		} else {
			const player = this.removed.length % this.players + 1;
			contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: this.players > 1 ? t('lastOneTurn', { player }) : t('lastOneRemove'), attr: { 'aria-live': 'polite' } });
			const grid = contentEl.createDiv({ cls: 'seen-and-noted-tiles' });
			for (const media of this.titles) {
				const tile = grid.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
				renderPoster(tile, plugin.posters.source(media, 'w185'), media.title);
				tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
				tile.createDiv({ cls: 'seen-and-noted-card-line', text: String(media.year ?? '') });
				tile.disabled = this.removed.includes(media.path);
				tile.addEventListener('click', () => {
					this.removed.push(media.path);
					this.render();
				});
			}
		}
		contentEl.append(actions);
	}
}
