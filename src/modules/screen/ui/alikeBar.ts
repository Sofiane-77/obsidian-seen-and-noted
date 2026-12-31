import { genreFor, isEmptySearch, NO_ALIKE, sameSearch, saveSearch, withSeed, wishesOf, withWish, type AlikeSearch, type AlikeSeed, type AlikeWish } from '../domain/alike';
import type { MediaType } from '../domain/media';
import { formatDuration, formatNumber, t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { AddModal } from './addModal';

const LENGTHS = [90, 120, 150];
const AVERAGES = [6, 7, 8];
const FIRST_DECADE = 1930;
const PROPOSED = 6;

type Genre = { id: number; name: string };

// The titles to start from, the wishes and the searches that were kept
export class AlikeBar {
	private genres: Genre[] = [];
	private isAsked = false;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly parent: HTMLElement, private readonly onChange: () => void) {}

	get search(): AlikeSearch {
		return this.plugin.settings.alike ?? NO_ALIKE;
	}

	hide(): void {
		this.parent.empty();
	}

	set(search: AlikeSearch | null): void {
		this.plugin.settings.alike = search && !isEmptySearch(search) || search?.type ? search : null;
		void this.plugin.keepSettings();
		this.render();
		this.onChange();
	}

	wishLabel(search: AlikeSearch, wish: AlikeWish): string {
		const genre = (id: number) => this.genres.find(other => other.id === id)?.name ?? '…';
		switch (wish) {
			case 'type': return t(search.type === 'Series' ? 'shows' : 'movies');
			case 'genre': return genre(search.genre);
			case 'without': return t('alikeWithout', { genre: genre(search.without) });
			case 'decade': return t('alikeDecade', { year: search.decade });
			case 'runtime': return t('lessThan', { time: formatDuration(search.runtime) });
			case 'average': return t('alikeAverage', { rating: formatNumber(search.average) });
		}
	}

	private nameOf(search: AlikeSearch): string {
		return [search.seeds.map(({ title }) => title).join(' + '), ...wishesOf(search).map(wish => this.wishLabel(search, wish))].filter(Boolean).join(' · ');
	}

	render(): void {
		const { plugin, parent, search } = this;
		void this.loadGenres();
		const { settings } = plugin;
		const active = parent.contains(activeDocument.activeElement) ? (activeDocument.activeElement as HTMLElement).dataset['field'] : undefined;
		parent.empty();
		if (settings.alikeSaved.length > 0) {
			const kept = parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-alike-kept' });
			kept.createSpan({ cls: 'seen-and-noted-muted', text: t('alikeKept') });
			settings.alikeSaved.forEach((saved, i) => {
				const name = this.nameOf(saved);
				const isOn = sameSearch(saved, search);
				this.chip(kept, name, isOn, `kept-${i}`, () => this.set(isOn ? null : saved), t('alikeForget', { name }), () => {
					settings.alikeSaved = settings.alikeSaved.filter(other => other !== saved);
					void plugin.keepSettings();
					this.render();
				});
			});
		}

		const seeds = parent.createDiv({ cls: 'seen-and-noted-chips' });
		seeds.createSpan({ cls: 'seen-and-noted-muted', text: t('alikeLike') });
		for (const seed of search.seeds) {
			const remove = () => this.set({ ...search, seeds: search.seeds.filter(other => other !== seed) });
			this.chip(seeds, seed.title, true, `seed-${seed.type}-${seed.id}`, () => plugin.openSheet({ kind: 'title', type: seed.type, id: seed.id }), t('alikeRemove', { title: seed.title }), remove);
		}
		const add = seeds.createEl('button', { text: `+ ${t(search.seeds.length > 0 ? 'alikeAnother' : 'alikeChoose')}`, attr: { type: 'button', 'data-field': 'choose' } });
		add.addEventListener('click', () => new AddModal(plugin, '', { type: null, acceptsKnown: true, onPick: (id, { type, title }) => this.set(withSeed(this.search, { type, id, title })) }).open());
		if (search.seeds.length === 0) {
			const loved = this.loved();
			if (loved.length > 0) seeds.createSpan({ cls: 'seen-and-noted-muted', text: t('alikeLoved') });
			loved.forEach(seed => seeds.createEl('button', { text: seed.title, attr: { type: 'button' } }).addEventListener('click', () => this.set(withSeed(this.search, seed))));
		}

		const wishes = parent.createDiv({ cls: 'seen-and-noted-toolbar' });
		const select = <W extends AlikeWish>(wish: W, label: string, options: AlikeSearch[W][], parse: (value: string) => AlikeSearch[W]) => {
			const element = wishes.createEl('select', { cls: 'dropdown', attr: { 'aria-label': label, 'data-field': wish } });
			element.createEl('option', { value: String(NO_ALIKE[wish]), text: label });
			options.forEach(value => element.createEl('option', { value: String(value), text: this.wishLabel({ ...search, [wish]: value }, wish) }));
			element.value = String(search[wish]);
			element.toggleClass('is-chosen', search[wish] !== NO_ALIKE[wish]);
			element.addEventListener('change', () => this.set(withWish(this.search, wish, parse(element.value))));
		};
		const ids = this.genres.map(({ id }) => id);
		select('type', t('allTypes'), ['Movie', 'Series'], value => value as MediaType | '');
		if (ids.length > 0) {
			select('genre', t('allGenres'), ids.filter(id => search.type !== 'Series' || genreFor('Series', id) !== null), Number);
			select('without', t('alikeNoWithout'), ids, Number);
		}
		const decades: number[] = [];
		for (let year = Math.floor(new Date().getFullYear() / 10) * 10; year >= FIRST_DECADE; year -= 10) decades.push(year);
		select('decade', t('alikeAnyDecade'), decades, Number);
		select('runtime', t('anyLength'), LENGTHS, Number);
		select('average', t('alikeAnyAverage'), AVERAGES, Number);

		if (search.seeds.length > 0 || wishesOf(search).length > 0) {
			if (!isEmptySearch(search) && !settings.alikeSaved.some(saved => sameSearch(saved, search))) {
				wishes.createEl('button', { text: t('alikeKeep'), attr: { type: 'button', 'data-field': 'keep' } }).addEventListener('click', () => {
					settings.alikeSaved = saveSearch(settings.alikeSaved, this.search);
					void plugin.keepSettings();
					this.render();
				});
			}
			wishes.createEl('button', { cls: 'seen-and-noted-link', text: t('alikeClear'), attr: { type: 'button' } }).addEventListener('click', () => this.set(null));
		}
		if (active) parent.querySelector<HTMLElement>(`[data-field="${active}"]`)?.focus();
	}

	private chip(parent: HTMLElement, text: string, isOn: boolean, field: string, onClick: () => void, removeLabel: string, onRemove: () => void): void {
		const holder = parent.createSpan({ cls: 'seen-and-noted-chip' });
		holder.toggleClass('is-active', isOn);
		holder.createEl('button', { text, attr: { type: 'button', title: text, 'data-field': field } }).addEventListener('click', onClick);
		holder.createEl('button', { cls: 'seen-and-noted-chip-remove', text: '×', attr: { type: 'button', 'aria-label': removeLabel } }).addEventListener('click', onRemove);
	}

	private loved(): AlikeSeed[] {
		const hasRatings = this.plugin.shows('ratings');
		return this.plugin.library.all().filter(({ rating, tmdbId, isFavorite }) => tmdbId !== null && (hasRatings ? rating !== null && rating >= 4 : isFavorite))
			.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.watched[b.watched.length - 1] ?? '').localeCompare(a.watched[a.watched.length - 1] ?? ''))
			.slice(0, PROPOSED).map(({ type, tmdbId, title }) => ({ type, id: tmdbId ?? 0, title }));
	}

	// Without a connection there is no search either: the lists of genres can wait
	private async loadGenres(): Promise<void> {
		if (this.isAsked) return;
		this.isAsked = true;
		try {
			this.genres = (await this.plugin.tmdb.filmGenres()).sort((a, b) => a.name.localeCompare(b.name));
			if (this.parent.hasChildNodes()) this.render();
		} catch {
			this.isAsked = false;
		}
	}
}
