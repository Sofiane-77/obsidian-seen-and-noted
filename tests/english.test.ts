import { describe, expect, it, vi } from 'vitest';

let language = 'en';
vi.mock('obsidian', () => ({ getLanguage: () => language }));
const { en, formatDate, t } = await import('../src/modules/screen/i18n');
const { toBritish } = await import('../src/core/i18n/british');
// What these texts say is a name: a button of another site, a style of picture, a class
const NAMES = ['templateExample', 'importHelp.rym', 'recapTitle', 'recapMonth', 'recapFile', 'picture.film', 'picture.cinema', 'jellyfin.bad-address'];
const texts = Object.entries(en).filter(([key]) => !NAMES.includes(key)).map(([, text]) => text);

describe('the two kinds of English', () => {
	it('has no British word in the American texts', () => {
		expect(texts.filter(text => /\b((?<!short )films?|cinemas?|colours?|favourites?|(recogn|custom|organ)ise[sd]?|grey|at the weekend)\b|1 January/i.test(text))).toEqual([]);
	});
	it('has no American word in the British texts', () => {
		expect(texts.map(toBritish).filter(text => /\b(movies?(?! and TV show tracker)|theaters?|colors?|favorites?|(recogn|custom|organ)ize[sd]?|gray|over the weekend)\b|January 1/i.test(text))).toEqual([]);
	});
	it('follows the language of Obsidian', () => {
		language = 'en';
		expect([t('add'), t('colors'), t('moment.cinema'), t('filmCount', { count: 2 }), formatDate('2026-12-27')]).toEqual(['Add a movie or show', 'Colors', 'In theaters', '2 movies', 'Dec 27, 2026']);
		language = 'en-GB';
		expect([t('add'), t('colors'), t('moment.cinema'), t('filmCount', { count: 2 }), formatDate('2026-12-27')]).toEqual(['Add a film or show', 'Colours', 'In cinemas', '2 films', '27 Dec 2026']);
		language = 'fr';
		expect(t('add')).toBe('Ajouter un film ou une série');
	});
	it('names the module in each language', () => {
		expect(['en', 'en-GB', 'fr'].map(name => { language = name; return t('moduleName'); })).toEqual(['Movies and TV shows', 'Films and TV shows', 'Films et séries']);
	});
	it('leaves the name of the other plugin alone', () => {
		expect(toBritish(en.importSettings)).toBe('Settings of “Movie and TV show tracker”');
	});
});
