import { setIcon } from 'obsidian';
import { formatNumber, t } from '../i18n';
import type SeenAndNotedPlugin from '../main';

function describe(plugin: SeenAndNotedPlugin, rating: number): string {
	return `${t('stars', { rating: formatNumber(rating) })}${plugin.shows('meanings') ? ` · ${plugin.ratingMeaning(rating)}` : ''}`;
}

export function renderStars(parent: HTMLElement, plugin: SeenAndNotedPlugin, rating: number): HTMLElement {
	const element = parent.createSpan({ cls: 'seen-and-noted-stars', attr: { role: 'img', 'aria-label': describe(plugin, rating) } });
	for (let star = 1; star <= 5; star++) {
		if (rating >= star) setIcon(element.createSpan({ cls: 'is-full' }), 'star');
		else if (rating >= star - 0.5) setIcon(element.createSpan({ cls: 'is-half' }), 'star-half');
	}
	return element;
}

// Five stars cut in halves: left half = 3.5, right half = 4. The meaning of the rating is written
// beside them when there is room, in the tooltips everywhere.
export function starInput(parent: HTMLElement, plugin: SeenAndNotedPlugin, initial: number | null, onChange: (rating: number | null) => void, showMeaning = false, label = (text: string) => text): void {
	const element = parent.createDiv({ cls: 'seen-and-noted-star-input' });
	const meaning = showMeaning && plugin.shows('meanings') ? element.createSpan({ cls: 'seen-and-noted-star-meaning' }) : null;
	const buttons: { button: HTMLElement; value: number }[] = [];
	let rating = initial;
	const paint = (shown: number) => {
		for (const { button, value } of buttons) {
			button.toggleClass('is-on', value <= shown);
			button.setAttribute('aria-pressed', String(value === rating));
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
	for (let star = 1; star <= 5; star++) {
		const holder = element.createSpan({ cls: 'seen-and-noted-star' });
		for (const value of [star - 0.5, star]) {
			const button = holder.createEl('button', { cls: value === star ? 'is-right' : 'is-left', attr: { type: 'button', 'aria-label': label(describe(plugin, value)) } });
			setIcon(button, 'star');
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
