import { toLocalDate } from '../domain/dates';
import { littleFacts, watchlistTime } from '../domain/littleFacts';
import type { Media } from '../domain/media';
import { formatDate, formatDuration, formatNumber, formatPercent, monthName, t, weekdayName } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { openMedia, section } from './components';

const MAX_YEARS = 20;

// How long it would take to see everything that waits
export function renderWatchlistTime(parent: HTMLElement, plugin: SeenAndNotedPlugin, items: Media[]): void {
	const today = toLocalDate(new Date());
	const time = watchlistTime(items, today);
	if (!time || time.minutes === 0) return;
	const element = section(parent, t('watchlistTime'));
	const names = [time.films > 0 ? t('filmCount', { count: time.films }) : '', time.shows > 0 ? t('showCount', { count: time.shows }) : ''].filter(Boolean).join(' · ');
	element.createDiv({ cls: 'seen-and-noted-figure', text: formatDuration(time.minutes) });
	element.createDiv({ text: names });
	element.createDiv({ cls: 'seen-and-noted-muted', text: [endText(time.endsOn, today), time.unknown > 0 ? t('unknownLength', { count: time.unknown }) : ''].filter(Boolean).join(' ') });
	const see = element.createEl('button', { cls: 'seen-and-noted-link', text: t('see'), attr: { type: 'button', 'aria-label': t('watchlistTime') } });
	see.addEventListener('click', () => void plugin.openTonight());
	see.toggle(plugin.shows('tonight'));
}

function endText(endsOn: string | null, today: string): string {
	if (!endsOn) return t('paceUnknown');
	const [year = 0, month = 1] = endsOn.split('-').map(Number);
	if (year - Number(today.slice(0, 4)) > MAX_YEARS) return t('paceNever', { count: MAX_YEARS });
	return t('paceEnd', { date: `${monthName(month - 1, 'long')} ${year}` });
}

export function renderLittleFacts(parent: HTMLElement, plugin: SeenAndNotedPlugin, items: Media[], year: number | null): void {
	const { streak, busiest, weekday, longest, oldest, again, length, countries } = littleFacts(items, year);
	const facts: { value: string; text: string; media?: Media }[] = [];
	if (streak) facts.push({ value: t('streakDays', { count: streak.days }), text: t('streakText', { from: formatDate(streak.from), to: formatDate(streak.to) }) });
	if (busiest) facts.push({ value: t('titleCount', { count: busiest.count }), text: t('busiestText', { date: formatDate(busiest.date) }) });
	if (weekday) facts.push({ value: weekdayName(weekday.day, 'long'), text: t('weekdayText', { share: formatPercent(weekday.share) }) });
	if (length !== null) facts.push({ value: formatDuration(length), text: t('lengthText') });
	if (longest) facts.push({ value: formatDuration(longest.runtime ?? 0), text: t('longestText', { title: longest.title }), media: longest });
	if (oldest) facts.push({ value: String(oldest.year), text: t('oldestText', { title: oldest.title }), media: oldest });
	if (again) facts.push({ value: t('times', { count: again.count }), text: t('againText', { title: again.media.title }), media: again.media });
	if (countries > 1) facts.push({ value: t('countryCount', { count: formatNumber(countries) }), text: t('countriesText') });
	if (facts.length === 0) return;
	const list = section(parent, t('littleFacts')).createDiv({ cls: 'seen-and-noted-facts-grid' });
	for (const { value, text, media } of facts) {
		let card: HTMLElement;
		if (media) {
			card = list.createEl('button', { cls: 'seen-and-noted-fact', attr: { type: 'button' } });
			card.addEventListener('click', event => openMedia(plugin, media, event));
		} else card = list.createDiv({ cls: 'seen-and-noted-fact' });
		card.createDiv({ cls: 'seen-and-noted-fact-value', text: value });
		card.createDiv({ cls: 'seen-and-noted-muted', text });
	}
}
