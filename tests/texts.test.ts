import { expect, test, vi } from 'vitest';

let language = 'en';
vi.mock('obsidian', () => ({ getLanguage: () => language }));
const { createTexts } = await import('../src/core/i18n/texts');

const en = { hello: 'Hello {name}', count: '{count} {count:movie|movies}', scale: 'Out of {outOf}', ask: 'Sure?' };
const fr = { hello: 'Bonjour {name}', count: '{count} {count:film|films}', scale: 'Sur {outOf}', ask: '« Sûr » ?' };
let scale = 5;
const { t, inEveryLanguage } = createTexts({ en, fr }, { outOf: () => scale });
const all = () => [t('hello', { name: 'Ana' }), t('count', { count: 1 }), t('count', { count: 2 }), t('ask')];

test('the language of Obsidian chooses the words and the plurals', () => {
	language = 'en';
	expect(all()).toEqual(['Hello Ana', '1 movie', '2 movies', 'Sure?']);
	language = 'en-GB';
	expect(all()).toEqual(['Hello Ana', '1 film', '2 films', 'Sure?']);
	language = 'fr';
	expect(all()).toEqual(['Bonjour Ana', '1 film', '2 films', '«\u00a0Sûr\u00a0»\u00a0?']);
});

test('a value of the module is used unless the caller gives one', () => {
	language = 'en';
	expect(t('scale')).toBe('Out of 5');
	scale = 10;
	expect(t('scale')).toBe('Out of 10');
	expect(t('scale', { outOf: 20 })).toBe('Out of 20');
});

test('what nobody gives stays as written', () => {
	language = 'en';
	expect(t('hello')).toBe('Hello {name}');
});

test('the same words in each language, the one of the user first', () => {
	language = 'fr';
	expect(inEveryLanguage('scale')).toEqual(['Sur 10', 'Out of {outOf}', 'Sur {outOf}']);
});
