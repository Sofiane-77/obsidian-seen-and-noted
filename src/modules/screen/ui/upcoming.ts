import { toLocalDate } from '../domain/dates';
import type { Media } from '../domain/media';
import { minutesLeft } from '../domain/stopped';
import { episodeCode, type Release } from '../domain/schedule';
import { formatDay, formatDuration, formatIn, t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import type { Schedule, Waiting } from '../services/schedule';
import { iconButton, openMedia, renderPoster, section } from './components';
import { PlanModal } from './planModal';

export function dayName(date: string): string {
	const now = new Date();
	if (date === toLocalDate(now)) return t('today');
	if (date === toLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))) return t('tomorrow');
	return formatDay(date);
}

export function renderRow(parent: HTMLElement, plugin: SeenAndNotedPlugin, media: Release['media'], detail: string): HTMLElement {
	const row = parent.createDiv({ cls: 'seen-and-noted-release' });
	const button = row.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
	renderPoster(button, plugin.posters.source(media, 'w185'), '');
	const text = button.createDiv({ cls: 'seen-and-noted-result-text' });
	text.createDiv({ cls: 'seen-and-noted-card-title', text: media.title });
	text.createDiv({ cls: 'seen-and-noted-facts', text: detail });
	button.addEventListener('click', event => openMedia(plugin, media, event));
	return row;
}

// How far a show is, with what was chosen for "Continue watching"
export function progressOf(plugin: SeenAndNotedPlugin, { episodesSeen, episodesTotal, type, stoppedAt, runtime }: Media): { size: number | null; count: string } {
	const { resumeParts } = plugin.settings;
	const isShow = type === 'Series';
	// How much of the movie is left
	const left = isShow || !plugin.shows('stoppedAt') ? null : minutesLeft({ stoppedAt, runtime });
	if (left !== null && runtime) return { size: resumeParts.includes('bar') ? 1 - left / runtime : null, count: resumeParts.includes('count') ? t('movieLeft', { time: formatDuration(left) }) : '' };
	return {
		size: isShow && episodesTotal && resumeParts.includes('bar') ? Math.min(1, episodesSeen / episodesTotal) : null,
		count: isShow && resumeParts.includes('count') ? `${episodesSeen}${episodesTotal ? ` / ${episodesTotal}` : ''}` : '',
	};
}

export function renderProgress(row: HTMLElement, plugin: SeenAndNotedPlugin, media: Media): void {
	const { size, count } = progressOf(plugin, media);
	if (size === null && !count) return;
	const line = row.querySelector('.seen-and-noted-result-text')?.createDiv({ cls: 'seen-and-noted-resume-progress' });
	if (size !== null) line?.createEl('progress', { cls: 'seen-and-noted-progress', attr: { max: 1, value: size, 'aria-hidden': 'true' } });
	if (count) line?.createSpan({ text: count });
}

// How soon it is, then the day
export function renderWhen(row: HTMLElement, date: string): void {
	const line = createDiv({ cls: 'seen-and-noted-when' });
	line.createSpan({ cls: 'seen-and-noted-soon', text: formatIn(Math.round((Date.parse(date) - Date.parse(toLocalDate(new Date()))) / 86_400_000)) });
	line.createSpan({ cls: 'seen-and-noted-facts', text: formatDay(date) });
	row.querySelector('.seen-and-noted-result-text')?.prepend(line);
}

// A title with its day: seen, another day or never mind
export function renderPlan(parent: HTMLElement, plugin: SeenAndNotedPlugin, media: Release['media'], date: string): HTMLElement {
	const today = toLocalDate(new Date());
	const place = plugin.shows('planPlace') ? media.plannedAt : '';
	const row = renderRow(parent, plugin, media, [date < today ? t('didYouWatch') : media.runtime ? formatDuration(media.runtime) : '', place || (date < today ? '' : media.providers.slice(0, 3).join(', '))].filter(Boolean).join(' · '));
	if (date <= today && media.type === 'Movie') {
		const seen = row.createEl('button', { text: t('markSeen'), attr: { type: 'button', 'aria-label': `${t('markSeen')} ${media.title}` } });
		seen.addEventListener('click', () => void plugin.run(() => plugin.addViewing(media, date)));
	}
	iconButton(row, 'calendar', t('changeDay', { title: media.title }), () => new PlanModal(plugin, media).open());
	iconButton(row, 'x', t('unplanTitle', { title: media.title }), () => void plugin.run(() => plugin.plan(media, null)));
	return row;
}

function renderWaiting(parent: HTMLElement, plugin: SeenAndNotedPlugin, { media, details, next, count }: Waiting): void {
	const code = episodeCode([next]);
	const row = renderRow(parent, plugin, media, [`${code} ${next.name}`.trim(), t('behindCount', { count })].join(' · '));
	renderProgress(row, plugin, media);
	const seen = row.createEl('button', { text: t('markSeen'), attr: { type: 'button', 'aria-label': `${t('markSeen')} ${media.title} ${code}` } });
	seen.addEventListener('click', () => {
		seen.disabled = true;
		void plugin.run(() => plugin.setEpisodes(media, details, [next], true)).then(isSaved => { seen.disabled = isSaved; });
	});
	if (!plugin.shows('skipEpisodes')) return;
	const skip = iconButton(row, 'skip-forward', `${t('skipEpisode', { code })} (${media.title})`, () => {
		skip.disabled = true;
		void plugin.run(() => plugin.setSkipped(media, details, [next], true)).then(isSaved => { skip.disabled = isSaved; });
	});
}

export function renderSchedule(parent: HTMLElement, plugin: SeenAndNotedPlugin, schedule: Schedule, limit = Infinity, onCalendar?: (releases: Release[]) => void): void {
	parent.empty();
	if (schedule.failed > 0) {
		parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('partial', { count: schedule.failed, reason: plugin.describeError(schedule.error) }) });
	}
	if (schedule.waiting.length + schedule.releases.length === 0) {
		if (schedule.failed === 0) parent.createDiv({ cls: 'seen-and-noted-empty', text: t('nothingUpcoming') });
		return;
	}
	if (schedule.waiting.length > 0) {
		const list = section(parent, t('behind')).createDiv({ cls: 'seen-and-noted-waiting is-cards' });
		schedule.waiting.slice(0, limit).forEach(waiting => renderWaiting(list, plugin, waiting));
	}
	if (schedule.releases.length === 0) return;
	const calendar = section(parent, t('nextWeeks'));
	if (onCalendar && plugin.shows('calendar')) {
		const heading = calendar.querySelector('h3');
		heading?.addClass('has-button');
		heading?.createEl('button', { cls: 'seen-and-noted-heading-button', text: t('calendar'), attr: { type: 'button' } }).addEventListener('click', () => onCalendar(schedule.releases));
	}
	const list = calendar.createDiv({ cls: 'seen-and-noted-waiting seen-and-noted-coming' });
	for (const { date, media, episodes } of schedule.releases.slice(0, limit)) {
		const name = episodes.length === 1 ? episodes[0]?.name ?? '' : '';
		renderWhen(renderRow(list, plugin, media, episodes.length > 0 ? `${episodeCode(episodes)} ${name}`.trim() : t('release')), date);
	}
}

// Keeps what is on screen until the new answer is there
export class ScheduleLoader {
	private request = 0;
	private isLoaded = false;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly parent: HTMLElement, private readonly limit = Infinity, private readonly onCalendar?: (releases: Release[]) => void) {}

	async refresh(): Promise<void> {
		const request = ++this.request;
		if (!this.isLoaded) this.parent.setText(t('loading'));
		const schedule = await this.plugin.schedule();
		if (request !== this.request) return;
		this.isLoaded = true;
		renderSchedule(this.parent, this.plugin, schedule, this.limit, this.onCalendar);
	}

	destroy(): void {
		this.request++;
	}
}
