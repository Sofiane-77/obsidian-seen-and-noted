import { ModuleFuzzyModal, ModuleModal } from '../../../../core/modal';
import { setIcon, Setting } from 'obsidian';
import { WATCHED_STATUSES, type Media } from '../../domain/media';
import { t } from '../../i18n';
import type { ScreenModule } from '../../module';
import { buttonLine, renderPoster } from '../components';
import { describePicture, renderLooks, savePictures, sendLabel, sendPicture } from '../picture';
import { SaveListModal } from './gameModal';
import { drawGrid } from './gridImage';

const SIZES = [2, 3, 4, 5];

class TitlePicker extends ModuleFuzzyModal<Media> {
	constructor(plugin: ScreenModule, private readonly titles: Media[], private readonly onPick: (media: Media) => void) {
		super(plugin);
		this.setPlaceholder(t('gridPick'));
	}

	getItems(): Media[] {
		return this.titles;
	}

	getItemText({ title, year }: Media): string {
		return year ? `${title} (${year})` : title;
	}

	onChooseItem(media: Media): void {
		this.onPick(media);
	}
}

const byRating = (a: Media, b: Media) => (b.rating ?? 0) - (a.rating ?? 0) || (b.average ?? 0) - (a.average ?? 0);

// The titles that sum someone up, as a picture. Kept in the settings until it is changed.
export class GridModal extends ModuleModal {
	private dragged: number | null = null;
	private posters = new Map<string, ImageBitmap | null>();

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('feature.grid'));
		this.render();
	}

	onClose(): void {
		this.freePosters();
		this.contentEl.empty();
	}

	private get grid(): { name: string; size: number; paths: string[] } {
		return this.plugin.settings.grid ??= { name: t('gridName'), size: 3, paths: [] };
	}

	private titles(): (Media | null)[] {
		const { size, paths } = this.grid;
		const known = new Map(this.plugin.library.all().map(media => [media.path, media]));
		return Array.from({ length: size * size }, (_, i) => known.get(paths[i] ?? '') ?? null);
	}

	private set(titles: (Media | null)[]): void {
		// A smaller grid keeps the others for later, without the ones that were chosen again
		const shown = titles.map(media => media?.path ?? '');
		this.grid.paths = [...shown, ...this.grid.paths.slice(shown.length).map(path => shown.includes(path) ? '' : path)];
		void this.plugin.saveSettings();
		this.render();
	}

	private best(): Media[] {
		return this.plugin.library.all().filter(({ status }) => WATCHED_STATUSES.includes(status)).sort(byRating);
	}

	// Compared by note: the library is read again after each change
	private others(titles: (Media | null)[]): Media[] {
		const paths = new Set(titles.map(media => media?.path));
		return this.best().filter(({ path }) => !paths.has(path));
	}

	private pick(place: number): void {
		const titles = this.titles();
		new TitlePicker(this.plugin, this.others(titles), media => {
			this.set(titles.map((other, i) => i === place ? media : other));
			this.focus(titles.findIndex((other, i) => i !== place && !other));
		}).open();
	}

	private focus(place: number): void {
		this.contentEl.querySelectorAll<HTMLElement>('.seen-and-noted-grid-place')[place]?.focus();
	}

	private freePosters(): void {
		this.posters.forEach(poster => poster?.close());
		this.posters.clear();
	}

	private render(): void {
		this.freePosters();
		const { contentEl, grid, plugin } = this;
		const titles = this.titles();
		const chosen = titles.filter(media => media !== null);
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('gridHelp') });
		new Setting(contentEl).setName(t('gridTitle')).addText(text => text.setValue(grid.name).onChange(value => { grid.name = value.trim(); void plugin.saveSettings(); }))
			.addDropdown(dropdown => {
				SIZES.forEach(size => { dropdown.addOption(String(size), `${size} × ${size}`); });
				dropdown.selectEl.setAttribute('aria-label', t('gridSize'));
				dropdown.setValue(String(grid.size)).onChange(value => { grid.size = Number(value); this.set(this.titles()); });
			});
		const board = contentEl.createDiv({ cls: 'seen-and-noted-favorites' });
		board.style.setProperty('--seen-and-noted-grid-size', String(grid.size));
		titles.forEach((media, i) => {
			const holder = board.createDiv({ cls: 'seen-and-noted-grid-holder' });
			const button = holder.createEl('button', { cls: 'seen-and-noted-grid-place', attr: { type: 'button', 'aria-label': media ? t('gridChange', { title: media.title }) : t('gridAdd', { place: i + 1 }) } });
			if (media) {
				renderPoster(button, plugin.posters.source(media, 'w342'), media.title);
				button.draggable = true;
				button.addEventListener('dragstart', () => { this.dragged = i; });
				button.addEventListener('dragend', () => { this.dragged = null; });
				const remove = holder.createEl('button', { cls: 'clickable-icon seen-and-noted-grid-remove', attr: { type: 'button', 'aria-label': t('gridRemove', { title: media.title }) } });
				setIcon(remove, 'x');
				remove.addEventListener('click', () => { this.set(titles.map((other, j) => j === i ? null : other)); this.focus(i); });
			} else setIcon(button, 'plus');
			button.addEventListener('click', () => this.pick(i));
			holder.addEventListener('dragover', event => { if (this.dragged !== null) event.preventDefault(); });
			holder.addEventListener('drop', event => {
				const from = this.dragged;
				if (from === null) return;
				event.preventDefault();
				this.dragged = null;
				this.set(titles.map((other, j) => j === i ? titles[from] ?? null : j === from ? media : other));
			});
		});
		const actions = buttonLine(contentEl);
		if (chosen.length < titles.length) {
			actions.addButton(button => button.setButtonText(t('gridFill')).onClick(() => {
				const others = this.others(titles);
				this.set(titles.map(media => media ?? others.shift() ?? null));
			}));
		}
		if (chosen.length > 0) {
			actions.addButton(button => button.setButtonText(t('gridEmpty')).onClick(() => this.set(titles.map(() => null))));
			if (plugin.shows('lists')) actions.addButton(button => button.setButtonText(t('saveAsList')).onClick(() => new SaveListModal(plugin, grid.name || t('feature.grid'), chosen.map(media => ({ media }))).open()));
			actions.addButton(button => button.setButtonText(t('tierPicture')).setCta().onClick(() => void plugin.run(() => this.renderPicture())));
		}
	}

	private async renderPicture(): Promise<void> {
		const { contentEl, grid, plugin } = this;
		const titles = this.titles();
		const posters = new Map(await Promise.all(titles.filter(media => media !== null).map(async media => [media.path, await plugin.posters.bitmap(media)] as const)));
		if (!contentEl.isConnected) return posters.forEach(poster => poster?.close());
		contentEl.empty();
		const canvas = createEl('canvas', { cls: 'seen-and-noted-recap' });
		describePicture(canvas, `${grid.name}. ${titles.flatMap(media => media?.title ?? []).join(', ')}`);
		this.posters = posters;
		const palette = plugin.themes.palette(contentEl.ownerDocument);
		const file = grid.name.replace(/[\\/:*?"<>|#^[\]]/g, ' ').trim() || t('feature.grid');
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('back')).onClick(() => this.render()))
			.addButton(button => button.setButtonText(t('recapSave')).onClick(() => void plugin.run(() => savePictures(this.app, [canvas], file))))
			.addButton(button => button.setButtonText(sendLabel()).setCta().onClick(() => void plugin.run(() => sendPicture(canvas, file))));
		renderLooks(contentEl, plugin, 'grid', look => drawGrid(canvas, grid.name, grid.size, titles, posters, palette, look))();
		contentEl.append(canvas);
	}
}
