import { Setting } from 'obsidian';
import { TIERS, type Tier } from '../../domain/games';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import { buttonLine, renderPoster } from '../components';
import { describePicture, renderLooks, savePictures, sendLabel, sendPicture } from '../picture';
import { GameModal, SaveListModal, type GameSource } from './gameModal';
import { drawTierList } from './tierListImage';

type Place = Tier | 'waiting';

// Closed by mistake: the work is still there until Obsidian restarts
let draft: { name: string; titles: Media[]; places: Map<string, Place> } | null = null;

export class TierListModal extends GameModal {
	protected readonly game = 'tierList';
	protected readonly sizes = [10, 20, 30, 50];
	protected readonly usualSize = 20;
	private name = '';
	private titles: Media[] = [];
	private readonly rows = new Map<Place, HTMLElement>();
	// A tile is moved, never drawn again
	private readonly tiles = new Map<string, HTMLElement>();
	private selected: string | null = null;
	private dragged: string | null = null;
	private hint: HTMLElement | null = null;
	private posters = new Map<string, ImageBitmap | null>();

	onOpen(): void {
		super.onOpen();
		for (const tier of TIERS) {
			this.scope.register([], tier.toLowerCase(), event => {
				if (this.rows.size === 0) return true;
				event.preventDefault();
				this.place(tier);
				return false;
			});
		}
	}

	onClose(): void {
		this.keepDraft();
		this.freePosters();
		super.onClose();
	}

	protected renderOptions(parent: HTMLElement): void {
		this.rows.clear();
		const saved = draft;
		if (!saved) return;
		new Setting(parent).setName(t('tierResume')).setDesc(saved.name).addButton(button => button.setButtonText(t('continue')).onClick(() => {
			// Titles can have been removed since
			const known = new Set(this.plugin.library.all().map(({ path }) => path));
			this.showBoard(saved.name, saved.titles.filter(({ path }) => known.has(path)), saved.places);
		}));
	}

	protected begin(titles: Media[], { name, tiers }: GameSource): void {
		this.showBoard(name, titles, tiers ?? new Map<string, Place>());
	}

	private freePosters(): void {
		this.posters.forEach(poster => poster?.close());
		this.posters.clear();
	}

	private showBoard(name: string, titles: Media[], places: Map<string, Place>): void {
		this.freePosters();
		const { contentEl, plugin } = this;
		this.name = name;
		this.titles = titles;
		this.selected = null;
		this.rows.clear();
		this.tiles.clear();
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('tierHelp') });
		const board = contentEl.createDiv({ cls: 'seen-and-noted-tiers' });
		for (const tier of TIERS) {
			const row = board.createDiv({ cls: 'seen-and-noted-tier' });
			row.createEl('button', { cls: `seen-and-noted-tier-name is-${tier.toLowerCase()}`, text: tier, attr: { type: 'button', 'aria-label': t('tierPlace', { tier }) } })
				.addEventListener('click', () => this.place(tier));
			this.addRow(tier, row.createDiv({ cls: 'seen-and-noted-tier-titles' }), row);
		}
		this.hint = contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-tier-hint', attr: { 'aria-live': 'polite' } });
		const waiting = contentEl.createDiv({ cls: 'seen-and-noted-tier-titles is-waiting' });
		this.addRow('waiting', waiting, waiting);
		for (const media of titles) {
			const { path, title } = media;
			const tile = createEl('button', { cls: 'seen-and-noted-tier-title', attr: { type: 'button', draggable: 'true', 'aria-label': title, 'aria-pressed': 'false', 'data-path': path } });
			renderPoster(tile, plugin.posters.source(media, 'w185'), title);
			tile.addEventListener('click', () => this.select(this.selected === path ? null : path));
			tile.addEventListener('dragstart', event => {
				this.dragged = path;
				event.dataTransfer?.setData('text/plain', title);
			});
			tile.addEventListener('dragend', () => { this.dragged = null; });
			this.tiles.set(path, tile);
			this.rows.get(places.get(path) ?? 'waiting')?.append(tile);
		}
		this.selectNext();

		const actions = buttonLine(contentEl).addButton(button => button.setButtonText(t('changeTitles')).onClick(() => {
			this.keepDraft();
			this.playAgain();
		}));
		if (plugin.shows('lists')) actions.addButton(button => button.setButtonText(t('saveAsList')).onClick(() => new SaveListModal(plugin, `Tier list ${this.shortName()}`.trim(), this.placed().map(({ media, tier }) => ({ media, comment: tier }))).open()));
		actions.addButton(button => button.setButtonText(t('tierPicture')).setCta().onClick(() => void plugin.run(() => this.renderPicture())));
	}

	private addRow(place: Place, titles: HTMLElement, target: HTMLElement): void {
		this.rows.set(place, titles);
		target.addEventListener('dragover', event => { if (this.dragged) event.preventDefault(); });
		target.addEventListener('drop', event => {
			const tile = this.dragged && this.tiles.get(this.dragged);
			if (!tile) return;
			event.preventDefault();
			const { target: over } = event;
			const before = over instanceof Element ? over.closest('.seen-and-noted-tier-title') : null;
			if (before && before !== tile && titles.contains(before)) before.before(tile);
			else if (before !== tile) titles.append(tile);
			this.dragged = null;
			this.selectNext();
		});
	}

	private select(path: string | null): void {
		this.selected = path;
		for (const [other, tile] of this.tiles) tile.setAttribute('aria-pressed', String(other === path));
		const media = this.titles.find(title => title.path === path);
		this.hint?.setText(media ? t('tierSelected', { title: media.title }) : this.rows.get('waiting')?.hasChildNodes() ? t('tierPick') : t('tierDone'));
	}

	private selectNext(): void {
		this.select(this.rows.get('waiting')?.querySelector<HTMLElement>('.seen-and-noted-tier-title')?.dataset['path'] ?? null);
	}

	private place(tier: Tier): void {
		const tile = this.selected && this.tiles.get(this.selected);
		if (!tile) return;
		this.rows.get(tier)?.append(tile);
		this.selectNext();
	}

	private in(place: Place): Media[] {
		const paths = Array.from(this.rows.get(place)?.children ?? []).map(tile => (tile as HTMLElement).dataset['path']);
		return paths.flatMap(path => this.titles.find(media => media.path === path) ?? []);
	}

	private placed(): { media: Media; tier: Tier }[] {
		return TIERS.flatMap(tier => this.in(tier).map(media => ({ media, tier })));
	}

	private keepDraft(): void {
		if (this.rows.size === 0) return;
		const placed = this.placed();
		if (placed.length === 0) return;
		draft = { name: this.name, titles: [...placed.map(({ media }) => media), ...this.in('waiting')], places: new Map(placed.map(({ media, tier }) => [media.path, tier])) };
	}

	// "List: Best thrillers" -> "Best thrillers"
	private shortName(): string {
		return this.name.replace(/^[^:]+ ?: /, '');
	}

	private async renderPicture(): Promise<void> {
		const { contentEl, plugin } = this;
		this.keepDraft();
		const rows = TIERS.map(tier => ({ tier, titles: this.in(tier) }));
		const all = rows.flatMap(({ titles }) => titles);
		const posters = new Map(await Promise.all(all.map(async media => [media.path, await plugin.posters.bitmap(media)] as const)));
		if (!contentEl.isConnected) return posters.forEach(poster => poster?.close());
		this.rows.clear();
		contentEl.empty();
		const canvas = createEl('canvas', { cls: 'seen-and-noted-recap' });
		describePicture(canvas, rows.map(({ tier, titles }) => `${tier}: ${titles.map(({ title }) => title).join(', ')}`).join('. '));
		this.posters = posters;
		const palette = plugin.themes.palette(contentEl.ownerDocument);
		const file = `Tier list ${this.shortName()}`.replace(/[\\/:*?"<>|#^[\]]/g, ' ').trim();
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('back')).onClick(() => { if (draft) this.showBoard(draft.name, draft.titles, draft.places); else this.playAgain(); }))
			.addButton(button => button.setButtonText(t('recapSave')).onClick(() => void plugin.run(() => savePictures(this.app, [canvas], file))))
			.addButton(button => button.setButtonText(sendLabel()).setCta().onClick(() => void plugin.run(() => sendPicture(canvas, file))));
		renderLooks(contentEl, plugin, 'tierList', look => drawTierList(canvas, this.shortName(), rows, posters, palette, look))();
		contentEl.append(canvas);
	}
}
