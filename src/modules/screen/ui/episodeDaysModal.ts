import { ModuleModal } from '../../../core/modal';
import { debounce, Notice } from 'obsidian';
import { isValidDate, toLocalDate } from '../domain/dates';
import { addEpisodeDates, spreadEpisodes, undatedSeasons, type WatchedEpisode } from '../domain/episodeDates';
import { readSeen } from '../domain/episodes';
import type { Media } from '../domain/media';
import { readSeasons } from '../domain/noteShow';
import { parseSearch } from '../domain/search';
import { formatNumber, t } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';

const SHOWN = 30;
const SEARCHED = 8;

interface UndatedShow { media: Media; seasons: ReturnType<typeof undatedSeasons>; count: number }
interface Days { from: string; to: string }

// The shows with seen episodes that no day is known for. The most to fill in first.
export function undatedShows(plugin: ScreenModule, items: Media[] = plugin.library.all()): UndatedShow[] {
	return items.filter(({ type, episodesSeen }) => type === 'Series' && episodesSeen > 0).flatMap((media): UndatedShow[] => {
		const note = plugin.library.notes.frontmatter(media);
		const seasons = undatedSeasons(note, readSeen(note, readSeasons(note['season_episodes'])));
		return seasons.length > 0 ? [{ media, seasons, count: seasons.reduce((count, { numbers }) => count + numbers.length, 0) }] : [];
	}).sort((a, b) => b.count - a.count || a.media.title.localeCompare(b.media.title));
}

// A date for a whole season at once: nobody remembers the day of each episode
export class EpisodeDaysModal extends ModuleModal {
	private shows: UndatedShow[] = [];
	// By show and season. 'all': every season at once
	private readonly days = new Map<string, Days>();
	private showCount = () => {};

	constructor(private readonly plugin: ScreenModule, private readonly only: { media: Media; season: number } | null = null) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, only, plugin } = this;
		this.modalEl.addClasses(['seen-and-noted-modal', 'seen-and-noted-days-modal']);
		this.setTitle(t('episodeDays'));
		this.shows = undatedShows(plugin, only ? [only.media] : undefined)
			.map(show => only ? { ...show, seasons: show.seasons.filter(({ season }) => season === only.season) } : show)
			.filter(({ seasons }) => seasons.length > 0);
		if (this.shows.length === 0) {
			contentEl.createEl('p', { text: t('episodeDaysNone') });
			return;
		}
		contentEl.createEl('p', { text: t('episodeDaysHelp') });
		const search = this.shows.length > SEARCHED ? contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', placeholder: t('episodeDaysSearch'), attr: { 'aria-label': t('episodeDaysSearch') } }) : null;
		const list = contentEl.createDiv({ cls: 'seen-and-noted-episode-days' });
		const render = () => {
			list.empty();
			const wanted = new Set(this.shows.map(({ media }) => media).filter(parseSearch(search?.value ?? '')));
			const found = this.shows.filter(({ media }) => wanted.has(media));
			if (found.length === 0) list.createDiv({ cls: 'seen-and-noted-muted', text: t('noResult') });
			found.slice(0, SHOWN).forEach((show, i) => this.renderShow(list, show, i === 0));
			if (found.length > SHOWN) list.createDiv({ cls: 'seen-and-noted-muted', text: t('moreResults', { count: found.length - SHOWN }) });
		};
		search?.addEventListener('input', debounce(render, 150, true));
		render();
		buttonLine(contentEl).setClass('seen-and-noted-days-save').addButton(button => {
			this.showCount = () => {
				const count = Array.from(this.chosen().values()).reduce((total, episodes) => total + episodes.length, 0);
				button.setButtonText(count > 0 ? t('episodeDaysSave', { count }) : t('episodeDaysPick')).setDisabled(count === 0);
			};
			button.setCta().onClick(() => void this.save());
			this.showCount();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private renderShow(parent: HTMLElement, { media, seasons, count }: UndatedShow, isFirst: boolean): void {
		const rows = (body: HTMLElement) => {
			// Watched in one go: a single pair of days is enough
			if (seasons.filter(({ season }) => season > 0).length > 1) this.renderDays(body, media, 'all', t('allSeasons'), seasons.filter(({ season }) => season > 0).reduce((total, { numbers }) => total + numbers.length, 0));
			for (const { season, numbers } of seasons) this.renderDays(body, media, season, season === 0 ? t('specials') : t('season', { number: season }), numbers.length);
		};
		if (this.only) {
			parent.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
			return rows(parent);
		}
		const element = parent.createEl('details', { cls: 'seen-and-noted-season' });
		const summary = element.createEl('summary');
		summary.createSpan({ text: media.title });
		summary.createSpan({ cls: 'seen-and-noted-muted', text: t('episodeTotal', { count }) });
		element.open = isFirst || Array.from(this.days.keys()).some(key => key.startsWith(`${media.path}|`));
		rows(element.createDiv());
	}

	private renderDays(parent: HTMLElement, media: Media, season: number | 'all', name: string, count: number): void {
		const key = `${media.path}|${season}`;
		const today = toLocalDate(new Date());
		const row = parent.createDiv({ cls: 'seen-and-noted-episode-days-row' });
		const text = row.createDiv();
		text.createDiv({ text: name });
		const hint = text.createDiv({ cls: 'seen-and-noted-facts' });
		const fields = row.createDiv({ cls: 'seen-and-noted-episode-days-fields' });
		const field = (label: string) => fields.createEl('label', { cls: 'seen-and-noted-viewing-day', text: label })
			.createEl('input', { type: 'date', attr: { max: today, 'aria-label': `${label} · ${media.title} · ${name}` } });
		const [from, to] = [field(t('episodeDaysFrom')), field(t('episodeDaysTo'))];
		const known = this.days.get(key);
		from.value = known?.from ?? '';
		to.value = known?.to ?? '';
		const update = () => {
			const days = { from: from.value, to: to.value };
			if (days.from || days.to) this.days.set(key, days);
			else this.days.delete(key);
			const problem = problemOf(days, today);
			const range = rangeOf(days, today);
			const length = range ? Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1 : 0;
			hint.toggleClass('is-problem', problem !== '');
			hint.setText(problem || (length === 0 ? t('episodeTotal', { count }) : length === 1 ? t('episodeDaysOne', { count }) : t('episodeDaysPace', { count, pace: formatNumber(count / length, count >= length ? 0 : 1) })));
			this.showCount();
		};
		for (const input of [from, to]) input.addEventListener('change', update);
		update();
	}

	// A season with its own days does not follow the ones of the whole show
	private chosen(): Map<Media, WatchedEpisode[]> {
		const today = toLocalDate(new Date());
		const found = new Map<Media, WatchedEpisode[]>();
		for (const { media, seasons } of this.shows) {
			const range = (season: number | 'all') => rangeOf(this.days.get(`${media.path}|${season}`), today);
			const episodes = (wanted: typeof seasons) => wanted.flatMap(({ season, numbers }) => numbers.map(number => ({ season, number })));
			const all = range('all');
			const others = seasons.filter(({ season }) => season > 0 && !range(season));
			const dated = [
				...seasons.flatMap(one => { const days = range(one.season); return days ? spreadEpisodes(episodes([one]), days.from, days.to) : []; }),
				...(all ? spreadEpisodes(episodes(others), all.from, all.to) : []),
			];
			if (dated.length > 0) found.set(media, dated);
		}
		return found;
	}

	private async save(): Promise<void> {
		const chosen = this.chosen();
		const total = Array.from(chosen.values()).reduce((count, episodes) => count + episodes.length, 0);
		this.close();
		const count = await this.plugin.bulkRunner.bulk(Array.from(chosen.keys()), 4, async media => current => addEpisodeDates(current, chosen.get(media) ?? []));
		if (count) new Notice(t('episodeDaysDone', { count: total }));
	}
}

const problemOf = ({ from, to }: Days, today: string) => [from, to].some(day => day > today) ? t('futureDate') : from && to && from > to ? t('episodeDaysOrder') : '';
// One of the two is enough: everything on that day
function rangeOf(days: Days | undefined, today: string): Days | null {
	if (!days || problemOf(days, today)) return null;
	const [from, to] = [days.from || days.to, days.to || days.from];
	return isValidDate(from) && isValidDate(to) ? { from, to } : null;
}
