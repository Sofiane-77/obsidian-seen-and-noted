import { toLocalDate } from '../domain/dates';
import { dayGrid, type GridDay } from '../domain/dayGrid';
import type { Media } from '../domain/media';
import { formatDay, monthName, t, weekdayName } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { addDatesLink } from './bulkModals';
import { openMedia, renderBadge, renderPoster, section } from './components';

const SHOWN_WEEKDAYS = [0, 2, 4];
// Fewer weeks than this between two names of months: they would touch
const MONTH_WEEKS = 3;

// The year at a glance: one square a day. "chosen" is the day whose titles are shown.
export function renderDayGrid(parent: HTMLElement, plugin: SeenAndNotedPlugin, items: Media[], year: number | null, chosen: string, onChoose: (date: string) => void): void {
	const today = toLocalDate(new Date());
	const { weeks, months, count, leftOut } = dayGrid(items, year, today);
	if (count === 0) return;
	const element = section(parent, t('dayGrid'), [year === null ? t('lastTwelveMonths') : '', t('dayGridCount', { count })].filter(Boolean).join(' · '));
	const holder = element.createDiv({ cls: 'seen-and-noted-days-holder' });
	const names = holder.createDiv({ cls: 'seen-and-noted-days-names', attr: { 'aria-hidden': 'true' } });
	for (let day = 0; day < 7; day++) names.createSpan({ text: SHOWN_WEEKDAYS.includes(day) ? weekdayName(day) : '' });
	const scroller = holder.createDiv({ cls: 'seen-and-noted-days-scroll' });
	scroller.style.setProperty('--weeks', String(weeks.length));
	const line = scroller.createDiv({ cls: 'seen-and-noted-days-months', attr: { 'aria-hidden': 'true' } });
	const labels = months.flatMap(({ month, week }, i) => {
		const end = months[i + 1]?.week ?? weeks.length;
		if (end - week < MONTH_WEEKS) return [];
		const place = line.createDiv();
		place.setCssProps({ '--week': String(week + 1), '--end': String(end + 1) });
		return [place.createSpan({ text: monthName(month, 'short').replace('.', '') })];
	});
	// The name of a month follows it to the edge, then goes rather than being cut
	const trim = () => {
		const { left } = scroller.getBoundingClientRect();
		labels.forEach(label => label.toggleClass('is-cut', label.getBoundingClientRect().left < left - 1));
	};
	scroller.addEventListener('scroll', trim, { passive: true });

	const grid = scroller.createDiv({ cls: 'seen-and-noted-days', attr: { role: 'group', 'aria-label': t('dayGrid') } });
	const detail = element.createDiv();
	const buttons: { button: HTMLElement; day: GridDay }[] = [];
	const labelOf = ({ date, titles }: GridDay) => `${formatDay(date)}: ${t('titleCount', { count: titles.length })}`;
	const choose = (date: string) => {
		for (const { button, day } of buttons) {
			const isChosen = day.date === date;
			button.toggleClass('is-active', isChosen);
			button.setAttribute('aria-pressed', String(isChosen));
		}
		detail.empty();
		const day = buttons.find(({ day }) => day.date === date)?.day;
		if (day) renderDay(detail, plugin, day);
	};
	for (const day of weeks.flat()) {
		if (!day) grid.createDiv();
		else if (day.level === 0) grid.createDiv({ cls: 'seen-and-noted-day', attr: { 'data-level': '0' } });
		else {
			const button = grid.createEl('button', { cls: 'seen-and-noted-day', attr: { type: 'button', 'data-level': String(day.level), 'aria-label': labelOf(day), tabindex: '-1' } });
			button.addEventListener('click', () => {
				// A second click closes it
				const date = button.hasClass('is-active') ? '' : day.date;
				choose(date);
				onChoose(date);
			});
			buttons.push({ button, day });
		}
	}

	// One stop for the Tab key, then the arrows go from one day with titles to the next
	const start = Math.max(0, buttons.findIndex(({ day }) => day.date === chosen));
	const stop = buttons[chosen ? start : buttons.length - 1]?.button;
	if (stop) stop.tabIndex = 0;
	grid.addEventListener('keydown', event => {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		const current = buttons.findIndex(({ button }) => button === event.target);
		const next = step === undefined ? undefined : buttons[current + step]?.button;
		if (current < 0 || step === undefined) return;
		event.preventDefault();
		if (!next) return;
		buttons.forEach(({ button }) => button.tabIndex = -1);
		next.tabIndex = 0;
		next.focus();
	});

	const foot = holder.createDiv({ cls: 'seen-and-noted-days-legend seen-and-noted-muted', attr: { 'aria-hidden': 'true' } });
	foot.appendText(t('dayGridLess'));
	for (let level = 0; level <= 3; level++) foot.createDiv({ cls: 'seen-and-noted-day', attr: { 'data-level': String(level) } });
	foot.appendText(t('dayGridMore'));
	if (leftOut > 0) addDatesLink(element.createDiv({ cls: 'seen-and-noted-muted', text: t('dayGridLeftOut', { count: leftOut }) }), plugin);
	choose(chosen);

	// Too narrow for a year: what matters is at the end, or around the chosen day
	const target = buttons.find(({ day }) => day.date === chosen)?.button ?? buttons[buttons.length - 1]?.button;
	window.requestAnimationFrame(() => {
		if (target) scroller.scrollLeft = target.offsetLeft - scroller.clientWidth + target.offsetWidth * 4;
		trim();
	});
}

function renderDay(parent: HTMLElement, plugin: SeenAndNotedPlugin, { date, titles }: GridDay): void {
	const element = parent.createDiv({ cls: 'seen-and-noted-day-detail', attr: { 'aria-live': 'polite' } });
	element.createEl('h4', { text: formatDay(date) });
	const strip = element.createDiv({ cls: 'seen-and-noted-strip' });
	for (const media of titles) {
		const tile = strip.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
		renderBadge(renderPoster(tile, plugin.posters.source(media, 'w185'), media.title), plugin, media);
		tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
		const episodes = media.episodeDays.find(day => day.date === date)?.count ?? 0;
		const line = media.isDateEstimated ? t('journalEstimated') : episodes > 0 ? t('episodeTotal', { count: episodes }) : String(media.year ?? '');
		tile.createDiv({ cls: 'seen-and-noted-card-line', text: line, attr: { title: line } });
		tile.addEventListener('click', event => openMedia(plugin, media, event));
	}
}
