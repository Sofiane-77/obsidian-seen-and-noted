import { toLocalDate } from '../domain/dates';
import { goalOf, goalProgress, nextGoalYear } from '../domain/goal';
import { formatNumber, t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { section } from './components';

const thisYear = () => new Date().getFullYear();

export const currentGoal = ({ settings }: SeenAndNotedPlugin) => goalOf(settings.goals, thisYear(), settings.goal);

// null: the year has no goal of its own
export function setGoal({ settings }: SeenAndNotedPlugin, year: number, target: number | null): void {
	const { [year]: _, ...others } = settings.goals;
	settings.goals = target === null ? others : { ...others, [year]: target };
	if (year === thisYear()) settings.goal = target ?? 0;
}

// Written down with its year, so that it can be looked at later. Once a year is enough.
function keepGoal(plugin: SeenAndNotedPlugin): number {
	const target = currentGoal(plugin);
	if (target > 0 && plugin.settings.goals[thisYear()] === undefined) {
		setGoal(plugin, thisYear(), target);
		void plugin.keepSettings();
	}
	return target;
}

const countText = (count: number, target: number) => t('goalCount', { count: formatNumber(count), target: formatNumber(target) });

export function renderGoal(parent: HTMLElement, plugin: SeenAndNotedPlugin, hasNext = false): void {
	const target = keepGoal(plugin);
	const today = toLocalDate(new Date());
	const goal = goalProgress(plugin.library.all(), target, today);
	const element = section(parent, t('goalTitle', { year: goal.year }));
	element.addClass('seen-and-noted-goal');
	if (target <= 0) {
		const empty = element.createDiv();
		empty.createSpan({ cls: 'seen-and-noted-muted', text: `${t('noGoal')} ` });
		editButton(empty, plugin, goal.year, 'chooseGoal', 0);
	} else {
		renderBar(element, goal.count, target, goal.count >= target ? t('goalReached') : goal.ahead === 0 ? t('goalOnTime') : t(goal.ahead > 0 ? 'goalAhead' : 'goalLate', { count: formatNumber(Math.abs(goal.ahead)) }));
		editButton(element.createDiv(), plugin, goal.year, 'changeGoal', target);
	}
	const next = hasNext ? nextGoalYear(today) : null;
	if (next !== null) renderNext(element, plugin, next, goal.count);
}

// For the year in review. Empty when it was not reached: nobody wants to share that.
// Only the target is said: films seen again count for the goal, not in the figures of the picture.
export function reachedGoal(plugin: SeenAndNotedPlugin, year: number): string {
	const target = year === thisYear() ? currentGoal(plugin) : plugin.settings.goals[year] ?? 0;
	if (target <= 0 || !plugin.shows('goal')) return '';
	const { count } = goalProgress(plugin.library.all(), target, year === thisYear() ? toLocalDate(new Date()) : `${year}-12-31`);
	return count >= target ? t('goalRecap', { count: formatNumber(target) }) : '';
}

// A year that is over: what was meant and what was done
export function renderPastGoal(parent: HTMLElement, plugin: SeenAndNotedPlugin, year: number): void {
	const target = plugin.settings.goals[year] ?? 0;
	if (target <= 0) return;
	const { count } = goalProgress(plugin.library.all(), target, `${year}-12-31`);
	const element = section(parent, t('goalTitle', { year }));
	element.addClass('seen-and-noted-goal');
	renderBar(element, count, target, count >= target ? t('goalReached') : t('goalMissed', { count: formatNumber(target - count) }));
}

function renderBar(parent: HTMLElement, count: number, target: number, detail: string): void {
	const text = countText(count, target);
	parent.createEl('progress', { cls: 'seen-and-noted-progress', attr: { max: target, value: Math.min(count, target), 'aria-label': text } });
	const line = parent.createDiv({ cls: 'seen-and-noted-goal-line' });
	line.createSpan({ text });
	line.createSpan({ cls: 'seen-and-noted-muted', text: detail });
}

// In December. Nothing counts before the first of January.
function renderNext(parent: HTMLElement, plugin: SeenAndNotedPlugin, year: number, seen: number): void {
	const line = parent.createDiv({ cls: 'seen-and-noted-goal-next' });
	const target = plugin.settings.goals[year];
	const text = target === undefined ? t('goalNext', { year }) : target > 0 ? t('goalNextChosen', { year, count: formatNumber(target) }) : t('goalNextNone', { year });
	line.createSpan({ cls: 'seen-and-noted-muted', text: `${text} ` });
	// How many were seen this year is the best start
	editButton(line, plugin, year, target === undefined ? 'chooseGoal' : 'changeGoal', target ?? seen, t('goalSeen', { count: formatNumber(seen), year: year - 1 }));
}

function editButton(parent: HTMLElement, plugin: SeenAndNotedPlugin, year: number, label: 'chooseGoal' | 'changeGoal', value: number, hint = ''): void {
	parent.createEl('button', { cls: 'seen-and-noted-link', text: t(label), attr: { type: 'button', 'aria-label': `${t(label)} (${year})` } }).addEventListener('click', () => editGoal(parent, plugin, year, value, hint));
}

// Saving draws the goal again. Empty: no goal, or the next year goes on with the one of this year.
function editGoal(parent: HTMLElement, plugin: SeenAndNotedPlugin, year: number, value: number, hint: string): void {
	parent.empty();
	const form = parent.createEl('form', { cls: 'seen-and-noted-toolbar' });
	const input = form.createEl('input', { type: 'number', value: value > 0 ? String(value) : '', attr: { min: '0', step: '1', 'aria-label': t('goalTitle', { year }) } });
	form.createSpan({ cls: 'seen-and-noted-muted', text: t('goalUnit', { year }) });
	form.createEl('button', { cls: 'mod-cta', text: t('ok'), attr: { type: 'submit' } });
	const isNext = year > thisYear();
	if (hint) parent.createDiv({ cls: 'seen-and-noted-muted', text: hint });
	if (isNext) parent.createDiv({ cls: 'seen-and-noted-muted', text: t(currentGoal(plugin) > 0 ? 'goalNextEmpty' : 'goalNextStart', { count: formatNumber(currentGoal(plugin)) }) });
	form.addEventListener('submit', event => {
		event.preventDefault();
		setGoal(plugin, year, input.value.trim() === '' && isNext ? null : Math.max(0, Math.floor(Number(input.value) || 0)));
		void plugin.saveSettings();
	});
	input.focus();
	input.select();
}
