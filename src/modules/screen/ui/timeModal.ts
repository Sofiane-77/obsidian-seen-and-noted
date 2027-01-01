
import { ModuleModal } from '../../../core/modal';
import { episodeCode } from '../domain/schedule';
import { episodesThatFit, filmsThatFit, TIMES } from '../domain/timeTonight';
import { minutesLeft } from '../domain/stopped';
import { formatDuration, formatTime, t } from '../i18n';
import type { ScreenModule } from '../module';
import { nextWaiting } from '../services/schedule';
import type { Idea } from '../services/suggestions';
import { renderPoster, section } from './components';
import { started } from './resumeRow';

const MEMORY = 'seen-and-noted-time';
const SHOWN = 6;
// The last ones watched: the movies must not be far below
const SHOWS = 4;
interface ShowInProgress { path: string; title: string; poster: string | null; code: string; runtime: number | null; count: number }

// “I have an hour and a half”: a film that fits, or a few episodes
export class TimeModal extends ModuleModal {
	private minutes: number;
	private shownFilms = SHOWN;
	private shows: ShowInProgress[] | null = null;
	private isClosed = false;

	constructor(private readonly plugin: ScreenModule, private readonly films: Idea[]) {
		super(plugin);
		const saved = Number(plugin.app.loadLocalStorage(MEMORY));
		this.minutes = TIMES.find(time => time === saved) ?? 90;
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal', 'seen-and-noted-time');
		this.setTitle(t('timeTitle'));
		const times = this.contentEl.createDiv({ cls: 'seen-and-noted-chips' });
		const list = this.contentEl.createDiv({ attr: { 'aria-live': 'polite' } });
		const buttons = TIMES.map(time => {
			const button = times.createEl('button', { text: formatDuration(time), attr: { type: 'button' } });
			button.addEventListener('click', () => {
				this.minutes = time;
				this.shownFilms = SHOWN;
				this.app.saveLocalStorage(MEMORY, time);
				paint();
			});
			return { button, time };
		});
		const paint = () => {
			for (const { button, time } of buttons) {
				button.toggleClass('is-active', time === this.minutes);
				button.setAttribute('aria-pressed', String(time === this.minutes));
			}
			this.render(list);
		};
		paint();
		void this.loadShows().then(() => { if (!this.isClosed) this.render(list); });
	}

	onClose(): void {
		this.isClosed = true;
		this.contentEl.empty();
	}

	// The exact next episode needs TMDB. Offline, the note knows how many are left.
	private async loadShows(): Promise<void> {
		const { plugin } = this;
		const found = await Promise.all(started(plugin).filter(({ type }) => type === 'Series').map(async (media): Promise<ShowInProgress | null> => {
			const show = { path: media.path, title: media.title, poster: plugin.posters.source(media, 'w185') };
			try {
				const waiting = await nextWaiting(plugin, media, await plugin.details.showDetails(media, { isGoneOnly: true }));
				return waiting && { ...show, code: episodeCode([waiting.next]), runtime: waiting.next.runtime || media.runtime, count: waiting.count };
			} catch {
				return { ...show, code: '', runtime: media.runtime, count: Math.max(1, (media.episodesTotal ?? 0) - media.episodesSeen) };
			}
		}));
		this.shows = found.filter((show): show is ShowInProgress => show !== null);
	}

	private render(list: HTMLElement): void {
		const { minutes, films, shows } = this;
		list.empty();
		const fitting = (shows ?? []).flatMap(show => {
			const fit = episodesThatFit(show.runtime, show.count, minutes);
			return fit ? [{ ...show, fit }] : [];
		}).slice(0, SHOWS);
		if (fitting.length > 0) {
			const grid = section(list, t('timeShows')).createDiv({ cls: 'seen-and-noted-ideas' });
			for (const { fit, ...show } of fitting) this.renderItem(grid, show, fit.count === 1 && show.code ? show.code : [t('episodeTotal', { count: fit.count }), show.code && t('timeFrom', { episode: show.code })].filter(Boolean).join(' '), fit.minutes);
		}
		// What was begun comes first: only the end is left to watch
		const resumed = this.plugin.shows('stoppedAt') ? started(this.plugin).flatMap(media => {
			const left = media.type === 'Movie' ? minutesLeft(media) : null;
			return left !== null && left <= minutes ? [{ media, left }] : [];
		}) : [];
		if (resumed.length > 0) {
			const grid = section(list, t('timeResumed')).createDiv({ cls: 'seen-and-noted-ideas' });
			for (const { media, left } of resumed) this.renderItem(grid, { path: media.path, title: media.title, poster: this.plugin.posters.source(media, 'w185') }, t('change.stopped', { time: formatDuration(media.stoppedAt ?? 0) }), left);
		}
		const all = filmsThatFit(films, minutes);
		if (all.length > 0) {
			const place = section(list, t('timeFilms'));
			const grid = place.createDiv({ cls: 'seen-and-noted-ideas' });
			for (const { page, title, poster, runtime, year } of all.slice(0, this.shownFilms)) {
				if (page.kind === 'media') this.renderItem(grid, { path: page.path, title, poster }, year, runtime ?? 0);
			}
			if (all.length > this.shownFilms) place.createEl('button', { cls: 'seen-and-noted-link', text: t('timeMore', { count: all.length - this.shownFilms }), attr: { type: 'button' } }).addEventListener('click', () => {
				const from = this.shownFilms;
				this.shownFilms = all.length;
				this.render(list);
				list.querySelectorAll<HTMLElement>('.seen-and-noted-idea')[fitting.length + resumed.length + from]?.focus();
			});
		}
		if (fitting.length + resumed.length + all.length === 0) list.createDiv({ cls: 'seen-and-noted-empty', text: t(shows === null ? 'loading' : 'timeNothing') });
	}

	private renderItem(parent: HTMLElement, { path, title, poster }: { path: string; title: string; poster: string | null }, detail: string, minutes: number): void {
		const card = parent.createEl('button', { cls: 'seen-and-noted-idea', attr: { type: 'button' } });
		renderPoster(card, poster, title);
		const text = card.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: title });
		text.createDiv({ cls: 'seen-and-noted-facts', text: [detail, formatDuration(minutes)].filter(Boolean).join(' · ') });
		text.createDiv({ cls: 'seen-and-noted-reason', text: t('timeEnd', { time: formatTime(new Date(Date.now() + minutes * 60_000)) }) });
		card.addEventListener('click', () => this.plugin.navigator.openSheet({ kind: 'media', path }));
	}
}
