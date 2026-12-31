import { setIcon } from 'obsidian';
import type { Media } from '../domain/media';
import { titleFacts, type TitleFact } from '../domain/titleFacts';
import { formatPercent, languageLabel, ratingText, t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';

const DAY = 86_400_000;

function timeText(days: number): string {
	if (days < 60) return t('factDays', { count: days });
	return days < 730 ? t('factMonths', { count: Math.floor(days / 30.44) }) : t('factYears', { count: Math.floor(days / 365.25) });
}

function factText(fact: TitleFact): string {
	switch (fact.kind) {
		case 'director': return fact.average === null ? t('factPerson', { name: fact.name, count: fact.count }) : t('factRated', { name: fact.name, count: fact.count, rating: ratingText(fact.average) });
		case 'actor': return t('factActor', { name: fact.name, count: fact.count });
		case 'language': return t('factLanguage', { count: fact.count, name: languageLabel(fact.code) });
		case 'firstLanguage': return t('factFirstLanguage', { name: languageLabel(fact.code) });
		case 'year': return t('factYear', { count: fact.count, year: fact.year });
		case 'longer': return fact.share === 100 ? t('factLongest') : t('factLonger', { share: formatPercent(fact.share) });
		case 'shorter': return fact.share === 100 ? t('factShortest') : t('factShorter', { share: formatPercent(fact.share) });
		case 'waiting': return t('factWaiting', { time: timeText(fact.days) });
	}
}

// One line at a time, made from the notes: it works offline
export function renderTitleFact(parent: HTMLElement, plugin: SeenAndNotedPlugin, media: Media): void {
	if (!plugin.shows('titleFacts')) return;
	const added = media.path ? plugin.library.createdAt(media) : null;
	const facts = titleFacts(media, plugin.library.all(), { language: plugin.language(), waiting: added === null ? null : Math.floor((Date.now() - added) / DAY) }).map(factText);
	if (facts.length === 0) return;
	// Another one each day, not the same for every title
	let shown = (Math.floor(Date.now() / DAY) + (media.tmdbId ?? 0)) % facts.length;
	const line = parent.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-title-fact' });
	setIcon(line.createSpan(), 'lightbulb');
	const text = line.createSpan({ text: facts[shown] ?? '', attr: { 'aria-live': 'polite' } });
	if (facts.length < 2) return;
	const next = line.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': t('otherFact') } });
	setIcon(next, 'shuffle');
	next.addEventListener('click', () => {
		shown = (shown + 1) % facts.length;
		text.setText(facts[shown] ?? '');
	});
}
