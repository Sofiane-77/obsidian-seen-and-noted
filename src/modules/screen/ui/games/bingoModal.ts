import { ModuleModal } from '../../../../core/modal';
import { setIcon, Setting } from 'obsidian';
import { challengePool, fillCard, fullLines, genreOf, makeCard, matcherOf, ownNameOf, viewingsOf, type BingoCard, type Challenge, type OwnChallenge } from '../../domain/bingo';
import { toLocalDate } from '../../domain/dates';
import { genreName } from '../../domain/genres';
import type { Media } from '../../domain/media';
import { formatDate, monthName, t } from '../../i18n';
import type { ScreenModule } from '../../module';
import { buttonLine, renderPoster } from '../components';

const SIZES = [3, 4];
const MAX_IDEAS = 12;
// Nothing in a note can tell before it is seen
const DEPENDS = ['company', 'weekend', 'loved'];

// For the menu. Null: no card yet this month
export function bingoProgress({ settings, library }: ScreenModule): { count: number; total: number } | null {
	const card = settings.bingo;
	if (!card || card.month !== toLocalDate(new Date()).slice(0, 7)) return null;
	const all = library.all();
	return { count: fillCard(card, viewingsOf(all, card.month), all, settings.bingoChallenges, settings.bingoOnce).filter(value => value !== null).length, total: card.cells.length };
}

function cellText(cell: string, language: string): string {
	const genre = genreOf(cell);
	if (genre !== null) return t('bingoGenre', { genre: genreName(genre, language) });
	return ownNameOf(cell) ?? t(`bingo.${cell as Challenge}`);
}

// A card of challenges for the month. It reads the viewing dates of the notes, and never writes in them.
export class BingoModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('feature.bingo'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private pool(): string[] {
		const { plugin } = this;
		return challengePool(plugin.library.all(), plugin.settings.bingoChallenges, plugin.shows('company'), Math.random, plugin.shows('ratings'));
	}

	// A new month starts a new card
	private card(): BingoCard {
		const { settings } = this.plugin;
		const month = toLocalDate(new Date()).slice(0, 7);
		if (settings.bingo?.month !== month) this.renew();
		return settings.bingo ?? makeCard(month, settings.bingoSize, this.pool());
	}

	private renew(): void {
		const { settings } = this.plugin;
		settings.bingo = makeCard(toLocalDate(new Date()).slice(0, 7), settings.bingoSize, this.pool());
		void this.plugin.saveSettings();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		const all = plugin.library.all();
		const card = this.card();
		const filled = fillCard(card, viewingsOf(all, card.month), all, settings.bingoChallenges, settings.bingoOnce);
		const ticked = filled.map(value => value !== null);
		const lines = fullLines(ticked, card.size);
		const count = ticked.filter(Boolean).length;
		contentEl.empty();
		const month = monthName(Number(card.month.slice(5)) - 1, 'long');
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: `${month.charAt(0).toUpperCase()}${month.slice(1)} ${card.month.slice(0, 4)}` });
		contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: [t('bingoCount', { count, total: card.cells.length }), count === card.cells.length ? t('bingoFull') : lines.length > 0 ? t('bingoLines', { count: lines.length }) : ''].filter(Boolean).join(' · '), attr: { role: 'status' } });
		const board = contentEl.createDiv({ cls: 'seen-and-noted-bingo' });
		board.style.setProperty('--seen-and-noted-grid-size', String(card.size));
		card.cells.forEach((cell, i) => {
			const value = filled[i] ?? null;
			const button = board.createEl('button', { cls: 'seen-and-noted-bingo-cell', attr: { type: 'button' } });
			button.toggleClass('is-ticked', value !== null);
			button.toggleClass('is-line', lines.some(line => line.includes(i)));
			if (value && value !== 'hand') renderPoster(button, plugin.posters.source(value.media, 'w185'), '');
			const text = button.createDiv({ cls: 'seen-and-noted-bingo-text' });
			text.createSpan({ text: cellText(cell, plugin.language()) });
			if (value) {
				setIcon(button.createSpan({ cls: 'seen-and-noted-bingo-tick', attr: { role: 'img', 'aria-label': t('bingoTicked') } }), 'check');
				if (value !== 'hand') text.createSpan({ cls: 'seen-and-noted-bingo-title', text: value.media.title });
			}
			button.addEventListener('click', () => this.renderCell(i));
		});
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t(settings.bingoOnce ? 'bingoHelpOnce' : 'bingoHelp') });
		new Setting(contentEl).addButton(button => button.setButtonText(t('bingoSettings')).onClick(() => this.renderSettings()));
	}

	// What ticks it, what could tick it, and a way to change it
	private renderCell(place: number): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		const card = this.card();
		const cell = card.cells[place];
		if (cell === undefined) return;
		const all = plugin.library.all();
		const today = toLocalDate(new Date());
		const matches = matcherOf(cell, all, settings.bingoChallenges);
		const value = fillCard(card, viewingsOf(all, card.month), all, settings.bingoChallenges, settings.bingoOnce)[place];
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: cellText(cell, plugin.language()) });
		if (value && value !== 'hand') contentEl.createEl('p', { cls: 'seen-and-noted-game-line', text: t('bingoBy', { title: value.media.title, date: formatDate(value.date) }) });
		if (!matches) {
			new Setting(contentEl).setName(t('bingoByHand')).addToggle(toggle => toggle.setValue(card.done.includes(cell)).onChange(isDone => {
				card.done = isDone ? [...card.done, cell] : card.done.filter(other => other !== cell);
				void plugin.saveSettings();
			}));
		} else if (!value && DEPENDS.includes(cell)) {
			contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: t('bingoDepends') });
		} else if (!value) {
			// Seen again: the ideas are what has been seen
			const ideas = all.filter(media => (cell === 'rewatch' || media.status === 'Watchlist') && matches({ media, date: today })).sort((a, b) => (b.average ?? 0) - (a.average ?? 0)).slice(0, MAX_IDEAS);
			if (ideas.length > 0) this.renderIdeas(ideas, cell === 'rewatch');
			else contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: t('bingoNoIdea') });
		}
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('bingoOther')).onClick(() => {
				const other = this.pool().find(name => !card.cells.includes(name));
				if (other === undefined) return;
				card.cells = card.cells.map((name, i) => i === place ? other : name);
				void plugin.saveSettings();
				this.renderCell(place);
			}))
			.addButton(button => {
				button.setButtonText(t('back')).setCta().onClick(() => this.render());
				button.buttonEl.focus();
			});
	}

	private renderIdeas(ideas: Media[], isSeen: boolean): void {
		const { contentEl, plugin } = this;
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t(isSeen ? 'bingoIdeasSeen' : 'bingoIdeas') });
		const grid = contentEl.createDiv({ cls: 'seen-and-noted-tiles is-small' });
		for (const media of ideas) {
			const tile = grid.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
			renderPoster(tile, plugin.posters.source(media, 'w185'), media.title);
			tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
			tile.addEventListener('click', () => {
				this.close();
				plugin.navigator.openSheet({ kind: 'media', path: media.path });
			});
		}
	}

	private renderSettings(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		const save = () => void plugin.saveSettings();
		contentEl.empty();
		new Setting(contentEl).setName(t('bingoSize')).setDesc(t('bingoSizeHelp')).addDropdown(dropdown => {
			SIZES.forEach(size => { dropdown.addOption(String(size), `${size} × ${size}`); });
			dropdown.setValue(String(settings.bingoSize)).onChange(value => { settings.bingoSize = Number(value); this.renew(); });
		});
		new Setting(contentEl).setName(t('bingoOnce')).setDesc(t('bingoOnceHelp')).addToggle(toggle => toggle.setValue(settings.bingoOnce).onChange(value => { settings.bingoOnce = value; save(); }));
		new Setting(contentEl).setName(t('bingoNew')).setDesc(t('bingoNewHelp')).addButton(button => button.setButtonText(t('bingoNewButton')).onClick(() => { this.renew(); this.render(); }));
		new Setting(contentEl).setName(t('bingoOwn')).setHeading();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('bingoOwnHelp') });
		settings.bingoChallenges.forEach((challenge, i) => {
			new Setting(contentEl).setName(challenge.name).setDesc(challenge.search || t('bingoByHandShort')).addExtraButton(button => button.setIcon('trash-2').setTooltip(t('bingoRemove', { name: challenge.name })).onClick(() => {
				settings.bingoChallenges = settings.bingoChallenges.filter((_, j) => j !== i);
				// Its cell would stay empty for ever
				const card = settings.bingo;
				if (card) {
					const other = this.pool().find(name => !card.cells.includes(name));
					card.cells = card.cells.map(cell => ownNameOf(cell) === challenge.name && other ? other : cell);
				}
				save();
				this.renderSettings();
			}));
		});
		const own: OwnChallenge = { name: '', search: '' };
		const add = () => {
			const name = own.name.trim();
			if (!name || settings.bingoChallenges.some(other => other.name === name)) return;
			settings.bingoChallenges = [...settings.bingoChallenges, { name, search: own.search.trim() }];
			this.addToCard(name);
			save();
			this.renderSettings();
			contentEl.querySelector<HTMLElement>('.seen-and-noted-bingo-new input')?.focus();
		};
		new Setting(contentEl).setClass('seen-and-noted-bingo-new')
			.addText(text => {
				text.setPlaceholder(t('bingoOwnName')).onChange(value => { own.name = value; });
				text.inputEl.setAttribute('aria-label', t('bingoOwnName'));
				text.inputEl.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) add(); });
			})
			.addText(text => {
				text.setPlaceholder(t('bingoOwnSearch')).onChange(value => { own.search = value; });
				text.inputEl.setAttribute('aria-label', t('bingoOwnSearch'));
				text.inputEl.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) add(); });
			})
			.addButton(button => button.setButtonText(t('bingoAdd')).onClick(add));
		new Setting(contentEl).addButton(button => button.setButtonText(t('back')).setCta().onClick(() => this.render()));
	}

	// Takes the place of a cell that is still empty, when there is one
	private addToCard(name: string): void {
		const { plugin } = this;
		const { settings } = plugin;
		const all = plugin.library.all();
		const card = this.card();
		const filled = fillCard(card, viewingsOf(all, card.month), all, settings.bingoChallenges, settings.bingoOnce);
		const isFree = (isEmpty: boolean) => card.cells.findIndex((cell, i) => (!isEmpty || filled[i] === null) && ownNameOf(cell) === null);
		const free = isFree(true) >= 0 ? isFree(true) : isFree(false);
		if (free >= 0) card.cells = card.cells.map((cell, i) => i === free ? `own:${name}` : cell);
	}
}
