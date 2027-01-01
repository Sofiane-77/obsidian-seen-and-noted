import { isValidDate, parseDate, toLocalDate } from '../domain/dates';
import { changeEpisodeDate, episodeDateProperties, newEpisodeDates, type WatchedEpisode } from '../domain/episodeDates';
import { countSeen, formatSeen, hasAired, joinEpisodes, parseSeen, readSeen, skippedProperty, showStatus, withEpisodes, type Episode, type SeenEpisodes } from '../domain/episodes';
import { meaningOf, STOPPED_STATUSES, type Media } from '../domain/media';
import { toText, type Frontmatter } from '../domain/frontmatter';
import { type ShowProgress } from '../domain/properties';
import { linesOf, onlyNew, parseRun, readRuns } from '../domain/runs';
import { restartProperties } from '../domain/restart';
import { episodeKey, episodeNoteProperties, parseEpisodeNotes, type EpisodeNote } from '../domain/episodeNotes';
import { formatRating, t } from '../i18n';
import { UserError } from '../../../core/userError';
import { isPlanDone, NO_PLAN } from '../domain/plan';
import { episodeCode } from '../domain/schedule';
import type { ScreenModule } from '../module';

// What was seen of a show, and what that makes of its note
export class EpisodeTracking {
	constructor(private readonly plugin: ScreenModule) {}

	// The show starts again at its first episode, and what was seen is kept
	async restartShow(media: Media): Promise<void> {
		const details = await this.plugin.details.showDetails(media);
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
		await this.plugin.titles.edit(media, t('change.restarted'), current => restartProperties(current, seasons));
	}

	async removeRun(media: Media, index: number): Promise<void> {
		await this.plugin.titles.edit(media, t('change.runRemoved'), current => {
			// A line typed by hand that cannot be read stays
			let place = -1;
			const lines = linesOf(current['earlier_runs']).filter(line => parseRun(line) === null || ++place !== index);
			return { earlier_runs: lines.length > 0 ? lines : undefined };
		});
	}

	async setEpisodes(media: Media, details: ShowProgress, episodes: Pick<Episode, 'season' | 'number'>[], isSeen: boolean): Promise<void> {
		const today = toLocalDate(new Date());
		const changes = await this.episodeChanges(details, episodes, isSeen, today);
		await this.plugin.titles.edit(media, t(isSeen ? 'change.seen' : 'change.unseen', { episodes: this.nameEpisodes(episodes) }), current => ({
			...changes(current), ...(isSeen && isPlanDone(parseDate(current['planned']), today, today) ? NO_PLAN : {}),
		}));
	}

	nameEpisodes(episodes: Pick<Episode, 'season' | 'number'>[]): string {
		return episodes.length === 1 ? episodeCode(episodes) : t('episodeTotal', { count: episodes.length });
	}

	// Null: seen, but nobody knows when
	async setEpisodeDate(media: Media, episode: Pick<Episode, 'season' | 'number'>, date: string | null): Promise<void> {
		if (date !== null && !isValidDate(date)) return;
		if (date !== null && date > toLocalDate(new Date())) throw new UserError(t('futureDate'));
		await this.plugin.titles.edit(media, t('change.episodeDate', { code: episodeCode([episode]) }), current => changeEpisodeDate(current, episode, date));
	}

	// Someone who rates an episode has seen it
	async noteEpisode(media: Media, details: ShowProgress, note: EpisodeNote, isSeen: boolean): Promise<void> {
		const { season, number } = note;
		const seen = isSeen || number === null || note.rating === null ? () => ({}) : await this.episodeChanges(details, [{ season, number }], true, toLocalDate(new Date()));
		const name = number === null ? t('season', { number: season }) : episodeCode([{ season, number }]);
		await this.plugin.titles.edit(media, note.rating === null ? t('change.note', { name }) : `${name} · ${formatRating(note.rating)}`, current => {
			// Hidden ratings stay in the note
			const rating = this.plugin.shows('ratings') ? note.rating : parseEpisodeNotes(current['episode_notes']).get(episodeKey(note))?.rating ?? null;
			return { ...seen(current), ...episodeNoteProperties(current, [{ ...note, rating }]) };
		});
	}

	// day: when the user ticked them. Only a single episode was surely watched that day: several at once are a catch-up.
	async episodeChanges(details: ShowProgress, all: WatchedEpisode[], isSeen: boolean, day: string | null = null): Promise<(current: Frontmatter) => Frontmatter> {
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
		const aired = await this.countAired(details);
		return current => {
			const old = readSeen(current, seasons);
			const episodes = day === null && isSeen ? onlyNew(current, all) : all;
			const seen = withEpisodes(old, episodes, isSeen);
			const fresh = episodes.filter(({ season, number }) => !old.get(season)?.has(number));
			const added = !isSeen || !this.plugin.shows('episodeDates') ? [] : day === null ? newEpisodeDates(current, episodes) : fresh.length === 1 ? fresh.map(episode => ({ ...episode, dates: [day] })) : [];
			const before = this.skipped(current);
			const skipped = isSeen ? withEpisodes(before, episodes, false) : before;
			return this.progressChanges(current, details, seen, skipped, aired, isSeen, added);
		};
	}

	// Skipped is not seen: neither counted nor waited for
	async setSkipped(media: Media, details: ShowProgress, episodes: Pick<Episode, 'season' | 'number'>[], isSkipped: boolean): Promise<void> {
		const seasons = (details.seasons ?? []).map(season => ({ season: season.season_number, episodes: season.episode_count ?? 0 }));
		const aired = await this.countAired(details);
		await this.plugin.titles.edit(media, t(isSkipped ? 'change.skipped' : 'change.unskipped', { episodes: this.nameEpisodes(episodes) }), current => {
			const seen = readSeen(current, seasons);
			return this.progressChanges(current, details, isSkipped ? withEpisodes(seen, episodes, false) : seen, withEpisodes(this.skipped(current), episodes, isSkipped), aired, false);
		});
	}

	// None when the feature is off, since there would be no way to change them
	skipped(current: Frontmatter): SeenEpisodes {
		return this.plugin.shows('skipEpisodes') ? parseSeen(current['skipped_episodes']) : new Map<number, Set<number>>();
	}

	private progressChanges(current: Frontmatter, details: ShowProgress, seen: SeenEpisodes, skipped: SeenEpisodes, aired: number, isSeen: boolean, added: WatchedEpisode[] = []): Frontmatter {
		const count = countSeen(seen);
		// Started again: without any episode yet, it is still not a title to discover
		const isAgain = count === 0 && readRuns(current).length > 0;
		const left = Math.max(aired - countSeen(joinEpisodes(seen, skipped)), 0);
		return {
			...(this.plugin.shows('skipEpisodes') ? skippedProperty(this.skipped(current), skipped) : {}),
			...episodeDateProperties(current, seen, added),
			seen_episodes: formatSeen(seen),
			episodes_seen: count,
			total_episodes: details.number_of_episodes ?? current['total_episodes'] ?? 0,
			// Unticking an episode is not starting again
			Status: isAgain || (!isSeen && count > 0 && STOPPED_STATUSES.includes(meaningOf(toText(current['Status'])))) ? current['Status'] : showStatus(toText(current['Status']), count, left, aired, details.in_production === false),
		};
	}

	// Episodes are numbered from 1 in every season
	async airedEpisodes(details: ShowProgress): Promise<Pick<Episode, 'season' | 'number'>[]> {
		let left = await this.countAired(details);
		return (details.seasons ?? []).filter(({ season_number }) => season_number > 0).sort((a, b) => a.season_number - b.season_number).flatMap(season => {
			const count = Math.min(left, season.episode_count ?? 0);
			left -= count;
			return Array.from({ length: count }, (_, i) => ({ season: season.season_number, number: i + 1 }));
		});
	}

	async countAired(details: ShowProgress): Promise<number> {
		const today = toLocalDate(new Date());
		const seasons = (details.seasons ?? []).filter(season => season.season_number > 0 && season.air_date && season.air_date <= today)
			.sort((a, b) => a.season_number - b.season_number);
		const last = seasons.pop();
		if (!last) return 0;
		// Only the last season can be partly aired
		const episodes = await this.plugin.details.season(details, last.season_number);
		return seasons.reduce((total, season) => total + (season.episode_count ?? 0), 0) + episodes.filter(episode => hasAired(episode, today)).length;
	}
}
