import { BasesView, normalizePath, Notice, stringifyYaml, TFile, type QueryController, type App, type Plugin } from 'obsidian';
import { hasFeature } from '../domain/features';
import { statusLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import { renderCard } from './components';
import { NearbyPlaces } from './nearby';

export const BASES_VIEW = 'seen-and-noted-posters';
const OFF = 'seen-and-noted-base-off';

class PosterView extends BasesView {
	type = BASES_VIEW;
	private readonly element: HTMLElement;
	private places: NearbyPlaces | null = null;

	constructor(controller: QueryController, parent: HTMLElement, private readonly plugin: ScreenModule) {
		super(controller);
		this.element = parent.createDiv({ cls: 'seen-and-noted seen-and-noted-base' });
	}

	onload(): void {
		this.plugin.posterViews.add(this);
		// Posters saved in the vault are not part of the data of the base
		this.registerEvent(this.plugin.library.on('changed', () => this.onDataUpdated()));
	}

	onunload(): void {
		this.plugin.posterViews.delete(this);
		this.places?.stop();
		this.element.remove();
	}

	// Its type goes too: Obsidian would keep it instead of asking the next module for a new one
	leave(): void {
		this.type = OFF;
		this.showOff();
	}

	private showOff(): void {
		this.places?.stop();
		this.element.empty();
		this.element.createEl('p', { cls: `seen-and-noted-muted ${OFF}`, text: t('viewOff') });
	}

	onDataUpdated(): void {
		if (this.plugin.stopped.aborted) return this.showOff();
		if (!this.data) return;
		const media = new Map(this.plugin.library.all().map(item => [item.path, item]));
		const width = Number(this.config.get('posterWidth')) || this.plugin.settings.posterWidth;
		this.places?.stop();
		this.element.empty();
		const places = this.places = new NearbyPlaces(this.element);
		if (this.config.get('addButton') !== false) {
			const bar = this.element.createDiv({ cls: 'seen-and-noted-base-bar' });
			bar.createEl('button', { text: t('add'), attr: { type: 'button' } }).addEventListener('click', () => this.plugin.navigator.openAdd());
		}
		for (const group of this.data.groupedData) {
			if (group.hasKey()) this.element.createEl('h3', { text: String(group.key) });
			const grid = this.element.createDiv({ cls: 'seen-and-noted-grid' });
			grid.style.setProperty('--seen-and-noted-poster-width', `${width}px`);
			for (const { file } of group.entries) {
				const item = media.get(file.path);
				if (item) places.add(grid, place => renderCard(place, this.plugin, item));
				else grid.createEl('button', { text: file.basename, attr: { type: 'button' } }).addEventListener('click', () => void this.app.workspace.getLeaf('tab').openFile(file));
			}
		}
		places.start();
	}
}

// Our sentence or the one of Obsidian, which names the view it does not know
const isOff = (element: Element) => element.querySelector(`.${OFF}`) !== null || element.textContent?.includes(BASES_VIEW) === true;

// The bases that lost their posters while the module was turned off or the plugin updated do not come back by themselves
export function refreshBases({ vault, workspace }: App): void {
	let isInNote = false;
	workspace.iterateAllLeaves(leaf => {
		const { containerEl } = leaf.view;
		if (leaf.view.getViewType() !== 'bases') isInNote ||= Array.from(containerEl.querySelectorAll('.bases-embed')).some(isOff);
		else if (isOff(containerEl)) {
			const state = leaf.getViewState();
			void leaf.setViewState({ type: 'empty' }).then(() => leaf.setViewState(state));
		}
	});
	// In a note, Obsidian looks for the view again when it is told that the base has changed.
	// Nothing is written and the note stays open, with its cursor and its undo.
	if (isInNote) vault.getFiles().filter(({ extension }) => extension === 'base').forEach(file => vault.trigger('modify', file));
}

// Does nothing when Bases is turned off
export function registerBases(obsidian: Pick<Plugin, 'registerBasesView'>, plugin: ScreenModule, id: string): void {
	obsidian.registerBasesView(id, {
		name: 'Seen & Noted',
		icon: 'clapperboard',
		factory: (controller, parent) => new PosterView(controller, parent, plugin),
		options: () => [{ type: 'slider', key: 'posterWidth', displayName: t('posterWidth'), min: 80, max: 260, step: 10, default: plugin.settings.posterWidth }, { type: 'toggle', key: 'addButton', displayName: t('baseAddButton'), default: true }],
	});
}

export async function createBase(plugin: ScreenModule): Promise<void> {
	const { app, settings, library } = plugin;
	const folder = normalizePath(settings.folder || '/');
	const path = normalizePath(`${folder}/Seen & Noted.base`);
	const existing = app.vault.getAbstractFileByPath(path);
	if (existing) new Notice(t('baseExists'));
	const file = existing ?? await (async () => {
		await library.notes.ensureFolder(folder);
		const map = library.properties();
		const id = (name: string) => `note.${map.name(name)}`;
		// In a formula, a name with a space needs brackets
		const value = (name: string) => /^\w+$/.test(map.name(name)) ? id(name) : `note[${JSON.stringify(map.name(name))}]`;
		const hasRatings = hasFeature(settings.hiddenFeatures, 'ratings');
		const byDate = [{ property: id('watched'), direction: 'DESC' }];
		return app.vault.create(path, stringifyYaml({
			filters: { and: [...(folder === '/' ? [] : [`file.inFolder(${JSON.stringify(folder)})`]), `!${value('Type')}.isEmpty()`] },
			views: [
				{ type: BASES_VIEW, name: t('baseAll'), sort: byDate },
				{ type: BASES_VIEW, name: statusLabel('Watchlist'), filters: { or: ['Watchlist', ...settings.ownStatuses.filter(({ as }) => as === 'Watchlist').map(({ name }) => name)].map(status => `${value('Status')} == ${JSON.stringify(status)}`) }, sort: [{ property: id('Title'), direction: 'ASC' }] },
				...(hasRatings ? [{ type: BASES_VIEW, name: t('baseBest'), filters: { and: [`${value('Rating')} >= 4`] }, sort: [{ property: id('Rating'), direction: 'DESC' }] }] : []),
				{ type: 'table', name: t('widget.list'), order: ['Title', 'Type', ...(hasRatings ? ['Rating'] : []), 'Status', 'watched', 'Genre', 'Director'].map(id), sort: byDate },
			],
		}));
	})();
	if (file instanceof TFile) await app.workspace.getLeaf('tab').openFile(file);
}
