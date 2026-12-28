import { Setting } from 'obsidian';
import { conditionChoices, NO_CONDITIONS, withConditions, type Conditions } from '../../domain/conditions';
import type { Media, MediaType } from '../../domain/media';
import { formatDuration, formatNumber, t } from '../../i18n';

// Minutes. Negative: at least
const LENGTHS = [90, 105, 120, -120, -150];
const RATINGS = [3, 3.5, 4, 4.5, 5];

// Only offers what these titles have, and tells how many are left after each change
export function renderConditions(parent: HTMLElement, titles: Media[], start: Conditions, onChange: (conditions: Conditions) => void): void {
	let wanted = start;
	const choices = conditionChoices(titles);
	parent.empty();
	new Setting(parent).setName(t('conditions')).setHeading();
	const row = parent.createDiv({ cls: 'seen-and-noted-toolbar seen-and-noted-conditions' });
	const search = row.createEl('input', { type: 'search', cls: 'seen-and-noted-search', value: wanted.search, placeholder: t('search'), attr: { 'aria-label': t('search') } });
	search.addEventListener('input', () => change({ search: search.value }));
	const select = (label: string, options: [string | number, string][], value: string | number, onPick: (value: string) => void) => {
		if (options.length < 2 && !value) return;
		const element = row.createEl('select', { cls: 'dropdown', attr: { 'aria-label': label } });
		element.createEl('option', { value: '', text: label });
		options.forEach(([option, text]) => element.createEl('option', { value: String(option), text }));
		element.value = value ? String(value) : '';
		element.addEventListener('change', () => onPick(element.value));
	};
	const time = (minutes: number) => minutes > 0 ? t('lessThan', { time: formatDuration(minutes) }) : t('atLeast', { time: formatDuration(-minutes) });
	select(t('allTypes'), choices.types.map(type => [type, t(type === 'Movie' ? 'movies' : 'shows')]), wanted.type, value => change({ type: value as MediaType | '' }));
	select(t('seenOrNot'), choices.hasSeen && choices.hasUnseen ? [['no', t('seenNo')], ['yes', t('seenYes')]] : [], wanted.seen, value => change({ seen: value as Conditions['seen'] }));
	select(t('anyLength'), LENGTHS.map(minutes => [minutes, time(minutes)]), wanted.length, value => change({ length: Number(value) }));
	select(t('anyDecade'), choices.decades.map(decade => [decade, t('decade', { decade })]), wanted.decade, value => change({ decade: Number(value) }));
	select(t('anyRating'), choices.hasRatings ? RATINGS.map(rating => [rating, t('ratingFrom', { rating: formatNumber(rating) })]) : [], wanted.rating, value => change({ rating: Number(value) }));
	select(t('allProviders'), choices.providers.map(name => [name, name]), wanted.provider, value => change({ provider: value }));
	if (choices.genres.length > 1) {
		const chips = parent.createDiv({ cls: 'seen-and-noted-chips' });
		for (const genre of choices.genres) {
			const chip = chips.createEl('button', { text: genre, attr: { type: 'button' } });
			const paint = () => {
				const isOn = wanted.genres.includes(genre);
				chip.toggleClass('is-active', isOn);
				chip.setAttribute('aria-pressed', String(isOn));
			};
			paint();
			chip.addEventListener('click', () => {
				change({ genres: wanted.genres.includes(genre) ? wanted.genres.filter(other => other !== genre) : [...wanted.genres, genre] });
				paint();
			});
		}
	}
	const line = parent.createDiv({ cls: 'seen-and-noted-conditions-count' });
	const counter = line.createSpan({ cls: 'seen-and-noted-muted', attr: { role: 'status' } });
	const reset = line.createEl('button', { cls: 'seen-and-noted-link', text: t('conditionsReset'), attr: { type: 'button' } });
	reset.addEventListener('click', () => {
		renderConditions(parent, titles, NO_CONDITIONS, onChange);
		parent.querySelector<HTMLElement>('input')?.focus();
	});
	const change = (values: Partial<Conditions>) => {
		wanted = { ...wanted, ...values };
		const { length } = withConditions(titles, wanted);
		counter.setText(t(length === 0 ? 'conditionsNone' : 'conditionsCount', { count: length }));
		reset.toggleClass('is-hidden', Object.values(wanted).every(value => Array.isArray(value) ? value.length === 0 : !value));
		onChange(wanted);
	};
	change({});
}
