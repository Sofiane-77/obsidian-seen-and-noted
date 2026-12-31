import { setIcon } from 'obsidian';
import { closestRating, inScale, parseDecimal, RATINGS, ratingScale, tidyRating } from '../domain/rating';
import { formatRating, ratingNumber, t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';

function describe(plugin: SeenAndNotedPlugin, rating: number): string {
	return `${t('stars', { rating: ratingNumber(rating) })}${plugin.shows('meanings') ? ` · ${plugin.ratingMeaning(rating)}` : ''}`;
}

export function renderStars(parent: HTMLElement, plugin: SeenAndNotedPlugin, rating: number): HTMLElement {
	const element = parent.createSpan({ cls: 'seen-and-noted-stars', attr: { role: 'img', 'aria-label': describe(plugin, rating) } });
	// Ten stars do not fit under a poster
	if (ratingScale() !== 'five') {
		setIcon(element.createSpan(), 'star');
		element.createSpan({ cls: 'seen-and-noted-stars-number', text: formatRating(rating) });
		return element;
	}
	const shown = closestRating(rating);
	for (let star = 1; star <= 5; star++) {
		if (shown >= star) setIcon(element.createSpan({ cls: 'is-full' }), 'star');
		else if (shown >= star - 0.5) setIcon(element.createSpan({ cls: 'is-half' }), 'star-half');
	}
	return element;
}

// The line of a setting makes room for the stars
function markLine(parent: HTMLElement, scale: string): void {
	if (!parent.hasClass('setting-item-control')) return;
	parent.addClasses(['seen-and-noted-stars-control', `is-${scale}`]);
	parent.closest('.setting-item')?.addClasses(['seen-and-noted-line', 'has-stars', `is-${scale}`]);
}

// Five stars cut in halves: left half = 3.5, right half = 4. Out of 10: ten whole stars or ten numbers. The meaning of the rating is written
// beside them when there is room, in the tooltips everywhere.
export function starInput(parent: HTMLElement, plugin: SeenAndNotedPlugin, initial: number | null, onChange: (rating: number | null) => void, showMeaning = false, label = (text: string) => text, field = 'rating'): void {
	const scale = ratingScale();
	markLine(parent, scale);
	if (scale === 'decimal') return numberInput(parent, plugin, initial, onChange, showMeaning, label, field);
	const element = parent.createDiv({ cls: `seen-and-noted-star-input is-${scale}` });
	const meaning = showMeaning && plugin.shows('meanings') ? element.createSpan({ cls: 'seen-and-noted-star-meaning' }) : null;
	const buttons: { button: HTMLElement; value: number }[] = [];
	let rating = initial;
	const paint = (exact: number) => {
		// 4.35 comes from another scale
		const shown = exact > 0 ? closestRating(exact) : 0;
		for (const { button, value } of buttons) {
			button.toggleClass('is-on', scale === 'number' ? value === shown : value <= shown);
			button.setAttribute('aria-pressed', String(rating !== null && value === closestRating(rating)));
		}
		meaning?.setText(shown > 0 ? plugin.ratingMeaning(shown) : '');
		// Keeps its place: the stars must not move under the pointer
		clear.toggleClass('is-invisible', rating === null);
	};
	const set = (value: number | null) => {
		rating = value;
		paint(rating ?? 0);
		onChange(rating);
	};
	const steps = scale === 'five' ? [1, 2, 3, 4, 5].map(star => [star - 0.5, star]) : RATINGS.map(value => [value]);
	for (const values of steps) {
		const holder = element.createSpan({ cls: 'seen-and-noted-star' });
		for (const value of values) {
			const button = holder.createEl('button', { cls: scale !== 'five' ? 'is-whole' : Number.isInteger(value) ? 'is-right' : 'is-left', attr: { type: 'button', 'aria-label': label(describe(plugin, value)) } });
			if (scale === 'number') button.setText(String(inScale(value)));
			else setIcon(button, 'star');
			button.addEventListener('mouseenter', () => paint(value));
			button.addEventListener('focus', () => paint(value));
			button.addEventListener('blur', () => paint(rating ?? 0));
			button.addEventListener('click', () => set(value));
			buttons.push({ button, value });
		}
	}
	const clear = element.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': t('clearRating') } });
	setIcon(clear, 'x');
	clear.addEventListener('click', () => set(null));
	element.addEventListener('mouseleave', () => paint(rating ?? 0));
	paint(rating ?? 0);
}

// 8.7 is typed, with a comma or a point. The arrows go one tenth up or down.
function numberInput(parent: HTMLElement, plugin: SeenAndNotedPlugin, initial: number | null, onChange: (rating: number | null) => void, showMeaning: boolean, label: (text: string) => string, field: string): void {
	const element = parent.createDiv({ cls: 'seen-and-noted-star-input is-decimal' });
	const meaning = showMeaning && plugin.shows('meanings') ? element.createSpan({ cls: 'seen-and-noted-star-meaning' }) : null;
	const input = element.createEl('input', { type: 'text', cls: 'seen-and-noted-decimal', attr: { inputmode: 'decimal', autocomplete: 'off', maxlength: '5', placeholder: '–', title: t('decimalHelp'), 'aria-label': label(t('rating')), 'data-field': field } });
	element.createSpan({ cls: 'seen-and-noted-muted', text: '/ 10' });
	const clear = element.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': t('clearRating') } });
	setIcon(clear, 'x');
	let rating = initial;
	const textOf = (value: number | null) => value === null ? '' : ratingNumber(value);
	const paint = () => {
		const typed = parseDecimal(input.value);
		input.toggleClass('is-wrong', typed === undefined);
		input.setAttribute('aria-invalid', String(typed === undefined));
		meaning?.setText(typed === undefined ? t('decimalHelp') : typed === null ? '' : plugin.ratingMeaning(typed));
		clear.toggleClass('is-invisible', !input.value);
	};
	const show = (value: number | null) => {
		input.value = textOf(value);
		paint();
	};
	const save = () => {
		// Left as it was: 8.66 is not turned into 8.7
		if (input.value === textOf(rating)) return;
		const typed = parseDecimal(input.value);
		if (typed === undefined) return show(rating);
		const isNew = typed !== rating;
		rating = typed;
		show(rating);
		if (isNew) onChange(rating);
	};
	input.addEventListener('input', paint);
	input.addEventListener('focus', () => input.select());
	input.addEventListener('blur', save);
	input.addEventListener('keydown', event => {
		if (event.key === 'Enter') save();
		else if (event.key === 'Escape') show(rating);
		else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			const from = parseDecimal(input.value) ?? rating ?? 2.95;
			show(Math.max(0.5, tidyRating(from + (event.key === 'ArrowUp' ? 0.05 : -0.05))));
		}
	});
	clear.addEventListener('click', () => {
		show(null);
		save();
		input.focus();
	});
	show(rating);
}
