import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { choose, chooseEqual, contenders, duelsLeft, isPlaced, opponent, startRange, type Range } from '../domain/duel';
import type { Media, MediaType } from '../domain/media';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine, renderPoster } from './components';
import { renderStars } from './stars';

export function renderDuelSide(parent: HTMLElement, plugin: ScreenModule, media: Media, onClick: () => void, hasRating = true): void {
	const button = parent.createEl('button', { cls: 'seen-and-noted-duel-side', attr: { type: 'button' } });
	renderPoster(button, plugin.posters.source(media, 'w342'), media.title);
	button.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
	const line = button.createDiv({ cls: 'seen-and-noted-facts', text: media.year ? `${media.year} ` : '' });
	if (hasRating && media.rating !== null) renderStars(line, plugin, media.rating);
	button.addEventListener('click', onClick);
}

export class DuelModal extends ModuleModal {
	private path: string | null = null;
	private ranking: Media[] = [];
	private waiting: Media[] = [];
	private range: Range = { low: 0, high: 0 };
	// The answers about this title, to go back
	private past: Range[] = [];
	private isSaving = false;

	constructor(private readonly plugin: ScreenModule, private type: MediaType | null = null) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('feature.duel'));
		this.scope.register([], 'ArrowLeft', () => { this.answer(true); return false; });
		this.scope.register([], 'ArrowRight', () => { this.answer(false); return false; });
		const types = (['Movie', 'Series'] as const).filter(type => contenders(this.plugin.library.all(), type, []).length > 1);
		const type = this.type ?? (types.length === 1 ? types[0] : null);
		if (type) void this.start(type);
		else if (types.length === 0) this.contentEl.createEl('p', { text: t('duelTooFew') });
		else {
			const setting = new Setting(this.contentEl).setName(t('duelWhat'));
			types.forEach(type => { setting.addButton(button => button.setButtonText(t(type === 'Movie' ? 'movies' : 'shows')).onClick(() => void this.start(type))); });
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async start(type: MediaType): Promise<void> {
		this.type = type;
		await this.plugin.run(async () => {
			const list = await this.plugin.lists.findDuel(type);
			this.path = list?.path ?? null;
			this.ranking = Array.from(new Map((list?.entries ?? []).flatMap(({ media }) => media ? [[media.path, media] as const] : [])).values());
			this.waiting = contenders(this.plugin.library.all(), type, this.ranking);
			if (this.ranking.length === 0) this.ranking.push(...this.waiting.splice(0, 1));
			this.next();
		});
	}

	private next(): void {
		const [media] = this.waiting;
		this.past = [];
		if (media) this.range = startRange(this.ranking, media);
		void this.settle();
	}

	private answer(isBetter: boolean): void {
		if (this.waiting.length === 0 || this.isSaving || isPlaced(this.range)) return;
		this.past.push(this.range);
		this.range = choose(this.range, isBetter);
		void this.settle();
	}

	// Asks the next question, or writes the place when it is found
	private async settle(): Promise<void> {
		const [media] = this.waiting;
		if (!media || !isPlaced(this.range)) return this.render();
		const place = this.range.low;
		this.isSaving = true;
		const isSaved = await this.plugin.run(async () => {
			const { lists } = this.plugin;
			if (this.path) await lists.insert(this.path, media, this.ranking[place] ?? null);
			else this.path = await lists.createDuel(this.type ?? media.type, [...this.ranking.slice(0, place), media, ...this.ranking.slice(place)]);
		});
		this.isSaving = false;
		// The ranking was deleted meanwhile
		if (!isSaved) return this.close();
		this.ranking.splice(place, 0, media);
		this.waiting.shift();
		this.next();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		const [media] = this.waiting;
		const other = this.ranking[opponent(this.range)];
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('duelProgress', { count: this.path ? this.ranking.length : 0, total: this.ranking.length + this.waiting.length }) });
		if (!media || !other) {
			contentEl.createEl('p', { text: t('duelDone') });
			this.renderEnd();
			return;
		}
		const pair = contentEl.createDiv({ cls: 'seen-and-noted-duel' });
		renderDuelSide(pair, this.plugin, media, () => this.answer(true));
		renderDuelSide(pair, this.plugin, other, () => this.answer(false));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-duel-left', text: t('duelLeft', { count: duelsLeft(this.range), title: media.title }) });
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('undoChoice')).setDisabled(this.past.length === 0).onClick(() => {
				this.range = this.past.pop() ?? this.range;
				this.render();
			}))
			.addButton(button => button.setButtonText(t('duelEqual')).onClick(() => {
				if (this.isSaving) return;
				this.range = chooseEqual(this.range);
				void this.settle();
			}))
			.addButton(button => button.setButtonText(t('duelSkip')).onClick(() => {
				if (this.isSaving) return;
				this.waiting.shift();
				this.next();
			}));
		this.renderEnd();
	}

	private renderEnd(): void {
		const { path } = this;
		if (!path) return;
		new Setting(this.contentEl).setDesc(t('duelSaved')).addButton(button => button.setButtonText(t('duelSee')).onClick(() => {
			this.close();
			void this.plugin.navigator.openList(path);
		}));
	}
}
