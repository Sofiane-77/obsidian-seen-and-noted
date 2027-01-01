import { toLocalDate } from '../domain/dates';
import { pageKey, tmdbEpisodeUrl } from '../domain/episodePages';
import { countSeenIn, nextInOrder, readOrders, untilInOrder, type EpisodeGroup, type EpisodeOrder } from '../domain/episodeOrder';
import { readRuns } from '../domain/runs';
import { currentDates, datesOf, type EpisodeDates } from '../domain/episodeDates';
import { countSeen, episodesAround, hasAired, joinEpisodes, nextEpisode, readSeen, type Episode, type SeenEpisodes } from '../domain/episodes';
import type { Media } from '../domain/media';
import { tvdbGroups, tvdbOrderId, tvdbOrderOf, type TvdbOrder } from '../domain/tvdb';
import type { TmdbDetails, TmdbSeason } from '../domain/properties';
import { episodeKey, parseEpisodeNotes, seasonRating, showAverage, type EpisodeNote } from '../domain/episodeNotes';
import { givable } from '../domain/rating';
import { formatDate, formatDuration, formatPercent, formatRating, ratingNumber, statusLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import { episodeLength, showTime } from '../domain/showTime';
import { TmdbError } from '../providers/tmdb';
import { TvdbError } from '../providers/tvdb';
import { Menu, Platform } from 'obsidian';
import { iconButton, section } from './components';
import { EpisodeDaysModal } from './episodeDaysModal';
import { addTvdb } from './credits';
import { GRID_KEYS, targetOf } from './gridKeys';
import { renderStars, starInput } from './stars';

// A season, or a part of another way to cut the show
interface Part {
	key: string;
	name: string;
	count: number;
	seen: number;
	// With the skipped ones
	done: number;
	// null: not a season, it cannot be rated
	season: number | null;
	places?: number[];
	known: Episode[] | undefined;
	load: () => Promise<Episode[]>;
}

export class EpisodesSection {
	private readonly seasons: TmdbSeason[];
	private readonly loaded = new Map<number, Episode[]>();
	private readonly orders: EpisodeOrder[];
	private readonly groups = new Map<string, EpisodeGroup[]>();
	// Its number on TheTVDB, when the user has a key for it
	private readonly tvdbId: number | null;
	private tvdbOrders: readonly TvdbOrder[] = [];
	// How many episodes can be watched today
	private aired = 0;
	private orderProblem = '';
	private tvdbProblem = '';
	private readonly open = new Set<string>();
	private openedFor: string | null = null;
	// The part opened by itself, shown around the next episode until the user asks for all of it
	private shortened: string | null = null;
	// Only the last start draws
	private run = 0;
	// Episodes and seasons being rated: S1, S1E3
	private readonly editing = new Set<string>();
	private notes = new Map<string, EpisodeNote>();
	private dates: EpisodeDates = new Map();
	// Episodes whose date is being changed
	private readonly dating = new Set<string>();
	private pages = new Map<string, unknown>();
	// The square chosen last, told under its season
	private picked = '';
	private readonly element: HTMLElement;

	constructor(parent: HTMLElement, private readonly plugin: ScreenModule, private media: Media, private readonly details: TmdbDetails, private readonly onLeave: () => void,
		// In a note: only what is needed to tick. The name leads to the sheet, which has the rest.
		private readonly light: { name: string; open: (event: MouseEvent) => void; isGrid?: boolean } | null = null,
		// What was open, to find it again when the user comes back to the page
		private readonly memory = new Set<string>(),
		// Where the next episode goes when it is apart from the seasons
		private readonly nextHolder: HTMLElement | null = null) {
		this.element = parent.createDiv();
		// Specials last
		this.seasons = (details.seasons ?? []).filter(season => (season.episode_count ?? 0) > 0)
			.sort((a, b) => (a.season_number || Infinity) - (b.season_number || Infinity));
		this.orders = plugin.shows('episodeOrders') ? readOrders(details.episode_groups?.results) : [];
		this.tvdbId = plugin.shows('episodeOrders') && plugin.tvdb.hasKey() ? details.external_ids?.tvdb_id ?? null : null;
		void this.start();
		if (this.tvdbId !== null && !light) void this.findOrders(this.tvdbId);
	}

	// The sheet does not wait for them
	private async findOrders(id: number): Promise<void> {
		try {
			this.tvdbOrders = await this.plugin.tvdb.orders(id);
		} catch (error) {
			// Without connection or without this show, the seasons are enough
			if (error instanceof TvdbError && (error.code === 'invalid-key' || error.code === 'limit')) this.tvdbProblem = this.plugin.describeError(error);
		}
		if (this.element.isConnected && (this.tvdbOrders.length > 0 || this.tvdbProblem)) void this.start();
	}

	private async tvdbGroupsOf(order: TvdbOrder): Promise<EpisodeGroup[]> {
		const { tvdb } = this.plugin;
		const id = this.tvdbId ?? 0;
		const [wanted, aired, own] = await Promise.all([tvdb.episodes(id, order), tvdb.episodes(id, 'official'), Promise.all(this.seasons.map(({ season_number: number }) => this.load(number)))]);
		const groups = tvdbGroups(order, wanted, aired, own.flat(), { season: number => t('season', { number }), specials: t('specials'), others: t('tvdbOthers') });
		if (!groups) throw new TvdbError('no-match');
		return groups;
	}

	update(media: Media): void {
		this.media = media;
		void this.start();
	}

	private seen() {
		return readSeen(this.plugin.library.notes.frontmatter(this.media), this.seasons.map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 })));
	}

	// The pages of episodes carry the number of TMDB
	private get isOnTmdb(): boolean {
		return this.details.id > 0;
	}

	private async load(season: number): Promise<Episode[]> {
		const known = this.loaded.get(season);
		if (known) return known;
		const episodes = await this.plugin.details.season(this.details, season);
		this.loaded.set(season, episodes);
		return episodes;
	}

	// Seen or skipped
	private done(): SeenEpisodes {
		return joinEpisodes(this.seen(), this.plugin.episodes.skipped(this.plugin.library.notes.frontmatter(this.media)));
	}

	// Empty: the seasons
	private orderId(): string {
		const id = this.plugin.settings.episodeOrders[this.details.id];
		return this.orders.some(order => order.id === id) || (this.tvdbId !== null && tvdbOrderOf(id)) ? id ?? '' : '';
	}

	private setOrder(id: string): void {
		const { settings } = this.plugin;
		const { [this.details.id]: _, ...others } = settings.episodeOrders;
		settings.episodeOrders = id ? { ...others, [this.details.id]: id } : others;
		void this.plugin.saveSettings();
		void this.start();
	}

	private remember(): void {
		this.memory.forEach(name => { if (/^(order|part|short):/.test(name)) this.memory.delete(name); });
		this.memory.add(`order:${this.openedFor ?? ''}`);
		this.open.forEach(key => this.memory.add(`part:${key}`));
		if (this.shortened) this.memory.add(`short:${this.shortened}`);
	}

	// The season being watched is the only one needed to know the next episode
	private async start(): Promise<void> {
		const run = ++this.run;
		const seen = this.done();
		const current = this.seasons.find(season => season.season_number > 0 && (seen.get(season.season_number)?.size ?? 0) < (season.episode_count ?? 0));
		try {
			if (current) await this.load(current.season_number);
		} catch {
			// The list of seasons is still useful
		}
		const order = this.orderId();
		let problem = '';
		if (order && !this.groups.has(order)) {
			try {
				const tvdbOrder = tvdbOrderOf(order);
				this.groups.set(order, tvdbOrder ? await this.tvdbGroupsOf(tvdbOrder) : await this.plugin.tmdb.episodeGroups(order));
			} catch (error) {
				problem = error instanceof TmdbError && error.code === 'not-found' ? t('orderGone') : this.plugin.describeError(error);
			}
		}
		if (!this.light && this.plugin.shows('showTime')) this.aired = await this.plugin.episodes.countAired(this.details).catch(() => this.details.number_of_episodes ?? 0);
		if (run !== this.run) return;
		this.orderProblem = problem;
		const groups = this.groups.get(order);
		if (this.openedFor !== order) {
			this.openedFor = order;
			this.open.clear();
			const isBack = this.memory.has(`order:${order}`);
			const first = groups ? nextInOrder(groups, seen)?.group.id : current && String(current.season_number);
			// Nothing seen yet: the names of the seasons are enough
			const isStarted = this.light !== null || countSeen(seen) > 0;
			this.shortened = first && isStarted && !this.light && (!isBack || this.memory.has(`short:${first}`)) ? first : null;
			if (isBack) this.memory.forEach(name => { if (name.startsWith('part:')) this.open.add(name.slice(5)); });
			else if (first && isStarted) this.open.add(first);
			this.remember();
		}
		this.render(current?.season_number ?? null, groups);
	}

	private mark(episodes: Pick<Episode, 'season' | 'number'>[], isSeen: boolean): void {
		void this.plugin.run(() => this.plugin.episodes.setEpisodes(this.media, this.details, episodes, isSeen));
	}

	private skip(episode: Episode, isSkipped: boolean): void {
		void this.plugin.run(() => this.plugin.episodes.setSkipped(this.media, this.details, [episode], isSkipped));
	}

	private render(current: number | null, groups: EpisodeGroup[] | undefined): void {
		const seen = this.seen();
		const done = this.done();
		const skippedCount = countSeen(done) - countSeen(seen);
		const today = toLocalDate(new Date());
		this.notes = this.plugin.shows('episodeNotes') && !this.light ? parseEpisodeNotes(this.plugin.library.notes.frontmatter(this.media)['episode_notes']) : new Map<string, EpisodeNote>();
		if (!this.plugin.shows('ratings')) this.notes = new Map(Array.from(this.notes, ([key, note]) => [key, { ...note, rating: null }]));
		this.dates = currentDates(this.plugin.library.notes.frontmatter(this.media));
		this.pages = (this.plugin.shows('episodePages') || this.plugin.shows('seasonPages')) && this.isOnTmdb ? this.plugin.episodePages.all(this.details.id) : new Map<string, unknown>();
		// A field being typed in survives the update caused by the previous one
		const active = this.element.contains(activeDocument.activeElement) ? activeDocument.activeElement as HTMLElement : null;
		const field = active?.dataset['field'];
		const typed = active?.instanceOf(HTMLInputElement) ? active.value : null;
		this.element.empty();
		const total = this.details.number_of_episodes ?? 0;
		const count = [`${countSeen(seen)} / ${total}`, skippedCount > 0 ? t('skippedCount', { count: skippedCount }) : ''].filter(Boolean).join(' · ');
		const list = section(this.element, this.light ? '' : t('episodes'), count);
		if (this.light) {
			const button = createEl('button', { cls: 'seen-and-noted-link', text: this.light.name, attr: { type: 'button', 'aria-label': t('openSheetMenu'), 'data-field': 'sheet' } });
			button.addEventListener('click', this.light.open);
			list.querySelector('h3')?.prepend(button);
		}

		const parts: Part[] = groups?.map((group, i) => ({
			key: group.id, name: group.name || t('part', { number: i + 1 }), count: group.episodes.length, seen: countSeenIn(group.episodes, seen), done: countSeenIn(group.episodes, done),
			season: null, places: group.places, known: group.episodes, load: () => Promise.resolve(group.episodes),
		})) ?? this.seasons.map(({ season_number: number, episode_count: count = 0 }) => ({
			key: String(number), name: number === 0 ? t('specials') : t('season', { number }), count, seen: seen.get(number)?.size ?? 0, done: done.get(number)?.size ?? 0,
			season: number, known: this.loaded.get(number), load: () => this.load(number),
		}));		if (!this.light && this.plugin.shows('episodeGrid') && parts.length > 0) {
			const isGrid = this.isGrid();
			const heading = list.querySelector('h3');
			heading?.addClass('has-button');
			if (heading) iconButton(heading, isGrid ? 'list' : 'layout-grid', t(isGrid ? 'episodesAsList' : 'episodesAsGrid'), () => {
				this.plugin.settings.episodeLayout = isGrid ? 'list' : 'grid';
				void this.plugin.keepSettings();
				void this.start();
			}).dataset['field'] = 'layout';
		}
		if (!this.light && this.plugin.shows('showTime')) this.renderTime(list, countSeen(seen), countSeen(done));
		if (!this.light) this.renderOrders(list);
		const next = (groups && nextInOrder(groups, done)?.episode) ?? (current === null ? null : nextEpisode(this.loaded.get(current) ?? [], done));
		this.nextHolder?.empty();
		const line = (this.nextHolder ?? list).createDiv({ cls: 'seen-and-noted-next' });
		// Its status says the opposite of its episodes
		const isBack = !this.light && this.media.status === 'Watchlist' && countSeen(seen) > 0;
		if (isBack) {
			line.createSpan({ text: t('seenButToWatch', { status: statusLabel(this.media.statusText) }) });
			if (this.plugin.shows('restartShow')) line.createEl('button', { text: t('restartShow'), attr: { type: 'button' } }).addEventListener('click', () => void this.plugin.run(() => this.plugin.episodes.restartShow(this.media)));
		}
		if (next && !isBack) {
			const code = `S${next.season}E${next.number}`;
			line.createSpan({ text: t('nextEpisode', { code, name: next.name }).trim() });
			if (hasAired(next, today)) {
				const buttons = line.createDiv({ cls: 'seen-and-noted-next-buttons' });
				buttons.createEl('button', { cls: 'mod-cta', text: t('markSeen'), attr: { type: 'button', 'aria-label': `${t('markSeen')} ${code}` } })
					.addEventListener('click', () => this.mark([next], true));
				if (!this.light && this.plugin.shows('skipEpisodes')) buttons.createEl('button', { text: t('skip'), attr: { type: 'button', 'aria-label': `${t('skip')} ${code}` } }).addEventListener('click', () => this.skip(next, true));
			} else if (next.airDate) {
				line.createSpan({ cls: 'seen-and-noted-muted', text: t('airs', { date: formatDate(next.airDate) }) });
			}
		} else if (current === null && countSeen(seen) > 0 && !isBack) {
			line.createSpan({ text: t('allSeen') });
			if (!this.light && this.plugin.shows('restartShow')) line.createEl('button', { text: t('restartShow'), attr: { type: 'button' } }).addEventListener('click', () => void this.plugin.run(() => this.plugin.episodes.restartShow(this.media)));
		}

		if (!this.light) this.renderRuns(list);
		this.renderAverage(list);

		const isGrid = this.isGrid();
		list.toggleClass('is-grid', isGrid);
		for (const part of parts) {
			if (isGrid) this.renderSquares(list, part, seen, done, today);
			else this.renderPart(list, part, seen, done, today);
		}
		if (!field) return;
		const same = this.element.querySelector<HTMLElement>(`[data-field="${field}"]`);
		if (same?.instanceOf(HTMLInputElement) && typed !== null) same.value = typed;
		same?.focus();
	}

	private renderTime(parent: HTMLElement, seen: number, done: number): void {
		const time = showTime(episodeLength(this.details, this.media.runtime), seen, done, this.aired);
		if (!time) return;
		// An estimate: the minutes of a long time say nothing
		const about = (minutes: number) => formatDuration(minutes < 600 ? minutes : Math.round(minutes / 60) * 60);
		const values = { seen: about(time.seen), left: about(time.left), percent: formatPercent(time.percent) };
		parent.createDiv({ cls: 'seen-and-noted-show-time seen-and-noted-muted', text: t(time.left === 0 ? 'showTimeSeen' : time.seen === 0 ? 'showTimeLeft' : 'showTimeBoth', values) });
	}

	// Seen before, from the first to the last time
	private renderRuns(parent: HTMLElement): void {
		readRuns(this.plugin.library.notes.frontmatter(this.media)).forEach(({ from, to, episodes, rating }, i) => {
			const line = parent.createDiv({ cls: 'seen-and-noted-next seen-and-noted-run' });
			const when = from === null ? '' : to === null || from === to ? formatDate(from) : t('runDates', { from: formatDate(from), to: formatDate(to) });
			line.createSpan({ cls: 'seen-and-noted-muted', text: [t('runBefore'), when, t('runEpisodes', { count: countSeen(episodes) })].filter(Boolean).join(' · ') });
			if (rating !== null && this.plugin.shows('ratings')) renderStars(line, this.plugin, rating);
			iconButton(line, 'x', t('runRemove'), () => void this.plugin.run(() => this.plugin.episodes.removeRun(this.media, i)));
		});
	}

	private renderOrders(parent: HTMLElement): void {
		const chosen = tvdbOrderOf(this.orderId());
		const fromTvdb = [...this.tvdbOrders, ...(chosen && !this.tvdbOrders.includes(chosen) ? [chosen] : [])];
		if (this.orders.length + fromTvdb.length === 0 && !this.tvdbProblem) return;
		const line = parent.createDiv({ cls: 'seen-and-noted-next' });
		const label = line.createEl('label', { cls: 'seen-and-noted-order' });
		label.createSpan({ cls: 'seen-and-noted-muted', text: t('episodeOrder') });
		const select = label.createEl('select', { cls: 'dropdown', attr: { 'data-field': 'order' } });
		select.createEl('option', { value: '', text: t('orderSeasons') });
		for (const { id, name, type } of this.orders) {
			const kind = type >= 1 && type <= 7 ? t(`order.${type as 1}`) : '';
			select.createEl('option', { value: id, text: [name, kind].filter(Boolean).join(' · ') || id });
		}
		for (const order of fromTvdb) select.createEl('option', { value: tvdbOrderId(order), text: `TheTVDB · ${t(`tvdbOrder.${order}`)}` });
		select.value = this.orderId();
		select.addEventListener('change', () => this.setOrder(select.value));
		const problem = this.orderProblem || this.tvdbProblem;
		if (problem) line.createSpan({ cls: 'seen-and-noted-muted', text: problem });
		if (chosen && this.groups.has(this.orderId())) addTvdb(parent);
	}

	// The rating of the show stays the user's choice: this only suggests one
	private renderAverage(parent: HTMLElement): void {
		const average = showAverage(this.notes);
		if (average === null) return;
		const line = parent.createDiv({ cls: 'seen-and-noted-next' });
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('seasonsAverage', { rating: formatRating(average) }) });
		const rounded = givable(average);
		if (rounded === this.media.rating) return;
		line.createEl('button', { cls: 'seen-and-noted-link', text: t('useAverage', { rating: ratingNumber(rounded) }), attr: { type: 'button' } })
			.addEventListener('click', () => void this.plugin.run(() => this.plugin.titles.setRating(this.media, rounded)));
	}

	private renderRating(parent: HTMLElement, key: string, label: string): void {
		if (!this.plugin.shows('episodeNotes')) return;
		const hasRatings = this.plugin.shows('ratings');
		const note = this.notes.get(key);
		const button = parent.createEl('button', { cls: 'seen-and-noted-rate', attr: { type: 'button', 'aria-expanded': String(this.editing.has(key)), 'data-field': `rate-${key}` } });
		if (note?.rating) renderStars(button, this.plugin, note.rating);
		else button.setText(t(hasRatings ? 'rate' : 'comment'));
		// The stars have their own label, which says the rating
		button.setAttribute('aria-label', `${hasRatings ? t('rateItem', { name: label }) : `${t('comment')} ${label}`}${note?.rating ? ` (${t('stars', { rating: ratingNumber(note.rating) })})` : ''}`);
		button.addEventListener('click', () => {
			if (!this.editing.delete(key)) this.editing.add(key);
			void this.start();
		});
	}

	private renderEditor(parent: HTMLElement, season: number, number: number | null, isSeen: boolean): void {
		const key = episodeKey({ season, number });
		const note = this.notes.get(key) ?? { season, number, rating: null, comment: '' };
		if (!this.editing.has(key)) {
			if (note.comment) parent.createDiv({ cls: 'seen-and-noted-episode-comment', text: note.comment });
			return;
		}
		const row = parent.createDiv({ cls: 'seen-and-noted-viewing seen-and-noted-episode-editor' });
		const save = (changes: Partial<EpisodeNote>) => {
			// The two fields can change before the note is read again
			Object.assign(note, changes);
			void this.plugin.run(() => this.plugin.episodes.noteEpisode(this.media, this.details, { ...note }, isSeen));
		};
		if (this.plugin.shows('ratings')) starInput(row, this.plugin, note.rating, rating => save({ rating }), true, undefined, `rating-${key}`);
		const comment = row.createEl('input', { type: 'text', value: note.comment, placeholder: t('comment'), attr: { 'aria-label': `${t('comment')} ${key}`, 'data-field': `comment-${key}` } });
		comment.addEventListener('change', () => save({ comment: comment.value }));
	}

	private isGrid(): boolean {
		return this.light ? this.light.isGrid === true : this.plugin.shows('episodeGrid') && this.plugin.settings.episodeLayout === 'grid';
	}

	// Each episode is a square: a click ticks it and tells which one it is
	private renderSquares(parent: HTMLElement, part: Part, seen: SeenEpisodes, done: SeenEpisodes, today: string): void {
		const { season, count, known } = part;
		const row = parent.createDiv({ cls: 'seen-and-noted-squares-row' });
		const head = row.createEl('button', { cls: 'seen-and-noted-squares-name', attr: { type: 'button', 'aria-haspopup': 'menu', 'data-field': `head-${part.key}` } });
		head.createSpan({ text: part.name });
		head.createSpan({ cls: 'seen-and-noted-muted', text: `${part.seen} / ${count}` });
		const rating = season === null ? null : seasonRating(this.notes, season);
		if (rating) head.createSpan({ cls: 'seen-and-noted-muted', text: `${rating.isAverage ? '≈ ' : ''}${formatRating(rating.rating)}` });
		head.addEventListener('click', () => this.openPartMenu(head, part, seen, done, today));
		const squares = row.createDiv({ cls: 'seen-and-noted-squares' });
		// The names are only asked for once an episode is chosen
		const all = known ?? Array.from({ length: count }, (_, i): Episode => ({ season: season ?? 0, number: i + 1, name: '', airDate: null, runtime: null, overview: '' }));
		let picked: { episode: Episode; place: number } | null = null;
		const last = this.details.last_episode_to_air;
		const isOutYet = (episode: Episode) => known ? hasAired(episode, today) : episode.season === 0 || !last?.season_number || episode.season < last.season_number || (episode.season === last.season_number && episode.number <= (last.episode_number ?? 0));
		all.forEach((episode, i) => {
			const code = episodeKey(episode);
			const place = season === null ? part.places?.[i] ?? i + 1 : episode.number;
			const isDone = seen.get(episode.season)?.has(episode.number) ?? false;
			const isOut = !isDone && (done.get(episode.season)?.has(episode.number) ?? false);
			const canWatch = isOutYet(episode);
			const state = isDone ? 'squareSeen' : isOut ? 'skipped' : canWatch ? 'squareToWatch' : 'squareFuture';
			const square = squares.createEl('button', { text: this.plugin.settings.episodeNumbers ? String(place) : '', attr: { type: 'button', 'data-field': `square-${code}`, 'aria-pressed': String(isDone), 'aria-label': [code, episode.name, t(state)].filter(Boolean).join(' · ') } });
			square.toggleClass('is-seen', isDone);
			square.toggleClass('is-skipped', isOut);
			square.toggleClass('is-future', !canWatch && !isDone);
			if (this.picked === code) {
				square.addClass('is-picked');
				picked = { episode, place };
			}
			const pick = () => {
				this.picked = code;
				if (!known && season !== null) void this.load(season).catch(() => { /* Without its name */ }).then(() => this.start());
				else void this.start();
			};
			square.addEventListener('click', () => {
				if (canWatch || isDone) this.mark([episode], !isDone);
				pick();
			});
			// To see which one it is without ticking it
			square.addEventListener('contextmenu', event => {
				event.preventDefault();
				pick();
			});
		});
		// One stop for the Tab key, then the arrows
		const buttons = Array.from(squares.children) as HTMLElement[];
		const first = buttons.find(button => button.hasClass('is-picked')) ?? buttons.find(button => !button.hasClass('is-seen')) ?? buttons[0];
		buttons.forEach(button => { button.tabIndex = button === first ? 0 : -1; });
		squares.addEventListener('keydown', event => {
			const place = buttons.indexOf(event.target as HTMLElement);
			if (place < 0 || !GRID_KEYS.includes(event.key)) return;
			event.preventDefault();
			event.stopPropagation();
			const next = buttons[targetOf(buttons, place, event.key)];
			if (!next) return;
			buttons.forEach(button => { button.tabIndex = button === next ? 0 : -1; });
			next.focus();
		});
		if (season !== null && !this.light) this.renderEditor(row, season, null, true);
		if (picked && known) this.renderPicked(row, picked, seen, done, today, season === null);
	}

	private renderPicked(row: HTMLElement, { episode, place }: { episode: Episode; place: number }, seen: SeenEpisodes, done: SeenEpisodes, today: string, isPart: boolean): void {
		const detail = row.createDiv({ cls: 'seen-and-noted-squares-detail' });
		this.renderEpisode(detail, episode, place, seen, done, today, isPart);
	}

	private openPartMenu(button: HTMLElement, part: Part, seen: SeenEpisodes, done: SeenEpisodes, today: string): void {
		const { season } = part;
		void this.plugin.run(async () => {
			const episodes = await part.load();
			// Skipped ones stay skipped
			const wanted = episodes.filter(episode => hasAired(episode, today) && ((seen.get(episode.season)?.has(episode.number) ?? false) || !(done.get(episode.season)?.has(episode.number) ?? false)));
			const isDone = wanted.every(episode => seen.get(episode.season)?.has(episode.number));
			const menu = new Menu();
			if (wanted.length > 0) menu.addItem(item => { item.setIcon(isDone ? 'square' : 'square-check').setTitle(t(season === null ? (isDone ? 'unmarkPart' : 'markPart') : isDone ? 'unmarkSeason' : 'markSeason')).onClick(() => this.mark(isDone ? episodes : wanted, !isDone)); });
			if (season !== null && !this.light && this.plugin.shows('episodeNotes')) menu.addItem(item => { item.setIcon('star').setTitle(t(this.plugin.shows('ratings') ? 'rate' : 'comment')).onClick(() => {
				const key = episodeKey({ season, number: null });
				if (!this.editing.delete(key)) this.editing.add(key);
				void this.start();
			}); });
			if (season !== null && !this.light && this.isOnTmdb && this.plugin.shows('seasonPages')) menu.addItem(item => { item.setIcon('file-text').setTitle(t(this.hasSeasonPage(season) ? 'openSeasonNote' : 'createSeasonNote')).onClick(() => this.openSeasonPage(season, episodes)); });
			if (season !== null && this.countUndated(season, seen) > 1) menu.addItem(item => { item.setIcon('calendar-plus').setTitle(t('episodeDaysSeason')).onClick(() => this.openDays(season)); });
			const { left, bottom } = button.getBoundingClientRect();
			menu.showAtPosition({ x: left, y: bottom }, button.doc);
		});
	}

	private renderPart(parent: HTMLElement, part: Part, seen: SeenEpisodes, done: SeenEpisodes, today: string): void {
		const { key, count } = part;
		const element = parent.createEl('details', { cls: 'seen-and-noted-season' });
		element.toggleClass('is-part', part.season === null);
		element.open = this.open.has(key);
		const summary = element.createEl('summary');
		summary.createSpan({ text: part.name });
		summary.createEl('progress', { attr: { max: count, value: Math.min(part.done, count), 'aria-hidden': 'true' } });
		summary.createSpan({ cls: 'seen-and-noted-muted', text: `${part.seen} / ${count}` });
		const rating = part.season === null ? null : seasonRating(this.notes, part.season);
		if (this.light) element.addClass('is-light');
		// The space for a rating keeps the bars of the seasons aligned
		const shown = summary.createSpan({ cls: 'seen-and-noted-season-rating', text: rating ? `${rating.isAverage ? '≈ ' : ''}${formatRating(rating.rating)}` : '' });
		if (rating) shown.setAttribute('aria-label', t(rating.isAverage ? 'averageOfEpisodes' : 'ratingOfSeason', { rating: ratingNumber(rating.rating) }));

		const body = element.createDiv();
		const fill = async () => {
			if (!part.known) body.setText(t('loading'));
			try {
				const episodes = await part.load();
				body.empty();
				this.renderEpisodes(body, episodes, seen, done, today, part);
			} catch (error) {
				body.setText(this.plugin.describeError(error));
			}
		};
		element.addEventListener('toggle', () => {
			if (!element.open) {
				this.open.delete(key);
				if (this.shortened === key) this.shortened = null;
				this.remember();
				return;
			}
			if (this.open.has(key) && body.hasChildNodes()) return;
			this.open.add(key);
			this.remember();
			void fill();
		});
		if (element.open && part.known) this.renderEpisodes(body, part.known, seen, done, today, part);
	}

	// Seen, but nobody knows when. For one, its own line is enough.
	private countUndated(season: number, seen: SeenEpisodes): number {
		if (this.light || !this.plugin.shows('episodeDates')) return 0;
		return Array.from(seen.get(season) ?? []).filter(number => datesOf(this.dates, { season, number }).length === 0).length;
	}

	private openDays(season: number): void {
		new EpisodeDaysModal(this.plugin, { media: this.media, season }).open();
	}

	private hasSeasonPage(season: number): boolean {
		return this.pages.has(pageKey({ show: this.details.id, season, number: null }));
	}

	private openSeasonPage(season: number, episodes: Episode[]): void {
		void this.plugin.run(async () => {
			await this.plugin.episodePages.openSeason(this.media, { season, name: season === 0 ? t('specials') : t('season', { number: season }), episodes });
			this.onLeave();
		});
	}

	private renderEpisodes(body: HTMLElement, episodes: Episode[], seen: SeenEpisodes, done: SeenEpisodes, today: string, { key: partKey, season, places }: Part): void {
		const isSeen = ({ season, number }: Episode) => seen.get(season)?.has(number) ?? false;
		const aired = episodes.filter(episode => hasAired(episode, today));
		const isSkipped = (episode: Episode) => !isSeen(episode) && (done.get(episode.season)?.has(episode.number) ?? false);
		// What was skipped stays skipped
		const wanted = aired.filter(episode => !isSkipped(episode));
		const isDone = wanted.every(isSeen);
		if (wanted.length > 0) {
			const actions = body.createDiv({ cls: 'seen-and-noted-season-actions' });
			actions.createEl('button', { text: t(season === null ? (isDone ? 'unmarkPart' : 'markPart') : isDone ? 'unmarkSeason' : 'markSeason'), attr: { type: 'button' } })
				.addEventListener('click', () => this.mark(isDone ? episodes : wanted, !isDone));
			if (season !== null && !this.light) {
				const key = episodeKey({ season, number: null });
				if ((seen.get(season)?.size ?? 0) > 0 || this.notes.has(key)) this.renderRating(actions, key, season === 0 ? t('specials') : t('season', { number: season }));
				this.renderEditor(body, season, null, true);
			}
		}
		if (season !== null && !this.light && this.isOnTmdb && this.plugin.shows('seasonPages')) {
			const place = body.querySelector<HTMLElement>('.seen-and-noted-season-actions') ?? body.createDiv({ cls: 'seen-and-noted-season-actions' });
			const hasPage = this.hasSeasonPage(season);
			iconButton(place, hasPage ? 'file-text' : 'file-plus', t(hasPage ? 'openSeasonNote' : 'createSeasonNote'), () => this.openSeasonPage(season, episodes)).toggleClass('has-page', hasPage);
		}
		if (season !== null && this.countUndated(season, seen) > 1) {
			const place = body.querySelector<HTMLElement>('.seen-and-noted-season-actions') ?? body.createDiv({ cls: 'seen-and-noted-season-actions' });
			iconButton(place, 'calendar-plus', t('episodeDaysSeason'), () => this.openDays(season));
		}
		const around = this.shortened === partKey ? episodesAround(episodes.length, episodes.findIndex(({ season, number }) => !done.get(season)?.has(number))) : null;
		episodes.forEach((episode, i) => {
			const code = episodeKey(episode);
			if (around && (i < around.from || i >= around.to) && !this.editing.has(code) && !this.dating.has(code)) return;
			this.renderEpisode(body, episode, season === null ? places?.[i] ?? i + 1 : episode.number, seen, done, today, season === null);
		});
		if (!around) return;
		body.createEl('button', { cls: 'seen-and-noted-link seen-and-noted-whole', text: t('wholeSeason', { count: episodes.length }), attr: { type: 'button' } }).addEventListener('click', () => {
			this.shortened = null;
			void this.start();
		});
	}

	private renderEpisode(body: HTMLElement, episode: Episode, place: number, seen: SeenEpisodes, done: SeenEpisodes, today: string, isPart: boolean): void {
		const code = episodeKey(episode);
		const isDone = seen.get(episode.season)?.has(episode.number) ?? false;
		const isOut = !isDone && (done.get(episode.season)?.has(episode.number) ?? false);
		const canWatch = hasAired(episode, today);
		const row = body.createDiv({ cls: 'seen-and-noted-episode' });
		row.toggleClass('is-future', !canWatch);
		row.toggleClass('is-skipped', isOut);
		const label = row.createEl('label', { attr: { title: episode.overview } });
		const checkbox = label.createEl('input', { type: 'checkbox' });
		checkbox.checked = isDone;
		checkbox.disabled = !canWatch && !checkbox.checked;
		checkbox.addEventListener('change', () => this.mark([episode], checkbox.checked));
		label.createSpan({ text: episode.name ? `${place}. ${episode.name}` : t('episodeNamed', { number: place }) });
		// Its usual number, the one of the note
		if (isPart) label.createSpan({ cls: 'seen-and-noted-muted seen-and-noted-code', text: episodeKey(episode) });
		if (isOut) row.createSpan({ cls: 'seen-and-noted-muted', text: t('skipped') });
		if (this.light) {
			if (!canWatch && episode.airDate) row.createSpan({ cls: 'seen-and-noted-muted', text: formatDate(episode.airDate) });
		} else if (isDone && this.plugin.shows('episodeDates')) this.renderDate(row, episode);
		else if (episode.airDate) row.createSpan({ cls: 'seen-and-noted-muted', text: formatDate(episode.airDate) });
		if (canWatch && !isOut && !this.light) this.renderRating(row, episodeKey(episode), episodeKey(episode));
		// In a note, only where it saves clicks
		const canMarkUntil = canWatch && episode.season > 0 && !(this.light && isDone);
		const canSkip = !this.light && canWatch && episode.season > 0 && !isDone && this.plugin.shows('skipEpisodes');
		if (Platform.isPhone) {
			this.renderMore(row, episode, canMarkUntil, canSkip, isOut);
			if (this.light) return;
			if (isDone) this.renderDateEditor(body, episode);
			this.renderEditor(body, episode.season, episode.number, isDone);
			return;
		}
		if (canMarkUntil) {
			row.createEl('button', { cls: 'seen-and-noted-until', text: '↑', attr: { type: 'button', 'aria-label': t('markUntil') } })
				.addEventListener('click', () => void this.markUntil(episode));
		}
		if (this.light) return;
		if (canSkip) {
			iconButton(row, isOut ? 'undo-2' : 'skip-forward', t(isOut ? 'unskipEpisode' : 'skipEpisode', { code }), () => this.skip(episode, !isOut));
		}
		this.renderLinks(row, episode);
		if (isDone) this.renderDateEditor(body, episode);
		this.renderEditor(body, episode.season, episode.number, isDone);
	}

	// On a phone, one button and the words of each action instead of a row of small icons
	private renderMore(row: HTMLElement, episode: Episode, canMarkUntil: boolean, canSkip: boolean, isOut: boolean): void {
		const { plugin } = this;
		const code = episodeKey(episode);
		const actions: { icon: string; name: string; run: () => void }[] = [];
		if (canMarkUntil) actions.push({ icon: 'check-check', name: t('markUntil'), run: () => void this.markUntil(episode) });
		if (canSkip) actions.push({ icon: isOut ? 'undo-2' : 'skip-forward', name: t(isOut ? 'unskipEpisode' : 'skipEpisode', { code }), run: () => this.skip(episode, !isOut) });
		if (!this.light && this.isOnTmdb) {
			const hasPage = this.hasPage(episode);
			if (plugin.shows('episodePages')) actions.push({ icon: hasPage ? 'file-text' : 'file-plus', name: t(hasPage ? 'openEpisode' : 'createEpisode', { code }), run: () => this.openPage(episode) });
			if (plugin.shows('episodeLinks')) actions.push({ icon: 'external-link', name: t('episodeOnTmdb', { code }), run: () => window.open(tmdbEpisodeUrl(this.details.id, episode)) });
		}
		if (actions.length === 0) return;
		const more = iconButton(row, 'more-horizontal', `${t('moreActions')} ${code}`, () => {
			const menu = new Menu();
			for (const { icon, name, run } of actions) menu.addItem(item => item.setIcon(icon).setTitle(name).onClick(run));
			const { right, bottom } = more.getBoundingClientRect();
			menu.showAtPosition({ x: right, y: bottom }, more.doc);
		});
		more.setAttribute('aria-haspopup', 'menu');
	}

	private hasPage(episode: Episode): boolean {
		return this.pages.has(pageKey({ show: this.details.id, ...episode }));
	}

	private openPage(episode: Episode): void {
		void this.plugin.run(async () => {
			await this.plugin.episodePages.open(this.media, episode);
			this.onLeave();
		});
	}

	// When it was watched takes the place of when it was aired
	private renderDate(row: HTMLElement, episode: Episode): void {
		const key = episodeKey(episode);
		const last = datesOf(this.dates, episode).pop();
		const text = last ? t('episodeSeenOn', { date: formatDate(last) }) : t('episodeAddDate');
		const button = row.createEl('button', { cls: 'seen-and-noted-link seen-and-noted-episode-date', text, attr: { type: 'button', 'aria-expanded': String(this.dating.has(key)), 'aria-label': `${key} · ${text}`, 'data-field': `day-${key}` } });
		button.addEventListener('click', () => {
			if (!this.dating.delete(key)) this.dating.add(key);
			void this.start();
		});
	}

	private renderDateEditor(parent: HTMLElement, episode: Episode): void {
		const key = episodeKey(episode);
		if (!this.dating.has(key) || !this.plugin.shows('episodeDates')) return;
		const last = datesOf(this.dates, episode).pop();
		const row = parent.createDiv({ cls: 'seen-and-noted-viewing seen-and-noted-episode-editor' });
		const input = row.createEl('input', { type: 'date', value: last ?? '', attr: { max: toLocalDate(new Date()), 'aria-label': `${t('viewingDate')} ${key}`, 'data-field': `date-${key}` } });
		const save = (date: string | null) => void this.plugin.run(async () => {
			await this.plugin.episodes.setEpisodeDate(this.media, episode, date);
			this.dating.delete(key);
			void this.start();
		});
		// A date typed by hand is not whole before the end
		row.createEl('button', { text: t('episodeSaveDate'), attr: { type: 'button' } }).addEventListener('click', () => { if (input.value) save(input.value); });
		if (last) row.createEl('button', { cls: 'seen-and-noted-link', text: t('episodeNoDate'), attr: { type: 'button' } }).addEventListener('click', () => save(null));
	}

	private renderLinks(row: HTMLElement, episode: Episode): void {
		const { plugin } = this;
		const code = episodeKey(episode);
		if (plugin.shows('episodePages') && this.isOnTmdb) {
			const hasPage = this.hasPage(episode);
			const button = iconButton(row, hasPage ? 'file-text' : 'file-plus', t(hasPage ? 'openEpisode' : 'createEpisode', { code }), () => this.openPage(episode));
			button.toggleClass('has-page', hasPage);
		}
		if (plugin.shows('episodeLinks') && this.isOnTmdb) iconButton(row, 'external-link', t('episodeOnTmdb', { code }), () => window.open(tmdbEpisodeUrl(this.details.id, episode)));
	}

	private async markUntil(until: Episode): Promise<void> {
		await this.plugin.run(async () => {
			const today = toLocalDate(new Date());
			const skipped = this.plugin.episodes.skipped(this.plugin.library.notes.frontmatter(this.media));
			const isWanted = (episode: Episode) => hasAired(episode, today) && !(skipped.get(episode.season)?.has(episode.number) && !(episode.season === until.season && episode.number === until.number));
			const groups = this.groups.get(this.orderId());
			if (groups) return this.plugin.episodes.setEpisodes(this.media, this.details, untilInOrder(groups, until).filter(isWanted), true);
			const seasons = this.seasons.filter(({ season_number: number }) => number > 0 && number <= until.season);
			const lists = await Promise.all(seasons.map(({ season_number: number }) => this.load(number)));
			const episodes = lists.flat().filter(episode => isWanted(episode) && (episode.season < until.season || episode.number <= until.number));
			await this.plugin.episodes.setEpisodes(this.media, this.details, episodes, true);
		});
	}
}
