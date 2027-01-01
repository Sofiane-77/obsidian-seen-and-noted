import { setIcon } from 'obsidian';
import type { Media } from '../domain/media';
import { episodeCode } from '../domain/schedule';
import { toLocalDate } from '../domain/dates';
import { formatDate, formatDuration, t } from '../i18n';
import type { ScreenModule } from '../module';
import { nextWaiting, type Waiting } from '../services/schedule';
import { CUSTOMIZE_ICON, iconButton, openMedia, openMediaMenu, renderPoster, section } from './components';
import { ResumeModal } from './resumeModal';
import { progressOf, renderProgress, renderRow } from './upcoming';

const SHOWN = 12;
interface Started { media: Media; waiting: Waiting | null }

// What was started, the last watched first. From the notes alone: there at once and offline too.
export function started(plugin: ScreenModule): Media[] {
	const lastDay = ({ episodeDays, watched, started }: Media) => [episodeDays?.[episodeDays.length - 1]?.date ?? '', watched[watched.length - 1] ?? '', started ?? ''].sort().pop() ?? '';
	const changedAt = (media: Media) => plugin.library.notes.file(media)?.stat.mtime ?? 0;
	return plugin.library.all()
		.filter(({ status, type, tmdbId, foundOn, episodesSeen, episodesTotal }) => status === 'In Progress' && (type === 'Movie' || ((tmdbId !== null || foundOn !== '') && !(episodesTotal && episodesSeen >= episodesTotal))))
		.sort((a, b) => lastDay(b).localeCompare(lastDay(a)) || changedAt(b) - changedAt(a)).slice(0, SHOWN);
}

// At the top of the library: the next episode of each show, one click away
export class ResumeRow {
	private request = 0;
	private isLoaded = false;

	// The example of its window has no button of its own
	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement, private readonly isExample = false) {}

	async refresh(isWanted: boolean): Promise<void> {
		const { plugin, parent } = this;
		const request = ++this.request;
		const hasFilms = plugin.settings.resumeParts.includes('films');
		const items = isWanted && plugin.shows('resume') ? started(plugin).filter(({ type }) => hasFilms || type !== 'Movie') : [];
		// Most choices are about the shows
		if (this.isExample) items.sort((a, b) => Number(a.type === 'Movie') - Number(b.type === 'Movie'));
		parent.toggleClass('is-hidden', items.length === 0);
		if (items.length === 0) {
			this.isLoaded = false;
			return parent.empty();
		}
		// What is on screen stays until the new answer is there
		if (!this.isLoaded) this.render(items.map(media => ({ media, waiting: null })));
		if (this.isFolded) return;
		const found = await Promise.all(items.map(async (media): Promise<Started | null> => {
			if (media.type === 'Movie') return { media, waiting: null };
			try {
				const waiting = await nextWaiting(plugin, media, await plugin.details.showDetails(media, { isGoneOnly: true }));
				return waiting && { media, waiting };
			} catch {
				// Offline: how far it is, from the note
				return { media, waiting: null };
			}
		}));
		if (request !== this.request) return;
		this.isLoaded = true;
		this.render(found.filter((item): item is Started => item !== null));
	}

	private get isFolded(): boolean {
		return this.plugin.settings.isResumeFolded && !this.isExample;
	}

	// The title folds the row, for the posters to come first
	private makeFoldable(element: HTMLElement): void {
		const heading = element.querySelector('h3');
		if (!heading) return;
		const { plugin, isFolded } = this;
		const button = createEl('button', { cls: 'seen-and-noted-fold', attr: { type: 'button', 'aria-expanded': String(!isFolded) } });
		button.createSpan({ text: heading.getText() });
		setIcon(button.createSpan({ cls: 'seen-and-noted-fold-icon' }), 'chevron-down');
		heading.empty();
		heading.append(button);
		element.toggleClass('is-folded', isFolded);
		button.addEventListener('click', () => {
			plugin.settings.isResumeFolded = !isFolded;
			void plugin.keepSettings();
			this.isLoaded = false;
			void this.refresh(true);
		});
		if (!isFolded) iconButton(heading, CUSTOMIZE_ICON, t('customize'), () => new ResumeModal(plugin).open());
	}

	private render(items: Started[]): void {
		const { plugin, parent } = this;
		const active = parent.contains(parent.doc.activeElement) ? parent.doc.activeElement as HTMLElement : null;
		const focused = active?.dataset['path'];
		const isOnTitle = active?.hasClass('seen-and-noted-fold');
		const isOnCustomize = active?.parentElement?.tagName === 'H3' && !isOnTitle;
		const left = parent.querySelector('.seen-and-noted-resume')?.scrollLeft ?? 0;
		parent.empty();
		parent.toggleClass('is-hidden', items.length === 0);
		if (items.length === 0) return;
		const { resumeLayout, resumeParts } = plugin.settings;
		const element = section(parent, t('resume'));
		if (!this.isExample) this.makeFoldable(element);
		// The keyboard stays where it was
		if (isOnTitle || isOnCustomize) element.querySelector<HTMLElement>(isOnTitle ? '.seen-and-noted-fold' : 'h3 > .clickable-icon')?.focus({ preventScroll: true });
		if (this.isFolded) return;
		const isRows = resumeLayout === 'rows';
		const strip = element.createDiv({ cls: `seen-and-noted-resume ${isRows ? 'is-rows' : 'seen-and-noted-strip'}` });
		for (const { media, waiting } of items) {
			const code = waiting ? episodeCode([waiting.next]) : '';
			const holder = isRows ? this.renderLine(strip, media, waiting, code) : this.renderPoster(strip, media, waiting, code);
			if (!resumeParts.includes('seen') || (!waiting && media.type === 'Series')) continue;
			const label = t('resumeSeen', { name: [media.title, code].filter(Boolean).join(' ') });
			const onSeen = () => {
				seen.disabled = true;
				void plugin.run(() => waiting ? plugin.episodes.setEpisodes(media, waiting.details, [waiting.next], true) : plugin.titles.setStatus(media, 'Watched', toLocalDate(new Date())))
					.then(isSaved => { seen.disabled = isSaved; });
			};
			const seen = isRows ? holder.createEl('button', { text: t('markSeen'), attr: { type: 'button', 'aria-label': label } }) : iconButton(holder, 'check', label, onSeen);
			if (isRows) seen.addEventListener('click', onSeen);
			seen.dataset['path'] = media.path;
			if (media.path === focused) seen.focus({ preventScroll: true });
		}
		strip.scrollLeft = left;
	}

	private aboutFilm(media: Media): string {
		const { started, stoppedAt } = media;
		if (stoppedAt !== null && this.plugin.shows('stoppedAt')) return t('change.stopped', { time: formatDuration(stoppedAt) });
		return started ? t('change.started', { date: formatDate(started) }) : t('movie');
	}

	// A small poster, with the episode and the progress beside it
	private renderLine(strip: HTMLElement, media: Media, waiting: Waiting | null, code: string): HTMLElement {
		const { plugin } = this;
		const name = waiting && plugin.settings.resumeParts.includes('episode') ? `${code} ${waiting.next.name}`.trim() : '';
		const row = renderRow(strip, plugin, media, media.type === 'Movie' ? this.aboutFilm(media) : name);
		row.addEventListener('contextmenu', event => openMediaMenu(plugin, media, event));
		renderProgress(row, plugin, media);
		return row;
	}

	// Like the posters of the library
	private renderPoster(strip: HTMLElement, media: Media, waiting: Waiting | null, code: string): HTMLElement {
		const { plugin } = this;
		const holder = strip.createDiv({ cls: 'seen-and-noted-tile-holder' });
		const tile = holder.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
		const poster = renderPoster(tile, plugin.posters.source(media, 'w342'), media.title);
		const { size, count } = progressOf(plugin, media);
		if (size !== null) poster.createDiv({ cls: 'seen-and-noted-poster-progress', attr: { 'aria-hidden': 'true' } }).style.setProperty('--size', String(size));
		tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
		const detail = media.type === 'Movie' ? count || this.aboutFilm(media) : [plugin.settings.resumeParts.includes('episode') ? code : '', count].filter(Boolean).join(' · ');
		if (detail) tile.createDiv({ cls: 'seen-and-noted-card-line', text: detail, attr: { title: waiting ? `${code} ${waiting.next.name}`.trim() : detail } });
		tile.addEventListener('click', event => openMedia(plugin, media, event));
		tile.addEventListener('contextmenu', event => openMediaMenu(plugin, media, event));
		return holder;
	}

	destroy(): void {
		this.request++;
	}
}
