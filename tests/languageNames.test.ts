// The names of the languages: the country only when it tells something, always written the same way.
import { beforeEach, expect, test, vi } from 'vitest';
import { LANGUAGES } from '../src/modules/screen/domain/languages';
import { languageLabel } from '../src/modules/screen/i18n';

let language = 'fr';
vi.mock('obsidian', () => ({ getLanguage: () => language }));
beforeEach(() => { language = 'fr'; });

const VARIANTS = ['en-US', 'en-GB', 'es-ES', 'es-MX', 'fr-FR', 'fr-CA', 'pt-PT', 'pt-BR', 'zh-CN', 'zh-TW', 'zh-HK'];

test('in French', () => {
	expect(VARIANTS.map(languageLabel)).toEqual(['anglais (États-Unis)', 'anglais (Royaume-Uni)', 'espagnol (Espagne)', 'espagnol (Mexique)', 'français (France)', 'français (Canada)',
		'portugais (Portugal)', 'portugais (Brésil)', 'chinois simplifié (Chine)', 'chinois traditionnel (Taïwan)', 'chinois traditionnel (Hong Kong)']);
	expect(['it-IT', 'ca-ES', 'ja-JP', 'ar-SA', 'no-NO'].map(languageLabel)).toEqual(['italien', 'catalan', 'japonais', 'arabe', 'norvégien']);
});

test.each(['en', 'en-GB'])('in English (%s)', chosen => {
	language = chosen;
	expect(VARIANTS.map(languageLabel)).toEqual(['English (United States)', 'English (United Kingdom)', 'Spanish (Spain)', 'Spanish (Mexico)', 'French (France)', 'French (Canada)',
		'Portuguese (Portugal)', 'Portuguese (Brazil)', 'Simplified Chinese (China)', 'Traditional Chinese (Taiwan)', 'Traditional Chinese (Hong Kong)']);
	expect(['it-IT', 'ca-ES', 'tr-TR'].map(languageLabel)).toEqual(['Italian', 'Catalan', 'Turkish']);
});

test('the 47 languages have 47 names, the country only for the ones that are there several times', () => {
	for (const chosen of ['fr', 'en', 'en-GB']) {
		language = chosen;
		expect(LANGUAGES).toHaveLength(47);
		expect(new Set(LANGUAGES.map(languageLabel)).size).toBe(47);
		expect(LANGUAGES.filter(code => languageLabel(code).includes('(')).sort()).toEqual([...VARIANTS].sort());
	}
});

test('a code typed by hand, or the one of a film, still has a name', () => {
	expect(['de-AT', 'fr-BE', 'es', 'ja', 'pt', 'zh'].map(languageLabel)).toEqual(['allemand (Autriche)', 'français (Belgique)', 'espagnol', 'japonais', 'portugais', 'chinois']);
	expect(languageLabel('not a code')).toBe('not a code');
});
