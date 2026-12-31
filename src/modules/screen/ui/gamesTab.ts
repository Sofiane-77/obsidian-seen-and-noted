import type SeenAndNotedPlugin from '../../../main';
import { renderGames } from './games/games';

export class GamesTab {
	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly parent: HTMLElement) {
		parent.addClass('seen-and-noted-games-tab');
		this.refresh();
	}

	// The way back of a game is this tab, already there
	refresh(): void {
		this.parent.empty();
		renderGames(this.parent, this.plugin);
	}
}
