import { Notice } from 'obsidian';
import { dayBefore, isValidDate, parseDate, toLocalDate } from '../domain/dates';
import { keepOwn, meaningOf, ratingOf, WATCHED_STATUSES, type Media, type MediaType } from '../domain/media';
import { toDates, toText, type Frontmatter } from '../domain/frontmatter';
import { elsewhereProperties, imdbIdOf, handProperties, newNoteProperties, type ByHand, type UserChoices } from '../domain/properties';
import { normalize } from '../domain/search';
import { rewatched } from '../domain/restart';
import { episodeKey, episodeNoteProperties, parseEpisodeNotes } from '../domain/episodeNotes';
import { isStartOf, keepRating, parseViewings, viewingProperties, type Viewing } from '../domain/viewings';
import { formatDate, formatDuration, formatRating, statusLabel, t } from '../i18n';
import { bareDetails, type Found } from '../domain/elsewhere';
import { timesSeen, undatedOf, undatedProperty, undatedTimes } from '../domain/timesSeen';
import { markOf, packEntry } from '../domain/history';
import { type UndoEntry } from './noteStore';
import { writeInDailyNote, type SeenTitle } from './dailyNote';
import { type DailyFound } from './dailyReader';
import { formatEpisodes, isViewingKnown, missingFrom } from '../domain/dailyRead';
import { quoteBlock } from '../domain/importPreview';
import { UserError } from '../../../core/userError';
import { withoutRefused, withRefused, type Refused } from '../domain/refused';
import { isPlanDone, NO_PLAN } from '../domain/plan';
import { endStart, isFinished, NO_START, startOnStatus } from '../domain/started';
import type { ScreenModule } from '../module';

interface EditOptions {
	isQuiet?: boolean;
	// Also goes in the daily note of that day
	seenOn?: () => string | null;
	onUndo?: (before: Frontmatter) => void;
}

// What the user does with a title. edit() is the one way to change its note with a way back.
export class Titles {
	constructor(private readonly plugin: ScreenModule) {}

	async addTitle(type: MediaType, id: number, choices: UserChoices): Promise<string> {
		if (this.plugin.library.find(type, id)) throw new UserError(t('error.exists'));
		const details = await this.plugin.tmdb.noteDetails(type, id);
		const properties = newNoteProperties(type, details, choices, this.plugin.language(), this.plugin.settings.country);
		const title = await this.saveNew(type, id, properties, choices);
		const added = this.plugin.library.find(type, id);
		if (added) void this.plugin.details.gatherDetails(added, details);
		if (this.plugin.settings.refused.length > 0) await this.takeBack(type, id);
		return title;
	}

	// A title that TMDB does not know
	async addByHand(values: ByHand, choices: UserChoices, image: File | null): Promise<string> {
		const { type, title, year } = values;
		if (this.plugin.library.all().some(media => media.type === type && normalize(media.title) === normalize(title) && (media.year === null || !year || media.year === Number(year)))) throw new UserError(t('error.exists'));
		const properties = handProperties(values, choices);
		if (image) properties['Poster'] = `[[${await this.plugin.posters.saveOwn({ type, tmdbId: null }, await image.arrayBuffer())}]]`;
		return this.saveNew(type, null, properties, choices);
	}

	// A title that TMDB does not have, with what another site says of it
	async addElsewhere({ type, title, year, page, imdbId, poster, overview }: Found, choices: UserChoices): Promise<string> {
		if (this.unlinkedNote({ type, title, year, page, imdbId })) throw new UserError(t('error.exists'));
		// The site no longer answers: what the search said is enough for a note
		const known = await this.plugin.elsewhere.details(type, page).catch(() => null);
		const details = known ? { ...known, imdb_id: imdbIdOf(known) || imdbId } : bareDetails({ type, title, year, imdbId, poster, overview });
		const result = await this.saveNew(type, null, elsewhereProperties(type, details, page, choices, this.plugin.language(), this.plugin.settings.country), choices);
		const added = this.plugin.library.all().find(({ foundOn }) => foundOn === page);
		if (added) void this.plugin.details.quickDetails(type, details).then(async found => {
			this.plugin.details.keepDetails(added, found);
			if (type === 'Series') await this.plugin.details.keepEpisodes(added, details);
		}).catch(error => console.warn('Seen & Noted: details not kept', error));
		return result;
	}

	// The note that is already about it
	unlinkedNote({ type, title, year, page, imdbId }: Pick<Found, 'type' | 'title' | 'year' | 'page' | 'imdbId'>): Media | undefined {
		return this.plugin.library.all().find(media => media.type === type && (media.foundOn === page || (imdbId !== '' && media.imdbId === imdbId)
			|| (media.tmdbId === null && normalize(media.title) === normalize(title) && (media.year === null || !year || media.year === Number(year)))));
	}

	private async saveNew(type: MediaType, id: number | null, properties: Frontmatter, choices: UserChoices): Promise<string> {
		this.plugin.dropIfStopped();
		if (choices.planned) properties['planned'] = choices.planned;
		if (type === 'Movie') Object.assign(properties, startOnStatus(properties, choices.status, choices.started ?? toLocalDate(new Date()), this.plugin.shows('viewingStart')));
		const [date] = choices.watched;
		const comment = choices.comment?.trim() ?? '';
		if (date && (choices.started || choices.people?.length || choices.place || comment)) Object.assign(properties, viewingProperties([{ date, started: choices.started, rating: null, comment, people: choices.people, place: choices.place }], properties));
		const { file, problem } = await this.plugin.library.create(type, id, properties, comment && !date ? quoteBlock(comment) : '', true);
		if (problem) new Notice(problem, 10000);
		if (id === null) {
			// Chosen by the user: not a title to check
			this.plugin.settings.verified = [...this.plugin.settings.verified, `title|${file.path}|${type}|null`];
			await this.plugin.keepSettings();
		} else if (this.plugin.settings.offlinePosters && properties['Poster']) {
			// The title is saved: a missing poster must not look like a failure
			await this.plugin.posters.download({ path: file.path, type, tmdbId: id, poster: toText(properties['Poster']) } as Media)
				.catch(error => console.warn('Seen & Noted: poster not saved', error));
		}
		await this.plugin.pictures.keepBanner({ path: file.path, type, tmdbId: id, banner: '' } as Media);
		const title = toText(properties['Title']);
		const daily: UndoEntry[] = [];
		for (const date of choices.watched) daily.push(...await this.writeDaily({ path: file.path, type, tmdbId: id, title, properties }, date));
		const { vault } = this.plugin.app;
		const content = await vault.read(file);
		const step = { kind: 'added' as const, path: file.path, mark: markOf(content), daily: daily.map(packEntry) };
		this.plugin.completion.added(file.path, step);
		let isGone = false;
		this.plugin.changes.record(t('added', { title }), async () => {
			// Written in since then: it is no longer only a mistake to take back
			if (!isGone && (!this.plugin.library.notes.file(file) || markOf(await vault.read(file)) !== step.mark)) return false;
			if (!isGone) await this.plugin.library.notes.trash(file, true);
			// The daily note can fail: asked again, only it is left
			isGone = true;
			for (const entry of daily) await this.plugin.library.notes.restore(entry);
			return true;
		}, { always: true, name: title, path: file.path, steps: [step], undone: t('addUndone', { title }) });
		return title;
	}

	// The note goes where Obsidian puts what is deleted. Undoing writes it again as it was.
	async deleteTitle(media: Media): Promise<void> {
		const file = this.plugin.library.notes.file(media);
		if (!file) return;
		const content = await this.plugin.app.vault.read(file);
		const { path, stat: { ctime, mtime } } = file;
		await this.plugin.library.notes.trash(file, !media.inBatch);
		this.plugin.changes.record(t('deleted', { title: media.title }), () => this.plugin.library.notes.bringBack(path, content, { ctime, mtime }), { always: true, name: media.title, path, steps: [{ kind: 'deleted', path, content, ctime, mtime }], inBatch: media.inBatch, undone: t('deleteUndone', { title: media.title }) });
	}

	// The viewing is saved: a problem with the daily note must not look like a failure
	private async writeDaily(seen: SeenTitle, date: string): Promise<UndoEntry[]> {
		if (!this.plugin.settings.dailyNote) return [];
		try {
			const entry = await writeInDailyNote(this.plugin.app, this.plugin.library, this.plugin.settings, seen, date);
			return entry ? [entry] : [];
		} catch (error) {
			new Notice(t('dailyFailed', { message: this.plugin.describeError(error) }));
			return [];
		}
	}

	// One change by the user, with a way back
	edit(media: Media, what: string, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), options: EditOptions = {}): Promise<UndoEntry | null> {
		return this.plugin.track(this.editNow(media, what, changes, options));
	}

	private async editNow(media: Media, what: string, changes: Frontmatter | ((current: Frontmatter) => Frontmatter), { isQuiet = false, seenOn = () => null, onUndo = () => {} }: EditOptions): Promise<UndoEntry | null> {
		const entry = await this.plugin.library.notes.update(media, changes, false, !media.inBatch);
		if (!entry) return null;
		const file = this.plugin.library.notes.file(media);
		const day = seenOn();
		const daily = day ? await this.writeDaily({ ...media, properties: this.plugin.library.notes.frontmatter(media) }, day) : [];
		let isBack = false;
		this.plugin.changes.record(`${media.title} · ${what}`, async () => {
			// The note may have been renamed since
			isBack ||= await this.plugin.library.notes.restore({ ...entry, path: file?.path ?? entry.path }) === true;
			if (!isBack) return false;
			for (const line of daily) await this.plugin.library.notes.restore(line);
			onUndo(this.plugin.library.properties().read(entry.before));
			return true;
		}, { isQuiet, inBatch: media.inBatch, path: media.path, steps: [{ kind: 'note', entry: packEntry(entry), daily: daily.map(packEntry) }], toRate: this.toRate(media, this.plugin.library.properties().read(entry.after)) });
		return entry;
	}

	// Seen just now and not rated yet. Its sheet has the stars already.
	// written: the properties that changed, the cache of Obsidian being late
	private toRate(before: Media, written: Frontmatter): Media | null {
		if (!this.plugin.shows('rateAfter') || this.plugin.app.workspace.containerEl.doc.querySelector('.seen-and-noted-sheet')) return null;
		const isOver = (status: string) => ['Watched', 'Complete'].includes(meaningOf(status, before.type));
		return isOver(toText(written['Status'])) && !isOver(before.status) && before.rating === null && ratingOf(written) === null ? before : null;
	}

	async setRating(media: Media, rating: number | null, isQuiet = false): Promise<void> {
		await this.edit(media, rating === null ? t('ratingRemoved') : formatRating(rating), { Rating: rating ?? 0 }, { isQuiet });
	}

	async setRewatch(media: Media, isRewatch: boolean): Promise<void> {
		await this.edit(media, t(isRewatch ? 'change.rewatch' : 'change.notRewatch'), { rewatch: isRewatch || undefined });
	}

	async setWarnings(media: Media, warnings: string[]): Promise<void> {
		await this.edit(media, t('change.warnings'), { content_warnings: warnings.length > 0 ? warnings : undefined });
	}

	// Seen one more time, nobody knows when
	async addUndated(media: Media): Promise<void> {
		await this.edit(media, t('change.undatedAdded'), current => ({
			...undatedProperty(undatedOf(current, media.type, timesSeen(current, media.type) + 1)),
			...(media.type === 'Movie' && media.status === 'Watchlist' ? { Status: keepOwn(toText(current['Status']), 'Watched') } : {}),
		}));
	}

	async removeUndated(media: Media): Promise<void> {
		await this.edit(media, t('change.undatedRemoved'), current => undatedProperty(undatedTimes(current) - 1));
	}

	// null: what its genres say is right
	async setMoods(media: Media, moods: string[] | null): Promise<void> {
		await this.edit(media, t('change.moods'), { moods: moods ?? undefined });
	}

	async setFavorite(media: Media, isFavorite: boolean): Promise<void> {
		await this.edit(media, t(isFavorite ? 'change.favorite' : 'change.notFavorite'), { favorite: isFavorite || undefined });
	}

	// Never proposed again, until it is taken back
	async refuse(title: Refused): Promise<void> {
		this.plugin.settings.refused = withRefused(this.plugin.settings.refused, title);
		await this.plugin.saveSettings();
		this.plugin.changes.record(t('refused', { title: title.title }), async () => {
			await this.takeBack(title.type, title.id);
			return true;
		}, { always: true, name: title.title, steps: [{ kind: 'refused', type: title.type, id: title.id }], undone: t('refuseUndone', { title: title.title }) });
	}

	async takeBack(type: MediaType, id: number): Promise<void> {
		this.plugin.settings.refused = withoutRefused(this.plugin.settings.refused, type, id);
		await this.plugin.saveSettings();
	}

	async setStatus(media: Media, status: string, watchedOn: string | null): Promise<void> {
		const today = toLocalDate(new Date());
		const isMovie = media.type === 'Movie';
		let isFirst = false;
		let seenOn = watchedOn;
		const isStartShown = this.plugin.shows('viewingStart');
		await this.edit(media, statusLabel(status) || '—', current => {
			if (isMovie && (isStartShown || watchedOn) && isFinished(current, media.status, status, today)) {
				isFirst = !toDates(current['watched']).includes(today);
				seenOn = today;
				return { ...(isFirst ? this.viewingAdded(media, current, today) : NO_START), Status: status };
			}
			// Marking a title of the watchlist as watched is a first viewing. Without a date, the empty
			// list tells that the creation of the note is not the day it was seen.
			isFirst = WATCHED_STATUSES.includes(meaningOf(status)) && !WATCHED_STATUSES.includes(media.status) && toDates(current['watched']).length === 0;
			const start = isMovie ? startOnStatus(current, status, today, isStartShown) : {};
			if (!isFirst) return { Status: status, ...start };
			return { Status: status, ...start, ...NO_PLAN, ...(watchedOn ? viewingProperties([{ date: watchedOn, rating: null, comment: '', place: this.plannedPlace(current), people: this.plugin.company.companyOn(watchedOn) }], current) : { watched: [] }) };
		}, { seenOn: () => isFirst ? seenOn : null });
	}

	// What was typed in the daily notes. All of it is undone at once. Returns what could not be found on TMDB.
	async addFromDaily(items: DailyFound[]): Promise<void> {
		const failed: { item: Media; error: unknown }[] = [];
		await this.plugin.bulkRunner.exclusive(({ update, isCancelled }) => this.plugin.bulkRunner.together(count => t('dailyReadAdded', { count }), async () => {
			let done = 0;
			// Oldest first: the rating of a title is the one of its last viewing
			for (const item of [...items].sort((a, b) => a.date.localeCompare(b.date))) {
				if (isCancelled()) break;
				await this.addOneFromDaily({ ...item, media: { ...item.media, inBatch: true } }).catch((error: unknown) => { failed.push({ item: item.media, error }); });
				update(++done, items.length);
			}
			this.plugin.bulkRunner.reportFailures(failed);
		}));
	}

	private async addOneFromDaily({ media, date, episodes, rating: given, comment, isRest }: DailyFound): Promise<void> {
		const rating = this.plugin.shows('ratings') ? given : null;
		if (media.type === 'Movie') {
			// The note may have changed while the window was open: what it says wins
			if (isRest) return void await this.edit(media, t('change.viewing', { date: formatDate(date) }), current => {
				const rest = missingFrom(current, date, { rating, comment });
				if (!rest) return {};
				return {
					...(rest.comment ? viewingProperties(parseViewings(current).map(viewing => viewing.date === date ? { ...viewing, comment: rest.comment } : viewing), current) : {}),
					...(rest.rating === null ? {} : { Rating: rest.rating }),
				};
			});
			await this.edit(media, t('change.viewingAdded', { date: formatDate(date) }), current => isViewingKnown(current, date) ? {} : this.viewingAdded(media, current, date, { rating, comment: this.plugin.shows('viewingNotes') ? comment : '' }));
			return;
		}
		const details = await this.plugin.tmdb.details('Series', media.tmdbId ?? 0);
		// An episode that was not out yet is a typing mistake. One day more, for the other side of the world.
		const aired = new Map<number, Set<number>>();
		for (const season of new Set(episodes.map(({ season }) => season))) {
			if (!details.seasons?.some(({ season_number }) => season_number === season)) continue;
			const all = await this.plugin.tmdb.season(details.id, season);
			aired.set(season, new Set(all.filter(({ airDate }) => !airDate || dayBefore(airDate) <= date).map(({ number }) => number)));
		}
		const known = episodes.filter(({ season, number }) => aired.get(season)?.has(number));
		if (known.length === 0) throw new UserError(t('dailyReadNoEpisode', { code: formatEpisodes(episodes) }));
		const changes = await this.plugin.episodes.episodeChanges(details, known.map(episode => ({ ...episode, dates: [date] })), true);
		const [only] = known;
		await this.edit(media, t('change.seen', { episodes: this.plugin.episodes.nameEpisodes(known) }), current => {
			const note = only && known.length === 1 ? parseEpisodeNotes(current['episode_notes']).get(episodeKey(only)) : undefined;
			// What is in the note already wins
			const own = { rating: note?.rating ?? rating, comment: note?.comment || comment };
			const isNoted = only && known.length === 1 && this.plugin.shows('episodeNotes') && (own.rating !== null || own.comment);
			return { ...changes(current), ...(isNoted ? episodeNoteProperties(current, [{ ...only, ...own }]) : {}) };
		});
		if (known.length < episodes.length) throw new UserError(t('dailyReadNoEpisode', { code: formatEpisodes(episodes.filter(episode => !known.includes(episode))) }));
	}

	async addViewing(media: Media, date: string, started = ''): Promise<void> {
		if (!isValidDate(date)) return;
		if (started > date) throw new UserError(t('startTooLate', { date: formatDate(date) }));
		const today = toLocalDate(new Date());
		if (date > today) throw new UserError(t('futureDate'));
		let isNew = true;
		await this.edit(media, t('change.viewingAdded', { date: formatDate(date) }), current => {
			isNew = !toDates(current['watched']).includes(date);
			if (isNew) return this.viewingAdded(media, current, date, { started });
			return isPlanDone(parseDate(current['planned']), date, today) ? NO_PLAN : {};
		}, { seenOn: () => isNew ? date : null });
	}

	// The movie in progress is finished with this viewing, unless it is an older one
	private viewingAdded(media: Media, current: Frontmatter, date: string, { started = '', rating = null as number | null, comment = '' } = {}): Frontmatter {
		const today = toLocalDate(new Date());
		const viewings = parseViewings(current);
		const plan = isPlanDone(parseDate(current['planned']), date, today) ? NO_PLAN : null;
		const isMovie = media.type === 'Movie';
		const known = isMovie ? endStart(current, date) : null;
		const start = isStartOf(started, date) ? { started } : known;
		const isLast = viewings.every(viewing => viewing.date < date);
		return {
			...plan,
			...(known ? NO_START : {}),
			...viewingProperties([...(this.plugin.shows('viewingNotes') ? keepRating(viewings, date, ratingOf(current)) : viewings), { date, ...start, rating: isLast ? null : rating, comment, place: plan ? this.plannedPlace(current) : '', people: this.plugin.company.companyOn(date) }], current),
			...(isMovie && (media.status === 'Watchlist' || start) ? { Status: keepOwn(toText(current['Status']), 'Watched') } : {}),
			...(isLast && rating !== null ? { Rating: rating } : {}),
			...rewatched(current, date, today),
		};
	}

	// A movie not finished yet. Null: the day is not kept
	async setMovieStart(media: Media, date: string | null): Promise<void> {
		if (date !== null && !isValidDate(date)) return;
		if (date !== null && date > toLocalDate(new Date())) throw new UserError(t('futureDate'));
		await this.edit(media, date === null ? t('change.notStarted') : t('change.started', { date: formatDate(date) }), date === null ? NO_START : { started: date });
	}

	// Null: not known any more
	async setStop(media: Media, minutes: number | null): Promise<void> {
		if (minutes !== null && media.runtime && minutes >= media.runtime) throw new UserError(t('stopTooLate', { time: formatDuration(media.runtime) }));
		await this.edit(media, minutes === null ? t('change.notStopped') : t('change.stopped', { time: formatDuration(minutes) }), { stopped_at: minutes ?? undefined });
	}

	// Null: no longer planned
	// place: null leaves it as it is
	async plan(media: Media, date: string | null, place: string | null = null): Promise<void> {
		if (date !== null && !isValidDate(date)) return;
		if (date !== null && date < toLocalDate(new Date())) throw new UserError(t('pastDate'));
		await this.edit(media, date === null ? t('change.unplanned') : t('change.planned', { date: formatDate(date) }), date === null ? NO_PLAN : { planned: date, ...(place === null ? {} : { planned_at: place || undefined }) });
	}

	async planPlace(media: Media, place: string): Promise<void> {
		await this.edit(media, t('change.planPlace'), { planned_at: place || undefined });
	}

	// The place chosen in advance becomes the one of the viewing
	private plannedPlace(current: Frontmatter): string {
		return this.plugin.shows('planPlace') && this.plugin.shows('company') ? toText(current['planned_at']) : '';
	}

	async moveViewing(media: Media, from: string, to: string): Promise<void> {
		if (!isValidDate(to) || from === to) return;
		if (to > toLocalDate(new Date())) throw new UserError(t('futureDate'));
		const known = parseViewings(this.plugin.library.notes.frontmatter(media));
		// Only the day of the note was known: this is the first real date
		if (!known.some(({ date }) => date === from)) return this.addViewing(media, to);
		if (known.some(({ date }) => date === to)) throw new UserError(t('dateTaken', { title: media.title, date: formatDate(to) }));
		await this.edit(media, t('change.viewingMoved', { date: formatDate(to) }), current =>
			viewingProperties(parseViewings(current).map(viewing => viewing.date === from ? { ...viewing, date: to } : viewing), current));
	}

	async editViewing(media: Media, date: string, changes: Partial<Omit<Viewing, 'date'>>): Promise<void> {
		await this.edit(media, t('change.viewing', { date: formatDate(date) }), current => {
			const viewings = parseViewings(current).map(viewing => viewing.date === date ? { ...viewing, ...changes } : viewing);
			// The rating of the title is the one of the last viewing
			const isLast = viewings[viewings.length - 1]?.date === date;
			return { ...viewingProperties(viewings, current), ...(isLast && changes.rating ? { Rating: changes.rating } : {}) };
		});
	}

	// Null: started and finished the same day
	async setStart(media: Media, date: string, started: string | null): Promise<void> {
		if (started !== null && !isStartOf(started, date)) throw new UserError(t('startTooLate', { date: formatDate(date) }));
		await this.editViewing(media, date, { started: started ?? undefined });
	}

	async removeViewing(media: Media, date: string): Promise<void> {
		await this.edit(media, t('change.viewingRemoved', { date: formatDate(date) }), current => viewingProperties(parseViewings(current).filter(viewing => viewing.date !== date), current));
	}
}
