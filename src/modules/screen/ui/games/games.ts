import { ModuleModal } from '../../../../core/modal';
import { Modal, setIcon } from 'obsidian';
import { FEATURE_GROUPS, GAME_MENU, type Game } from '../../domain/features';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import type { ScreenModule } from '../../module';
import { DuelModal } from '../duelModal';
import { BingoModal, bingoProgress } from './bingoModal';
import { BlindRankModal } from './blindRankModal';
import { FavoriteModal } from './favoriteModal';
import { GridModal } from './gridModal';
import { GuessModal } from './guessModal';
import { HigherModal } from './higherModal';
import { LastOneModal } from './lastOneModal';
import { LinkModal } from './linkModal';
import { RerateModal } from './rerateModal';
import { TierListModal } from './tierListModal';
import { TimelineModal } from './timelineModal';
import { WheelModal } from './wheelModal';
import { WhoModal } from './whoModal';

const GAMES: Record<Game, new (plugin: ScreenModule) => Modal> = {
	favorite: FavoriteModal, wheel: WheelModal, lastOne: LastOneModal,
	duel: DuelModal, tierList: TierListModal, blindRank: BlindRankModal, grid: GridModal,
	guess: GuessModal, link: LinkModal, who: WhoModal, higher: HigherModal, timeline: TimelineModal,
	bingo: BingoModal, rerate: RerateModal,
};

const ICONS: Record<keyof typeof GAME_MENU, string> = { tonight: 'popcorn', guess: 'circle-help', taste: 'heart', share: 'image' };

const GAME_ICONS: Record<Game, string> = {
	bingo: 'grid', wheel: 'loader-pinwheel', lastOne: 'users', guess: 'eye', link: 'link', higher: 'arrow-up-down', timeline: 'arrow-up-down', who: 'user-round-search',
	favorite: 'trophy', duel: 'swords', blindRank: 'eye-off', rerate: 'star', tierList: 'layers', grid: 'layout-grid',
};

export const shownGames = (plugin: ScreenModule): Game[] => FEATURE_GROUPS.games.filter(game => plugin.shows(game));

// Every window has a way back to the other games, at any time
export function openGame(plugin: ScreenModule, game: Game, modal: Modal = new GAMES[game](plugin), goBack = () => openGames(plugin)): void {
	modal.open();
	if (shownGames(plugin).length < 2) return;
	const back = createEl('button', { cls: 'seen-and-noted-link seen-and-noted-other-games', attr: { type: 'button' } });
	setIcon(back.createSpan(), 'chevron-left');
	back.setAttribute('aria-label', t('otherGames'));
	back.createSpan({ cls: 'seen-and-noted-other-games-name', text: t('otherGames') });
	back.addEventListener('click', () => {
		modal.close();
		goBack();
	});
	modal.titleEl.before(back);
}

// Turns at once, with these titles
export function openWheel(plugin: ScreenModule, titles: Media[]): void {
	openGame(plugin, 'wheel', new WheelModal(plugin, titles));
}

// No question when only one is turned on
export function openGames(plugin: ScreenModule): void {
	const games = shownGames(plugin);
	const [only] = games;
	if (only && games.length === 1) openGame(plugin, only);
	else new GamesModal(plugin).open();
}

class GamesModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('features.games'));
		renderGames(this.contentEl, this.plugin, this);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

// In the window, or in the tab: there, closing a game is enough to come back
export function renderGames(parent: HTMLElement, plugin: ScreenModule, modal?: Modal): void {
	const play = (game: Game) => {
		modal?.close();
		openGame(plugin, game, undefined, modal ? undefined : () => {});
	};
	if (plugin.shows('bingo')) {
		const progress = bingoProgress(plugin);
		const list = parent.createDiv({ cls: 'seen-and-noted-games-group' }).createDiv({ cls: 'seen-and-noted-games is-bingo' });
		renderCard(list, 'bingo', t('feature.bingo'), progress ? t('bingoProgress', { ...progress }) : t('feature.bingo.help'), () => play('bingo'));
	}
	for (const mood of Object.keys(GAME_MENU) as (keyof typeof GAME_MENU)[]) {
		const lines = GAME_MENU[mood].map(games => games.filter(game => plugin.shows(game))).filter(games => games.length > 0);
		if (lines.length === 0) continue;
		const group = parent.createEl('section', { cls: 'seen-and-noted-games-group' });
		const heading = group.createEl('h3');
		setIcon(heading.createSpan(), ICONS[mood]);
		heading.appendText(t(`games.${mood}`));
		const list = group.createDiv({ cls: 'seen-and-noted-games' });
		for (const games of lines) renderLine(list, games, play);
	}
}

// The whole card starts the game. Without "play", it has the ways to play it, with a button each.
function renderCard(parent: HTMLElement, game: Game, name: string, help: string, play: (() => void) | null): HTMLElement {
	const card = parent.createEl(play ? 'button' : 'div', { cls: 'seen-and-noted-game-card', attr: play ? { type: 'button' } : {} });
	setIcon(card.createSpan({ cls: 'seen-and-noted-game-icon' }), GAME_ICONS[game]);
	const text = card.createDiv({ cls: 'seen-and-noted-game-text' });
	text.createDiv({ cls: 'seen-and-noted-card-title', text: name });
	text.createDiv({ cls: 'seen-and-noted-facts', text: help });
	if (play) card.addEventListener('click', play);
	return text;
}

// Two ways to play the same game share a card
function renderLine(parent: HTMLElement, games: Game[], play: (game: Game) => void): void {
	const [first] = games;
	if (!first) return;
	const isPair = games.length > 1 && (first === 'guess' || first === 'higher' || first === 'duel');
	if (!isPair) {
		for (const game of games) renderCard(parent, game, t(`feature.${game}`), t(`feature.${game}.help`), () => play(game));
		return;
	}
	const ways = renderCard(parent, first, t(`games.pair.${first}`), t(`games.pair.${first}.help`), null).createDiv({ cls: 'seen-and-noted-game-ways' });
	for (const game of games) {
		ways.createEl('button', { text: t(`games.way.${game as 'guess' | 'link' | 'higher' | 'timeline' | 'duel' | 'blindRank'}`), attr: { type: 'button', 'aria-label': t(`feature.${game}`) } }).addEventListener('click', () => play(game));
	}
}
