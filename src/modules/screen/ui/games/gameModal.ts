import { ModuleModal } from '../../../../core/modal';
import { addJustWatch } from '../credits';
import { Notice, Setting } from 'obsidian';
import { keepPossible, NO_CONDITIONS, withConditions, type Conditions } from '../../domain/conditions';
import { contenders } from '../../domain/duel';
import { draw } from '../../domain/favorite';
import type { Game } from '../../domain/features';
import { readTier, type Tier } from '../../domain/games';
import type { Media } from '../../domain/media';
import { formatDuration, t } from '../../i18n';
import type { ScreenModule } from '../../module';
import type { GameChoice } from '../../settings';
import { hasTaste, pageOf } from '../../services/suggestions';
import { renderConditions } from './conditions';

const GOOD_RATING = 4;
// Enough titles for a saga or a director to be worth a game
const MIN_GROUP = 4;
const MAX_GROUPS = 12;

export interface GameSource {
	kind: 'ideas' | 'all' | 'seen' | 'best' | 'watchlist' | 'other';
	name: string;
	titles: Media[];
	// A tier list that was saved
	tiers?: Map<string, Tier>;
}

export interface SavedTitle { media: Media; comment?: string }

function groups(items: Media[], names: (media: Media) => string[], label: 'gameSaga' | 'gameDirector'): GameSource[] {
	const found = new Map<string, Media[]>();
	for (const media of items) for (const name of names(media)) if (name) found.set(name, [...found.get(name) ?? [], media]);
	return Array.from(found).filter(([, titles]) => titles.length >= MIN_GROUP).sort((a, b) => b[1].length - a[1].length).slice(0, MAX_GROUPS)
		.map(([name, titles]) => ({ kind: 'other', name: t(label, { name }), titles }));
}

async function gameSources(plugin: ScreenModule): Promise<GameSource[]> {
	const all = plugin.library.all();
	const movies = contenders(all, 'Movie', []);
	const lists = plugin.shows('lists') ? await plugin.lists.all() : [];
	return [
		{ kind: 'all', name: t('gameAll'), titles: all },
		{ kind: 'seen', name: t('favoriteMovies'), titles: movies },
		{ kind: 'best', name: t('favoriteBest'), titles: movies.filter(({ rating }) => rating !== null && rating >= GOOD_RATING) },
		{ kind: 'other', name: t('favorites'), titles: all.filter(({ isFavorite }) => isFavorite) },
		{ kind: 'other', name: t('favoriteShows'), titles: contenders(all, 'Series', []) },
		{ kind: 'watchlist', name: t('favoriteWatchlist'), titles: all.filter(({ status }) => status === 'Watchlist') },
		...lists.map(({ name, entries }): GameSource => ({
			kind: 'other', name: t('favoriteList', { name }),
			titles: Array.from(new Set(entries.flatMap(({ media }) => media ?? []))),
			tiers: new Map(entries.flatMap(({ media, comment }) => {
				const tier = readTier(comment);
				return media && tier ? [[media.path, tier] as const] : [];
			})),
		})),
		...groups(movies, ({ collection }) => [collection], 'gameSaga'),
		...groups(movies, ({ directors }) => directors, 'gameDirector'),
	];
}

// The first screen is the same for every game: which titles, and how many
export abstract class GameModal extends ModuleModal {
	protected abstract readonly game: Game;
	protected readonly sizes: readonly number[] = [8, 16, 32, 64];
	protected readonly usualSize: number = 16;
	protected readonly hasAll: boolean = true;
	protected readonly minimum: number = 2;
	protected readonly firstSource: GameSource['kind'] = 'seen';
	// The whole library, with what has not been seen
	protected readonly hasLibrary: boolean = false;
	// Genre, length, decade…
	protected readonly hasConditions: boolean = false;
	// New titles from TMDB, looked for only when they are chosen
	protected readonly hasIdeas: boolean = false;
	// Enough to play, once the conditions are met
	protected readonly least: number = 2;

	constructor(protected readonly plugin: ScreenModule) {
		super(plugin);
	}

	protected abstract begin(titles: Media[], source: GameSource): void;

	// Titles that cannot be part of this game
	protected isUsable(_media: Media): boolean {
		return true;
	}

	// Other settings, before the button
	protected renderOptions(_parent: HTMLElement): void { /* None by default */ }

	// What the options above add to the remembered choices
	protected saveOptions(_choice: GameChoice): void { /* None by default */ }

	// The choices of the last game
	protected get choice(): GameChoice {
		return this.plugin.settings.gameChoices[this.game] ?? {};
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t(`feature.${this.game}`));
		void this.plugin.run(() => this.renderStart());
	}

	onClose(): void {
		this.contentEl.empty();
	}

	protected async renderStart(): Promise<void> {
		const sources = (await gameSources(this.plugin)).map(source => ({ ...source, titles: source.titles.filter(media => this.isUsable(media)) }))
			.filter(({ kind, titles }) => titles.length >= this.minimum && (kind !== 'all' || this.hasLibrary));
		const { contentEl, choice, plugin } = this;
		contentEl.empty();
		if (this.hasIdeas && plugin.settings.apiKey && hasTaste(plugin)) {
			sources.push({ kind: 'ideas', name: t('discover'), titles: [] });
		}
		let source = sources.find(({ name }) => name === choice.source) ?? sources.find(({ kind }) => kind === this.firstSource) ?? sources[0];
		if (!source) return void contentEl.createEl('p', { text: t('gameTooFew', { count: this.minimum }) });
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t(`feature.${this.game}.help`) });
		// 0: all of them
		let wantedCount = source.name === choice.source ? choice.count : undefined;
		let count = 0;
		let conditions: Conditions = { ...NO_CONDITIONS, ...choice.conditions };
		let titles: Media[] = [];
		let start: HTMLButtonElement | null = null;
		const among = contentEl.createDiv({ cls: 'seen-and-noted-game-part' });
		const filters = contentEl.createDiv();
		const others = contentEl.createDiv({ cls: 'seen-and-noted-game-part' });
		const size = contentEl.createDiv({ cls: 'seen-and-noted-game-part' });
		const renderSize = (kind: GameSource['kind']) => {
			const total = titles.length;
			size.empty();
			const smaller = this.sizes.filter(value => value < total);
			const sizes = this.hasAll || smaller.length < this.sizes.length ? [...smaller, total] : smaller;
			// A list, a saga or a director is wanted whole, when it is not too long
			const isWhole = this.hasAll && kind === 'other' && total <= Math.max(0, ...this.sizes);
			count = !isWhole && sizes.includes(this.usualSize) ? this.usualSize : sizes[sizes.length - 1] ?? total;
			if (wantedCount === 0 && sizes.includes(total)) count = total;
			else if (wantedCount && sizes.includes(wantedCount)) count = wantedCount;
			if (this.sizes.length === 0 || total === 0) return;
			new Setting(size).setName(t('favoriteCount')).setDesc(count < total || sizes.length > 1 ? t('favoriteCountHelp') : '').addDropdown(dropdown => {
				sizes.forEach(value => { dropdown.addOption(String(value), value === total ? t('favoriteAll', { count: total }) : String(value)); });
				dropdown.setValue(String(count)).onChange(value => {
					count = Number(value);
					wantedCount = count === total ? 0 : count;
				});
			});
		};
		const setTitles = (kind: GameSource['kind'], found: Media[]) => {
			titles = found;
			renderSize(kind);
			if (start) start.disabled = titles.length < this.least;
		};
		const loadIdeas = async (used: GameSource) => {
			titles = [];
			if (start) start.disabled = true;
			size.empty();
			filters.empty();
			others.empty();
			const line = filters.createEl('p', { cls: 'seen-and-noted-muted', text: t('loading'), attr: { role: 'status' } });
			let problem = '';
			try {
				used.titles = (await plugin.suggestions.titles()).filter(media => this.isUsable(media));
				if (used.titles.length < this.least) problem = t('ideasNone');
			} catch (error) {
				problem = plugin.describeError(error);
			}
			// Closed, or something else was chosen while it was loading
			if (!line.isConnected) return;
			if (problem) line.setText(problem);
			else useSource(used);
			new Setting(others).addButton(button => button.setButtonText(t('otherIdeas')).onClick(() => {
				plugin.suggestions.renew();
				void loadIdeas(used);
			}));
		};
		const useSource = (used: GameSource) => {
			others.empty();
			if (used.kind === 'ideas' && used.titles.length === 0) return void loadIdeas(used);
			if (!this.hasConditions) return setTitles(used.kind, used.titles);
			conditions = keepPossible(conditions, used.titles);
			renderConditions(filters, used.titles, conditions, changed => {
				conditions = changed;
				setTitles(used.kind, withConditions(used.titles, changed));
			});
		};
		new Setting(among).setName(t('favoriteAmong')).addDropdown(dropdown => {
			sources.forEach(({ kind, name, titles }, i) => { dropdown.addOption(String(i), kind === 'ideas' ? name : `${name} (${titles.length})`); });
			dropdown.setValue(String(sources.indexOf(source as GameSource))).onChange(value => {
				source = sources[Number(value)];
				wantedCount = undefined;
				if (source) useSource(source);
			});
		});
		useSource(source);
		this.renderOptions(contentEl);
		new Setting(contentEl).setClass('seen-and-noted-start').addButton(button => {
			start = button.setButtonText(t('start')).setCta().onClick(() => {
				if (!source) return;
				const played: GameChoice = { source: source.name, ...(wantedCount === undefined ? {} : { count: wantedCount }), ...(this.hasConditions ? { conditions } : {}) };
				this.saveOptions(played);
				this.plugin.settings.gameChoices[this.game] = played;
				void this.plugin.saveSettings();
				this.begin(draw(titles, count), source);
			}).buttonEl;
			start.disabled = titles.length < this.least;
		});
	}

	protected playAgain(): void {
		void this.plugin.run(() => this.renderStart());
	}

	protected openSheet(media: Media): void {
		this.close();
		this.plugin.navigator.openSheet(pageOf(media));
	}

	// What helps to say yes, without opening the sheet
	protected renderFacts(parent: HTMLElement, { runtime, genres, providers }: Media): void {
		const facts = [runtime ? formatDuration(runtime) : '', genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
		if (facts) parent.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: facts });
		if (providers.length > 0 && this.plugin.shows('whereToWatch')) addJustWatch(parent.createEl('p', { cls: 'seen-and-noted-game-line', text: t('watchOn', { names: providers.slice(0, 4).join(', ') }) }));
	}
}

// The result of a game becomes a list like the others
export class SaveListModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private name: string, private readonly titles: SavedTitle[]) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('saveAsList'));
		const save = () => void this.plugin.run(async () => {
			await this.plugin.lists.createShared(this.name, true, this.titles.map(({ media, comment = '' }) => ({ title: media.title, year: String(media.year ?? ''), type: media.type, id: media.tmdbId, comment, media })));
			new Notice(t('pasteDone', { name: this.name }));
			this.close();
		});
		new Setting(this.contentEl).setName(t('listName')).addText(text => {
			text.setValue(this.name).onChange(value => { this.name = value; });
			text.inputEl.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) save(); });
			window.setTimeout(() => text.inputEl.select());
		});
		new Setting(this.contentEl).addButton(button => button.setButtonText(t('createList')).setCta().onClick(save));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
