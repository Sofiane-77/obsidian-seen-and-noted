import type { Media } from '../domain/media';
import { episodeCode } from '../domain/schedule';
import { toLocalDate } from '../domain/dates';
import { formatDate, t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { nextWaiting, type Waiting } from '../schedule';
import { section } from './components';
import { renderRow } from './upcoming';

const SHOWN = 12;
interface Started { media: Media; waiting: Waiting | null }

// What was started, the last watched first. From the notes alone: there at once and offline too.
export function started(plugin: SeenAndNotedPlugin): Media[] {
	const lastDay = ({ episodeDays, watched, started }: Media) => [episodeDays?.[episodeDays.length - 1]?.date ?? '', watched[watched.length - 1] ?? '', started ?? ''].sort().pop() ?? '';
	const changedAt = (media: Media) => plugin.library.file(media)?.stat.mtime ?? 0;
	return plugin.library.all()
		.filter(({ status, type, tmdbId, episodesSeen, episodesTotal }) => status === 'In Progress' && (type === 'Movie' || (tmdbId !== null && !(episodesTotal && episodesSeen >= episodesTotal))))
		.sort((a, b) => lastDay(b).localeCompare(lastDay(a)) || changedAt(b) - changedAt(a)).slice(0, SHOWN);
}

// At the top of the library: the next episode of each show, one click away
export class ResumeRow {
	private request = 0;
	private isLoaded = false;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly parent: HTMLElement) {}

	async refresh(isWanted: boolean): Promise<void> {
		const { plugin, parent } = this;
		const request = ++this.request;
		const items = isWanted && plugin.shows('resume') ? started(plugin) : [];
		parent.toggleClass('is-hidden', items.length === 0);
		if (items.length === 0) {
			this.isLoaded = false;
			return parent.empty();
		}
		// What is on screen stays until the new answer is there
		if (!this.isLoaded) this.render(items.map(media => ({ media, waiting: null })));
		const found = await Promise.all(items.map(async (media): Promise<Started | null> => {
			if (media.type === 'Movie') return { media, waiting: null };
			try {
				const waiting = await nextWaiting(plugin, media, await plugin.tmdb.details('Series', media.tmdbId ?? 0));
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

	private render(items: Started[]): void {
		const { plugin, parent } = this;
		const focused = parent.contains(parent.doc.activeElement) ? (parent.doc.activeElement as HTMLElement).dataset['path'] : undefined;
		const left = parent.querySelector('.seen-and-noted-resume')?.scrollLeft ?? 0;
		parent.empty();
		parent.toggleClass('is-hidden', items.length === 0);
		if (items.length === 0) return;
		const strip = section(parent, t('resume')).createDiv({ cls: 'seen-and-noted-resume' });
		for (const { media, waiting } of items) {
			const code = waiting ? episodeCode([waiting.next]) : '';
			const row = renderRow(strip, plugin, media, waiting ? `${code} ${waiting.next.name}`.trim()
				: media.type === 'Movie' ? media.started ? t('change.started', { date: formatDate(media.started) }) : t('movie')
					: `${media.episodesSeen}${media.episodesTotal ? ` / ${media.episodesTotal}` : ''}`);
			if (!waiting && media.type === 'Series') continue;
			const seen = row.createEl('button', { text: t('markSeen'), attr: { type: 'button', 'data-path': media.path, 'aria-label': `${t('markSeen')} ${media.title} ${code}`.trim() } });
			seen.addEventListener('click', () => {
				seen.disabled = true;
				void plugin.run(() => waiting ? plugin.setEpisodes(media, waiting.details, [waiting.next], true) : plugin.setStatus(media, 'Watched', toLocalDate(new Date())))
					.then(isSaved => { seen.disabled = isSaved; });
			});
			if (media.path === focused) seen.focus({ preventScroll: true });
		}
		strip.scrollLeft = left;
	}

	destroy(): void {
		this.request++;
	}
}
