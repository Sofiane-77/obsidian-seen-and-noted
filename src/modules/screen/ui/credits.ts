import type { Setting } from 'obsidian';
import tmdbLogo from '../assets/tmdb.svg';
import { isFrench, t } from '../i18n';

// The words of the terms of TMDB, not to be translated: https://www.themoviedb.org/api-terms-of-use
export const TMDB_NOTICE = 'This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

const SOURCES = [
	['JustWatch', 'https://www.justwatch.com', 'creditsPlatforms'],
	['Wikidata', 'https://www.wikidata.org', 'creditsAwards'],
	['Wikiquote', 'https://www.wikiquote.org', 'creditsQuotes'],
	['Cinemeta', 'https://v3-cinemeta.strem.io', 'creditsImdb'],
	['TVmaze', 'https://www.tvmaze.com', 'creditsMaze'],
	['OMDb', 'https://www.omdbapi.com', 'creditsRatings'],
	['TheTVDB', 'https://thetvdb.com', 'creditsOrders'],
	['DoesTheDogDie', 'https://www.doesthedogdie.com', 'creditsWarnings'],
	['Kitsu', 'https://kitsu.app', 'creditsMissingAnime'],
	['AniList', 'https://anilist.co', 'creditsMissingAnime'],
	['anime-lists', 'https://github.com/Fribb/anime-lists', 'creditsAnime'],
] as const;

// Cannot be turned off: TMDB asks for it
export function renderTmdbCredit({ descEl }: Setting): void {
	descEl.empty();
	// The official file, neither recoloured nor stretched
	descEl.createEl('a', { cls: 'seen-and-noted-tmdb', href: 'https://www.themoviedb.org' }).createEl('img', { attr: { src: tmdbLogo, alt: 'TMDB' } });
	descEl.createDiv({ text: TMDB_NOTICE, attr: { lang: 'en' } });
	if (isFrench()) descEl.createDiv({ text: t('creditsTmdb') });
}

export function renderOtherCredits({ descEl }: Setting): void {
	descEl.empty();
	const list = descEl.createEl('ul', { cls: 'seen-and-noted-credits' });
	for (const [name, href, what] of SOURCES) {
		const line = list.createEl('li');
		line.createEl('a', { text: name, href });
		line.appendText(` · ${t(what)}`);
	}
}

// The words and the link their terms ask for, wherever something of theirs is shown
export function addDogDie(parent: HTMLElement): void {
	parent.createDiv({ cls: 'seen-and-noted-dogdie', text: 'Powered by ', attr: { lang: 'en' } }).createEl('a', { text: 'DoesTheDogDie.com', href: 'https://www.doesthedogdie.com' });
}

// The words and the link TheTVDB asks for, under what comes from it
export function addTvdb(parent: HTMLElement): void {
	const line = parent.createDiv({ cls: 'seen-and-noted-dogdie seen-and-noted-tvdb', text: 'Metadata provided by ', attr: { lang: 'en' } });
	line.createEl('a', { text: 'TheTVDB', href: 'https://thetvdb.com' });
	line.appendText('. Please consider adding missing information or ');
	line.createEl('a', { text: 'subscribing', href: 'https://thetvdb.com/subscribe' });
	line.appendText('.');
}

// TMDB gets the platforms from JustWatch and asks to say so where they are shown
export function addJustWatch(parent: HTMLElement): void {
	parent.createSpan({ cls: 'seen-and-noted-source', text: t('platformsFrom') });
}
